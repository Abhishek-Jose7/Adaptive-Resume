import { NextRequest } from "next/server";
import { z } from "zod";
import { getAuthenticatedUser } from "@/lib/auth/clerk";
import { BankRepository } from "@/lib/repositories/bankRepository";
import { AchievementBulletInputSchema, VerificationStatusSchema, VisibilitySchema } from "@/lib/validation/bank";
import { apiSuccess, handleApiError } from "@/lib/api/response";

const BatchBulletsSchema = z.object({
  texts: z.array(z.string().min(1).max(2000)).min(1).max(60),
  visibility: VisibilitySchema.default("private"),
  verificationStatus: VerificationStatusSchema.default("unverified"),
  usagePolicy: z.enum(["eligible", "never_use", "require_confirm"]).default("eligible"),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, { id: entryId }] = await Promise.all([getAuthenticatedUser(req), params]);
    const body = await req.json();

    if (Array.isArray(body?.texts)) {
      const validatedBatch = BatchBulletsSchema.parse(body);
      const bulletIds = await BankRepository.createBulletsBatch(user.userId, entryId, validatedBatch.texts, {
        visibility: validatedBatch.visibility,
        verificationStatus: validatedBatch.verificationStatus,
        usagePolicy: validatedBatch.usagePolicy,
      });
      const updatedEntry = await BankRepository.getEntryById(user.userId, entryId);
      return apiSuccess({ bulletIds, entry: updatedEntry }, 201);
    }

    const validated = AchievementBulletInputSchema.parse(body);

    const bulletId = await BankRepository.createBullet(user.userId, entryId, {
      text: validated.text,
      normalizedText: validated.normalizedText,
      visibility: validated.visibility,
      verificationStatus: validated.verificationStatus,
      usagePolicy: validated.usagePolicy,
      sortOrder: validated.sortOrder,
      facts: validated.facts as any,
    });

    const updatedEntry = await BankRepository.getEntryById(user.userId, entryId);
    return apiSuccess({ bulletId, entry: updatedEntry }, 201);
  } catch (error) {
    return handleApiError(error);
  }
}
