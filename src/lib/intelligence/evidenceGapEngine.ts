import type { BankEntry, BulletFact, QuantificationQuestion } from "@/types/bank";
import {
  assessProjectEvaluationEvidence,
  extractEvaluationEvidenceFromFacts,
  type ProjectEvaluationEvidence,
} from "@/lib/intelligence/evaluationEvidence";
import type { EvidenceResponseMode } from "@/lib/intelligence/evidenceProvenance";

export type EvidenceGapCategory =
  | "architecture_design"
  | "algorithms"
  | "database_architecture"
  | "api_integration"
  | "concurrency_consistency"
  | "performance_characteristics"
  | "testing_evaluation"
  | "retrieval_evaluation"
  | "failure_handling"
  | "deployment_ops"
  | "scale_operational_constraints";

export type EvidencePromptKind =
  | "users_or_teams_served"
  | "performance_improvement"
  | "processing_time_saved"
  | "dataset_size"
  | "model_evaluation_metrics"
  | "system_throughput"
  | "reliability_and_failure_rates"
  | "architectural_decisions"
  | "testing_validation";

export interface TargetedEvidenceQuestion {
  id: string;
  entryId: string;
  entryTitle: string;
  category: EvidenceGapCategory;
  promptKind: EvidencePromptKind;
  question: string;
  whyItMatters: string;
  metricOptional: boolean;
  exampleFormat: string;
  priority: "high" | "medium";
  reusedVaultContext?: string | null;
}

export interface AdaptiveFollowUpResult {
  followUpNeeded: boolean;
  followUpQuestion: string | null;
  sufficiency: "sufficient" | "needs_clarification" | "deferred" | "not_applicable" | "skipped";
  acknowledgedNote: string;
}

export interface EntryEvidenceGapReport {
  entryId: string;
  entryType: BankEntry["entryType"];
  entryTitle: string;
  organization?: string | null;
  presentEvidence: EvidenceGapCategory[];
  missingEvidence: EvidenceGapCategory[];
  targetedQuestions: TargetedEvidenceQuestion[];
  answeredEvidenceCount: number;
  completenessPct: number;
  resolvedCategories: EvidenceGapCategory[];
  deferredCategories: EvidenceGapCategory[];
  sharedVaultReferences: string[];
}

export interface CareerBankEvidenceAudit {
  totalEntriesAudited: number;
  totalGapsFound: number;
  highPriorityQuestionsCount: number;
  averageCompletenessPct: number;
  entries: EntryEvidenceGapReport[];
  prioritizedQuestions: TargetedEvidenceQuestion[];
}

function entryCombinedText(entry: BankEntry): string {
  const factTexts = [
    ...(entry.facts || []).map((f) => `${f.factKey}: ${f.valueText}`),
    ...(entry.bullets || []).flatMap((b) =>
      (b.facts || []).map((f) => `${f.factKey}: ${f.valueText}`)
    ),
  ];
  return [
    entry.title || "",
    entry.organization || "",
    entry.descriptionContext || "",
    ...(entry.bullets || []).map((b) => b.text),
    ...factTexts,
  ]
    .filter(Boolean)
    .join(" \n ");
}

function hasRecordedFact(entry: BankEntry, keys: RegExp): boolean {
  const allFacts: BulletFact[] = [
    ...(entry.facts || []),
    ...(entry.bullets || []).flatMap((b) => b.facts || []),
  ];
  return allFacts.some((f) => keys.test(f.factKey) || keys.test(f.factType));
}

function buildQuestion(
  entry: BankEntry,
  suffix: string,
  spec: Omit<TargetedEvidenceQuestion, "id" | "entryId" | "entryTitle">
): TargetedEvidenceQuestion {
  return {
    id: `gap_${entry.id}_${suffix}`,
    entryId: entry.id,
    entryTitle: entry.title,
    ...spec,
  };
}

/**
 * Extracts key initiative/system identifiers (like "Bit n Build", "ideOS", "MCP", "CF Workers")
 * so the Vault avoids nagging with duplicate questions already answered across linked entries.
 */
function findCrossEntryEvidence(
  targetEntry: BankEntry,
  allEntries: BankEntry[],
  answeredInterviews: QuantificationQuestion[]
): { sharedTopicsAnswered: Set<string>; sharedHints: string[] } {
  const targetText = entryCombinedText(targetEntry).toLowerCase();
  const sharedTopicsAnswered = new Set<string>();
  const sharedHints: string[] = [];

  const topicMatchers = [
    { key: "bit_n_build", label: "Bit n Build infrastructure", pattern: /\bbit\s*n\s*build\b/i },
    { key: "mcp_ides", label: "MCP multi-IDE integration", pattern: /\bmcp\b/i },
    { key: "curriculum_workers", label: "Cloudflare Workers curriculum pipeline", pattern: /\bcurriculum\b.*\bworkers\b/i },
  ];

  const answeredByEntryId = new Map<string, QuantificationQuestion[]>();
  for (const q of answeredInterviews) {
    if (!q.entryId) continue;
    const list = answeredByEntryId.get(q.entryId) || [];
    list.push(q);
    answeredByEntryId.set(q.entryId, list);
  }

  for (const other of allEntries) {
    if (other.id === targetEntry.id) continue;
    const otherText = entryCombinedText(other).toLowerCase();
    const otherQuestions = answeredByEntryId.get(other.id) || [];

    for (const tm of topicMatchers) {
      if (tm.pattern.test(targetText) && tm.pattern.test(otherText)) {
        for (const aq of otherQuestions) {
          if (aq.status === "answered" && aq.userResponse) {
            sharedTopicsAnswered.add(aq.questionKey.split("_")[0] || "");
            sharedHints.push(`Reused from "${other.title}": ${aq.userResponse.slice(0, 120)}`);
          }
        }
        // Also detect verified architecture/DB/testing facts recorded on the linked sibling entry
        const otherVerifiedFacts = [
          ...(other.facts || []),
          ...(other.bullets || []).flatMap((b) => b.facts || []),
        ].filter((f) => f.verificationStatus === "user_verified" && f.valueText.trim().length > 0);
        for (const vf of otherVerifiedFacts.slice(0, 2)) {
          sharedTopicsAnswered.add(vf.factKey.split("_")[0] || "");
          sharedHints.push(`Reused from "${other.title}": ${vf.valueText.slice(0, 120)}`);
        }
        if (/\bredis(?: distributed locks)?\b|\bconnection pooling\b/i.test(otherText)) {
          sharedHints.push(`Linked concurrency/DB evidence recorded under "${other.title}".`);
        }
      }
    }
  }

  return {
    sharedTopicsAnswered,
    sharedHints: Array.from(new Set(sharedHints)),
  };
}

/**
 * Interactive Deterministic Engineering Evidence-Gap & Adaptive Follow-Up Engine (Phase 3).
 *
 * Audits 9 engineering evidence dimensions + AI/RAG evaluation evidence, skips already-resolved
 * or deferred dimensions across multi-session persistence, and asks targeted contextual follow-ups
 * depending directly on the user's previous response.
 */
export class EvidenceGapEngine {
  static auditEntry(
    entry: BankEntry,
    maxQuestionsPerEntry = 4,
    context?: {
      allEntries?: BankEntry[];
      savedInterviews?: QuantificationQuestion[];
      evaluationEvidence?: ProjectEvaluationEvidence | null;
    }
  ): EntryEvidenceGapReport {
    const text = entryCombinedText(entry);
    const present = new Set<EvidenceGapCategory>();
    const missing = new Set<EvidenceGapCategory>();
    const resolvedByUser = new Set<EvidenceGapCategory>();
    const deferredByUser = new Set<EvidenceGapCategory>();
    const questions: TargetedEvidenceQuestion[] = [];

    const savedForEntry = (context?.savedInterviews || []).filter((q) => q.entryId === entry.id);
    const ALL_CATEGORIES: EvidenceGapCategory[] = [
      "scale_operational_constraints",
      "performance_characteristics",
      "concurrency_consistency",
      "architecture_design",
      "database_architecture",
      "retrieval_evaluation",
      "testing_evaluation",
      "failure_handling",
      "api_integration",
      "deployment_ops",
      "algorithms",
    ];
    for (const sq of savedForEntry) {
      const matchedCat = ALL_CATEGORIES.find((cat) => sq.questionKey.startsWith(cat));
      if (!matchedCat) continue;
      if (sq.status === "answered") {
        resolvedByUser.add(matchedCat);
        present.add(matchedCat);
      } else if (sq.status === "dismissed") {
        deferredByUser.add(matchedCat);
      }
    }
    const isResolvedOrDeferred = (cat: EvidenceGapCategory): boolean =>
      resolvedByUser.has(cat) || deferredByUser.has(cat);

    const crossVault = findCrossEntryEvidence(
      entry,
      context?.allEntries || [entry],
      context?.savedInterviews || []
    );

    const evalEvidence =
      context?.evaluationEvidence ??
      extractEvaluationEvidenceFromFacts([
        ...(entry.facts || []),
        ...(entry.bullets || []).flatMap((b) => b.facts || []),
      ]);
    const evalAssessment = assessProjectEvaluationEvidence(evalEvidence, entry);

    // 1. Architecture and design decisions
    const explainsArchitecture =
      hasRecordedFact(entry, /architecture_design|approach_rationale|alternatives/i) ||
      /\b(?:local-first|vendor-neutral|serverless|edge-native|event-driven|hybrid|decoupled|micro-?service|acid\s+sqlite\s+state)\b/i.test(
        text
      );
    if (explainsArchitecture || isResolvedOrDeferred("architecture_design")) {
      present.add("architecture_design");
    } else if (!isResolvedOrDeferred("architecture_design")) {
      missing.add("architecture_design");
      questions.push(
        buildQuestion(entry, "arch_design", {
          category: "architecture_design",
          promptKind: "architectural_decisions",
          question: `Why did you structure "${entry.title}" around this architecture, and what alternative design did you intentionally pass over?`,
          whyItMatters:
            "Senior reviewers probe design judgment: explaining why a topology was chosen beats listing framework names.",
          metricOptional: true,
          exampleFormat:
            "e.g., 'Chose Cloudflare Workers + D1 + Queues over a persistent VPS to isolate slow Chromium PDF jobs from web API latency.'",
          priority: "high",
        })
      );
    }

    // 2. Algorithms and implementation mechanisms
    const mentionsAlgorithmContext =
      /\b(?:algorithm|topological|constraint|optimization|ranking|parsing|matching|schedul|routing|fallback|commit-parsing|search)\b/i.test(
        text
      ) || entry.entryType === "project";
    const explainsAlgorithmDepth =
      hasRecordedFact(entry, /algorithms?|logic|constraint/i) ||
      /\b(?:topological(?:\s+commit-parsing)?|constraint\s+optimization|deterministic\s+[\w-]+ranking|tf-?idf|cosine|dijkstra|bfs|dfs|astar|heuristic|scoring\s+formula)\b/i.test(
        text
      );
    if (explainsAlgorithmDepth || isResolvedOrDeferred("algorithms")) {
      present.add("algorithms");
    } else if (mentionsAlgorithmContext && !isResolvedOrDeferred("algorithms")) {
      missing.add("algorithms");
      questions.push(
        buildQuestion(entry, "algorithms", {
          category: "algorithms",
          promptKind: "architectural_decisions",
          question: `In "${entry.title}", what core algorithm, heuristic, or deterministic decision logic did you actually implement internally?`,
          whyItMatters:
            "Clarifies the genuine engineering logic inside your code rather than external API or library behavior.",
          metricOptional: true,
          exampleFormat:
            "e.g., 'Topologically ordered parent commits in TypeScript before extracting state deltas.'",
          priority: "high",
        })
      );
    }

    // 3. Database design and optimization
    const mentionsDatabase =
      /\b(?:postgres(?:ql)?|sqlite|mysql|redis|supabase|pgvector|d1|cloud ?sql|mongodb|prisma|drizzle|database|schema|storage)\b/i.test(
        text
      );
    const explainsDatabaseArchitecture =
      hasRecordedFact(entry, /database|schema|index|cache|acid|pool/i) ||
      /\b(?:connection\s+pooling|acid|index(?:ed|ing)|pgvector|foreign\s+key|normalization|migration|composite\s+index|cache|partition|wal)\b/i.test(
        text
      );
    if (explainsDatabaseArchitecture || isResolvedOrDeferred("database_architecture")) {
      present.add("database_architecture");
    } else if (mentionsDatabase && !isResolvedOrDeferred("database_architecture")) {
      missing.add("database_architecture");
      questions.push(
        buildQuestion(entry, "db_arch", {
          category: "database_architecture",
          promptKind: "architectural_decisions",
          question: `What database schema, indexing, caching, or query optimization decisions did you configure in "${entry.title}"?`,
          whyItMatters:
            "Naming a database engine alone does not verify schema normalization, indexing, or query performance.",
          metricOptional: true,
          exampleFormat:
            "e.g., 'Indexed (user_id, created_at) for feed queries and stored immutable snapshots per syllabus approval step.'",
          priority: "high",
          reusedVaultContext: crossVault.sharedHints[0] || null,
        })
      );
    }

    // 4. API contracts and integrations
    const mentionsApiOrProtocol =
      /\b(?:api|mcp|json-rpc|rest|webhook|workers|fastapi|next\.js|server|backend|chromium|r2|auth|qr)\b/i.test(
        text
      );
    const explainsApiDesign =
      hasRecordedFact(entry, /api|protocol|contract|auth|stdio/i) ||
      /\b(?:stdio\s+json-rpc|hmac-signed|schema\s+validation|zod|rate\s+limit|webhook|presigned|endpoint|middleware|rest(?:ful)?\s+api)\b/i.test(
        text
      );
    if (explainsApiDesign || isResolvedOrDeferred("api_integration")) {
      present.add("api_integration");
    } else if (mentionsApiOrProtocol && !isResolvedOrDeferred("api_integration")) {
      missing.add("api_integration");
      questions.push(
        buildQuestion(entry, "api_design", {
          category: "api_integration",
          promptKind: "architectural_decisions",
          question: `What API contracts, schema validation, authentication, or cross-service integration boundaries did you design in "${entry.title}"?`,
          whyItMatters:
            "Shows clean interface design and explicit error/validation contracts at system boundaries.",
          metricOptional: true,
          exampleFormat:
            "e.g., 'Validated multipart JSON payloads with Zod and returned signed R2 URLs after queue completion.'",
          priority: "medium",
        })
      );
    }

    // 5. Concurrency and consistency
    const mentionsConcurrency =
      /\b(?:concurren|lock|queues?|worker|multi-provider|collaborative|failover|real-?time|check-?in|webhooks?|async|parallel|distributed)\b/i.test(
        text
      );
    const explainsConcurrency =
      hasRecordedFact(entry, /concurren|lock|consisten|failover|idempoten|retry/i) ||
      /\b(?:distributed\s+locks?|idempoten|optimistic|pessimistic|atomic|acid|transaction|hmac-signed|mutex|dedup|dead-letter|queue\s+retry|session\s+failover)\b/i.test(
        text
      );
    if (explainsConcurrency || isResolvedOrDeferred("concurrency_consistency")) {
      present.add("concurrency_consistency");
    } else if (mentionsConcurrency && !isResolvedOrDeferred("concurrency_consistency")) {
      missing.add("concurrency_consistency");
      questions.push(
        buildQuestion(entry, "concurrency", {
          category: "concurrency_consistency",
          promptKind: "reliability_and_failure_rates",
          question: `How did "${entry.title}" maintain state consistency or prevent race conditions under concurrent requests/workers?`,
          whyItMatters:
            "Concurrency and consistency handling distinguishes resilient backend systems from single-user prototypes.",
          metricOptional: true,
          exampleFormat:
            "e.g., 'Used unique idempotency keys on queue messages so retried jobs never duplicate output records.'",
          priority: "high",
        })
      );
    }

    // 6. Performance and scalability
    const explainsPerformance =
      hasRecordedFact(entry, /performance|latency|throughput|speedup|time_saved|benchmark/i) ||
      /\b(?:latency|p95|p99|\d+\s*ms|\d+%|speedup|throughput|req\/s|rps|saved\s+\d+|cut\s+[\w\s]+by)\b/i.test(
        text
      );
    if (explainsPerformance || isResolvedOrDeferred("performance_characteristics")) {
      present.add("performance_characteristics");
    } else if (!isResolvedOrDeferred("performance_characteristics")) {
      missing.add("performance_characteristics");
      const isWorkflow = /\b(?:workflow|pdf|scheduling|authoring|sync|approval|curriculum)\b/i.test(text);
      questions.push(
        buildQuestion(entry, "performance", {
          category: "performance_characteristics",
          promptKind: isWorkflow ? "processing_time_saved" : "performance_improvement",
          question: isWorkflow
            ? `What turnaround time, latency, or manual processing bottleneck did "${entry.title}" measurably improve (or leave unmeasured)?`
            : `What runtime latency, memory budget, or throughput behavior did you observe in "${entry.title}"?`,
          whyItMatters:
            "Measured or qualitative performance characteristics anchor optimization claims credibly.",
          metricOptional: true,
          exampleFormat:
            "e.g., 'Offloaded Chromium PDF rendering to async queues keeping web API responses <200ms' (or mark Unknown/Not measured).",
          priority: entry.entryType === "experience" ? "high" : "medium",
        })
      );
    }

    // 7. Testing and evaluation (+ Retrieval evaluation specifically for AI/ML/RAG entries)
    const mentionsAiRetrieval =
      /\b(?:rag|embeddings?|vector|llm|llms|groq|nlp|retrieval|ml|machine\s+learning|classification|yield|pest|loan-risk|ranking)\b/i.test(
        text
      );
    const explainsRetrievalOrEval =
      evalAssessment.hasEvaluationEvidence ||
      hasRecordedFact(entry, /retrieval|eval|accuracy|dataset|chunk|prompt|model/i) ||
      /\b(?:chunk(?:ing|ed)|top-?k|hybrid\s+search|rerank|precision|recall|f1|accuracy|rmse|benchmark|eval(?:uation)?\s+(?:set|suite)|ground(?:ed|ing)\s+citation)\b/i.test(
        text
      );
    if (explainsRetrievalOrEval || isResolvedOrDeferred("retrieval_evaluation")) {
      present.add("retrieval_evaluation");
    } else if (mentionsAiRetrieval && !isResolvedOrDeferred("retrieval_evaluation")) {
      missing.add("retrieval_evaluation");
      const isTabular = /\b(?:yield|price|pest|loan-risk|classification|regression|scikit|tensorflow)\b/i.test(text);
      questions.push(
        buildQuestion(entry, "retrieval_eval", {
          category: "retrieval_evaluation",
          promptKind: isTabular ? "dataset_size" : "model_evaluation_metrics",
          question: isTabular
            ? `In "${entry.title}", what dataset size/sources trained or validated your ranking/ML models, and what failure cases did you observe?`
            : `In "${entry.title}", how were chunks/embeddings indexed and how did you verify retrieval accuracy or citation grounding?`,
          whyItMatters:
            "Concrete chunking, dataset, or qualitative validation details separate real AI systems from unvalidated prompt calls.",
          metricOptional: true,
          exampleFormat:
            "e.g., 'Checked 25 adversarial statutory queries manually for grounded statute links; no automated BLEU/F1 suite run yet.'",
          priority: "high",
        })
      );
    }

    const mentionsCrossIde = /\b13\+\s*ai\s*ides|\bides\b/i.test(text);
    const explainsTesting =
      evalAssessment.hasEvaluationEvidence ||
      hasRecordedFact(entry, /test|eval|verify|benchmark/i) ||
      /\b(?:unit\s+tests?|integration\s+tests?|vitest|jest|pytest|playwright|selenium|ci\s+testing|test\s+cases|0%\s*data\s*corruption)\b/i.test(
        text
      );
    if (explainsTesting || isResolvedOrDeferred("testing_evaluation")) {
      present.add("testing_evaluation");
    } else if (!isResolvedOrDeferred("testing_evaluation")) {
      missing.add("testing_evaluation");
      questions.push(
        buildQuestion(entry, "testing_eval", {
          category: "testing_evaluation",
          promptKind: "testing_validation",
          question: mentionsCrossIde
            ? `How did you validate "${entry.title}" compatibility across 13+ AI IDEs?`
            : `How did you test and validate "${entry.title}" before relying on it (unit/integration tests, manual scenarios, edge-case checks, or unmeasured)?`,
          whyItMatters:
            "Distinguishes verified testing methodology from simply deploying code and hoping it works.",
          metricOptional: true,
          exampleFormat:
            "e.g., 'Verified MCP initialize/tools/list/call flows manually across Cursor, Windsurf, and Claude Desktop' or describe automated tests.",
          priority: "high",
        })
      );
    }

    // 8. Failure handling and reliability
    const explainsFailureHandling =
      hasRecordedFact(entry, /failure|fallback|error|reliability|corruption|recovery/i) ||
      /\b(?:fallback|retry|failover|0%\s*(?:data\s+)?corruption|offline|intermittent|graceful|dead-letter|circuit|rollback|acid)\b/i.test(
        text
      );
    if (explainsFailureHandling || isResolvedOrDeferred("failure_handling")) {
      present.add("failure_handling");
    } else if (!isResolvedOrDeferred("failure_handling")) {
      missing.add("failure_handling");
      questions.push(
        buildQuestion(entry, "failure_handling", {
          category: "failure_handling",
          promptKind: "reliability_and_failure_rates",
          question: `What happens in "${entry.title}" when an upstream API, database call, queue job, or client network request fails?`,
          whyItMatters:
            "Failure-mode recovery demonstrates production engineering rigor even without large traffic benchmarks.",
          metricOptional: true,
          exampleFormat:
            "e.g., 'Queue retries up to 3 attempts with dead-letter logging; failed renders keep previous approved PDF version active.'",
          priority: "medium",
        })
      );
    }

    // 9. Deployment and operational constraints (paired cleanly with scale)
    const explainsDeploymentOps =
      hasRecordedFact(entry, /deployment|ops|constraints|scale|users|teams|participants|downloads/i) ||
      /\b(?:workers|wrangler|railway|vercel|docker|local-first|cli|npm\s+downloads|concurrent\s+users|offline\s+finalist|department)\b/i.test(
        text
      );
    if (explainsDeploymentOps || isResolvedOrDeferred("deployment_ops")) {
      present.add("deployment_ops");
    } else if (!isResolvedOrDeferred("deployment_ops")) {
      missing.add("deployment_ops");
      questions.push(
        buildQuestion(entry, "deployment_ops", {
          category: "deployment_ops",
          promptKind: "users_or_teams_served",
          question: `How was "${entry.title}" deployed or operated, and what real-world environment or user constraints shaped it?`,
          whyItMatters:
            "Captures operational constraints (cold starts, memory limits, offline laptops, college firewall/event burst) cleanly.",
          metricOptional: true,
          exampleFormat:
            "e.g., 'Built as zero-daemon local CLI runnable via npx within strict IDE stdio timeouts.'",
          priority: "medium",
        })
      );
    }

    const answeredEvidenceCount = [
      ...(entry.facts || []),
      ...(entry.bullets || []).flatMap((b) => b.facts || []),
    ].filter((f) => f.verificationStatus === "user_verified").length;

    const totalConsidered = present.size + missing.size;
    const completenessPct =
      totalConsidered === 0 ? 100 : Math.round((present.size / totalConsidered) * 100);

    const sortedQuestions = [...questions]
      .sort((a, b) => (a.priority === b.priority ? 0 : a.priority === "high" ? -1 : 1))
      .slice(0, maxQuestionsPerEntry);

    return {
      entryId: entry.id,
      entryType: entry.entryType,
      entryTitle: entry.title,
      organization: entry.organization,
      presentEvidence: Array.from(present),
      missingEvidence: Array.from(missing),
      targetedQuestions: sortedQuestions,
      answeredEvidenceCount,
      completenessPct,
      resolvedCategories: Array.from(resolvedByUser),
      deferredCategories: Array.from(deferredByUser),
      sharedVaultReferences: crossVault.sharedHints,
    };
  }

  /**
   * Generates a context-aware adaptive follow-up question depending directly on
   * what the user answered, never assuming unmentioned features or forcing numbers.
   */
  static generateFollowUpQuestion(params: {
    entryTitle: string;
    category: EvidenceGapCategory | string;
    initialQuestion: string;
    previousResponse: string;
    responseMode: EvidenceResponseMode;
  }): AdaptiveFollowUpResult {
    const { responseMode, previousResponse, category } = params;
    const clean = (previousResponse || "").trim();
    const lower = clean.toLowerCase();

    if (responseMode === "unknown") {
      return {
        followUpNeeded: false,
        followUpQuestion: null,
        sufficiency: "deferred",
        acknowledgedNote:
          "Recorded as unknown/unmeasured. No metric or claim will be fabricated on your resume.",
      };
    }

    if (responseMode === "not_applicable") {
      return {
        followUpNeeded: false,
        followUpQuestion: null,
        sufficiency: "not_applicable",
        acknowledgedNote:
          "Marked not applicable for this project/role so it will no longer appear as a gap.",
      };
    }

    if (responseMode === "skip") {
      return {
        followUpNeeded: false,
        followUpQuestion: null,
        sufficiency: "skipped",
        acknowledgedNote:
          "Skipped for now — saved cleanly so you can resume anytime without losing progress.",
      };
    }

    // Specific Scenario A: Manual compatibility testing across IDEs / clients / environments
    if (
      /\b(?:manual|manually)\b/i.test(lower) &&
      /\b(?:ide|ides|client|clients|editor|editors|browser|device|env|mcp)\b/i.test(lower)
    ) {
      return {
        followUpNeeded: true,
        followUpQuestion: /\bmcp\b|\bides?\b|ideos/i.test(`${lower} ${params.initialQuestion}`)
          ? "Did you test the same MCP operations across all IDEs? Were there differences in initialization, tool discovery, transport handling, or response formats?"
          : "Did you run the exact same user flows across every tested environment, and what initialization, request handling, or rendering differences appeared?",
        sufficiency: "needs_clarification",
        acknowledgedNote:
          "Manual testing noted — one brief follow-up clarifies test breadth and real observed incompatibilities.",
      };
    }

    // Scenario B: Short or unspecific manual testing response
    if (/\b(?:manual|manually|by hand|locally|quick test)\b/i.test(lower) && clean.split(/\s+/).length < 18) {
      return {
        followUpNeeded: true,
        followUpQuestion:
          "Which specific operations or failure scenarios did you verify manually, and did you catch any bugs or edge cases during testing?",
        sufficiency: "needs_clarification",
        acknowledgedNote: "Clarifying concrete scenarios tested turns manual testing into credible qualitative evidence.",
      };
    }

    // Scenario C: Database/cache answer without schema or invalidation details
    if (
      (category === "database_architecture" || /\b(?:index|cache|redis|sqlite|postgres|d1)\b/i.test(lower)) &&
      !/\b(?:ttl|invalidat|composite|primary|foreign|wal|pool|expire|evict)\b/i.test(lower) &&
      clean.split(/\s+/).length < 22
    ) {
      return {
        followUpNeeded: true,
        followUpQuestion: /\b(?:cache|redis)\b/i.test(lower)
          ? "How did you handle cache invalidation or cache misses so stale data never reached users?"
          : "Which query columns or access patterns drove that index or schema layout?",
        sufficiency: "needs_clarification",
        acknowledgedNote: "Good context — one follow-up captures the exact design constraint.",
      };
    }

    // Scenario D: AI / RAG answer without chunking / grounding / failure notes
    if (
      (category === "retrieval_evaluation" || /\b(?:rag|embedding|pgvector|chunk|llm|groq)\b/i.test(lower)) &&
      !/\b(?:chunk|top-?k|recall|citation|hallucinat|eval|fallback|threshold)\b/i.test(lower) &&
      clean.split(/\s+/).length < 24
    ) {
      return {
        followUpNeeded: true,
        followUpQuestion:
          "What chunking/top-k strategy or citation grounding check prevented ungrounded answers, and what retrieval failures did you observe?",
        sufficiency: "needs_clarification",
        acknowledgedNote: "Retrieval architecture captured — one follow-up checks grounding and limitations.",
      };
    }

    // Scenario E: Short generic answer without architectural detail
    if (responseMode === "short" || clean.split(/\s+/).length < 10) {
      return {
        followUpNeeded: true,
        followUpQuestion:
          "Can you add one concrete detail on what you built, what tradeoff or constraint shaped it, or how you verified it worked?",
        sufficiency: "needs_clarification",
        acknowledgedNote: "Recorded short answer; one concrete mechanism makes it usable on tailored resumes.",
      };
    }

    // Rich detailed answer -> sufficient as-is!
    return {
      followUpNeeded: false,
      followUpQuestion: null,
      sufficiency: "sufficient",
      acknowledgedNote:
        "Detailed technical evidence verified and saved with source provenance.",
    };
  }

  /**
   * Audits all experience and project entries in a user's Career Data Bank cleanly
   * with cross-vault deduplication and progressive completeness percentages.
   */
  static auditCareerBank(
    entries: BankEntry[],
    options?: {
      maxQuestionsPerEntry?: number;
      savedInterviews?: QuantificationQuestion[];
      evaluationEvidenceByEntry?: Map<string, ProjectEvaluationEvidence>;
    }
  ): CareerBankEvidenceAudit {
    const technicalEntries = (entries || []).filter(
      (e) => e.entryType === "experience" || e.entryType === "project"
    );
    const reports = technicalEntries.map((entry) =>
      this.auditEntry(entry, options?.maxQuestionsPerEntry ?? 3, {
        allEntries: entries,
        savedInterviews: options?.savedInterviews,
        evaluationEvidence: options?.evaluationEvidenceByEntry?.get(entry.id),
      })
    );

    const prioritizedQuestions = reports
      .flatMap((r) => r.targetedQuestions)
      .sort((a, b) => (a.priority === b.priority ? 0 : a.priority === "high" ? -1 : 1));

    const averageCompletenessPct =
      reports.length === 0
        ? 100
        : Math.round(reports.reduce((s, r) => s + r.completenessPct, 0) / reports.length);

    return {
      totalEntriesAudited: reports.length,
      totalGapsFound: reports.reduce((sum, r) => sum + r.missingEvidence.length, 0),
      highPriorityQuestionsCount: prioritizedQuestions.filter((q) => q.priority === "high").length,
      averageCompletenessPct,
      entries: reports,
      prioritizedQuestions,
    };
  }
}
