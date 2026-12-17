import { describe, it, expect } from "vitest";
import fs from "fs";
import path from "path";
import type { BankEntry } from "@/types/bank";
import type { ResumeDoc } from "@/types/resume";
import { JDAnalysisService } from "@/lib/services/jdAnalysisService";
import {
  adaptSummaryForRole,
  extractCanonicalJdKeywords,
  extractOrderedSkillsFromVault,
  normalizeDistinctAwardIssuer,
  selectExperienceBulletsForRole,
  selectProjectAnglePoints,
  sortProjectsByConfidenceAndRelevance,
} from "@/lib/tailoring/projectAngleSelector";
import { sanitizeProfileHeadline } from "@/lib/tailoring/contentIntelligence";
import { budgetResumeForOnePageA4 } from "@/lib/editor/onePageA4Budgeter";
import { MatchScoreEngine } from "@/lib/scoring/matchScoreEngine";
import { GapReportEngine } from "@/lib/scoring/gapReportEngine";
import { ResumeQualityScorer } from "@/lib/scoring/resumeQualityScorer";
import { TruthBoundValidator } from "@/lib/tailoring/truthBoundValidator";
import { XyzRewriterService } from "@/lib/ai/services/xyzRewriterService";
import { ResumeQualityGateService } from "@/lib/export/resumeQualityGate";
import { generateResumePdfBlob } from "@/lib/export/pdfGenerator";
import { DocxGenerator } from "@/lib/export/docxGenerator";
import { validatePdfExport, validateDocxExport } from "@/lib/export/exportValidator";
import { parsePdfBuffer } from "@/lib/parsers/browserPdfParser";
import { shortenProjectDescription } from "@/lib/utils/projectUtils";
import { classifyResumeSkillCategory } from "@/lib/services/portfolioSkillGrouping";

const REAL_RESUME_PDF_PATH = path.resolve(process.cwd(), "ABHISHEK_Intern_Software_Engineer.pdf");

function buildAbhishekVaultEntries(): BankEntry[] {
  const now = "2026-11-29T00:00:00.000Z";
  const makeBullet = (id: string, entryId: string, text: string, sortOrder = 0) => ({
    id,
    userId: "u_abhishek",
    entryId,
    text,
    visibility: "resume" as const,
    verificationStatus: "user_verified" as const,
    usagePolicy: "eligible" as const,
    sortOrder,
    rowVersion: 1,
    createdAt: now,
    updatedAt: now,
    facts: [],
  });

  return [
    {
      id: "prof_bio",
      userId: "u_abhishek",
      entryType: "profile",
      title: "Professional Summary",
      organization: null,
      location: "Navi Mumbai",
      startDate: null,
      endDate: null,
      isCurrent: false,
      descriptionContext:
        "Third-year Computer Engineering student who likes building things that actually get used. Worked across full-stack development, AI/ML, GenAI, and backend systems, from building products independently to developing technology for college events and hackathons. Enjoys figuring out problems from scratch, picking up new tools quickly, and turning ideas into working products.",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [],
    },
    {
      id: "skill_lang",
      userId: "u_abhishek",
      entryType: "skill_group",
      title: "Languages",
      organization: null,
      location: null,
      startDate: null,
      endDate: null,
      isCurrent: false,
      descriptionContext: null,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [makeBullet("sb_lang", "skill_lang", "Python, JavaScript, TypeScript, SQL, Dart, HTML/CSS")],
    },
    {
      id: "skill_ai",
      userId: "u_abhishek",
      entryType: "skill_group",
      title: "AI & ML",
      organization: null,
      location: null,
      startDate: null,
      endDate: null,
      isCurrent: false,
      descriptionContext: null,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 1,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        makeBullet(
          "sb_ai",
          "skill_ai",
          "Generative AI, LLMs, RAG, Embeddings, NLP, TensorFlow, Scikit-learn, Pandas, NumPy"
        ),
      ],
    },
    {
      id: "skill_db_tools",
      userId: "u_abhishek",
      entryType: "skill_group",
      title: "Databases & Tools",
      organization: null,
      location: null,
      startDate: null,
      endDate: null,
      isCurrent: false,
      descriptionContext: null,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 2,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        makeBullet("sb_db", "skill_db_tools", "PostgreSQL, SQLite, Redis, Supabase, CloudSQL, Git, GitHub, Playwright, Selenium"),
      ],
    },
    {
      id: "skill_web",
      userId: "u_abhishek",
      entryType: "skill_group",
      title: "Web, Cloud & Backend",
      organization: null,
      location: null,
      startDate: null,
      endDate: null,
      isCurrent: false,
      descriptionContext: null,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 3,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        makeBullet(
          "sb_web",
          "skill_web",
          "Next.js, React, Node.js, FastAPI, Flutter, Prisma, Cloudflare Workers, Cloudflare D1, Cloudflare R2, Linux, MCP, JSON-RPC"
        ),
      ],
    },
    {
      id: "skill_soft",
      userId: "u_abhishek",
      entryType: "skill_group",
      title: "Soft Skills & Collaboration",
      organization: null,
      location: null,
      startDate: null,
      endDate: null,
      isCurrent: false,
      descriptionContext: null,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 4,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [makeBullet("sb_soft", "skill_soft", "Problem Solving, Cross-Functional Collaboration, Adaptability & Fast Learning")],
    },
    {
      id: "exp_frcrce",
      userId: "u_abhishek",
      entryType: "experience",
      title: "Technical Intern",
      organization: "FRCRCE Bandra",
      location: "Mumbai",
      startDate: "2026-07-01",
      endDate: null,
      isCurrent: true,
      descriptionContext: "Next.js | Cloudflare Workers | D1 | R2 | Queues | Chromium",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        makeBullet(
          "ef1",
          "exp_frcrce",
          "Built a serverless curriculum platform using Next.js, Cloudflare Workers, D1, R2, Queues, and Chromium for syllabus management, scheduling, and automated PDF workflows.",
          0
        ),
        makeBullet(
          "ef2",
          "exp_frcrce",
          "Engineered an edge-native curriculum authoring and versioned approval pipeline with structured relational state in Cloudflare D1 and headless Chromium PDF generation.",
          1
        ),
      ],
    },
    {
      id: "exp_gdg",
      userId: "u_abhishek",
      entryType: "experience",
      title: "Technical Lead",
      organization: "GDG CRCE",
      location: "Mumbai",
      startDate: "2026-05-01",
      endDate: null,
      isCurrent: true,
      descriptionContext: "Redis | PostgreSQL | Prisma | Next.js | HMAC QR",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 1,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        makeBullet(
          "eg1",
          "exp_gdg",
          "Optimized backend throughput using Redis distributed locks and PostgreSQL connection pooling, supporting 500+ concurrent users at <500ms p95 latency with 0% data corruption.",
          0
        ),
        makeBullet(
          "eg2",
          "exp_gdg",
          "Built and scaled hackathon infrastructure supporting 259 online teams and 52 offline finalist teams, including a custom HMAC-signed QR check-in and participant tracking system.",
          1
        ),
        makeBullet(
          "eg3",
          "exp_gdg",
          "Coordinating registration and event operations for Bit n Build across colleges, supporting 1,500+ participants and 680+ teams.",
          2
        ),
        makeBullet(
          "eg4",
          "exp_gdg",
          "Building and maintaining the GDG CRCE council website and Bit n Build hackathon website, including development and deployment.",
          3
        ),
      ],
    },
    {
      id: "exp_gdsc",
      userId: "u_abhishek",
      entryType: "experience",
      title: "Technical Associate",
      organization: "GDSC CRCE",
      location: "Mumbai",
      startDate: "2025-06-01",
      endDate: "2026-05-01",
      isCurrent: false,
      descriptionContext: "Next.js | Prisma | PostgreSQL",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 2,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        makeBullet(
          "ed1",
          "exp_gdsc",
          "Built core event infrastructure using Next.js and Prisma, including the council website, Bit n Build hackathon platform, and Unplug launchpad portal.",
          0
        ),
        makeBullet(
          "ed2",
          "exp_gdsc",
          "Organised Bit n Build across 1000+ participants and coordinated multi-college team check-ins and technical judging workflows.",
          1
        ),
        makeBullet(
          "ed3",
          "exp_gdsc",
          "Organised Unplug, a 3-day residential startup launchpad, handling logistics and event operations.",
          2
        ),
      ],
    },
    {
      id: "proj_ideos",
      userId: "u_abhishek",
      entryType: "project",
      title: "ideOS — Cross-IDE Development Continuity Layer",
      organization: "github.com/Abhishek-Jose7/ideOS",
      location: null,
      startDate: "2025-11-01",
      endDate: null,
      isCurrent: true,
      descriptionContext: "Node.js | TypeScript | SQLite | MCP | JSON-RPC 2.0",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        makeBullet(
          "pi1",
          "proj_ideos",
          "Architected a vendor-neutral local context persistence and continuity layer with ACID SQLite state management and multi-provider LLM session failover.",
          0
        ),
        makeBullet(
          "pi2",
          "proj_ideos",
          "Implemented deterministic git hooks, topological commit-parsing algorithms, and an Anthropic MCP server over stdio JSON-RPC 2.0 across 13+ AI IDEs with 1,200+ npm downloads.",
          1
        ),
      ],
    },
    {
      id: "proj_hangout",
      userId: "u_abhishek",
      entryType: "project",
      title: "Hangout — Group Itinerary Planner",
      organization: null,
      location: null,
      startDate: "2025-09-01",
      endDate: "2026-01-01",
      isCurrent: false,
      descriptionContext: "Next.js | Cloudflare D1 | Groq | Python",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 1,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        makeBullet(
          "ph1",
          "proj_hangout",
          "Built a collaborative group itinerary planner that coordinates multi-day travel schedules from shared group preferences, budgets, and locations.",
          0
        ),
        makeBullet(
          "ph2",
          "proj_hangout",
          "Designed collaborative planning workflows to balance group preferences, budgets, and locations into shared itineraries.",
          1
        ),
        makeBullet(
          "ph3",
          "proj_hangout",
          "Implemented itinerary constraint optimization and edge SQLite persistence on Cloudflare D1 with structured Groq extraction to resolve scheduling conflicts.",
          2
        ),
      ],
    },
    {
      id: "proj_nyaaya",
      userId: "u_abhishek",
      entryType: "project",
      title: "Nyaaya AI — Legal Awareness Platform",
      organization: null,
      location: null,
      startDate: "2025-05-01",
      endDate: "2025-09-01",
      isCurrent: false,
      descriptionContext: "Next.js | Groq | RAG | Embeddings | NLP | Supabase",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 2,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        makeBullet(
          "pn1",
          "proj_nyaaya",
          "Built an AI-powered platform to make legal information easier to understand for citizens and non-experts.",
          0
        ),
        makeBullet(
          "pn2",
          "proj_nyaaya",
          "Engineered a semantic legal retrieval pipeline using vector embeddings, Supabase pgvector indexing, and Groq LLM synthesis for grounded statutory guidance.",
          1
        ),
      ],
    },
    {
      id: "proj_krishi",
      userId: "u_abhishek",
      entryType: "project",
      title: "KrishiMitra AI — Farmer Decision Support System",
      organization: null,
      location: null,
      startDate: "2025-02-01",
      endDate: "2025-06-01",
      isCurrent: false,
      descriptionContext: "Flutter | Railway | PostgreSQL | Python | Machine Learning",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 3,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        makeBullet(
          "pk1",
          "proj_krishi",
          "Built a mobile advisory backend using Python, FastAPI, PostgreSQL on Railway, and Flutter for crop yield, market price, pest, and loan-risk prediction.",
          0
        ),
        makeBullet(
          "pk2",
          "proj_krishi",
          "Implemented deterministic crop-ranking fallback workflows and PostgreSQL weather/mandi caching to keep field recommendations reliable under intermittent connectivity.",
          1
        ),
      ],
    },
    {
      id: "edu_frcrce",
      userId: "u_abhishek",
      entryType: "education",
      title: "B.E. in Computer Engineering",
      organization: "Fr. Conceicao Rodrigues College of Engineering",
      location: "Mumbai",
      startDate: "",
      endDate: "2028-05-28",
      isCurrent: false,
      descriptionContext: null,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [],
    },
    {
      id: "award_hack",
      userId: "u_abhishek",
      entryType: "award",
      title: "2x Hackathon Winner",
      organization: "Pixels Sies, PKP Hacks",
      location: null,
      startDate: null,
      endDate: null,
      isCurrent: false,
      descriptionContext: null,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [],
    },
    {
      id: "cert_ml",
      userId: "u_abhishek",
      entryType: "certification",
      title: "Supervised ML: Regression & Classification, Advanced Learning Algorithms",
      organization: "Coursera",
      location: null,
      startDate: null,
      endDate: null,
      isCurrent: false,
      descriptionContext: null,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [],
    },
  ];
}

function buildBaselineOldDoc(entries: BankEntry[]): ResumeDoc {
  // Mirrors the exact defects observed in ABHISHEK_Intern_Software_Engineer.pdf
  const bio = entries.find((e) => e.entryType === "profile")?.descriptionContext || "";
  return {
    schemaVersion: 1,
    documentId: "res_baseline",
    versionId: "ver_baseline",
    profile: {
      name: "ABHISHEK JOSE",
      fullName: "ABHISHEK JOSE",
      headline:
        "Third-year Computer Engineering student\nhttps://github.com/Abhishek-Jose7 | https://www.linkedin.com/in/abhishek-jose-906398339",
      summary: bio,
      email: "abhishekjose780@gmail.com",
      phone: "7738969557",
      location: "Navi Mumbai",
      links: [
        { label: "GitHub", url: "https://github.com/Abhishek-Jose7" },
        { label: "LinkedIn", url: "https://www.linkedin.com/in/abhishek-jose-906398339" },
      ],
    },
    sections: [],
    template: { id: "dense-single-page", version: "1.0", theme: {} },
    page: { size: "A4", targetPages: 1 },
    metadata: { createdAt: "2026-11-29T00:00:00.000Z" },
    experience: entries
      .filter((e) => e.entryType === "experience")
      .map((e) => ({
        id: e.id,
        company: e.organization || "",
        position: e.title,
        startDate: e.startDate || "",
        endDate: e.endDate || null,
        isCurrent: e.isCurrent,
        bullets: (e.bullets || []).map((b) => ({
          id: b.id,
          text: b.text,
          provenance: "bank" as const,
          sourceBulletIds: [b.id],
          sourceFactIds: [],
          validatorStatus: "not_applicable" as const,
        })),
      })),
    projects: entries
      .filter((e) => e.entryType === "project")
      .map((p) => ({
        id: p.id,
        name: p.title,
        description: p.descriptionContext || undefined,
        bullets: (p.bullets || []).map((b) => ({
          id: b.id,
          text: b.text,
          provenance: "bank" as const,
          sourceBulletIds: [b.id],
          sourceFactIds: [],
          validatorStatus: "not_applicable" as const,
        })),
      })),
    education: [
      {
        id: "edu_frcrce",
        institution: "Fr. Conceicao Rodrigues College of Engineering",
        degree: "B.E. in Computer Engineering",
        startDate: "",
        endDate: "2028-05-28",
      },
    ],
    // Deliberately reflects the ungrouped/misclassified baseline skills from the original PDF
    skills: [
      { name: "Python", category: "Languages" },
      { name: "JavaScript", category: "Languages" },
      { name: "TypeScript", category: "Languages" },
      { name: "HTML/CSS", category: "Languages" },
      { name: "PostgreSQL", category: "Databases & Tools" },
      { name: "SQLite", category: "Databases & Tools" },
      { name: "Git", category: "Databases & Tools" },
      { name: "Playwright", category: "Databases & Tools" },
      { name: "Problem Solving", category: "Soft Skills & Collaboration" },
      { name: "Adaptability & Fast Learning", category: "Soft Skills & Collaboration" },
    ],
    awards: [{ id: "award_hack", name: "2x Hackathon Winner", issuer: "Pixels Sies, PKP Hacks" }],
    certifications: [
      {
        id: "cert_ml",
        name: "Supervised ML: Regression & Classification, Advanced Learning Algorithms",
        issuer: "Coursera",
      },
    ],
  };
}

function buildImprovedDocForJd(
  entries: BankEntry[],
  jdText: string,
  densityStyle: "concise" | "detailed" = "concise"
): { doc: ResumeDoc; jdAnalysis: ReturnType<typeof JDAnalysisService.analyzeDeterministic> } {
  const jdAnalysis = jdText.trim()
    ? JDAnalysisService.analyzeDeterministic(jdText, "v2.0")
    : ({
        schemaVersion: 1,
        role: {
          title: "",
          company: null,
          seniority: "intern",
          domain: [],
          location: null,
          workMode: "unknown",
          yearsExperience: { min: null, max: null, raw: null },
          education: [],
        },
        constraints: [],
        keywords: [],
        responsibilities: [],
        ambiguityFlags: [],
        confidence: 0,
        sourceTextHash: "empty",
        promptVersion: "v2.0",
      } as ReturnType<typeof JDAnalysisService.analyzeDeterministic>);
  const jdKeywords = jdText.trim()
    ? extractCanonicalJdKeywords([
        ...(jdAnalysis.keywords || []).map((k) => k.canonical),
        ...(jdAnalysis.role?.domain || []),
      ])
    : [];

  const expEntries = entries.filter((e) => e.entryType === "experience");
  const projEntries = sortProjectsByConfidenceAndRelevance(
    entries.filter((e) => e.entryType === "project"),
    jdKeywords,
    jdAnalysis.role.title
  );

  const summary = adaptSummaryForRole({
    rawSummary: entries.find((e) => e.entryType === "profile")?.descriptionContext || "",
    headline: "Third-year Computer Engineering student",
    entries,
    jdKeywords,
    jdTitle: jdAnalysis.role.title,
  });

  const skills = extractOrderedSkillsFromVault(entries, jdKeywords);

  const projects = projEntries.map((p, idx) => {
    const angle = selectProjectAnglePoints({
      title: p.title,
      descriptionContext: p.descriptionContext,
      bullets: p.bullets || [],
      jdKeywords,
      jdTitle: jdAnalysis.role.title,
      confidenceRank: idx,
      maxBullets: densityStyle === "detailed" ? 3 : 2,
    });
    return {
      id: p.id,
      name: p.title,
      url: p.organization ? `https://${p.organization.replace(/^https?:\/\//, "")}` : undefined,
      description: shortenProjectDescription(p.descriptionContext),
      confidenceRank: idx,
      bullets: angle.bullets.map((text, bIdx) => ({
        id: `${p.id}_b${bIdx}`,
        text,
        provenance: "bank" as const,
        sourceBulletIds: (p.bullets || []).map((sb) => sb.id),
        sourceFactIds: [],
        validatorStatus: "passed" as const,
      })),
    };
  });

  const rawDoc: ResumeDoc = {
    schemaVersion: 1,
    documentId: `res_${jdAnalysis.role.title || "general"}`,
    versionId: "ver_v2",
    profile: {
      name: "ABHISHEK JOSE",
      fullName: "ABHISHEK JOSE",
      headline: sanitizeProfileHeadline("Third-year Computer Engineering student"),
      summary,
      email: "abhishekjose780@gmail.com",
      phone: "7738969557",
      location: "Navi Mumbai",
      links: [
        { label: "GitHub", url: "https://github.com/Abhishek-Jose7" },
        { label: "LinkedIn", url: "https://www.linkedin.com/in/abhishek-jose-906398339" },
      ],
    },
    sections: [],
    template: {
      id: "dense-single-page",
      version: "1.0",
      theme: {
        sectionOrder: ["profile", "skills", "experience", "projects", "education", "certifications"],
      },
    },
    page: { size: "A4", targetPages: 1 },
    metadata: { createdAt: new Date().toISOString(), densityStyle },
    experience: expEntries.map((e) => ({
      id: e.id,
      company: e.organization || "",
      position: e.title,
      startDate: e.startDate || "",
      endDate: e.endDate || null,
      isCurrent: e.isCurrent,
      bullets: selectExperienceBulletsForRole({
        bullets: e.bullets || [],
        jdKeywords,
        jdTitle: jdAnalysis.role.title,
        maxBullets: densityStyle === "detailed" ? 4 : 3,
      }).map((b) => ({
        id: b.id,
        text: b.text,
        provenance: "bank" as const,
        sourceBulletIds: [b.id],
        sourceFactIds: [],
        validatorStatus: "passed" as const,
      })),
    })),
    projects,
    education: entries
      .filter((e) => e.entryType === "education")
      .map((ed) => ({
        id: ed.id,
        institution: ed.organization || "",
        degree: ed.title,
        startDate: ed.startDate || "",
        endDate: ed.endDate || undefined,
      })),
    skills,
    awards: entries
      .filter((e) => e.entryType === "award")
      .map((a) => ({
        id: a.id,
        name: a.title,
        issuer: normalizeDistinctAwardIssuer(a.title, a.organization || ""),
      })),
    certifications: entries
      .filter((e) => e.entryType === "certification")
      .map((c) => ({
        id: c.id,
        name: c.title,
        issuer: c.organization || "",
      })),
  };

  return {
    doc: budgetResumeForOnePageA4(rawDoc, { jdKeywords, densityStyle }),
    jdAnalysis,
  };
}

describe("Resume Quality Audit, 4-Role Matrix & Export Validation Regression", () => {
  const vaultEntries = buildAbhishekVaultEntries();
  const baselineDoc = buildBaselineOldDoc(vaultEntries);

  it("extracts baseline ABHISHEK_Intern_Software_Engineer.pdf (when present) and proves improved score + ATS hygiene", async () => {
    const oldEval = ResumeQualityScorer.evaluate(baselineDoc, { bankEntries: vaultEntries });
    expect(oldEval.dimensions.skillsOrganization.score).toBeLessThan(7);
    expect(oldEval.dimensions.roleRelevance.score).toBeLessThan(7);
    expect(oldEval.dimensions.readability.score).toBeLessThan(8);

    if (fs.existsSync(REAL_RESUME_PDF_PATH)) {
      const baselineBytes = new Uint8Array(fs.readFileSync(REAL_RESUME_PDF_PATH));
      const parsedBaseline = await parsePdfBuffer(baselineBytes, "ABHISHEK_Intern_Software_Engineer.pdf");
      expect(parsedBaseline.pageCount).toBe(1);
      expect(parsedBaseline.isScanned).toBe(false);
      expect(parsedBaseline.text).toContain("ABHISHEK JOSE");
    }

    const sweJd = `Software Engineer Intern
Required: Python, TypeScript, Next.js, PostgreSQL, SQLite, REST APIs, Git.
Responsibilities: Build backend services, full-stack web features, and reliable persistence layers.`;

    const { doc: improvedDoc, jdAnalysis } = buildImprovedDocForJd(vaultEntries, sweJd, "concise");
    const newMatch = MatchScoreEngine.calculateScore(improvedDoc, jdAnalysis, vaultEntries);
    const newEval = ResumeQualityScorer.evaluate(improvedDoc, {
      jdAnalysis,
      jdMatchScore: newMatch.totalScore,
      bankEntries: vaultEntries,
    });

    expect(newEval.overallScore).toBeGreaterThan(oldEval.overallScore);
    expect(newEval.overallScore).toBeGreaterThanOrEqual(78);
    expect(newEval.dimensions.atsCompatibility.score).toBeLessThanOrEqual(9.0);
    expect(newEval.dimensions.skillsOrganization.score).toBe(10);
    expect(newEval.dimensions.redundancy.score).toBe(10);
    expect(newEval.jdMatchScore).toBe(newMatch.totalScore);
    expect(newMatch.dimensions.experienceSeniority.candidateSeniority).toBe("intern");

    // Validate real Send & Print PDF exports + DOCX export
    const sendBlob = generateResumePdfBlob(improvedDoc, { mode: "send" });
    const sendValidation = await validatePdfExport(await sendBlob.arrayBuffer(), improvedDoc, { mode: "send" });
    expect(sendValidation.passed).toBe(true);
    expect(sendValidation.pageCount).toBe(1);
    expect(sendValidation.hasSelectableText).toBe(true);
    expect(sendValidation.readingOrderValid).toBe(true);
    expect(sendValidation.hyperlinksValid).toBe(true);
    expect(sendValidation.rawUrlLeaksInPrint).toHaveLength(0);

    const printBlob = generateResumePdfBlob(improvedDoc, { mode: "print" });
    const printValidation = await validatePdfExport(await printBlob.arrayBuffer(), improvedDoc, { mode: "print" });
    expect(printValidation.passed).toBe(true);
    expect(printValidation.rawUrlLeaksInPrint).toHaveLength(0);
    expect(printValidation.extractedText).toContain("GitHub - Abhishek-Jose7");

    const docxBlob = await DocxGenerator.generateDocxBlob(improvedDoc, { mode: "send" });
    const docxValidation = await validateDocxExport(docxBlob, improvedDoc, { mode: "send" });
    expect(docxValidation.passed).toBe(true);
    expect(docxValidation.hyperlinksValid).toBe(true);
  }, 20_000);

  it("evaluates all 4 internship role scenarios: General SWE, Backend, Full-Stack, AI/ML", async () => {
    const scenarios = [
      {
        name: "General Software Engineer Intern",
        jd: "Software Engineer Intern. Build reliable backend services, web apps, databases using Python, TypeScript, Next.js, PostgreSQL, SQLite, REST APIs, Git.",
        expectedTopProjects: ["ideOS", "Hangout"],
        expectedSummaryRole: "Software Engineer Intern",
      },
      {
        name: "Backend Engineer Intern",
        jd: "Backend Engineer Intern. Architect concurrent distributed APIs, Redis distributed locks, PostgreSQL connection pooling, SQLite persistence, Cloudflare Workers, Queues, JSON-RPC.",
        expectedTopProjects: ["ideOS", "Hangout"],
        expectedSummaryRole: "Backend Engineer Intern",
      },
      {
        name: "Full-Stack Developer Intern",
        jd: "Full-Stack Developer Intern. Build interactive user workflows and REST APIs with Next.js, React, TypeScript, HTML/CSS, PostgreSQL, Cloudflare D1, Supabase, Flutter.",
        expectedTopProjects: ["Hangout", "Nyaaya AI", "ideOS"],
        expectedSummaryRole: "Full-Stack Developer Intern",
      },
      {
        name: "AI/ML Intern",
        jd: "AI/ML Intern. Build LLM retrieval systems, RAG pipelines, Embeddings, NLP, TensorFlow, Scikit-learn, vector search, model evaluation in Python.",
        expectedTopProjects: ["Nyaaya AI", "KrishiMitra AI", "ideOS"],
        expectedSummaryRole: "AI/ML Intern",
      },
    ];

    for (const sc of scenarios) {
      const { doc, jdAnalysis } = buildImprovedDocForJd(vaultEntries, sc.jd, "concise");

      // Summary: identity + target role + zero motivational fluff + zero project titles + zero URLs
      expect(doc.profile.summary).toContain(sc.expectedSummaryRole);
      expect(doc.profile.summary).not.toContain("likes building things");
      expect(doc.profile.summary).not.toContain("picking up new tools quickly");
      expect(doc.profile.headline).not.toContain("https://");

      // Skills: HTML/CSS never in Programming Languages, zero soft-skill fluff
      const progLangs = (doc.skills || []).filter((s) => s.category === "Programming Languages").map((s) => s.name);
      expect(progLangs).not.toContain("HTML/CSS");
      expect((doc.skills || []).some((s) => /problem solving|adaptability/i.test(s.name))).toBe(false);

      // Project ordering reflects target archetype & JD
      const topProjectNames = (doc.projects || []).slice(0, 2).map((p) => p.name);
      expect(topProjectNames.some((n) => sc.expectedTopProjects.some((exp) => n.includes(exp)))).toBe(true);

      // Gerunds cleaned, vague project marketing suppressed/followed by architecture
      const expText = (doc.experience || []).flatMap((e) => e.bullets.map((b) => b.text)).join(" ");
      expect(expText).not.toContain("including development and deployment");

      // Factual integrity + export validation
      const integrity = TruthBoundValidator.auditDocumentIntegrity(doc, vaultEntries);
      expect(integrity.ungroundedSkills).toEqual([]);
      expect(integrity.ungroundedBullets).toEqual([]);
      expect(integrity.versionContradictions).toEqual([]);
      expect(integrity.isGrounded).toBe(true);

      const matchScore = MatchScoreEngine.calculateScore(doc, jdAnalysis, vaultEntries);
      expect(matchScore.evidenceDetails?.length).toBeGreaterThan(0);

      const quality = ResumeQualityScorer.evaluate(doc, {
        jdAnalysis,
        jdMatchScore: matchScore.totalScore,
        bankEntries: vaultEntries,
      });
      expect(quality.overallScore).toBeGreaterThanOrEqual(76);

      const pdfBlob = generateResumePdfBlob(doc, { mode: "send" });
      const pdfReport = await validatePdfExport(await pdfBlob.arrayBuffer(), doc, { mode: "send" });
      expect(pdfReport.passed).toBe(true);
      expect(pdfReport.pageCount).toBe(1);
    }
  }, 25_000);

  it("handles all 8 edge cases cleanly without hallucinations, leaks, or quality false positives", async () => {
    // 1. Missing metrics: must NOT invent metrics and must ask a grounded clarification question
    const xyzMissingMetric = XyzRewriterService.localDeterministicXyzRewrite(
      { id: "b_nometric", text: "Worked on PostgreSQL billing webhook ingestion pipelines" },
      { title: "Backend Intern", organization: "Acme" },
      false,
      ["PostgreSQL", "API"]
    );
    expect(xyzMissingMetric.rewrittenText).not.toMatch(/\d/);
    expect(xyzMissingMetric.hasVerifiedMetric).toBe(false);
    expect(xyzMissingMetric.suggestedMetricQuestion).toBeTruthy();

    // 2. Conflicting dates (internal end < start AND cross-version conflict)
    const { doc: baseImproved } = buildImprovedDocForJd(vaultEntries, "Backend Engineer Intern. Python, PostgreSQL, Redis.");
    const badDateDoc: ResumeDoc = {
      ...baseImproved,
      experience: [
        {
          ...(baseImproved.experience![0]),
          startDate: "2026-07-01",
          endDate: "2025-05-01",
          isCurrent: false,
        },
      ],
    };
    const versionConflict = TruthBoundValidator.detectVersionContradictions(badDateDoc, [baseImproved]);
    expect(versionConflict.length).toBeGreaterThan(0);
    const blockedGate = ResumeQualityGateService.auditResume(badDateDoc, {
      bankEntries: vaultEntries,
      previousVersions: [baseImproved],
    });
    expect(blockedGate.passed).toBe(false);
    expect(blockedGate.exportBlocked).toBe(true);

    // 3. Unsupported skills & Canary trap protection + Keyword-stuffing anti-inflation check
    const stuffedDoc: ResumeDoc = {
      ...baseImproved,
      skills: [
        ...(baseImproved.skills || []),
        { name: "Cribbage", category: "Programming Languages" },
        { name: "Kubernetes", category: "Cloud & Infrastructure" },
        ...Array.from({ length: 30 }, (_, i) => ({ name: `ExtraTool${i}`, category: "Developer Tools" })),
      ],
    };
    const stuffedAudit = ResumeQualityGateService.auditResume(stuffedDoc, {
      jdText: "Requires Python, PostgreSQL, and internal framework Cribbage programming language.",
      quarantinedKeywords: ["Cribbage"],
      bankEntries: vaultEntries,
    });
    expect(stuffedAudit.passed).toBe(false);
    expect(stuffedAudit.qualityEvaluation?.keywordStuffingPenalty).toBeGreaterThan(0);
    expect(stuffedAudit.qualityEvaluation?.overallScore).toBeLessThan(80);
    // Genuine gap report never claims missing Kubernetes as possessed
    const k8sJd = JDAnalysisService.analyzeDeterministic("Senior DevOps. Must know Kubernetes and Cribbage.");
    const k8sGap = GapReportEngine.generateReport(baseImproved, k8sJd, vaultEntries);
    expect(k8sGap.missingFromBank.some((m) => m.keyword.canonical.toLowerCase().includes("kubernetes"))).toBe(true);

    // 4. Duplicate achievements within the same project are consolidated automatically
    const hangoutEntry = vaultEntries.find((e) => e.id === "proj_hangout")!;
    const dedupedHangout = selectProjectAnglePoints({
      title: hangoutEntry.title,
      descriptionContext: hangoutEntry.descriptionContext,
      bullets: hangoutEntry.bullets || [],
      maxBullets: 3,
    });
    expect(dedupedHangout.bullets.length).toBeLessThanOrEqual(2);

    // 5. Extremely long project descriptions are trimmed cleanly and still export within 1 page
    const longProjectDoc: ResumeDoc = {
      ...baseImproved,
      projects: (baseImproved.projects || []).map((p, idx) =>
        idx === 0
          ? {
              ...p,
              description: "Architected multi-tenant distributed storage pipeline ".repeat(14),
            }
          : p
      ),
    };
    const longBudgeted = budgetResumeForOnePageA4(longProjectDoc, { densityStyle: "concise" });
    const longPdf = generateResumePdfBlob(longBudgeted, { mode: "send" });
    const longValidation = await validatePdfExport(await longPdf.arrayBuffer(), longBudgeted, { mode: "send" });
    expect(longValidation.criticalIssues).toEqual([]);
    expect(longValidation.pageCount).toBe(1);
    expect(longValidation.passed).toBe(true);

    // 6. Missing job description still removes fluff and organizes skills cleanly
    const { doc: noJdDoc } = buildImprovedDocForJd(vaultEntries, "", "concise");
    expect(noJdDoc.profile.summary).not.toContain("likes building things");
    expect(classifyResumeSkillCategory("HTML/CSS")).toBe("Frontend Development");
    expect((noJdDoc.skills || []).some((s) => s.name === "Problem Solving")).toBe(false);

    // 7. Sparse candidate profile produces actionable feedback requiring user evidence
    const sparseDoc: ResumeDoc = {
      schemaVersion: 1,
      documentId: "res_sparse",
      versionId: "v1",
      profile: { name: "Alex Student", fullName: "Alex Student", email: "alex@example.edu", links: [] },
      sections: [],
      template: { id: "classic-ats", version: "1.0", theme: {} },
      page: { size: "A4", targetPages: 1 },
      metadata: { createdAt: new Date().toISOString() },
      experience: [],
      projects: [],
      skills: [{ name: "Python", category: "Programming Languages" }],
      education: [{ id: "e1", institution: "State University", degree: "B.S. CS", startDate: "2024", endDate: "2028" }],
    };
    const sparseQuality = ResumeQualityScorer.evaluate(sparseDoc);
    expect(sparseQuality.overallScore).toBeLessThan(70);
    expect(sparseQuality.recommendations.some((r) => r.requiresUserEvidence)).toBe(true);

    // 8. Multiple resume versions & concise vs detailed density comparison
    const { doc: detailedDoc } = buildImprovedDocForJd(vaultEntries, "Backend Engineer Intern. Python, PostgreSQL, Redis.", "detailed");
    const conciseUnits = (baseImproved.experience || []).reduce((s, e) => s + e.bullets.length, 0);
    const detailedUnits = (detailedDoc.experience || []).reduce((s, e) => s + e.bullets.length, 0);
    expect(detailedUnits).toBeGreaterThanOrEqual(conciseUnits);
    expect(TruthBoundValidator.detectVersionContradictions(detailedDoc, [baseImproved])).toHaveLength(0);
  }, 20_000);
});
