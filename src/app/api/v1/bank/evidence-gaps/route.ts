import { NextRequest } from "next/server";
import { z } from "zod";
import crypto from "crypto";
import { and, desc, eq, isNull } from "drizzle-orm";
import { db } from "@/lib/db/client";
import {
  achievementBullets,
  bankEntries,
  bulletFacts,
  jdAnalyses,
  quantificationInterviews,
  resumeDocuments,
  resumeVersions,
  sourceEvidence,
  sources,
} from "@/lib/db/schema";
import {
  fetchActiveBankEntries,
  fetchActiveBullets,
  fetchUserBulletFacts,
} from "@/lib/db/projections";
import { getAuthenticatedUser } from "@/lib/auth/clerk";
import { apiError, apiSuccess, handleApiError } from "@/lib/api/response";
import { EvidenceGapEngine } from "@/lib/intelligence/evidenceGapEngine";
import { ClaimDefensibilityEngine } from "@/lib/intelligence/claimDefensibilityEngine";
import {
  assessProjectEvaluationEvidence,
  extractEvaluationEvidenceFromFacts,
  ProjectEvaluationEvidenceSchema,
  type ProjectEvaluationEvidence,
} from "@/lib/intelligence/evaluationEvidence";
import {
  classifyCollectedEvidence,
  type CollectedEvidenceRecord,
  type EvidenceResponseMode,
} from "@/lib/intelligence/evidenceProvenance";
import { EvidenceResumeIntegrator } from "@/lib/services/evidenceResumeIntegrator";
import type { AchievementBullet, BankEntry, BulletFact, QuantificationQuestion } from "@/types/bank";
import type { JDAnalysis } from "@/types/job";
import type { ResumeDoc } from "@/types/resume";

const AnswerGapSchema = z.object({
  action: z.literal("answer_gap").default("answer_gap"),
  entryId: z.string().min(1),
  bulletId: z.string().optional(),
  questionId: z.string().optional(),
  category: z.string().min(1).max(80),
  promptQuestion: z.string().min(3).max(800),
  responseMode: z.enum(["detailed", "short", "unknown", "not_applicable", "skip"]).default("detailed"),
  answerText: z.string().max(3000).default(""),
  metricValue: z.number().optional(),
  metricUnit: z.string().max(40).optional(),
  followUpQuestionAsked: z.string().max(600).optional(),
  followUpResponse: z.string().max(2000).optional(),
  appendAsNewBullet: z.boolean().optional().default(false),
  sourceLabel: z.string().max(200).optional(),
});

const SaveEvaluationEvidenceSchema = ProjectEvaluationEvidenceSchema.extend({
  action: z.literal("save_evaluation_evidence"),
});

const SaveDefenseNoteSchema = z.object({
  action: z.literal("save_defense_note").optional(),
  entryId: z.string().min(1),
  bulletId: z.string().optional(),
  factType: z
    .enum([
      "metric",
      "tool",
      "scope",
      "outcome",
      "architecture_decision",
      "defense_context",
      "test_evidence",
      "other",
    ])
    .default("architecture_decision"),
  factKey: z.string().min(1).max(120),
  answerText: z.string().min(3).max(2000),
  metricValue: z.number().optional(),
  metricUnit: z.string().max(40).optional(),
  appendAsNewBullet: z.boolean().optional().default(false),
  sourceLabel: z.string().max(200).optional(),
});

const RegenerateResumeWithEvidenceSchema = z.object({
  action: z.literal("regenerate_resume_with_evidence"),
  resumeId: z.string().min(1),
});

function buildCollectedRecordFromInterview(
  q: QuantificationQuestion,
  entryTitle: string,
  factsByEntryOrBullet: BulletFact[]
): CollectedEvidenceRecord {
  const responseText = (q.userResponse || "").trim();
  const mode: EvidenceResponseMode =
    q.status === "dismissed"
      ? /\bnot applicable\b/i.test(responseText)
        ? "not_applicable"
        : /\bunknown|unmeasured\b/i.test(responseText)
          ? "unknown"
          : "skip"
      : responseText.split(/\s+/).length < 12
        ? "short"
        : "detailed";

  const classified = classifyCollectedEvidence({
    answerText: responseText,
    responseMode: mode,
    metricValue: typeof q.metricEstimate === "number" ? q.metricEstimate : null,
    metricUnit: q.metricUnit || null,
    isManuallyConfirmed: q.isVerified,
  });

  const relatedFact = factsByEntryOrBullet.find((f) => f.factKey === q.questionKey);

  return {
    id: q.id,
    entryId: q.entryId || "",
    entryTitle,
    bulletId: q.bulletId,
    category: q.questionKey,
    originalResponse: responseText,
    responseMode: mode,
    recordedAt: typeof q.createdAt === "string" ? q.createdAt : new Date(q.createdAt).toISOString(),
    associatedBulletIds: q.bulletId ? [q.bulletId] : relatedFact?.bulletId ? [relatedFact.bulletId] : [],
    verificationStatus: classified.verificationStatus,
    sourceClassification: classified.sourceClassification,
    sourceEvidenceId: relatedFact?.sourceEvidenceId || undefined,
    metricValue: typeof q.metricEstimate === "number" ? q.metricEstimate : null,
    metricUnit: q.metricUnit || null,
    generatedClaims: classified.generatedClaims,
  };
}

async function loadVaultDashboardState(userId: string) {
  const [entriesRaw, bulletsRaw, factsRaw, interviewsRaw, docsRaw, latestVersionsRaw] = await Promise.all([
    fetchActiveBankEntries(userId, 250),
    fetchActiveBullets(userId, 1500),
    fetchUserBulletFacts(userId, 3000),
    db
      .select({
        id: quantificationInterviews.id,
        userId: quantificationInterviews.userId,
        entryId: quantificationInterviews.entryId,
        bulletId: quantificationInterviews.bulletId,
        questionKey: quantificationInterviews.questionKey,
        promptQuestion: quantificationInterviews.promptQuestion,
        userResponse: quantificationInterviews.userResponse,
        metricEstimate: quantificationInterviews.metricEstimate,
        metricUnit: quantificationInterviews.metricUnit,
        isVerified: quantificationInterviews.isVerified,
        status: quantificationInterviews.status,
        createdAt: quantificationInterviews.createdAt,
      })
      .from(quantificationInterviews)
      .where(eq(quantificationInterviews.userId, userId))
      .orderBy(desc(quantificationInterviews.createdAt))
      .limit(500),
    db
      .select({ id: resumeDocuments.id, title: resumeDocuments.title, jobId: resumeDocuments.jobId })
      .from(resumeDocuments)
      .where(eq(resumeDocuments.userId, userId))
      .orderBy(desc(resumeDocuments.updatedAt))
      .limit(20),
    db
      .select({
        id: resumeVersions.id,
        resumeDocumentId: resumeVersions.resumeDocumentId,
        versionNumber: resumeVersions.versionNumber,
        resumeDocJson: resumeVersions.resumeDocJson,
      })
      .from(resumeVersions)
      .where(eq(resumeVersions.userId, userId))
      .orderBy(desc(resumeVersions.versionNumber))
      .limit(40),
  ]);

  const factsByBulletId = new Map<string, BulletFact[]>();
  const factsByEntryId = new Map<string, BulletFact[]>();
  for (const f of factsRaw) {
    const fact = f as unknown as BulletFact;
    if (f.bulletId) {
      const list = factsByBulletId.get(f.bulletId) || [];
      list.push(fact);
      factsByBulletId.set(f.bulletId, list);
    }
    if (f.entryId) {
      const list = factsByEntryId.get(f.entryId) || [];
      list.push(fact);
      factsByEntryId.set(f.entryId, list);
    }
  }

  const bulletsByEntryId = new Map<string, AchievementBullet[]>();
  for (const b of bulletsRaw) {
    const list = bulletsByEntryId.get(b.entryId) || [];
    list.push({
      ...(b as unknown as AchievementBullet),
      facts: factsByBulletId.get(b.id) || [],
    });
    bulletsByEntryId.set(b.entryId, list);
  }

  const entries: BankEntry[] = entriesRaw.map((e) => ({
    ...(e as unknown as BankEntry),
    bullets: bulletsByEntryId.get(e.id) || [],
    facts: factsByEntryId.get(e.id) || [],
  }));

  const evaluationEvidenceByEntry = new Map<string, ProjectEvaluationEvidence>();
  for (const entry of entries) {
    const allEntryFacts = [...(entry.facts || []), ...(entry.bullets || []).flatMap((b) => b.facts || [])];
    const evalRec = extractEvaluationEvidenceFromFacts(allEntryFacts);
    if (evalRec) evaluationEvidenceByEntry.set(entry.id, evalRec);
  }

  const savedInterviews = interviewsRaw as unknown as QuantificationQuestion[];
  const entryTitleMap = new Map(entries.map((e) => [e.id, e.title]));
  const collectedRecords: CollectedEvidenceRecord[] = savedInterviews.map((q) =>
    buildCollectedRecordFromInterview(
      q,
      entryTitleMap.get(q.entryId || "") || "Career Entry",
      factsByEntryId.get(q.entryId || "") || []
    )
  );

  // Dedupe latest version per resume document for bullet cross-linking
  const latestDocByResumeId = new Map<string, { versionId: string; doc: ResumeDoc }>();
  for (const v of latestVersionsRaw) {
    if (!latestDocByResumeId.has(v.resumeDocumentId) && v.resumeDocJson) {
      latestDocByResumeId.set(v.resumeDocumentId, {
        versionId: v.id,
        doc: v.resumeDocJson as unknown as ResumeDoc,
      });
    }
  }

  return {
    entries,
    savedInterviews,
    evaluationEvidenceByEntry,
    collectedRecords,
    resumes: docsRaw.map((d) => ({
      id: d.id,
      title: d.title,
      jobId: d.jobId,
      latestVersionId: latestDocByResumeId.get(d.id)?.versionId || null,
      latestDoc: latestDocByResumeId.get(d.id)?.doc || null,
    })),
  };
}

export async function GET(req: NextRequest) {
  try {
    const { userId } = await getAuthenticatedUser(req);
    const entryIdFilter = req.nextUrl.searchParams.get("entryId");

    const state = await loadVaultDashboardState(userId);
    const targetEntries = entryIdFilter
      ? state.entries.filter((e) => e.id === entryIdFilter)
      : state.entries;

    const evidenceAudit = EvidenceGapEngine.auditCareerBank(targetEntries, {
      maxQuestionsPerEntry: 3,
      savedInterviews: state.savedInterviews,
      evaluationEvidenceByEntry: state.evaluationEvidenceByEntry,
    });

    const defensibilityByEntry = targetEntries
      .filter((e) => e.entryType === "experience" || e.entryType === "project")
      .map((e) => {
        const bullets = ClaimDefensibilityEngine.reviewVaultEntry(e, state.entries);
        return {
          entryId: e.id,
          entryTitle: e.title,
          bullets,
        };
      });

    // Build Project-Level Evidence Dashboard summaries
    const entryDashboardCards = evidenceAudit.entries.map((auditEntry) => {
      const fullEntry = state.entries.find((e) => e.id === auditEntry.entryId)!;
      const defenseBullets =
        defensibilityByEntry.find((d) => d.entryId === auditEntry.entryId)?.bullets || [];
      const evalRecord = state.evaluationEvidenceByEntry.get(auditEntry.entryId) || null;
      const evalAssessment = assessProjectEvaluationEvidence(evalRecord, fullEntry);

      const supportedResumeBullets: Array<{ resumeId: string; resumeTitle: string; bulletText: string }> = [];
      for (const r of state.resumes) {
        const doc = r.latestDoc;
        if (!doc) continue;
        const matchedExp = (doc.experience || []).find((ex) => ex.id === auditEntry.entryId);
        const matchedProj = (doc.projects || []).find((pr) => pr.id === auditEntry.entryId);
        for (const b of [...(matchedExp?.bullets || []), ...(matchedProj?.bullets || [])]) {
          if (!b.text.includes(" | ")) {
            supportedResumeBullets.push({ resumeId: r.id, resumeTitle: r.title, bulletText: b.text });
          }
        }
      }

      return {
        entryId: auditEntry.entryId,
        entryType: auditEntry.entryType,
        entryTitle: auditEntry.entryTitle,
        organization: auditEntry.organization,
        completenessPct: auditEntry.completenessPct,
        missingDimensions: auditEntry.missingEvidence,
        presentDimensions: auditEntry.presentEvidence,
        resolvedDimensions: auditEntry.resolvedCategories,
        deferredDimensions: auditEntry.deferredCategories,
        unresolvedClaimsCount: defenseBullets.filter((b) => b.defensibilityStatus !== "defensible").length,
        defensibleClaimsCount: defenseBullets.filter((b) => b.defensibilityStatus === "defensible").length,
        availableSupportingEvidence: [
          ...auditEntry.sharedVaultReferences,
          ...(fullEntry.facts || []).map((f) => `${f.factKey}: ${f.valueText}`),
          ...(fullEntry.bullets || []).flatMap((b) => (b.facts || []).map((f) => `${f.factKey}: ${f.valueText}`)),
        ].slice(0, 8),
        suggestedQuestions: auditEntry.targetedQuestions,
        evaluationEvidence: evalRecord,
        evaluationAssessment: evalAssessment,
        supportedResumeBullets,
      };
    });

    return apiSuccess({
      evidenceAudit,
      defensibilityByEntry,
      entryDashboardCards,
      collectedRecords: state.collectedRecords,
      resumes: state.resumes.map(({ id, title, jobId, latestVersionId }) => ({
        id,
        title,
        jobId,
        latestVersionId,
      })),
    });
  } catch (error) {
    return handleApiError(error);
  }
}

export async function POST(req: NextRequest) {
  try {
    const { userId } = await getAuthenticatedUser(req);
    const body = await req.json();
    const action = body?.action;

    if (action === "regenerate_resume_with_evidence") {
      const parsed = RegenerateResumeWithEvidenceSchema.parse(body);
      const state = await loadVaultDashboardState(userId);
      const targetResume = state.resumes.find((r) => r.id === parsed.resumeId);
      if (!targetResume || !targetResume.latestDoc) {
        return apiError("NOT_FOUND", "Target resume or latest draft version not found.", 404);
      }

      const [jdRow] = targetResume.jobId
        ? await db
            .select({ analysisJson: jdAnalyses.analysisJson })
            .from(jdAnalyses)
            .where(and(eq(jdAnalyses.userId, userId), eq(jdAnalyses.jobId, targetResume.jobId)))
            .orderBy(desc(jdAnalyses.createdAt))
            .limit(1)
        : [];

      const jdAnalysis = (jdRow?.analysisJson as unknown as JDAnalysis) || null;

      const integration = EvidenceResumeIntegrator.integrateEvidenceIntoResume({
        currentDoc: targetResume.latestDoc,
        jdAnalysis,
        vaultEntries: state.entries,
        collectedRecords: state.collectedRecords,
        evaluationEvidenceByEntry: state.evaluationEvidenceByEntry,
      });

      const versionInfo = await EvidenceResumeIntegrator.saveEvidenceUpdatedVersion({
        userId,
        resumeId: targetResume.id,
        integrationResult: integration,
      });

      return apiSuccess({
        ...versionInfo,
        changesFromNewEvidence: integration.changesFromNewEvidence,
        omittedEvidence: integration.omittedEvidence,
        beforeQuality: integration.beforeQuality,
        afterQuality: integration.afterQuality,
        beforeMatch: integration.beforeMatch,
        afterMatch: integration.afterMatch,
      });
    }

    if (action === "save_evaluation_evidence") {
      const parsed = SaveEvaluationEvidenceSchema.parse(body);
      const [entry] = await db
        .select({ id: bankEntries.id, title: bankEntries.title })
        .from(bankEntries)
        .where(and(eq(bankEntries.id, parsed.entryId), eq(bankEntries.userId, userId), isNull(bankEntries.deletedAt)))
        .limit(1);
      if (!entry) return apiError("NOT_FOUND", "Career Data Bank entry not found.", 404);

      const sourceId = `src_${crypto.randomUUID()}`;
      const evidenceId = `evd_${crypto.randomUUID()}`;
      const factId = `bf_eval_${crypto.randomUUID()}`;
      const serialized = JSON.stringify({
        entryId: parsed.entryId,
        testMethodology: parsed.testMethodology,
        testCases: parsed.testCases,
        datasetSize: parsed.datasetSize || null,
        benchmarkConditions: parsed.benchmarkConditions || null,
        baselineComparison: parsed.baselineComparison || null,
        evaluationMetrics: parsed.evaluationMetrics || null,
        observedFailures: parsed.observedFailures,
        limitations: parsed.limitations || null,
        isProductionDeployment: parsed.isProductionDeployment,
        recordedAt: new Date().toISOString(),
        sourceId,
        sourceEvidenceId: evidenceId,
      });
      const contentHash = crypto.createHash("sha256").update(serialized).digest("hex");

      await db.transaction(async (tx) => {
        await tx.insert(sources).values({
          id: sourceId,
          userId,
          sourceType: "user_edit",
          sourceLabel: `Project Evaluation Evidence — ${entry.title}`,
          sourceHash: contentHash,
          parserVersion: "evaluation-evidence-v1",
        });

        await tx.insert(sourceEvidence).values({
          id: evidenceId,
          userId,
          sourceId,
          sourceLocator: `bank:${entry.id}:evaluation`,
          snippet: `${parsed.testMethodology} (${parsed.testCases.length} cases)`,
          contentHash,
          confidence: 1.0,
        });

        await tx.insert(bulletFacts).values({
          id: factId,
          userId,
          bulletId: null,
          entryId: entry.id,
          factType: "evaluation_evidence",
          factKey: "project_evaluation_evidence",
          valueText: serialized,
          sourceEvidenceId: evidenceId,
          verificationStatus: "user_verified",
        });
      });

      return apiSuccess({ sourceId, evidenceId, factId }, 201);
    }

    if (action === "answer_gap") {
      const parsed = AnswerGapSchema.parse(body);
      const [entry] = await db
        .select({ id: bankEntries.id, title: bankEntries.title })
        .from(bankEntries)
        .where(and(eq(bankEntries.id, parsed.entryId), eq(bankEntries.userId, userId), isNull(bankEntries.deletedAt)))
        .limit(1);
      if (!entry) return apiError("NOT_FOUND", "Career Data Bank entry not found.", 404);

      const combinedResponse = [parsed.answerText.trim(), parsed.followUpResponse?.trim()]
        .filter(Boolean)
        .join(" ");

      const classification = classifyCollectedEvidence({
        answerText: combinedResponse,
        responseMode: parsed.responseMode,
        metricValue: parsed.metricValue,
        metricUnit: parsed.metricUnit,
      });

      const followUp = EvidenceGapEngine.generateFollowUpQuestion({
        entryTitle: entry.title,
        category: parsed.category,
        initialQuestion: parsed.followUpQuestionAsked || parsed.promptQuestion,
        previousResponse: parsed.followUpResponse || parsed.answerText,
        responseMode: parsed.responseMode,
      });

      const interviewId = `quant_${crypto.randomUUID()}`;
      const statusForDb =
        parsed.responseMode === "unknown" ||
        parsed.responseMode === "not_applicable" ||
        parsed.responseMode === "skip"
          ? "dismissed"
          : "answered";

      const responseToStore =
        parsed.responseMode === "not_applicable"
          ? `[not applicable] ${combinedResponse}`.trim()
          : parsed.responseMode === "unknown"
            ? `[unknown/unmeasured] ${combinedResponse}`.trim()
            : parsed.responseMode === "skip"
              ? "[skipped for now]"
              : combinedResponse;

      let sourceId: string | null = null;
      let evidenceId: string | null = null;
      let factId: string | null = null;
      let createdBulletId: string | null = null;

      await db.transaction(async (tx) => {
        await tx.insert(quantificationInterviews).values({
          id: interviewId,
          userId,
          entryId: entry.id,
          bulletId: parsed.bulletId || null,
          questionKey: `${parsed.category}_${Date.now()}`,
          promptQuestion: parsed.promptQuestion,
          userResponse: responseToStore,
          metricEstimate: parsed.metricValue ?? null,
          metricUnit: parsed.metricUnit || null,
          isVerified: classification.verificationStatus === "user_verified",
          status: statusForDb,
        });

        if (
          statusForDb === "answered" &&
          combinedResponse.length >= 3 &&
          classification.sourceClassification !== "inferred_information"
        ) {
          sourceId = `src_${crypto.randomUUID()}`;
          evidenceId = `evd_${crypto.randomUUID()}`;
          factId = `bf_${crypto.randomUUID()}`;
          const contentHash = crypto.createHash("sha256").update(combinedResponse).digest("hex");

          await tx.insert(sources).values({
            id: sourceId,
            userId,
            sourceType: "user_edit",
            sourceLabel: parsed.sourceLabel || `Evidence Session — ${entry.title} (${parsed.category})`,
            sourceHash: contentHash,
            parserVersion: "interactive-evidence-v1",
          });

          await tx.insert(sourceEvidence).values({
            id: evidenceId,
            userId,
            sourceId,
            sourceLocator: `bank:${entry.id}:${parsed.category}:${classification.sourceClassification}`,
            snippet: combinedResponse,
            contentHash,
            confidence: classification.verificationStatus === "user_verified" ? 1.0 : 0.6,
          });

          if (parsed.appendAsNewBullet && classification.generatedClaims[0]?.sufficientForResume) {
            createdBulletId = `blt_${crypto.randomUUID()}`;
            await tx.insert(achievementBullets).values({
              id: createdBulletId,
              userId,
              entryId: entry.id,
              text: classification.generatedClaims[0].claimText,
              normalizedText: classification.generatedClaims[0].claimText.toLowerCase(),
              visibility: "resume",
              verificationStatus: classification.verificationStatus === "user_verified" ? "user_verified" : "unverified",
              usagePolicy: "eligible",
              sortOrder: 99,
              sourceId,
            });
          }

          await tx.insert(bulletFacts).values({
            id: factId,
            userId,
            bulletId: createdBulletId || parsed.bulletId || null,
            entryId: createdBulletId || parsed.bulletId ? null : entry.id,
            factType: parsed.metricValue != null ? "metric" : "architecture_decision",
            factKey: `${parsed.category}_${classification.sourceClassification}`,
            valueText:
              parsed.metricValue != null
                ? `${parsed.metricValue}${parsed.metricUnit ? ` ${parsed.metricUnit}` : ""} — ${combinedResponse}`
                : combinedResponse,
            valueNumber: parsed.metricValue ?? null,
            unit: parsed.metricUnit || null,
            sourceEvidenceId: evidenceId,
            verificationStatus:
              classification.verificationStatus === "user_verified" ? "user_verified" : "unverified",
          });
        }
      });

      return apiSuccess(
        {
          interviewId,
          sourceId,
          evidenceId,
          factId,
          createdBulletId,
          classification,
          followUp,
        },
        201
      );
    }

    // Legacy / direct Claim Defense Note action
    const parsed = SaveDefenseNoteSchema.parse(body);
    const [entry] = await db
      .select({ id: bankEntries.id, title: bankEntries.title })
      .from(bankEntries)
      .where(and(eq(bankEntries.id, parsed.entryId), eq(bankEntries.userId, userId), isNull(bankEntries.deletedAt)))
      .limit(1);

    if (!entry) {
      return apiError("NOT_FOUND", "Career Data Bank entry not found.", 404);
    }

    if (parsed.bulletId) {
      const [bullet] = await db
        .select({ id: achievementBullets.id })
        .from(achievementBullets)
        .where(
          and(
            eq(achievementBullets.id, parsed.bulletId),
            eq(achievementBullets.userId, userId),
            eq(achievementBullets.entryId, entry.id),
            isNull(achievementBullets.deletedAt)
          )
        )
        .limit(1);
      if (!bullet) {
        return apiError("NOT_FOUND", "Target bullet not found under this Career Data Bank entry.", 404);
      }
    }

    const sourceId = `src_${crypto.randomUUID()}`;
    const evidenceId = `evd_${crypto.randomUUID()}`;
    const factId = `bf_${crypto.randomUUID()}`;
    const contentHash = crypto.createHash("sha256").update(parsed.answerText).digest("hex");
    const createdBulletId = parsed.appendAsNewBullet ? `blt_${crypto.randomUUID()}` : null;

    await db.transaction(async (tx) => {
      await tx.insert(sources).values({
        id: sourceId,
        userId,
        sourceType: "user_edit",
        sourceLabel: parsed.sourceLabel || `Candidate Evidence (${entry.title})`,
        sourceHash: contentHash,
        parserVersion: "evidence-gap-v1",
      });

      await tx.insert(sourceEvidence).values({
        id: evidenceId,
        userId,
        sourceId,
        sourceLocator: parsed.bulletId
          ? `bank:${entry.id}:bullet:${parsed.bulletId}:${parsed.factKey}`
          : `bank:${entry.id}:${parsed.factKey}`,
        snippet: parsed.answerText,
        contentHash,
        confidence: 1.0,
      });

      if (createdBulletId) {
        await tx.insert(achievementBullets).values({
          id: createdBulletId,
          userId,
          entryId: entry.id,
          text: parsed.answerText.trim(),
          normalizedText: parsed.answerText.trim().toLowerCase(),
          visibility: "resume",
          verificationStatus: "user_verified",
          usagePolicy: "eligible",
          sortOrder: 99,
          sourceId,
        });
      }

      await tx.insert(bulletFacts).values({
        id: factId,
        userId,
        bulletId: createdBulletId || parsed.bulletId || null,
        entryId: createdBulletId || parsed.bulletId ? null : entry.id,
        factType: parsed.factType,
        factKey: parsed.factKey,
        valueText:
          parsed.metricValue != null
            ? `${parsed.metricValue}${parsed.metricUnit ? ` ${parsed.metricUnit}` : ""} — ${parsed.answerText}`
            : parsed.answerText,
        valueNumber: parsed.metricValue ?? null,
        unit: parsed.metricUnit || null,
        sourceEvidenceId: evidenceId,
        verificationStatus: "user_verified",
      });
    });

    return apiSuccess({ sourceId, evidenceId, factId, createdBulletId }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
