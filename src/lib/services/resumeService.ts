import { db } from "../db/client";
import {
  resumeDocuments,
  resumeVersions,
  jobs,
  jdAnalyses,
  aiRuns,
  users,
  bankEntries,
  achievementBullets,
} from "../db/schema";
import { eq, and, desc, asc, sql, isNull } from "drizzle-orm";
import { ResumeDoc } from "@/types/resume";
import { createHash } from "crypto";
import { PlainTextSerializer } from "../export/plainTextSerializer";
import { DocxGenerator } from "../export/docxGenerator";
import { buildResumeExportFilename } from "../export/pdfGenerator";
import { UsageLimitService } from "./usageLimitService";
import { SettingsService } from "./settingsService";
import { VersionService } from "./versionService";
import { mergeMissingUserLinksIntoDoc, type UserProfileLinkSeed } from "../export/linkUtils";
import { type ExportLinkMode } from "../export/linkUtils";
import { BulletRetriever } from "../tailoring/bulletRetriever";
import {
  adaptSummaryForRole,
  extractCanonicalJdKeywords,
  extractOrderedSkillsFromVault,
  extractProfileSummaryFromEntries,
  normalizeDistinctAwardIssuer,
  selectExperienceBulletsForRole,
  selectProjectAnglePoints,
  sortProjectsByConfidenceAndRelevance,
} from "../tailoring/projectAngleSelector";
import { sanitizeRoleTitle } from "../scoring/roleFitInsight";
import { compareReverseChronological, sortResumeDocChronologically } from "../utils/resumeOrderUtils";
import { budgetResumeForOnePageA4 } from "../editor/onePageA4Budgeter";
import { JDAnalysis } from "@/types/job";
import { BankEntry, AchievementBullet } from "@/types/bank";
import { BANK_ENTRY_COLUMNS, ACHIEVEMENT_BULLET_COLUMNS } from "../db/projections";

export class ResumeService {
  /**
   * Lists all resume documents for a user
   */
  static async listResumes(userId: string) {
    return await db
      .select({
        id: resumeDocuments.id,
        userId: resumeDocuments.userId,
        title: resumeDocuments.title,
        baseResumeId: resumeDocuments.baseResumeId,
        jobId: resumeDocuments.jobId,
        rowVersion: resumeDocuments.rowVersion,
        createdAt: resumeDocuments.createdAt,
        updatedAt: resumeDocuments.updatedAt,
      })
      .from(resumeDocuments)
      .where(eq(resumeDocuments.userId, userId))
      .orderBy(desc(resumeDocuments.updatedAt))
      .limit(100);
  }

  /**
   * Retrieves a resume document along with its latest working version,
   * hydrating normalized profile/account links onto existing drafted resumes.
   */
  static async getResume(
    userId: string,
    resumeId: string,
    options?: { includeVersions?: boolean }
  ) {
    const [docs, versions, userRows, versionHistory] = await Promise.all([
      db
        .select({
          id: resumeDocuments.id,
          userId: resumeDocuments.userId,
          title: resumeDocuments.title,
          baseResumeId: resumeDocuments.baseResumeId,
          jobId: resumeDocuments.jobId,
          rowVersion: resumeDocuments.rowVersion,
          createdAt: resumeDocuments.createdAt,
          updatedAt: resumeDocuments.updatedAt,
        })
        .from(resumeDocuments)
        .where(and(eq(resumeDocuments.userId, userId), eq(resumeDocuments.id, resumeId)))
        .limit(1),
      db
        .select({
          id: resumeVersions.id,
          userId: resumeVersions.userId,
          resumeDocumentId: resumeVersions.resumeDocumentId,
          parentVersionId: resumeVersions.parentVersionId,
          versionNumber: resumeVersions.versionNumber,
          versionKind: resumeVersions.versionKind,
          resumeDocJson: resumeVersions.resumeDocJson,
          contentHash: resumeVersions.contentHash,
          templateId: resumeVersions.templateId,
          templateVersion: resumeVersions.templateVersion,
          themeJson: resumeVersions.themeJson,
          pageSize: resumeVersions.pageSize,
          targetPages: resumeVersions.targetPages,
          rowVersion: resumeVersions.rowVersion,
          createdBy: resumeVersions.createdBy,
          createdAt: resumeVersions.createdAt,
          finalizedAt: resumeVersions.finalizedAt,
          immutableAt: resumeVersions.immutableAt,
        })
        .from(resumeVersions)
        .where(and(eq(resumeVersions.userId, userId), eq(resumeVersions.resumeDocumentId, resumeId)))
        .orderBy(desc(resumeVersions.versionNumber))
        .limit(1),
      db
        .select({
          displayName: users.displayName,
          email: users.email,
          contactEmail: users.contactEmail,
          phone: users.phone,
          location: users.location,
          headline: users.headline,
          githubUrl: users.githubUrl,
          linkedinUrl: users.linkedinUrl,
          portfolioUrl: users.portfolioUrl,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
      options?.includeVersions ? VersionService.listVersions(userId, resumeId) : Promise.resolve(undefined),
    ]);

    if (docs.length === 0) return null;

    const doc = docs[0];
    const userProfile: UserProfileLinkSeed | null = userRows[0] || null;
    const rawLatestVersion = versions.length > 0 ? versions[0] : null;
    const latestVersion = rawLatestVersion
      ? {
          ...rawLatestVersion,
          resumeDocJson: mergeMissingUserLinksIntoDoc(
            rawLatestVersion.resumeDocJson as unknown as ResumeDoc,
            userProfile
          ) as unknown as typeof rawLatestVersion.resumeDocJson,
        }
      : null;

    return {
      document: doc,
      latestVersion,
      ...(userProfile ? { userProfile } : {}),
      ...(versionHistory ? { versions: versionHistory } : {}),
    };
  }

  /**
   * Assembles a role-tailored, reverse-chronological, Vault-ordered one-page starter doc
   * whenever createResume is called without an explicit initialDoc (e.g. from /jobs/[id]).
   */
  static async assembleInitialDocFromVault(userId: string, jobId?: string | null): Promise<Partial<ResumeDoc>> {
    const [[user], jdRows, jobRows, aiRunRows, entriesRaw, bulletsRaw] = await Promise.all([
      db
        .select({
          displayName: users.displayName,
          email: users.email,
          contactEmail: users.contactEmail,
          phone: users.phone,
          location: users.location,
          headline: users.headline,
          githubUrl: users.githubUrl,
          linkedinUrl: users.linkedinUrl,
          portfolioUrl: users.portfolioUrl,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
      jobId
        ? db
          .select({ analysisJson: jdAnalyses.analysisJson })
          .from(jdAnalyses)
          .where(and(eq(jdAnalyses.userId, userId), eq(jdAnalyses.jobId, jobId)))
          .orderBy(desc(jdAnalyses.createdAt))
          .limit(1)
        : Promise.resolve([]),
      jobId
        ? db
          .select({ title: jobs.title, rawText: jobs.rawText })
          .from(jobs)
          .where(and(eq(jobs.userId, userId), eq(jobs.id, jobId)))
          .limit(1)
        : Promise.resolve([]),
      jobId
        ? db
          .select({ validatorReportJson: aiRuns.validatorReportJson })
          .from(aiRuns)
          .where(and(eq(aiRuns.userId, userId), eq(aiRuns.jobId, jobId)))
          .orderBy(desc(aiRuns.createdAt))
          .limit(1)
        : Promise.resolve([]),
      db
        .select(BANK_ENTRY_COLUMNS)
        .from(bankEntries)
        .where(and(eq(bankEntries.userId, userId), isNull(bankEntries.deletedAt)))
        .limit(250),
      db
        .select(ACHIEVEMENT_BULLET_COLUMNS)
        .from(achievementBullets)
        .where(and(eq(achievementBullets.userId, userId), isNull(achievementBullets.deletedAt)))
        .orderBy(asc(achievementBullets.sortOrder), asc(achievementBullets.id))
        .limit(1500),
    ]);

    if (entriesRaw.length === 0) return {};

    const rewriteByBulletId = new Map<string, string>();
    const reportResults = (aiRunRows[0]?.validatorReportJson as any)?.results || [];
    for (const r of reportResults) {
      if (r?.bulletId && r?.validatorStatus === "passed" && r?.rewrittenText) {
        rewriteByBulletId.set(r.bulletId, r.rewrittenText);
      }
    }

    const bulletsByEntry = new Map<string, AchievementBullet[]>();
    for (const b of bulletsRaw) {
      const list = bulletsByEntry.get(b.entryId) || [];
      list.push(b as unknown as AchievementBullet);
      bulletsByEntry.set(b.entryId, list);
    }

    const fullEntries: BankEntry[] = entriesRaw.map((e) => ({
      ...(e as unknown as BankEntry),
      bullets: bulletsByEntry.get(e.id) || [],
    }));

    const jdAnalysis = jdRows[0]?.analysisJson as unknown as JDAnalysis | undefined;
    const jdKeywords = jdAnalysis
      ? extractCanonicalJdKeywords([
          ...(jdAnalysis.keywords || []).map((k) => k.canonical),
          ...(jdAnalysis.role?.domain || []),
        ])
      : [];
    const sanitizedJdTitle = sanitizeRoleTitle(
      jdAnalysis?.role?.title || jobRows[0]?.title,
      jobRows[0]?.rawText
    );
    const jdTitle = sanitizedJdTitle !== "Target Role" ? sanitizedJdTitle : undefined;
    const relevanceMap = new Map<string, number>();

    if (jdAnalysis) {
      const retrieval = BulletRetriever.retrieveCandidates(fullEntries, jdAnalysis, 4200);
      for (const c of retrieval.candidates) {
        relevanceMap.set(c.bullet.id, c.scoreBreakdown.totalScore);
      }
    }

    const links: Array<{ label: string; url: string }> = [];
    if (user?.githubUrl) links.push({ label: "GitHub", url: user.githubUrl });
    if (user?.linkedinUrl) links.push({ label: "LinkedIn", url: user.linkedinUrl });
    if (user?.portfolioUrl) links.push({ label: "Portfolio", url: user.portfolioUrl });

    const headlineText = (user?.headline || "").trim();
    const rawNarrativeSummary = extractProfileSummaryFromEntries(fullEntries, headlineText);
    const narrativeSummary = adaptSummaryForRole({
      rawSummary: rawNarrativeSummary,
      headline: headlineText,
      entries: fullEntries,
      jdKeywords,
      jdTitle,
    });

    const selectBulletsForEntry = (
      entry: BankEntry,
      maxBullets: number,
      avoidCoveredTexts?: string[]
    ) => {
      const eligible = (entry.bullets || []).filter((b) => b.usagePolicy !== "never_use");
      if (entry.entryType === "experience") {
        return selectExperienceBulletsForRole({
          bullets: eligible,
          jdKeywords,
          jdTitle,
          maxBullets,
          avoidCoveredTexts,
        });
      }
      if (!jdAnalysis || eligible.length <= maxBullets) {
        return eligible.slice(0, maxBullets);
      }
      const topByRole = [...eligible]
        .sort((a, b) => (relevanceMap.get(b.id) ?? 0) - (relevanceMap.get(a.id) ?? 0) || (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
        .slice(0, maxBullets);

      return topByRole.sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    };

    const coveredExpTexts: string[] = [];
    const experience = fullEntries
      .filter((e) => e.entryType === "experience")
      .sort(compareReverseChronological)
      .slice(0, 3)
      .map((e, idx) => {
        const chosenBullets = selectBulletsForEntry(
          e,
          idx <= 1 ? 4 : 3,
          idx > 0 ? [...coveredExpTexts] : undefined
        ).map((b) => {
          const adapted = rewriteByBulletId.get(b.id);
          const cleanText = (adapted || b.text).replace(/\s+/g, " ").trim();
          return {
            id: b.id,
            text: cleanText,
            provenance: adapted ? ("ai-rewrite" as const) : ("bank" as const),
            sourceBulletIds: [b.id],
            sourceFactIds: [],
            validatorStatus: adapted ? ("passed" as const) : ("not_applicable" as const),
          };
        });
        coveredExpTexts.push(...chosenBullets.map((b) => b.text));
        return {
          id: e.id,
          company: e.organization || "",
          position: e.title,
          startDate: e.startDate || "",
          endDate: e.endDate || null,
          isCurrent: Boolean(e.isCurrent),
          location: e.location || undefined,
          bullets: chosenBullets,
        };
      });

    const sortedProjectEntries = sortProjectsByConfidenceAndRelevance(
      fullEntries
        .filter((e) => e.entryType === "project")
        .map((e) => ({
          ...e,
          bullets: (e.bullets || []).filter((b) => b.usagePolicy !== "never_use"),
        })),
      jdKeywords,
      jdTitle
    );

    const projects = sortedProjectEntries
      .slice(0, 4)
      .map((e, idx) => {
        const eligibleBullets = (e.bullets || []).map((b) => ({
          ...b,
          adaptedText: rewriteByBulletId.get(b.id) || b.text,
          wasAdapted: rewriteByBulletId.has(b.id),
        }));
        const bulletByText = new Map(eligibleBullets.map((b) => [b.adaptedText.trim(), b]));
        const angleSelection = selectProjectAnglePoints({
          title: e.title,
          descriptionContext: e.descriptionContext,
          bullets: eligibleBullets.map((b) => ({
            id: b.id,
            text: b.adaptedText,
            sortOrder: b.sortOrder,
            relevanceScore: relevanceMap.get(b.id) ?? 0,
          })),
          jdKeywords,
          jdTitle,
          confidenceRank: typeof e.sortOrder === "number" ? e.sortOrder : idx,
          maxBullets: idx <= 1 ? 3 : 2,
        });

        return {
          id: e.id,
          name: e.title,
          role: e.organization || undefined,
          description: e.descriptionContext || undefined,
          confidenceRank: typeof e.sortOrder === "number" ? e.sortOrder : idx,
          bullets: angleSelection.bullets.map((text, bIdx) => {
            const matchedBullet = bulletByText.get(text.trim());
            return {
              id: matchedBullet?.id || `${e.id}_ctx_${bIdx}`,
              text,
              provenance: matchedBullet?.wasAdapted ? ("ai-rewrite" as const) : ("bank" as const),
              sourceBulletIds: matchedBullet ? [matchedBullet.id] : [],
              sourceFactIds: [],
              validatorStatus: matchedBullet?.wasAdapted
                ? ("passed" as const)
                : ("not_applicable" as const),
            };
          }),
        };
      });

    const education = fullEntries
      .filter((e) => e.entryType === "education")
      .sort(compareReverseChronological)
      .map((e) => ({
        id: e.id,
        institution: e.organization || e.title,
        degree: e.title,
        startDate: e.startDate || "",
        endDate: e.endDate || (e.isCurrent ? "Present" : ""),
      }));

    const orderedSkills = extractOrderedSkillsFromVault(fullEntries, jdKeywords);

    const certifications = fullEntries
      .filter((e) => e.entryType === "certification")
      .map((c) => ({
        id: c.id,
        name: c.title,
        issuer: c.organization || "",
        issueDate: c.startDate || c.endDate || undefined,
      }));

    const awards = fullEntries
      .filter((e) => e.entryType === "award")
      .map((a) => ({
        id: a.id,
        name: a.title,
        issuer: normalizeDistinctAwardIssuer(a.title, a.organization || (a.bullets?.[0]?.text ?? "")),
        issueDate: a.startDate || a.endDate || undefined,
      }));

    return {
      profile: {
        name: user?.displayName || "",
        fullName: user?.displayName || "",
        headline: headlineText,
        summary: narrativeSummary,
        email: user?.contactEmail || user?.email || "",
        phone: user?.phone || "",
        location: user?.location || "",
        links,
      },
      experience,
      projects,
      education,
      skills: orderedSkills,
      certifications,
      awards,
    };
  }

  /**
   * Creates a new resume document and an initial version
   */
  static async createResume(
    userId: string,
    title: string,
    jobId?: string | null,
    initialDoc?: Partial<ResumeDoc>
  ) {
    const docId = `res_${crypto.randomUUID()}`;
    const versionId = `ver_${crypto.randomUUID()}`;
    const [userDefaults, resolvedDocSeed, jdRows, userProfileRows] = await Promise.all([
      SettingsService.getUserSettings(userId),
      initialDoc
        ? Promise.resolve(initialDoc)
        : jobId
          ? this.assembleInitialDocFromVault(userId, jobId)
          : Promise.resolve(undefined),
      jobId
        ? db
          .select({ analysisJson: jdAnalyses.analysisJson })
          .from(jdAnalyses)
          .where(and(eq(jdAnalyses.userId, userId), eq(jdAnalyses.jobId, jobId)))
          .orderBy(desc(jdAnalyses.createdAt))
          .limit(1)
        : Promise.resolve([]),
      db
        .select({
          displayName: users.displayName,
          email: users.email,
          contactEmail: users.contactEmail,
          phone: users.phone,
          location: users.location,
          headline: users.headline,
          githubUrl: users.githubUrl,
          linkedinUrl: users.linkedinUrl,
          portfolioUrl: users.portfolioUrl,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
    ]);
    const jdAnalysis = jdRows[0]?.analysisJson as unknown as JDAnalysis | undefined;
    const jdKeywords = jdAnalysis
      ? extractCanonicalJdKeywords([
          ...(jdAnalysis.keywords || []).map((k) => k.canonical),
          ...(jdAnalysis.role?.domain || []),
        ])
      : [];
    const cleanResumeTitle =
      sanitizeRoleTitle(title.replace(/\s+resume$/i, "")) !== "Target Role"
        ? /\bresume$/i.test(title.trim())
          ? `${sanitizeRoleTitle(title.replace(/\s+resume$/i, ""))} resume`
          : title
        : resolvedDocSeed?.jobId
          ? "Tailored resume"
          : title;
    const resolvedTemplateId = resolvedDocSeed?.template?.id || (jobId ? "dense-single-page" : userDefaults.defaultTemplateId) || "classic-ats";
    const resolvedPageSize = resolvedDocSeed?.page?.size || userDefaults.defaultPageSize || "A4";

    const seedUserProfile: UserProfileLinkSeed | null = userProfileRows[0] || null;
    const rawHydratedDoc = mergeMissingUserLinksIntoDoc(
      {
        schemaVersion: 1,
        documentId: docId,
        versionId,
        jobId: jobId || undefined,
        profile: {
          name: "",
          fullName: "",
          headline: "",
          summary: "",
          email: "",
          phone: "",
          location: "",
          links: [],
          ...(resolvedDocSeed?.profile || {}),
        },
        sections: resolvedDocSeed?.sections || [
          { id: "sec_exp", type: "experience", heading: "Experience", visible: true, items: [] },
          { id: "sec_edu", type: "education", heading: "Education", visible: true, items: [] },
          { id: "sec_skills", type: "skills", heading: "Skills", visible: true, items: [] },
          { id: "sec_projects", type: "projects", heading: "Projects", visible: true, items: [] },
        ],
        template: {
          id: resolvedTemplateId,
          version: "1.0",
          theme: {},
          ...(resolvedDocSeed?.template || {}),
        },
        page: {
          size: resolvedPageSize,
          targetPages: 1,
          ...(resolvedDocSeed?.page || {}),
        },
        metadata: {
          createdAt: new Date().toISOString(),
          ...(resolvedDocSeed?.metadata || {}),
        },
        experience: resolvedDocSeed?.experience || [],
        education: resolvedDocSeed?.education || [],
        skills: resolvedDocSeed?.skills || [],
        projects: resolvedDocSeed?.projects || [],
        certifications: resolvedDocSeed?.certifications || [],
        awards: resolvedDocSeed?.awards || [],
      },
      seedUserProfile
    );

    const cleanProfileHeadline = (rawHydratedDoc.profile?.headline || "")
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !/^(?:https?:\/\/|www\.|github\.com\/|linkedin\.com\/)/i.test(l))
      .join(" ")
      .replace(/https?:\/\/\S+/gi, "")
      .replace(/\s{2,}/g, " ")
      .trim();

    const canonicalDoc: ResumeDoc = budgetResumeForOnePageA4(
      sortResumeDocChronologically({
        ...rawHydratedDoc,
        profile: {
          ...rawHydratedDoc.profile,
          headline: cleanProfileHeadline,
        },
      }),
      { jdKeywords }
    );

    const docJsonString = JSON.stringify(canonicalDoc);
    const contentHash = createHash("sha256").update(docJsonString).digest("hex");

    await db.transaction(async (tx) => {
      await tx.insert(resumeDocuments).values({
        id: docId,
        userId,
        title: cleanResumeTitle,
        jobId: jobId || null,
      });

      await tx.insert(resumeVersions).values({
        id: versionId,
        userId,
        resumeDocumentId: docId,
        versionNumber: 1,
        versionKind: "working",
        resumeDocJson: canonicalDoc as any,
        contentHash,
        templateId: canonicalDoc.template?.id || "classic-ats",
      });
    });

    return {
      id: docId,
      title,
      versionId,
      document: canonicalDoc,
    };
  }

  /**
   * Autosaves draft with atomic optimistic concurrency check via row_version
   * PRD Section 9.1 & 10.6
   */
  static async autosaveDraft(
    userId: string,
    resumeId: string,
    updatedDoc: ResumeDoc,
    expectedRowVersion: number
  ) {
    if (
      expectedRowVersion === undefined ||
      expectedRowVersion === null ||
      typeof expectedRowVersion !== "number" ||
      expectedRowVersion <= 0
    ) {
      const err: any = new Error(
        "INVALID_ROW_VERSION: rowVersion (positive integer) is mandatory for concurrent autosave."
      );
      err.statusCode = 400;
      throw err;
    }

    const resume = await this.getResume(userId, resumeId);
    if (!resume) throw new Error("Resume not found");

    const currentVersion = resume.latestVersion;
    if (!currentVersion) throw new Error("No version record found");

    // Check if immutable
    if (currentVersion.immutableAt || currentVersion.versionKind === "final") {
      throw new Error("VERSION_IMMUTABLE: This finalized snapshot cannot be modified. Create a new version instead.");
    }

    const docJsonString = JSON.stringify(updatedDoc);
    const contentHash = createHash("sha256").update(docJsonString).digest("hex");

    const updatedVersion = await db.transaction(async (tx) => {
      const [ver] = await tx
        .update(resumeVersions)
        .set({
          resumeDocJson: updatedDoc as any,
          contentHash,
          templateId: updatedDoc.template?.id || currentVersion.templateId,
          rowVersion: sql`${resumeVersions.rowVersion} + 1`,
        })
        .where(
          and(
            eq(resumeVersions.userId, userId),
            eq(resumeVersions.id, currentVersion.id),
            isNull(resumeVersions.immutableAt),
            eq(resumeVersions.rowVersion, expectedRowVersion)
          )
        )
        .returning();

      if (!ver) return null;

      await tx
        .update(resumeDocuments)
        .set({
          updatedAt: new Date(),
          rowVersion: sql`${resumeDocuments.rowVersion} + 1`,
        })
        .where(and(eq(resumeDocuments.userId, userId), eq(resumeDocuments.id, resumeId)));

      return ver;
    });

    if (!updatedVersion) {
      const check = await db
        .select({
          immutableAt: resumeVersions.immutableAt,
          versionKind: resumeVersions.versionKind,
          rowVersion: resumeVersions.rowVersion,
        })
        .from(resumeVersions)
        .where(and(eq(resumeVersions.id, currentVersion.id), eq(resumeVersions.userId, userId)))
        .limit(1);

      if (!check.length) throw new Error("Resume version not found");
      if (check[0].immutableAt || check[0].versionKind === "final") {
        throw new Error("VERSION_IMMUTABLE: This finalized snapshot cannot be modified. Create a new version instead.");
      }
      const err: any = new Error(
        `CONCURRENCY_CONFLICT: Working version out of date (server row_version: ${check[0].rowVersion}, expected: ${expectedRowVersion})`
      );
      err.statusCode = 409;
      throw err;
    }

    return {
      versionId: updatedVersion.id,
      versionNumber: updatedVersion.versionNumber,
      rowVersion: updatedVersion.rowVersion,
      contentHash,
      savedAt: new Date().toISOString(),
    };
  }

  /**
   * Generates plaintext for export with atomic quota checks and tracking
   */
  static async exportPlainText(userId: string, resumeId: string): Promise<string> {
    const { text } = await this.exportPlainTextWithFilename(userId, resumeId);
    return text;
  }

  static async exportPlainTextWithFilename(
    userId: string,
    resumeId: string,
    mode: ExportLinkMode = "send"
  ): Promise<{ text: string; filename: string }> {
    const quota = await UsageLimitService.checkAndConsumeExportQuota(userId);
    if (!quota.allowed) {
      throw new Error("Monthly export limit reached (20 exports/month). Free tier quota resets next month.");
    }

    try {
      const resume = await this.getResume(userId, resumeId);
      if (!resume || !resume.latestVersion) throw new Error("Resume not found");

      const doc = resume.latestVersion.resumeDocJson as unknown as ResumeDoc;
      const text = PlainTextSerializer.serialize(doc, { mode });
      const filename = buildResumeExportFilename(doc, "txt", { resumeTitle: resume.document?.title });
      return { text, filename };
    } catch (err) {
      await UsageLimitService.refundExportQuota(userId);
      throw err;
    }
  }

  /**
   * Generates DOCX blob for export with atomic quota checks and tracking
   */
  static async exportDocx(userId: string, resumeId: string, mode: ExportLinkMode = "send"): Promise<Blob> {
    const { blob } = await this.exportDocxWithFilename(userId, resumeId, mode);
    return blob;
  }

  static async exportDocxWithFilename(
    userId: string,
    resumeId: string,
    mode: ExportLinkMode = "send"
  ): Promise<{ blob: Blob; filename: string }> {
    const quota = await UsageLimitService.checkAndConsumeExportQuota(userId);
    if (!quota.allowed) {
      throw new Error("Monthly export limit reached (20 exports/month). Free tier quota resets next month.");
    }

    try {
      const resume = await this.getResume(userId, resumeId);
      if (!resume || !resume.latestVersion) throw new Error("Resume not found");

      const doc = resume.latestVersion.resumeDocJson as unknown as ResumeDoc;
      const blob = await DocxGenerator.generateDocxBlob(doc, { mode });
      const filename = buildResumeExportFilename(doc, "docx", { resumeTitle: resume.document?.title });
      return { blob, filename };
    } catch (err) {
      await UsageLimitService.refundExportQuota(userId);
      throw err;
    }
  }
}
