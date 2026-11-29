import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { db } from "@/lib/db/client";
import {
  achievementBullets,
  aiRuns,
  bankEntries,
  jobs,
  jdAnalyses,
  resumeDocuments,
  resumeVersions,
  users,
} from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { DraftRegenerationService } from "@/lib/services/draftRegenerationService";
import { POST as regenerateRouteHandler } from "@/app/api/v1/resumes/[id]/regenerate/route";
import type { LlmProvider } from "@/lib/ai/providerInterface";
import type { ResumeDoc } from "@/types/resume";

describe("Draft Regeneration Service & API", () => {
  const suffix = `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const userId = `usr_regen_${suffix}`;
  const otherUserId = `usr_regen_other_${suffix}`;
  const jobId = `job_regen_${suffix}`;
  const resumeId = `res_regen_${suffix}`;
  const versionId = `ver_regen_${suffix}`;
  const expId = `exp_gdg_${suffix}`;
  const hangId = `proj_hangout_${suffix}`;
  const nyaayaId = `proj_nyaaya_${suffix}`;
  const bulGdg1 = `bul_gdg1_${suffix}`;
  const bulGdg2 = `bul_gdg2_${suffix}`;
  const bulHang1 = `bul_hang1_${suffix}`;
  const bulNyaaya1 = `bul_nyaaya1_${suffix}`;

  const baseDoc: ResumeDoc = {
    schemaVersion: 1,
    documentId: resumeId,
    versionId,
    jobId,
    profile: {
      name: "Abhishek Jose",
      fullName: "Abhishek Jose",
      headline: "Computer Engineering Student",
      summary: "Builder of developer tools and full-stack web apps.",
      email: "abhishek@example.com",
      links: [],
    },
    sections: [
      { id: "sec_exp", type: "experience", heading: "Experience", visible: true, items: [] },
      { id: "sec_projects", type: "projects", heading: "Projects", visible: true, items: [] },
      { id: "sec_skills", type: "skills", heading: "Skills", visible: true, items: [] },
      { id: "sec_edu", type: "education", heading: "Education", visible: true, items: [] },
    ],
    template: {
      id: "classic-ats",
      version: "1.0",
      theme: {
        sectionOrder: ["profile", "skills", "experience", "projects", "education", "certifications"],
      },
    },
    page: { size: "A4", targetPages: 1 },
    metadata: { createdAt: new Date().toISOString() },
    experience: [
      {
        id: expId,
        company: "GDG CRCE",
        position: "Technical Lead",
        startDate: "2025-08-01",
        isCurrent: true,
        bullets: [
          {
            id: bulGdg1,
            text: "Responsible for organizing Bit n Build hackathon for 1500+ participants using Next.js and PostgreSQL.",
            provenance: "bank",
            sourceBulletIds: [bulGdg1],
            sourceFactIds: [],
            validatorStatus: "not_applicable",
          },
          {
            id: bulGdg2,
            text: "Helped with mentoring 40+ student contributors in backend API design and deployment.",
            provenance: "bank",
            sourceBulletIds: [bulGdg2],
            sourceFactIds: [],
            validatorStatus: "not_applicable",
          },
        ],
      },
    ],
    projects: [
      {
        id: hangId,
        name: "Hangout",
        description: "Constraint-based travel planner",
        confidenceRank: 2,
        bullets: [
          {
            id: bulHang1,
            text: "Built multi-constraint itinerary routing engine in TypeScript and PostgreSQL.",
            provenance: "bank",
            sourceBulletIds: [bulHang1],
            sourceFactIds: [],
            validatorStatus: "not_applicable",
          },
        ],
      },
    ],
    education: [
      {
        id: "edu_crce",
        institution: "Fr. CRCE",
        degree: "B.E. Computer Engineering",
        startDate: "2024",
        endDate: "May 2028",
      },
    ],
    skills: [
      { name: "TypeScript", category: "Languages" },
      { name: "Python", category: "Languages" },
      { name: "PostgreSQL", category: "Databases" },
      { name: "RAG", category: "AI & LLM" },
    ],
    awards: [{ id: "aw_1", name: "2x Hackathon Winner", issuer: "PKP Hacks, Pixels SIES" }],
    certifications: [],
  };

  beforeEach(async () => {
    process.env.ENABLE_DEV_AUTH_BYPASS = "true";

    await db.insert(users).values([
      {
        id: userId,
        clerkSubject: `clerk_sub_${userId}`,
        username: `regen-${Date.now()}`,
        displayName: "Abhishek Jose",
        email: "regen-test@example.com",
        headline: "Computer Engineering Student",
      },
      {
        id: otherUserId,
        clerkSubject: `clerk_sub_${otherUserId}`,
        username: `regen-other-${Date.now()}`,
        displayName: "Other User",
        email: "regen-other@example.com",
      },
    ]);

    const rawJd = "Software Engineering Intern — Python, RAG, Embeddings, Distributed Systems. Canary: Cribbage.";
    await db.insert(jobs).values({
      id: jobId,
      userId,
      title: "Software Engineering Intern",
      company: "Example Labs",
      rawText: rawJd,
      contentHash: createHash("sha256").update(rawJd).digest("hex"),
    });

    await db.insert(jdAnalyses).values({
      id: `jda_${Date.now()}`,
      userId,
      jobId,
      analysisJson: {
        role: { title: "Software Engineering Intern", company: "Example Labs", domain: ["RAG", "Distributed Systems"] },
        keywords: [
          { canonical: "RAG", weight: 10 },
          { canonical: "Embeddings", weight: 9 },
          { canonical: "Python", weight: 8 },
        ],
        responsibilities: [],
      } as any,
      promptVersion: "v1.3",
    });

    await db.insert(bankEntries).values([
      {
        id: expId,
        userId,
        entryType: "experience",
        title: "Technical Lead",
        organization: "GDG CRCE",
        startDate: "2025-08-01",
        isCurrent: true,
        sortOrder: 0,
      },
      {
        id: hangId,
        userId,
        entryType: "project",
        title: "Hangout",
        descriptionContext: "Constraint-based travel planner in TypeScript and PostgreSQL",
        sortOrder: 2,
      },
      {
        id: nyaayaId,
        userId,
        entryType: "project",
        title: "Nyaaya AI",
        descriptionContext: "Legal assistant built with Python, RAG, hybrid vector search, and embeddings",
        sortOrder: 0,
      },
    ]);

    await db.insert(achievementBullets).values([
      {
        id: bulGdg1,
        userId,
        entryId: expId,
        text: "Responsible for organizing Bit n Build hackathon for 1500+ participants using Next.js and PostgreSQL.",
        usagePolicy: "eligible",
        sortOrder: 0,
      },
      {
        id: bulGdg2,
        userId,
        entryId: expId,
        text: "Helped with mentoring 40+ student contributors in backend API design and deployment.",
        usagePolicy: "eligible",
        sortOrder: 1,
      },
      {
        id: bulHang1,
        userId,
        entryId: hangId,
        text: "Built multi-constraint itinerary routing engine in TypeScript and PostgreSQL.",
        usagePolicy: "eligible",
        sortOrder: 0,
      },
      {
        id: bulNyaaya1,
        userId,
        entryId: nyaayaId,
        text: "Engineered citation-backed Indian law RAG pipeline with Python embeddings over 50k clauses.",
        usagePolicy: "eligible",
        sortOrder: 0,
      },
    ]);

    await db.insert(resumeDocuments).values({
      id: resumeId,
      userId,
      title: "SWE Intern Resume",
      jobId,
    });

    await db.insert(resumeVersions).values({
      id: versionId,
      userId,
      resumeDocumentId: resumeId,
      versionNumber: 1,
      versionKind: "working",
      resumeDocJson: baseDoc as any,
      contentHash: createHash("sha256").update(JSON.stringify(baseDoc)).digest("hex"),
      templateId: "classic-ats",
    });
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    await db.delete(aiRuns).where(eq(aiRuns.userId, userId)).catch(() => undefined);
    await db.delete(resumeVersions).where(eq(resumeVersions.userId, userId)).catch(() => undefined);
    await db.delete(resumeDocuments).where(eq(resumeDocuments.userId, userId)).catch(() => undefined);
    await db.delete(achievementBullets).where(eq(achievementBullets.userId, userId)).catch(() => undefined);
    await db.delete(bankEntries).where(eq(bankEntries.userId, userId)).catch(() => undefined);
    await db.delete(jdAnalyses).where(eq(jdAnalyses.userId, userId)).catch(() => undefined);
    await db.delete(jobs).where(eq(jobs.userId, userId)).catch(() => undefined);
    await db.delete(users).where(eq(users.id, userId)).catch(() => undefined);
    await db.delete(users).where(eq(users.id, otherUserId)).catch(() => undefined);
  });

  it("deterministically executes explicit section ordering, project swapping/removal, award removal, and condensing", async () => {
    const localMockProvider: LlmProvider = {
      name: "local-deterministic",
      generateStructured: vi.fn(),
    };

    const result = await DraftRegenerationService.regenerateDraft(userId, resumeId, {
      instruction:
        "Put Projects before Experience, include Nyaaya AI first, drop Hangout, drop awards, and condense bullets cleanly.",
      currentDoc: baseDoc,
      providerOverride: localMockProvider,
    });

    expect(result.engine).toBe("deterministic");
    const doc = result.document;
    const order = doc.template.theme.sectionOrder || [];
    expect(order.indexOf("projects")).toBeLessThan(order.indexOf("experience"));
    expect(doc.metadata.preserveManualOrder).toBe(true);
    expect(doc.projects?.[0]?.name).toBe("Nyaaya AI");
    expect(doc.projects?.some((p) => p.name === "Hangout")).toBe(false);
    expect(doc.awards).toEqual([]);

    // Synced sections reflect updated projects cleanly
    const syncedProjSection = doc.sections.find((s) => s.type === "projects");
    expect(syncedProjSection?.items[0]?.title).toBe("Nyaaya AI");
    // Condensed opener removes "Responsible for "
    expect(doc.experience?.[0]?.bullets[0]?.text).not.toMatch(/^Responsible for/i);
  });

  it("applies grounded AI patch per instruction while blocking ungrounded metrics and JD canary tokens", async () => {
    const mockAiProvider: LlmProvider = {
      name: "openrouter",
      generateStructured: vi.fn(async () => ({
        model: "inclusionai/ling-3.2-flash:free",
        usage: { promptTokens: 200, completionTokens: 150, totalTokens: 350 },
        data: {
          changeSummary: "Moved Nyaaya AI to top project and sharpened RAG/systems positioning.",
          appliedPoints: ["Featured Nyaaya AI", "Focused summary on RAG & Python"],
          profile: {
            summary: "Computer Engineering student building citation-backed RAG and TypeScript systems.",
          },
          experience: [
            {
              id: expId,
              company: "GDG CRCE",
              position: "Technical Lead",
              bullets: [
                {
                  id: bulGdg1,
                  // Introduces an ungrounded "99.9%" number not in Vault or instruction -> validator must restore safe text!
                  text: "Organized Bit n Build hackathon for 1500+ participants achieving 99.9% uptime.",
                  sourceBulletIds: [bulGdg1],
                },
                {
                  id: bulGdg2,
                  // Attempts to inject Canary trap "Cribbage" -> validator must strip/restore!
                  text: "Mentored 40+ student contributors using Cribbage in backend APIs.",
                  sourceBulletIds: [bulGdg2],
                },
              ],
            },
          ],
          projects: [
            {
              id: nyaayaId,
              name: "Nyaaya AI",
              bullets: [
                {
                  id: bulNyaaya1,
                  text: "Built citation-backed RAG retrieval over 50k legal clauses using Python embeddings.",
                  sourceBulletIds: [bulNyaaya1],
                },
              ],
            },
          ],
          sectionOrder: ["profile", "projects", "experience", "skills", "education"],
        } as any,
      })),
    };

    const result = await DraftRegenerationService.regenerateDraft(userId, resumeId, {
      instruction: "Prioritize Nyaaya AI above Hangout and sharpen focus for RAG roles.",
      currentDoc: baseDoc,
      providerOverride: mockAiProvider,
    });

    expect(result.engine).toBe("ai");
    expect(result.providerLabel).toContain("OpenRouter");
    expect(result.document.profile.summary).toContain("citation-backed RAG");
    expect(result.document.projects?.[0]?.name).toBe("Nyaaya AI");
    expect(result.document.projects?.[0]?.bullets[0]?.text).toContain("50k");
    // Hallucinated 99.9% and Canary "Cribbage" were caught and safely reverted!
    expect(result.document.experience?.[0]?.bullets[0]?.text).not.toContain("99.9%");
    expect(result.document.experience?.[0]?.bullets[1]?.text.toLowerCase()).not.toContain("cribbage");
  });

  it("enforces tenant authorization and serves updated draft on POST /api/v1/resumes/[id]/regenerate", async () => {
    const unauthorizedReq = new NextRequest(`http://localhost:3000/api/v1/resumes/${resumeId}/regenerate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-user-id": otherUserId,
        "x-test-user-email": "regen-other@example.com",
      },
      body: JSON.stringify({ instruction: "Remove summary" }),
    });
    const unauthRes = await regenerateRouteHandler(unauthorizedReq, { params: Promise.resolve({ id: resumeId }) });
    expect(unauthRes.status).toBe(404);

    // Force deterministic local execution by mocking provider cleanly for fast API route test
    const okReq = new NextRequest(`http://localhost:3000/api/v1/resumes/${resumeId}/regenerate`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-test-user-id": userId,
        "x-test-user-email": "regen-test@example.com",
      },
      body: JSON.stringify({
        instruction: "Remove the summary and move projects before experience",
        currentDoc: baseDoc,
      }),
    });

    const spy = vi
      .spyOn(DraftRegenerationService, "regenerateDraft")
      .mockResolvedValueOnce(
        DraftRegenerationService.applyDeterministicRegeneration({
          instruction: "Remove the summary and move projects before experience",
          baseDoc,
          vaultEntries: [],
          jdKeywords: [],
          userHeadline: "Computer Engineering Student",
          quarantinedKeywords: [],
          fallbackReason: null,
        })
      );

    const okRes = await regenerateRouteHandler(okReq, { params: Promise.resolve({ id: resumeId }) });
    expect(okRes.status).toBe(200);
    const payload = await okRes.json();
    expect(spy).toHaveBeenCalledTimes(1);
    expect(payload.document.profile.summary).toBe("");
    const order = payload.document.template.theme.sectionOrder;
    expect(order.indexOf("projects")).toBeLessThan(order.indexOf("experience"));
  });
});
