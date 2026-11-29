import { NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/clerk";
import { apiError, apiSuccess, handleApiError } from "@/lib/api/response";
import { DraftRegenerationService } from "@/lib/services/draftRegenerationService";
import { z } from "zod";

const RegenerateDraftRequestSchema = z.object({
  instruction: z.string().max(2000).optional().default(""),
  currentDoc: z.record(z.unknown()).optional(),
});

export async function POST(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const user = await getAuthenticatedUser(req);
    const { id: resumeId } = await params;
    const body = await req.json().catch(() => ({}));
    const validated = RegenerateDraftRequestSchema.parse(body);

    const result = await DraftRegenerationService.regenerateDraft(user.userId, resumeId, {
      instruction: validated.instruction,
      currentDoc: validated.currentDoc as any,
    });

    return apiSuccess(result);
  } catch (error: any) {
    if (error?.message === "Resume not found" || error?.message === "Resume document version not found") {
      return apiError("NOT_FOUND", error.message, 404);
    }
    return handleApiError(error);
  }
}
