import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { and, desc, eq } from "drizzle-orm";

const hoisted = vi.hoisted(() => ({
  userId: `test_p3_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
}));

vi.mock("@/lib/auth/clerk", async () => {
  const actual = await vi.importActual<typeof import("@/lib/auth/clerk")>("@/lib/auth/clerk");
  return {
    ...actual,
    getAuthenticatedUser: vi.fn(async () => ({
      userId: hoisted.userId,
      email: `${hoisted.userId}@example.com`,
      username: hoisted.userId,
      clerkSubject: `clerk_${hoisted.userId}`,
    })),
  };
});

import { db } from "@/lib/db/client";
import {
  achievementBullets,
  bankEntries,
  bulletFacts,
  jdAnalyses,
  jobs,
  quantificationInterviews,
  resumeDocuments,
  resumeVersions,
  sourceEvidence,
  sources,
  users,
} from "@/lib/db/schema";
import { EvidenceGapEngine } from "@/lib/intelligence/evidenceGapEngine";
import {
  classifyCollectedEvidence,
  filterSufficientResumeClaims,
  type CollectedEvidenceRecord,
} from "@/lib/intelligence/evidenceProvenance";
import {
  assessProjectEvaluationEvidence,
  type ProjectEvaluationEvidence,
} from "@/lib/intelligence/evaluationEvidence";
import { ClaimDefensibilityEngine } from "@/lib/intelligence/claimDefensibilityEngine";
import { EvidenceResumeIntegrator } from "@/lib/services/evidenceResumeIntegrator";
import { JDAnalysisService } from "@/lib/services/jdAnalysisService";
import { GET as evidenceGapsGET, POST as evidenceGapsPOST } from "@/app/api/v1/bank/evidence-gaps/route";
import type { BankEntry } from "@/types/bank";
import type { ResumeDoc } from "@/types/resume";

function buildTestResumeDoc(entryIds: {
  resumeId: string;
  expFrcrceId: string;
  expGdgId: string;
  projIdeosId: string;
  projHangoutId: string;
}): ResumeDoc {
  return {
    schemaVersion: 1,
    documentId: entryIds.resumeId,
    versionId: "ver_p3_initial",
    template: {
      id: "dense-single-page",
      version: "1.0",
      theme: {
        accentColor: "#1d4ed8",
        fontFamily: "Inter",
        baseFontSizePt: 10,
        spacingDensity: "compact",
      },
    },
    page: { size: "A4", targetPages: 1 },
    metadata: {
      createdAt: "2026-12-01T00:00:00.000Z",
      densityStyle: "concise",
    },
    profile: {
      name: "Abhishek Candidate",
      fullName: "Abhishek Candidate",
      headline: "Third-year Computer Engineering Student | Backend & Distributed Systems",
      summary:
        "Computer Engineering student who engineered backend infrastructure at FRCRCE, GDG CRCE, and ideOS.",
      email: "abhishek@example.com",
      location: "Mumbai, India",
      links: [],
    },
    sections: [],
    experience: [
      {
        id: entryIds.expFrcrceId,
        position: "Technical Intern",
        company: "FRCRCE",
        startDate: "2025-06",
        endDate: "2026-01",
        isCurrent: false,
        bullets: [
          {
            id: "blt_frcrce_resume_1",
            text: "Architected an approval workflow engine in FastAPI and PostgreSQL processing 500+ curriculum updates.",
            provenance: "bank",
            sourceBulletIds: ["blt_p3_frcrce_1"],
            sourceFactIds: [],
            validatorStatus: "passed",
          },
        ],
      },
      {
        id: entryIds.expGdgId,
        position: "Technical Lead",
        company: "GDG CRCE",
        startDate: "2024-09",
        endDate: "2026-02",
        isCurrent: true,
        bullets: [
          {
            id: "blt_gdg_resume_1",
            text: "Optimized hackathon team check-in API using Redis locks and PostgreSQL pooling under 500ms p95 latency.",
            provenance: "bank",
            sourceBulletIds: ["blt_p3_gdg_1"],
            sourceFactIds: [],
            validatorStatus: "passed",
          },
        ],
      },
    ],
    projects: [
      {
        id: entryIds.projIdeosId,
        name: "ideOS: Cross-IDE Development Continuity Layer",
        description: "TypeScript, MCP, SQLite",
        bullets: [
          {
            id: "blt_ideos_resume_1",
            text: "Built a vendor-neutral MCP server synchronizing project context across 13+ AI IDEs with SQLite WAL persistence.",
            provenance: "bank",
            sourceBulletIds: ["blt_p3_ideos_1"],
            sourceFactIds: [],
            validatorStatus: "passed",
          },
        ],
      },
      {
        id: entryIds.projHangoutId,
        name: "Hangout: Group Itinerary Planner",
        description: "Flutter, TypeScript, PostgreSQL",
        bullets: [
          {
            id: "blt_hangout_resume_1",
            text: "Engineered a constraint-based scheduling backend generating conflict-free multi-day itineraries for groups.",
            provenance: "bank",
            sourceBulletIds: ["blt_p3_hangout_1"],
            sourceFactIds: [],
            validatorStatus: "passed",
          },
        ],
      },
    ],
    education: [
      {
        id: "edu_p3",
        institution: "Fr. Conceicao Rodrigues College of Engineering",
        degree: "B.Tech in Computer Engineering",
        startDate: "2023-08",
        endDate: "2027-05",
      },
    ],
    skills: [
      { name: "TypeScript", category: "Programming Languages" },
      { name: "Python", category: "Programming Languages" },
      { name: "SQL", category: "Programming Languages" },
      { name: "FastAPI", category: "Backend Development" },
      { name: "PostgreSQL", category: "Databases" },
      { name: "Redis", category: "Databases" },
      { name: "SQLite", category: "Databases" },
    ],
  };
}

describe("Phase 3: Interactive Engineering Evidence Repository, Provenance & Integration", () => {
  const testUserId = hoisted.userId;
  const entryIds = {
    expFrcrceId: `ent_${testUserId}_frcrce`,
    expGdgId: `ent_${testUserId}_gdg`,
    expGdscId: `ent_${testUserId}_gdsc`,
    projIdeosId: `ent_${testUserId}_ideos`,
    projHangoutId: `ent_${testUserId}_hangout`,
    projNyaayaId: `ent_${testUserId}_nyaaya`,
  };
  const jobId = `job_${testUserId}_backend`;
  const resumeId = `res_${testUserId}_backend`;
  const initialVersionId = `ver_${testUserId}_v1`;

  beforeAll(async () => {
    await db.insert(users).values({
      id: testUserId,
      clerkSubject: `clerk_${testUserId}`,
      username: `u_${testUserId}`.slice(0, 32),
      email: `${testUserId}@example.com`,
    });

    await db.insert(bankEntries).values([
      {
        id: entryIds.expFrcrceId,
        userId: testUserId,
        entryType: "experience",
        title: "Technical Intern",
        organization: "FRCRCE",
        descriptionContext: "Built curriculum approval workflow engine using FastAPI and PostgreSQL.",
        visibility: "resume",
        verificationStatus: "user_verified",
        sortOrder: 0,
      },
      {
        id: entryIds.expGdgId,
        userId: testUserId,
        entryType: "experience",
        title: "Technical Lead",
        organization: "GDG CRCE",
        descriptionContext: "Bit n Build hackathon registration & leaderboard infrastructure with Redis & PostgreSQL.",
        visibility: "resume",
        verificationStatus: "user_verified",
        sortOrder: 1,
      },
      {
        id: entryIds.expGdscId,
        userId: testUserId,
        entryType: "experience",
        title: "Technical Associate",
        organization: "GDSC CRCE",
        descriptionContext: "Organised campus developer workshops and hackathon event coordination.",
        visibility: "resume",
        verificationStatus: "user_verified",
        sortOrder: 2,
      },
      {
        id: entryIds.projIdeosId,
        userId: testUserId,
        entryType: "project",
        title: "ideOS: Cross-IDE Development Continuity Layer",
        descriptionContext: "Vendor-neutral MCP stdio server synchronizing project state across 13+ AI IDEs with SQLite.",
        visibility: "resume",
        verificationStatus: "user_verified",
        sortOrder: 0,
      },
      {
        id: entryIds.projHangoutId,
        userId: testUserId,
        entryType: "project",
        title: "Hangout: Group Itinerary Planner",
        descriptionContext: "Collaborative mobile trip planner with PostgreSQL persistence.",
        visibility: "resume",
        verificationStatus: "user_verified",
        sortOrder: 1,
      },
      {
        id: entryIds.projNyaayaId,
        userId: testUserId,
        entryType: "project",
        title: "Nyaaya AI: Legal Awareness Platform",
        descriptionContext: "Multilingual civic QA pipeline using pgvector and LLM generation.",
        visibility: "resume",
        verificationStatus: "user_verified",
        sortOrder: 2,
      },
    ]);

    await db.insert(achievementBullets).values([
      {
        id: `blt_${testUserId}_frcrce_1`,
        userId: testUserId,
        entryId: entryIds.expFrcrceId,
        text: "Architected multi-stage syllabus approval API with FastAPI and PostgreSQL serving 500+ curriculum updates.",
        visibility: "resume",
        verificationStatus: "user_verified",
      },
      {
        id: `blt_${testUserId}_gdg_1`,
        userId: testUserId,
        entryId: entryIds.expGdgId,
        text: "Built Bit n Build hackathon infrastructure with Redis distributed locks supporting 500+ concurrent participants.",
        visibility: "resume",
        verificationStatus: "user_verified",
      },
      {
        id: `blt_${testUserId}_gdg_coord`,
        userId: testUserId,
        entryId: entryIds.expGdgId,
        text: "Organised Bit n Build hackathon registration ops for 300+ student teams across 24 hours.",
        visibility: "resume",
        verificationStatus: "user_verified",
      },
      {
        id: `blt_${testUserId}_gdsc_1`,
        userId: testUserId,
        entryId: entryIds.expGdscId,
        text: "Coordinated Bit n Build campus developer logistics and Redis workshop infrastructure with 400+ attendees.",
        visibility: "resume",
        verificationStatus: "user_verified",
      },
      {
        id: `blt_${testUserId}_ideos_1`,
        userId: testUserId,
        entryId: entryIds.projIdeosId,
        text: "Developed an MCP server syncing coding decisions across 13+ AI IDEs with SQLite persistence.",
        visibility: "resume",
        verificationStatus: "user_verified",
      },
      {
        id: `blt_${testUserId}_hangout_1`,
        userId: testUserId,
        entryId: entryIds.projHangoutId,
        text: "Implemented schedule conflict resolution and dark-mode CSS button animations in Flutter & PostgreSQL.",
        visibility: "resume",
        verificationStatus: "user_verified",
      },
      {
        id: `blt_${testUserId}_nyaaya_1`,
        userId: testUserId,
        entryId: entryIds.projNyaayaId,
        text: "Built a legal QA assistant retrieving statutory passages using pgvector embeddings.",
        visibility: "resume",
        verificationStatus: "user_verified",
      },
    ]);

    const rawJd =
      "Backend Software Engineer Intern — Build low-latency REST APIs, database schemas, WAL/ACID persistence, indexing, connection pooling, Redis concurrency locks, failure retry pipelines, and automated integration tests using TypeScript, FastAPI, PostgreSQL, or SQLite.";
    const parsedJd = JDAnalysisService.analyzeDeterministic(rawJd);

    await db.insert(jobs).values({
      id: jobId,
      userId: testUserId,
      title: "Backend Software Engineer Intern",
      company: "Acme Systems",
      rawText: rawJd,
      contentHash: `hash_${testUserId}`,
    });

    await db.insert(jdAnalyses).values({
      id: `jda_${testUserId}`,
      userId: testUserId,
      jobId,
      analysisJson: parsedJd as any,
      confidence: 0.9,
      promptVersion: "det-v1",
    });

    const docV1 = buildTestResumeDoc({
      resumeId,
      expFrcrceId: entryIds.expFrcrceId,
      expGdgId: entryIds.expGdgId,
      projIdeosId: entryIds.projIdeosId,
      projHangoutId: entryIds.projHangoutId,
    });

    await db.insert(resumeDocuments).values({
      id: resumeId,
      userId: testUserId,
      title: "Backend SWE Intern — Acme Systems",
      jobId,
    });

    await db.insert(resumeVersions).values({
      id: initialVersionId,
      userId: testUserId,
      resumeDocumentId: resumeId,
      versionNumber: 1,
      versionKind: "initial_draft",
      resumeDocJson: docV1 as any,
      contentHash: `v1hash_${testUserId}`,
      templateId: "dense-single-page",
      templateVersion: "1.0",
      themeJson: {},
      pageSize: "A4",
      targetPages: 1,
      createdBy: "test-setup",
    });
  });

  afterAll(async () => {
    await db.delete(users).where(eq(users.id, testUserId));
  });

  it("1-2. generates adaptive interviewer follow-ups tailored to user response (ideOS manual IDE testing -> MCP operations)", () => {
    const ideosFollowUp = EvidenceGapEngine.generateFollowUpQuestion({
      entryTitle: "ideOS",
      initialQuestion: "How did you validate ideOS compatibility across 13+ AI IDEs?",
      previousResponse: "I manually tested it with different IDEs.",
      category: "testing_evaluation",
      responseMode: "detailed",
    });

    expect(ideosFollowUp.followUpNeeded).toBe(true);
    expect(ideosFollowUp.sufficiency).toBe("needs_clarification");
    expect(ideosFollowUp.followUpQuestion).toMatch(/MCP operations/i);
    expect(ideosFollowUp.followUpQuestion).toMatch(/initialization/i);
    expect(ideosFollowUp.followUpQuestion).toMatch(/tool discovery/i);
    expect(ideosFollowUp.followUpQuestion).toMatch(/transport handling/i);
    expect(ideosFollowUp.followUpQuestion).toMatch(/response formats/i);

    const cacheFollowUp = EvidenceGapEngine.generateFollowUpQuestion({
      entryTitle: "GDG CRCE",
      initialQuestion: "What DB or caching strategy did GDG use?",
      previousResponse: "Used Redis caching in front of Postgres.",
      category: "database_architecture",
      responseMode: "short",
    });
    expect(cacheFollowUp.followUpNeeded).toBe(true);
    expect(cacheFollowUp.followUpQuestion).toMatch(/invalidation|cache misses/i);

    const richAnswer = EvidenceGapEngine.generateFollowUpQuestion({
      entryTitle: "ideOS",
      initialQuestion: "How was concurrency handled in SQLite?",
      previousResponse:
        "Configured SQLite WAL mode with bounded busy_timeout retries and serialized transaction scopes so parallel MCP tool writes never lock or corrupt index rows.",
      category: "concurrency_consistency",
      responseMode: "detailed",
    });
    expect(richAnswer.followUpNeeded).toBe(false);
    expect(richAnswer.sufficiency).toBe("sufficient");
  });

  it("3. handles unknown, not_applicable, and skip response modes honestly without fabricating metrics", () => {
    const unknownFollowUp = EvidenceGapEngine.generateFollowUpQuestion({
      entryTitle: "Hangout",
      initialQuestion: "What peak p99 latency did Hangout reach under load?",
      previousResponse: "",
      category: "performance_characteristics",
      responseMode: "unknown",
    });
    expect(unknownFollowUp.followUpNeeded).toBe(false);
    expect(unknownFollowUp.sufficiency).toBe("deferred");

    const naFollowUp = EvidenceGapEngine.generateFollowUpQuestion({
      entryTitle: "GDSC CRCE",
      initialQuestion: "What RAG chunking metric did GDSC ops use?",
      previousResponse: "Event coordination had no ML pipeline",
      category: "retrieval_evaluation",
      responseMode: "not_applicable",
    });
    expect(naFollowUp.followUpNeeded).toBe(false);
    expect(naFollowUp.sufficiency).toBe("not_applicable");

    const skipFollowUp = EvidenceGapEngine.generateFollowUpQuestion({
      entryTitle: "Hangout",
      initialQuestion: "What CI workflow existed?",
      previousResponse: "",
      category: "deployment_ops",
      responseMode: "skip",
    });
    expect(skipFollowUp.followUpNeeded).toBe(false);
    expect(skipFollowUp.sufficiency).toBe("skipped");

    const classifiedUnknown = classifyCollectedEvidence({
      answerText: "unknown",
      responseMode: "unknown",
    });
    expect(classifiedUnknown.verificationStatus).toBe("deferred");
    expect(classifiedUnknown.generatedClaims.length).toBe(0);
  });

  it("4. enforces strict evidence provenance gating so inferred or unverified claims never enter resumes", () => {
    const inferred = classifyCollectedEvidence({
      answerText: "Assumed Redis cluster scaled to 50,000 req/s automatically.",
      responseMode: "detailed",
      isInferred: true,
    });
    expect(inferred.sourceClassification).toBe("inferred_information");
    expect(inferred.verificationStatus).toBe("unverified");
    expect(inferred.generatedClaims[0].sufficientForResume).toBe(false);

    const vagueShort = classifyCollectedEvidence({
      answerText: "yes worked",
      responseMode: "short",
    });
    expect(vagueShort.sourceClassification).toBe("unverified_claim");
    expect(vagueShort.verificationStatus).toBe("unverified");

    const confirmed = classifyCollectedEvidence({
      answerText: "Implemented SQLite WAL write queues and composite (repo_id, created_at) indexing for fast lookups.",
      responseMode: "detailed",
    });
    expect(confirmed.sourceClassification).toBe("user_confirmed_implementation");
    expect(confirmed.verificationStatus).toBe("user_verified");
    expect(confirmed.generatedClaims[0].sufficientForResume).toBe(true);

    const fakeRecords: CollectedEvidenceRecord[] = [
      {
        id: "rec_inf",
        entryId: entryIds.projIdeosId,
        entryTitle: "ideOS",
        category: "performance_characteristics",
        originalResponse: "Assumed 50k RPS",
        responseMode: "detailed",
        recordedAt: new Date().toISOString(),
        associatedBulletIds: [],
        verificationStatus: inferred.verificationStatus,
        sourceClassification: inferred.sourceClassification,
        generatedClaims: inferred.generatedClaims,
      },
      {
        id: "rec_ok",
        entryId: entryIds.projIdeosId,
        entryTitle: "ideOS",
        category: "database_architecture",
        originalResponse: "SQLite WAL + composite index",
        responseMode: "detailed",
        recordedAt: new Date().toISOString(),
        associatedBulletIds: [],
        verificationStatus: confirmed.verificationStatus,
        sourceClassification: confirmed.sourceClassification,
        generatedClaims: confirmed.generatedClaims,
      },
    ];

    const filtered = filterSufficientResumeClaims(fakeRecords);
    expect(filtered.map((r) => r.id)).toEqual(["rec_ok"]);
  });

  it("5. avoids duplicate questions across Career Vault and reuses shared cross-entry context", () => {
    const sampleEntry: BankEntry = {
      id: "e_dup_1",
      userId: "u1",
      entryType: "experience",
      title: "Technical Lead",
      organization: "GDG CRCE",
      descriptionContext: "Built Bit n Build registration system using Redis and PostgreSQL.",
      isCurrent: false,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      bullets: [],
    };
    const siblingEntry: BankEntry = {
      id: "e_dup_2",
      userId: "u1",
      entryType: "experience",
      title: "Technical Associate",
      organization: "GDSC CRCE",
      descriptionContext: "Assisted Bit n Build infrastructure testing and attendee check-in.",
      isCurrent: false,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 1,
      rowVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      facts: [
        {
          id: "f_shared",
          userId: "u1",
          entryId: "e_dup_2",
          factType: "architecture_decision",
          factKey: "redis_strategy",
          valueText: "Shared Bit n Build check-in architecture with Redis lock timeouts",
          verificationStatus: "user_verified",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      bullets: [],
    };

    const reportWithoutSaved = EvidenceGapEngine.auditEntry(sampleEntry, 6, {
      allEntries: [sampleEntry, siblingEntry],
      savedInterviews: [],
    });
    expect(reportWithoutSaved.sharedVaultReferences.length).toBeGreaterThan(0);

    // Mark architecture_design and database_architecture already answered -> must NOT re-ask them!
    const reportWithSaved = EvidenceGapEngine.auditEntry(sampleEntry, 6, {
      allEntries: [sampleEntry, siblingEntry],
      savedInterviews: [
        {
          id: "qi_1",
          userId: "u1",
          entryId: sampleEntry.id,
          questionKey: "architecture_design:detailed",
          promptQuestion: "Why architecture?",
          userResponse: "Redis + PG pool",
          isVerified: true,
          status: "answered",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
        {
          id: "qi_2",
          userId: "u1",
          entryId: sampleEntry.id,
          questionKey: "database_architecture:not_applicable",
          promptQuestion: "DB schema?",
          userResponse: "",
          isVerified: false,
          status: "dismissed",
          createdAt: "2026-01-01T00:00:00.000Z",
        },
      ],
    });

    expect(reportWithSaved.resolvedCategories).toContain("architecture_design");
    expect(reportWithSaved.deferredCategories).toContain("database_architecture");
    expect(reportWithSaved.targetedQuestions.some((q) => q.category === "architecture_design")).toBe(false);
    expect(reportWithSaved.targetedQuestions.some((q) => q.category === "database_architecture")).toBe(false);
  });

  it("6. evaluates context-aware Claim Defensibility without forcing irrelevant criteria on coordination tasks", () => {
    const coordinationEntry: BankEntry = {
      id: "e_coord",
      userId: "u1",
      entryType: "experience",
      title: "Event Lead",
      organization: "GDG",
      isCurrent: false,
      visibility: "resume",
      verificationStatus: "user_verified",
      sortOrder: 0,
      rowVersion: 1,
      createdAt: "2026-01-01T00:00:00.000Z",
      updatedAt: "2026-01-01T00:00:00.000Z",
      bullets: [
        {
          id: "b_coord",
          userId: "u1",
          entryId: "e_coord",
          text: "Organised Bit n Build registration operations for 300+ teams across 24 hours.",
          visibility: "resume",
          verificationStatus: "user_verified",
          usagePolicy: "eligible",
          sortOrder: 0,
          rowVersion: 1,
          createdAt: "2026-01-01T00:00:00.000Z",
          updatedAt: "2026-01-01T00:00:00.000Z",
          facts: [
            {
              id: "f_prob",
              userId: "u1",
              bulletId: "b_coord",
              factType: "defense_context",
              factKey: "problem_solved",
              valueText: "Prevented check-in bottlenecks for 300+ arrival teams across 3 parallel desks.",
              verificationStatus: "user_verified",
              createdAt: "2026-01-01T00:00:00.000Z",
            },
          ],
        },
      ],
    };

    const [coordDefense] = ClaimDefensibilityEngine.reviewVaultEntry(coordinationEntry);
    expect(coordDefense.claimArchetype).toBe("coordination_leadership");
    expect(coordDefense.applicableCriteria).toEqual(["problem_solved", "source_evidence"]);
    expect(coordDefense.defensibilityStatus).toBe("defensible");
  });

  it("7. validates ProjectEvaluationEvidence qualitatively and flags deployment-without-testing confusion", () => {
    const qualitativeEval: ProjectEvaluationEvidence = {
      entryId: entryIds.projIdeosId,
      testMethodology: "Manual MCP stdio regression checks across local IDE hosts",
      testCases: ["initialize handshake", "tools/list schema response", "malformed JSON-RPC error boundary"],
      observedFailures: ["Cursor required strict LF line delimiter on stdio shutdown"],
      limitations: "Manual local validation on Windows; automated CI matrix not yet added",
      isProductionDeployment: false,
      verificationStatus: "user_verified",
    };
    const qualAssessment = assessProjectEvaluationEvidence(qualitativeEval);
    expect(qualAssessment.hasEvaluationEvidence).toBe(true);
    expect(qualAssessment.hasQualitativeDepth).toBe(true);
    expect(qualAssessment.hasQuantitativeMetrics).toBe(false);
    expect(qualAssessment.confusesTestingWithDeployment).toBe(false);

    const deploymentOnlyRecord: ProjectEvaluationEvidence = {
      entryId: entryIds.projNyaayaId,
      testMethodology: "Hosted live on Vercel public URL",
      testCases: [],
      observedFailures: [],
      isProductionDeployment: true,
      verificationStatus: "user_verified",
    };
    const deployAssessment = assessProjectEvaluationEvidence(deploymentOnlyRecord);
    expect(deployAssessment.confusesTestingWithDeployment).toBe(true);
    expect(deployAssessment.hasEvaluationEvidence).toBe(false);
  });

  it("8-9. executes full Postgres API persistence (multi-turn, evaluation evidence, defense note, selective regeneration + version preservation)", async () => {
    // A. Initial GET should audit all user entries cleanly
    const initialGetRes = await evidenceGapsGET(
      new NextRequest("http://localhost/api/v1/bank/evidence-gaps")
    );
    expect(initialGetRes.status).toBe(200);
    const initialGetJson = await initialGetRes.json();
    expect(initialGetJson.entryDashboardCards.length).toBeGreaterThanOrEqual(4);

    // B. Multi-turn Answer Gap on ideOS (Turn 1 manual IDE testing -> receives adaptive MCP follow-up)
    const turn1Res = await evidenceGapsPOST(
      new NextRequest("http://localhost/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "answer_gap",
          entryId: entryIds.projIdeosId,
          category: "testing_evaluation",
          promptQuestion: "How did you validate ideOS compatibility across 13+ AI IDEs?",
          responseMode: "detailed",
          answerText: "I manually tested it with different IDEs.",
        }),
      })
    );
    expect(turn1Res.status).toBe(201);
    const turn1Data = await turn1Res.json();
    expect(turn1Data.followUp.followUpNeeded).toBe(true);
    expect(turn1Data.followUp.followUpQuestion).toMatch(/MCP operations/i);

    // Turn 2: supply concrete SQLite WAL + MCP initialization/transport verification detail
    const turn2Res = await evidenceGapsPOST(
      new NextRequest("http://localhost/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "answer_gap",
          entryId: entryIds.projIdeosId,
          category: "database_architecture",
          promptQuestion: "What database schema, indexing, and SQLite persistence decisions did you implement?",
          responseMode: "detailed",
          answerText:
            "Configured SQLite WAL mode with composite (repo_id, created_at) indexing and parameterized Drizzle-style transaction guards across MCP initialize, tools/list, and transport stdio boundaries.",
          followUpQuestionAsked: turn1Data.followUp.followUpQuestion,
          followUpResponse:
            "Tested identical initialize, tool discovery, and transport framing across VS Code, Cursor, Claude Code, and Windsurf configs; caught differing initialize timeout handling.",
        }),
      })
    );
    expect(turn2Res.status).toBe(201);
    const turn2Data = await turn2Res.json();
    expect(turn2Data.classification.sourceClassification).toBe("user_confirmed_implementation");
    expect(turn2Data.classification.verificationStatus).toBe("user_verified");

    // C. Save non-relevant UI answer on Hangout + unknown answer on FRCRCE -> verifies anti-score-inflation & relevance exclusion!
    await evidenceGapsPOST(
      new NextRequest("http://localhost/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "answer_gap",
          entryId: entryIds.projHangoutId,
          category: "architecture_design",
          promptQuestion: "UI spacing decisions",
          responseMode: "detailed",
          answerText: "Styled pastel button styling and CSS padding layout gradients on settings page.",
        }),
      })
    );
    await evidenceGapsPOST(
      new NextRequest("http://localhost/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "answer_gap",
          entryId: entryIds.expFrcrceId,
          category: "performance_characteristics",
          promptQuestion: "Peak FRCRCE p99 latency?",
          responseMode: "unknown",
          answerText: "",
        }),
      })
    );

    // D. Save Project Evaluation Evidence on ideOS (qualitative methodology + testCases + observedFailures)
    const evalRes = await evidenceGapsPOST(
      new NextRequest("http://localhost/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_evaluation_evidence",
          entryId: entryIds.projIdeosId,
          testMethodology: "Manual MCP stdio test harness across IDE clients + SQLite WAL crash recovery checks",
          testCases: ["MCP initialize handshake", "tools/list schema response", "WAL lock contention retry"],
          observedFailures: ["Strict newline framing variation across Windows stdio IDE hosts"],
          limitations: "Verified locally across installed IDE profiles",
          isProductionDeployment: false,
        }),
      })
    );
    expect(evalRes.status).toBe(201);

    // E. Save Defense Note on FRCRCE bullet
    const defenseRes = await evidenceGapsPOST(
      new NextRequest("http://localhost/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_defense_note",
          entryId: entryIds.expFrcrceId,
          bulletId: `blt_${testUserId}_frcrce_1`,
          factType: "architecture_decision",
          factKey: "approach_rationale",
          answerText: "Chose PostgreSQL transactional state machine so partial multi-faculty syllabus approvals never commit inconsistently.",
        }),
      })
    );
    expect(defenseRes.status).toBe(201);

    // F. Regenerate resume with verified evidence via API
    const regenRes = await evidenceGapsPOST(
      new NextRequest("http://localhost/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "regenerate_resume_with_evidence",
          resumeId,
        }),
      })
    );
    expect(regenRes.status).toBe(200);
    const regenData = await regenRes.json();

    // Prior v1 preserved + new v2 linked via parentVersionId
    expect(regenData.versionNumber).toBe(2);
    expect(regenData.previousVersionId).toBe(initialVersionId);
    const versions = await db
      .select()
      .from(resumeVersions)
      .where(and(eq(resumeVersions.userId, testUserId), eq(resumeVersions.resumeDocumentId, resumeId)))
      .orderBy(desc(resumeVersions.versionNumber));
    expect(versions.length).toBe(2);
    expect(versions[0].versionNumber).toBe(2);
    expect(versions[0].parentVersionId).toBe(initialVersionId);
    expect(versions[1].id).toBe(initialVersionId);

    // Verified Backend-relevant evidence integrated + attributed, while CSS/unknown excluded!
    expect(regenData.changesFromNewEvidence.length).toBeGreaterThan(0);
    expect(
      regenData.changesFromNewEvidence.some((c: any) =>
        /SQLite WAL|composite|initialize|tool discovery/i.test(c.afterText)
      )
    ).toBe(true);
    expect(
      regenData.omittedEvidence.some((o: any) =>
        /unknown|deferred|not relevant/i.test(o.reason)
      )
    ).toBe(true);

    // Confirm unknown + irrelevant answers do NOT artificially inflate quality score in pure unit check
    const baseDoc = buildTestResumeDoc({
      resumeId,
      expFrcrceId: entryIds.expFrcrceId,
      expGdgId: entryIds.expGdgId,
      projIdeosId: entryIds.projIdeosId,
      projHangoutId: entryIds.projHangoutId,
    });
    const fakeOnlyRecords: CollectedEvidenceRecord[] = [
      {
        id: "r_skip",
        entryId: entryIds.expFrcrceId,
        entryTitle: "FRCRCE",
        category: "performance_characteristics",
        originalResponse: "",
        responseMode: "unknown",
        recordedAt: new Date().toISOString(),
        associatedBulletIds: [],
        verificationStatus: "deferred",
        sourceClassification: "unverified_claim",
        generatedClaims: [],
      },
      {
        id: "r_css",
        entryId: entryIds.projHangoutId,
        entryTitle: "Hangout",
        category: "architecture_design",
        originalResponse: "Styled pastel button styling and CSS layout gradients.",
        responseMode: "detailed",
        recordedAt: new Date().toISOString(),
        associatedBulletIds: [],
        verificationStatus: "user_verified",
        sourceClassification: "user_confirmed_implementation",
        generatedClaims: [
          {
            claimText: "Styled pastel button styling and CSS layout gradients.",
            sufficientForResume: true,
            reason: "ui",
          },
        ],
      },
    ];
    const noInflationResult = EvidenceResumeIntegrator.integrateEvidenceIntoResume({
      currentDoc: baseDoc,
      jdAnalysis: JDAnalysisService.analyzeDeterministic(
        "Backend Software Engineer Intern — PostgreSQL, SQLite, Redis, APIs"
      ),
      vaultEntries: [],
      collectedRecords: fakeOnlyRecords,
    });
    expect(noInflationResult.changesFromNewEvidence.length).toBe(0);
    expect(noInflationResult.afterQuality.overallScore).toBe(noInflationResult.beforeQuality.overallScore);

    // Verify GET after multi-turn reflects persisted records and removes resolved/deferred categories
    const afterGetRes = await evidenceGapsGET(
      new NextRequest("http://localhost/api/v1/bank/evidence-gaps")
    );
    const afterGetJson = await afterGetRes.json();
    const ideosCard = afterGetJson.entryDashboardCards.find(
      (c: any) => c.entryId === entryIds.projIdeosId
    );
    expect(ideosCard.evaluationEvidence).not.toBeNull();
    expect(ideosCard.evaluationAssessment.hasQualitativeDepth).toBe(true);
    expect(ideosCard.resolvedDimensions).toContain("testing_evaluation");
    expect(ideosCard.resolvedDimensions).toContain("database_architecture");

    // Verify DB records directly in quantificationInterviews & bulletFacts & sources
    const savedIntervs = await db
      .select()
      .from(quantificationInterviews)
      .where(eq(quantificationInterviews.userId, testUserId));
    expect(savedIntervs.length).toBeGreaterThanOrEqual(4);
    const savedSources = await db.select().from(sources).where(eq(sources.userId, testUserId));
    expect(savedSources.length).toBeGreaterThanOrEqual(4);
    const savedFacts = await db.select().from(bulletFacts).where(eq(bulletFacts.userId, testUserId));
    expect(savedFacts.some((f) => f.factType === "evaluation_evidence")).toBe(true);
  });
});
