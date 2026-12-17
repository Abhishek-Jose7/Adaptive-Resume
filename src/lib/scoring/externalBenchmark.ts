import type { BankEntry } from "@/types/bank";
import type { ResumeDoc } from "@/types/resume";
import { JDAnalysisService } from "@/lib/services/jdAnalysisService";
import { MatchScoreEngine } from "@/lib/scoring/matchScoreEngine";
import { ResumeQualityScorer } from "@/lib/scoring/resumeQualityScorer";
import { TruthBoundValidator } from "@/lib/tailoring/truthBoundValidator";
import {
  computeTokenJaccard,
  containsGenericMotivationalSummary,
  scoreBulletTechnicalQuality,
} from "@/lib/tailoring/contentIntelligence";
import { matchesTermWithBoundary } from "@/lib/tailoring/projectAngleSelector";

export interface BenchmarkJdSpec {
  id: "general_sde" | "backend_intern" | "fullstack_intern" | "aiml_intern";
  label: string;
  roleTitle: string;
  jdText: string;
  expectedTopSkills: string[];
  expectedUpperFoldProjects: string[];
}

export interface BenchmarkRubricBreakdown {
  keywordCoverage: number; // 0-10
  evidenceRelevance: number; // 0-10
  technicalSpecificity: number; // 0-10
  achievementClarity: number; // 0-10
  recruiterScanability: number; // 0-10
  factualIntegrity: number; // 0-10
  sectionPrioritization: number; // 0-10
}

export interface BenchmarkScenarioResult {
  id: BenchmarkJdSpec["id"];
  label: string;
  weightedRubricScore: number; // 0 to 100
  intrinsicQualityScore: number; // 0 to 100
  jdMatchScore: number;
  rubric: BenchmarkRubricBreakdown;
  notes: string[];
}

export interface ExternalBenchmarkSuiteResult {
  methodologyDisclaimer: string;
  averageRubricScore: number;
  averageIntrinsicScore: number;
  averageJdMatchScore: number;
  scenarios: BenchmarkScenarioResult[];
}

/**
 * Fixed collection of representative Software Engineering Internship JDs used as
 * an internal deterministic regression benchmark (never claiming certification
 * or actual pass rates with commercial third-party ATS products).
 */
export const REPRESENTATIVE_INTERNSHIP_BENCHMARK_JDS: BenchmarkJdSpec[] = [
  {
    id: "general_sde",
    label: "General Software Engineer Intern",
    roleTitle: "Software Engineer Intern",
    jdText: `Software Engineer Intern
Required Qualifications:
- Strong foundations in Python, TypeScript or JavaScript, SQL databases (PostgreSQL or SQLite), REST APIs, and Git.
- Experience building full-stack web services or CLI developer tools cleanly.
Preferred:
- Exposure to Redis caching, automated testing (Playwright/Vitest), and serverless workers.`,
    expectedTopSkills: ["Python", "TypeScript", "PostgreSQL", "SQLite", "Git"],
    expectedUpperFoldProjects: ["ideOS", "Hangout"],
  },
  {
    id: "backend_intern",
    label: "Backend Engineering Intern",
    roleTitle: "Backend Engineering Intern",
    jdText: `Backend Engineering Intern
Requirements:
- Experience with PostgreSQL, SQLite, Redis distributed locking or connection pooling, and REST/RPC APIs.
- Understanding of concurrency, atomic state persistence, message queues, and failure recovery.
- Python, Node.js, FastAPI, or Cloudflare Workers.`,
    expectedTopSkills: ["PostgreSQL", "Redis", "SQLite", "Node.js", "FastAPI"],
    expectedUpperFoldProjects: ["ideOS", "Hangout", "KrishiMitra AI"],
  },
  {
    id: "fullstack_intern",
    label: "Full-Stack Engineering Intern",
    roleTitle: "Full-Stack Developer Intern",
    jdText: `Full-Stack Developer Intern
Requirements:
- Hands-on experience building modern web applications using Next.js, React, TypeScript, HTML/CSS, and backend persistence (PostgreSQL, Prisma, Supabase, or Cloudflare D1).
- Familiarity with Flutter or REST API integration for client-server workflows.`,
    expectedTopSkills: ["Next.js", "TypeScript", "HTML/CSS", "PostgreSQL", "Supabase"],
    expectedUpperFoldProjects: ["Hangout", "Nyaaya AI", "ideOS"],
  },
  {
    id: "aiml_intern",
    label: "AI/ML Engineering Intern",
    roleTitle: "AI/ML Engineering Intern",
    jdText: `AI/ML Engineering Intern
Requirements:
- Practical experience with Python, LLMs, RAG pipelines, embeddings, vector databases, NLP, TensorFlow or Scikit-learn, Pandas, and NumPy.
- Ability to build deterministic fallback workflows and evaluate retrieval/prediction reliability.`,
    expectedTopSkills: ["Python", "LLMs", "RAG", "Embeddings", "Scikit-learn"],
    expectedUpperFoldProjects: ["Nyaaya AI", "KrishiMitra AI", "ideOS"],
  },
];

function clamp10(n: number): number {
  return Math.max(0, Math.min(10, Math.round(n * 10) / 10));
}

/**
 * Evaluates a generated ResumeDoc against a manually defined human-recruiter rubric
 * for a fixed representative internship JD without touching third-party APIs.
 */
export function evaluateAgainstExternalBenchmark(
  doc: ResumeDoc,
  spec: BenchmarkJdSpec,
  bankEntries: BankEntry[]
): BenchmarkScenarioResult {
  const jdAnalysis = JDAnalysisService.analyzeDeterministic(spec.jdText, "benchmark-v1");
  const match = MatchScoreEngine.calculateScore(doc, jdAnalysis, bankEntries);
  const quality = ResumeQualityScorer.evaluate(doc, {
    jdAnalysis,
    jdMatchScore: match.totalScore,
    bankEntries,
  });
  const integrity = TruthBoundValidator.auditDocumentIntegrity(doc, bankEntries);

  const fullText = [
    doc.profile?.headline || "",
    doc.profile?.summary || "",
    ...(doc.skills || []).map((s) => `${s.category || ""}: ${s.name}`),
    ...(doc.experience || []).flatMap((e) => [e.position, e.company, ...e.bullets.map((b) => b.text)]),
    ...(doc.projects || []).flatMap((p) => [p.name, p.description || "", ...p.bullets.map((b) => b.text)]),
  ].join(" \n ");

  // 1. Keyword coverage (expected benchmark terms backed in bank, penalizing >36 stuffed tokens)
  const hitSkills = spec.expectedTopSkills.filter((sk) => matchesTermWithBoundary(fullText, sk));
  const stuffingPenalty = (doc.skills || []).length > 36 ? 2.5 : 0;
  const keywordCoverage = clamp10((hitSkills.length / spec.expectedTopSkills.length) * 10 - stuffingPenalty);

  // 2. Evidence relevance (aligned upper-fold summary + experience/project support)
  const summaryLower = (doc.profile?.summary || "").toLowerCase();
  const hasMotivational = containsGenericMotivationalSummary(summaryLower);
  const upperFoldText = [
    doc.profile?.summary || "",
    ...(doc.experience || []).slice(0, 2).flatMap((e) => e.bullets.map((b) => b.text)),
    ...(doc.projects || []).slice(0, 2).flatMap((p) => `${p.name} ${p.bullets.map((b) => b.text).join(" ")}`),
  ].join(" ");
  const upperHits = spec.expectedTopSkills.filter((sk) => matchesTermWithBoundary(upperFoldText, sk)).length;
  const evidenceRelevance = clamp10(
    (upperHits / spec.expectedTopSkills.length) * 7.5 +
      (summaryLower.includes(spec.roleTitle.split(" ")[0].toLowerCase()) ? 2.5 : 0.8) -
      (hasMotivational ? 3.5 : 0)
  );

  // 3. Technical specificity (from recalibrated scorer)
  const technicalSpecificity = quality.dimensions.technicalSpecificity.score;

  // 4. Achievement clarity (action-first, concise, free of boilerplate/filler)
  const allBullets = [
    ...(doc.experience || []).flatMap((e) => e.bullets.map((b) => b.text)),
    ...(doc.projects || []).flatMap((p) => p.bullets.filter((b) => !b.text.includes(" | ")).map((b) => b.text)),
  ];
  const gerundCount = allBullets.filter((b) =>
    /^(?:Building|Coordinating|Developing|Managing|Supporting|Handling|Serving)\b/i.test(b.trim())
  ).length;
  const fillerCount = allBullets.filter((b) =>
    /including development and deployment|likes building|easier to understand/i.test(b)
  ).length;
  const strongRatio =
    allBullets.length > 0
      ? allBullets.filter((b) => scoreBulletTechnicalQuality(b).hasStrongActionVerb).length / allBullets.length
      : 0;
  const achievementClarity = clamp10(
    strongRatio * 6.5 + (quality.dimensions.achievementStrength.score / 10) * 3.5 - gerundCount * 1.2 - fillerCount * 1.2
  );

  // 5. Recruiter scanability (clean headline, zero duplicates, crisp bullets)
  let intraDupPairs = 0;
  for (const p of doc.projects || []) {
    const clean = p.bullets.filter((b) => !b.text.includes(" | ")).map((b) => b.text);
    for (let i = 0; i < clean.length; i++) {
      for (let j = i + 1; j < clean.length; j++) {
        if (computeTokenJaccard(clean[i], clean[j]) >= 0.44) intraDupPairs++;
      }
    }
  }
  const hasHeadlineUrl = /https?:\/\//i.test(doc.profile?.headline || "");
  const recruiterScanability = clamp10(
    quality.dimensions.readability.score - (hasHeadlineUrl ? 2.5 : 0) - intraDupPairs * 1.5
  );

  // 6. Factual integrity
  const factualIntegrity = integrity.isGrounded
    ? 10
    : clamp10(10 - integrity.ungroundedSkills.length * 2 - integrity.ungroundedBullets.length * 2.5 - integrity.versionContradictions.length * 3);

  // 7. Section prioritization (expected role-relevant projects in top 2 + top skill groups align)
  const top2ProjectNames = (doc.projects || []).slice(0, 2).map((p) => p.name);
  const projPrioHits = spec.expectedUpperFoldProjects.filter((exp) =>
    top2ProjectNames.some((n) => n.toLowerCase().includes(exp.toLowerCase()))
  ).length;
  const firstTwoSkillCats = (doc.skills || []).slice(0, 12).map((s) => `${s.category || ""}:${s.name}`).join(" ");
  const skillPrioHits = spec.expectedTopSkills.filter((sk) => matchesTermWithBoundary(firstTwoSkillCats, sk)).length;
  const sectionPrioritization = clamp10(
    (projPrioHits > 0 ? Math.min(1, projPrioHits / Math.min(2, spec.expectedUpperFoldProjects.length)) * 6 : 0) +
      Math.min(4, (skillPrioHits / spec.expectedTopSkills.length) * 4)
  );

  const rubric: BenchmarkRubricBreakdown = {
    keywordCoverage,
    evidenceRelevance,
    technicalSpecificity,
    achievementClarity,
    recruiterScanability,
    factualIntegrity,
    sectionPrioritization,
  };

  const weightedRubricScore = Math.round(
    (Object.values(rubric).reduce((a, b) => a + b, 0) / 70) * 100
  );

  const notes: string[] = [];
  if (hasMotivational) notes.push("Summary contains generic motivational phrases.");
  if (hasHeadlineUrl) notes.push("Headline contains raw URL clutter.");
  if (intraDupPairs > 0) notes.push(`${intraDupPairs} intra-project duplicate bullet pair(s) remain.`);
  if (projPrioHits === 0) notes.push("Top 2 projects do not prioritize primary archetype work.");
  if (!integrity.isGrounded) notes.push("Ungrounded skills/claims flagged by TruthBoundValidator.");

  return {
    id: spec.id,
    label: spec.label,
    weightedRubricScore,
    intrinsicQualityScore: quality.overallScore,
    jdMatchScore: match.totalScore,
    rubric,
    notes,
  };
}

export function runBenchmarkSuite(
  docsByScenarioId: Record<BenchmarkJdSpec["id"], ResumeDoc>,
  bankEntries: BankEntry[]
): ExternalBenchmarkSuiteResult {
  const scenarios = REPRESENTATIVE_INTERNSHIP_BENCHMARK_JDS.map((spec) =>
    evaluateAgainstExternalBenchmark(docsByScenarioId[spec.id], spec, bankEntries)
  );

  const count = Math.max(1, scenarios.length);
  return {
    methodologyDisclaimer:
      "Evaluated using an internal deterministic 7-criterion recruiter rubric over representative SDE/Backend/Full-Stack/AI-ML JDs. Does not assert or guarantee compatibility with external commercial ATS products.",
    averageRubricScore: Math.round(scenarios.reduce((s, r) => s + r.weightedRubricScore, 0) / count),
    averageIntrinsicScore: Math.round(scenarios.reduce((s, r) => s + r.intrinsicQualityScore, 0) / count),
    averageJdMatchScore: Math.round(scenarios.reduce((s, r) => s + r.jdMatchScore, 0) / count),
    scenarios,
  };
}
