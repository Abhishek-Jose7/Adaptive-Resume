import { NextRequest } from "next/server";
import { getAuthUserId } from "@/lib/auth/clerk";
import { successResponse, errorResponse, handleApiError } from "@/lib/api/response";
import { db } from "@/lib/db/client";
import { jobs, jdAnalyses } from "@/lib/db/schema";
import { eq, and } from "drizzle-orm";
import { fetchActiveBankEntries, fetchActiveBullets, fetchUserBulletFacts } from "@/lib/db/projections";
import { JdIntelligenceService } from "@/lib/services/jdIntelligenceService";
import { JDAnalysis } from "@/types/job";
import { BankEntry, AchievementBullet, BulletFact } from "@/types/bank";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [userId, { id: jobId }] = await Promise.all([getAuthUserId(req), params]);

    const [jd] = await db
      .select({ analysisJson: jdAnalyses.analysisJson })
      .from(jdAnalyses)
      .where(and(eq(jdAnalyses.jobId, jobId), eq(jdAnalyses.userId, userId)))
      .limit(1);

    if (!jd) {
      return errorResponse("NOT_FOUND", "Job analysis not found. Please analyze the JD first.", 404);
    }

    const [[jobRecord], entries, bullets, facts] = await Promise.all([
      db
        .select({ rawText: jobs.rawText })
        .from(jobs)
        .where(and(eq(jobs.id, jobId), eq(jobs.userId, userId)))
        .limit(1),
      fetchActiveBankEntries(userId),
      fetchActiveBullets(userId),
      fetchUserBulletFacts(userId),
    ]);

    const report = JdIntelligenceService.analyzeQualifications(
      jd.analysisJson as unknown as JDAnalysis,
      entries as unknown as BankEntry[],
      bullets as unknown as AchievementBullet[],
      facts as unknown as BulletFact[],
      jobRecord?.rawText || undefined
    );

    return successResponse(report);
  } catch (err) {
    return handleApiError(err);
  }
}
