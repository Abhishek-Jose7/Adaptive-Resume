import { classifySkillGroupName } from "@/lib/services/portfolioSkillGrouping";

export interface RoleFitSkillRule {
  canonical: string;
  aliases: string[];
  pattern: RegExp;
  category: "technical_skill" | "tool" | "domain" | "soft_skill";
}

export const ROLE_FIT_TAXONOMY: RoleFitSkillRule[] = [
  {
    canonical: "LLMs",
    aliases: ["LLM", "LLMs", "Large Language Model", "Large Language Models", "GenAI", "Generative AI"],
    pattern: /\b(llms?|large language models?|genai|generative ai)\b/i,
    category: "domain",
  },
  {
    canonical: "AI Agents",
    aliases: ["AI Agent", "AI Agents", "Agent", "Agents", "Agentic", "Conversational Agents", "Multi-Agent", "Tool Use", "Tool Calling", "Function Calling"],
    pattern: /\b(ai agents?|conversational agents?|multi[- ]agent|agentic(?:\s+workflows?)?|autonomous (?:agents?|systems?)|agents?|tool use|tool[- ]calls?|tool calling|function calling)\b/i,
    category: "domain",
  },
  {
    canonical: "Embeddings",
    aliases: ["Embeddings", "Embedding", "Vector Embeddings", "Semantic Embeddings", "Text Embeddings"],
    pattern: /\b(embeddings?|vector embeddings?|semantic embeddings?|text embeddings?)\b/i,
    category: "domain",
  },
  {
    canonical: "RAG",
    aliases: ["RAG", "Retrieval-Augmented Generation", "Retrieval Augmented Generation"],
    pattern: /\b(rag|retrieval[- ]augmented generation|(?:llm[- ]powered|semantic|contextual)\s+retrieval)\b/i,
    category: "domain",
  },
  {
    canonical: "Retrieval & Ranking",
    aliases: ["Retrieval", "Ranking", "Recommendations", "Recommender", "Personalisation", "Personalization"],
    pattern: /\b(retrieval|ranking|recommendations?|recommender|personalisation|personalization)\b/i,
    category: "domain",
  },
  {
    canonical: "Vector Databases",
    aliases: ["Vector DB", "Vector Database", "pgvector", "Pinecone", "Qdrant", "Chroma", "ChromaDB", "Weaviate", "FAISS", "Milvus", "Semantic Search"],
    pattern: /\b(vector (?:db|databases?|search|store)|pgvector|pinecone|qdrant|chroma(?:db)?|weaviate|faiss|milvus|semantic search)\b/i,
    category: "tool",
  },
  {
    canonical: "Fine-Tuning",
    aliases: ["Fine-Tuning", "Fine Tuning", "LoRA", "QLoRA", "PEFT", "RLHF"],
    pattern: /\b(fine[- ]tuning|lora|qlora|peft|rlhf)\b/i,
    category: "domain",
  },
  {
    canonical: "Prompt Engineering",
    aliases: ["Prompt Engineering", "LLM Prompting", "Structured Outputs", "Context Engineering"],
    pattern: /\b(prompt(?:ing| engineering)|llm prompting|context engineering|structured outputs?|decision normalization)\b/i,
    category: "domain",
  },
  {
    canonical: "Model Evaluation",
    aliases: ["Evals", "Agent Evals", "LLM Evals", "Evaluation Harnesses", "Evaluate LLM"],
    pattern: /\b(evals?|model evaluation|llm evals?|agent evals?|llm output quality|evaluation (?:pipelines?|harnesses?|code|frameworks?|suites?))\b/i,
    category: "domain",
  },
  {
    canonical: "MCP",
    aliases: ["MCP", "Model Context Protocol"],
    pattern: /\b(mcp|model context protocol)\b/i,
    category: "tool",
  },
  {
    canonical: "OpenAI / Gemini / Anthropic APIs",
    aliases: ["OpenAI", "Gemini", "Claude", "Anthropic"],
    pattern: /\b(openai|gemini|anthropic|claude api)\b/i,
    category: "tool",
  },
  {
    canonical: "LangChain / LangGraph",
    aliases: ["LangChain", "LangGraph", "LlamaIndex"],
    pattern: /\b(langchain|langgraph|llamaindex)\b/i,
    category: "tool",
  },
  {
    canonical: "PyTorch",
    aliases: ["PyTorch"],
    pattern: /\b(pytorch)\b/i,
    category: "tool",
  },
  {
    canonical: "TensorFlow",
    aliases: ["TensorFlow", "Keras"],
    pattern: /\b(tensorflow|keras)\b/i,
    category: "tool",
  },
  {
    canonical: "Scikit-learn",
    aliases: ["Scikit-learn", "sklearn", "XGBoost"],
    pattern: /\b(scikit[- ]learn|sklearn|xgboost)\b/i,
    category: "tool",
  },
  {
    canonical: "Machine Learning",
    aliases: ["ML", "Machine Learning", "Deep Learning"],
    pattern: /\b(machine learning|deep learning|\bml\b)\b/i,
    category: "domain",
  },
  {
    canonical: "NLP",
    aliases: ["NLP", "Natural Language", "Natural Language Processing"],
    pattern: /\b(nlp|natural language(?: processing)?|nlu|transformers|hugging ?face)\b/i,
    category: "domain",
  },
  {
    canonical: "Algorithms & Optimization",
    aliases: ["Algorithms", "Algorithmic Foundations", "Optimization"],
    pattern: /\b(algorithms?|algorithmic(?:\s+foundations)?|optimization|optimizing)\b/i,
    category: "domain",
  },
  {
    canonical: "Computer Vision",
    aliases: ["Computer Vision", "OpenCV", "CV"],
    pattern: /\b(computer vision|opencv)\b/i,
    category: "domain",
  },
  {
    canonical: "Python",
    aliases: ["Python", "Py"],
    pattern: /\b(python)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "TypeScript",
    aliases: ["TypeScript", "TS"],
    pattern: /\b(typescript)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "JavaScript",
    aliases: ["JavaScript", "JS", "ES6"],
    pattern: /\b(javascript|es6)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "React",
    aliases: ["React", "React.js", "ReactJS"],
    pattern: /\b(react|react\.?js|reactjs)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "Next.js",
    aliases: ["Next.js", "NextJS"],
    pattern: /\b(next\.?js)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "Node.js",
    aliases: ["Node.js", "NodeJS", "Node"],
    pattern: /\b(node\.?js)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "FastAPI",
    aliases: ["FastAPI"],
    pattern: /\b(fastapi)\b/i,
    category: "tool",
  },
  {
    canonical: "Flask",
    aliases: ["Flask"],
    pattern: /\b(flask)\b/i,
    category: "tool",
  },
  {
    canonical: "Django",
    aliases: ["Django"],
    pattern: /\b(django)\b/i,
    category: "tool",
  },
  {
    canonical: "PostgreSQL",
    aliases: ["PostgreSQL", "Postgres", "PG"],
    pattern: /\b(postgresql|postgres|pgvector)\b/i,
    category: "tool",
  },
  {
    canonical: "Redis",
    aliases: ["Redis"],
    pattern: /\b(redis)\b/i,
    category: "tool",
  },
  {
    canonical: "SQL",
    aliases: ["SQL", "SQLite", "MySQL", "RDBMS"],
    pattern: /\b(sql|sqlite|mysql|rdbms)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "MongoDB",
    aliases: ["MongoDB", "Mongo"],
    pattern: /\b(mongodb)\b/i,
    category: "tool",
  },
  {
    canonical: "GraphQL",
    aliases: ["GraphQL"],
    pattern: /\b(graphql)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "REST API",
    aliases: ["REST", "RESTful", "REST API", "APIs"],
    pattern: /\b(rest(?:ful)?\s*apis?|web apis?)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "Docker",
    aliases: ["Docker", "Containerization"],
    pattern: /\b(docker|containerization|containers)\b/i,
    category: "tool",
  },
  {
    canonical: "Kubernetes",
    aliases: ["Kubernetes", "K8s"],
    pattern: /\b(kubernetes|k8s)\b/i,
    category: "tool",
  },
  {
    canonical: "AWS",
    aliases: ["AWS", "Amazon Web Services"],
    pattern: /\b(aws|amazon web services)\b/i,
    category: "tool",
  },
  {
    canonical: "GCP",
    aliases: ["GCP", "Google Cloud"],
    pattern: /\b(gcp|google cloud)\b/i,
    category: "tool",
  },
  {
    canonical: "Azure",
    aliases: ["Azure"],
    pattern: /\b(azure)\b/i,
    category: "tool",
  },
  {
    canonical: "CI/CD",
    aliases: ["CI/CD", "GitHub Actions", "Continuous Integration"],
    pattern: /\b(ci\/cd|github actions|continuous integration)\b/i,
    category: "domain",
  },
  {
    canonical: "Backend Systems",
    aliases: ["Backend", "Backend Engineering", "Server-Side"],
    pattern: /\b(backend(?:\s+(?:systems?|services?|architecture|engineering))?|server[- ]side)\b/i,
    category: "domain",
  },
  {
    canonical: "Data Pipelines & Ingestion",
    aliases: ["Data Pipelines", "Data Pipeline", "ETL", "Data Ingestion", "Ingestion Pipelines"],
    pattern: /\b(data pipelines?|etl|elt|data ingest(?:ion)?|ingest(?:ion)?(?:,\s*\w+)*(?:,?\s*(?:and|&)\s*\w+)*\s*(?:code|pipelines?|workflows?|systems?)|messy data|streaming pipelines?)\b/i,
    category: "domain",
  },
  {
    canonical: "Systems & Legacy Integration",
    aliases: ["Systems Integration", "Legacy Systems", "Enterprise Integration"],
    pattern: /\b(legacy systems?|systems? integration|enterprise integrations?|integration(?:,\s*\w+)*(?:,?\s*(?:and|&)\s*\w+)*\s*code|connect(?:s|ing)?\s+(?:our\s+)?agents?\s+to\s+(?:a\s+)?(?:plant|legacy|existing|customer)\b)\b/i,
    category: "domain",
  },
  {
    canonical: "Serverless & Edge Deployment",
    aliases: ["Serverless", "Cloudflare Workers", "AWS Lambda", "Edge Functions"],
    pattern: /\b(serverless|cloudflare\s+(?:workers?|d1|r2|pages)|aws\s+lambda|vercel\s+edge|edge\s+(?:computing|functions?))\b/i,
    category: "tool",
  },
  {
    canonical: "System Design",
    aliases: ["System Design", "Distributed Systems", "Microservices", "Scalable Architecture"],
    pattern: /\b(system design|distributed systems|microservices)\b/i,
    category: "domain",
  },
  {
    canonical: "Testing",
    aliases: ["Playwright", "Vitest", "Jest", "Pytest", "Unit Testing", "E2E"],
    pattern: /\b(playwright|vitest|jest|pytest|cypress|unit testing)\b/i,
    category: "tool",
  },
  {
    canonical: "Git",
    aliases: ["Git", "GitHub"],
    pattern: /\b(git|github)\b/i,
    category: "tool",
  },
  {
    canonical: "Go",
    aliases: ["Golang", "Go"],
    pattern: /\b(golang)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "Rust",
    aliases: ["Rust"],
    pattern: /\b(rust)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "Java",
    aliases: ["Java"],
    pattern: /\b(java)\b/i,
    category: "technical_skill",
  },
  {
    canonical: "C++",
    aliases: ["C++"],
    pattern: /(?:^|[\s,/(])c\+\+(?=$|[\s,/.)])/i,
    category: "technical_skill",
  },
  {
    canonical: "Tailwind CSS",
    aliases: ["Tailwind", "Tailwind CSS"],
    pattern: /\b(tailwind(?:\s*css)?)\b/i,
    category: "tool",
  },
];

export const SOFT_SKILL_TAXONOMY: RoleFitSkillRule[] = [
  {
    canonical: "Cross-Functional Collaboration",
    aliases: ["Collaboration", "Cross-functional", "Teamwork", "Stakeholder Management"],
    pattern: /\b(collaboration|collaborat(?:e|ed|ing)|cross[- ]functional(?:ly)?|teamwork|work closely with|partner with|stakeholders?)\b/i,
    category: "soft_skill",
  },
  {
    canonical: "Communication",
    aliases: ["Written & Verbal Communication", "Articulate Ideas", "Presentation"],
    pattern: /\b(communication|communicate|written and verbal|verbal and written|present(?:ing)? findings|articulate)\b/i,
    category: "soft_skill",
  },
  {
    canonical: "Ownership & Accountability",
    aliases: ["Ownership", "End-to-End Delivery", "Proactive", "Self-Starter"],
    pattern: /\b(ownership|end[- ]to[- ]end|self[- ]starter|proactive|take initiative|accountability|drive (?:projects?|initiatives?))\b/i,
    category: "soft_skill",
  },
  {
    canonical: "Problem Solving",
    aliases: ["Problem-Solving", "Analytical Thinking", "Troubleshooting"],
    pattern: /\b(problem[- ]solving|solve complex problems|analytical thinking|troubleshoot(?:ing)?|root[- ]cause|debugging)\b/i,
    category: "soft_skill",
  },
  {
    canonical: "Leadership & Mentorship",
    aliases: ["Technical Leadership", "Mentoring", "Mentorship", "Coaching"],
    pattern: /\b(leadership|lead (?:engineers?|projects?|initiatives?)|mentoring|mentorship|mentor(?:ing)?|coaching)\b/i,
    category: "soft_skill",
  },
  {
    canonical: "Agile & Iterative Delivery",
    aliases: ["Agile", "Scrum", "Fast-Paced Execution", "Iterative Delivery"],
    pattern: /\b(agile|scrum|sprints?|fast[- ]paced|iterative(?:ly)?|continuous delivery|ship fast)\b/i,
    category: "soft_skill",
  },
  {
    canonical: "Adaptability & Fast Learning",
    aliases: ["Adaptability", "Continuous Learning", "Quick Learner"],
    pattern: /\b(adaptab(?:le|ility)|continuous learning|quick learner|fast learner|ambiguity|stay updated|emerging (?:approaches|technologies))\b/i,
    category: "soft_skill",
  },
  {
    canonical: "Product & User Empathy",
    aliases: ["Product Thinking", "Product Sense", "User-Centric Design"],
    pattern: /\b(product thinking|product sense|product teams?|use cases?|user[- ]centric|customer empathy|user experience)\b/i,
    category: "soft_skill",
  },
  {
    canonical: "Code Review & Quality Practices",
    aliases: ["Code Review", "Peer Review", "Maintainable Code", "Best Practices"],
    pattern: /\b(code reviews?|peer reviews?|clean code|maintainable code|engineering best practices|unit testing)\b/i,
    category: "soft_skill",
  },
  {
    canonical: "Technical Documentation",
    aliases: ["Documentation", "Design Docs", "Technical Writing", "Runbooks"],
    pattern: /\b(documentation|technical writing|design docs?|rfcs?|runbooks?|knowledge sharing)\b/i,
    category: "soft_skill",
  },
  {
    canonical: "Research & Experimentation",
    aliases: ["Experimentation", "Applied Research", "Prototyping", "Benchmarking"],
    pattern: /\b(experimentation|applied research|prototyp(?:e|ing)|benchmark(?:ing)?|ab[- ]?testing|hypothes[ie]s)\b/i,
    category: "soft_skill",
  },
];

export const COMPLEMENTARY_TECH_RULES: RoleFitSkillRule[] = [
  {
    canonical: "LlamaIndex",
    aliases: ["LlamaIndex"],
    pattern: /\b(llamaindex)\b/i,
    category: "tool",
  },
  {
    canonical: "LangGraph",
    aliases: ["LangGraph"],
    pattern: /\b(langgraph)\b/i,
    category: "tool",
  },
  {
    canonical: "AutoGen / CrewAI",
    aliases: ["AutoGen", "CrewAI"],
    pattern: /\b(autogen|crewai)\b/i,
    category: "tool",
  },
  {
    canonical: "Semantic Kernel / Haystack",
    aliases: ["Semantic Kernel", "Haystack"],
    pattern: /\b(semantic kernel|haystack)\b/i,
    category: "tool",
  },
  {
    canonical: "Pinecone / Weaviate / FAISS",
    aliases: ["Pinecone", "Weaviate", "Milvus", "FAISS"],
    pattern: /\b(pinecone|weaviate|milvus|faiss)\b/i,
    category: "tool",
  },
  {
    canonical: "Guardrails & Hallucination Control",
    aliases: ["AI Alignment", "Hallucination Control", "Red-Teaming", "Safe AI"],
    pattern: /\b(hallucination control|guardrails?|red[- ]teaming|safe ai|ai safety|alignment)\b/i,
    category: "domain",
  },
  {
    canonical: "Reinforcement Learning (RL)",
    aliases: ["Reinforcement Learning", "RLHF"],
    pattern: /\b(reinforcement learning|rlhf)\b/i,
    category: "domain",
  },
  {
    canonical: "Multi-Modal AI",
    aliases: ["Multi-modal", "Multimodal"],
    pattern: /\b(multi[- ]?modal)\b/i,
    category: "domain",
  },
];

export interface VaultEntryLite {
  id: string;
  entryType: string;
  title: string;
  organization?: string | null;
  descriptionContext?: string | null;
  bullets?: Array<{
    text: string;
    facts?: Array<{ valueText?: string | null }>;
  }>;
  facts?: Array<{ valueText?: string | null }>;
}

export interface SuggestedSkillItem {
  skill: string;
  category: "technical_skill" | "tool" | "domain" | "soft_skill";
  vaultGroup: string;
  reason: string;
}

export interface RoleSkillSuggestions {
  technicalAndTools: SuggestedSkillItem[];
  softSkills: SuggestedSkillItem[];
}

export type RoleFitEngineKind = "ai" | "deterministic";

export interface RoleFitAssessmentView {
  engine: RoleFitEngineKind;
  providerLabel: string;
  modelName?: string | null;
  extractedTitle: string;
  score: number;
  suitabilityVerdict: string;
  summaryInsight: string;
  matchedSkills: string[];
  tagOnlySkills: string[];
  missingSkills: string[];
  relevantEvidenceLabels: string[];
  totalFactsCount: number;
  available: boolean;
  fallbackReason?: string | null;
}

export interface DualRoleFitResult {
  primaryEngine: RoleFitEngineKind;
  ai: RoleFitAssessmentView;
  deterministic: RoleFitAssessmentView;
  suggestedSkills?: RoleSkillSuggestions;
}

export interface RoleFitInsightResult {
  extractedTitle: string;
  score: number;
  matchedSkills: string[];
  tagOnlySkills: string[];
  missingSkills: string[];
  relevantEvidenceLabels: string[];
  suitabilityVerdict: string;
  summaryInsight: string;
  totalFactsCount: number;
  suggestedSkills?: RoleSkillSuggestions;
}

function formatReadableList(items: string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0];
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(", ")}, and ${items[items.length - 1]}`;
}

const HEADING_LINE_REGEX =
  /^(?:minimum|preferred|basic|required|desired|key|core|additional)?\s*(?:qualifications?|requirements?|responsibilities|skills?|experience|education|benefits?|compensation|salary|perks?|about(?:\s+(?:us|the\s+(?:role|job|team|company|program)))?|company|location|overview|summary|description|what you(?:'ll| will) do|what we(?:'re| are) looking for|who you are|how to apply|equal opportunity|note)\s*:?$/i;

const HEADING_PREFIX_REGEX =
  /^(?:about\b|company\b|location\b|salary\b|compensation\b|benefits?\b|overview\b|responsibilities\b|requirements?\b|qualifications?\b|minimum\b|preferred\b|basic\s+qualifications?\b|what\s+you(?:'ll|\s+will)\s+do\b|what\s+we(?:'re|\s+are)\s+looking\s+for\b|who\s+you\s+are\b|how\s+to\s+apply\b)/i;

export function isHeadingLikeRoleTitle(title: string | null | undefined): boolean {
  const cleaned = (title || "").replace(/\s+/g, " ").trim();
  if (!cleaned || cleaned.length < 2) return true;
  if (/^(target\s+role|target\s+company|untitled)$/i.test(cleaned)) return true;
  if (cleaned.endsWith(":")) return true;
  if (HEADING_LINE_REGEX.test(cleaned)) return true;
  if (HEADING_PREFIX_REGEX.test(cleaned)) return true;
  return false;
}

function cleanExtractedRoleTitle(candidate: string): string {
  return candidate
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[-•*:\s]+|[-•*:;,.\s]+$/g, "")
    .replace(/\s+(?:roles?|positions?|openings?)$/i, "")
    .trim();
}

export function sanitizeRoleTitle(
  candidateTitle?: string | null,
  rawText?: string | null
): string {
  const cleaned = cleanExtractedRoleTitle(candidateTitle || "");
  if (cleaned.length >= 3 && cleaned.length <= 60 && !isHeadingLikeRoleTitle(cleaned)) {
    return cleaned;
  }
  if (rawText) {
    return extractRoleTitleFromJd(rawText);
  }
  return "Target Role";
}

export function extractRoleTitleFromJd(rawText: string): string {
  const labeledMatch = rawText.match(
    /^(?:[-•*]\s*)?(?:role\s*title|job\s*title|position|role|title)\s*:\s*([A-Za-z0-9/+&()., -]{3,60})/im
  );
  if (labeledMatch?.[1]) {
    const cleaned = cleanExtractedRoleTitle(labeledMatch[1].split(/[\r\n|•]/)[0]);
    if (cleaned.length >= 3 && cleaned.length <= 60 && !isHeadingLikeRoleTitle(cleaned)) {
      return cleaned;
    }
  }

  // Only treat an opening header line as a standalone role title if it appears before
  // major JD section headings and is not itself a section label.
  const lines = rawText.split(/\r?\n/).map((l) => l.trim().replace(/^[-•*]\s*/, ""));
  const topTitleCandidates: string[] = [];
  for (const line of lines.slice(0, 8)) {
    if (!line) continue;
    if (isHeadingLikeRoleTitle(line)) {
      // Once the JD hits a section header like "Minimum qualifications:", subsequent
      // short lines are subheadings ("About the job", "Responsibilities"), not titles.
      break;
    }
    if (
      line.length >= 3 &&
      line.length <= 60 &&
      !/[.!?:]$/.test(line) &&
      !line.includes("|") &&
      (line.match(/,/g) || []).length <= 1 &&
      line.split(/\s+/).length <= 7 &&
      /^[A-Z0-9]/.test(line)
    ) {
      topTitleCandidates.push(line);
    }
  }
  if (topTitleCandidates[0]) {
    return topTitleCandidates[0].slice(0, 60);
  }

  const inlinePatterns: RegExp[] = [
    /^\s*([A-Z][A-Za-z0-9/+&-]+(?:\s+[A-Za-z0-9/+&-]+){0,5}\s+(?:Intern|Internship|Engineer|Developer|Researcher|Scientist|Analyst|Architect|Designer|Manager|Lead|Specialist|Coordinator)(?:\s+Intern)?)\s*(?:[.|—–-]|$)/,
    /(?:^|[.\r\n]\s*)(?:A|An|The)\s+([A-Z][A-Za-z0-9/+&-]+(?:\s+[A-Z][A-Za-z0-9/+&-]+){0,5}\s+(?:Engineer|Developer|Researcher|Scientist|Analyst|Architect|Designer|Manager|Lead|Specialist|Coordinator)(?:\s+Intern)?)\s+(?:works|builds|leads|owns|designs|helps|drives|writes|is\s+responsible)\b/m,
    /(?:^|[.\r\n]\s*)(?:as\s+(?:a|an|our)|join\s+(?:us|our\s+team|[A-Z][A-Za-z0-9&. ]{1,25})\s+as\s+(?:a|an|our))\s+([A-Z][A-Za-z0-9/+& -]{2,50}?)(?=[,;.]|\s+(?:you|we|who|to|in|on|at|across|working)\b)/im,
    /(?:considered for|applying for|apply for|hiring for|openings? for)\s+(?:an?\s+)?([A-Z][A-Za-z0-9/+& -]{2,50}?)\s+(?:positions?|roles?|openings?|internships?)\b/i,
    /(?:looking for an?|seeking an?|hiring an?)\s+([A-Za-z0-9/+& -]{3,45}?)(?=\s+(?:experienced|with|who|to|for|in)\b|[.,;\r\n]|$)/i,
    /\bthe\s+([A-Z][A-Za-z0-9/+& -]{2,45}?)\s+(?:Program|Fellowship|Apprenticeship)\b/,
  ];

  const promoteInternIfExplicit = (baseTitle: string): string => {
    if (
      /\b(?:intern|internship|student researcher|fellow|apprentice)\b/i.test(baseTitle) ||
      baseTitle.length > 52
    ) {
      return baseTitle;
    }
    const explicitInternRole =
      /\b(?:as\s+(?:a|an|our)\s+(?:[A-Z]{2,8}\s+)?intern\b|(?:\d+-month,\s*)?(?:full-time\s+)?summer\s+internship\b|this\s+(?:is\s+an?\s+)?internship\b)/i.test(
        rawText
      );
    return explicitInternRole ? `${baseTitle} Intern` : baseTitle;
  };

  for (const pattern of inlinePatterns) {
    const match = rawText.match(pattern);
    if (match?.[1]) {
      const cleaned = cleanExtractedRoleTitle(match[1]);
      if (
        cleaned.length >= 3 &&
        cleaned.length <= 55 &&
        cleaned.split(/\s+/).length <= 6 &&
        !isHeadingLikeRoleTitle(cleaned)
      ) {
        return promoteInternIfExplicit(cleaned);
      }
    }
  }

  return "Target Role";
}

function isStackTagLine(text: string): boolean {
  const trimmed = text.trim();
  if (!trimmed) return true;
  if (!trimmed.includes("|")) return false;
  // Detect pipe-separated tech stack subtitles like "Next.js | Groq | RAG | Embeddings | NLP."
  const segments = trimmed.split("|").map((s) => s.trim()).filter(Boolean);
  return segments.length >= 2 && segments.every((seg) => seg.split(/\s+/).length <= 3);
}

function buildVaultSearchBlob(entries: VaultEntryLite[]): string {
  const parts: string[] = [];
  for (const entry of entries) {
    if (entry.entryType === "profile") continue;
    // Omit skill_group category headings (e.g. "Soft Skills & Collaboration") so group labels
    // don't mask individual unrecorded skills inside that category.
    if (entry.entryType !== "skill_group" && entry.title) parts.push(entry.title);
    if (entry.organization) parts.push(entry.organization);
    if (entry.descriptionContext) parts.push(entry.descriptionContext);
    for (const f of entry.facts || []) {
      if (f.valueText) parts.push(f.valueText);
    }
    for (const b of entry.bullets || []) {
      if (b.text) parts.push(b.text);
      for (const f of b.facts || []) {
        if (f.valueText) parts.push(f.valueText);
      }
    }
  }
  return parts.join(" \n ");
}

function matchesWholeSkillTerm(text: string, term: string): boolean {
  const clean = term.trim();
  if (clean.length < 2) return false;
  const escaped = clean.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const pattern = new RegExp(`(?<![a-z0-9+#.])${escaped}(?![a-z0-9+#.])`, "i");
  return pattern.test(text);
}

function isRuleRecordedInVault(rule: RoleFitSkillRule, vaultBlob: string, _vaultBlobLower: string): boolean {
  if (rule.pattern.test(vaultBlob)) return true;
  if (rule.canonical.length >= 3 && matchesWholeSkillTerm(vaultBlob, rule.canonical)) return true;
  return rule.aliases.some((alias) => matchesWholeSkillTerm(vaultBlob, alias));
}

/**
 * Extracts technical skills, tools, domains, and soft skills from a pasted/uploaded JD
 * that are NOT yet recorded in the candidate's Career Vault, grouped for explicit user confirmation.
 */
export function suggestSkillsToAddFromJd(
  rawJdText: string,
  entries: VaultEntryLite[],
): RoleSkillSuggestions {
  const trimmed = rawJdText.trim();
  if (trimmed.length < 10) {
    return { technicalAndTools: [], softSkills: [] };
  }

  const vaultBlob = buildVaultSearchBlob(entries);
  const vaultBlobLower = vaultBlob.toLowerCase();

  const seenTech = new Set<string>();
  const technicalAndTools: SuggestedSkillItem[] = [];

  for (const rule of [...ROLE_FIT_TAXONOMY, ...COMPLEMENTARY_TECH_RULES]) {
    const match = trimmed.match(rule.pattern);
    if (!match) continue;
    if (isRuleRecordedInVault(rule, vaultBlob, vaultBlobLower)) continue;
    if (seenTech.has(rule.canonical.toLowerCase())) continue;
    seenTech.add(rule.canonical.toLowerCase());
    technicalAndTools.push({
      skill: rule.canonical,
      category: rule.category,
      vaultGroup: classifySkillGroupName(rule.canonical),
      reason: `Requested in JD ("${match[0].trim()}")`,
    });
  }

  const seenSoft = new Set<string>();
  const softSkills: SuggestedSkillItem[] = [];

  for (const rule of SOFT_SKILL_TAXONOMY) {
    const match = trimmed.match(rule.pattern);
    if (!match) continue;
    if (isRuleRecordedInVault(rule, vaultBlob, vaultBlobLower)) continue;
    if (seenSoft.has(rule.canonical.toLowerCase())) continue;
    seenSoft.add(rule.canonical.toLowerCase());
    softSkills.push({
      skill: rule.canonical,
      category: "soft_skill",
      vaultGroup: "Soft Skills & Collaboration",
      reason: `Mentioned in JD ("${match[0].trim()}")`,
    });
  }

  // If the JD is brief or omits explicit soft-skill phrasing, prompt core universal workplace skills not yet in Vault
  if (softSkills.length < 3 && trimmed.length >= 30) {
    const fallbackSoftCanonicals = [
      "Problem Solving",
      "Cross-Functional Collaboration",
      "Communication",
      "Ownership & Accountability",
    ];
    for (const canonical of fallbackSoftCanonicals) {
      if (softSkills.length >= 4) break;
      if (seenSoft.has(canonical.toLowerCase())) continue;
      const rule = SOFT_SKILL_TAXONOMY.find((r) => r.canonical === canonical);
      if (!rule) continue;
      if (isRuleRecordedInVault(rule, vaultBlob, vaultBlobLower)) continue;
      seenSoft.add(canonical.toLowerCase());
      softSkills.push({
        skill: rule.canonical,
        category: "soft_skill",
        vaultGroup: "Soft Skills & Collaboration",
        reason: "Recommended baseline capability for target role",
      });
    }
  }

  return {
    technicalAndTools: technicalAndTools.slice(0, 12),
    softSkills: softSkills.slice(0, 8),
  };
}

interface RoleFitContextRule {
  canonical: string;
  jdPattern: RegExp;
  vaultPattern: RegExp;
  weight: number;
}

const ROLE_FIT_CONTEXT_CRITERIA: RoleFitContextRule[] = [
  {
    canonical: "Manufacturing & Industrial Systems",
    jdPattern:
      /\b(manufacturing|factory|factories|industrial(?:\s+(?:iot|systems?|environments?|operations?))?|plant(?:'s)?\s+(?:existing|systems?|floor)|operators?\s+and\s+engineers?\s+on\s+the\s+floor|people\s+who\s+run\s+(?:the\s+line|a\s+factory))\b/i,
    vaultPattern:
      /\b(manufacturing|factory|factories|industrial(?:\s+iot|\s+automation|\s+systems?)?|plc|scada|mes|assembly\s+line|plant\s+operations)\b/i,
    weight: 0.75,
  },
  {
    canonical: "Physical Verification & Robotics",
    jdPattern:
      /\b(physically\s+verify|physical\s+verification|physical,\s+high[- ]stakes|human[- ]machine(?:\s+coordination)?|robotics?|hardware[- ]in[- ]the[- ]loop|mechatronics)\b/i,
    vaultPattern:
      /\b(physical\s+verification|robotics?|ros2?|mechatronics|embedded\s+hardware|actuator|sensor\s+fusion|human[- ]machine)\b/i,
    weight: 0.75,
  },
  {
    canonical: "On-Site Field & Customer Deployment",
    jdPattern:
      /\b(embed\s+on[- ]site|on[- ]site\s+with\s+(?:the|a)\s+(?:[a-z]+\s+)?customer|forward\s+deployed|field\s+signal|in\s+person,\s+based\s+in|not\s+a\s+remote\s+role|sit\s+with\s+operators)\b/i,
    vaultPattern:
      /\b(on[- ]site\s+(?:customer|deployment|field|implementation)|forward\s+deployed|field\s+engineering|customer\s+site)\b/i,
    weight: 0.75,
  },
  {
    canonical: "End-to-End Production Shipping",
    jdPattern:
      /\b(built\s+and\s+shipped\s+something\s+real|work\s+in\s+production|independent\s+projects,\s+(?:open\s+source|or\s+side\s+work)|ship\s+fixes\s+in\s+days|production\s+(?:deployments?|systems?|environments?))\b/i,
    vaultPattern:
      /\b(\d[\d,]*\+?\s*(?:downloads|users|clones|stars|participants|teams|requests)|production|shipped|deployed|p95\s+latency|open[- ]source|npm\s+downloads|hackathon\s+winner)\b/i,
    weight: 0.85,
  },
  {
    canonical: "Cybersecurity & AppSec",
    jdPattern:
      /\b(cybersecurity|owasp|penetration\s+testing|appsec|threat\s+model(?:ing)?|vulnerability\s+management|siem)\b/i,
    vaultPattern:
      /\b(cybersecurity|owasp|penetration\s+testing|appsec|threat\s+model(?:ing)?|vulnerability|siem|security\s+audit)\b/i,
    weight: 0.85,
  },
  {
    canonical: "Financial & Payments Systems",
    jdPattern:
      /\b(fintech|payment\s+gateways?|reconciliation|high[- ]frequency\s+trading|quantitative\s+research)\b/i,
    vaultPattern:
      /\b(fintech|payment\s+gateways?|stripe|razorpay|ledger|reconciliation|trading|quantitative)\b/i,
    weight: 0.8,
  },
  {
    canonical: "Healthcare & Clinical Systems",
    jdPattern:
      /\b(hipaa|hl7|fhir|electronic\s+health\s+records?|clinical\s+trials?|medical\s+imaging)\b/i,
    vaultPattern:
      /\b(hipaa|hl7|fhir|ehr|clinical|healthcare|medical\s+imaging|diagnosis)\b/i,
    weight: 0.8,
  },
  {
    canonical: "Observability & Production Monitoring",
    jdPattern:
      /\b(observability|opentelemetry|prometheus|grafana|distributed\s+tracing|telemetry|latency\s+monitoring)\b/i,
    vaultPattern:
      /\b(observability|opentelemetry|prometheus|grafana|tracing|telemetry|p95\s+latency|latency|monitoring)\b/i,
    weight: 0.85,
  },
];

/**
 * Synthesizes a direct, grounded role-fit insight comparing JD requirements against
 * the candidate's real Career Vault entries, distinguishing bullet-backed work from
 * mere tag/skill-list mentions.
 */
export function analyzeRoleFitAgainstVault(
  rawJdText: string,
  entries: VaultEntryLite[]
): RoleFitInsightResult {
  const extractedTitle = extractRoleTitleFromJd(rawJdText);
  const detectedRules = ROLE_FIT_TAXONOMY.filter((rule) => rule.pattern.test(rawJdText));
  const detectedContextRules = ROLE_FIT_CONTEXT_CRITERIA.filter((rule) =>
    rule.jdPattern.test(rawJdText)
  );

  // Track explicit disjunctive phrases ("at least one of X, Y, or Z") so an optional
  // alternative isn't counted as a hard miss if another option in that clause matched.
  const disjunctionRegex =
    /(?:at\s+least\s+one|either|one\s+or\s+more)\s+(?:of|with|[a-z]+\s+[a-z]+\s+\(e\.g\.,?)\s*([^.\n)]{6,140})/gi;
  const disjunctionClauses: string[] = [];
  let nonDisjunctiveJdText = rawJdText;
  let disjMatch: RegExpExecArray | null;
  while ((disjMatch = disjunctionRegex.exec(rawJdText)) !== null) {
    if (disjMatch[1]) {
      disjunctionClauses.push(disjMatch[1]);
      nonDisjunctiveJdText = nonDisjunctiveJdText.replace(disjMatch[0], " ");
    }
  }

  const entryRecords = entries
    .filter((e) => e.entryType !== "profile")
    .map((entry) => {
      const isSkillEntry = entry.entryType === "skill_group" || entry.entryType === "skill";
      const bulletProofParts: string[] = [];
      const tagOnlyParts: string[] = [entry.title, entry.organization || ""];

      if (isSkillEntry) {
        if (entry.descriptionContext) tagOnlyParts.push(entry.descriptionContext);
        for (const b of entry.bullets || []) tagOnlyParts.push(b.text);
      } else {
        // Non-pipe prose in descriptionContext on built projects/experience counts as evidence;
        // concise pipe stack tags ("Next.js | Groq | RAG") remain classified under stack tags
        // unless corroborated by a built bullet (when a project has real achievement bullets, its
        // stack/context belongs to that real project rather than an empty standalone skill list).
        const hasAchievementBullets = (entry.bullets || []).some((b) => !isStackTagLine(b.text));
        if (entry.descriptionContext) {
          if (!isStackTagLine(entry.descriptionContext)) {
            bulletProofParts.push(entry.descriptionContext);
          } else if (entry.entryType === "project" && hasAchievementBullets) {
            bulletProofParts.push(entry.descriptionContext);
          } else {
            tagOnlyParts.push(entry.descriptionContext);
          }
        }
        for (const f of entry.facts || []) {
          if (f.valueText) bulletProofParts.push(f.valueText);
        }
        for (const b of entry.bullets || []) {
          if (isStackTagLine(b.text)) {
            tagOnlyParts.push(b.text);
          } else {
            bulletProofParts.push(b.text);
            for (const f of b.facts || []) {
              if (f.valueText) bulletProofParts.push(f.valueText);
            }
          }
        }
      }

      return {
        entry,
        bulletBlob: bulletProofParts.join(" \n "),
        tagBlob: tagOnlyParts.join(" \n "),
      };
    });

  const totalFactsCount = entries
    .filter((e) => e.entryType !== "skill_group" && e.entryType !== "skill")
    .reduce((acc, e) => acc + (e.bullets?.length || 0), 0);

  const matchedSkills: string[] = [];
  const tagOnlySkills: string[] = [];
  const missingSkills: string[] = [];
  const evidenceScoreByEntry = new Map<string, { label: string; hits: number }>();
  const weightByCanonical = new Map<string, number>();

  for (const rule of detectedRules) {
    weightByCanonical.set(rule.canonical, 1.25);
    let hasBulletEvidence = false;
    let hasTagMention = false;

    for (const item of entryRecords) {
      if (rule.pattern.test(item.bulletBlob)) {
        hasBulletEvidence = true;
        if (item.entry.entryType === "experience" || item.entry.entryType === "project") {
          const shortTitle = item.entry.title.split(/\s+[—–-]\s+/)[0].trim();
          const current = evidenceScoreByEntry.get(item.entry.id) || { label: shortTitle, hits: 0 };
          current.hits += 1;
          evidenceScoreByEntry.set(item.entry.id, current);
        }
      } else if (rule.pattern.test(item.tagBlob)) {
        hasTagMention = true;
      }
    }

    if (hasBulletEvidence) {
      matchedSkills.push(rule.canonical);
    } else if (hasTagMention) {
      tagOnlySkills.push(rule.canonical);
    } else {
      missingSkills.push(rule.canonical);
    }
  }

  for (const ctxRule of detectedContextRules) {
    weightByCanonical.set(ctxRule.canonical, ctxRule.weight);
    let hasEvidence = false;
    for (const item of entryRecords) {
      if (ctxRule.vaultPattern.test(item.bulletBlob)) {
        hasEvidence = true;
        if (item.entry.entryType === "experience" || item.entry.entryType === "project") {
          const shortTitle = item.entry.title.split(/\s+[—–-]\s+/)[0].trim();
          const current = evidenceScoreByEntry.get(item.entry.id) || { label: shortTitle, hits: 0 };
          current.hits += 0.6;
          evidenceScoreByEntry.set(item.entry.id, current);
        }
      }
    }
    if (hasEvidence) {
      matchedSkills.push(ctxRule.canonical);
    } else {
      missingSkills.push(ctxRule.canonical);
    }
  }

  // Drop purely optional missing rules that only appeared inside an already-satisfied disjunction clause
  const matchedSet = new Set(matchedSkills);
  const effectiveMissingSkills = missingSkills.filter((canonical) => {
    const rule = detectedRules.find((r) => r.canonical === canonical);
    if (!rule) return true;
    const appearsOutsideDisjunction = rule.pattern.test(nonDisjunctiveJdText);
    if (appearsOutsideDisjunction) return true;
    const clause = disjunctionClauses.find((c) => rule.pattern.test(c));
    if (!clause) return true;
    const anotherOptionMatched = detectedRules.some(
      (other) => other.canonical !== canonical && matchedSet.has(other.canonical) && other.pattern.test(clause)
    );
    return !anotherOptionMatched;
  });

  const relevantEvidenceLabels = [...evidenceScoreByEntry.values()]
    .sort((a, b) => b.hits - a.hits)
    .map((v) => v.label)
    .slice(0, 3);

  const totalCriteria =
    matchedSkills.length + tagOnlySkills.length + effectiveMissingSkills.length;
  const totalWeight =
    matchedSkills.reduce((acc, s) => acc + (weightByCanonical.get(s) ?? 1), 0) +
    tagOnlySkills.reduce((acc, s) => acc + (weightByCanonical.get(s) ?? 1), 0) +
    effectiveMissingSkills.reduce((acc, s) => acc + (weightByCanonical.get(s) ?? 1), 0);
  const earnedWeight =
    matchedSkills.reduce((acc, s) => acc + (weightByCanonical.get(s) ?? 1), 0) +
    tagOnlySkills.reduce((acc, s) => acc + (weightByCanonical.get(s) ?? 1) * 0.6, 0);

  const jdWordCount = rawJdText.trim().split(/\s+/).filter(Boolean).length;
  const isSparseLongJdMatch =
    jdWordCount >= 55 && totalCriteria <= 3 && effectiveMissingSkills.length === 0;

  let score =
    entries.length > 0 && totalWeight > 0
      ? Math.min(98, Math.round((earnedWeight / totalWeight) * 100))
      : 0;
  if (isSparseLongJdMatch) {
    score = Math.min(score, totalCriteria <= 2 ? 60 : 68);
  }

  let suitabilityVerdict = "Stretch Role · Review Core Requirements";
  if (isSparseLongJdMatch) {
    suitabilityVerdict = "Partial Match · Verify Full Posting Context";
  } else if (score >= 72) {
    suitabilityVerdict = "Strong Fit · High Relevance";
  } else if (score >= 45) {
    suitabilityVerdict = "Solid Alignment · Key Gaps Noted";
  }

  const unclearPool = [...tagOnlySkills, ...effectiveMissingSkills];
  let summaryInsight = "";
  if (entries.length === 0) {
    summaryInsight = "Add your experience or import a resume into your Career Vault first so we can check how your background fits this role.";
  } else if (totalCriteria === 0) {
    summaryInsight = "Paste a full job description with required skills and responsibilities for a more specific breakdown, or tailor a resume directly.";
  } else {
    const strengthTopics = formatReadableList(matchedSkills.slice(0, 3));
    const evidenceClause =
      relevantEvidenceLabels.length > 0
        ? ` (evidenced in ${formatReadableList(relevantEvidenceLabels)})`
        : "";

    const strengthSentence =
      matchedSkills.length > 0
        ? `Your ${strengthTopics} work${evidenceClause} looks relevant to this role.`
        : `None of the core role criteria have direct bullet-level proof in your Career Vault yet.`;

    let gapSentence = "";
    if (tagOnlySkills.length > 0 && effectiveMissingSkills.length > 0) {
      gapSentence = ` Your experience with ${formatReadableList(tagOnlySkills.slice(0, 2))} isn't clear from your achievement bullets yet, and ${formatReadableList(effectiveMissingSkills.slice(0, 2))} isn't in your Vault — worth bearing in mind.`;
    } else if (tagOnlySkills.length > 0) {
      gapSentence = ` Your experience with ${formatReadableList(tagOnlySkills.slice(0, 2))} only appears as a skill tag without supporting bullet work, so that's worth clarifying.`;
    } else if (effectiveMissingSkills.length > 0) {
      gapSentence = ` Your experience with ${formatReadableList(effectiveMissingSkills.slice(0, 2))} isn't clear from your Career Vault yet, so that's worth bearing in mind.`;
    } else if (isSparseLongJdMatch) {
      gapSentence = ` Only ${totalCriteria} taxonomy criteria matched across this longer posting — check role-specific domain expectations manually or review AI Advisor.`;
    } else {
      gapSentence = ` Every key requirement in this posting is backed by evidence in your Vault.`;
    }

    summaryInsight = `${strengthSentence}${gapSentence}`.trim();
  }

  const suggestedSkills = suggestSkillsToAddFromJd(rawJdText, entries);

  return {
    extractedTitle,
    score,
    matchedSkills,
    tagOnlySkills,
    missingSkills: unclearPool,
    relevantEvidenceLabels,
    suitabilityVerdict,
    summaryInsight,
    totalFactsCount,
    suggestedSkills,
  };
}
