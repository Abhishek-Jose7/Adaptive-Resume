import { NextRequest } from "next/server";
import { getAuthenticatedUser } from "@/lib/auth/clerk";
import { db } from "@/lib/db/client";
import { stagedItems, importBatches } from "@/lib/db/schema";
import { and, eq } from "drizzle-orm";
import { apiError, apiSuccess, handleApiError } from "@/lib/api/response";

export async function GET(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  try {
    const [user, { id: batchId }] = await Promise.all([getAuthenticatedUser(req), params]);

    const [batchRows, items] = await Promise.all([
      db
        .select({
          id: importBatches.id,
          userId: importBatches.userId,
          sourceId: importBatches.sourceId,
          batchStatus: importBatches.batchStatus,
          totalItems: importBatches.totalItems,
          stagedItemsCount: importBatches.stagedItemsCount,
          createdAt: importBatches.createdAt,
        })
        .from(importBatches)
        .where(and(eq(importBatches.userId, user.userId), eq(importBatches.id, batchId)))
        .limit(1),
      db
        .select({
          id: stagedItems.id,
          userId: stagedItems.userId,
          batchId: stagedItems.batchId,
          entryType: stagedItems.entryType,
          rawSnippet: stagedItems.rawSnippet,
          parsedDataJson: stagedItems.parsedDataJson,
          confidence: stagedItems.confidence,
          status: stagedItems.status,
          resolvedEntryId: stagedItems.resolvedEntryId,
          createdAt: stagedItems.createdAt,
        })
        .from(stagedItems)
        .where(and(eq(stagedItems.userId, user.userId), eq(stagedItems.batchId, batchId)))
        .orderBy(stagedItems.createdAt)
        .limit(250),
    ]);

    const batch = batchRows[0];
    if (!batch) {
      return apiError("NOT_FOUND", "Import batch not found", 404);
    }

    return apiSuccess({ batch, items });
  } catch (error) {
    return handleApiError(error);
  }
}
