import { describe, it, expect } from "vitest";
import { ResumeDocStore } from "@/lib/editor/resumeDocStore";
import { AtsLinter } from "@/lib/editor/atsLinter";
import { AutoFitLadder, getPageDimensions } from "@/lib/editor/autoFitLadder";
import { PlainTextSerializer } from "@/lib/export/plainTextSerializer";
import { DocxGenerator } from "@/lib/export/docxGenerator";
import {
  buildResumeExportFilename,
  buildResumePdfFilename,
  generateResumePdfBlob,
  renderResumePdfWithMetrics,
} from "@/lib/export/pdfGenerator";
import { normalizeResumeForExport } from "@/lib/export/docNormalizer";
import {
  buildFittedResumeProjectFromVaultEntry,
  findMatchingProjectInDoc,
  insertFittedProjectIntoDoc,
} from "@/lib/tailoring/vaultProjectBuilder";
import { estimateA4DensityUnits, getA4TargetUnits } from "@/lib/editor/onePageA4Budgeter";
import { BankEntry } from "@/types/bank";
import { ResumeDoc } from "@/types/resume";

describe("Milestone M4: Resume Editor, Templates & Export Verification", () => {
  const sampleDoc: ResumeDoc = {
    schemaVersion: 1,
    documentId: "res_test_1",
    versionId: "ver_test_1",
    profile: {
      name: "Jordan Lee",
      fullName: "Jordan Lee",
      headline: "Principal Systems Architect",
      summary: "Accomplished architect with 10+ years designing distributed high-concurrency systems.",
      email: "jordan.lee@example.com",
      phone: "+1 555-0182",
      location: "Austin, TX",
      links: [{ label: "GitHub", url: "https://github.com/jordanlee" }],
    },
    sections: [],
    template: {
      id: "classic-ats",
      version: "1.0",
      theme: {},
    },
    page: {
      size: "LETTER",
      targetPages: 1,
    },
    metadata: {
      createdAt: new Date().toISOString(),
    },
    experience: [
      {
        id: "exp_1",
        company: "Stripe",
        position: "Staff Software Engineer",
        startDate: "2021",
        endDate: null,
        isCurrent: true,
        location: "Remote",
        bullets: [
          {
            id: "b_1",
            text: "Engineered distributed settlement pipeline processing $50M daily with 99.999% reliability.",
            provenance: "bank",
            sourceBulletIds: ["src_b1"],
            sourceFactIds: ["src_f1"],
            validatorStatus: "passed",
          },
        ],
      },
    ],
    education: [
      {
        id: "edu_1",
        institution: "Carnegie Mellon University",
        degree: "M.S.",
        field: "Computer Science",
        startDate: "2015",
        endDate: "2017",
      },
    ],
    skills: [{ name: "Distributed Systems" }, { name: "Rust" }, { name: "Go" }],
    projects: [
      {
        id: "proj_1",
        name: "AsyncRaft",
        role: "Creator",
        url: "https://github.com/jordanlee/asyncraft",
        description: "Zero-dependency Raft consensus implementation in Rust.",
        bullets: [
          {
            id: "pb_1",
            text: "Achieved sub-millisecond roundtrips with io_uring networking.",
            provenance: "manual",
            sourceBulletIds: [],
            sourceFactIds: [],
            validatorStatus: "not_applicable",
          },
        ],
      },
    ],
    certifications: [
      {
        id: "cert_1",
        name: "AWS Certified Solutions Architect - Professional",
        issuer: "Amazon Web Services",
        issueDate: "2023",
      },
    ],
  };

  // 1. ResumeDocStore Tests
  describe("ResumeDocStore Reactive State & Undo/Redo", () => {
    it("updates profile and tracks history stack", () => {
      const store = new ResumeDocStore(sampleDoc);
      expect(store.getState().isDirty).toBe(false);

      store.updateProfile({ headline: "Senior Fellow" });
      expect(store.getState().doc.profile.headline).toBe("Senior Fellow");
      expect(store.getState().isDirty).toBe(true);
      expect(store.getState().past.length).toBe(1);

      // Undo
      store.undo();
      expect(store.getState().doc.profile.headline).toBe("Principal Systems Architect");
      expect(store.getState().future.length).toBe(1);

      // Redo
      store.redo();
      expect(store.getState().doc.profile.headline).toBe("Senior Fellow");
    });

    it("adds and updates experience bullets", () => {
      const store = new ResumeDocStore(sampleDoc);
      store.addExperienceBullet("exp_1", {
        id: "b_new",
        text: "New verified bullet.",
        provenance: "manual",
        sourceBulletIds: [],
        sourceFactIds: [],
        validatorStatus: "not_applicable",
      });

      const exp = store.getState().doc.experience?.find((e) => e.id === "exp_1");
      expect(exp?.bullets.length).toBe(2);
      expect(exp?.bullets[1].text).toBe("New verified bullet.");

      store.updateExperienceBullet("exp_1", "b_new", "Updated text.");
      const updatedExp = store.getState().doc.experience?.find((e) => e.id === "exp_1");
      expect(updatedExp?.bullets[1].text).toBe("Updated text.");
    });
  });

  // 2. ATS Linter Tests
  describe("AtsLinter Rules & Audit Scoring", () => {
    it("produces high ATS score for fully evidenced and well-formatted resume", () => {
      const report = AtsLinter.lint(sampleDoc);
      expect(report.score).toBeGreaterThanOrEqual(80);
      expect(report.passedChecks.some((c) => c.includes("Valid email"))).toBe(true);
      expect(report.passedChecks.some((c) => c.includes("Chronological experience"))).toBe(true);
    });

    it("detects missing contact details and passive verbs", () => {
      const badDoc: ResumeDoc = {
        ...sampleDoc,
        profile: {
          ...sampleDoc.profile,
          name: "",
          fullName: "",
          email: "invalid-email",
        },
        experience: [
          {
            id: "exp_bad",
            company: "Acme",
            position: "Developer",
            startDate: "2020",
            bullets: [
              {
                id: "b_bad",
                text: "Responsible for writing backend code.",
                provenance: "manual",
                sourceBulletIds: [],
                sourceFactIds: [],
                validatorStatus: "not_applicable",
              },
            ],
          },
        ],
      };

      const report = AtsLinter.lint(badDoc);
      expect(report.score).toBeLessThan(70);
      expect(report.issues.some((i) => i.rule === "CONTACT_FULLNAME")).toBe(true);
      expect(report.issues.some((i) => i.rule === "CONTACT_EMAIL")).toBe(true);
      expect(report.issues.some((i) => i.rule === "ACTION_VERB")).toBe(true);
    });
  });

  // 3. Auto-Fit Ladder Tests
  describe("AutoFitLadder Deterministic Steps", () => {
    it("respects typography floors and reduces margins on higher steps", () => {
      const step1 = AutoFitLadder.evaluateFit(sampleDoc, 1);
      expect(step1.fontSizePt).toBe(10.5);
      expect(step1.marginInches).toBe(0.75);

      const step5 = AutoFitLadder.evaluateFit(sampleDoc, 5);
      expect(step5.marginInches).toBe(0.5);
      expect(step5.fontSizePt).toBeGreaterThanOrEqual(9.0); // Never below 9pt floor
    });

    it("computes canonical A4 page dimensions and scales overflowing layouts cleanly", () => {
      const a4Dims = getPageDimensions({ ...sampleDoc, page: { size: "A4", targetPages: 1 } });
      expect(a4Dims.isA4).toBe(true);
      expect(a4Dims.pageWidthPx).toBe(794);
      expect(a4Dims.pageHeightPx).toBe(1123);

      const gridStep = AutoFitLadder.recommendedStepForOnePage({
        ...sampleDoc,
        template: { id: "luxurious-grid", version: "1.0", theme: {} },
      });
      expect(gridStep).toBeGreaterThanOrEqual(1);

      const tightened = AutoFitLadder.computeTighterParams(
        { fontSizePt: 10, lineHeight: 1.32, sectionGapRem: 0.75, marginInches: 0.5 },
        1350,
        1123
      );
      expect(tightened.fontSizePt).toBeLessThan(10);
      expect(tightened.fontSizePt).toBeGreaterThanOrEqual(7.2);
      expect(tightened.lineHeight).toBeLessThan(1.32);
      expect(tightened.marginInches).toBeLessThan(0.5);
    });

    it("generates a single-page A4 PDF blob even with rich content", () => {
      const a4Doc: ResumeDoc = {
        ...sampleDoc,
        page: { size: "A4", targetPages: 1 },
      };
      const pdfBlob = generateResumePdfBlob(a4Doc);
      expect(pdfBlob).toBeDefined();
      expect(pdfBlob.size).toBeGreaterThan(1000);
    });

    it("fills full A4 height with readable typography (no bottom void or micro-font collapse) across dense resumes", async () => {
      const richDenseDoc: ResumeDoc = {
        schemaVersion: 1,
        documentId: "res_dense_fill",
        versionId: "ver_dense_fill",
        profile: {
          name: "Abhishek Jose",
          fullName: "Abhishek Jose",
          headline: "Third-year Computer Engineering student",
          summary:
            "Third-year Computer Engineering student who likes building things that actually get used. Worked across full-stack development, AI/ML, GenAI, and backend systems, from building products independently to developing technology for college events and hackathons.",
          email: "abhishekjose780@gmail.com",
          phone: "7738969557",
          location: "Navi Mumbai",
          links: [
            { label: "GitHub", url: "https://github.com/abhishek" },
            { label: "LinkedIn", url: "https://linkedin.com/in/abhishek" },
          ],
        },
        sections: [],
        template: { id: "dense-single-page", version: "1.0", theme: {} },
        page: { size: "A4", targetPages: 1 },
        metadata: { createdAt: "2026-12-01T00:00:00.000Z" },
        skills: [
          { name: "Python", category: "Languages" },
          { name: "TypeScript", category: "Languages" },
          { name: "SQL", category: "Languages" },
          { name: "Cloudflare Workers", category: "Cloud & Deployment" },
          { name: "Docker", category: "Cloud & Deployment" },
          { name: "PostgreSQL", category: "Databases & Tools" },
          { name: "Redis", category: "Databases & Tools" },
          { name: "LLMs", category: "AI & GenAI" },
          { name: "RAG", category: "AI & GenAI" },
          { name: "AI Agents", category: "AI & GenAI" },
          { name: "Next.js", category: "Web & Backend" },
          { name: "FastAPI", category: "Web & Backend" },
        ],
        experience: [
          {
            id: "e1",
            company: "FRCRCE Bandra",
            position: "Technical Intern",
            startDate: "2026-07-01",
            isCurrent: true,
            bullets: [
              { id: "b1", text: "Engineered an edge-native curriculum management platform for authoring, versioning, and automated PDF generation.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
              { id: "b2", text: "Built a serverless platform using Next.js, Cloudflare Workers, D1, R2, Queues, and headless Chromium.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
            ],
          },
          {
            id: "e2",
            company: "GDG CRCE",
            position: "Technical Lead",
            startDate: "2026-05-01",
            isCurrent: true,
            bullets: [
              { id: "b3", text: "Optimized backend throughput by implementing Redis distributed locks and PostgreSQL pooling at <500ms p95 latency.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
              { id: "b4", text: "Architected end-to-end hackathon infrastructure for 259 online and 52 offline finalist teams with sub-second lock-in.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
              { id: "b5", text: "Coordinated registration and operations for Bit n Build supporting 1,500+ participants and 680+ teams.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
            ],
          },
          {
            id: "e3",
            company: "GDSC CRCE",
            position: "Technical Associate",
            startDate: "2025-06-01",
            endDate: "2026-05-01",
            bullets: [
              { id: "b6", text: "Organised Bit n Build, coordinating teams, college outreach, and 1000+ participants across colleges.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
              { id: "b7", text: "Built event infrastructure using Next.js + Prisma, including the council website and startup launchpad portal.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
            ],
          },
        ],
        projects: [
          {
            id: "p1",
            name: "ideOS — Cross-IDE Development Continuity Layer",
            bullets: [
              { id: "p1s", text: "Node.js | SQLite | MCP | Cloudflare Workers", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
              { id: "p1b1", text: "Published ideos-cli on npm driving 1,200+ downloads with cross-platform CI testing.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
              { id: "p1b2", text: "Architected an Anthropic MCP server over stdio JSON-RPC 2.0 across 13+ AI IDEs.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
            ],
          },
          {
            id: "p2",
            name: "Nyaaya AI — Legal Awareness Platform",
            bullets: [
              { id: "p2s", text: "Next.js | Groq | RAG | Embeddings | NLP", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
              { id: "p2b1", text: "Built an AI-powered platform converting complex legal information into scenario-based plain guidance.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
              { id: "p2b2", text: "Implemented LLM-powered retrieval and NLP workflows for grounded legal Q&A.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
            ],
          },
          {
            id: "p3",
            name: "Hangout — Group Itinerary Planner",
            bullets: [
              { id: "p3s", text: "Next.js | Cloudflare D1 | Groq | Python", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
              { id: "p3b1", text: "Built a collaborative planner computing feasible multi-location trips under budget constraints.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
            ],
          },
        ],
        education: [
          { id: "edu1", institution: "Fr. Conceicao Rodrigues College of Engineering", degree: "B.E. in Computer Engineering", startDate: "", endDate: "2028-05-28" },
        ],
        awards: [{ id: "aw1", name: "2x Hackathon Winner — Pixels Sies, PKP Hacks", issuer: "" }],
        certifications: [{ id: "c1", name: "Supervised ML: Regression & Classification", issuer: "Coursera" }],
      };

      const renderResult = renderResumePdfWithMetrics(richDenseDoc);
      expect(renderResult.overflowed).toBe(false);
      expect(renderResult.usedPreset.basePt).toBeGreaterThanOrEqual(9.0);
      expect(renderResult.fillRatio).toBeGreaterThanOrEqual(0.84);
      expect(renderResult.fillRatio).toBeLessThanOrEqual(0.985);

      const recommendedDenseStep = AutoFitLadder.recommendedStepForOnePage(richDenseDoc);
      expect(recommendedDenseStep).toBeLessThan(8);

      const expandedShort = AutoFitLadder.computeExpandedParams(
        { fontSizePt: 9.5, lineHeight: 1.2, sectionGapRem: 0.5, marginInches: 0.42 },
        760,
        1123
      );
      expect(expandedShort.fontSizePt).toBeGreaterThan(9.5);
      expect(expandedShort.lineHeight).toBeGreaterThan(1.2);
      expect(expandedShort.sectionGapRem).toBeGreaterThan(0.5);

      // Verify Bold Helvetica/Times Helvetica-Bold font switching is emitted for bold skill group headers
      const pdfBytes = Buffer.from(await renderResult.blob.arrayBuffer()).toString("latin1");
      expect(pdfBytes).toContain("Times-Bold");
      expect(pdfBytes).toContain("Languages:");
      expect(pdfBytes).toContain("AI & GenAI:");

      // Verify downloaded PDF/DOCX/TXT filenames stay short & clean (never massive prose sentences)
      expect(buildResumePdfFilename(richDenseDoc, { resumeTitle: "Tailored resume" })).toBe(
        "Abhishek_Resume.pdf"
      );
      expect(
        buildResumePdfFilename(richDenseDoc, {
          resumeTitle:
            "Forward Deployed Engineer Intern at Lunar Applied AI Lab working on manufacturing data pipelines in Gurgaon",
        })
      ).toBe("Abhishek_Forward_Deployed_Engineer.pdf");
      expect(
        buildResumeExportFilename(richDenseDoc, "docx", {
          resumeTitle: "Minimum qualifications: Currently enrolled in a computer engineering program",
        })
      ).toBe("Abhishek_Resume.docx");
    });
  });

  // 4. PlainTextSerializer Tests
  describe("PlainTextSerializer Clean Export", () => {
    it("serializes all sections into clean readable plain text", () => {
      const text = PlainTextSerializer.serialize(sampleDoc);
      expect(text).toContain("JORDAN LEE");
      expect(text).toContain("jordan.lee@example.com");
      expect(text).toContain("PROFESSIONAL EXPERIENCE");
      expect(text).toContain("Stripe");
      expect(text).toContain("$50M daily");
      expect(text).toContain("EDUCATION");
      expect(text).toContain("Carnegie Mellon University");
      expect(text).toContain("TECHNICAL & PROFESSIONAL SKILLS");
    });
  });

  // 5. DocxGenerator Tests
  describe("DocxGenerator Client-Side Blob Generation", () => {
    it("generates a valid DOCX blob from canonical ResumeDoc", async () => {
      const blob = await DocxGenerator.generateDocxBlob(sampleDoc);
      expect(blob).toBeDefined();
      expect(blob.size).toBeGreaterThan(1000);
      expect(blob.type).toContain("wordprocessingml");
    });
  });

  // 6. Bullet Newline Gap Fix & Career Vault Project Picker Fitting Tests
  describe("Bullet Newline Gap Prevention & Vault Project Fitting", () => {
    it("strips embedded/trailing newlines and blank bullets so PDF vertical height has zero blank gaps", () => {
      const cleanDoc: ResumeDoc = {
        ...sampleDoc,
        projects: [
          {
            id: "hangout_proj",
            name: "Hangout — Group Itinerary Planner",
            bullets: [
              {
                id: "b1",
                text: "Built a collaborative itinerary planner that uses group preferences, budgets, locations, and travel constraints to generate personalized outings.",
                provenance: "manual",
                sourceBulletIds: [],
                sourceFactIds: [],
                validatorStatus: "not_applicable",
              },
              {
                id: "b2",
                text: "Implemented itinerary optimization and constraint-based recommendation logic to generate feasible multi-location plans.",
                provenance: "manual",
                sourceBulletIds: [],
                sourceFactIds: [],
                validatorStatus: "not_applicable",
              },
            ],
          },
        ],
      };

      const dirtyDoc: ResumeDoc = {
        ...cleanDoc,
        projects: [
          {
            id: "hangout_proj",
            name: "Hangout — Group Itinerary Planner",
            bullets: [
              {
                id: "b1",
                text: "Built a collaborative itinerary planner that uses group preferences, budgets, locations, and travel constraints to generate personalized outings.\n\n",
                provenance: "manual",
                sourceBulletIds: [],
                sourceFactIds: [],
                validatorStatus: "not_applicable",
              },
              {
                id: "b_blank",
                text: "\n   \n",
                provenance: "manual",
                sourceBulletIds: [],
                sourceFactIds: [],
                validatorStatus: "not_applicable",
              },
              {
                id: "b2",
                text: "\nImplemented itinerary optimization and constraint-based recommendation logic to generate feasible multi-location plans.\n",
                provenance: "manual",
                sourceBulletIds: [],
                sourceFactIds: [],
                validatorStatus: "not_applicable",
              },
            ],
          },
        ],
      };

      const normalized = normalizeResumeForExport(dirtyDoc);
      expect(normalized.projects[0].bullets).toHaveLength(2);
      expect(normalized.projects[0].bullets[0].text).not.toContain("\n");
      expect(normalized.projects[0].bullets[1].text).not.toContain("\n");

      const cleanPdf = renderResumePdfWithMetrics(cleanDoc);
      const dirtyPdf = renderResumePdfWithMetrics(dirtyDoc);
      expect(dirtyPdf.endY).toBeCloseTo(cleanPdf.endY, 2);

      // ResumeDocStore also prevents saving newlines on edits/loads
      const store = new ResumeDocStore(dirtyDoc);
      expect(store.getState().doc.projects![0].bullets[0].text).not.toContain("\n");
      store.updateProjectBullet("hangout_proj", "b2", "Line A\n\nLine B\n");
      expect(store.getState().doc.projects![0].bullets[2].text).toBe("Line A Line B ");
    });

    it("inserts a selected Career Vault project cleanly with stack line and A4-fitted points", () => {
      const vaultHangout: BankEntry = {
        id: "vault_hangout",
        userId: "u1",
        entryType: "project",
        title: "Hangout — Group Itinerary Planner",
        organization: null,
        location: null,
        isCurrent: false,
        descriptionContext: "Collaborative group travel planner",
        visibility: "resume",
        verificationStatus: "user_verified",
        sortOrder: 2,
        rowVersion: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        bullets: [
          {
            id: "vb_stack",
            userId: "u1",
            entryId: "vault_hangout",
            text: "Next.js | Cloudflare D1 | Groq | Python",
            visibility: "resume",
            verificationStatus: "user_verified",
            usagePolicy: "eligible",
            sortOrder: 0,
            rowVersion: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "vb_1",
            userId: "u1",
            entryId: "vault_hangout",
            text: "Built a collaborative itinerary planner that uses group preferences, budgets, locations, and travel constraints.\n",
            visibility: "resume",
            verificationStatus: "user_verified",
            usagePolicy: "eligible",
            sortOrder: 1,
            rowVersion: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "vb_2",
            userId: "u1",
            entryId: "vault_hangout",
            text: "Implemented itinerary optimization and constraint-based recommendation logic on Cloudflare D1.",
            visibility: "resume",
            verificationStatus: "user_verified",
            usagePolicy: "eligible",
            sortOrder: 2,
            rowVersion: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
          {
            id: "vb_3",
            userId: "u1",
            entryId: "vault_hangout",
            text: "Designed edge APIs supporting sub-200ms collaborative updates within free-tier infrastructure limits.",
            visibility: "resume",
            verificationStatus: "user_verified",
            usagePolicy: "eligible",
            sortOrder: 3,
            rowVersion: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      };

      const built = buildFittedResumeProjectFromVaultEntry(vaultHangout, {
        jdKeywords: ["Next.js", "Cloudflare D1", "Python"],
        maxAchievementBullets: 2,
      });
      expect(built.name).toBe("Hangout — Group Itinerary Planner");
      expect(built.bullets[0].text).toBe("Next.js | Cloudflare D1 | Groq | Python");
      expect(built.bullets).toHaveLength(3); // stack line + 2 fitted points
      expect(built.bullets.every((b) => !b.text.includes("\n"))).toBe(true);

      const baseDraft: ResumeDoc = {
        ...sampleDoc,
        page: { size: "A4", targetPages: 1 },
        skills: [
          { name: "Next.js", category: "Web" },
          { name: "Python", category: "Languages" },
        ],
        projects: [
          {
            id: "proj_ideos",
            name: "ideOS — Cross-IDE Continuity Layer",
            bullets: [
              { id: "s1", text: "Node.js | SQLite | MCP", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
              { id: "p1b", text: "Published ideos-cli on npm driving 1,200+ downloads.", provenance: "bank", sourceBulletIds: [], sourceFactIds: [], validatorStatus: "passed" },
            ],
          },
        ],
      };

      expect(findMatchingProjectInDoc(baseDraft, vaultHangout)).toBeUndefined();

      const nextDoc = insertFittedProjectIntoDoc(baseDraft, vaultHangout);
      expect(nextDoc.projects).toHaveLength(2);
      const matched = findMatchingProjectInDoc(nextDoc, vaultHangout);
      expect(matched).toBeDefined();
      expect(matched!.bullets[0].text).toBe("Next.js | Cloudflare D1 | Groq | Python");
      expect(estimateA4DensityUnits(nextDoc)).toBeLessThanOrEqual(getA4TargetUnits(nextDoc));

      const pdfResult = renderResumePdfWithMetrics(nextDoc);
      expect(pdfResult.overflowed).toBe(false);

      // Re-fitting in-place replaces without duplicating
      const refittedDoc = insertFittedProjectIntoDoc(nextDoc, vaultHangout, {
        replaceProjectId: matched!.id,
      });
      expect(refittedDoc.projects).toHaveLength(2);
    });
  });
});
