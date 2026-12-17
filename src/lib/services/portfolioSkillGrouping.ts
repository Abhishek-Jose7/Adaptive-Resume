export interface DomainSkillBadgeGroup {
  domain: string;
  skills: Array<{
    name: string;
    evidenceCount: number;
    source: "career_graph" | "skill_group";
  }>;
}

const DOMAIN_RULES: Array<{ domain: string; pattern: RegExp }> = [
  {
    domain: "AI, ML & Data",
    pattern: /\b(python|pytorch|tensorflow|scikit|pandas|numpy|ml|ai|llm|llms|rag|agents?|agentic|embeddings?|generative ai|prompt engineering|ocr|ai automation|mediapipe|object detection|langchain|xgboost|opencv|nlp|matplotlib)\b/i,
  },
  {
    domain: "Frontend & UI",
    pattern: /\b(react|next\.?js|typescript|javascript|tailwind|html|css|vue|angular|svelte|figma|ui|ux|redux)\b/i,
  },
  {
    domain: "Backend & APIs",
    pattern: /\b(node\.?js|express|fastapi|django|flask|go|golang|rust|java|spring|graphql|rest|trpc|c\+\+|microservices|prisma)\b/i,
  },
  {
    domain: "Databases & Streaming",
    pattern: /\b(postgres|postgresql|mysql|sqlite|mongodb|redis|kafka|drizzle|prisma|sql|dynamodb|supabase|cloudsql)\b/i,
  },
  {
    domain: "Cloud, DevOps & Security",
    pattern: /\b(aws|gcp|google cloud|azure|docker|kubernetes|k8s|ci\/cd|linux|osint|siem|nmap|iam|terraform|vercel|cloudflare|wrangler|firebase)\b/i,
  },
];

export function classifySkillDomain(skillName: string): string {
  for (const rule of DOMAIN_RULES) {
    if (rule.pattern.test(skillName)) {
      return rule.domain;
    }
  }
  return "Engineering & Core Capabilities";
}

export type ResumeSkillCategory =
  | "Programming Languages"
  | "Frontend Development"
  | "Backend Development"
  | "Databases"
  | "Cloud & Infrastructure"
  | "AI/ML"
  | "Developer Tools"
  | "Domain & Analytical Skills";

export type SkillEvidenceProvenance = "experience_backed" | "project_backed" | "profile_only";

export interface CategorizedResumeSkill {
  name: string;
  category: ResumeSkillCategory | string;
  provenance: SkillEvidenceProvenance;
  jdRelevant: boolean;
}

const GENERIC_SOFT_OR_FLUFF_SKILL_PATTERN =
  /^(?:problem[- ]solving|cross[- ]functional(?: collaboration)?|collaboration|communication|verbal communication|written communication|teamwork|leadership|time management|adaptability(?: & fast learning)?|fast learner|quick learner|continuous learning|self[- ]starter|ownership(?: & accountability)?|accountability|detail[- ]oriented|attention to detail|critical thinking|work ethic|interpersonal skills?|mentoring|mentorship|stakeholder management|agile|scrum|project management|soft skills?|core competencies|general engineering)$/i;

const GENERIC_CONCEPT_BUZZWORD_PATTERN =
  /^(?:artificial intelligence|software engineering|computer science|web development|full[- ]stack development|backend engineering|frontend engineering|data structures & algorithms|algorithms|oop|object[- ]oriented programming|sdlc|software development|debugging|testing|automation|system design|cloud computing)$/i;

const RESUME_SKILL_CATEGORY_ORDER: ResumeSkillCategory[] = [
  "Programming Languages",
  "Frontend Development",
  "Backend Development",
  "Databases",
  "Cloud & Infrastructure",
  "AI/ML",
  "Developer Tools",
  "Domain & Analytical Skills",
];

const RESUME_SKILL_CATEGORY_RULES: Array<{ category: ResumeSkillCategory; pattern: RegExp }> = [
  {
    category: "AI/ML",
    pattern:
      /(?:^|[\s,/])(?:pytorch|tensorflow|keras|scikit[- ]learn|sklearn|pandas|numpy|opencv|mediapipe|xgboost|lightgbm|matplotlib|llms?|large language models?|genai|generative ai|rag|retrieval[- ]augmented generation|embeddings?|vector search|nlp|natural language processing|ocr|ai agents?|agentic|prompt(?: engineering)?|model evaluation|evals?|langchain|langgraph|openai|gemini|anthropic|claude|groq|hugging ?face|transformers?|fine[- ]tuning|machine learning|deep learning|computer vision|data science)(?=$|[\s,/])/i,
  },
  {
    category: "Databases",
    pattern:
      /(?:^|[\s,/])(?:postgresql|postgres|cloud ?sql|sqlite|mysql|mongodb|redis|supabase|pinecone|weaviate|faiss|milvus|chroma(?:db)?|qdrant|pgvector|dynamodb|firestore|neon|cloudflare d1|d1|nosql|sql server|oracle db|mariadb|clickhouse|elasticsearch)(?=$|[\s,/])/i,
  },
  {
    category: "Frontend Development",
    pattern:
      /(?:^|[\s,/])(?:html\/?css|html5?|css3?|react(?:\/ink)?|next\.?js|vue(?:\.js)?|nuxt|angular|svelte|tailwind(?: ?css)?|flutter|react native|vite|webpack|redux|zustand|radix|shadcn|sass|scss|figma|framer motion|recharts)(?=$|[\s,/])/i,
  },
  {
    category: "Backend Development",
    pattern:
      /(?:^|[\s,/])(?:node\.?js|express(?:\.js)?|fastapi|django|flask|spring(?: boot)?|asp\.?net|\.net|nestjs|graphql|grpc|trpc|rest(?:ful)? ?apis?|backend(?: systems?)?|distributed systems?|microservices?|websockets?|mcp|model context protocol|json[- ]rpc|prisma(?: ?orm)?|drizzle(?: ?orm)?|sequelize|typeorm|celery|bullmq|kafka|rabbitmq|queues?|cloudflare queues)(?=$|[\s,/])/i,
  },
  {
    category: "Cloud & Infrastructure",
    pattern:
      /(?:^|[\s,/])(?:aws|amazon web services|gcp|google cloud(?: platform)?|azure|cloudflare(?: workers| r2| pages| d1)?|serverless|edge(?: deployment| computing)?|docker|kubernetes|k8s|terraform|ansible|ci\/cd|github actions|vercel|firebase|railway|wrangler|linux|unix|nginx|caddy|prometheus|grafana)(?=$|[\s,/])/i,
  },
  {
    category: "Developer Tools",
    pattern:
      /(?:^|[\s,/])(?:git|github|gitlab|bitbucket|playwright|selenium|cypress|jest|vitest|pytest|junit|postman|insomnia|eslint|prettier|npm|pnpm|yarn|uv|pip|jira|linear|clerk)(?=$|[\s,/])/i,
  },
  {
    category: "Programming Languages",
    // Intentionally excludes HTML and CSS so markup/styling stay in Frontend Development.
    pattern:
      /(?:^|[\s,/])(?:python|typescript|ts|javascript|js|java|golang|go|rust|c\+\+|cpp|c#|csharp|dart|sql|kotlin|swift|php|ruby|scala|bash|shell|powershell|r|c)(?=$|[\s,/])/i,
  },
];

function escapeSkillRegex(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function matchesSkillWithBoundary(haystack: string, needle: string): boolean {
  const clean = needle.trim();
  if (!haystack || !clean) return false;
  if (clean.length <= 2) {
    const escaped = escapeSkillRegex(clean);
    return new RegExp(`(^|[^a-z0-9])${escaped}(?=$|[^a-z0-9])`, "i").test(haystack);
  }
  const escaped = escapeSkillRegex(clean).replace(/\\\s+/g, "\\s+");
  return new RegExp(`(^|[^a-z0-9+#.])${escaped}(?=$|[^a-z0-9+#.])`, "i").test(haystack);
}

/**
 * Returns true if the token is a soft-skill/personality filler phrase or overly vague umbrella
 * phrase that weakens a TECHNICAL SKILLS section when mixed beside concrete technologies.
 */
export function isSoftOrGenericSkillFluff(rawSkill?: string | null): boolean {
  const trimmed = (typeof rawSkill === "string" ? rawSkill : "").trim().replace(/^[-•\s]+|[-•\s]+$/g, "");
  if (!trimmed || trimmed.length > 52) return true;
  if (GENERIC_SOFT_OR_FLUFF_SKILL_PATTERN.test(trimmed)) return true;
  return false;
}

/**
 * Classifies a skill for ATS-ready resume TECHNICAL SKILLS formatting using sensible engineering
 * categories (Programming Languages, Frontend Development, Backend Development, Databases,
 * Cloud & Infrastructure, AI/ML, Developer Tools). Excludes HTML/CSS from Programming Languages
 * and filters soft-skill filler (`null`).
 */
export function classifyResumeSkillCategory(
  rawSkill?: string | null,
  fallbackCategory?: string | null
): ResumeSkillCategory | string | null {
  const trimmed = (typeof rawSkill === "string" ? rawSkill : "").trim();
  if (!trimmed || isSoftOrGenericSkillFluff(trimmed)) {
    return null;
  }

  // Handle combined tokens like "REST APIs & WebSockets" or "HTML/CSS" cleanly
  for (const rule of RESUME_SKILL_CATEGORY_RULES) {
    if (rule.pattern.test(trimmed)) {
      return rule.category;
    }
  }

  // Reject vague standalone concepts that were probably miscategorized unless backed cleanly
  if (GENERIC_CONCEPT_BUZZWORD_PATTERN.test(trimmed)) {
    if (/\b(?:distributed|system design)\b/i.test(trimmed)) return "Backend Development";
    if (/\balgorithms?\b/i.test(trimmed)) return "Domain & Analytical Skills";
    return null;
  }

  const fb = (fallbackCategory || "").trim();
  if (fb && !/soft skills?|collaboration|other|general|skills?/i.test(fb)) {
    if (/language/i.test(fb)) return "Programming Languages";
    if (/frontend|ui|web|mobile/i.test(fb)) return "Frontend Development";
    if (/backend|api|server|system/i.test(fb)) return "Backend Development";
    if (/data(base)?|sql|storage/i.test(fb)) return "Databases";
    if (/cloud|infra|devops|deploy/i.test(fb)) return "Cloud & Infrastructure";
    if (/ai|ml|genai|llm|vision|nlp/i.test(fb)) return "AI/ML";
    if (/tool|test|vcs/i.test(fb)) return "Developer Tools";
    return fb;
  }

  return "Domain & Analytical Skills";
}

function canonicalizeSkillToken(raw: string): string {
  const cleaned = raw
    .trim()
    .replace(/^[-•\s]+|[-•.;\s]+$/g, "")
    .replace(/\s+/g, " ");
  const lower = cleaned.toLowerCase();
  if (lower === "postgres") return "PostgreSQL";
  if (lower === "cloudsql" || lower === "cloud sql") return "Cloud SQL";
  if (lower === "html / css" || lower === "html/css" || lower === "html, css") return "HTML/CSS";
  if (lower === "nextjs" || lower === "next.js") return "Next.js";
  if (lower === "nodejs" || lower === "node.js") return "Node.js";
  if (lower === "ts") return "TypeScript";
  if (lower === "js") return "JavaScript";
  if (lower === "sklearn" || lower === "scikit learn") return "Scikit-learn";
  if (lower === "gen ai" || lower === "genai") return "GenAI";
  return cleaned;
}

/**
 * Splits a raw skill list into clean atomic tokens while preserving intentionally slash-joined
 * technologies such as `HTML/CSS`, `CI/CD`, `AI/ML`, or `React/Ink`.
 */
export function splitSkillTokensPreservingCompounds(rawText: string): string[] {
  return rawText
    .split(/[,•|\n;]+/)
    .map((part) => canonicalizeSkillToken(part))
    .filter((token) => token.length >= 1 && token.length <= 52);
}

/**
 * Re-categorizes, deduplicates, strips soft-skill fluff, and orders skills by:
 * 1) JD relevance, 2) Evidence provenance (Experience > Project > Profile-only),
 * and 3) Sensible technical category order.
 */
export function organizeAndPrioritizeResumeSkills(params: {
  rawSkills: Array<{ name: string; category?: string | null }>;
  experienceTexts?: string[];
  projectTexts?: string[];
  jdKeywords?: string[];
  maxProfileOnlySkills?: number;
}): CategorizedResumeSkill[] {
  const expCorpus = (params.experienceTexts || []).join(" \n ");
  const projCorpus = (params.projectTexts || []).join(" \n ");
  const jdList = (params.jdKeywords || []).map((k) => k.trim()).filter(Boolean);

  const deduped = new Map<string, CategorizedResumeSkill>();
  let profileOnlyCount = 0;
  const maxProfileOnly = params.maxProfileOnlySkills ?? 12;

  for (const raw of params.rawSkills || []) {
    const tokens = splitSkillTokensPreservingCompounds(raw.name || "");
    for (const token of tokens) {
      const category = classifyResumeSkillCategory(token, raw.category);
      if (!category) continue;

      const key = token.toLowerCase();
      if (deduped.has(key)) continue;

      const inExp = matchesSkillWithBoundary(expCorpus, token);
      const inProj = matchesSkillWithBoundary(projCorpus, token);
      const provenance: SkillEvidenceProvenance = inExp
        ? "experience_backed"
        : inProj
          ? "project_backed"
          : "profile_only";

      const jdRelevant = jdList.some(
        (kw) =>
          matchesSkillWithBoundary(token, kw) ||
          matchesSkillWithBoundary(kw, token)
      );

      // Avoid keyword stuffing unbacked profile-only buzzwords when candidate already has strong backed skills
      if (provenance === "profile_only" && !jdRelevant) {
        if (profileOnlyCount >= maxProfileOnly) continue;
        profileOnlyCount += 1;
      }

      deduped.set(key, {
        name: token,
        category,
        provenance,
        jdRelevant,
      });
    }
  }

  const allSkills = Array.from(deduped.values());
  const evidenceRank = (p: SkillEvidenceProvenance): number =>
    p === "experience_backed" ? 3 : p === "project_backed" ? 2 : 1;

  // Score each category so JD-relevant & experience-backed categories lead naturally
  const categoryStats = new Map<string, { jdHits: number; backedCount: number }>();
  for (const sk of allSkills) {
    const stat = categoryStats.get(sk.category) || { jdHits: 0, backedCount: 0 };
    if (sk.jdRelevant) stat.jdHits += 1;
    if (sk.provenance !== "profile_only") stat.backedCount += 1;
    categoryStats.set(sk.category, stat);
  }

  const canonicalCategoryIndex = (cat: string): number => {
    const idx = RESUME_SKILL_CATEGORY_ORDER.indexOf(cat as ResumeSkillCategory);
    return idx === -1 ? 99 : idx;
  };

  const sortedCategories = Array.from(categoryStats.keys()).sort((a, b) => {
    const sa = categoryStats.get(a)!;
    const sb = categoryStats.get(b)!;
    if (jdList.length > 0 && sb.jdHits !== sa.jdHits) {
      return sb.jdHits - sa.jdHits;
    }
    if (sb.backedCount !== sa.backedCount) {
      return sb.backedCount - sa.backedCount;
    }
    return canonicalCategoryIndex(a) - canonicalCategoryIndex(b);
  });

  const catRank = new Map(sortedCategories.map((c, i) => [c, i]));

  return allSkills.sort((a, b) => {
    const ca = catRank.get(a.category) ?? 99;
    const cb = catRank.get(b.category) ?? 99;
    if (ca !== cb) return ca - cb;
    if (a.jdRelevant !== b.jdRelevant) return a.jdRelevant ? -1 : 1;
    const ea = evidenceRank(a.provenance);
    const eb = evidenceRank(b.provenance);
    if (ea !== eb) return eb - ea;
    return 0;
  });
}

const VAULT_CATEGORY_RULES: Array<{ category: string; pattern: RegExp }> = [
  {
    category: "AI & GenAI",
    pattern: /\b(generative ai|genai|llms?|large language|rag|retrieval|ai agents?|embeddings?|prompt(?: engineering)?|model evaluation|evals?|nlp|ocr|ai automation|openai|gemini|anthropic|claude|groq|langchain|langgraph|mcp|hugging ?face)\b/i,
  },
  {
    category: "ML & Computer Vision",
    pattern: /\b(tensorflow|pytorch|keras|scikit[- ]learn|sklearn|pandas|numpy|opencv|mediapipe|object detection|xgboost|machine learning|deep learning|computer vision|data science|matplotlib)\b/i,
  },
  {
    category: "Languages",
    pattern: /(?:^|[\s,/])(?:python|javascript|typescript|java|golang|go|rust|dart|sql|html\/css|html|css|c\+\+|c#|php|ruby|swift|kotlin|scala|c)(?=$|[\s,/])/i,
  },
  {
    category: "Databases & Tools",
    pattern: /\b(postgresql|postgres|cloudsql|sqlite|mysql|mongodb|redis|supabase|pinecone|weaviate|faiss|milvus|chroma|qdrant|pgvector|data pipelines?|ingestion|etl|git|github|playwright|selenium|jest|vitest|pytest)\b/i,
  },
  {
    category: "Cloud & Deployment",
    pattern: /\b(cloudflare(?: workers| d1| r2)?|serverless|edge deployment|google cloud|gcp|aws|azure|vercel|firebase|wrangler|railway|docker|kubernetes|k8s|ci\/cd|github actions|terraform|linux)\b/i,
  },
  {
    category: "Web & Backend",
    pattern: /\b(react|next\.?js|flask|django|fastapi|node\.?js|express|tailwind(?:\s*css)?|rest(?:ful)?\s*apis?|backend(?:\s+systems?)?|systems?\s*&\s*legacy\s+integration|prisma(?:\s*orm)?|drizzle|graphql|flutter|trpc)\b/i,
  },
  {
    category: "Soft Skills & Collaboration",
    pattern: /\b(communication|collaboration|cross[- ]functional|leadership|mentoring|mentorship|problem[- ]solving|ownership|accountability|agile|scrum|adaptability|fast learner|quick learner|product thinking|user empathy|stakeholder|teamwork|time management|technical writing|documentation|code review|experimentation)\b/i,
  },
];

/**
 * Maps an individual unlinked skill into its canonical Career Vault / Graph category.
 */
export function classifySkillGroupName(skillName: string): string {
  const clean = skillName.trim();
  if (!clean) return "Core Skills";
  for (const rule of VAULT_CATEGORY_RULES) {
    if (rule.pattern.test(clean)) {
      return rule.category;
    }
  }
  return "Core Skills";
}

/**
 * Groups verified skills by technical domain using Career Graph `used_skill` / `demonstrated_competency`
 * edges as primary evidence counts, merged cleanly with explicit `skill_group` entries.
 */
export function buildDomainGroupedSkillBadges(params: {
  graphEdges: Array<{
    relationshipType: string;
    targetType: string;
    targetId: string;
    metadataJson?: unknown;
  }>;
  skillEntries?: Array<{
    title: string;
    bullets?: Array<{ text: string }>;
  }>;
}): DomainSkillBadgeGroup[] {
  const skillMap = new Map<
    string,
    { name: string; evidenceCount: number; source: "career_graph" | "skill_group" }
  >();

  for (const edge of params.graphEdges || []) {
    if (
      edge.relationshipType !== "used_skill" &&
      edge.relationshipType !== "skill_used_in_project" &&
      edge.relationshipType !== "skill_used_in_experience" &&
      edge.relationshipType !== "demonstrated_competency"
    ) {
      continue;
    }
    const meta = (edge.metadataJson as Record<string, unknown> | null) || {};
    const rawName =
      (typeof meta.skillName === "string" && meta.skillName) ||
      (edge.targetType === "skill" ? edge.targetId : "") ||
      (typeof meta.valueText === "string" && edge.targetType === "tool" ? meta.valueText : "");

    const cleanName = rawName.trim();
    if (!cleanName || cleanName.length > 50) continue;

    const key = cleanName.toLowerCase();
    const existing = skillMap.get(key);
    if (existing) {
      existing.evidenceCount += 1;
    } else {
      skillMap.set(key, {
        name: cleanName,
        evidenceCount: 1,
        source: "career_graph",
      });
    }
  }

  for (const entry of params.skillEntries || []) {
    for (const b of entry.bullets || []) {
      const tokens = b.text
        .split(/[,•|\n]/)
        .map((t) => t.trim())
        .filter((t) => t.length > 1 && t.length <= 45);
      for (const token of tokens) {
        const key = token.toLowerCase();
        if (!skillMap.has(key)) {
          skillMap.set(key, {
            name: token,
            evidenceCount: 1,
            source: "skill_group",
          });
        }
      }
    }
  }

  const groups = new Map<
    string,
    Array<{ name: string; evidenceCount: number; source: "career_graph" | "skill_group" }>
  >();

  for (const item of skillMap.values()) {
    const domain = classifySkillDomain(item.name);
    const list = groups.get(domain) || [];
    list.push(item);
    groups.set(domain, list);
  }

  return Array.from(groups.entries())
    .map(([domain, skills]) => ({
      domain,
      skills: skills.sort((a, b) => b.evidenceCount - a.evidenceCount || a.name.localeCompare(b.name)),
    }))
    .sort((a, b) => b.skills.length - a.skills.length || a.domain.localeCompare(b.domain));
}
