import {
  COMPLEMENTARY_TECH_RULES,
  ROLE_FIT_TAXONOMY,
  type RoleFitSkillRule,
  sanitizeRoleTitle,
} from "@/lib/scoring/roleFitInsight";
import { organizeAndPrioritizeResumeSkills } from "@/lib/services/portfolioSkillGrouping";
import {
  computeProjectArchetypeBonus,
  containsGenericMotivationalSummary,
  deduplicateIntraEntryBullets,
  detectTargetRoleArchetype,
  isVagueGenericProjectBullet,
  normalizeActionBulletText,
  sanitizeProfileHeadline,
  scoreBulletTechnicalQuality,
} from "@/lib/tailoring/contentIntelligence";

export interface ProjectAngleCandidateBullet {
  id?: string;
  text: string;
  sortOrder?: number | null;
  relevanceScore?: number;
  tags?: string[];
}

export interface ProjectAngleInput {
  title?: string | null;
  descriptionContext?: string | null;
  bullets: ProjectAngleCandidateBullet[];
  jdKeywords?: string[];
  jdTitle?: string | null;
  confidenceRank?: number | null;
  maxBullets?: number;
}

export interface ProjectAngleSelection {
  bullets: string[];
  matchedAngle: string | null;
  matchedKeywords: string[];
  relevanceScore: number;
  confidenceBonus: number;
  totalScore: number;
  usedSummaryPointsCount: number;
}

interface ScoredCandidate {
  text: string;
  source: "bullet" | "summary";
  index: number;
  jdMatches: number;
  domainMatches: number;
  hasMetric: boolean;
  preScore: number;
  score: number;
}

const DOMAIN_BUCKETS: Array<{ label: string; terms: string[] }> = [
  {
    label: "AI & LLM Agents",
    terms: [
      "llm",
      "agent",
      "agents",
      "rag",
      "embedding",
      "embeddings",
      "vector",
      "semantic",
      "retrieval",
      "prompt",
      "nlp",
      "openai",
      "gemini",
      "groq",
      "langchain",
      "langgraph",
      "eval",
      "evals",
      "ml",
      "machine learning",
      "model",
      "inference",
      "fine-tune",
      "ocr",
      "classification",
    ],
  },
  {
    label: "Backend & Systems",
    terms: [
      "api",
      "apis",
      "backend",
      "sql",
      "postgres",
      "postgresql",
      "database",
      "schema",
      "query",
      "queries",
      "redis",
      "queue",
      "queues",
      "worker",
      "workers",
      "distributed",
      "concurrency",
      "latency",
      "throughput",
      "caching",
      "auth",
      "security",
      "flask",
      "fastapi",
      "django",
      "node",
      "express",
      "prisma",
      "microservice",
      "server",
      "webhook",
    ],
  },
  {
    label: "Frontend & UX",
    terms: [
      "frontend",
      "ui",
      "ux",
      "react",
      "next.js",
      "nextjs",
      "typescript",
      "javascript",
      "tailwind",
      "css",
      "html",
      "responsive",
      "component",
      "dashboard",
      "accessibility",
      "design",
      "client",
      "ssr",
      "state",
      "browser",
    ],
  },
  {
    label: "Cloud & DevOps",
    terms: [
      "cloud",
      "cloudflare",
      "docker",
      "kubernetes",
      "ci/cd",
      "deploy",
      "deployment",
      "aws",
      "gcp",
      "serverless",
      "wrangler",
      "monitoring",
      "observability",
      "pipeline",
    ],
  },
  {
    label: "Data & Analytics",
    terms: [
      "analytics",
      "etl",
      "ranking",
      "recommender",
      "recommendation",
      "personalisation",
      "personalization",
      "index",
      "search",
      "pandas",
      "numpy",
      "normalization",
      "metrics",
      "forecasting",
    ],
  },
];

const STOPWORDS = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "into",
  "using",
  "built",
  "developed",
  "created",
  "designed",
  "implemented",
  "engineered",
  "system",
  "platform",
  "application",
  "project",
  "user",
  "users",
]);

function normalizeLower(text: string): string {
  return text.toLowerCase().replace(/\s+/g, " ").trim();
}

function tokenizeWords(text: string): Set<string> {
  const words = normalizeLower(text)
    .replace(/[^a-z0-9+.#/\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length > 2 && !STOPWORDS.has(w));
  return new Set(words);
}

/**
 * Detects concise stack-tag lines like "Next.js | PostgreSQL | Redis"
 * so they remain pinned cleanly at the top of project points when present.
 */
export function isPipeTechStackLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed || !trimmed.includes("|")) return false;
  const segments = trimmed
    .split("|")
    .map((s) => s.trim())
    .filter(Boolean);
  if (segments.length < 2 || trimmed.length > 150) return false;
  // Reject prose sentences joined by pipes
  const avgWords =
    segments.reduce((sum, s) => sum + s.split(/\s+/).length, 0) / segments.length;
  return avgWords <= 3.5;
}

/**
 * Splits a project's free-form description/context note into clean candidate statements
 * without breaking dotted tech names (Next.js, Node.js) or decimal numbers (99.9%).
 */
export function splitSummaryIntoPoints(summary?: string | null): string[] {
  if (!summary) return [];
  const rawLines = summary
    .replace(/\r\n/g, "\n")
    .split(/\n+/)
    .map((line) => line.replace(/^[\s•*\-–—]+/, "").trim())
    .filter(Boolean);

  const points: string[] = [];
  for (const line of rawLines) {
    if (isPipeTechStackLine(line)) continue;
    // Split on sentence boundaries ". " or "; " only when followed by a word or uppercase letter,
    // avoiding ".js", ".py", "e.g.", or decimals like "99.5%".
    const protectedText = line
      .replace(/\b(e\.g|i\.e|vs|etc)\./gi, "$1__DOT__")
      .replace(/(\w)\.(js|ts|py|io|ai|net)\b/gi, "$1__DOT__$2")
      .replace(/(\d)\.(\d)/g, "$1__DOT__$2");

    const fragments = protectedText
      .split(/(?<=[.!?])\s+(?=[A-Z0-9])|;\s+/)
      .map((s) => s.replace(/__DOT__/g, ".").trim())
      .filter((s) => s.length >= 20);

    for (const fragment of fragments) {
      const cleaned = fragment.endsWith(".") ? fragment : `${fragment}.`;
      points.push(cleaned);
    }
  }

  return points;
}

function isDuplicateStatement(candidate: string, existingTexts: string[]): boolean {
  const candNorm = normalizeLower(candidate);
  const candTokens = tokenizeWords(candidate);
  if (candTokens.size === 0) return true;

  for (const existing of existingTexts) {
    const existingNorm = normalizeLower(existing);
    if (existingNorm.includes(candNorm) || candNorm.includes(existingNorm)) {
      return true;
    }
    const existingTokens = tokenizeWords(existing);
    if (existingTokens.size === 0) continue;

    let overlap = 0;
    for (const t of candTokens) {
      if (existingTokens.has(t)) overlap++;
    }
    const minLen = Math.min(candTokens.size, existingTokens.size);
    if (minLen > 0 && overlap / minLen >= 0.65) {
      return true;
    }
  }
  return false;
}

const BOUNDARY_REGEX_CACHE = new Map<string, RegExp>();

/**
 * Matches a keyword/skill term with alphanumeric/symbol boundaries so short tokens
 * never trigger false substring hits ("java" in "javascript", "cv" in "opencv",
 * "py" in "python", "js" in "next.js"/"json-rpc", "go" in "google").
 */
export function matchesTermWithBoundary(text: string, term: string): boolean {
  const clean = term.trim();
  if (!clean || clean.length < 2 || !text) return false;
  const lower = clean.toLowerCase();

  let pattern = BOUNDARY_REGEX_CACHE.get(lower);
  if (!pattern) {
    if (lower === "next.js" || lower === "nextjs") {
      pattern = /\bnext\.?js\b/i;
    } else if (lower === "node.js" || lower === "nodejs") {
      pattern = /\bnode\.?js\b/i;
    } else if (lower === "react" || lower === "react.js" || lower === "reactjs") {
      pattern = /\breact(?:\.?js|js)?\b/i;
    } else if (lower === "c++" || lower === "cpp") {
      pattern = /(?:^|[^a-z0-9])c\+\+(?=$|[^a-z0-9+#])|\bcpp\b/i;
    } else if (lower === "ci/cd" || lower === "cicd") {
      pattern = /\bci\s*\/?\s*cd\b/i;
    } else {
      const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
      pattern = new RegExp(`(?<![a-z0-9+#.])${escaped}(?![a-z0-9+#.])`, "i");
    }
    BOUNDARY_REGEX_CACHE.set(lower, pattern);
  }
  return pattern.test(text);
}

const CANONICAL_RULE_LOOKUP: Map<string, RoleFitSkillRule> = (() => {
  const lookup = new Map<string, RoleFitSkillRule>();
  const allRules = [...ROLE_FIT_TAXONOMY, ...COMPLEMENTARY_TECH_RULES];
  for (const rule of allRules) {
    lookup.set(rule.canonical.toLowerCase(), rule);
  }
  for (const rule of allRules) {
    for (const alias of rule.aliases) {
      const key = alias.trim().toLowerCase();
      if (key && !lookup.has(key)) {
        lookup.set(key, rule);
      }
    }
  }
  return lookup;
})();

/**
 * Collapses JD keyword lists (including any legacy synonym arrays) to deduplicated
 * canonical requirement terms without re-introducing redundant aliases.
 */
export function extractCanonicalJdKeywords(terms: Array<string | null | undefined>): string[] {
  const result: string[] = [];
  const seen = new Set<string>();
  for (const raw of terms) {
    const clean = (raw || "").trim();
    if (clean.length < 2) continue;
    const rule = CANONICAL_RULE_LOOKUP.get(clean.toLowerCase());
    const canonical = rule ? rule.canonical : clean;
    const key = canonical.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      result.push(canonical);
    }
  }
  return result;
}

export interface CanonicalMatchEvaluation {
  matchedCanonicals: string[];
  domainHits: number;
  techHits: number;
  weightedScore: number;
}

/**
 * Evaluates text against canonical JD requirements, awarding at most one hit per
 * canonical skill group and weighting core domain matches above generic tool/language mentions.
 */
export function evaluateCanonicalJdMatches(
  text: string,
  jdTerms: string[]
): CanonicalMatchEvaluation {
  if (!text || jdTerms.length === 0) {
    return { matchedCanonicals: [], domainHits: 0, techHits: 0, weightedScore: 0 };
  }

  const canonicals = extractCanonicalJdKeywords(jdTerms);
  const matchedCanonicals: string[] = [];
  let domainHits = 0;
  let techHits = 0;

  for (const canonical of canonicals) {
    const rule = CANONICAL_RULE_LOOKUP.get(canonical.toLowerCase());
    const matched = rule
      ? rule.pattern.test(text) || matchesTermWithBoundary(text, rule.canonical)
      : matchesTermWithBoundary(text, canonical);
    if (!matched) continue;

    matchedCanonicals.push(canonical);
    if (rule?.category === "domain") {
      domainHits += 1;
    } else if (rule?.category !== "soft_skill") {
      techHits += 1;
    }
  }

  return {
    matchedCanonicals,
    domainHits,
    techHits,
    weightedScore: domainHits * 14 + techHits * 9 + (matchedCanonicals.length - domainHits - techHits) * 4,
  };
}

function countTermMatches(textLower: string, terms: string[]): string[] {
  return evaluateCanonicalJdMatches(textLower, terms).matchedCanonicals;
}

function getActiveDomainBuckets(
  jdKeywords: string[],
  jdTitle?: string | null
): Array<{ label: string; terms: string[] }> {
  const jdBlob = normalizeLower(`${jdTitle || ""} ${jdKeywords.join(" ")}`);
  if (!jdBlob) return [];
  return DOMAIN_BUCKETS.filter((bucket) =>
    bucket.terms.some((term) => matchesTermWithBoundary(jdBlob, term))
  );
}

/**
 * Converts a user-assigned project confidence rank (0 = #1 highest confidence)
 * into a tie-breaking / prioritization bonus so user preference guides selection
 * without overriding strong role-relevance mismatches.
 */
export function confidenceRankToBonus(confidenceRank?: number | null): number {
  if (typeof confidenceRank !== "number" || !Number.isFinite(confidenceRank) || confidenceRank < 0) {
    return 0;
  }
  return Math.max(0, 20 - Math.min(Math.floor(confidenceRank), 4) * 5);
}

const TECHNICAL_SIGNAL_TERMS = [
  "architected",
  "optimized",
  "engineered",
  "designed",
  "built",
  "implemented",
  "deployed",
  "redis",
  "postgresql",
  "postgres",
  "sqlite",
  "api",
  "apis",
  "latency",
  "throughput",
  "concurrency",
  "distributed",
  "serverless",
  "pipeline",
  "llm",
  "rag",
  "embeddings",
  "agent",
  "mcp",
  "queue",
  "queues",
  "caching",
  "normalization",
  "hmac",
  "next.js",
  "cloudflare",
  "prisma",
  "flask",
  "django",
  "python",
  "typescript",
];

const GENERIC_NON_TECH_PHRASES = [
  "serving as a core council",
  "handling logistics",
  "managing technical initiatives",
  "communication, and event operations",
];

const UNQUANTIFIED_SITE_OVERLAP_PATTERNS: RegExp[] = [
  /\bcouncil\s+web\s*site\b/i,
  /\bhackathon\s+(?:web\s*site|platform)\b/i,
];

function extractNormalizedMetricNumbers(text: string): Set<string> {
  const nums = new Set<string>();
  const matches = text.match(/\b\d[\d,]*(?:\.\d+)?\b/g) || [];
  for (const m of matches) {
    nums.add(m.replace(/,/g, ""));
  }
  return nums;
}

function hasDistinctMetricOrTechVsPrior(candidateText: string, priorText: string): boolean {
  const candNums = extractNormalizedMetricNumbers(candidateText);
  const priorNums = extractNormalizedMetricNumbers(priorText);
  for (const n of candNums) {
    if (!priorNums.has(n)) {
      return true;
    }
  }
  const candTechSignals = TECHNICAL_SIGNAL_TERMS.filter((t) =>
    matchesTermWithBoundary(candidateText, t)
  );
  for (const tech of candTechSignals) {
    if (!matchesTermWithBoundary(priorText, tech)) {
      return true;
    }
  }
  return false;
}

function hasCrossRoleRedundancy(candidateText: string, priorTexts: string[]): boolean {
  if (!priorTexts || priorTexts.length === 0) return false;
  const candTokens = tokenizeWords(candidateText);

  for (const prior of priorTexts) {
    // Different-year metrics (e.g. 1,000+ participants vs 1,500+ in another year) represent
    // distinct historical scale rather than a redundant duplicate.
    if (hasDistinctMetricOrTechVsPrior(candidateText, prior)) {
      continue;
    }

    const overlapsUnquantifiedSite = UNQUANTIFIED_SITE_OVERLAP_PATTERNS.some(
      (pat) => pat.test(candidateText) && pat.test(prior)
    );
    if (overlapsUnquantifiedSite && candTokens.size > 0) {
      return true;
    }

    if (candTokens.size < 4) continue;
    const priorTokens = tokenizeWords(prior);
    if (priorTokens.size < 4) continue;
    let overlap = 0;
    for (const token of candTokens) {
      if (priorTokens.has(token)) overlap += 1;
    }
    const minLen = Math.min(candTokens.size, priorTokens.size);
    if (minLen > 0 && overlap / minLen >= 0.5) {
      return true;
    }
  }
  return false;
}

/**
 * Ranks experience bullets so technical, quantified, and role-relevant bullets
 * always beat generic administrative and unquantified duplicate bullets when space on A4 is budgeted.
 */
export function selectExperienceBulletsForRole<
  T extends { id?: string; text: string; sortOrder?: number | null },
>(params: {
  bullets: T[];
  jdKeywords?: string[];
  jdTitle?: string | null;
  maxBullets?: number;
  avoidCoveredTexts?: string[];
}): T[] {
  const avoidCoveredTexts = params.avoidCoveredTexts || [];
  const cleanedBullets = (params.bullets || [])
    .map((b) => ({
      ...b,
      text: normalizeActionBulletText(b.text || ""),
    }))
    .filter((b) => b.text.length > 0);
  const normalizedBullets = deduplicateIntraEntryBullets(cleanedBullets, 0.46);

  const maxBullets = Math.max(1, params.maxBullets ?? 4);
  const hasOverlapWithPrior =
    avoidCoveredTexts.length > 0 &&
    normalizedBullets.some((b) => hasCrossRoleRedundancy(b.text, avoidCoveredTexts));

  if (
    normalizedBullets.length <= maxBullets &&
    !hasOverlapWithPrior &&
    (!params.jdKeywords || params.jdKeywords.length === 0)
  ) {
    return normalizedBullets;
  }

  const jdKeywords = extractCanonicalJdKeywords(params.jdKeywords ?? []);
  const cleanTitle = params.jdTitle ? sanitizeRoleTitle(params.jdTitle) : "";
  const effectiveTitle = cleanTitle && cleanTitle !== "Target Role" ? cleanTitle : "";
  const activeDomains = getActiveDomainBuckets(jdKeywords, effectiveTitle);
  const titleTerms = tokenizeWords(effectiveTitle);

  const scored = normalizedBullets.map((b, idx) => {
    const lower = normalizeLower(b.text);
    const jdHits = countTermMatches(lower, jdKeywords).length;
    let domainHits = 0;
    for (const bucket of activeDomains) {
      if (bucket.terms.some((term) => matchesTermWithBoundary(lower, term))) domainHits++;
    }
    let titleHits = 0;
    for (const t of titleTerms) {
      if (matchesTermWithBoundary(lower, t)) titleHits++;
    }
    const techSignalCount = TECHNICAL_SIGNAL_TERMS.filter((t) =>
      matchesTermWithBoundary(lower, t)
    ).length;
    const bulletQuality = scoreBulletTechnicalQuality(b.text);
    const hasMetric = /\d+(?:\.\d+)?[%+x]|\b\d{2,}\b|<\s*\d+ms/i.test(b.text);
    const isGenericAdmin =
      (!hasMetric && GENERIC_NON_TECH_PHRASES.some((phrase) => lower.includes(phrase))) ||
      bulletQuality.isLowTechLogistics;
    const isCrossRoleDuplicate = hasCrossRoleRedundancy(b.text, avoidCoveredTexts);

    const score =
      jdHits * 14 +
      titleHits * 6 +
      domainHits * 5 +
      Math.min(techSignalCount, 4) * 5 +
      Math.round(bulletQuality.total * 0.14) +
      (hasMetric ? 9 : 0) -
      (isGenericAdmin ? 16 : 0) -
      (isCrossRoleDuplicate ? 18 : 0);

    return { bullet: b, idx, score };
  });

  return scored
    .sort((a, b) => b.score - a.score || a.idx - b.idx)
    .slice(0, maxBullets)
    .map((s) => s.bullet);
}

/**
 * Resolves the candidate's real narrative summary from Vault profile entries,
 * skipping short contact-only rows or duplicates of the headline.
 */
export function extractProfileSummaryFromEntries(
  entries: Array<{
    entryType?: string;
    title?: string | null;
    descriptionContext?: string | null;
    bullets?: Array<{ text: string }> | null;
  }>,
  headline?: string | null
): string {
  const cleanHeadline = normalizeLower(headline || "");
  const profileEntries = entries.filter((e) => e.entryType === "profile");
  const candidates: Array<{ text: string; priority: number }> = [];

  for (const entry of profileEntries) {
    const isSummaryTitle = /summary|about|bio|profile overview/i.test(entry.title || "");
    const texts = [
      entry.descriptionContext || "",
      ...(entry.bullets || []).map((b) => b.text || ""),
    ];
    for (const raw of texts) {
      const trimmed = raw.trim();
      if (!trimmed) continue;
      if (/^(email|phone|headline|link|location|github|linkedin|portfolio)\s*:/i.test(trimmed)) {
        continue;
      }
      if (cleanHeadline && normalizeLower(trimmed) === cleanHeadline) {
        continue;
      }
      if (trimmed.length < 35 && !isSummaryTitle) continue;
      candidates.push({
        text: trimmed,
        priority: (isSummaryTitle ? 1000 : 0) + trimmed.length,
      });
    }
  }

  candidates.sort((a, b) => b.priority - a.priority);
  return candidates[0]?.text || "";
}

/**
 * Returns award issuer/details only when distinct from the award title itself.
 */
export function normalizeDistinctAwardIssuer(
  title?: string | null,
  issuer?: string | null
): string {
  const cleanTitle = normalizeLower(title || "");
  const cleanIssuer = (issuer || "").trim();
  if (!cleanIssuer) return "";
  if (normalizeLower(cleanIssuer) === cleanTitle) return "";
  return cleanIssuer;
}

function formatReadableSkillList(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

/**
 * Consolidates repeated same-prefix awards (e.g., "2x Hackathon Winner [PKP Hacks]"
 * and "2x Hackathon Winner [Pixels Sies]") onto a single scannable line while
 * keeping distinct standalone awards separate.
 */
export function consolidateAwardsForDisplay<
  T extends { id: string; name: string; issuer?: string; issueDate?: string },
>(awards: T[]): T[] {
  if (!awards || awards.length <= 1) return awards || [];

  const splitAwardParts = (rawName: string): { base: string; qualifier: string } => {
    const clean = (rawName || "").replace(/\s+/g, " ").trim();
    const bracketMatch = clean.match(/^(.+?)\s*(?:\[([^\]]+)\]|\(([^)]+)\))\s*$/);
    if (bracketMatch) {
      return {
        base: bracketMatch[1].trim(),
        qualifier: (bracketMatch[2] || bracketMatch[3] || "").trim(),
      };
    }
    const dashMatch = clean.match(/^(.+?)\s+[—–-]\s+(.+)$/);
    if (dashMatch) {
      return {
        base: dashMatch[1].trim(),
        qualifier: dashMatch[2].trim(),
      };
    }
    return { base: clean, qualifier: "" };
  };

  const groups = new Map<
    string,
    { baseDisplay: string; qualifiers: string[]; items: T[] }
  >();
  const order: string[] = [];

  for (const item of awards) {
    const cleanName = (item.name || "").replace(/\s+/g, " ").trim();
    if (!cleanName) continue;
    const { base, qualifier } = splitAwardParts(cleanName);
    const key = base.toLowerCase();
    if (!groups.has(key)) {
      groups.set(key, { baseDisplay: base, qualifiers: [], items: [] });
      order.push(key);
    }
    const g = groups.get(key)!;
    g.items.push(item);
    const distinctIssuer = normalizeDistinctAwardIssuer(cleanName, item.issuer);
    for (const q of [qualifier, distinctIssuer]) {
      if (q && !g.qualifiers.some((ex) => ex.toLowerCase() === q.toLowerCase())) {
        g.qualifiers.push(q);
      }
    }
  }

  const consolidated: T[] = [];
  for (const key of order) {
    const g = groups.get(key)!;
    if (g.items.length === 1) {
      consolidated.push(g.items[0]);
      continue;
    }
    const first = g.items[0];
    const mergedName =
      g.qualifiers.length > 0
        ? `${g.baseDisplay} — ${g.qualifiers.join(", ")}`
        : g.baseDisplay;
    const mergedIssueDate = g.items.find((i) => i.issueDate)?.issueDate;
    consolidated.push({
      ...first,
      name: mergedName,
      issuer: "",
      ...(mergedIssueDate ? { issueDate: mergedIssueDate } : {}),
    });
  }
  return consolidated;
}

function summarizeWorkEntriesText(
  entries: Array<{
    descriptionContext?: string | null;
    bullets?: Array<{ text: string }> | null;
  }>
): string {
  return entries
    .map(
      (e) =>
        `${e.descriptionContext || ""} ${(e.bullets || []).map((b) => b.text).join(" ")}`
    )
    .join(" ");
}

/**
 * Generates a truthful, concise 2-sentence role-tailored professional summary strictly grounded
 * in verified Career Vault evidence:
 * - Clearly distinguishes skills used in internship/leadership experience vs independent projects
 * - Never mentions specific project names, heading artifacts, redundant aliases, or unrecorded skills
 */
export function adaptSummaryForRole(params: {
  rawSummary?: string | null;
  headline?: string | null;
  entries: Array<{
    id?: string;
    entryType?: string;
    title?: string | null;
    organization?: string | null;
    descriptionContext?: string | null;
    bullets?: Array<{ text: string }> | null;
  }>;
  jdKeywords?: string[];
  jdTitle?: string | null;
}): string {
  const rawSummary = (params.rawSummary || "").replace(/\s+/g, " ").trim();
  const headline = (params.headline || "").replace(/\s+/g, " ").trim();
  const jdKeywords = extractCanonicalJdKeywords(params.jdKeywords || []);
  const sanitizedTitle = params.jdTitle ? sanitizeRoleTitle(params.jdTitle) : "";
  const effectiveRoleTitle =
    sanitizedTitle && sanitizedTitle !== "Target Role" ? sanitizedTitle : "";

  const isMotivationalFluff = containsGenericMotivationalSummary(rawSummary);
  if (jdKeywords.length === 0 && !effectiveRoleTitle && !isMotivationalFluff) {
    return rawSummary;
  }

  // Preserve a concise, evidence-grounded Career Vault summary ONLY when it avoids generic
  // motivational fluff (e.g., "likes building things", "picking up new tools quickly") AND
  // no explicit target role adaptation is needed or the summary already includes role alignment.
  const rawWordCount = rawSummary ? rawSummary.split(/\s+/).length : 0;
  const cleanHeadline = sanitizeProfileHeadline(headline);
  const hasSubstantiveVaultSummary =
    rawSummary.length >= 80 &&
    rawWordCount >= 12 &&
    !isMotivationalFluff &&
    normalizeLower(rawSummary) !== normalizeLower(cleanHeadline || headline) &&
    (!effectiveRoleTitle ||
      new RegExp(`\\b${effectiveRoleTitle.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(rawSummary));
  if (hasSubstantiveVaultSummary) {
    return rawSummary
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();
  }

  const expEntries = params.entries.filter((e) => e.entryType === "experience");
  const projEntries = params.entries.filter((e) => e.entryType === "project");
  const skillEntries = params.entries.filter(
    (e) => e.entryType === "skill_group" || e.entryType === "skill"
  );

  const expEvidenceText = summarizeWorkEntriesText(expEntries);
  const projEvidenceText = summarizeWorkEntriesText(projEntries);
  const skillEvidenceText = skillEntries
    .map((e) => `${e.title || ""} ${(e.bullets || []).map((b) => b.text).join(" ")}`)
    .join(" ");
  const combinedEvidenceText = `${rawSummary} ${expEvidenceText} ${projEvidenceText} ${skillEvidenceText}`;

  const technicalJdKeywords = jdKeywords.filter((kw) => {
    const rule = CANONICAL_RULE_LOOKUP.get(kw.toLowerCase());
    return !rule || rule.category !== "soft_skill";
  });

  // Prioritize concrete skill/tool/domain names over broad umbrella buckets in prose summaries
  const concreteFirst = [...technicalJdKeywords].sort((a, b) => {
    const aBroad = a === "Retrieval & Ranking" ? 1 : 0;
    const bBroad = b === "Retrieval & Ranking" ? 1 : 0;
    return aBroad - bBroad;
  });

  const expMatchedAll = evaluateCanonicalJdMatches(expEvidenceText, concreteFirst).matchedCanonicals;
  const projMatchedAll = evaluateCanonicalJdMatches(projEvidenceText, concreteFirst).matchedCanonicals;
  const tagMatchedAll = evaluateCanonicalJdMatches(`${rawSummary} ${skillEvidenceText}`, concreteFirst).matchedCanonicals;

  const expSkills = expMatchedAll.slice(0, 3);
  const expSet = new Set(expSkills.map((s) => s.toLowerCase()));
  const projSkills = projMatchedAll
    .filter((s) => !expSet.has(s.toLowerCase()))
    .slice(0, expSkills.length > 0 ? 4 : 5);
  const coveredSet = new Set([...expSkills, ...projSkills].map((s) => s.toLowerCase()));
  const tagOnlySkills = tagMatchedAll.filter((s) => !coveredSet.has(s.toLowerCase())).slice(0, 3);

  if (expSkills.length === 0 && projSkills.length === 0 && tagOnlySkills.length === 0) {
    const fallbackHeadline = sanitizeProfileHeadline(headline).replace(/\.+$/, "").trim();
    const isFluffSummary =
      /\b(?:who likes building|actually get used|picking up new tools|turning ideas into|figuring out problems from scratch|fast learner|quick learner|passionate about|eager to learn|enjoys? (?:building|figuring|picking))\b/i.test(
        rawSummary
      );
    if (rawSummary && !isFluffSummary) return rawSummary;

    const fallbackTechs = Array.from(
      new Set(
        (combinedEvidenceText.match(
          /\b(?:Python|TypeScript|JavaScript|Next\.js|React|PostgreSQL|SQLite|Redis|Docker|Cloudflare Workers|FastAPI|Node\.js|Flutter|RAG|LLMs|MCP|Linux|Git)\b/g
        ) || []).slice(0, 6)
      )
    );
    const leadIdentity = fallbackHeadline || "Software Engineering candidate";
    const roleClause = effectiveRoleTitle ? ` targeting ${effectiveRoleTitle} roles` : "";
    const stackClause =
      fallbackTechs.length > 0 ? `, building production systems with ${formatReadableSkillList(fallbackTechs)}` : "";
    return `${leadIdentity}${roleClause}${stackClause}.`;
  }

  // Synthesize grounded capability domains directly from evidenced Vault technologies
  const capabilityPillars: string[] = [];
  if (/\b(nlp|natural language|rag|embeddings?|llms?|generative ai|genai|machine learning|\bml\b|tensorflow|scikit[- ]learn|opencv|computer vision|object detection)\b/i.test(combinedEvidenceText)) {
    capabilityPillars.push("applied AI & ML workflows");
  }
  if (/\b(cloudflare|workers|postgresql|postgres|sqlite|sql|redis|fastapi|flask|django|node\.?js|rest(?:ful)?\s*apis?|serverless|backend|distributed|mcp|json[- ]rpc)\b/i.test(combinedEvidenceText)) {
    capabilityPillars.push("backend services and data systems");
  }
  if (/\b(react|next\.?js|typescript|javascript|flutter|tailwind|full[- ]stack)\b/i.test(combinedEvidenceText)) {
    capabilityPillars.push("full-stack web applications");
  }
  if (capabilityPillars.length === 0) {
    capabilityPillars.push("software systems");
  }

  const normalizedHeadline = sanitizeProfileHeadline(headline).replace(/\.+$/, "").trim();
  const hasCompEngEdu = params.entries.some(
    (e) => e.entryType === "education" && /computer engineering/i.test(e.title || "")
  );
  const lead =
    normalizedHeadline ||
    (hasCompEngEdu ? "Computer Engineering candidate" : "Engineering candidate");
  const roleTargetClause = effectiveRoleTitle
    ? ` applying for ${effectiveRoleTitle} roles`
    : "";

  const hasInternExp = expEntries.some((e) => /\bintern\b/i.test(e.title || ""));
  const hasLeadExp = expEntries.some((e) => /\b(?:lead|director|head|chair|founder)\b/i.test(e.title || ""));
  const expScopeLabel =
    hasInternExp && hasLeadExp
      ? "internship and technical leadership experience"
      : hasInternExp
        ? "engineering internship experience"
        : hasLeadExp
          ? "technical leadership and engineering experience"
          : "hands-on engineering experience";

  let evidenceClause = "";
  if (expSkills.length > 0 && projSkills.length > 0) {
    evidenceClause = `with ${expScopeLabel} in ${formatReadableSkillList(expSkills)} and project work integrating ${formatReadableSkillList(projSkills)}`;
  } else if (projSkills.length > 0) {
    evidenceClause =
      expEntries.length > 0
        ? `with project work building and integrating ${formatReadableSkillList(projSkills)} alongside ${expScopeLabel}`
        : `with project work building and integrating ${formatReadableSkillList(projSkills)}`;
  } else if (expSkills.length > 0) {
    evidenceClause = `with hands-on experience building systems using ${formatReadableSkillList(expSkills)}`;
  } else {
    evidenceClause = `with foundational skills in ${formatReadableSkillList(tagOnlySkills)}`;
  }

  // Surface up to one verified scale/reliability highlight directly observed in Vault bullets (no invention)
  const verifiedMetricMatches = Array.from(
    new Set(
      `${expEvidenceText} ${projEvidenceText}`.match(
        /\b\d[\d,]*\+\s*(?:concurrent users|users|participants|teams|npm downloads|AI IDEs)\b|<\s*\d+\s*ms\s*p95 latency\b/gi
      ) || []
    )
  ).slice(0, 2);

  const pillarsClause = formatReadableSkillList(capabilityPillars.slice(0, 3));
  const sentence1 = `${lead}${roleTargetClause}, ${evidenceClause}.`;
  const sentence2 =
    verifiedMetricMatches.length > 0
      ? `Focused on delivering ${pillarsClause}, backed by production scale (${verifiedMetricMatches.join(", ")}).`
      : `Focused on architecting reliable ${pillarsClause}.`;

  return `${sentence1} ${sentence2}`;
}

/**
 * Reorders skills so the categories and individual tokens most relevant to the target JD
 * appear first in the Technical Skills section.
 */
export function orderSkillsForRole(
  skills: Array<{ name: string; category?: string }>,
  jdKeywords?: string[]
): Array<{ name: string; category?: string }> {
  const keywords = extractCanonicalJdKeywords(jdKeywords || []);
  if (keywords.length === 0 || skills.length === 0) return skills;

  const scoreSkill = (skillName: string) =>
    evaluateCanonicalJdMatches(skillName, keywords).matchedCanonicals.length > 0 ? 1 : 0;

  // Group preserving original category order as tie-breaker
  const catOrder: string[] = [];
  const byCat = new Map<string, Array<{ name: string; category?: string }>>();
  for (const s of skills) {
    const cat = s.category || "General";
    if (!byCat.has(cat)) {
      catOrder.push(cat);
      byCat.set(cat, []);
    }
    byCat.get(cat)!.push(s);
  }

  const rankedCats = catOrder
    .map((cat, idx) => {
      const items = byCat.get(cat) || [];
      const hits = items.reduce((acc, item) => acc + scoreSkill(item.name), 0);
      const sortedItems = [...items].sort((a, b) => scoreSkill(b.name) - scoreSkill(a.name));
      return { cat, idx, hits, items: sortedItems };
    })
    .sort((a, b) => b.hits - a.hits || a.idx - b.idx);

  return rankedCats.flatMap((c) => c.items);
}

/**
 * Extracts deduplicated, evidence-tiered skills from Career Vault `skill_group`/`skill` entries,
 * stripping soft-skill fluff and organizing skills into sensible engineering categories ordered
 * by JD relevance and experience/project evidence provenance.
 */
export function extractOrderedSkillsFromVault(
  entries: Array<{
    entryType?: string;
    title?: string | null;
    descriptionContext?: string | null;
    bullets?: Array<{ text: string }> | null;
  }>,
  jdKeywords?: string[]
): Array<{ name: string; category?: string }> {
  const rawSkills: Array<{ name: string; category?: string | null }> = [];
  const experienceTexts: string[] = [];
  const projectTexts: string[] = [];

  for (const entry of entries) {
    const combinedText = [
      entry.title || "",
      entry.descriptionContext || "",
      ...(entry.bullets || []).map((b) => b.text),
    ]
      .filter(Boolean)
      .join(" ");

    if (entry.entryType === "experience") {
      experienceTexts.push(combinedText);
    } else if (entry.entryType === "project") {
      projectTexts.push(combinedText);
    } else if (entry.entryType === "skill_group" || entry.entryType === "skill") {
      for (const b of entry.bullets || []) {
        rawSkills.push({ name: b.text, category: entry.title || undefined });
      }
    }
  }

  const organized = organizeAndPrioritizeResumeSkills({
    rawSkills,
    experienceTexts,
    projectTexts,
    jdKeywords,
  });

  if (organized.length > 0) {
    return organized.map((s) => ({ name: s.name, category: s.category }));
  }

  // Fallback for minimalist profiles without categorized tokens
  const skills: Array<{ name: string; category?: string }> = [];
  const seen = new Set<string>();
  for (const entry of entries) {
    if (entry.entryType !== "skill_group" && entry.entryType !== "skill") continue;
    for (const b of entry.bullets || []) {
      for (const token of b.text.split(/[,•|\n;]+/).map((t) => t.trim()).filter(Boolean)) {
        const key = token.toLowerCase();
        if (seen.has(key)) continue;
        seen.add(key);
        skills.push({ name: token, category: entry.title || undefined });
      }
    }
  }
  return orderSkillsForRole(skills, jdKeywords);
}

/**
 * Selects the strongest role-tailored bullets for a project from both its existing bullets
 * and its multi-angle `descriptionContext` summary notes, without inventing any facts.
 */
export function selectProjectAnglePoints(input: ProjectAngleInput): ProjectAngleSelection {
  const maxBullets = Math.max(1, input.maxBullets ?? 2);
  const jdKeywords = extractCanonicalJdKeywords(input.jdKeywords ?? []);
  const cleanTitle = input.jdTitle ? sanitizeRoleTitle(input.jdTitle) : "";
  const effectiveTitle = cleanTitle && cleanTitle !== "Target Role" ? cleanTitle : "";
  const hasTargetRole = jdKeywords.length > 0 || Boolean(effectiveTitle);

  const cleanBullets = (input.bullets ?? [])
    .map((b) => ({ ...b, text: normalizeActionBulletText(b.text ?? "") }))
    .filter((b) => b.text.length > 0);

  const stackLine = (input.bullets ?? [])
    .map((b) => (b.text ?? "").replace(/\s+/g, " ").trim())
    .find((t) => isPipeTechStackLine(t)) ?? null;
  const contentBulletsRaw = cleanBullets.filter((b) => b.text.replace(/\.$/, "") !== (stackLine || "").replace(/\.$/, ""));
  const contentBullets = deduplicateIntraEntryBullets(contentBulletsRaw, 0.45);
  const roleArchetype = detectTargetRoleArchetype(effectiveTitle, jdKeywords);

  const summaryPoints = splitSummaryIntoPoints(input.descriptionContext).filter(
    (sp) => !isDuplicateStatement(sp, contentBullets.map((b) => b.text))
  );

  const activeDomains = getActiveDomainBuckets(jdKeywords, effectiveTitle);
  const titleTerms = tokenizeWords(effectiveTitle);

  const candidates: ScoredCandidate[] = [
    ...contentBullets.map((b, idx) => ({
      text: b.text,
      source: "bullet" as const,
      index: idx,
      jdMatches: 0,
      domainMatches: 0,
      hasMetric: /\d/.test(b.text),
      preScore: b.relevanceScore ?? 0,
      score: 0,
    })),
    ...summaryPoints.map((sp, idx) => ({
      text: sp,
      source: "summary" as const,
      index: idx,
      jdMatches: 0,
      domainMatches: 0,
      hasMetric: /\d/.test(sp),
      preScore: 0,
      score: 0,
    })),
  ];

  const combinedProjectText = normalizeLower(
    `${input.title ?? ""} ${input.descriptionContext ?? ""} ${cleanBullets.map((b) => b.text).join(" ")}`
  );
  const projectJdEval = evaluateCanonicalJdMatches(combinedProjectText, jdKeywords);
  const matchedKeywordSet = new Set<string>(projectJdEval.matchedCanonicals);

  for (const cand of candidates) {
    const lower = normalizeLower(cand.text);
    const jdHits = countTermMatches(lower, jdKeywords);
    let domainHits = 0;
    for (const bucket of activeDomains) {
      if (bucket.terms.some((term) => matchesTermWithBoundary(lower, term))) {
        domainHits++;
      }
    }
    let titleOverlap = 0;
    for (const t of titleTerms) {
      if (matchesTermWithBoundary(lower, t)) titleOverlap++;
    }

    cand.jdMatches = jdHits.length + titleOverlap;
    cand.domainMatches = domainHits;
    const bulletQual = scoreBulletTechnicalQuality(cand.text);
    const vaguePenalty = isVagueGenericProjectBullet(cand.text) ? 14 : 0;

    if (hasTargetRole) {
      cand.score =
        cand.jdMatches * 14 +
        cand.domainMatches * 5 +
        (cand.preScore > 0 ? Math.min(cand.preScore, 100) * 0.15 : 0) +
        Math.round(bulletQual.total * 0.12) +
        (cand.hasMetric ? 2.5 : 0) +
        (cand.source === "bullet" ? 1.5 : 0) -
        vaguePenalty;
    } else {
      // Without a target JD, still rank concrete architecture/implementation above vague marketing pitches
      cand.score =
        (cand.source === "bullet" ? 100 - cand.index : 10 - cand.index) +
        Math.round(bulletQual.total * 0.1) +
        (cand.hasMetric ? 0.5 : 0) -
        vaguePenalty;
    }
  }

  // Sort candidates descending by role score, preserving original order on ties
  const ranked = [...candidates].sort((a, b) => {
    if (b.score !== a.score) return b.score - a.score;
    if (a.source !== b.source) return a.source === "bullet" ? -1 : 1;
    return a.index - b.index;
  });

  // Prefer concrete technical bullets over vague pitch-only statements when concrete alternatives exist
  const hasConcreteBullet = ranked.some((c) => !isVagueGenericProjectBullet(c.text));
  const eligibleRanked = hasConcreteBullet
    ? ranked.filter((c) => !isVagueGenericProjectBullet(c.text))
    : ranked;

  const dedupedPicked: typeof eligibleRanked = [];
  for (const cand of eligibleRanked) {
    if (dedupedPicked.length >= maxBullets) break;
    // Skip redundant summary/bullet paraphrases inside the same project
    if (dedupedPicked.some((existing) => isDuplicateStatement(cand.text, [existing.text]))) {
      continue;
    }
    dedupedPicked.push(cand);
  }
  const picked = dedupedPicked;
  // Keep original bullet order when two chosen existing bullets tie cleanly, otherwise role relevance order
  const selectedContent = picked.map((c) => c.text);
  const finalBullets = stackLine ? [stackLine, ...selectedContent] : selectedContent;

  // Determine the strongest matched angle label for UI/diagnostics
  let matchedAngle: string | null = null;
  if (hasTargetRole && activeDomains.length > 0) {
    const selectedTextLower = normalizeLower(selectedContent.join(" "));
    let bestBucket: { label: string; count: number } | null = null;
    for (const bucket of activeDomains) {
      const count = bucket.terms.filter((term) => matchesTermWithBoundary(selectedTextLower, term)).length;
      if (count > 0 && (!bestBucket || count > bestBucket.count)) {
        bestBucket = { label: bucket.label, count };
      }
    }
    matchedAngle = bestBucket?.label ?? null;
  }

  const hasQuantifiedImpact = picked.some((p) => p.hasMetric);
  const archetypeBonus = hasTargetRole
    ? computeProjectArchetypeBonus(combinedProjectText, roleArchetype)
    : 0;
  const relevanceScore =
    projectJdEval.weightedScore +
    archetypeBonus +
    (hasQuantifiedImpact && matchedKeywordSet.size > 0 ? 6 : 0) +
    picked.reduce((sum, item) => sum + item.jdMatches + item.domainMatches, 0);
  // Only grant full confidence bonus when the project has at least some target-role match;
  // zero-relevance projects should not ride default #1 order past genuine JD matches.
  const rawConfidenceBonus = confidenceRankToBonus(input.confidenceRank);
  const confidenceBonus =
    !hasTargetRole || relevanceScore > 0 ? rawConfidenceBonus : Math.floor(rawConfidenceBonus * 0.2);

  return {
    bullets: finalBullets,
    matchedAngle,
    matchedKeywords: Array.from(matchedKeywordSet),
    relevanceScore,
    confidenceBonus,
    totalScore: relevanceScore + confidenceBonus,
    usedSummaryPointsCount: picked.filter((p) => p.source === "summary").length,
  };
}

/**
 * Ranks projects using combined target-role relevance and user confidence rank (sortOrder).
 */
export function sortProjectsByConfidenceAndRelevance<
  T extends {
    id?: string;
    title?: string | null;
    descriptionContext?: string | null;
    sortOrder?: number | null;
    createdAt?: string | Date | null;
    bullets?: ProjectAngleCandidateBullet[] | null;
  },
>(projects: T[], jdKeywords?: string[], jdTitle?: string | null): T[] {
  const hasJd = (jdKeywords?.length ?? 0) > 0 || Boolean(jdTitle?.trim());
  return projects
    .map((project, idx) => {
      const selection = selectProjectAnglePoints({
        title: project.title,
        descriptionContext: project.descriptionContext,
        bullets: project.bullets ?? [],
        jdKeywords,
        jdTitle,
        confidenceRank: project.sortOrder ?? idx,
      });
      return { project, idx, selection };
    })
    .sort((a, b) => {
      if (hasJd) {
        if (b.selection.totalScore !== a.selection.totalScore) {
          return b.selection.totalScore - a.selection.totalScore;
        }
      }
      const rankA = a.project.sortOrder ?? Number.MAX_SAFE_INTEGER;
      const rankB = b.project.sortOrder ?? Number.MAX_SAFE_INTEGER;
      if (rankA !== rankB) return rankA - rankB;
      const createdA = a.project.createdAt ? new Date(a.project.createdAt).getTime() : 0;
      const createdB = b.project.createdAt ? new Date(b.project.createdAt).getTime() : 0;
      if (createdA !== createdB) return createdA - createdB;
      return a.idx - b.idx;
    })
    .map((item) => item.project);
}
