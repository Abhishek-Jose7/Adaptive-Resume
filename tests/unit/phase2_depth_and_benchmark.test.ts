import { describe, it, expect } from "vitest";
import type { BankEntry } from "@/types/bank";
import type { ResumeDoc } from "@/types/resume";
import { EvidenceGapEngine } from "@/lib/intelligence/evidenceGapEngine";
import { ClaimDefensibilityEngine } from "@/lib/intelligence/claimDefensibilityEngine";
import { ResumeQualityScorer } from "@/lib/scoring/resumeQualityScorer";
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
import { generateResumePdfBlob } from "@/lib/export/pdfGenerator";
import { DocxGenerator } from "@/lib/export/docxGenerator";
import { validatePdfExport, validateDocxExport } from "@/lib/export/exportValidator";
import {
  REPRESENTATIVE_INTERNSHIP_BENCHMARK_JDS,
  runBenchmarkSuite,
} from "@/lib/scoring/externalBenchmark";
import { shortenProjectDescription } from "@/lib/utils/projectUtils";

function makeProfileVaultFixture(): BankEntry[] {
  const now = "2026-12-01T00:00:00.000Z";
  const b = (id: string, entryId: string, text: string, sortOrder = 0) => ({
    id,
    userId: "u_phase2",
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
      id: "prof",
      userId: "u_phase2",
      entryType: "profile",
      title: "Summary",
      isCurrent: false,
      descriptionContext:
        "Third-year Computer Engineering student who likes building things that actually get used.",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [],
    },
    {
      id: "sk1",
      userId: "u_phase2",
      entryType: "skill_group",
      title: "Languages",
      isCurrent: false,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [b("skb1", "sk1", "Python, TypeScript, JavaScript, SQL, Dart, HTML/CSS")],
    },
    {
      id: "sk2",
      userId: "u_phase2",
      entryType: "skill_group",
      title: "Backend, Databases & Cloud",
      isCurrent: false,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 1,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        b(
          "skb2",
          "sk2",
          "PostgreSQL, SQLite, Redis, Supabase, Cloudflare Workers, Cloudflare D1, Next.js, FastAPI, Node.js, Prisma, Flutter, Git, Playwright, Selenium, MCP, JSON-RPC, RAG, Embeddings, LLMs, NLP, TensorFlow, Scikit-learn, Pandas, NumPy"
        ),
      ],
    },
    {
      id: "exp_frcrce",
      userId: "u_phase2",
      entryType: "experience",
      title: "Technical Intern",
      organization: "FRCRCE Bandra",
      startDate: "2026-07-01",
      isCurrent: true,
      descriptionContext: "Next.js | Cloudflare Workers | D1 | R2 | Queues | Chromium",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        b(
          "ef1",
          "exp_frcrce",
          "Built a serverless curriculum platform using Next.js, Cloudflare Workers, D1, R2, Queues, and Chromium for syllabus management, scheduling, and automated PDF workflows.",
          0
        ),
        b(
          "ef2",
          "exp_frcrce",
          "Engineered an edge-native curriculum authoring and versioned approval pipeline with structured relational state in Cloudflare D1 and headless Chromium PDF generation.",
          1
        ),
      ],
    },
    {
      id: "exp_gdg",
      userId: "u_phase2",
      entryType: "experience",
      title: "Technical Lead",
      organization: "GDG CRCE",
      startDate: "2026-05-01",
      isCurrent: true,
      descriptionContext: "Redis | PostgreSQL | Prisma | Next.js | HMAC QR",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 1,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        b(
          "eg1",
          "exp_gdg",
          "Optimized backend throughput using Redis distributed locks and PostgreSQL connection pooling, supporting 500+ concurrent users at <500ms p95 latency with 0% data corruption.",
          0
        ),
        b(
          "eg2",
          "exp_gdg",
          "Built and scaled hackathon infrastructure supporting 259 online teams and 52 offline finalist teams, including a custom HMAC-signed QR check-in and participant tracking system.",
          1
        ),
      ],
    },
    {
      id: "proj_ideos",
      userId: "u_phase2",
      entryType: "project",
      title: "ideOS — Cross-IDE Development Continuity Layer",
      organization: "github.com/Abhishek-Jose7/ideOS",
      startDate: "2025-11-01",
      isCurrent: true,
      descriptionContext: "Node.js | TypeScript | SQLite | MCP | JSON-RPC 2.0",
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: now,
      updatedAt: now,
      bullets: [
        b(
          "pi1",
          "proj_ideos",
          "Architected a vendor-neutral local context persistence and continuity layer with ACID SQLite state management and multi-provider LLM session failover.",
          0
        ),
        b(
          "pi2",
          "proj_ideos",
          "Implemented deterministic git hooks, topological commit-parsing algorithms, and an Anthropic MCP server over stdio JSON-RPC 2.0 across 13+ AI IDEs with 1,200+ npm downloads.",
          1
        ),
      ],
    },
    {
      id: "proj_hangout",
      userId: "u_phase2",
      entryType: "project",
      title: "Hangout — Group Itinerary Planner",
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
        b(
          "ph3",
          "proj_hangout",
          "Implemented itinerary constraint optimization and edge SQLite persistence on Cloudflare D1 with structured Groq extraction to resolve scheduling conflicts.",
          0
        ),
      ],
    },
    {
      id: "proj_nyaaya",
      userId: "u_phase2",
      entryType: "project",
      title: "Nyaaya AI — Legal Awareness Platform",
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
        b(
          "pn2",
          "proj_nyaaya",
          "Engineered a semantic legal retrieval pipeline using vector embeddings, Supabase pgvector indexing, and Groq LLM synthesis for grounded statutory guidance.",
          0
        ),
      ],
    },
    {
      id: "proj_krishi",
      userId: "u_phase2",
      entryType: "project",
      title: "KrishiMitra AI — Farmer Decision Support System",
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
        b(
          "pk1",
          "proj_krishi",
          "Built a mobile advisory backend using Python, FastAPI, PostgreSQL on Railway, and Flutter for crop yield, market price, pest, and loan-risk prediction.",
          0
        ),
        b(
          "pk2",
          "proj_krishi",
          "Implemented deterministic crop-ranking fallback workflows and PostgreSQL weather/mandi caching to keep field recommendations reliable under intermittent connectivity.",
          1
        ),
      ],
    },
    {
      id: "edu_frcrce",
      userId: "u_phase2",
      entryType: "education",
      title: "B.E. in Computer Engineering",
      organization: "Fr. Conceicao Rodrigues College of Engineering",
      endDate: "2028-05-28",
      isCurrent: false,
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

function buildDocForJdText(entries: BankEntry[], jdText: string): ResumeDoc {
  const jdAnalysis = JDAnalysisService.analyzeDeterministic(jdText, "benchmark-v1");
  const jdKeywords = extractCanonicalJdKeywords([
    ...(jdAnalysis.keywords || []).map((k) => k.canonical),
    ...(jdAnalysis.role?.domain || []),
  ]);
  const rankedProjects = sortProjectsByConfidenceAndRelevance(
    entries.filter((e) => e.entryType === "project"),
    jdKeywords,
    jdAnalysis.role.title
  );

  return budgetResumeForOnePageA4(
    {
      schemaVersion: 1,
      documentId: "res_p2",
      versionId: "ver_p2",
      profile: {
        name: "ABHISHEK JOSE",
        fullName: "ABHISHEK JOSE",
        headline: sanitizeProfileHeadline("Third-year Computer Engineering student"),
        summary: adaptSummaryForRole({
          rawSummary: entries.find((e) => e.entryType === "profile")?.descriptionContext || "",
          headline: "Third-year Computer Engineering student",
          entries,
          jdKeywords,
          jdTitle: jdAnalysis.role.title,
        }),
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
        theme: { sectionOrder: ["profile", "skills", "experience", "projects", "education"] },
      },
      page: { size: "A4", targetPages: 1 },
      metadata: { createdAt: "2026-12-01T00:00:00.000Z", densityStyle: "concise" },
      experience: entries
        .filter((e) => e.entryType === "experience")
        .map((e) => ({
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
            maxBullets: 3,
          }).map((b) => ({
            id: b.id,
            text: b.text,
            provenance: "bank" as const,
            sourceBulletIds: [b.id],
            sourceFactIds: [],
            validatorStatus: "passed" as const,
          })),
        })),
      projects: rankedProjects.map((p, idx) => ({
        id: p.id,
        name: p.title,
        url: p.organization ? `https://${p.organization}` : undefined,
        description: shortenProjectDescription(p.descriptionContext),
        confidenceRank: idx,
        bullets: selectProjectAnglePoints({
          title: p.title,
          descriptionContext: p.descriptionContext,
          bullets: p.bullets || [],
          jdKeywords,
          jdTitle: jdAnalysis.role.title,
          confidenceRank: idx,
          maxBullets: 2,
        }).bullets.map((text, bIdx) => ({
          id: `${p.id}_b${bIdx}`,
          text,
          provenance: "bank" as const,
          sourceBulletIds: (p.bullets || []).map((sb) => sb.id),
          sourceFactIds: [],
          validatorStatus: "passed" as const,
        })),
      })),
      education: entries
        .filter((e) => e.entryType === "education")
        .map((ed) => ({
          id: ed.id,
          institution: ed.organization || "",
          degree: ed.title,
          startDate: ed.startDate || "",
          endDate: ed.endDate || undefined,
        })),
      skills: extractOrderedSkillsFromVault(entries, jdKeywords),
      awards: [{ id: "aw1", name: "2x Hackathon Winner", issuer: normalizeDistinctAwardIssuer("2x Hackathon Winner", "Pixels Sies") }],
    },
    { jdKeywords, densityStyle: "concise" }
  );
}

describe("Phase 2: Technical Depth, Defensibility, Calibrated Scoring, Header Fix & External Benchmark", () => {
  const entries = makeProfileVaultFixture();

  it("audits Career Data Bank entries for concrete missing technical evidence without assuming unstated mechanisms", () => {
    const audit = EvidenceGapEngine.auditCareerBank(entries, { maxQuestionsPerEntry: 4 });
    expect(audit.totalEntriesAudited).toBe(6);
    expect(audit.totalGapsFound).toBeGreaterThan(8);

    // Key entries needing deeper evidence must receive bounded concise questions (<= 4) with metricOptional support
    const auditedWithGaps = audit.entries.filter((e) => e.targetedQuestions.length > 0);
    expect(auditedWithGaps.length).toBeGreaterThanOrEqual(5);
    for (const report of auditedWithGaps) {
      expect(report.targetedQuestions.length).toBeLessThanOrEqual(4);
      expect(report.targetedQuestions.some((q) => q.metricOptional)).toBe(true);
    }

    // Verify Nyaaya AI explicitly flags retrieval/evaluation evidence gap (since chunking/top-k/eval aren't in bullet)
    const nyaayaReport = audit.entries.find((e) => e.entryId === "proj_nyaaya");
    expect(nyaayaReport?.missingEvidence).toContain("retrieval_evaluation");

    // Verify FRCRCE explicitly flags performance/scale/failure gaps rather than assuming queue retry or benchmarks exist
    const frcrceReport = audit.entries.find((e) => e.entryId === "exp_frcrce");
    expect(frcrceReport?.missingEvidence).toContain("performance_characteristics");
  });

  it("evaluates interview claim defensibility across all 6 criteria and reflects recorded facts", () => {
    const gdgEntry = entries.find((e) => e.id === "exp_gdg")!;
    const initialDefense = ClaimDefensibilityEngine.reviewVaultEntry(gdgEntry, entries);
    expect(initialDefense.length).toBe(2);
    expect(initialDefense[0].whatWasImplemented).toContain("Redis");
    expect(initialDefense[0].supportingEvidence.some((e) => e.includes("500+"))).toBe(true);

    // Attaching user-verified tradeoff + testing facts makes a bullet fully defensible
    const enrichedGdg: BankEntry = {
      ...gdgEntry,
      bullets: [
        {
          ...gdgEntry.bullets![0],
          facts: [
            {
              id: "bf_alt",
              userId: "u_phase2",
              bulletId: gdgEntry.bullets![0].id,
              factType: "defense_context",
              factKey: "alternatives_considered",
              valueText: "Evaluated DB-row SELECT FOR UPDATE; chose Redis NX TTL locks to protect PG pool slots.",
              verificationStatus: "user_verified",
              createdAt: "2026-12-01T00:00:00.000Z",
            },
            {
              id: "bf_test",
              userId: "u_phase2",
              bulletId: gdgEntry.bullets![0].id,
              factType: "test_evidence",
              factKey: "test_evidence",
              valueText: "Executed 500-worker concurrent script and verified 0 duplicate rows across PostgreSQL tables.",
              verificationStatus: "user_verified",
              createdAt: "2026-12-01T00:00:00.000Z",
            },
          ],
        },
      ],
    };
    const defended = ClaimDefensibilityEngine.reviewVaultEntry(enrichedGdg, entries);
    expect(defended[0].defensibilityStatus).toBe("defensible");
    expect(defended[0].alternativesConsidered).toContain("SELECT FOR UPDATE");
    expect(defended[0].howItWasTested).toContain("500-worker");
  });

  it("enforces calibrated ceilings on atsCompatibility, technicalSpecificity, and documents methodology", () => {
    const doc = buildDocForJdText(entries, REPRESENTATIVE_INTERNSHIP_BENCHMARK_JDS[0].jdText);
    const evaluation = ResumeQualityScorer.evaluate(doc, {
      jdAnalysis: JDAnalysisService.analyzeDeterministic(REPRESENTATIVE_INTERNSHIP_BENCHMARK_JDS[0].jdText),
      bankEntries: entries,
    });

    // ATS compatibility is never 10/10 automatically merely for selectable text
    expect(evaluation.dimensions.atsCompatibility.score).toBeLessThanOrEqual(9.0);
    expect(evaluation.dimensions.atsCompatibility.ceilingApplied).toBeTruthy();

    // Every dimension attaches concrete evidence strings & documented rubric rules
    expect(evaluation.methodology.scoringVersion).toBe("2.0");
    expect(evaluation.methodology.disclaimer).toContain("third-party commercial ATS");
    for (const dim of Object.values(evaluation.dimensions)) {
      expect(dim.evidence.length).toBeGreaterThan(0);
    }

    // Tech-stack laundry list bullets without depth must hit the technicalSpecificity <= 7.0 ceiling
    const laundryListDoc: ResumeDoc = {
      ...doc,
      projects: [
        {
          id: "p_list",
          name: "Cloud Suite",
          bullets: [
            {
              id: "pl1",
              text: "Built web app with React, Next.js, Node.js, PostgreSQL, Redis, Docker, FastAPI.",
              provenance: "bank",
              sourceBulletIds: ["pl1"],
              sourceFactIds: [],
              validatorStatus: "passed",
            },
          ],
        },
      ],
      experience: [],
    };
    const laundryEval = ResumeQualityScorer.evaluate(laundryListDoc);
    expect(laundryEval.dimensions.technicalSpecificity.score).toBeLessThanOrEqual(7.0);
  });

  it("fixes JSON-RPC 2.0 orphan wrapping & GitHub link collisions in PDF and DOCX exports", async () => {
    const doc = buildDocForJdText(entries, REPRESENTATIVE_INTERNSHIP_BENCHMARK_JDS[1].jdText);

    const sendPdf = generateResumePdfBlob(doc, { mode: "send" });
    const sendReport = await validatePdfExport(await sendPdf.arrayBuffer(), doc, { mode: "send" });
    expect(sendReport.passed).toBe(true);
    expect(sendReport.criticalIssues).toEqual([]);
    expect(sendReport.clippingOrOverflowIssues).toEqual([]);
    expect(sendReport.extractedText).toContain("JSON-RPC\u00A02.0".replace("\u00A0", " "));
    expect(sendReport.extractedText).not.toMatch(/JSON-RPC\s*\n\s*2\.0/);
    expect(sendReport.pageCount).toBe(1);

    const docxBlob = await DocxGenerator.generateDocxBlob(doc, { mode: "send" });
    const docxReport = await validateDocxExport(docxBlob, doc, { mode: "send" });
    expect(docxReport.passed).toBe(true);
    expect(docxReport.extractedText).toContain("JSON-RPC");
  }, 20_000);

  it("benchmarks Baseline vs Phase 2 resumes across all 4 external SWE internship JDs", () => {
    const baselineStub: ResumeDoc = {
      schemaVersion: 1,
      documentId: "base",
      versionId: "v0",
      profile: {
        name: "ABHISHEK JOSE",
        headline: "Third-year student\nhttps://github.com/Abhishek-Jose7",
        summary: "Third-year Computer Engineering student who likes building things that actually get used.",
        email: "abhishekjose780@gmail.com",
        links: [],
      },
      sections: [],
      template: { id: "dense-single-page", version: "1.0", theme: {} },
      page: { size: "A4", targetPages: 1 },
      metadata: { createdAt: "2026-12-01T00:00:00.000Z" },
      skills: [
        { name: "Python", category: "Languages" },
        { name: "HTML/CSS", category: "Languages" },
        { name: "Problem Solving", category: "Soft Skills & Collaboration" },
      ],
      experience: [],
      projects: [],
      education: [{ id: "ed1", institution: "FRCRCE", degree: "B.E.", startDate: "", endDate: "2028-05-28" }],
    };

    const baselineSuite = runBenchmarkSuite(
      {
        general_sde: baselineStub,
        backend_intern: baselineStub,
        fullstack_intern: baselineStub,
        aiml_intern: baselineStub,
      },
      entries
    );

    const phase2Docs = Object.fromEntries(
      REPRESENTATIVE_INTERNSHIP_BENCHMARK_JDS.map((spec) => [spec.id, buildDocForJdText(entries, spec.jdText)])
    ) as Record<(typeof REPRESENTATIVE_INTERNSHIP_BENCHMARK_JDS)[number]["id"], ResumeDoc>;

    const phase2Suite = runBenchmarkSuite(phase2Docs, entries);

    expect(phase2Suite.methodologyDisclaimer).toContain("Does not assert or guarantee compatibility with external commercial ATS products");
    expect(phase2Suite.averageRubricScore).toBeGreaterThan(baselineSuite.averageRubricScore + 25);
    expect(phase2Suite.averageRubricScore).toBeGreaterThanOrEqual(75);
    for (const sc of phase2Suite.scenarios) {
      expect(sc.rubric.factualIntegrity).toBe(10);
      expect(sc.weightedRubricScore).toBeGreaterThanOrEqual(74);
    }
  });
});
