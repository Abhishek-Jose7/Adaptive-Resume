import { NextRequest } from "next/server";
import { getAuthUserId } from "@/lib/auth/clerk";
import { successResponse, errorResponse, handleApiError } from "@/lib/api/response";
import { ResumeService } from "@/lib/services/resumeService";
import { ResumeQualityGateService } from "@/lib/export/resumeQualityGate";
import { CanaryDetector } from "@/lib/intelligence/canaryDetector";
import { MatchScoreEngine } from "@/lib/scoring/matchScoreEngine";
import { ResumeDoc } from "@/types/resume";
import { AchievementBullet, BankEntry } from "@/types/bank";
import { JDAnalysis } from "@/types/job";
import { db } from "@/lib/db/client";
import { achievementBullets, bankEntries, jdAnalyses, jobs, resumeVersions } from "@/lib/db/schema";
import { BANK_ENTRY_COLUMNS, ACHIEVEMENT_BULLET_COLUMNS } from "@/lib/db/projections";
import { and, desc, eq, isNull } from "drizzle-orm";

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [userId, { id: resumeId }] = await Promise.all([getAuthUserId(req), params]);

    const resume = await ResumeService.getResume(userId, resumeId);
    if (!resume) return errorResponse("NOT_FOUND", "Resume not found", 404);

    let doc: ResumeDoc = resume.latestVersion?.resumeDocJson as ResumeDoc;
    let shouldSanitize = false;
    // Allow evaluating draft doc passed in body
    try {
      const body = await req.json();
      if (body && body.doc) {
        doc = body.doc;
      }
      if (body && body.sanitize) {
        shouldSanitize = true;
      }
    } catch {
      // no body, use latest version
    }

    if (!doc) return errorResponse("BAD_REQUEST", "No resume document content available to audit", 400);

    const targetJobId = doc.jobId || resume.document.jobId || null;

    // Fetch job, JD analysis, vault entries/bullets, and prior versions in one parallel query batch (zero N+1)
    const [jobRows, jdAnalysisRows, rawEntries, rawBullets, priorVersionRows] = await Promise.all([
      targetJobId
        ? db
            .select({ rawText: jobs.rawText })
            .from(jobs)
            .where(and(eq(jobs.id, targetJobId), eq(jobs.userId, userId)))
            .limit(1)
        : Promise.resolve([]),
      targetJobId
        ? db
            .select({ analysisJson: jdAnalyses.analysisJson })
            .from(jdAnalyses)
            .where(and(eq(jdAnalyses.userId, userId), eq(jdAnalyses.jobId, targetJobId)))
            .orderBy(desc(jdAnalyses.createdAt))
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
        .limit(1500),
      db
        .select({ id: resumeVersions.id, resumeDocJson: resumeVersions.resumeDocJson })
        .from(resumeVersions)
        .where(and(eq(resumeVersions.userId, userId), eq(resumeVersions.resumeDocumentId, resumeId)))
        .orderBy(desc(resumeVersions.versionNumber))
        .limit(4),
    ]);

    const jdText = jobRows[0]?.rawText;
    const jdAnalysis = (jdAnalysisRows[0]?.analysisJson as unknown as JDAnalysis) || null;

    const bulletsByEntry = new Map<string, AchievementBullet[]>();
    for (const b of rawBullets) {
      const list = bulletsByEntry.get(b.entryId) || [];
      list.push(b as unknown as AchievementBullet);
      bulletsByEntry.set(b.entryId, list);
    }
    const vaultEntries: BankEntry[] = rawEntries.map((e) => ({
      ...(e as unknown as BankEntry),
      bullets: bulletsByEntry.get(e.id) || [],
    }));

    const previousVersions: ResumeDoc[] = priorVersionRows
      .filter((v) => v.id !== resume.latestVersion?.id && v.resumeDocJson)
      .map((v) => v.resumeDocJson as unknown as ResumeDoc);

    const jdMatchScore =
      jdAnalysis && jdAnalysis.keywords?.length > 0
        ? MatchScoreEngine.calculateScore(doc, jdAnalysis, vaultEntries).totalScore
        : null;

    const auditOptions = {
      jdText,
      jdAnalysis,
      jdMatchScore,
      bankEntries: vaultEntries,
      previousVersions,
    };

    const audit = ResumeQualityGateService.auditResume(doc, auditOptions);

    if (shouldSanitize && (audit.errors || []).some((e: any) => e.rule === "CANARY_KEYWORD_DETECTED")) {
      const scan = CanaryDetector.detectCanaryTraps(jdText || "");
      const sanitizedDoc = ResumeQualityGateService.sanitizeCanaryKeywords(doc, scan.quarantinedKeywords);
      const postSanitizeAudit = ResumeQualityGateService.auditResume(sanitizedDoc, auditOptions);
      return successResponse({ audit: postSanitizeAudit, sanitizedDoc });
    }

    return successResponse(audit);
  } catch (err) {
    return handleApiError(err);
  }
}
