import { NextRequest } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth/clerk";
import { BankRepository } from "@/lib/repositories/bankRepository";
import { RoleFitComparisonService } from "@/lib/services/roleFitComparisonService";
import { apiSuccess, handleApiError } from "@/lib/api/response";

const AnalyzeOverviewSchema = z.object({
  rawText: z.string().min(10, "Paste at least a short job description to analyze.").max(30000),
});

export async function POST(req: NextRequest) {
  try {
    const user = await getAuthenticatedUser(req);
    const body = await req.json();
    const { rawText } = AnalyzeOverviewSchema.parse(body);

    const { items: entries } = await BankRepository.listEntries(user.userId, { limit: 100 });
    const comparison = await RoleFitComparisonService.analyzeBoth(rawText, entries, {
      userId: user.userId,
      userEmail: user.email,
      timeoutMs: 11500,
    });

    const active =
      comparison.primaryEngine === "ai" && comparison.ai.available
        ? comparison.ai
        : comparison.deterministic;

    return apiSuccess({
      primaryEngine: comparison.primaryEngine,
      ai: comparison.ai,
      deterministic: comparison.deterministic,
      suggestedSkills: comparison.suggestedSkills,
      // Backward-compatible top-level fields reflecting active default output
      extractedTitle: active.extractedTitle,
      score: active.score,
      suitabilityVerdict: active.suitabilityVerdict,
      summaryInsight: active.summaryInsight,
      matchedSkills: active.matchedSkills,
      tagOnlySkills: active.tagOnlySkills,
      missingSkills: active.missingSkills,
      relevantEvidenceLabels: active.relevantEvidenceLabels,
      totalFactsCount: active.totalFactsCount,
      providerLabel: active.providerLabel,
      modelName: active.modelName,
      source: comparison.primaryEngine === "ai" ? "ai_grounded" : "evidence_engine",
    });
  } catch (error) {
    return handleApiError(error);
  }
}
