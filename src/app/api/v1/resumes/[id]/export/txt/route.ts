import { NextRequest, NextResponse } from "next/server";
import { getAuthUserId } from "@/lib/auth/clerk";
import { ResumeService } from "@/lib/services/resumeService";
import { errorResponse } from "@/lib/api/response";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const userId = await getAuthUserId(req);
  if (!userId) {
    return errorResponse("UNAUTHENTICATED", "Authentication required", 401);
  }

  const { id: resumeId } = await params;
  const modeParam = req.nextUrl.searchParams.get("mode");
  const mode = modeParam === "print" ? "print" : "send";

  try {
    const { text: textContent, filename } = await ResumeService.exportPlainTextWithFilename(userId, resumeId, mode);
    return new NextResponse(textContent, {
      status: 200,
      headers: {
        "Content-Type": "text/plain; charset=utf-8",
        "Content-Disposition": `attachment; filename="${filename}"`,
      },
    });
  } catch (err: any) {
    if (err.message?.includes("Monthly export limit reached") || err.message?.includes("QUOTA_EXHAUSTED")) {
      return errorResponse("QUOTA_EXHAUSTED", err.message, 429);
    }
    return errorResponse("INTERNAL_ERROR", err.message, 500);
  }
}
