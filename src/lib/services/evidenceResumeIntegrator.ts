import crypto from "crypto";
import type { BankEntry } from "@/types/bank";
import type { JDAnalysis } from "@/types/job";
import type { ResumeBulletDoc, ResumeDoc } from "@/types/resume";
import {
  filterSufficientResumeClaims,
  type CollectedEvidenceRecord,
} from "@/lib/intelligence/evidenceProvenance";
import {
  assessProjectEvaluationEvidence,
  type ProjectEvaluationEvidence,
} from "@/lib/intelligence/evaluationEvidence";
import {
  computeTokenJaccard,
  detectTargetRoleArchetype,
  normalizeActionBulletText,
} from "@/lib/tailoring/contentIntelligence";
import { extractCanonicalJdKeywords, matchesTermWithBoundary } from "@/lib/tailoring/projectAngleSelector";
import { budgetResumeForOnePageA4 } from "@/lib/editor/onePageA4Budgeter";
import { MatchScoreEngine, type MatchScoreBreakdown } from "@/lib/scoring/matchScoreEngine";
import { ResumeQualityScorer, type ResumeQualityEvaluation } from "@/lib/scoring/resumeQualityScorer";
import { db } from "@/lib/db/client";
import { resumeDocuments, resumeVersions } from "@/lib/db/schema";
import { and, desc, eq } from "drizzle-orm";

export interface EvidenceIntegrationChange {
  entryId: string;
  entryTitle: string;
  bulletId: string;
  beforeText?: string;
  afterText: string;
  reason: string;
  sourceIds: string[];
}

export interface EvidenceIntegrationResult {
  updatedDoc: ResumeDoc;
  changesFromNewEvidence: EvidenceIntegrationChange[];
  omittedEvidence: Array<{
    entryTitle: string;
    category: string;
    reason: string;
  }>;
  beforeQuality: ResumeQualityEvaluation;
  afterQuality: ResumeQualityEvaluation;
  beforeMatch: MatchScoreBreakdown | null;
  afterMatch: MatchScoreBreakdown | null;
}

const ARCHETYPE_RELEVANCE_TERMS: Record<string, RegExp> = {
  backend: /\b(?:database|schema|index|pool|lock|concurrency|idempoten|queue|worker|api|contract|retry|failover|redis|postgres|sqlite|latency|throughput|acid)\b/i,
  fullstack: /\b(?:api|schema|database|frontend|react|next|flutter|auth|validation|cache|latency|ui|browser|workers|offline)\b/i,
  aiml: /\b(?:chunk|embedding|vector|pgvector|retrieval|citation|grounding|dataset|eval|accuracy|precision|recall|ranking|fallback|model|rag|llm)\b/i,
  general_swe: /\b(?:architecture|algorithm|database|index|concurrency|api|test|eval|validation|failure|fallback|latency|constraint|throughput)\b/i,
};

function isEvidenceRelevantToJd(
  text: string,
  category: string,
  jdKeywords: string[],
  jdTitle?: string | null
): { relevant: boolean; score: number; matchedKeywords: string[] } {
  const matchedKeywords = jdKeywords.filter((kw) => matchesTermWithBoundary(text, kw));
  const archetype = detectTargetRoleArchetype(jdTitle, jdKeywords);
  const archetypePattern = ARCHETYPE_RELEVANCE_TERMS[archetype] || ARCHETYPE_RELEVANCE_TERMS.general_swe;
  const archetypeHit = archetypePattern.test(text);

  // If no JD keywords are specified, accept verified engineering evidence on its technical merits
  if (jdKeywords.length === 0) {
    return {
      relevant: archetypeHit || category === "testing_evaluation" || category === "architecture_design",
      score: archetypeHit ? 5 : 2,
      matchedKeywords: [],
    };
  }

  // Strictly block injecting irrelevant domain trivia when a targeted JD focuses elsewhere
  const relevanceScore = matchedKeywords.length * 4 + (archetypeHit ? 3 : 0);
  const isPureNonTargetDomain =
    (archetype === "backend" && /\b(?:css|color|flexbox|layout|button styling)\b/i.test(text) && matchedKeywords.length === 0) ||
    (archetype === "aiml" && /\b(?:poster printing|venue seating|css padding)\b/i.test(text) && matchedKeywords.length === 0);

  return {
    relevant: !isPureNonTargetDomain && (matchedKeywords.length > 0 || archetypeHit),
    score: relevanceScore,
    matchedKeywords,
  };
}

/**
 * Integrates verified, target-role-relevant Career Vault evidence & evaluation records into an
 * existing ResumeDoc without overwriting verified claims, never fabricates facts, and
 * recalculates both intrinsic quality and JD-specific match before vs after.
 */
export class EvidenceResumeIntegrator {
  static integrateEvidenceIntoResume(params: {
    currentDoc: ResumeDoc;
    jdAnalysis?: JDAnalysis | null;
    vaultEntries: BankEntry[];
    collectedRecords: CollectedEvidenceRecord[];
    evaluationEvidenceByEntry?: Map<string, ProjectEvaluationEvidence>;
  }): EvidenceIntegrationResult {
    const { currentDoc, jdAnalysis, vaultEntries, collectedRecords, evaluationEvidenceByEntry } = params;

    const jdKeywords = jdAnalysis
      ? extractCanonicalJdKeywords([
          ...(jdAnalysis.keywords || []).map((k) => k.canonical),
          ...(jdAnalysis.role?.domain || []),
        ])
      : [];
    const jdTitle = jdAnalysis?.role?.title || null;

    const beforeMatch = jdAnalysis
      ? MatchScoreEngine.calculateScore(currentDoc, jdAnalysis, vaultEntries)
      : null;
    const beforeQuality = ResumeQualityScorer.evaluate(currentDoc, {
      jdAnalysis,
      jdMatchScore: beforeMatch?.totalScore ?? null,
      bankEntries: vaultEntries,
    });

    const usableRecords = filterSufficientResumeClaims(collectedRecords);
    const changesFromNewEvidence: EvidenceIntegrationChange[] = [];
    const omittedEvidence: EvidenceIntegrationResult["omittedEvidence"] = [];

    for (const r of collectedRecords) {
      if (!usableRecords.some((u) => u.id === r.id)) {
        omittedEvidence.push({
          entryTitle: r.entryTitle,
          category: r.category,
          reason: `Excluded due to verification/provenance status (${r.verificationStatus} / ${r.sourceClassification}).`,
        });
      }
    }

    const nextDoc: ResumeDoc = JSON.parse(JSON.stringify(currentDoc)) as ResumeDoc;

    const tryApplyClaimToBullets = (
      entryId: string,
      entryTitle: string,
      existingBullets: ResumeBulletDoc[],
      claimText: string,
      sourceIds: string[],
      reason: string
    ): ResumeBulletDoc[] => {
      const normalizedClaim = normalizeActionBulletText(claimText);
      if (!normalizedClaim) return existingBullets;

      // Avoid duplicating if the concept already lives cleanly in existing bullets
      if (existingBullets.some((b) => computeTokenJaccard(b.text, normalizedClaim) >= 0.45)) {
        return existingBullets;
      }

      const newBullet: ResumeBulletDoc = {
        id: `ev_${entryId}_${changesFromNewEvidence.length + 1}`,
        text: normalizedClaim,
        provenance: "bank",
        sourceBulletIds: existingBullets[0]?.sourceBulletIds || [],
        sourceFactIds: sourceIds,
        validatorStatus: "passed",
      };

      changesFromNewEvidence.push({
        entryId,
        entryTitle,
        bulletId: newBullet.id,
        afterText: normalizedClaim,
        reason,
        sourceIds,
      });

      return [...existingBullets, newBullet];
    };

    // 1. Apply relevant usable evidence records onto matching experience or project entries
    for (const rec of usableRecords) {
      const claim = rec.usableClaims[0];
      if (!claim) continue;

      const rel = isEvidenceRelevantToJd(claim.claimText, rec.category, jdKeywords, jdTitle);
      if (!rel.relevant) {
        omittedEvidence.push({
          entryTitle: rec.entryTitle,
          category: rec.category,
          reason: "Kept in Career Vault: verified evidence is not relevant to the current target JD.",
        });
        continue;
      }

      const targetExp = (nextDoc.experience || []).find(
        (e) => e.id === rec.entryId || `${e.position}`.toLowerCase() === rec.entryTitle.toLowerCase()
      );
      if (targetExp) {
        const sourceIds = [rec.sourceId, rec.sourceEvidenceId, rec.id].filter((x): x is string => Boolean(x));
        targetExp.bullets = tryApplyClaimToBullets(
          targetExp.id,
          `${targetExp.position} @ ${targetExp.company}`,
          targetExp.bullets || [],
          claim.claimText,
          sourceIds,
          `Added user-confirmed ${rec.category.replace(/_/g, " ")} evidence${rel.matchedKeywords.length ? ` matching ${rel.matchedKeywords.join(", ")}` : ""}.`
        );
        continue;
      }

      const targetProj = (nextDoc.projects || []).find(
        (p) => p.id === rec.entryId || p.name.toLowerCase().includes(rec.entryTitle.toLowerCase().split("—")[0].trim())
      );
      if (targetProj) {
        const sourceIds = [rec.sourceId, rec.sourceEvidenceId, rec.id].filter((x): x is string => Boolean(x));
        targetProj.bullets = tryApplyClaimToBullets(
          targetProj.id,
          targetProj.name,
          targetProj.bullets || [],
          claim.claimText,
          sourceIds,
          `Added user-confirmed ${rec.category.replace(/_/g, " ")} evidence${rel.matchedKeywords.length ? ` matching ${rel.matchedKeywords.join(", ")}` : ""}.`
        );
      }
    }

    // 2. Apply verified project testing & evaluation evidence where relevant
    if (evaluationEvidenceByEntry) {
      for (const proj of nextDoc.projects || []) {
        const evalRec = evaluationEvidenceByEntry.get(proj.id);
        if (!evalRec || evalRec.verificationStatus !== "user_verified") continue;
        const assess = assessProjectEvaluationEvidence(evalRec);
        if (!assess.hasEvaluationEvidence || assess.confusesTestingWithDeployment) continue;

        const evalSentenceParts = [`Validated via ${evalRec.testMethodology.trim()}`];
        if (evalRec.testCases.length > 0) {
          evalSentenceParts.push(`covering ${evalRec.testCases.slice(0, 3).join(", ")}`);
        }
        if (evalRec.evaluationMetrics?.trim()) {
          evalSentenceParts.push(`(${evalRec.evaluationMetrics.trim()})`);
        } else if (evalRec.observedFailures.length > 0) {
          evalSentenceParts.push(`catching ${evalRec.observedFailures[0]}`);
        }
        const evalBulletText = evalSentenceParts.join(" ");

        const rel = isEvidenceRelevantToJd(evalBulletText, "testing_evaluation", jdKeywords, jdTitle);
        if (!rel.relevant && jdKeywords.length > 0) {
          omittedEvidence.push({
            entryTitle: proj.name,
            category: "testing_evaluation",
            reason: "Project evaluation record omitted because target JD focuses on unrelated skills.",
          });
          continue;
        }

        proj.bullets = tryApplyClaimToBullets(
          proj.id,
          proj.name,
          proj.bullets || [],
          evalBulletText,
          [evalRec.id || evalRec.entryId, evalRec.sourceEvidenceId].filter((x): x is string => Boolean(x)),
          "Added verified project testing & evaluation evidence."
        );
      }
    }

    const budgetedDoc = budgetResumeForOnePageA4(nextDoc, {
      jdKeywords,
      preserveOrder: true,
    });

    const enrichedEntriesForMatch: BankEntry[] = vaultEntries.map((entry) => {
      const matchingNew = changesFromNewEvidence.filter((c) => c.entryId === entry.id);
      if (matchingNew.length === 0) return entry;
      return {
        ...entry,
        bullets: [
          ...(entry.bullets || []),
          ...matchingNew.map((ch) => ({
            id: ch.bulletId,
            userId: entry.userId,
            entryId: entry.id,
            text: ch.afterText,
            visibility: "resume" as const,
            verificationStatus: "user_verified" as const,
            usagePolicy: "eligible" as const,
            sortOrder: 99,
            rowVersion: 1,
            createdAt: new Date().toISOString(),
            updatedAt: new Date().toISOString(),
          })),
        ],
      };
    });

    const afterMatch = jdAnalysis
      ? MatchScoreEngine.calculateScore(budgetedDoc, jdAnalysis, enrichedEntriesForMatch)
      : null;
    const afterQuality = ResumeQualityScorer.evaluate(budgetedDoc, {
      jdAnalysis,
      jdMatchScore: afterMatch?.totalScore ?? null,
      bankEntries: enrichedEntriesForMatch,
    });

    return {
      updatedDoc: budgetedDoc,
      changesFromNewEvidence,
      omittedEvidence,
      beforeQuality,
      afterQuality,
      beforeMatch,
      afterMatch,
    };
  }

  /**
   * Persists an evidence-enriched resume as a NEW version (preserving all previous versions
   * intact in `resume_versions` for auditability and instant rollback).
   */
  static async saveEvidenceUpdatedVersion(params: {
    userId: string;
    resumeId: string;
    integrationResult: EvidenceIntegrationResult;
  }) {
    const { userId, resumeId, integrationResult } = params;

    const [docRow, versions] = await Promise.all([
      db
        .select({ id: resumeDocuments.id, title: resumeDocuments.title, jobId: resumeDocuments.jobId })
        .from(resumeDocuments)
        .where(and(eq(resumeDocuments.id, resumeId), eq(resumeDocuments.userId, userId)))
        .limit(1),
      db
        .select({
          id: resumeVersions.id,
          versionNumber: resumeVersions.versionNumber,
        })
        .from(resumeVersions)
        .where(and(eq(resumeVersions.userId, userId), eq(resumeVersions.resumeDocumentId, resumeId)))
        .orderBy(desc(resumeVersions.versionNumber))
        .limit(5),
    ]);

    if (docRow.length === 0) throw new Error("Resume not found");
    const latest = versions[0];
    const nextVersionNumber = (latest?.versionNumber ?? 0) + 1;
    const newVersionId = `ver_${crypto.randomUUID()}`;

    const docWithVersion: ResumeDoc = {
      ...integrationResult.updatedDoc,
      versionId: newVersionId,
      metadata: {
        ...integrationResult.updatedDoc.metadata,
        updatedAt: new Date().toISOString(),
        promptVersion: "evidence-refresh-v1",
      },
    };
    const contentHash = crypto.createHash("sha256").update(JSON.stringify(docWithVersion)).digest("hex");

    await db.transaction(async (tx) => {
      await tx.insert(resumeVersions).values({
        id: newVersionId,
        userId,
        resumeDocumentId: resumeId,
        parentVersionId: latest?.id || null,
        versionNumber: nextVersionNumber,
        versionKind: "ai_revision",
        resumeDocJson: docWithVersion as any,
        contentHash,
        templateId: docWithVersion.template?.id || "dense-single-page",
        templateVersion: docWithVersion.template?.version || "1.0",
        themeJson: (docWithVersion.template?.theme as any) || {},
        pageSize: docWithVersion.page?.size || "A4",
        targetPages: docWithVersion.page?.targetPages || 1,
        rowVersion: 1,
        createdBy: "evidence-refresh",
      });

      await tx
        .update(resumeDocuments)
        .set({ updatedAt: new Date() })
        .where(and(eq(resumeDocuments.id, resumeId), eq(resumeDocuments.userId, userId)));
    });

    return {
      newVersionId,
      previousVersionId: latest?.id || null,
      versionNumber: nextVersionNumber,
      contentHash,
    };
  }
}
