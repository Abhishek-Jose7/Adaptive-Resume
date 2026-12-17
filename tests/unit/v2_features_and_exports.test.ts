import { describe, it, expect } from "vitest";
import JSZip from "jszip";
import { normalizeResumeForExport } from "@/lib/export/docNormalizer";
import { PlainTextSerializer } from "@/lib/export/plainTextSerializer";
import { DocxGenerator } from "@/lib/export/docxGenerator";
import { extractMetricFactsFromText } from "@/lib/services/resumeProvenanceService";
import { computeStaleStageInfo } from "@/lib/utils/applicationStageUtils";
import { buildStarAndQuestionPrep } from "@/lib/services/interviewPrepService";
import { buildDomainGroupedSkillBadges } from "@/lib/services/portfolioSkillGrouping";
import { sortResumeDocChronologically, compareReverseChronological } from "@/lib/utils/resumeOrderUtils";
import { AutoFitLadder } from "@/lib/editor/autoFitLadder";
import { countIndividualSkills } from "@/lib/cache/vaultClientCache";
import {
  analyzeRoleFitAgainstVault,
  extractRoleTitleFromJd,
  sanitizeRoleTitle,
  suggestSkillsToAddFromJd,
} from "@/lib/scoring/roleFitInsight";
import { classifySkillGroupName } from "@/lib/services/portfolioSkillGrouping";
import { JDAnalysisService } from "@/lib/services/jdAnalysisService";
import {
  budgetResumeForOnePageA4,
  estimateA4DensityUnits,
  formatResumeDateRange,
} from "@/lib/editor/onePageA4Budgeter";
import {
  adaptSummaryForRole,
  extractCanonicalJdKeywords,
  extractProfileSummaryFromEntries,
  matchesTermWithBoundary,
  normalizeDistinctAwardIssuer,
  orderSkillsForRole,
  selectExperienceBulletsForRole,
  selectProjectAnglePoints,
  sortProjectsByConfidenceAndRelevance,
} from "@/lib/tailoring/projectAngleSelector";
import { ResumeDocStore } from "@/lib/editor/resumeDocStore";
import { buildResumePdfFilename, generateResumePdfBlob } from "@/lib/export/pdfGenerator";
import { RoleFitComparisonService } from "@/lib/services/roleFitComparisonService";
import type { LlmProvider } from "@/lib/ai/providerInterface";
import { ResumeDoc } from "@/types/resume";

describe("Export Parity, Vault Sync, Interview Prep & Portfolio Analytics", () => {
  it("normalizes canonical doc.sections, certifications, profile.links, and visibility into DOCX & TXT", async () => {
    const sectionsOnlyDoc: ResumeDoc = {
      schemaVersion: 1,
      documentId: "res_sections_1",
      versionId: "ver_sections_1",
      profile: {
        name: "Maya Rao",
        fullName: "Maya Rao",
        headline: "Backend Platform Engineer",
        email: "maya@example.com",
        links: [{ label: "GitHub", url: "https://github.com/mayarao" }],
      },
      sections: [
        {
          id: "sec_exp",
          type: "experience",
          heading: "Experience",
          visible: true,
          items: [
            {
              id: "item_1",
              sourceBulletIds: ["b1"],
              title: "Software Engineer",
              organization: "Acme Cloud",
              dates: { start: "2023-01", current: true },
              bullets: [
                {
                  id: "rb_1",
                  text: "Cut p99 API latency by 42% using PostgreSQL partial indexes.",
                  provenance: "bank",
                  sourceBulletIds: ["b1"],
                  sourceFactIds: [],
                  validatorStatus: "passed",
                },
              ],
            },
          ],
        },
        {
          id: "sec_cert",
          type: "certifications",
          heading: "Certifications",
          visible: true,
          items: [
            {
              id: "cert_1",
              sourceBulletIds: [],
              title: "AWS Certified Developer",
              organization: "Amazon Web Services",
              dates: { start: "2025" },
              bullets: [],
            },
          ],
        },
        {
          id: "sec_projects",
          type: "projects",
          heading: "Projects",
          visible: false, // Hidden section must not appear in export
          items: [
            {
              id: "proj_hidden",
              sourceBulletIds: [],
              title: "Secret Stealth Project",
              bullets: [],
            },
          ],
        },
      ],
      template: {
        id: "classic-ats",
        version: "1.0",
        theme: { sectionOrder: ["certifications", "experience"] },
      },
      page: { size: "A4", targetPages: 1 },
      metadata: { createdAt: new Date().toISOString() },
    };

    const normalized = normalizeResumeForExport(sectionsOnlyDoc);
    expect(normalized.experiences.length).toBe(1);
    expect(normalized.certifications[0].name).toBe("AWS Certified Developer");
    expect(normalized.projects.length).toBe(0);
    expect(normalized.links[0].url).toBe("https://github.com/mayarao");

    const plainText = PlainTextSerializer.serialize(sectionsOnlyDoc);
    expect(plainText).toContain("GitHub: https://github.com/mayarao");
    expect(plainText).toContain("AWS Certified Developer");
    expect(plainText).not.toContain("Secret Stealth Project");
    // sectionOrder places certifications before experience
    expect(plainText.indexOf("CERTIFICATIONS")).toBeLessThan(plainText.indexOf("PROFESSIONAL EXPERIENCE"));

    const docxBlob = await DocxGenerator.generateDocxBlob(sectionsOnlyDoc);
    expect(docxBlob.size).toBeGreaterThan(1000);
    const zip = await JSZip.loadAsync(await docxBlob.arrayBuffer());
    const documentXml = await zip.file("word/document.xml")?.async("string");
    const relsXml = await zip.file("word/_rels/document.xml.rels")?.async("string");
    expect(documentXml).toBeTruthy();
    expect(documentXml).toContain("AWS Certified Developer");
    expect(documentXml).toContain("w:hyperlink");
    expect(documentXml).toContain("GitHub");
    expect(relsXml).toContain("https://github.com/mayarao");
    expect(documentXml).not.toContain("Secret Stealth Project");
  });

  it("extracts deterministic metric facts when backporting edited bullets to Career Vault", () => {
    const facts = extractMetricFactsFromText(
      "Reduced PostgreSQL checkout latency by 38% across 120k users and saved $45,000 annually in 14ms response times."
    );
    const values = facts.map((f) => f.valueText.toLowerCase());
    expect(values.some((v) => v.includes("38%"))).toBe(true);
    expect(values.some((v) => v.includes("$45,000"))).toBe(true);
    expect(values.some((v) => v.includes("14ms"))).toBe(true);
    expect(values.some((v) => v.includes("120k users"))).toBe(true);
  });

  it("computes stale-stage reminders for Applied/Screening/Interview applications", () => {
    const now = new Date("2026-11-26T12:00:00Z");
    const staleApplied = computeStaleStageInfo(
      {
        status: "Applied",
        appliedAt: "2026-11-15T12:00:00Z",
        updatedAt: "2026-11-15T12:00:00Z",
      },
      now
    );
    expect(staleApplied.daysInStage).toBe(11);
    expect(staleApplied.isStale).toBe(true);

    const freshInterview = computeStaleStageInfo(
      {
        status: "Interview",
        updatedAt: "2026-11-25T12:00:00Z",
      },
      now
    );
    expect(freshInterview.daysInStage).toBe(1);
    expect(freshInterview.isStale).toBe(false);

    const closedOffer = computeStaleStageInfo(
      {
        status: "Offer",
        updatedAt: "2026-11-01T12:00:00Z",
      },
      now
    );
    expect(closedOffer.isStale).toBe(false);
  });

  it("builds truth-grounded STAR stories and gap checklist without fabricating metrics", () => {
    const { starStories, questionChecklist } = buildStarAndQuestionPrep({
      jobTitle: "Backend Engineer",
      company: "ScaleOps",
      entries: [
        {
          id: "ent_1",
          userId: "u1",
          entryType: "experience",
          title: "Backend Intern",
          organization: "FinTech Labs",
          isCurrent: false,
          visibility: "resume",
          verificationStatus: "user_verified",
          sortOrder: 0,
          rowVersion: 1,
          createdAt: new Date(),
          updatedAt: new Date(),
          bullets: [
            {
              id: "b_unmeasured",
              userId: "u1",
              entryId: "ent_1",
              text: "Built REST endpoints in Node.js for internal billing reconciliation.",
              visibility: "resume",
              verificationStatus: "user_verified",
              usagePolicy: "eligible",
              sortOrder: 0,
              rowVersion: 1,
              createdAt: new Date(),
              updatedAt: new Date(),
              facts: [],
            },
          ],
        },
      ],
      gapReport: {
        jobId: "j1",
        totalMissingCount: 2,
        inBankNotOnResume: [
          {
            keyword: {
              id: "k1",
              canonical: "PostgreSQL",
              synonyms: [],
              category: "tool",
              priority: "must_have",
              importance: 0.9,
              evidencePhrase: "PostgreSQL",
              userOverride: "none",
            },
            category: "in_bank_not_on_resume",
            recommendedAction: "Add PostgreSQL bullet",
            uiLabel: "In Data Bank",
          },
        ],
        inProfileUnverified: [],
        missingFromBank: [
          {
            keyword: {
              id: "k2",
              canonical: "Kubernetes",
              synonyms: [],
              category: "tool",
              priority: "nice_to_have",
              importance: 0.6,
              evidencePhrase: "Kubernetes",
              userOverride: "none",
            },
            category: "missing_from_bank",
            recommendedAction: "Bridge gap",
            uiLabel: "Missing",
          },
        ],
      },
      rounds: [{ roundName: "Technical Screen", status: "scheduled" }],
    });

    expect(starStories.length).toBe(1);
    expect(starStories[0].result).toBeNull();
    expect(starStories[0].needsMetricPrompt).toBe(true);
    expect(questionChecklist.some((q) => q.keyword === "PostgreSQL")).toBe(true);
    expect(questionChecklist.some((q) => q.keyword === "Kubernetes")).toBe(true);
  });

  it("groups Career Graph skill edges into technical domains with evidence counts", () => {
    const groups = buildDomainGroupedSkillBadges({
      graphEdges: [
        { relationshipType: "used_skill", targetType: "skill", targetId: "postgresql", metadataJson: { skillName: "PostgreSQL" } },
        { relationshipType: "used_skill", targetType: "skill", targetId: "postgresql", metadataJson: { skillName: "PostgreSQL" } },
        { relationshipType: "used_skill", targetType: "skill", targetId: "react", metadataJson: { skillName: "React" } },
        { relationshipType: "used_skill", targetType: "skill", targetId: "docker", metadataJson: { skillName: "Docker" } },
      ],
    });

    const dbGroup = groups.find((g) => g.domain === "Databases & Streaming");
    expect(dbGroup?.skills[0]).toEqual({
      name: "PostgreSQL",
      evidenceCount: 2,
      source: "career_graph",
    });
  });

  it("sorts experiences & education reverse-chronologically (current role on top) and recommends 1-page fit", () => {
    const entries = [
      { title: "Old Intern", startDate: "2024-05", endDate: "2024-08", isCurrent: false },
      { title: "Technical Lead", startDate: "2026-05-01", endDate: null, isCurrent: true },
      { title: "Mid Engineer", startDate: "2025-01", endDate: "2025-12", isCurrent: false },
    ].sort(compareReverseChronological);

    expect(entries.map((e) => e.title)).toEqual(["Technical Lead", "Mid Engineer", "Old Intern"]);

    const doc: ResumeDoc = {
      schemaVersion: 1,
      documentId: "res_order",
      versionId: "ver_order",
      profile: { name: "Alex", fullName: "Alex", links: [] },
      sections: [],
      template: { id: "classic-ats", version: "1.0", theme: {} },
      page: { size: "A4", targetPages: 1 },
      metadata: { createdAt: new Date().toISOString() },
      experience: [
        {
          id: "e_old",
          company: "Past Corp",
          position: "Junior Dev",
          startDate: "2024-01",
          endDate: "2024-09",
          isCurrent: false,
          bullets: Array.from({ length: 8 }, (_, idx) => ({
            id: `b_${idx}`,
            text: "Developed scalable TypeScript microservices with observability dashboards and automated CI deployment checks.",
            provenance: "bank" as const,
            sourceBulletIds: [],
            sourceFactIds: [],
            validatorStatus: "passed" as const,
          })),
        },
        {
          id: "e_curr",
          company: "GDG CRCE",
          position: "Technical Lead",
          startDate: "2026-05-01",
          endDate: null,
          isCurrent: true,
          bullets: [
            {
              id: "b_curr",
              text: "Serving as a core council member, managing technical initiatives and event execution across GDG activities.",
              provenance: "bank",
              sourceBulletIds: [],
              sourceFactIds: [],
              validatorStatus: "passed",
            },
          ],
        },
      ],
      projects: [],
      education: [],
      skills: [],
      certifications: [],
    };

    const sortedDoc = sortResumeDocChronologically(doc);
    expect(sortedDoc.experience?.[0].company).toBe("GDG CRCE");

    const recommendedStep = AutoFitLadder.recommendedStepForOnePage(sortedDoc);
    expect(recommendedStep).toBeGreaterThanOrEqual(1);
    expect(recommendedStep).toBeLessThanOrEqual(7);
  });

  it("counts all unique individual skills across skill groups instead of category count", () => {
    const count = countIndividualSkills([
      {
        entryType: "skill_group",
        title: "Languages & Backend",
        bullets: [
          { text: "Python, TypeScript, SQL" },
          { text: "Node.js" },
        ],
      },
      {
        entryType: "skill_group",
        title: "Cloud & Security",
        bullets: [
          { text: "Cloud Security: AWS, Docker, SQL" }, // SQL deduplicated
        ],
      },
      {
        entryType: "experience",
        title: "Engineer",
        bullets: [{ text: "Built APIs with Redis" }],
      },
    ]);

    expect(count).toBe(6); // Python, TypeScript, SQL, Node.js, AWS, Docker
  });

  it("synthesizes specific role-fit strengths and unclear gaps like Embeddings from Career Vault", () => {
    const jd = `
      AI Systems Engineer
      We are looking for an engineer experienced with LLMs, AI agents, RAG, and text embeddings using FastAPI and PostgreSQL.
    `;

    const insight = analyzeRoleFitAgainstVault(jd, [
      {
        id: "proj_1",
        entryType: "project",
        title: "Nyaaya AI — Legal Awareness Platform",
        bullets: [
          { text: "Next.js | Groq | RAG | Embeddings | NLP" },
          { text: "Built multi-step LLM agent workflows with RAG orchestration and FastAPI services." },
        ],
      },
      {
        id: "sk_1",
        entryType: "skill_group",
        title: "Databases",
        bullets: [{ text: "PostgreSQL, Redis" }],
      },
    ]);

    expect(insight.extractedTitle).toBe("AI Systems Engineer");
    expect(insight.matchedSkills).toEqual(expect.arrayContaining(["LLMs", "AI Agents", "RAG", "FastAPI"]));
    expect(insight.tagOnlySkills).toEqual(expect.arrayContaining(["Embeddings", "PostgreSQL"]));
    expect(insight.missingSkills).toContain("Embeddings");
    expect(insight.summaryInsight).toContain("Nyaaya AI");
    expect(insight.summaryInsight).toContain("Embeddings");

    const parsedJd = JDAnalysisService.analyzeDeterministic(jd);
    const canonicals = parsedJd.keywords.map((k) => k.canonical);
    expect(canonicals).toEqual(expect.arrayContaining(["LLMs", "AI Agents", "Embeddings", "RAG", "FastAPI", "PostgreSQL"]));
  });

  it("budgets multi-project resumes to 1 A4 page while preserving hackathon awards and exports", async () => {
    const oversizedDoc: ResumeDoc = {
      schemaVersion: 1,
      documentId: "res_a4_test",
      versionId: "ver_a4_test",
      profile: {
        name: "Abhishek Jose",
        fullName: "Abhishek Jose",
        headline: "Third-year Computer Engineering student",
        summary: "Third-year Computer Engineering student",
        email: "abhishek@example.com",
        links: [],
      },
      sections: [],
      template: { id: "classic-ats", version: "1.0", theme: {} },
      page: { size: "A4", targetPages: 1 },
      metadata: { createdAt: new Date().toISOString() },
      experience: [
        {
          id: "exp_1",
          company: "GDG CRCE",
          position: "Technical Lead",
          startDate: "2026-05-01",
          isCurrent: true,
          bullets: Array.from({ length: 5 }, (_, idx) => ({
            id: `b_exp1_${idx}`,
            text: `Led initiative ${idx + 1} building scalable infrastructure and coordinating student engineering operations across events.`,
            provenance: "bank" as const,
            sourceBulletIds: [],
            sourceFactIds: [],
            validatorStatus: "passed" as const,
          })),
        },
        {
          id: "exp_2",
          company: "GDSC CRCE",
          position: "Technical Associate",
          startDate: "2025-06-01",
          endDate: "2026-05-28",
          bullets: Array.from({ length: 4 }, (_, idx) => ({
            id: `b_exp2_${idx}`,
            text: `Organized hackathon workflows and built Next.js + Prisma event portals for 1,000+ participants across colleges (${idx + 1}).`,
            provenance: "bank" as const,
            sourceBulletIds: [],
            sourceFactIds: [],
            validatorStatus: "passed" as const,
          })),
        },
      ],
      projects: [
        {
          id: "p1",
          name: "Sponzy — Sponsorship Marketplace",
          bullets: [
            { id: "p1b0", text: "Flask | PostgreSQL | JavaScript", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
            { id: "p1b1", text: "Built real-time chat and sponsorship matching.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
            { id: "p1b2", text: "Added analytics tracking for event organizers.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
          ],
        },
        {
          id: "p2",
          name: "Nyaaya AI — Legal Awareness Platform",
          bullets: [
            { id: "p2b0", text: "Next.js | Groq | RAG | Embeddings | NLP", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
            { id: "p2b1", text: "Implemented LLM-powered retrieval and conversational AI agents for plain-language legal guidance.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
          ],
        },
        {
          id: "p3",
          name: "Hangout — Group Itinerary Planner",
          bullets: [
            { id: "p3b0", text: "Implemented constraint-based itinerary optimization.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
          ],
        },
        {
          id: "p4",
          name: "KrishiMitra AI — Farmer Decision Support",
          bullets: [
            { id: "p4b0", text: "Built Flutter + Flask + ML advisory platform.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
          ],
        },
      ],
      education: [
        { id: "edu_1", institution: "FRCRCE", degree: "B.E. in Computer Engineering", startDate: "2024", endDate: "2028-05-28" },
      ],
      skills: [
        { name: "Python", category: "Languages" },
        { name: "LLMs", category: "AI & GenAI" },
      ],
      awards: [
        { id: "aw_1", name: "2x Hackathon Winner [PKP Hacks]", issuer: "" },
        { id: "aw_2", name: "2x Hackathon Winner [Pixels Sies]", issuer: "" },
      ],
      certifications: [
        { id: "cert_1", name: "Supervised ML", issuer: "Coursera" },
      ],
    };

    const fitted = budgetResumeForOnePageA4(oversizedDoc, { jdKeywords: ["LLMs", "RAG", "agents"] });
    expect(fitted.profile.summary).toBe("");
    expect(fitted.awards?.length).toBe(1);
    expect(fitted.awards?.[0].name).toBe("2x Hackathon Winner — PKP Hacks, Pixels Sies");
    expect((fitted.projects || []).length).toBeLessThanOrEqual(3);
    expect(fitted.projects?.[0].name).toContain("Nyaaya AI");
    expect(estimateA4DensityUnits(fitted)).toBeLessThanOrEqual(3250);
    expect(normalizeResumeForExport(fitted).orderedSectionTypes[0]).toBe("skills");

    const txt = PlainTextSerializer.serialize(fitted);
    expect(txt).toContain("ACHIEVEMENTS & AWARDS");
    expect(txt).toContain("2x Hackathon Winner — PKP Hacks, Pixels Sies");

    const docxBlob = await DocxGenerator.generateDocxBlob(fitted);
    const zip = await JSZip.loadAsync(await docxBlob.arrayBuffer());
    const docXml = await zip.file("word/document.xml")!.async("string");
    expect(docXml).toContain("2x Hackathon Winner — PKP Hacks, Pixels Sies");
  });

  it("selects distinct role angles from project descriptionContext and honors confidence ranking", () => {
    const multiAngleProject = {
      title: "Telemetry Cloud Hub",
      descriptionContext: [
        "Designed PostgreSQL partitioning and Redis caching pipelines sustaining 1,200 writes/sec.",
        "Built semantic vector search with embeddings and LLM tool-calling agents for log triage.",
        "Implemented responsive React and Tailwind dashboards for live alert inspection.",
      ].join(" "),
      bullets: [
        { id: "b_stack", text: "Next.js | PostgreSQL | Redis | Embeddings", sortOrder: 0 },
        { id: "b_gen", text: "Delivered telemetry portal for developer teams.", sortOrder: 1 },
      ],
    };

    const backendAngle = selectProjectAnglePoints({
      ...multiAngleProject,
      jdKeywords: ["PostgreSQL", "Redis", "Backend", "API"],
      jdTitle: "Backend Engineer",
      maxBullets: 2,
    });
    expect(backendAngle.bullets[0]).toBe("Next.js | PostgreSQL | Redis | Embeddings");
    expect(backendAngle.bullets.some((b) => b.includes("PostgreSQL partitioning"))).toBe(true);
    expect(backendAngle.usedSummaryPointsCount).toBeGreaterThanOrEqual(1);

    const aiAngle = selectProjectAnglePoints({
      ...multiAngleProject,
      jdKeywords: ["LLM", "Embeddings", "Agents", "Semantic Search"],
      jdTitle: "AI Engineer",
      maxBullets: 2,
    });
    expect(aiAngle.bullets.some((b) => b.includes("semantic vector search"))).toBe(true);

    const frontendAngle = selectProjectAnglePoints({
      ...multiAngleProject,
      jdKeywords: ["React", "Tailwind", "Frontend", "UI"],
      jdTitle: "Frontend Engineer",
      maxBullets: 2,
    });
    expect(frontendAngle.bullets.some((b) => b.includes("React and Tailwind dashboards"))).toBe(true);

    const rankedProjects = sortProjectsByConfidenceAndRelevance(
      [
        {
          id: "proj_low_conf",
          title: "SQL Helper CLI",
          sortOrder: 3,
          descriptionContext: "Built SQLite helper script.",
          bullets: [{ id: "pb1", text: "Built SQLite query runner in Python." }],
        },
        {
          id: "proj_high_conf",
          title: "Query Engine Studio",
          sortOrder: 0,
          descriptionContext: "Built SQLite query runner in Python.",
          bullets: [{ id: "pb2", text: "Built SQLite query runner in Python." }],
        },
      ],
      ["Python", "SQLite"],
      "Backend Intern"
    );
    expect(rankedProjects[0].id).toBe("proj_high_conf");

    const confDoc: ResumeDoc = {
      schemaVersion: 1,
      documentId: "res_conf",
      versionId: "ver_conf",
      profile: { name: "Alex", fullName: "Alex", links: [] },
      sections: [],
      template: { id: "classic-ats", version: "1.0", theme: {} },
      page: { size: "A4", targetPages: 1 },
      metadata: { createdAt: new Date().toISOString() },
      experience: [],
      projects: [
        {
          id: "p_low",
          name: "Low Confidence Project",
          confidenceRank: 3,
          bullets: [{ id: "pl1", text: "Built Python API service.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" }],
        },
        {
          id: "p_high",
          name: "High Confidence Project",
          confidenceRank: 0,
          bullets: [{ id: "ph1", text: "Built Python API service.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" }],
        },
      ],
      education: [],
      skills: [],
    };
    const budgeted = budgetResumeForOnePageA4(confDoc, { jdKeywords: ["Python", "API"] });
    expect(budgeted.projects?.[0].id).toBe("p_high");
  });

  it("extracts narrative summary, prioritizes technical bullets, preserves editor reordering, and exports named PDF", async () => {
    const summary = extractProfileSummaryFromEntries(
      [
        {
          entryType: "profile",
          title: "Personal Details",
          descriptionContext: "Third-year Computer Engineering student",
          bullets: [{ text: "Headline: Third-year Computer Engineering student" }],
        },
        {
          entryType: "profile",
          title: "Professional Summary",
          descriptionContext:
            "Computer Engineering student focused on full-stack systems, LLM agents, and production APIs.",
          bullets: [],
        },
      ],
      "Third-year Computer Engineering student"
    );
    expect(summary).toContain("LLM agents, and production APIs");

    const expBullets = selectExperienceBulletsForRole({
      bullets: [
        { id: "b1", text: "Serving as a core council member, managing technical initiatives across activities." },
        { id: "b2", text: "Coordinating registration and event operations across colleges." },
        {
          id: "b3",
          text: "Architected end-to-end hackathon infrastructure for 259 online and 52 offline teams with HMAC check-ins.",
        },
        {
          id: "b4",
          text: "Optimized backend throughput via Redis distributed locks and PostgreSQL pooling at <500ms p95 latency.",
        },
      ],
      jdKeywords: ["PostgreSQL", "API", "Python"],
      jdTitle: "AI Engineer",
      maxBullets: 2,
    });
    expect(expBullets.map((b) => b.id)).toEqual(expect.arrayContaining(["b3", "b4"]));
    expect(normalizeDistinctAwardIssuer("2x Hackathon Winner [Pixels Sies]", "2x Hackathon Winner [Pixels Sies]")).toBe("");

    const store = new ResumeDocStore({
      schemaVersion: 1,
      documentId: "res_reorder",
      versionId: "ver_reorder",
      profile: {
        name: "Alex Morgan",
        fullName: "Alex Morgan",
        headline: "AI Engineer",
        email: "alex@example.com",
        links: [],
      },
      sections: [],
      template: { id: "classic-ats", version: "1.0", theme: {} },
      page: { size: "A4", targetPages: 1 },
      metadata: { createdAt: new Date().toISOString() },
      experience: [
        { id: "e1", company: "Old Co", position: "Intern", startDate: "2024-01", endDate: "2024-06", bullets: [] },
        { id: "e2", company: "New Co", position: "Engineer", startDate: "2025-01", isCurrent: true, bullets: [] },
      ],
      projects: [
        { id: "p1", name: "First Project", bullets: [{ id: "pb1", text: "Built backend API.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" }] },
        { id: "p2", name: "Second Project", bullets: [{ id: "pb2", text: "Built agent pipeline.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" }] },
      ],
      education: [],
      skills: [],
    });
    store.reorderExperience(0, 1);
    store.reorderProject(0, 1);
    const reordered = store.getState().doc;
    expect(reordered.experience?.[0].id).toBe("e2");
    expect(reordered.projects?.[0].id).toBe("p2");

    const preserved = budgetResumeForOnePageA4(reordered);
    expect(preserved.projects?.[0].id).toBe("p2");

    const filename = buildResumePdfFilename(reordered, { resumeTitle: "AI Engineer, Agent Development resume" });
    expect(filename).toBe("Alex_AI_Engineer_Agent_Development.pdf");

    const pdfBlob = generateResumePdfBlob(reordered);
    const pdfBytes = new Uint8Array(await pdfBlob.arrayBuffer());
    const header = String.fromCharCode(...pdfBytes.slice(0, 5));
    expect(header).toBe("%PDF-");

    const adaptedSummary = adaptSummaryForRole({
      rawSummary: "Student who likes building web apps.",
      headline: "Computer Engineering Student",
      entries: [
        {
          entryType: "project",
          title: "Legal RAG Engine — Compliance QA",
          descriptionContext: "Next.js | RAG | Embeddings | Python",
          bullets: [{ text: "Built LLM retrieval workflows and vector embeddings." }],
        },
        {
          entryType: "project",
          title: "Event Marketplace",
          descriptionContext: "Flask | HTML | CSS",
          bullets: [{ text: "Built sponsorship forms." }],
        },
      ],
      jdKeywords: ["LLMs", "RAG", "Embeddings", "Python", "Rust"],
      jdTitle: "AI Engineer",
    });
    expect(adaptedSummary).toContain("AI Engineer");
    expect(adaptedSummary).toContain("RAG");
    expect(adaptedSummary).not.toContain("Rust");

    const reorderedSkills = orderSkillsForRole(
      [
        { name: "Git", category: "Tools" },
        { name: "Docker", category: "Cloud" },
        { name: "Python", category: "AI & Languages" },
        { name: "RAG", category: "AI & Languages" },
      ],
      ["RAG", "Python"]
    );
    expect(reorderedSkills[0].category).toBe("AI & Languages");

    const roleOverZeroPref = sortProjectsByConfidenceAndRelevance(
      [
        {
          id: "zero_match_pref1",
          title: "Campus Club Portal",
          sortOrder: 0,
          descriptionContext: "HTML | CSS",
          bullets: [{ id: "z1", text: "Built event RSVP calendar." }],
        },
        {
          id: "strong_match_pref2",
          title: "Agent Retrieval Platform",
          sortOrder: 1,
          descriptionContext: "Python | RAG | Embeddings | LLMs",
          bullets: [{ id: "s1", text: "Implemented RAG retrieval pipeline with Python and Embeddings." }],
        },
      ],
      ["Python", "RAG", "Embeddings", "LLMs"],
      "AI Engineer"
    );
    expect(roleOverZeroPref[0].id).toBe("strong_match_pref2");

    const denseDoc: ResumeDoc = {
      ...reordered,
      template: { id: "dense-single-page", version: "1.0", theme: {} },
    };
    // Short/moderate dense-single-page docs keep readable typography instead of hard-forcing Step 8 shrink
    const denseStep = AutoFitLadder.recommendedStepForOnePage(denseDoc);
    expect(denseStep).toBeLessThanOrEqual(4);
    const recommendedFit = AutoFitLadder.evaluateFit(denseDoc, denseStep);
    expect(recommendedFit.fontSizePt).toBeGreaterThanOrEqual(9.5);

    // Step 8 compact floor remains available explicitly for 4,300+ char resumes
    const step8Fit = AutoFitLadder.evaluateFit(denseDoc, 8);
    expect(step8Fit.fontSizePt).toBe(8.5);
    expect(step8Fit.lineHeight).toBe(1.14);
    expect(step8Fit.marginInches).toBe(0.34);
  });

  it("suggests missing technical and soft skills from uploaded JD grouped for Career Vault addition", () => {
    const jd = `
      AI Systems Engineer
      Responsibilities:
      - Collaborate cross-functionally with product teams, take end-to-end ownership of agent workflows, and communicate findings clearly.
      - Deploy containerized Python services using Docker and vector search (Pinecone).
      - Strong problem-solving and debugging skills required.
    `;

    const vaultEntries = [
      {
        id: "sk_tech",
        entryType: "skill_group",
        title: "Languages",
        bullets: [{ text: "Python, TypeScript" }],
      },
      {
        id: "sk_soft",
        entryType: "skill_group",
        title: "Soft Skills & Collaboration",
        bullets: [{ text: "Problem Solving" }],
      },
    ];

    const suggestions = suggestSkillsToAddFromJd(jd, vaultEntries);
    const techNames = suggestions.technicalAndTools.map((s) => s.skill);
    const softNames = suggestions.softSkills.map((s) => s.skill);

    // Already in Vault -> omitted from suggestions
    expect(techNames).not.toContain("Python");
    expect(softNames).not.toContain("Problem Solving");

    // Missing JD skills -> suggested with proper Vault category
    expect(techNames).toEqual(expect.arrayContaining(["Docker", "Pinecone / Weaviate / FAISS"]));
    const dockerItem = suggestions.technicalAndTools.find((s) => s.skill === "Docker");
    expect(dockerItem?.vaultGroup).toBe("Cloud & Deployment");

    expect(softNames).toEqual(
      expect.arrayContaining([
        "Cross-Functional Collaboration",
        "Ownership & Accountability",
        "Communication",
      ])
    );
    expect(suggestions.softSkills[0].vaultGroup).toBe("Soft Skills & Collaboration");
    expect(classifySkillGroupName("Communication")).toBe("Soft Skills & Collaboration");

    const parsedJd = JDAnalysisService.analyzeDeterministic(jd);
    const softKeywords = parsedJd.keywords.filter((k) => k.category === "soft_skill").map((k) => k.canonical);
    expect(softKeywords).toEqual(
      expect.arrayContaining(["Cross-Functional Collaboration", "Communication", "Ownership & Accountability"])
    );
  });

  it("extracts real role title from qualification-first JDs, keeps #1/#2 projects, avoids project names in summary, deduplicates club bullets, and formats dates cleanly", async () => {
    const googleStudentResearcherJd = `Minimum qualifications:
Currently enrolled in a degree program (e.g., Bachelor's, Master's or PhD) in Computer Science, Linguistics, Statistics, or related field.
Experience in one area of computer science (e.g., Natural Language, Human Computer Interactions, Computer Vision, Machine Learning, Deep Learning, Algorithmic Foundations of Optimization, Software Engineering).

Preferred qualifications:
Currently enrolled in a full-time degree program and returning to the program after completion of the internship.
Experience as a researcher (e.g., internships, full-time, or at a lab).
Experience with one or more general purpose programming languages (e.g., Python, Java, JavaScript, C/C++, etc.).

About the job
The Student Researcher Program fosters academic collaborations by hiring students onto research projects aligned to company priorities. As a Student Researcher, you will have the opportunity to participate in research projects focused on developing solutions for real-world, large-scale problems.
When you apply, you will be considered for Student Researcher positions across Google Research. Whether we are optimizing algorithms or pioneering AI systems, we advance scientific progress.`;

    expect(extractRoleTitleFromJd(googleStudentResearcherJd)).toBe("Student Researcher");
    expect(sanitizeRoleTitle("Minimum qualifications:", googleStudentResearcherJd)).toBe("Student Researcher");

    const jdAnalysis = JDAnalysisService.analyzeDeterministic(googleStudentResearcherJd, "v1.3");
    expect(jdAnalysis.role.title).toBe("Student Researcher");
    expect(jdAnalysis.role.seniority).toBe("intern");
    expect(jdAnalysis.keywords.map((k) => k.canonical)).toEqual(
      expect.arrayContaining(["NLP", "Algorithms & Optimization", "Computer Vision", "Machine Learning"])
    );

    // Boundary safety checks: never confuse JavaScript/Java, OpenCV/CV, Python/Py, Next.js/JS
    expect(matchesTermWithBoundary("Flask | PostgreSQL | JavaScript", "Java")).toBe(false);
    expect(matchesTermWithBoundary("OpenCV | TensorFlow", "CV")).toBe(false);
    expect(matchesTermWithBoundary("Python | FastAPI", "Py")).toBe(false);
    expect(matchesTermWithBoundary("Next.js | JSON-RPC", "JS")).toBe(false);

    const vaultEntries = [
      {
        id: "prof",
        entryType: "profile",
        title: "Professional Summary",
        descriptionContext: "Third-year Computer Engineering student.",
        bullets: [],
      },
      {
        id: "skill_ml",
        entryType: "skill_group",
        title: "ML & Computer Vision",
        bullets: [{ id: "sb1", text: "TensorFlow | Scikit-learn | OpenCV" }],
      },
      {
        id: "skill_ai",
        entryType: "skill_group",
        title: "AI & GenAI",
        bullets: [{ id: "sb2", text: "LLMs | RAG | Embeddings | NLP" }],
      },
      {
        id: "proj_ideos",
        entryType: "project",
        title: "ideOS — Cross-IDE Development Continuity Layer",
        sortOrder: 0,
        descriptionContext: "Node.js | SQLite | MCP | React/Ink | Cloudflare Workers",
        bullets: [
          { id: "p_id_0", text: "Node.js | SQLite | MCP | React/Ink | Cloudflare Workers" },
          { id: "p_id_1", text: "Automated git hooks and implemented a topological commit-parsing algorithm with 1,200+ npm downloads and ACID SQLite persistence." },
          { id: "p_id_2", text: "Architected an Anthropic MCP server over stdio JSON-RPC 2.0 across 13+ AI IDEs." },
        ],
      },
      {
        id: "proj_nyaaya",
        entryType: "project",
        title: "Nyaaya AI — Legal Awareness Platform",
        sortOrder: 1,
        descriptionContext: "Next.js | Groq | RAG | Embeddings | NLP | Supabase",
        bullets: [
          { id: "p_ny_1", text: "Implemented LLM-powered retrieval and NLP workflows with vector embeddings for scenario-based legal guidance." },
        ],
      },
      {
        id: "proj_hangout",
        entryType: "project",
        title: "Hangout — Group Itinerary Planner",
        sortOrder: 2,
        descriptionContext: "Next.js | Cloudflare D1 | Groq | Python",
        bullets: [
          { id: "p_ha_1", text: "Implemented itinerary optimization and constraint-based planning for group travel within budgets." },
        ],
      },
      {
        id: "proj_krishi",
        entryType: "project",
        title: "KrishiMitra AI — Farmer Decision Support System",
        sortOrder: 3,
        descriptionContext: "Flutter | Railway | PostgreSQL | Python | ML",
        bullets: [
          { id: "p_kr_1", text: "Built a mobile app and Flask ML pipeline supporting crop forecasting and advisory modules." },
        ],
      },
      {
        id: "proj_sponzy",
        entryType: "project",
        title: "Sponzy — Sponsorship Marketplace",
        sortOrder: 4,
        descriptionContext: "Flask | PostgreSQL | JavaScript",
        bullets: [
          { id: "p_sp_1", text: "Co-built a sponsorship marketplace with real-time chat and analytics." },
        ],
      },
    ];

    const jdKeywords = extractCanonicalJdKeywords([
      ...jdAnalysis.keywords.map((k) => k.canonical),
      "OpenCV",
      "CV",
      "Py",
      "JS",
    ]);

    const summary = adaptSummaryForRole({
      rawSummary: "Third-year Computer Engineering student.",
      headline: "Third-year Computer Engineering student",
      entries: vaultEntries,
      jdKeywords,
      jdTitle: "Minimum qualifications:",
    });

    expect(summary).not.toContain("Minimum qualifications");
    expect(summary).not.toContain("OpenCV, CV");
    expect(summary).not.toContain("ideOS");
    expect(summary).not.toContain("Nyaaya AI");
    expect(summary).not.toContain("Hangout");
    expect(summary).not.toContain("KrishiMitra");
    expect(summary).not.toContain("Sponzy");

    const summaryForRole = adaptSummaryForRole({
      rawSummary: "Third-year Computer Engineering student.",
      headline: "Third-year Computer Engineering student",
      entries: vaultEntries,
      jdKeywords,
      jdTitle: "Student Researcher",
    });
    expect(summaryForRole).toContain("Student Researcher");
    expect(summaryForRole).toContain("project work");
    expect(summaryForRole).not.toContain("Student Researcher work");
    expect(summaryForRole).not.toContain("ideOS");
    expect(summaryForRole).not.toContain("Nyaaya AI");
    expect(summaryForRole).not.toContain("Hangout");
    expect(summaryForRole).not.toContain("KrishiMitra");
    expect(summaryForRole).not.toContain("OpenCV, CV");

    const mixedSummary = adaptSummaryForRole({
      rawSummary: "Third-year Computer Engineering student.",
      headline: "Third-year Computer Engineering student",
      entries: [
        ...vaultEntries,
        {
          id: "exp_1",
          entryType: "experience",
          title: "Technical Lead",
          bullets: [{ text: "Built Next.js, PostgreSQL, and Redis distributed locking services." }],
        },
      ],
      jdKeywords: ["Next.js", "PostgreSQL", "Redis", "LLMs", "RAG", "Embeddings", "MCP"],
      jdTitle: "Backend & AI Systems Engineering Intern",
    });
    expect(mixedSummary).toContain("applying for Backend & AI Systems Engineering Intern roles");
    expect(mixedSummary).toContain("experience in Next.js, PostgreSQL, and Redis");
    expect(mixedSummary).toContain("project work integrating LLMs, RAG, Embeddings, and MCP");
    expect(mixedSummary).not.toContain("aligned for Backend & AI Systems Engineering Intern work");

    const genericMotivationalSummary =
      "Third-year Computer Engineering student who likes building things that actually get used. Worked across full-stack development, AI/ML, GenAI, and backend systems, from building products independently to developing technology for college events and hackathons. Enjoys figuring out problems from scratch, picking up new tools quickly, and turning ideas into working products.";
    const cleanedSummary = adaptSummaryForRole({
      rawSummary: genericMotivationalSummary,
      headline: "Third-year Computer Engineering student",
      entries: vaultEntries,
      jdKeywords,
      jdTitle: "Student Researcher",
    });
    expect(cleanedSummary).not.toContain("likes building things");
    expect(cleanedSummary).not.toContain("picking up new tools quickly");
    expect(cleanedSummary).not.toContain("turning ideas into working products");
    expect(cleanedSummary).toContain("Student Researcher");

    const conciseTechnicalSummary =
      "Third-year Computer Engineering student specializing in distributed backend systems and RAG evaluation pipelines for Student Researcher roles, shipping ACID SQLite CLI tooling and Redis-backed event infrastructure.";
    const preservedSummary = adaptSummaryForRole({
      rawSummary: conciseTechnicalSummary,
      headline: "Third-year Computer Engineering student",
      entries: vaultEntries,
      jdKeywords,
      jdTitle: "Student Researcher",
    });
    expect(preservedSummary).toBe(conciseTechnicalSummary);

    const rankedProjects = sortProjectsByConfidenceAndRelevance(
      vaultEntries.filter((e) => e.entryType === "project"),
      jdKeywords,
      "Student Researcher"
    );
    const top3Names = rankedProjects.slice(0, 3).map((p) => p.title);
    expect(top3Names[0]).toContain("ideOS");
    expect(top3Names).toContain("Nyaaya AI — Legal Awareness Platform");
    expect(top3Names).not.toContain("Sponzy — Sponsorship Marketplace");

    // Club role bullet prioritization: preserve distinct different-year metrics (1000+ vs 1500+)
    // while deprioritizing unquantified overlapping site/admin bullets behind technical depth
    const gdgBullets = selectExperienceBulletsForRole({
      bullets: [
        { id: "g1", text: "Serving as a core council member, managing technical initiatives." },
        { id: "g2", text: "Coordinating registration and event operations for Bit n Build across colleges, supporting 1,500+ participants and 680+ teams." },
        { id: "g3", text: "Building and maintaining the GDG CRCE council website and Bit n Build hackathon website." },
        { id: "g4", text: "Optimized backend throughput via Redis locks with <500ms p95 latency." },
      ],
      jdKeywords,
      maxBullets: 3,
    });
    expect(gdgBullets[0].text).toContain("<500ms p95 latency");
    expect(gdgBullets.some((b) => b.text.includes("1,500+"))).toBe(true);
    expect(gdgBullets.some((b) => b.text.includes("Serving as a core council member"))).toBe(false);

    const gdscBullets = selectExperienceBulletsForRole({
      bullets: [
        { id: "d1", text: "Organised Bit n Build, coordinating teams and 1000+ participants across colleges." },
        { id: "d2", text: "Organised Unplug, a 3-day residential startup launchpad for the club." },
        { id: "d3", text: "Built event infrastructure using Next.js + Prisma, including the council website, hackathon platform, and startup launchpad portal." },
        { id: "d4", text: "Maintained the council website and hackathon platform during college events." },
      ],
      jdKeywords,
      maxBullets: 3,
      avoidCoveredTexts: gdgBullets.map((b) => b.text),
    });
    expect(gdscBullets.length).toBe(3);
    expect(gdscBullets[0].text).toContain("Next.js + Prisma");
    expect(gdscBullets.some((b) => b.text.includes("1000+ participants"))).toBe(true);
    expect(gdscBullets.some((b) => b.text.includes("Unplug"))).toBe(true);
    expect(gdscBullets.some((b) => b.id === "d4")).toBe(false);

    // Date formatting & PlainTextSerializer stack de-duplication
    expect(formatResumeDateRange("", "2028-05-28", { isEducation: true })).toBe("Expected May 2028");
    expect(formatResumeDateRange("2024", "2028-05-28", { isEducation: true })).toBe("2024 – May 2028");
    expect(formatResumeDateRange("2026-07-01", null, { isCurrent: true })).toBe("Jul 2026 – Present");

    const budgeted = budgetResumeForOnePageA4(
      {
        schemaVersion: 1,
        documentId: "res_student_researcher",
        versionId: "v1",
        profile: {
          name: "ABHISHEK JOSE",
          fullName: "ABHISHEK JOSE",
          headline: "Third-year Computer Engineering student",
          summary: summaryForRole,
          email: "abhishekjose780@gmail.com",
          links: [],
        },
        sections: [],
        template: { id: "dense-single-page", version: "1.0", theme: {} },
        page: { size: "A4", targetPages: 1 },
        metadata: { createdAt: "2026-11-29T00:00:00.000Z" },
        experience: [
          {
            id: "exp_intern",
            company: "FRCRCE Bandra",
            position: "Technical Intern",
            startDate: "2026-07-01",
            endDate: null,
            isCurrent: true,
            bullets: [
              {
                id: "e1",
                text: "Built a serverless platform using Cloudflare Workers and D1.",
                provenance: "bank",
                sourceBulletIds: ["e1"],
                sourceFactIds: [],
                validatorStatus: "not_applicable",
              },
            ],
          },
        ],
        projects: rankedProjects.map((p, idx) => ({
          id: p.id,
          name: p.title,
          description: p.descriptionContext,
          confidenceRank: p.sortOrder ?? idx,
          bullets: p.bullets.map((b) => ({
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
            id: "edu_1",
            institution: "Fr. Conceicao Rodrigues College of Engineering",
            degree: "B.E. in Computer Engineering",
            startDate: "",
            endDate: "2028-05-28",
          },
        ],
        skills: [{ name: "Python", category: "Languages" }],
      },
      { jdKeywords }
    );

    expect(budgeted.projects?.slice(0, 3).map((p) => p.name)).toContain("ideOS — Cross-IDE Development Continuity Layer");
    expect(budgeted.projects?.slice(0, 3).map((p) => p.name)).toContain("Nyaaya AI — Legal Awareness Platform");
    expect(budgeted.projects?.map((p) => p.name)).not.toContain("Sponzy — Sponsorship Marketplace");

    const plain = PlainTextSerializer.serialize(budgeted);
    expect(plain).toContain("Technical Intern | FRCRCE Bandra (Jul 2026 – Present)");
    expect(plain).toContain("B.E. in Computer Engineering - Fr. Conceicao Rodrigues College of Engineering (Expected May 2028)");
    expect(plain).not.toContain("* Node.js | SQLite | MCP | React/Ink | Cloudflare Workers");

    const docxBlob = await DocxGenerator.generateDocxBlob(budgeted);
    const docxZip = await JSZip.loadAsync(await docxBlob.arrayBuffer());
    const docXml = await docxZip.file("word/document.xml")!.async("string");
    expect(docXml).toContain("Expected May 2028");
    expect(docXml).toContain("Jul 2026");
  });

  it("returns both AI and Regex/Taxonomy Role-Fit assessments with explicit provider attribution", async () => {
    const jd = `Minimum qualifications:
Experience in Natural Language, Machine Learning, and Python.
As a Student Researcher, you will work on applied AI research.`;

    const entries = [
      {
        id: "proj_1",
        entryType: "project",
        title: "Nyaaya AI — Legal Awareness Platform",
        descriptionContext: "Next.js | RAG | Embeddings | NLP",
        bullets: [{ text: "Built NLP retrieval workflows and vector embeddings for legal Q&A." }],
      },
      {
        id: "sk_1",
        entryType: "skill_group",
        title: "Languages",
        bullets: [{ text: "Python, TypeScript" }],
      },
    ];

    const mockGroqProvider: LlmProvider = {
      name: "groq",
      async generateStructured() {
        return {
          model: "qwen/qwen3.8-27b",
          data: {
            roleTitle: "Minimum qualifications:", // verify RoleFitComparisonService sanitizes broken headings
            matchScore: 79,
            verdict: "Strong Research Alignment",
            summaryInsight:
              "Your NLP and embedding work in Nyaaya AI directly supports Natural Language research, while Python is only listed in your skills section without bullet-level proof.",
            matchedStrengths: ["NLP", "Embeddings", "RAG"],
            unclearOrMissing: ["Machine Learning", "Python (bullet proof)"],
          } as any,
          usage: { promptTokens: 200, completionTokens: 100, totalTokens: 300 },
        };
      },
    };

    const dual = await RoleFitComparisonService.analyzeBoth(jd, entries, {
      providerOverride: mockGroqProvider,
    });

    expect(dual.primaryEngine).toBe("ai");
    expect(dual.ai.available).toBe(true);
    expect(dual.ai.providerLabel).toBe("AI · Groq (qwen/qwen3.8-27b)");
    expect(dual.ai.modelName).toBe("qwen/qwen3.8-27b");
    expect(dual.ai.extractedTitle).toBe("Student Researcher");
    expect(dual.ai.score).toBe(79);
    expect(dual.ai.summaryInsight).toContain("Nyaaya AI");

    expect(dual.deterministic.available).toBe(true);
    expect(dual.deterministic.providerLabel).toBe("Regex & Taxonomy Engine (Deterministic)");
    expect(dual.deterministic.modelName).toBe("roleFitInsight-taxonomy-v1.3");
    expect(dual.deterministic.extractedTitle).toBe("Student Researcher");
    expect(dual.deterministic.matchedSkills).toContain("NLP");
    expect(dual.deterministic.tagOnlySkills).toContain("Python");

    // Verify fallback/local deterministic cascade is NEVER mislabeled as an AI result
    const fallbackProvider: LlmProvider = {
      name: "groq",
      async generateStructured() {
        return {
          model: "deterministic-v1",
          data: {} as any,
        };
      },
    };

    const fallbackDual = await RoleFitComparisonService.analyzeBoth(jd, entries, {
      providerOverride: fallbackProvider,
    });
    expect(fallbackDual.primaryEngine).toBe("deterministic");
    expect(fallbackDual.ai.available).toBe(false);
    expect(fallbackDual.ai.fallbackReason).toContain("deterministic fallback");
    expect(fallbackDual.deterministic.available).toBe(true);
  });

  it("extracts prose role titles, detects domain/eval/pipeline gaps, and avoids 98% inflation on startup FDE JDs", () => {
    const lunarFdeJd = `About Lunar
Lunar is an applied AI lab engineering the next generation of human-machine coordination. We build agents that reason, act, and physically verify that real-world work actually got done. Our first product is Morsa, an autonomous chief of staff for manufacturing. The team is small and the bar is high.

The role
A Forward Deployed Engineer works where the problem is. As our FDE intern you will embed on-site with a manufacturing customer, stand up Lunar's agents against their real and messy data, and write the integration, ingest, and evaluation code that makes them work in production.

What you will do
Own the deployment of Lunar's agents at a manufacturing customer, end to end.
Build the ingest, retrieval, and integration code that connects our agents to a plant's existing and often legacy systems.
Write evaluation harnesses that prove an agent is right before anyone relies on it.
Sit with operators and engineers on the floor, turn what you hear into requirements, and ship fixes in days, not weeks.

What we look for
You have built and shipped something real, and you can show it to us. Put your independent projects, open source, or side work at the top.
You can go deep on at least one of backend systems, data pipelines, or applied ML. You do not need all three.

The basics
A 3-month, full-time summer internship.
In person, based in Gurgaon, India, and on-site with the customer. This is not a remote role.`;

    expect(extractRoleTitleFromJd(lunarFdeJd)).toBe("Forward Deployed Engineer Intern");

    const parsedJd = JDAnalysisService.analyzeDeterministic(lunarFdeJd);
    expect(parsedJd.role.title).toBe("Forward Deployed Engineer Intern");
    expect(parsedJd.role.seniority).toBe("intern");
    expect(parsedJd.role.workMode).toBe("onsite");

    const insight = analyzeRoleFitAgainstVault(lunarFdeJd, [
      {
        id: "proj_ideos",
        entryType: "project",
        title: "ideOS — Cross-IDE Development Continuity Layer",
        bullets: [
          { text: "Built agent tooling with 1,200+ npm downloads and ACID SQLite persistence." },
        ],
      },
      {
        id: "proj_nyaaya",
        entryType: "project",
        title: "Nyaaya AI",
        bullets: [
          { text: "Built AI Agents and Retrieval workflows with RAG for scenario Q&A." },
        ],
      },
      {
        id: "proj_krishi",
        entryType: "project",
        title: "KrishiMitra AI",
        bullets: [
          { text: "Built a Flask Machine Learning pipeline for crop prediction." },
        ],
      },
      {
        id: "exp_gdg",
        entryType: "experience",
        title: "GDG CRCE",
        bullets: [
          { text: "Optimized backend throughput via Redis locks with <500ms p95 latency." },
        ],
      },
    ]);

    expect(insight.extractedTitle).toBe("Forward Deployed Engineer Intern");
    expect(insight.score).toBeLessThan(70);
    expect(insight.score).toBeGreaterThanOrEqual(45);
    expect(insight.matchedSkills).toEqual(
      expect.arrayContaining([
        "AI Agents",
        "Retrieval & Ranking",
        "Machine Learning",
        "Backend Systems",
        "End-to-End Production Shipping",
      ])
    );
    expect(insight.missingSkills).toEqual(
      expect.arrayContaining([
        "Model Evaluation",
        "Systems & Legacy Integration",
        "Manufacturing & Industrial Systems",
        "Physical Verification & Robotics",
        "On-Site Field & Customer Deployment",
      ])
    );
    expect(insight.summaryInsight).not.toContain("Every key requirement in this posting is backed");

    // Long multi-paragraph JD where only 2-3 regex terms appear must not inflate to 98% STRONG MATCH
    const sparseLongJd = `About Us
We are building specialized quantitative commodities logistics tooling for maritime port dispatchers worldwide across multi-week vessel scheduling cycles.
As a Maritime Systems Engineer, you will work directly with port authorities to coordinate customs manifests, bunker fuel hedging workflows, crew shift rotations, and regulatory berth compliance audits across regional terminals.
We value deep Python fundamentals and structured SQL reporting alongside calm operational judgment when unexpected weather delays disrupt multi-carrier shipping routes across oceans.`;

    const sparseInsight = analyzeRoleFitAgainstVault(sparseLongJd, [
      {
        id: "exp_1",
        entryType: "experience",
        title: "Developer",
        bullets: [{ text: "Built Python services backed by SQL queries." }],
      },
    ]);
    expect(sparseInsight.score).toBeLessThanOrEqual(68);
    expect(sparseInsight.summaryInsight).not.toContain("Every key requirement in this posting is backed");
  });
});
