import type { ResumeBulletDoc } from "@/types/resume";

export type TargetRoleArchetype = "backend" | "fullstack" | "aiml" | "general_swe";

const GENERIC_SUMMARY_FLUFF_PATTERNS: RegExp[] = [
  /\bwho likes building things\b/i,
  /\bactually get used\b/i,
  /\bpicking up new tools quickly\b/i,
  /\bpick up (?:new )?tools quickly\b/i,
  /\bturning ideas into working products\b/i,
  /\bturn ideas into (?:working )?products\b/i,
  /\bfiguring out problems from scratch\b/i,
  /\bfast learner\b/i,
  /\bquick learner\b/i,
  /\bpassionate about (?:building|technology|coding|software)\b/i,
  /\beager to learn\b/i,
  /\bself[- ]motivated\b/i,
  /\bteam player\b/i,
  /\bproven track record\b/i,
  /\bresults[- ]driven individual\b/i,
  /\benjoys? (?:building|figuring|solving|learning|working)\b/i,
];

const VAGUE_PROJECT_PHRASE_PATTERNS: RegExp[] = [
  /\bAI-powered platform\b/i,
  /\bintelligent recommendations\b/i,
  /\bseamless integration\b/i,
  /\bmake [a-z\s]+ easier to understand\b/i,
  /\buser[- ]friendly (?:interface|platform|experience)\b/i,
  /\bcutting[- ]edge (?:solution|platform|technology)\b/i,
  /\binnovative (?:solution|platform)\b/i,
  /\brevolutionize(?:s|d)?\b/i,
];

const PASSIVE_GERUND_VERB_MAP: Array<[RegExp, string]> = [
  [/^Building and maintaining\b/i, "Built and maintained"],
  [/^Building\b/i, "Built"],
  [/^Designing and implementing\b/i, "Designed and implemented"],
  [/^Designing\b/i, "Designed"],
  [/^Developing\b/i, "Developed"],
  [/^Coordinating\b/i, "Coordinated"],
  [/^Managing\b/i, "Managed"],
  [/^Optimizing\b/i, "Optimized"],
  [/^Implementing\b/i, "Implemented"],
  [/^Architecting\b/i, "Architected"],
  [/^Engineering\b/i, "Engineered"],
  [/^Automating\b/i, "Automated"],
  [/^Maintaining\b/i, "Maintained"],
  [/^Supporting\b/i, "Supported"],
  [/^Leading\b/i, "Led"],
  [/^Creating\b/i, "Created"],
  [/^Integrating\b/i, "Integrated"],
  [/^Streamlining\b/i, "Streamlined"],
  [/^Deploying\b/i, "Deployed"],
];

const VAGUE_FILLER_CLAUSE_PATTERNS: Array<[RegExp, string]> = [
  [/,?\s*including development and deployment\b/gi, ""],
  [/,?\s*which makes it easier to understand\b/gi, ""],
  [/,?\s*providing seamless integration\b/gi, ""],
  [/\s+to turn ideas into working products\b/gi, ""],
  [/\s+to help users easily\b/gi, " to enable users to"],
];

const STOPWORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "using", "via",
  "across", "over", "under", "through", "about", "their", "your", "our", "have",
  "has", "had", "were", "was", "are", "is", "been", "being", "will", "would",
  "built", "developed", "engineered", "created", "designed", "implemented",
  "managed", "coordinated", "maintained", "platform", "system", "application",
  "project", "feature", "features", "solution", "based", "including",
]);

/**
 * Strips raw embedded URLs, markdown brackets, and multiline garbage from a profile headline.
 */
export function sanitizeProfileHeadline(rawHeadline?: string | null): string {
  if (!rawHeadline) return "";
  const lines = rawHeadline
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .filter((line) => !/^(?:https?:\/\/|www\.)/i.test(line))
    .filter((line) => !/^(?:github\.com|linkedin\.com)\//i.test(line));

  const joined = lines
    .join(" | ")
    .replace(/https?:\/\/[^\s|,;]+/gi, "")
    .replace(/\b(?:www\.)?[a-z0-9-]+\.(?:com|dev|io|org|in|ai)\/[^\s|,;]*/gi, "")
    .replace(/\s*\|\s*(?:GitHub|LinkedIn|Portfolio|Email)\s*/gi, "")
    .replace(/\s*\|\s*$/g, "")
    .replace(/^\s*\|\s*/g, "")
    .replace(/\s{2,}/g, " ")
    .trim();

  return joined;
}

/**
 * Detects generic motivational filler phrases that weaken candidate summaries.
 */
export function containsGenericMotivationalSummary(summary?: string | null): boolean {
  if (!summary) return false;
  return GENERIC_SUMMARY_FLUFF_PATTERNS.some((pattern) => pattern.test(summary));
}

/**
 * Detects ungrounded or vague marketing phrasing inside project/experience descriptions
 * when no concrete architectural or technical mechanism accompanies it.
 */
export function isVagueGenericProjectBullet(text: string): boolean {
  const clean = text.trim();
  if (!clean) return true;
  const hasVague = VAGUE_PROJECT_PHRASE_PATTERNS.some((p) => p.test(clean));
  if (!hasVague) return false;

  // Allow only if concrete implementation mechanism or numeric metric backs the claim
  const hasTechnicalMechanism =
    /\b(?:SQL|SQLite|PostgreSQL|Redis|D1|R2|Queues|MCP|RPC|RAG|embeddings?|vector|schema|locking|pooling|pipeline|HMAC|deterministic|fallback|cache|index|API|Workers|SSR|WebSocket|Docker)\b/i.test(
      clean
    ) || /\b\d+(?:[.,]\d+)?(?:\+|%|x|ms|s)\b/i.test(clean);

  return !hasTechnicalMechanism;
}

/**
 * Classifies a job title + JD keywords into a broad engineering role archetype for
 * experience, project, and summary prioritization.
 */
export function detectTargetRoleArchetype(
  jdTitle?: string | null,
  jdKeywords: string[] = []
): TargetRoleArchetype {
  const titleLower = (jdTitle || "").toLowerCase();
  const kwLower = jdKeywords.join(" ").toLowerCase();

  if (
    /\b(?:ai|ml|machine learning|deep learning|llm|genai|nlp|computer vision|data scientist)\b/i.test(
      titleLower
    )
  ) {
    return "aiml";
  }
  if (/\b(?:backend|back-end|distributed|systems?|infrastructure|platform|api|server)\b/i.test(titleLower)) {
    return "backend";
  }
  if (/\b(?:full[- ]?stack|web developer|frontend|front-end|product engineer)\b/i.test(titleLower)) {
    return "fullstack";
  }

  // Infer from dense JD keywords if title was generic ("Software Engineer Intern")
  const aimlSignal = (kwLower.match(/\b(?:llm|rag|pytorch|tensorflow|nlp|ml|embeddings|machine learning)\b/gi) || [])
    .length;
  const backendSignal = (
    kwLower.match(/\b(?:redis|postgresql|distributed|concurrency|microservices|grpc|kafka|docker|kubernetes)\b/gi) || []
  ).length;
  const fullstackSignal = (kwLower.match(/\b(?:react|next\.js|typescript|tailwind|flutter|frontend)\b/gi) || []).length;

  if (aimlSignal >= 3 && aimlSignal > backendSignal && aimlSignal > fullstackSignal) return "aiml";
  if (backendSignal >= 3 && backendSignal > fullstackSignal) return "backend";
  if (fullstackSignal >= 3 && fullstackSignal > backendSignal) return "fullstack";
  return "general_swe";
}

/**
 * Normalizes passive gerund openings ("Building...", "Coordinating...") and removes filler tails
 * without altering facts, numbers, or ownership scope.
 */
export function normalizeActionBulletText(rawText: string): string {
  let cleaned = (rawText || "").replace(/\s+/g, " ").trim();
  if (!cleaned) return "";

  for (const [pattern, replacement] of PASSIVE_GERUND_VERB_MAP) {
    if (pattern.test(cleaned)) {
      cleaned = cleaned.replace(pattern, replacement);
      break;
    }
  }

  for (const [pattern, replacement] of VAGUE_FILLER_CLAUSE_PATTERNS) {
    cleaned = cleaned.replace(pattern, replacement);
  }

  cleaned = cleaned
    .replace(/\s+,/g, ",")
    .replace(/\s+\./g, ".")
    .replace(/,\s*\./g, ".")
    .replace(/\s{2,}/g, " ")
    .trim();

  if (cleaned && !/[.!?)]$/.test(cleaned)) {
    cleaned += ".";
  }

  return cleaned;
}

function lightStem(word: string): string {
  if (word.endsWith("ies") && word.length > 5) return `${word.slice(0, -3)}y`;
  if (word.endsWith("ing") && word.length > 6) return word.slice(0, -3);
  if (word.endsWith("ner") && word.length > 6) return word.slice(0, -3);
  if (word.endsWith("s") && !word.endsWith("ss") && word.length > 4) return word.slice(0, -1);
  return word;
}

/**
 * Tokenizes a bullet into meaningful normalized words (excluding common stopwords and verbs)
 * for accurate intra-entry redundancy detection.
 */
export function extractContentTokens(text: string): Set<string> {
  const tokens = text
    .toLowerCase()
    .replace(/[^a-z0-9+#.]+/g, " ")
    .split(/\s+/)
    .map((t) => lightStem(t.trim()))
    .filter((t) => t.length >= 3 && !STOPWORDS.has(t));
  return new Set(tokens);
}

/**
 * Computes Jaccard similarity over meaningful content tokens (plus phrase trigram overlap boost
 * when exact feature clauses are echoed across bullets).
 */
export function computeTokenJaccard(a: string, b: string): number {
  const setA = extractContentTokens(a);
  const setB = extractContentTokens(b);
  if (setA.size === 0 || setB.size === 0) return 0;

  let intersection = 0;
  for (const tok of setA) {
    if (setB.has(tok)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  const unigramJaccard = union === 0 ? 0 : intersection / union;

  // Also check consecutive 3-word phrase clones (e.g., "group preferences budgets and locations")
  const normWords = (s: string) =>
    s
      .toLowerCase()
      .replace(/[^a-z0-9\s]+/g, " ")
      .split(/\s+/)
      .filter((w) => w.length >= 2);
  const wordsA = normWords(a);
  const wordsB = normWords(b);
  if (wordsA.length >= 4 && wordsB.length >= 4) {
    const trigramsA = new Set<string>();
    for (let i = 0; i <= wordsA.length - 3; i++) {
      trigramsA.add(`${wordsA[i]} ${wordsA[i + 1]} ${wordsA[i + 2]}`);
    }
    let sharedTrigrams = 0;
    for (let i = 0; i <= wordsB.length - 3; i++) {
      if (trigramsA.has(`${wordsB[i]} ${wordsB[i + 1]} ${wordsB[i + 2]}`)) {
        sharedTrigrams += 1;
      }
    }
    if (sharedTrigrams >= 2) {
      return Math.max(unigramJaccard, 0.52);
    }
  }

  return unigramJaccard;
}

/**
 * Scores a single bullet for engineering specificity, concrete implementation detail,
 * context/constraints, and verifiable outcomes (without requiring forced metrics on every line).
 */
export function scoreBulletTechnicalQuality(text: string): {
  total: number;
  hasStrongActionVerb: boolean;
  hasTechnicalImplementation: boolean;
  hasEngineeringContext: boolean;
  hasVerifiedOutcome: boolean;
  isLowTechLogistics: boolean;
} {
  const clean = text.trim();
  const hasStrongActionVerb =
    /^(?:Architected|Engineered|Built|Optimized|Implemented|Designed|Automated|Deployed|Reduced|Scaled|Developed|Integrated|Led|Created|Established|Configured|Migrated|Refactored)\b/i.test(
      clean
    );

  const techHits = (
    clean.match(
      /\b(?:Next\.js|React|TypeScript|JavaScript|Python|Go|Rust|Java|SQL|SQLite|PostgreSQL|Redis|MySQL|Supabase|pgvector|Cloudflare|Workers|D1|R2|Queues|Chromium|Docker|Kubernetes|Linux|Prisma|Drizzle|FastAPI|Django|Flask|Node\.js|Express|Flutter|RAG|LLM|LLMs|Embeddings|MCP|JSON-RPC|HMAC|QR|Git|GitHub|CI\/CD|Playwright|Selenium|Tailwind|Railway|Groq)\b/gi
    ) || []
  ).length;
  const hasTechnicalImplementation = techHits >= 1;

  const hasEngineeringContext =
    /\b(?:concurren[a-z]*|latency|p95|throughput|distributed|locking|connection pool[a-z]*|corruption|topological|parsing|version[a-z]*|authoring|constraint|fallback|deterministic|atomic|ACID|stdio|state management|indexing|retrieval|schema|authentication|signature|HMAC|multi-step|multi-day|idempoten[a-z]*|pipeline[s]?|evaluation|cach[a-z]*|serverless|edge-native|failover|check-in|extraction|prediction|approval)\b/i.test(
      clean
    );

  const hasVerifiedOutcome =
    /(?:^|[\s(])(?:\d+(?:[.,]\d+)?(?:\+|%|x|ms|s)(?=$|[\s.,;)])|\d[\d,]*\s*(?:concurrent|users|teams|participants|downloads|AI\s+IDEs|IDEs|requests|colleges))/i.test(
      clean
    ) && !/\b(?:3-day|two-day|annual)\b/i.test(clean);

  const isLowTechLogistics =
    /\b(?:handling logistics|event operations|supporting club|serving as a core council member|residential startup launchpad|coordinating registration)\b/i.test(
      clean
    ) && !hasTechnicalImplementation;

  let total = 0;
  if (hasStrongActionVerb) total += 25;
  if (hasTechnicalImplementation) total += Math.min(35, 15 + techHits * 6);
  if (hasEngineeringContext) total += 25;
  if (hasVerifiedOutcome) total += 15;
  if (isLowTechLogistics) total -= 35;
  if (isVagueGenericProjectBullet(clean)) total -= 20;

  return {
    total: Math.max(0, Math.min(100, total)),
    hasStrongActionVerb,
    hasTechnicalImplementation,
    hasEngineeringContext,
    hasVerifiedOutcome,
    isLowTechLogistics,
  };
}

/**
 * Deduplicates near-overlapping bullets inside the same role/project (for instance, two bullets
 * describing the same platform or itinerary feature in slightly different words), always keeping
 * the stronger, more technically specific / quantified bullet.
 */
export function deduplicateIntraEntryBullets<T extends { text: string }>(
  bullets: T[],
  similarityThreshold = 0.44
): T[] {
  const scored = bullets.map((b, index) => ({
    bullet: b,
    index,
    quality: scoreBulletTechnicalQuality(b.text).total + Math.min(15, b.text.length / 20),
  }));

  // Evaluate highest-quality bullets first so the richest technical phrasing always wins
  const byQuality = [...scored].sort((a, b) => b.quality - a.quality);
  const kept: typeof scored = [];

  for (const candidate of byQuality) {
    const isRedundant = kept.some(
      (existing) => computeTokenJaccard(existing.bullet.text, candidate.bullet.text) >= similarityThreshold
    );
    if (!isRedundant) {
      kept.push(candidate);
    }
  }

  return kept.sort((a, b) => a.index - b.index).map((k) => k.bullet);
}

/**
 * Role-specific keyword boost weights for project differentiation & ordering.
 */
export function computeProjectArchetypeBonus(
  projectText: string,
  archetype: TargetRoleArchetype
): number {
  const lower = projectText.toLowerCase();
  const countMatches = (re: RegExp) => (lower.match(re) || []).length;

  if (archetype === "backend") {
    return Math.min(
      8,
      countMatches(
        /\b(?:sqlite|postgresql|redis|d1|r2|queues|acid|locking|connection pool|json-rpc|mcp|protocol|cli|api|workers|serverless|backend|distributed|concurrency|railway|supabase|auth)\b/gi
      ) * 1.4
    );
  }
  if (archetype === "fullstack") {
    return Math.min(
      8,
      countMatches(
        /\b(?:next\.js|react|typescript|flutter|tailwind|prisma|drizzle|postgresql|d1|api|full[- ]?stack|real[- ]?time|itinerary|collaborative|workers|supabase|auth|web)\b/gi
      ) * 1.4
    );
  }
  if (archetype === "aiml") {
    return Math.min(
      9,
      countMatches(
        /\b(?:rag|llm|llms|embeddings|nlp|groq|ml|machine learning|classification|ranking|retrieval|vector|prompt|eval|python|tensorflow|scikit|opencv|mcp|ai)\b/gi
      ) * 1.5
    );
  }

  // general_swe rewards deep systems, algorithms, architecture, and real scale metrics
  return Math.min(
    6,
    countMatches(
      /\b(?:acid|topological|mcp|json-rpc|postgresql|sqlite|redis|rag|embeddings|distributed|locking|workers|next\.js|python|typescript)\b/gi
    ) * 1.1
  );
}

/**
 * Applies bullet-level action/filler normalization and intra-entry redundancy suppression
 * to ResumeBulletDoc arrays cleanly.
 */
export function refineResumeBullets(
  bullets: ResumeBulletDoc[],
  options?: { deduplicateThreshold?: number; dropVagueMarketing?: boolean }
): ResumeBulletDoc[] {
  const normalized = (bullets || [])
    .map((b) => ({
      ...b,
      text: normalizeActionBulletText(b.text),
    }))
    .filter((b) => b.text.length >= 6);

  const filtered = options?.dropVagueMarketing
    ? normalized.filter((b, _, arr) => arr.length <= 1 || !isVagueGenericProjectBullet(b.text))
    : normalized;

  return deduplicateIntraEntryBullets(filtered, options?.deduplicateThreshold ?? 0.44);
}
