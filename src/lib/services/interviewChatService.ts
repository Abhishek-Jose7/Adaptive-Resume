import { z } from "zod";
import { ProviderFactory } from "@/lib/ai/providerFactory";
import type { LlmProvider } from "@/lib/ai/providerInterface";
import { CredentialService } from "./credentialService";
import type { BankEntry } from "@/types/bank";
import type { ResumeDoc } from "@/types/resume";
import { normalizeResumeForExport } from "@/lib/export/docNormalizer";
import { ResumeStructuringService } from "@/lib/parsers/resumeStructuringService";
import { personalizeRoleFitText } from "@/lib/services/roleFitComparisonService";
import {
  ROLE_FIT_TAXONOMY,
  SOFT_SKILL_TAXONOMY,
  extractRoleTitleFromJd,
  type RoleFitSkillRule,
} from "@/lib/scoring/roleFitInsight";

export type InterviewChatMode = "mock_griller" | "active_qa" | "system_design";
export type InterviewChatAction = "kickoff" | "message" | "hint" | "model_answer" | "next_question";

export interface InterviewChatHistoryTurn {
  role: "user" | "assistant";
  content: string;
  questionAsked?: string;
  topic?: string;
}

export interface InterviewQaCard {
  id: string;
  category: "Technical Deep-Dive" | "System Architecture" | "Behavioral (STAR)" | "Gap Defense";
  topic: string;
  sourceTitle: string;
  difficulty: "Core" | "Senior Probe" | "Curveball";
  question: string;
  whyInterviewerAsks: string;
  sampleAnswer: string;
  followUpProbe: string;
}

export interface InterviewEvaluation {
  verdict: "Strong Answer" | "Solid Base · Needs Sharpening" | "Needs Concrete Proof";
  scoreOutOf10: number;
  whatWorked: string[];
  whatToSharpen: string[];
  modelAnswer: string;
}

export interface ResumeProjectLinkItem {
  id: string;
  title: string;
  entryType: "project" | "experience";
  subtitle?: string | null;
  matchedJdSkills: string[];
  resumeBullets: string[];
  vaultMatchTitle?: string | null;
  extraVaultHooks: string[];
  interviewHook: string;
}

export interface JdRequirementLinkItem {
  skill: string;
  status: "on_resume" | "in_vault_only" | "gap";
  linkedProjectTitles: string[];
  guidance: string;
}

export interface InterviewAlignmentMap {
  roleTitle: string;
  resumeLabel: string | null;
  hasJd: boolean;
  hasSubmittedResume: boolean;
  overallConnectionSummary: string;
  projectLinks: ResumeProjectLinkItem[];
  jdRequirementLinks: JdRequirementLinkItem[];
  focusProjectTitles: string[];
}

export interface InterviewCoachReply {
  providerLabel: string;
  modelName: string | null;
  source: "ai_grounded" | "deterministic_fallback";
  headline: string;
  message: string;
  evaluation?: InterviewEvaluation | null;
  nextQuestion: {
    question: string;
    topic: string;
    whyAsked: string;
    hint: string;
  };
  talkingPoints: string[];
  suggestedReplies: string[];
  qaDeck?: InterviewQaCard[];
  alignmentMap?: InterviewAlignmentMap;
}

const LlmCoachReplySchema = z.object({
  headline: z.string().min(3).max(160),
  message: z.string().min(10).max(2400),
  evaluation: z
    .object({
      verdict: z
        .enum(["Strong Answer", "Solid Base · Needs Sharpening", "Needs Concrete Proof"])
        .catch("Solid Base · Needs Sharpening"),
      scoreOutOf10: z.coerce.number().min(1).max(10).catch(7),
      whatWorked: z.array(z.string()).max(5).default([]),
      whatToSharpen: z.array(z.string()).max(5).default([]),
      modelAnswer: z.string().min(10).max(1800),
    })
    .nullable()
    .optional(),
  nextQuestion: z.object({
    question: z.string().min(8).max(600),
    topic: z.string().min(2).max(100),
    whyAsked: z.string().min(4).max(300),
    hint: z.string().min(4).max(400),
  }),
  talkingPoints: z.array(z.string()).max(6).default([]),
  suggestedReplies: z.array(z.string()).max(6).default([]),
  qaDeck: z
    .array(
      z.object({
        id: z.string().min(1).max(60).optional(),
        category: z
          .enum(["Technical Deep-Dive", "System Architecture", "Behavioral (STAR)", "Gap Defense"])
          .catch("Technical Deep-Dive"),
        topic: z.string().min(2).max(80),
        sourceTitle: z.string().min(2).max(120),
        difficulty: z.enum(["Core", "Senior Probe", "Curveball"]).catch("Core"),
        question: z.string().min(8).max(400),
        whyInterviewerAsks: z.string().min(4).max(260),
        sampleAnswer: z.string().min(10).max(1500),
        followUpProbe: z.string().min(6).max(300),
      })
    )
    .max(8)
    .optional(),
});

function formatAiProviderLabel(providerName: string, modelName?: string | null): string {
  const model = (modelName || "").trim();
  if (!model) return `AI · ${providerName}`;
  const lower = model.toLowerCase();
  if (lower.includes(":free") || lower.startsWith("openrouter/")) {
    return `AI · OpenRouter (${model})`;
  }
  if (providerName.toLowerCase() === "groq") return `AI · Groq (${model})`;
  if (providerName.toLowerCase() === "openrouter") return `AI · OpenRouter (${model})`;
  if (providerName.toLowerCase() === "gemini") return `AI · Gemini (${model})`;
  return `AI · ${providerName} (${model})`;
}

function shortEntryName(entry: BankEntry): string {
  return (entry.title || "Your work").split(/\s+[—–-]\s+/)[0].trim();
}

function sanitizeCoachLeadMessage(rawMessage: string, fallbackLead: string): string {
  const clean = personalizeRoleFitText(rawMessage).replace(/\s+/g, " ").trim();
  if (!clean) return fallbackLead;
  // Remove embedded question sentences so the user only sees ONE clear question inside nextQuestion.question
  const sentences = clean.split(/(?<=[.!?])\s+/);
  const nonQuestionSentences = sentences.filter((s) => !s.includes("?"));
  const joined = nonQuestionSentences.join(" ").trim();
  return joined.length >= 12 ? joined : fallbackLead;
}

function extractEntryMetrics(entry: BankEntry): string[] {
  const metrics: string[] = [];
  const texts = [
    entry.descriptionContext || "",
    ...(entry.bullets || []).map((b) => b.text),
    ...(entry.facts || []).map((f) => f.valueText),
    ...(entry.bullets || []).flatMap((b) => (b.facts || []).map((f) => f.valueText)),
  ];
  for (const t of texts) {
    const matches =
      t.match(/(?:<\s*)?\d[\d,.]*\+?\s*(?:ms|s|%|x|k|m|downloads|users|clones|stars|participants|teams|ides|days|months)/gi) ||
      [];
    for (const m of matches) {
      const clean = m.trim();
      if (clean && !metrics.includes(clean)) metrics.push(clean);
    }
  }
  return metrics.slice(0, 6);
}

function extractEntryTools(entry: BankEntry): string[] {
  const blob = [
    entry.title,
    entry.descriptionContext || "",
    ...(entry.bullets || []).map((b) => b.text),
  ].join(" \n ");

  const found: string[] = [];
  for (const rule of ROLE_FIT_TAXONOMY) {
    if (rule.pattern.test(blob) && !found.includes(rule.canonical)) {
      found.push(rule.canonical);
    }
  }
  return found.slice(0, 6);
}

function isSubstantiveBullet(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return false;
  if (!trimmed.includes("|")) return true;
  const segments = trimmed.split("|").map((s) => s.trim()).filter(Boolean);
  return !(segments.length >= 2 && segments.every((seg) => seg.split(/\s+/).length <= 3));
}

function buildProbeForBullet(entry: BankEntry, bulletText: string, tools: string[]): {
  question: string;
  whyAsked: string;
  followUpProbe: string;
  sampleAnswer: string;
  difficulty: "Core" | "Senior Probe" | "Curveball";
  category: InterviewQaCard["category"];
} {
  const name = shortEntryName(entry);
  const metrics = extractEntryMetrics(entry);
  const lower = `${entry.title} ${entry.descriptionContext || ""} ${bulletText}`.toLowerCase();

  if (/\b(redis|lock|throughput|p95|latency|concurrency)\b/i.test(lower)) {
    return {
      category: "System Architecture",
      difficulty: "Senior Probe",
      question: `In ${name}, you wrote "${bulletText}". What race condition were you solving, how did Redis lock expiry/fencing prevent deadlocks or double execution, and how did you verify the latency improvement?`,
      whyAsked: "Tests real distributed concurrency judgment rather than keyword dropping.",
      followUpProbe: "What happens if the worker pauses past the Redis TTL right before committing to the DB?",
      sampleAnswer: `In ${name}, we were protecting critical request paths from concurrent double-writes while keeping tail latency low. Specifically, ${bulletText} Moving coordination cleanly with bounded lock lifetimes and indexing bottlenecks kept p95 latency well within target${metrics.length ? ` (${metrics[0]})` : ""}.`,
    };
  }

  if (/\b(sqlite|acid|postgres|postgresql|prisma|d1|database)\b/i.test(lower)) {
    return {
      category: "Technical Deep-Dive",
      difficulty: "Senior Probe",
      question: `On ${name}, walk me through your persistence layer (${bulletText}). Why did you choose that storage model, how did you preserve transactional integrity under concurrent operations, and when would it stop scaling?`,
      whyAsked: "Checks storage trade-offs, locking/isolation behavior, and scaling limits.",
      followUpProbe: "At 100x write concurrency, what exact migration or partitioning bottleneck hits first?",
      sampleAnswer: `For ${name}, predictability and transactional integrity mattered first: ${bulletText} Using explicit transactions/ACID guarantees kept state consistent across rapid updates without corrupting records${metrics.length ? `, supporting ${metrics.join(", ")}` : ""}.`,
    };
  }

  if (/\b(rag|embeddings?|llm|groq|agent|mcp|json-rpc|prompt)\b/i.test(lower)) {
    return {
      category: "Technical Deep-Dive",
      difficulty: "Senior Probe",
      question: `Walk me through ${name}: "${bulletText}". What happened when retrieval returned noisy context or the model drifted/hallucinated, and how did you verify answer quality cleanly?`,
      whyAsked: "Evaluates production AI engineering: context failure modes, evals, and deterministic guardrails.",
      followUpProbe: "If you had to add an automated eval harness for that pipeline tomorrow, what 3 failure modes would you test first?",
      sampleAnswer: `In ${name}, I grounded generation on retrieved context rather than raw model memory: ${bulletText} Keeping inputs structured and constraining outputs to verified retrieved sources reduced drift${tools.length ? ` across ${tools.slice(0, 4).join(", ")}` : ""}.`,
    };
  }

  if (/\b(1,?\d{3}\+|participants|teams|hackathon|unplug|club|council)\b/i.test(lower)) {
    return {
      category: "Behavioral (STAR)",
      difficulty: "Core",
      question: `Tell me about handling ambiguity and operational scale in ${name} (${bulletText}). What broke right before or during launch, and how did you make trade-offs under live user pressure?`,
      whyAsked: "Tests ownership under ambiguity, communication, and execution speed.",
      followUpProbe: "Looking back, which single technical bottleneck would you redesign before the next cohort?",
      sampleAnswer: `At ${name}, we had to ship reliable event workflows for live student teams under tight deadlines: ${bulletText} Focusing on reliability for the critical path first let us absorb peak traffic cleanly.`,
    };
  }

  return {
    category: entry.entryType === "experience" ? "Behavioral (STAR)" : "Technical Deep-Dive",
    difficulty: "Core",
    question: `Walk me through ${name}: "${bulletText}". What was the hardest technical or product trade-off you had to make yourself, and how did you validate it worked?`,
    whyAsked: "Separates personal engineering ownership from passive project descriptions.",
    followUpProbe: "What single assumption in your first design turned out wrong once real users hit it?",
    sampleAnswer: `In ${name}, I focused directly on shipping working end-to-end behavior: ${bulletText}${metrics.length ? ` The measurable result included ${metrics.join(", ")}.` : ""}`,
  };
}

function normalizeMatchStr(input: string): string {
  return (input || "")
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

const CROSS_DOMAIN_JD_RULES: RoleFitSkillRule[] = [
  { canonical: "Terraform", aliases: ["Terraform", "IaC"], pattern: /\b(terraform|infrastructure as code|iac)\b/i, category: "tool" },
  { canonical: "Figma", aliases: ["Figma"], pattern: /\bfigma\b/i, category: "tool" },
  { canonical: "Power BI", aliases: ["Power BI"], pattern: /\bpower\s*bi\b/i, category: "tool" },
  { canonical: "Tableau", aliases: ["Tableau"], pattern: /\btableau\b/i, category: "tool" },
  { canonical: "Excel", aliases: ["Excel", "Spreadsheets"], pattern: /\bexcel\b/i, category: "tool" },
  { canonical: "Financial Modeling", aliases: ["Financial Modeling", "Forecasting"], pattern: /\b(financial\s+modeling|forecasting|variance\s+analysis|budgeting)\b/i, category: "domain" },
  { canonical: "CRM / Salesforce", aliases: ["CRM", "Salesforce", "HubSpot"], pattern: /\b(crm|salesforce|hubspot)\b/i, category: "tool" },
  { canonical: "SEO / Content Strategy", aliases: ["SEO", "Content Strategy"], pattern: /\b(seo|search\s+engine\s+optimization|content\s+strategy)\b/i, category: "domain" },
  { canonical: "A/B Testing", aliases: ["A/B Testing", "Experimentation"], pattern: /\b(a\/b\s+testing|split\s+testing|experimentation)\b/i, category: "domain" },
  { canonical: "Product Roadmapping", aliases: ["Roadmapping", "PRDs"], pattern: /\b(roadmap(?:ping)?|prd|product\s+requirements)\b/i, category: "domain" },
  { canonical: "HIPAA Compliance", aliases: ["HIPAA", "Clinical"], pattern: /\b(hipaa|clinical\s+documentation|ehr)\b/i, category: "domain" },
];

function collectJdRequirementRules(targetJdText?: string | null): RoleFitSkillRule[] {
  const trimmed = (targetJdText || "").trim();
  if (trimmed.length < 15) return [];

  const rules: RoleFitSkillRule[] = [];
  const seen = new Set<string>();

  for (const rule of [...ROLE_FIT_TAXONOMY, ...CROSS_DOMAIN_JD_RULES]) {
    if (!rule.pattern.test(trimmed)) continue;
    const key = rule.canonical.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    rules.push(rule);
  }

  // Include soft/cross-disciplinary capabilities when technical domain rules are sparse or for balance
  const maxSoft = rules.length < 3 ? 5 : 3;
  let softAdded = 0;
  for (const rule of SOFT_SKILL_TAXONOMY) {
    if (softAdded >= maxSoft) break;
    if (!rule.pattern.test(trimmed)) continue;
    const key = rule.canonical.toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    rules.push(rule);
    softAdded++;
  }

  return rules.slice(0, 12);
}

interface RawWorkItem {
  id: string;
  entryType: "project" | "experience";
  title: string;
  subtitle: string | null;
  bullets: string[];
  rawSearchBlob: string;
}

function extractSubmittedResumeData(params: {
  resumeDoc?: ResumeDoc | null;
  resumeTitle?: string | null;
  submittedResumeText?: string | null;
  vaultEntries: BankEntry[];
}): {
  hasSubmittedResume: boolean;
  resumeLabel: string | null;
  items: RawWorkItem[];
  fullText: string;
} {
  const { resumeDoc, resumeTitle, submittedResumeText, vaultEntries } = params;

  if (resumeDoc) {
    const norm = normalizeResumeForExport(resumeDoc);
    const items: RawWorkItem[] = [];

    for (const proj of norm.projects || []) {
      const bullets = (proj.bullets || [])
        .map((b) => (typeof b === "string" ? b : b.text || "").trim())
        .filter((t) => t.length > 0 && isSubstantiveBullet(t));
      const stackHint =
        (proj.bullets || [])
          .map((b) => (typeof b === "string" ? b : b.text || "").trim())
          .find((t) => t.length > 0) || "";
      items.push({
        id: proj.id || `res_proj_${items.length + 1}`,
        entryType: "project",
        title: proj.name || "Project",
        subtitle: proj.role || proj.description || (stackHint !== bullets[0] ? stackHint : null) || null,
        bullets,
        rawSearchBlob: [proj.name, proj.role, proj.description, ...bullets, stackHint]
          .filter(Boolean)
          .join(" \n "),
      });
    }

    for (const exp of norm.experiences || []) {
      const bullets = (exp.bullets || [])
        .map((b) => (typeof b === "string" ? b : b.text || "").trim())
        .filter((t) => t.length > 0 && isSubstantiveBullet(t));
      items.push({
        id: exp.id || `res_exp_${items.length + 1}`,
        entryType: "experience",
        title: exp.position || "Experience",
        subtitle: exp.company || null,
        bullets,
        rawSearchBlob: [exp.position, exp.company, exp.location, ...bullets].filter(Boolean).join(" \n "),
      });
    }

    const skillNames = (norm.skills || []).map((s) => s.name).filter(Boolean).join(", ");
    const fullText = [
      norm.candidateName,
      norm.headline,
      norm.summary,
      skillNames,
      ...items.map((i) => `${i.title} ${i.subtitle || ""} ${i.rawSearchBlob}`),
    ]
      .filter(Boolean)
      .join("\n");

    return {
      hasSubmittedResume: true,
      resumeLabel: resumeTitle?.trim() || (norm.headline ? `Tailored Resume (${norm.headline})` : "Generated Resume"),
      items,
      fullText,
    };
  }

  const cleanText = (submittedResumeText || "").trim();
  if (cleanText.length >= 20) {
    const structured = ResumeStructuringService.structureResumeText(cleanText, "Submitted Resume");
    const items: RawWorkItem[] = structured
      .filter((s) => s.entryType === "project" || s.entryType === "experience")
      .map((s, idx) => ({
        id: `sub_${s.entryType}_${idx + 1}`,
        entryType: s.entryType === "project" ? "project" : "experience",
        title: s.title,
        subtitle: s.organization || s.descriptionContext || null,
        bullets: (s.bullets || []).map((b) => b.trim()).filter((b) => b.length > 0 && isSubstantiveBullet(b)),
        rawSearchBlob: [s.title, s.organization, s.descriptionContext, ...(s.bullets || [])]
          .filter(Boolean)
          .join(" \n "),
      }));

    // Supplement tight single-newline "Project Title | Tech, Stack" lines if the structurer merged them
    const isAlreadyCaptured = (candidateTitle: string) => {
      const key = normalizeMatchStr(candidateTitle);
      if (!key) return true;
      return items.some((it) => {
        const itKey = normalizeMatchStr(it.title);
        return itKey === key || (key.length >= 4 && itKey.length >= 4 && (itKey.includes(key) || key.includes(itKey)));
      });
    };
    const lines = cleanText.split(/\r?\n/);
    let currentHeader: { title: string; subtitle: string; bullets: string[]; entryType: "project" | "experience" } | null = null;
    let inExcludedSection = false;
    let currentSectionType: "project" | "experience" = "project";

    const flushSupplement = () => {
      if (!currentHeader) return;
      if (!isAlreadyCaptured(currentHeader.title)) {
        items.push({
          id: `sub_${currentHeader.entryType}_supp_${items.length + 1}`,
          entryType: currentHeader.entryType,
          title: currentHeader.title,
          subtitle: currentHeader.subtitle,
          bullets: currentHeader.bullets,
          rawSearchBlob: [currentHeader.title, currentHeader.subtitle, ...currentHeader.bullets].join(" \n "),
        });
      }
      currentHeader = null;
    };

    for (const rawLine of lines) {
      const line = rawLine.trim();
      if (!line) continue;
      if (/^(?:PROJECTS|KEY PROJECTS|SELECTED PROJECTS|EXPERIENCE|WORK EXPERIENCE|PROFESSIONAL EXPERIENCE)\b/i.test(line)) {
        flushSupplement();
        inExcludedSection = false;
        currentSectionType = /EXPERIENCE/i.test(line) ? "experience" : "project";
        continue;
      }
      if (/^(?:EDUCATION|SKILLS|TECHNICAL SKILLS|CERTIFICATIONS|AWARDS|PUBLICATIONS|SUMMARY|CONTACT|LINKS?)\b/i.test(line)) {
        flushSupplement();
        inExcludedSection = true;
        continue;
      }
      if (inExcludedSection) continue;

      const isBullet = /^[•\-*+]\s+/.test(line);
      if (!isBullet && !line.includes("@") && !/^https?:\/\//i.test(line)) {
        const headerMatch = line.match(
          /^([A-Za-z0-9][A-Za-z0-9\s&().,'/+-]{2,55}?)\s+(?:\||—|–)\s+([^\n]{2,90})$/
        );
        if (
          headerMatch &&
          !/^(?:Tech\s*Stack|Skills|Languages|Tools|Email|Phone|Location|Links?)\b/i.test(headerMatch[1])
        ) {
          flushSupplement();
          currentHeader = {
            title: headerMatch[1].trim(),
            subtitle: headerMatch[2].trim(),
            bullets: [],
            entryType: currentSectionType,
          };
          continue;
        }
      }
      if (currentHeader) {
        const stripped = line.replace(/^[•\-*+]\s*/, "").trim();
        if (stripped.length >= 10 && isSubstantiveBullet(stripped)) {
          currentHeader.bullets.push(stripped);
        }
      }
    }
    flushSupplement();

    // Fallback: match Vault project/role titles mentioned inside loosely pasted resume text
    if (items.length === 0) {
      const lowerResume = cleanText.toLowerCase();
      for (const entry of vaultEntries) {
        if (entry.entryType !== "project" && entry.entryType !== "experience") continue;
        const short = shortEntryName(entry);
        if (short.length >= 4 && lowerResume.includes(short.toLowerCase())) {
          items.push({
            id: `sub_match_${entry.id}`,
            entryType: entry.entryType,
            title: entry.title,
            subtitle: entry.organization || entry.descriptionContext || null,
            bullets: (entry.bullets || []).map((b) => b.text).filter(isSubstantiveBullet).slice(0, 3),
            rawSearchBlob: `${entry.title} ${entry.descriptionContext || ""} ${(entry.bullets || []).map((b) => b.text).join(" ")}`,
          });
        }
      }
    }

    if (items.length === 0) {
      const bulletLines = cleanText
        .split(/\r?\n/)
        .map((l) => l.replace(/^\s*[-•*+]\s*/, "").trim())
        .filter((l) => l.length >= 18)
        .slice(0, 5);
      if (bulletLines.length > 0) {
        items.push({
          id: "sub_highlights_1",
          entryType: "project",
          title: "Submitted Resume Highlights",
          subtitle: resumeTitle?.trim() || "Uploaded / Pasted Resume",
          bullets: bulletLines,
          rawSearchBlob: cleanText,
        });
      }
    }

    return {
      hasSubmittedResume: true,
      resumeLabel: resumeTitle?.trim() || "Uploaded / Pasted Resume",
      items,
      fullText: cleanText,
    };
  }

  return {
    hasSubmittedResume: false,
    resumeLabel: null,
    items: [],
    fullText: "",
  };
}

function findMatchingVaultEntry(item: RawWorkItem, vaultEntries: BankEntry[]): BankEntry | null {
  const normItemTitle = normalizeMatchStr(item.title);
  if (!normItemTitle) return null;

  let best: BankEntry | null = null;
  let bestScore = 0;

  for (const entry of vaultEntries) {
    if (entry.entryType !== "project" && entry.entryType !== "experience") continue;
    const normTitle = normalizeMatchStr(entry.title);
    const normShort = normalizeMatchStr(shortEntryName(entry));
    let score = 0;
    if (normItemTitle === normTitle || normItemTitle === normShort) {
      score = 100;
    } else if (
      normItemTitle.length >= 5 &&
      normShort.length >= 4 &&
      (normItemTitle.includes(normShort) || normShort.includes(normItemTitle))
    ) {
      score = 70;
    } else if (item.subtitle && entry.organization) {
      const normSub = normalizeMatchStr(item.subtitle);
      const normOrg = normalizeMatchStr(entry.organization);
      if (normSub && normOrg && (normSub.includes(normOrg) || normOrg.includes(normSub))) {
        score = 45;
      }
    }

    if (score > bestScore) {
      bestScore = score;
      best = entry;
    }
  }

  return bestScore >= 45 ? best : null;
}

/**
 * Builds an explicit bridge showing how the target JD, projects/experience
 * in the submitted resume, and deeper Career Vault evidence connect together.
 */
export function buildInterviewAlignmentBlueprint(params: {
  entries: BankEntry[];
  targetJdText?: string | null;
  resumeDoc?: ResumeDoc | null;
  resumeTitle?: string | null;
  submittedResumeText?: string | null;
}): InterviewAlignmentMap {
  const jdText = (params.targetJdText || "").trim();
  const hasJd = jdText.length >= 15;
  const roleTitle = hasJd ? extractRoleTitleFromJd(jdText) : "Target Role";
  const jdRules = collectJdRequirementRules(jdText);

  const submitted = extractSubmittedResumeData({
    resumeDoc: params.resumeDoc,
    resumeTitle: params.resumeTitle,
    submittedResumeText: params.submittedResumeText,
    vaultEntries: params.entries,
  });

  const baselineVaultItems: RawWorkItem[] = params.entries
    .filter((e) => e.entryType === "project" || e.entryType === "experience")
    .map((e) => {
      const bullets = (e.bullets || []).map((b) => b.text).filter(isSubstantiveBullet);
      return {
        id: e.id,
        entryType: e.entryType === "project" ? "project" : "experience",
        title: e.title,
        subtitle: e.organization || e.descriptionContext || null,
        bullets,
        rawSearchBlob: [e.title, e.organization, e.descriptionContext, ...bullets]
          .filter(Boolean)
          .join(" \n "),
      };
    });

  const sourceWorkItems =
    submitted.hasSubmittedResume && submitted.items.length > 0
      ? submitted.items
      : baselineVaultItems;

  const projectLinks: ResumeProjectLinkItem[] = sourceWorkItems.map((item) => {
    const matchedVault = findMatchingVaultEntry(item, params.entries);
    const resumeBulletNorms = item.bullets.map((b) => normalizeMatchStr(b).slice(0, 50));

    const extraVaultHooks = matchedVault
      ? (matchedVault.bullets || [])
          .map((b) => b.text.trim())
          .filter((txt) => {
            if (!isSubstantiveBullet(txt)) return false;
            const normTxt = normalizeMatchStr(txt).slice(0, 50);
            return !resumeBulletNorms.some(
              (rb) => rb === normTxt || (rb.length > 16 && (normTxt.includes(rb) || rb.includes(normTxt)))
            );
          })
          .slice(0, 2)
      : [];

    const combinedProjectBlob = [
      item.rawSearchBlob,
      matchedVault?.descriptionContext || "",
      ...(matchedVault?.bullets || []).map((b) => b.text),
    ].join(" \n ");

    const matchedJdSkills = jdRules
      .filter((r) => r.pattern.test(combinedProjectBlob))
      .map((r) => r.canonical);

    let interviewHook =
      "Featured on your resume — prepare the core engineering problem, design trade-off, and measurable impact.";
    if (matchedJdSkills.length > 0 && extraVaultHooks.length > 0) {
      interviewHook = `Directly backs ${matchedJdSkills.slice(0, 3).join(", ")} for this role — plus ${extraVaultHooks.length} extra Vault detail${extraVaultHooks.length === 1 ? "" : "s"} you can bring up verbally.`;
    } else if (matchedJdSkills.length > 0) {
      interviewHook = `Directly proves ${matchedJdSkills.slice(0, 3).join(", ")} emphasized in this JD.`;
    } else if (extraVaultHooks.length > 0) {
      interviewHook = `Listed on your resume with ${extraVaultHooks.length} extra Vault proof point${extraVaultHooks.length === 1 ? "" : "s"} ready for follow-up probing.`;
    }

    return {
      id: item.id,
      title: shortEntryName({ title: item.title } as BankEntry) || item.title,
      entryType: item.entryType,
      subtitle: item.subtitle,
      matchedJdSkills,
      resumeBullets: item.bullets.slice(0, 3),
      vaultMatchTitle: matchedVault ? shortEntryName(matchedVault) : null,
      extraVaultHooks,
      interviewHook,
    };
  });

  projectLinks.sort((a, b) => {
    if (b.matchedJdSkills.length !== a.matchedJdSkills.length) {
      return b.matchedJdSkills.length - a.matchedJdSkills.length;
    }
    if (a.entryType !== b.entryType) return a.entryType === "project" ? -1 : 1;
    return b.resumeBullets.length - a.resumeBullets.length;
  });

  const fullVaultBlob = params.entries
    .filter((e) => e.entryType !== "profile")
    .flatMap((e) => [e.title, e.descriptionContext || "", ...(e.bullets || []).map((b) => b.text)])
    .join(" \n ");

  const topProjectLabel = projectLinks[0]?.title || "your flagship project";

  const jdRequirementLinks: JdRequirementLinkItem[] = jdRules.slice(0, 10).map((rule) => {
    const linkedProjectTitles = projectLinks
      .filter((p) => p.matchedJdSkills.includes(rule.canonical))
      .map((p) => p.title);

    if (linkedProjectTitles.length > 0) {
      return {
        skill: rule.canonical,
        status: "on_resume",
        linkedProjectTitles,
        guidance: `Highlighted in ${linkedProjectTitles.slice(0, 2).join(" & ")} — expect deep-dive architecture and trade-off follow-ups.`,
      };
    }

    if (submitted.hasSubmittedResume && rule.pattern.test(submitted.fullText)) {
      return {
        skill: rule.canonical,
        status: "on_resume",
        linkedProjectTitles: [],
        guidance: `Listed on your resume skills/summary without a spotlight project bullet — prepare one real example of how you applied ${rule.canonical}.`,
      };
    }

    if (rule.pattern.test(fullVaultBlob)) {
      const vaultOwner = params.entries.find(
        (e) =>
          e.entryType !== "profile" &&
          rule.pattern.test(`${e.title} ${e.descriptionContext || ""} ${(e.bullets || []).map((b) => b.text).join(" ")}`)
      );
      return {
        skill: rule.canonical,
        status: "in_vault_only",
        linkedProjectTitles: vaultOwner ? [shortEntryName(vaultOwner)] : [],
        guidance: `In your Career Vault${vaultOwner ? ` (${shortEntryName(vaultOwner)})` : ""} though omitted from this resume — strong talking point to surface naturally.`,
      };
    }

    return {
      skill: rule.canonical,
      status: "gap",
      linkedProjectTitles: [],
      guidance: `Not evidenced on this resume or in your Vault yet — bridge honestly via adjacent work in ${topProjectLabel}.`,
    };
  });

  const onResumeCount = jdRequirementLinks.filter((j) => j.status === "on_resume").length;
  const inVaultCount = jdRequirementLinks.filter((j) => j.status === "in_vault_only").length;
  const gapCount = jdRequirementLinks.filter((j) => j.status === "gap").length;
  const linkedProjCount = projectLinks.filter((p) => p.matchedJdSkills.length > 0).length;

  let overallConnectionSummary = "";
  if (hasJd && submitted.hasSubmittedResume) {
    overallConnectionSummary =
      `${submitted.resumeLabel || "Your resume"} highlights ${projectLinks.length} projects & roles for ${roleTitle}: ` +
      `${linkedProjCount} directly back ${onResumeCount}/${jdRequirementLinks.length} JD priorities` +
      `${inVaultCount > 0 ? `, ${inVaultCount} more sit in your Career Vault as hidden strengths` : ""}` +
      `${gapCount > 0 ? `, and ${gapCount} gap${gapCount === 1 ? "" : "s"} need honest ramp-up framing.` : "."}`;
  } else if (submitted.hasSubmittedResume) {
    overallConnectionSummary =
      `Mapped ${projectLinks.length} project${projectLinks.length === 1 ? "" : "s"} & role${projectLinks.length === 1 ? "" : "s"} from ${submitted.resumeLabel || "your submitted resume"} to your Career Vault so you can defend every bullet and deeper metric.`;
  } else if (hasJd) {
    overallConnectionSummary =
      `Linked ${projectLinks.length} Career Vault project${projectLinks.length === 1 ? "" : "s"} & role${projectLinks.length === 1 ? "" : "s"} against ${roleTitle} (${onResumeCount}/${jdRequirementLinks.length} JD skills proven in your Vault).`;
  } else {
    overallConnectionSummary =
      "Select or upload a target JD and the resume you sent to see how every project, skill, and gap links together.";
  }

  return {
    roleTitle,
    resumeLabel: submitted.resumeLabel,
    hasJd,
    hasSubmittedResume: submitted.hasSubmittedResume,
    overallConnectionSummary,
    projectLinks: projectLinks.slice(0, 6),
    jdRequirementLinks,
    focusProjectTitles: projectLinks.slice(0, 4).map((p) => p.title),
  };
}

export class InterviewChatService {
  /**
   * Builds a prioritized Q&A prep deck strictly from the user's submitted resume +
   * Career Vault + optional target JD, usable instantly without waiting on an external LLM.
   */
  static buildDeterministicQaDeck(params: {
    entries: BankEntry[];
    focusEntryId?: string | null;
    targetJdText?: string | null;
    mode?: InterviewChatMode;
    alignmentMap?: InterviewAlignmentMap;
  }): InterviewQaCard[] {
    const nonProfile = params.entries.filter(
      (e) => e.entryType !== "profile" && e.entryType !== "education"
    );
    const workEntries = nonProfile.filter(
      (e) => e.entryType === "project" || e.entryType === "experience"
    );
    const skillGroups = nonProfile.filter(
      (e) => e.entryType === "skill_group" || (e.entryType as string) === "skill"
    );

    const alignment = params.alignmentMap;
    const syntheticFromSubmitted: BankEntry[] =
      alignment?.hasSubmittedResume && alignment.projectLinks.length > 0
        ? alignment.projectLinks.map((p) => ({
            id: p.id,
            userId: "submitted",
            entryType: p.entryType,
            title: p.title,
            organization: p.subtitle || null,
            isCurrent: false,
            visibility: "resume",
            verificationStatus: "user_verified",
            sortOrder: 0,
            rowVersion: 1,
            createdAt: new Date(0),
            updatedAt: new Date(0),
            descriptionContext: p.matchedJdSkills.length > 0
              ? `JD alignment: ${p.matchedJdSkills.join(", ")}`
              : p.subtitle || null,
            bullets: [...p.resumeBullets, ...p.extraVaultHooks].map((txt, idx) => ({
              id: `${p.id}_b_${idx}`,
              userId: "submitted",
              entryId: p.id,
              text: txt,
              visibility: "resume",
              verificationStatus: "user_verified",
              usagePolicy: "eligible",
              sortOrder: idx,
              rowVersion: 1,
              createdAt: new Date(0),
              updatedAt: new Date(0),
            })),
          }))
        : [];

    const candidatePool = syntheticFromSubmitted.length > 0 ? syntheticFromSubmitted : workEntries;

    const focused = params.focusEntryId
      ? candidatePool.filter(
          (e) =>
            e.id === params.focusEntryId ||
            workEntries.some(
              (we) =>
                we.id === params.focusEntryId &&
                normalizeMatchStr(we.title).includes(normalizeMatchStr(e.title))
            )
        )
      : candidatePool;
    const orderedWork = focused.length > 0 ? focused : candidatePool;

    const deck: InterviewQaCard[] = [];
    for (const entry of orderedWork.slice(0, 6)) {
      const bullets = (entry.bullets || []).filter((b) => isSubstantiveBullet(b.text));
      const topBullet = bullets[0]?.text || entry.descriptionContext || entry.title;
      const tools = extractEntryTools(entry);
      const probe = buildProbeForBullet(entry, topBullet, tools);
      const linkInfo = alignment?.projectLinks.find((p) => p.id === entry.id || p.title === entry.title);
      const jdBridgeSuffix =
        alignment?.hasJd && linkInfo?.matchedJdSkills?.length
          ? ` Given ${alignment.roleTitle} emphasizes ${linkInfo.matchedJdSkills.slice(0, 2).join(" and ")}, how does this work transfer directly to their team?`
          : "";

      deck.push({
        id: `qa_${entry.id}`,
        category: probe.category,
        topic: linkInfo?.matchedJdSkills?.[0] || tools[0] || shortEntryName(entry),
        sourceTitle: shortEntryName(entry),
        difficulty: probe.difficulty,
        question: `${probe.question}${jdBridgeSuffix}`,
        whyInterviewerAsks:
          alignment?.hasSubmittedResume && alignment?.hasJd
            ? `Connects "${shortEntryName(entry)}" on your submitted resume directly to ${alignment.roleTitle}.`
            : probe.whyAsked,
        sampleAnswer:
          linkInfo?.extraVaultHooks?.[0]
            ? `${probe.sampleAnswer} (Extra Vault proof not on the 1-page PDF: ${linkInfo.extraVaultHooks[0]})`
            : probe.sampleAnswer,
        followUpProbe: probe.followUpProbe,
      });

      // Add a second system-design / edge-case probe for entries with multiple bullets when focused
      if (params.focusEntryId && bullets.length > 1) {
        const secondProbe = buildProbeForBullet(entry, bullets[1].text, tools);
        deck.push({
          id: `qa_${entry.id}_2`,
          category: "System Architecture",
          topic: tools[1] || "Architecture & Trade-offs",
          sourceTitle: shortEntryName(entry),
          difficulty: "Curveball",
          question: secondProbe.question,
          whyInterviewerAsks: secondProbe.whyAsked,
          sampleAnswer: secondProbe.sampleAnswer,
          followUpProbe: secondProbe.followUpProbe,
        });
      }
    }

    // Cross-project Resume <-> JD synthesis prompt when both resume & JD are linked
    if (alignment?.hasJd && alignment.projectLinks.length >= 2) {
      const topTwo = alignment.projectLinks.slice(0, 2);
      const combinedSkills = Array.from(
        new Set(topTwo.flatMap((p) => p.matchedJdSkills))
      ).slice(0, 4);
      deck.unshift({
        id: "qa_resume_jd_bridge",
        category: "Behavioral (STAR)",
        topic: `${alignment.roleTitle} Fit`,
        sourceTitle: `${topTwo[0].title} + ${topTwo[1].title}`,
        difficulty: "Core",
        question: `Looking at your resume as a whole for ${alignment.roleTitle}, how do ${topTwo[0].title} and ${topTwo[1].title} link together to show you're ready for what our team is hiring for?`,
        whyInterviewerAsks: `Evaluates your cohesive narrative tying your submitted resume projects to ${alignment.roleTitle}.`,
        sampleAnswer: `My two core pieces connect end-to-end: in ${topTwo[0].title}, I proved ${topTwo[0].resumeBullets[0] || topTwo[0].interviewHook}, while ${topTwo[1].title} pushed further into ${topTwo[1].resumeBullets[0] || topTwo[1].interviewHook}. Together, they cover ${combinedSkills.length > 0 ? combinedSkills.join(", ") : "core delivery and ownership"} directly needed for ${alignment.roleTitle}.`,
        followUpProbe: `If we started you on our highest-priority roadmap item tomorrow using ${combinedSkills[0] || "that same stack"}, which pattern from ${topTwo[0].title} would you reuse first?`,
      });
    }

    // Spot tag-only skills without bullet evidence -> proactive gap defense Q&A
    const workText = workEntries
      .flatMap((e) => [e.descriptionContext || "", ...(e.bullets || []).map((b) => b.text)])
      .join(" \n ");
    for (const sg of skillGroups.slice(0, 2)) {
      const listed = (sg.bullets || [])
        .flatMap((b) => b.text.split(/[,|;\n]+/))
        .map((s) => s.replace(/^[^:]+:/, "").trim())
        .filter((s) => s.length >= 2);
      const unbacked = listed.find(
        (skill) => !new RegExp(`\\b${skill.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(workText)
      );
      if (unbacked) {
        deck.push({
          id: `qa_gap_${unbacked.toLowerCase().replace(/\W+/g, "_")}`,
          category: "Gap Defense",
          topic: unbacked,
          sourceTitle: `${sg.title} (Tag without bullet story)`,
          difficulty: "Curveball",
          question: `You list "${unbacked}" under ${sg.title}, yet none of your main project bullets highlight it in depth. Where have you actually used it, and what can you build with it cleanly vs. where are you still ramping up?`,
          whyInterviewerAsks: "Interviewers routinely audit skills sections to catch resume padding.",
          sampleAnswer: `I've used ${unbacked} in coursework and exploratory work rather than as the centerpiece of my flagship production projects yet — I can explain its core concepts cleanly, and my deeper shipped work is in ${orderedWork[0] ? shortEntryName(orderedWork[0]) : "my main Vault projects"}.`,
          followUpProbe: `Pick one project you built without ${unbacked} — would adding ${unbacked} actually help or over-complicate it?`,
        });
        break;
      }
    }

    if (params.targetJdText && params.targetJdText.trim().length > 20) {
      const jdTitle = extractRoleTitleFromJd(params.targetJdText);
      const jdRules = ROLE_FIT_TAXONOMY.filter((r) => r.pattern.test(params.targetJdText!));
      const missingRule = jdRules.find((r) => !r.pattern.test(workText));
      if (missingRule) {
        deck.push({
          id: `qa_jd_gap_${missingRule.canonical.toLowerCase().replace(/\W+/g, "_")}`,
          category: "Gap Defense",
          topic: missingRule.canonical,
          sourceTitle: `${jdTitle} JD Gap`,
          difficulty: "Curveball",
          question: `This ${jdTitle} role asks for ${missingRule.canonical}, which isn't strongly evidenced in your submitted resume or Vault bullets yet. How would you handle that on day one without pretending prior expertise?`,
          whyInterviewerAsks: "Tests intellectual honesty and how quickly you bridge unrecorded role requirements.",
          sampleAnswer: `I haven't shipped ${missingRule.canonical} directly in production yet, so I'd ramp up systematically from the patterns I already proved in ${orderedWork[0] ? shortEntryName(orderedWork[0]) : "my flagship work"}—starting by scoping a minimal verifiable harness with the team.`,
          followUpProbe: `Give a concrete example where you picked up an unfamiliar tool or domain fast under deadline.`,
        });
      }
    }

    // Reorder deck according to interview mode
    if (params.mode === "system_design") {
      deck.sort((a, b) =>
        (a.category === "System Architecture" ? 0 : 1) - (b.category === "System Architecture" ? 0 : 1)
      );
    }

    return deck.slice(0, 6);
  }

  /**
   * Builds deterministic coaching response when external AI is offline/unavailable
   * or for instant zero-latency kickoff fallback.
   */
  static buildDeterministicTurn(params: {
    action: InterviewChatAction;
    mode: InterviewChatMode;
    entries: BankEntry[];
    focusEntryId?: string | null;
    targetJdText?: string | null;
    resumeDoc?: ResumeDoc | null;
    resumeTitle?: string | null;
    submittedResumeText?: string | null;
    alignmentMap?: InterviewAlignmentMap;
    userMessage?: string;
    history?: InterviewChatHistoryTurn[];
  }): InterviewCoachReply {
    const alignmentMap =
      params.alignmentMap ||
      buildInterviewAlignmentBlueprint({
        entries: params.entries,
        targetJdText: params.targetJdText,
        resumeDoc: params.resumeDoc,
        resumeTitle: params.resumeTitle,
        submittedResumeText: params.submittedResumeText,
      });

    const deck = this.buildDeterministicQaDeck({
      entries: params.entries,
      focusEntryId: params.focusEntryId,
      targetJdText: params.targetJdText,
      mode: params.mode,
      alignmentMap,
    });

    const workEntries = params.entries.filter(
      (e) => e.entryType === "project" || e.entryType === "experience"
    );
    const focusEntry = params.focusEntryId
      ? workEntries.find((e) => e.id === params.focusEntryId) || workEntries[0]
      : workEntries[0];

    const askedSet = new Set(
      (params.history || [])
        .map((h) => h.questionAsked?.trim().toLowerCase())
        .filter((q): q is string => Boolean(q))
    );
    const remainingDeck = deck.filter((d) => !askedSet.has(d.question.trim().toLowerCase()));
    const nextCard = remainingDeck[0] || deck[0];

    if (deck.length === 0 || !nextCard) {
      return {
        providerLabel: "Active Vault Coach (Deterministic)",
        modelName: "vault-coach-deterministic-v1",
        source: "deterministic_fallback",
        headline: "Add Resume or Vault Evidence to Unlock Live Grilling",
        message:
          "Upload or select the resume you sent, or save at least one project or experience in Career Vault so I can drill how your projects connect to the job.",
        nextQuestion: {
          question: "Which project from your resume do you want to walk through first?",
          topic: "Interview Setup",
          whyAsked: "Once even one project or resume is loaded, we map how it connects to the role and drill follow-ups.",
          hint: "Paste your resume text or upload your resume PDF above, or add a project in Career Vault.",
        },
        talkingPoints: ["Attach your target JD + the resume you sent to get project-by-project drills."],
        suggestedReplies: ["How should I frame a class/hackathon project for interviews?"],
        qaDeck: [],
        alignmentMap,
      };
    }

    const focusLabel =
      params.focusEntryId && focusEntry
        ? shortEntryName(focusEntry)
        : alignmentMap.resumeLabel || "Your Career Vault";
    const jdTitle =
      params.targetJdText && params.targetJdText.trim().length > 20
        ? alignmentMap.roleTitle
        : null;
    const headline = jdTitle
      ? `${jdTitle} Prep · ${focusLabel}`
      : `Active Prep · ${focusLabel}`;

    const topLinkedProject = alignmentMap.projectLinks[0];
    const focusTalkingPoints =
      params.focusEntryId && focusEntry
        ? (focusEntry.bullets || []).filter((b) => isSubstantiveBullet(b.text)).slice(0, 3).map((b) => b.text)
        : topLinkedProject?.resumeBullets?.slice(0, 2).concat(topLinkedProject.extraVaultHooks.slice(0, 1)) ||
          (focusEntry?.bullets || []).filter((b) => isSubstantiveBullet(b.text)).slice(0, 3).map((b) => b.text);
    const talkingPoints =
      focusTalkingPoints.length > 0
        ? focusTalkingPoints
        : [`Highlight concrete scope and engineering trade-offs from ${topLinkedProject?.title || (focusEntry ? shortEntryName(focusEntry) : "your work")}.`];

    const suggestedReplies = [
      "Give me a model STAR answer",
      "How do my resume projects connect to this JD?",
      "Grill me harder on failure modes",
      workEntries.length > 1 || alignmentMap.projectLinks.length > 1
        ? "Switch focus to another project"
        : "Review my weak-spot skills",
    ];

    if (params.action === "kickoff") {
      const topHooks = alignmentMap.focusProjectTitles.slice(0, 3).join(", ");
      const modeIntro =
        params.mode === "system_design"
          ? "Skipping warm-ups and jumping straight into architecture bottlenecks."
          : params.mode === "active_qa"
            ? "Here is your opening Q&A drill linking your projects to this role."
            : "Answer the prompt below directly — I'll score it and fire follow-ups.";

      return {
        providerLabel: "Active Vault Coach (Deterministic)",
        modelName: "vault-coach-deterministic-v1",
        source: "deterministic_fallback",
        headline,
        message: alignmentMap.hasSubmittedResume || alignmentMap.hasJd
          ? `${alignmentMap.overallConnectionSummary} ${modeIntro}`
          : `Loaded your Vault (${topHooks}). ${modeIntro}`,
        nextQuestion: {
          question: nextCard.question,
          topic: nextCard.topic,
          whyAsked: nextCard.whyInterviewerAsks,
          hint: nextCard.followUpProbe,
        },
        talkingPoints,
        suggestedReplies,
        qaDeck: deck,
        alignmentMap,
      };
    }

    const userMsg = (params.userMessage || "").trim();
    const lastAssistantTurn = [...(params.history || [])]
      .reverse()
      .find((t) => t.role === "assistant" && t.questionAsked);
    const matchingCard =
      deck.find((d) => d.question.trim() === lastAssistantTurn?.questionAsked?.trim()) || deck[0];

    if (params.action === "model_answer" || /\b(model answer|sample answer|how should i explain|show answer)\b/i.test(userMsg)) {
      return {
        providerLabel: "Active Vault Coach (Deterministic)",
        modelName: "vault-coach-deterministic-v1",
        source: "deterministic_fallback",
        headline,
        message: `Here is how you can deliver a tight, credible answer using only facts from your Vault — then let's immediately test whether you can defend the follow-up.`,
        evaluation: {
          verdict: "Strong Answer",
          scoreOutOf10: 8,
          whatWorked: [
            `Anchors directly in ${matchingCard.sourceTitle}`,
            "Keeps scope concrete and truthful without overclaiming",
          ],
          whatToSharpen: [
            "Deliver it aloud in under 45 seconds before pausing for follow-up questions",
          ],
          modelAnswer: matchingCard.sampleAnswer,
        },
        nextQuestion: {
          question: matchingCard.followUpProbe || nextCard.question,
          topic: nextCard.topic,
          whyAsked: "Follow-up pressure test — interviewers always probe 1 level deeper after a good summary.",
          hint: matchingCard.sampleAnswer.slice(0, 140),
        },
        talkingPoints,
        suggestedReplies,
        alignmentMap,
      };
    }

    if (params.action === "hint") {
      return {
        providerLabel: "Active Vault Coach (Deterministic)",
        modelName: "vault-coach-deterministic-v1",
        source: "deterministic_fallback",
        headline,
        message: `Don't try to recite everything at once — open with the core problem in ${matchingCard.sourceTitle}, explain the concrete choice you made, and connect it back to ${jdTitle || "the team's priorities"}. Give it a shot:`,
        nextQuestion: {
          question: matchingCard.question,
          topic: matchingCard.topic,
          whyAsked: matchingCard.whyInterviewerAsks,
          hint: `Anchor points: ${talkingPoints[0] || matchingCard.sampleAnswer}`,
        },
        talkingPoints,
        suggestedReplies,
        alignmentMap,
      };
    }

    // User answered the previous question -> critique actively & fire next question
    const wordCount = userMsg.split(/\s+/).filter(Boolean).length;
    const hasNumbersOrPerf = /\b\d+|p95|latency|ms|acid|trade[- ]?off|bottleneck|lock|index|fallback\b/i.test(userMsg);
    const hasReasonOrWhy = /\bbecause|so that|instead of|trade[- ]?off|versus|prevent|avoid|chosen\b/i.test(userMsg);

    const scoreOutOf10 =
      wordCount < 12
        ? 4
        : hasNumbersOrPerf && hasReasonOrWhy && wordCount >= 28
          ? 8
          : hasNumbersOrPerf || hasReasonOrWhy
            ? 7
            : 5;

    const verdict: InterviewEvaluation["verdict"] =
      scoreOutOf10 >= 8
        ? "Strong Answer"
        : scoreOutOf10 >= 6
          ? "Solid Base · Needs Sharpening"
          : "Needs Concrete Proof";

    const whatWorked: string[] = [];
    if (wordCount >= 18) whatWorked.push("You addressed the prompt directly instead of staying vague.");
    if (hasNumbersOrPerf) whatWorked.push("You brought in concrete system behavior, metrics, or technical constraints.");
    if (hasReasonOrWhy) whatWorked.push("You explained the engineering 'why' / trade-off behind your choice.");
    if (whatWorked.length === 0) whatWorked.push("Good initial direction to build from.");

    const whatToSharpen: string[] = [];
    if (!hasReasonOrWhy) {
      whatToSharpen.push("State WHY you rejected the obvious simpler alternative and what trade-off you accepted.");
    }
    if (!hasNumbersOrPerf) {
      whatToSharpen.push("Anchor the end with a concrete verification signal, constraint, or metric from your Vault.");
    }
    if (wordCount < 20) {
      whatToSharpen.push("Expand slightly into Situation → Concrete Mechanism → Measurable Outcome (about 30–45s spoken).");
    }
    if (whatToSharpen.length === 0) {
      whatToSharpen.push("Be ready to defend failure recovery at 10x traffic next.");
    }

    const followUp =
      scoreOutOf10 < 7 && matchingCard.followUpProbe && !askedSet.has(matchingCard.followUpProbe.toLowerCase())
        ? {
            question: matchingCard.followUpProbe,
            topic: matchingCard.topic,
            whyAsked: "Follow-up pressure check to pull out the concrete mechanism an interviewer expects.",
            hint: talkingPoints[0] || matchingCard.sampleAnswer,
          }
        : {
            question: nextCard.question,
            topic: nextCard.topic,
            whyAsked: nextCard.whyInterviewerAsks,
            hint: nextCard.followUpProbe,
          };

    return {
      providerLabel: "Active Vault Coach (Deterministic)",
      modelName: "vault-coach-deterministic-v1",
      source: "deterministic_fallback",
      headline,
      message:
        scoreOutOf10 >= 8
          ? "Sharp answer — you hit the technical reasoning clearly. Let's push one notch deeper with a real interviewer follow-up."
          : "You've got the core idea, though a senior interviewer will press you on the exact failure mode and measurable proof. Tighten it with the sample framing below, then tackle the next prompt:",
      evaluation: {
        verdict,
        scoreOutOf10,
        whatWorked,
        whatToSharpen,
        modelAnswer: matchingCard.sampleAnswer,
      },
      nextQuestion: followUp,
      talkingPoints,
      suggestedReplies,
      alignmentMap,
    };
  }

  /**
   * Runs an active interview prep coaching turn powered by the user's configured
   * reasoning LLM (Claude / OpenAI / Gemini / Groq / OpenRouter / etc.), strictly grounded in
   * the submitted resume, target JD, and Career Vault facts, with instant deterministic fallback.
   */
  static async respond(params: {
    userId?: string;
    userEmail?: string | null;
    entries: BankEntry[];
    action: InterviewChatAction;
    mode: InterviewChatMode;
    focusEntryId?: string | null;
    targetJdText?: string | null;
    resumeDoc?: ResumeDoc | null;
    resumeTitle?: string | null;
    submittedResumeText?: string | null;
    attachedContext?: string | null;
    userMessage?: string;
    history?: InterviewChatHistoryTurn[];
    providerOverride?: LlmProvider;
    timeoutMs?: number;
  }): Promise<InterviewCoachReply> {
    const alignmentMap = buildInterviewAlignmentBlueprint({
      entries: params.entries,
      targetJdText: params.targetJdText,
      resumeDoc: params.resumeDoc,
      resumeTitle: params.resumeTitle,
      submittedResumeText: params.submittedResumeText,
    });

    const baseline = this.buildDeterministicTurn({
      action: params.action,
      mode: params.mode,
      entries: params.entries,
      focusEntryId: params.focusEntryId,
      targetJdText: params.targetJdText,
      resumeDoc: params.resumeDoc,
      resumeTitle: params.resumeTitle,
      submittedResumeText: params.submittedResumeText,
      alignmentMap,
      userMessage: params.userMessage,
      history: params.history,
    });

    const vaultDigest = params.entries
      .filter((e) => e.entryType !== "profile")
      .map((e) => ({
        id: e.id,
        type: e.entryType,
        title: e.title,
        org: e.organization || undefined,
        context: e.descriptionContext || undefined,
        bullets: (e.bullets || []).map((b) => b.text),
      }));

    if (vaultDigest.length === 0 && !alignmentMap.hasSubmittedResume) {
      return baseline;
    }

    const provider =
      params.providerOverride ||
      (params.userId
        ? await CredentialService.resolveUserPreferredProvider(
            params.userId,
            "reasoning",
            params.userEmail
          )
        : ProviderFactory.getReasoningProvider(undefined, undefined, params.userEmail));
    const isLocalProvider =
      provider.name === "local-deterministic" || provider.name === "local_deterministic";
    if (isLocalProvider) {
      return baseline;
    }

    const focusEntry = params.focusEntryId
      ? params.entries.find((e) => e.id === params.focusEntryId)
      : null;

    const timeoutMs = params.timeoutMs ?? 12000;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const hasDeepContext = Boolean(params.attachedContext && params.attachedContext.trim().length > 20);
    const hasSubmittedResume = alignmentMap.hasSubmittedResume;

    try {
      const llmPromise = provider.generateStructured<z.infer<typeof LlmCoachReplySchema>>({
        task: "interview_chat",
        systemPrompt: [
          "You are an ACTIVE, sharp senior interviewer and interview coach running interactive preparation grounded strictly in the user's submitted resume, target job description, and verified Career Vault.",
          "CRITICAL RULES:",
          "1. BE ACTIVE, NOT PASSIVE: Never ask 'what do you want to work on?'. Always lead with a concrete project/role probe linking their resume & Vault directly to the target JD.",
          "2. ONE SINGLE CLEAR QUESTION PER TURN: Put 1-2 short sentences of coaching setup or feedback inside `message` with ZERO question marks (`?`). Put the ONLY interview question cleanly in `nextQuestion.question` (1-2 sharp sentences max), and keep `nextQuestion.whyAsked` concise (under 14 words).",
          "3. SECOND-PERSON DIRECT VOICE: Speak directly to the user ('you', 'your', 'you built'). NEVER write third-person ('the candidate', 'they', 'their projects'). Model answers MUST be in crisp first-person ('I built...', 'We chose...') using ONLY real submitted-resume and Vault facts.",
          hasDeepContext
            ? "4. DEEP PROJECT CONTEXT ATTACHED: Use `attachedProjectImplementationContext` (README / repo structure / architecture notes) together with `careerVault`, `submittedResumeForThisCompany`, and anything the user already explained in `recentConversation` to ask deeply specific implementation questions about real files, APIs, schemas, and design trade-offs. Never invent facts beyond these sources."
            : "4. HONEST GROUNDING WHEN ONLY RESUME BULLETS EXIST: Without attached code/README, you ONLY know high-level resume bullets/tags — do NOT assume or claim hidden implementation details as facts! Instead, ask open discovery questions ('How did you actually implement...', 'Walk me through how...') to learn how the user built it, build progressively on what they explain in `recentConversation`, and never invent unstated metrics or mechanisms.",
          hasSubmittedResume
            ? "5. SUBMITTED RESUME ↔ JD ALIGNMENT: The user specifically attached the resume they gave (or plan to give) this company (`submittedResumeForThisCompany` & `howEverythingLinksTogether`). Interview from THAT resume + target JD! Explicitly connect projects printed on that resume to JD priorities, mention any helpful `extraVaultHooks` omitted from the 1-page PDF so they don't forget them, and prep honest bridges for JD requirements not on the submitted resume."
            : "5. TARGET JD ↔ VAULT LINKING: Connect projects/roles in `careerVault` and `howEverythingLinksTogether` directly to `targetJobDescription` when present.",
          "6. MODE GUIDANCE:",
          "   - mock_griller: Play a realistic hiring panel interviewer holding their submitted resume and JD. On 'kickoff', give a punchy 2-sentence game plan connecting their resume projects to this JD and fire Question #1 immediately. When the user submits an answer, evaluate honestly (`scoreOutOf10`, `whatWorked`, `whatToSharpen`, `modelAnswer`) and ask a sharper follow-up or pivot to an untested project/gap.",
          "   - active_qa: Act as an active study coach generating crisp Q&A pairs bridging their resume projects & JD + challenging them before peeking.",
          "   - system_design: Drill concurrency, latency, database locking, RAG failure modes, agent evals, or operational architecture bottlenecks on systems built in their submitted resume.",
          "7. Reply with pure valid JSON ONLY matching EXACTLY this structure:",
          '{ "headline": string, "message": string, "evaluation": { "verdict": "Strong Answer" | "Solid Base · Needs Sharpening" | "Needs Concrete Proof", "scoreOutOf10": number, "whatWorked": string[], "whatToSharpen": string[], "modelAnswer": string } | null, "nextQuestion": { "question": string, "topic": string, "whyAsked": string, "hint": string }, "talkingPoints": string[], "suggestedReplies": string[], "qaDeck"?: [{ "category": "Technical Deep-Dive" | "System Architecture" | "Behavioral (STAR)" | "Gap Defense", "topic": string, "sourceTitle": string, "difficulty": "Core" | "Senior Probe" | "Curveball", "question": string, "whyInterviewerAsks": string, "sampleAnswer": string, "followUpProbe": string }] }',
          params.action === "kickoff"
            ? "Because action is 'kickoff', include 4-6 diverse `qaDeck` Q&A items grounded in their submitted resume projects + how they link to this JD, plus your opening `nextQuestion`."
            : "Because action is a live turn, evaluate the user's answer or request thoughtfully and return a fresh, non-repetitive `nextQuestion`.",
        ].join("\n"),
        userPayload: {
          action: params.action,
          mode: params.mode,
          focusedEntry: focusEntry ? { id: focusEntry.id, title: focusEntry.title } : "All Submitted Projects & Vault",
          attachedProjectImplementationContext: hasDeepContext
            ? params.attachedContext!.trim().slice(0, 6500)
            : null,
          targetJobDescription: params.targetJdText ? params.targetJdText.slice(0, 4000) : null,
          submittedResumeForThisCompany: hasSubmittedResume
            ? {
                resumeLabel: alignmentMap.resumeLabel,
                projectsAndRolesOnResume: alignmentMap.projectLinks,
                rawResumeExcerpt: params.submittedResumeText
                  ? params.submittedResumeText.trim().slice(0, 4500)
                  : null,
              }
            : null,
          howEverythingLinksTogether: {
            summary: alignmentMap.overallConnectionSummary,
            jdRequirementCoverage: alignmentMap.jdRequirementLinks,
          },
          latestUserMessage: params.userMessage || null,
          recentConversation: (params.history || []).slice(-8),
          careerVault: vaultDigest,
        },
        schema: {},
        maxOutputTokens: 1700,
        temperature: 0.3,
      });

      const timeoutPromise = new Promise<never>((_, reject) => {
        timer = setTimeout(() => reject(new Error("AI interview chat timed out")), timeoutMs);
      });

      const response = await Promise.race([llmPromise, timeoutPromise]);
      const modelName = response?.model || "";
      if (!modelName || modelName === "deterministic-v1") {
        return baseline;
      }

      const parsed = LlmCoachReplySchema.safeParse(response?.data);
      if (!parsed.success) {
        return baseline;
      }

      const data = parsed.data;
      const mappedDeck: InterviewQaCard[] | undefined = data.qaDeck?.length
        ? data.qaDeck.map((item, idx) => ({
            id: item.id || `ai_qa_${idx + 1}`,
            category: item.category,
            topic: item.topic,
            sourceTitle: item.sourceTitle,
            difficulty: item.difficulty,
            question: personalizeRoleFitText(item.question),
            whyInterviewerAsks: personalizeRoleFitText(item.whyInterviewerAsks),
            sampleAnswer: item.sampleAnswer,
            followUpProbe: personalizeRoleFitText(item.followUpProbe),
          }))
        : baseline.qaDeck;

      return {
        providerLabel: formatAiProviderLabel(provider.name, modelName),
        modelName,
        source: "ai_grounded",
        headline: personalizeRoleFitText(data.headline),
        message: sanitizeCoachLeadMessage(data.message, baseline.message),
        evaluation: data.evaluation
          ? {
              verdict: data.evaluation.verdict,
              scoreOutOf10: Math.round(data.evaluation.scoreOutOf10),
              whatWorked: data.evaluation.whatWorked.map(personalizeRoleFitText),
              whatToSharpen: data.evaluation.whatToSharpen.map(personalizeRoleFitText),
              modelAnswer: data.evaluation.modelAnswer,
            }
          : null,
        nextQuestion: {
          question: personalizeRoleFitText(data.nextQuestion.question),
          topic: data.nextQuestion.topic,
          whyAsked: personalizeRoleFitText(data.nextQuestion.whyAsked),
          hint: personalizeRoleFitText(data.nextQuestion.hint),
        },
        talkingPoints:
          data.talkingPoints.length > 0
            ? data.talkingPoints.map(personalizeRoleFitText)
            : baseline.talkingPoints,
        suggestedReplies:
          data.suggestedReplies.length > 0 ? data.suggestedReplies : baseline.suggestedReplies,
        qaDeck: params.action === "kickoff" ? mappedDeck : undefined,
        alignmentMap,
      };
    } catch (err: any) {
      console.warn("[InterviewChatService] Falling back cleanly:", err?.message);
      return baseline;
    } finally {
      if (timer) clearTimeout(timer);
    }
  }
}
