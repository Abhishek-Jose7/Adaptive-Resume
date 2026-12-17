import type { AchievementBullet, BankEntry, BulletFact } from "@/types/bank";
import type { ResumeBulletDoc, ResumeDoc } from "@/types/resume";
import {
  assessProjectEvaluationEvidence,
  extractEvaluationEvidenceFromFacts,
  type ProjectEvaluationEvidence,
} from "@/lib/intelligence/evaluationEvidence";

export type DefensibilityStatus = "defensible" | "needs_clarification" | "unsubstantiated";

export type ClaimArchetype =
  | "architecture_systems"
  | "optimization_performance"
  | "ai_ml_retrieval"
  | "implementation_feature"
  | "coordination_leadership";

export type DefenseDimensionKey =
  | "why_approach"
  | "alternatives"
  | "problem_solved"
  | "testing_verification"
  | "source_evidence";

export interface BulletDefenseBreakdown {
  bulletId: string;
  entryId?: string;
  entryTitle: string;
  bulletText: string;
  claimArchetype: ClaimArchetype;
  applicableCriteria: DefenseDimensionKey[];
  defensibilityStatus: DefensibilityStatus;
  whatWasImplemented: string;
  whyApproachSelected: string | null;
  alternativesConsidered: string | null;
  technicalProblemSolved: string | null;
  howItWasTested: string | null;
  supportingEvidence: string[];
  missingDefenseDimensions: DefenseDimensionKey[];
  clarifyingQuestions: string[];
}

export interface DocumentDefensibilityReport {
  totalBulletsReviewed: number;
  defensibleCount: number;
  needsClarificationCount: number;
  unsubstantiatedCount: number;
  defensibilityScore: number; // 0 to 100
  bullets: BulletDefenseBreakdown[];
}

function findFactByKey(facts: BulletFact[], pattern: RegExp): BulletFact | undefined {
  return facts.find((f) => pattern.test(f.factKey) || pattern.test(f.factType));
}

function classifyClaimArchetype(text: string, facts: BulletFact[]): {
  archetype: ClaimArchetype;
  applicableCriteria: DefenseDimensionKey[];
} {
  const clean = text.trim();

  // Coordination / leadership / hackathon event operations do NOT require alternatives/test harnesses
  if (
    /^(?:Organised|Coordinated|Managed|Supported|Led\s+(?:registration|outreach|operations|logistics))\b/i.test(
      clean
    ) &&
    !/\b(?:Redis|PostgreSQL|SQLite|React|Next\.js|Prisma|Docker|RAG|Embeddings|API|Workers)\b/i.test(clean)
  ) {
    return {
      archetype: "coordination_leadership",
      applicableCriteria: ["problem_solved", "source_evidence"],
    };
  }

  // Optimization / concurrency / latency claims require why + problem + testing/evidence
  if (
    /\b(?:optimized|throughput|latency|p95|distributed locks?|connection pooling|0%\s*(?:data\s+)?corruption|fallback|acid|failover|topological)\b/i.test(
      clean
    )
  ) {
    return {
      archetype: "optimization_performance",
      applicableCriteria: ["why_approach", "problem_solved", "testing_verification", "source_evidence"],
    };
  }

  // AI / ML / RAG claims require why/problem + evaluation/testing + source evidence
  if (/\b(?:rag|embeddings?|pgvector|llm|groq|ml|machine learning|prediction|retrieval)\b/i.test(clean)) {
    return {
      archetype: "ai_ml_retrieval",
      applicableCriteria: ["why_approach", "problem_solved", "testing_verification", "source_evidence"],
    };
  }

  // Complex multi-component systems architecture (e.g., Workers + D1 + Queues + Chromium, MCP stdio RPC)
  if (
    /^(?:Architected|Designed)\b|\b(?:serverless|edge-native|mcp|json-rpc|continuity layer)\b/i.test(clean) ||
    facts.some((f) => /architecture|alternatives/i.test(f.factKey))
  ) {
    return {
      archetype: "architecture_systems",
      applicableCriteria: ["why_approach", "alternatives", "problem_solved", "testing_verification", "source_evidence"],
    };
  }

  // Standard feature / platform implementation (e.g., Next.js + Prisma council portal, itinerary planner)
  return {
    archetype: "implementation_feature",
    applicableCriteria: ["why_approach", "problem_solved", "source_evidence"],
  };
}

function extractTechStackMentions(text: string): string[] {
  const matches =
    text.match(
      /\b(?:Next\.js|React|TypeScript|JavaScript|Python|SQLite|PostgreSQL|Redis|Supabase|pgvector|Cloudflare\s+Workers|Cloudflare\s+D1|Workers|D1|R2|Queues|Chromium|Docker|Prisma|Drizzle|FastAPI|Node\.js|Flutter|RAG|LLMs?|Embeddings|MCP|JSON-RPC(?:\s+2\.0)?|HMAC|QR|Git|Playwright|Selenium|Railway|Groq)\b/gi
    ) || [];
  return Array.from(new Set(matches.map((m) => m.trim())));
}

function extractProblemClause(text: string): string | null {
  const explicitPatterns = [
    /\bto\s+(?:prevent|avoid|resolve|eliminate|reduce|handle|keep|make|support)\s+([^.;,]+)/i,
    /\bfor\s+(?:syllabus\s+management[^.;]+|grounded\s+statutory\s+guidance|intermittent\s+connectivity|multi-day[^.;]+|Bit\s*n\s*Build[^.;]+|Unplug[^.;]+)/i,
    /\b(?:with\s+0%\s+data\s+corruption|at\s+<\d+ms\s+p95\s+latency|under\s+intermittent\s+connectivity|across\s+\d[\d,]*\+?\s+(?:AI\s+IDEs|colleges|teams|participants))\b/i,
    /\bsupporting\s+\d[\d,]*\+?\s+(?:concurrent\s+users|online\s+teams|participants|teams)[^.;,]*/i,
  ];
  for (const p of explicitPatterns) {
    const m = text.match(p);
    if (m?.[0]) return m[0].replace(/^to\s+/i, "").trim();
  }
  return null;
}

function extractRationaleClause(text: string): string | null {
  const m = text.match(
    /\b(?:using|with|via|including)\s+([^.;]+?)(?=\s+(?:to|for|supporting|across|at|with\s+0%|$)|[.;])/i
  );
  if (m?.[1] && m[1].trim().length >= 8) {
    return `Selected ${m[1].trim()}`;
  }
  return null;
}

function extractTestingEvidence(
  text: string,
  evalEvidence?: ProjectEvaluationEvidence | null
): string | null {
  if (evalEvidence) {
    const assess = assessProjectEvaluationEvidence(evalEvidence);
    if (assess.hasEvaluationEvidence) {
      return assess.evidenceSummary;
    }
  }
  const testMentions = text.match(
    /\b(?:playwright|selenium|vitest|jest|pytest|unit\s+tests?|integration\s+tests?|load\s+tests?|end-to-end|eval(?:uation)?\s+set|0%\s*(?:data\s+)?corruption|live\s+(?:event|hackathon|production)\s+(?:load|check-in|validation))\b/gi
  );
  if (testMentions && testMentions.length > 0) {
    return Array.from(new Set(testMentions)).join(", ");
  }
  if (/\bsupporting\s+259\s+online\s+teams|\bsupporting\s+\d[\d,]*\+\s*(?:concurrent\s+users|teams)\b/i.test(text)) {
    return "Observed under live event/user traffic (attach test logs or failure notes if probed)";
  }
  return null;
}

/**
 * Context-aware Interview Claim Defensibility Engine (Phase 3).
 *
 * Determines which defense criteria actually apply to each claim archetype
 * (e.g., coordination/scale accomplishments do not require alternative-DB tradeoffs)
 * and resolves criteria dynamically from Career Vault `bulletFacts` and
 * `ProjectEvaluationEvidence`.
 */
export class ClaimDefensibilityEngine {
  static reviewBullet(params: {
    bulletId: string;
    entryId?: string;
    entryTitle: string;
    text: string;
    facts?: BulletFact[];
    sourceBulletIds?: string[];
    sourceFactIds?: string[];
    sourceId?: string | null;
    bankEntries?: BankEntry[];
  }): BulletDefenseBreakdown {
    const facts = params.facts || [];
    const text = (params.text || "").trim();
    const techs = extractTechStackMentions(text);

    const matchedBankBullets: AchievementBullet[] = [];
    const allEntryFacts: BulletFact[] = [...facts];
    if (params.bankEntries && params.bankEntries.length > 0) {
      for (const entry of params.bankEntries) {
        if (entry.id === params.entryId && entry.facts) {
          allEntryFacts.push(...entry.facts);
        }
        for (const b of entry.bullets || []) {
          if (
            params.sourceBulletIds?.includes(b.id) ||
            b.id === params.bulletId ||
            b.text.trim().toLowerCase() === text.toLowerCase()
          ) {
            matchedBankBullets.push(b);
            if (b.facts) allEntryFacts.push(...b.facts);
          }
        }
      }
    }

    const combinedTextForFacts = [text, ...matchedBankBullets.map((b) => b.text)].join(" ");
    const evalEvidence = extractEvaluationEvidenceFromFacts(allEntryFacts);
    const { archetype, applicableCriteria } = classifyClaimArchetype(combinedTextForFacts, allEntryFacts);

    const whyFact = findFactByKey(allEntryFacts, /why|rationale|decision|approach|architecture/i);
    const altFact = findFactByKey(allEntryFacts, /alternative|tradeoff|considered|rejected/i);
    const probFact = findFactByKey(allEntryFacts, /problem|bottleneck|constraint|scale/i);
    const testFact = findFactByKey(allEntryFacts, /test|verify|benchmark|eval|validation/i);

    const whatWasImplemented =
      techs.length > 0 ? `${techs.join(", ")} — ${text}` : text;

    const whyApproachSelected = whyFact?.valueText || extractRationaleClause(combinedTextForFacts);
    const alternativesConsidered = altFact?.valueText || null;
    const technicalProblemSolved = probFact?.valueText || extractProblemClause(combinedTextForFacts);
    const howItWasTested = testFact?.valueText || extractTestingEvidence(combinedTextForFacts, evalEvidence);

    const supportingEvidence: string[] = [];
    const metrics =
      combinedTextForFacts.match(
        /(?:<\s*\d+\s*ms|\b\d[\d.,]*(?:\+|%|x|ms|s)(?=$|[\s.,;)])|\b\d[\d,]*\s*(?:concurrent\s+users|users|teams|participants|downloads|AI\s+IDEs|online\s+teams|offline\s+finalist\s+teams))/gi
      ) || [];
    for (const m of metrics) supportingEvidence.push(`Metric in text: ${m.trim()}`);
    for (const bf of allEntryFacts) {
      if (bf.factType === "evaluation_evidence") {
        if (evalEvidence) {
          supportingEvidence.push(`Evaluation record: ${evalEvidence.testMethodology}`);
        }
        continue;
      }
      supportingEvidence.push(
        `${bf.verificationStatus === "user_verified" ? "Verified" : "Recorded"} fact (${bf.factKey}): ${bf.valueText}`
      );
    }
    if ((params.sourceBulletIds && params.sourceBulletIds.length > 0) || params.sourceId || matchedBankBullets.length > 0) {
      supportingEvidence.push(
        `Source provenance: ${params.sourceBulletIds?.join(", ") || matchedBankBullets.map((b) => b.id).join(", ") || params.sourceId}`
      );
    }

    // Evaluate ONLY criteria genuinely applicable to this claim's archetype!
    const missingDefenseDimensions: DefenseDimensionKey[] = [];
    const clarifyingQuestions: string[] = [];

    const checkApplicable = (key: DefenseDimensionKey) => applicableCriteria.includes(key);

    if (checkApplicable("why_approach") && !whyApproachSelected) {
      missingDefenseDimensions.push("why_approach");
      clarifyingQuestions.push("Why was this technical approach selected over simpler setups?");
    }
    if (checkApplicable("alternatives") && !alternativesConsidered) {
      missingDefenseDimensions.push("alternatives");
      clarifyingQuestions.push("What alternative architectures or tools did you evaluate and reject, and why?");
    }
    if (checkApplicable("problem_solved") && !technicalProblemSolved) {
      missingDefenseDimensions.push("problem_solved");
      clarifyingQuestions.push("What specific failure mode, bottleneck, or user constraint made this change necessary?");
    }
    if (checkApplicable("testing_verification") && !howItWasTested) {
      missingDefenseDimensions.push("testing_verification");
      clarifyingQuestions.push("How did you verify correctness, edge cases, or performance (manual or automated)?");
    }
    if (checkApplicable("source_evidence") && supportingEvidence.length === 0) {
      missingDefenseDimensions.push("source_evidence");
      clarifyingQuestions.push("What concrete observation, log, benchmark, or repo artifact supports this claim?");
    }

    let defensibilityStatus: DefensibilityStatus = "defensible";
    if (supportingEvidence.length === 0) {
      defensibilityStatus = "unsubstantiated";
    } else if (missingDefenseDimensions.length >= 1) {
      defensibilityStatus = "needs_clarification";
    }

    return {
      bulletId: params.bulletId,
      entryId: params.entryId,
      entryTitle: params.entryTitle,
      bulletText: text,
      claimArchetype: archetype,
      applicableCriteria,
      defensibilityStatus,
      whatWasImplemented,
      whyApproachSelected,
      alternativesConsidered,
      technicalProblemSolved,
      howItWasTested,
      supportingEvidence: Array.from(new Set(supportingEvidence)),
      missingDefenseDimensions,
      clarifyingQuestions,
    };
  }

  static reviewResumeDoc(
    doc: ResumeDoc,
    bankEntries: BankEntry[] = []
  ): DocumentDefensibilityReport {
    const bullets: BulletDefenseBreakdown[] = [];

    for (const exp of doc.experience || []) {
      for (const b of exp.bullets || []) {
        bullets.push(
          this.reviewBullet({
            bulletId: b.id,
            entryId: exp.id,
            entryTitle: `${exp.position} @ ${exp.company}`,
            text: b.text,
            sourceBulletIds: b.sourceBulletIds,
            sourceFactIds: b.sourceFactIds,
            bankEntries,
          })
        );
      }
    }

    for (const proj of doc.projects || []) {
      for (const b of (proj.bullets || []).filter((item: ResumeBulletDoc) => !item.text.includes(" | "))) {
        bullets.push(
          this.reviewBullet({
            bulletId: b.id,
            entryId: proj.id,
            entryTitle: proj.name,
            text: b.text,
            sourceBulletIds: b.sourceBulletIds,
            sourceFactIds: b.sourceFactIds,
            bankEntries,
          })
        );
      }
    }

    const defensibleCount = bullets.filter((b) => b.defensibilityStatus === "defensible").length;
    const needsClarificationCount = bullets.filter((b) => b.defensibilityStatus === "needs_clarification").length;
    const unsubstantiatedCount = bullets.filter((b) => b.defensibilityStatus === "unsubstantiated").length;
    const total = bullets.length;
    const score =
      total === 0
        ? 0
        : Math.round(((defensibleCount * 1.0 + needsClarificationCount * 0.5) / total) * 100);

    return {
      totalBulletsReviewed: total,
      defensibleCount,
      needsClarificationCount,
      unsubstantiatedCount,
      defensibilityScore: score,
      bullets,
    };
  }

  static reviewVaultEntry(entry: BankEntry, allEntries?: BankEntry[]): BulletDefenseBreakdown[] {
    if (entry.entryType !== "experience" && entry.entryType !== "project") return [];
    return (entry.bullets || [])
      .filter((b) => !b.text.includes(" | "))
      .map((b) =>
        this.reviewBullet({
          bulletId: b.id,
          entryId: entry.id,
          entryTitle: entry.organization ? `${entry.title} @ ${entry.organization}` : entry.title,
          text: b.text,
          facts: b.facts || [],
          sourceId: b.sourceId,
          bankEntries: allEntries || [entry],
        })
      );
  }
}
