import { db } from "../db/client";
import crypto from "crypto";
import {
  importBatches,
  stagedItems,
  sources,
  sourceEvidence,
  bankEntries,
  achievementBullets,
  bulletFacts,
  users,
} from "../db/schema";
import { normalizeExternalUrl } from "../export/linkUtils";
import { and, eq, inArray } from "drizzle-orm";
import { assertValidUserId } from "../db/tenant";
import { safePostgresDate } from "../utils/dateUtils";

export interface StagedItemInput {
  entryType: string;
  rawSnippet?: string;
  parsedDataJson: {
    title: string;
    organization?: string | null;
    location?: string | null;
    startDate?: string | null;
    endDate?: string | null;
    isCurrent?: boolean;
    descriptionContext?: string | null;
    bullets?: string[];
  };
  confidence?: number;
}

export class ImportRepository {
  /**
   * Create an import batch and source record
   */
  static async createBatch(
    userId: string,
    sourceType: string,
    sourceLabel?: string,
    sourceUrl?: string
  ): Promise<{ batchId: string; sourceId: string }> {
    assertValidUserId(userId);
    const sourceId = `src_${crypto.randomUUID()}`;
    const batchId = `batch_${crypto.randomUUID()}`;

    await db.transaction(async (tx) => {
      await tx.insert(sources).values({
        id: sourceId,
        userId,
        sourceType,
        sourceLabel: sourceLabel || sourceType,
        sourceUrl: sourceUrl || null,
        parserVersion: "1.0",
        retentionPolicy: "discard_raw",
      });

      await tx.insert(importBatches).values({
        id: batchId,
        userId,
        sourceId,
        batchStatus: "staged",
        totalItems: 0,
        stagedItemsCount: 0,
      });
    });

    return { batchId, sourceId };
  }

  /**
   * Syncs parsed Personal Details directly into the candidate's `users` profile row.
   * - When `overwriteExisting` is false (auto-sync on parse/stage), only populates blank/null fields.
   * - When `overwriteExisting` is true (on explicit commit), updates all extracted profile fields.
   */
  static async syncPersonalDetailsToProfile(
    userId: string,
    items: Array<{ entryType: string; parsedDataJson: StagedItemInput["parsedDataJson"] }>,
    options: { overwriteExisting?: boolean } = {}
  ): Promise<void> {
    assertValidUserId(userId);
    const personalItem = items.find(
      (item) =>
        item.entryType === "profile" &&
        /personal\s*details|contact/i.test(item.parsedDataJson?.title || "")
    );
    if (!personalItem) return;

    const data = personalItem.parsedDataJson;
    const bullets = data.bullets || [];
    const emailBullet = bullets.find((b) => /^email:\s*/i.test(b))?.replace(/^email:\s*/i, "").trim();
    const phoneBullet = bullets.find((b) => /^phone:\s*/i.test(b))?.replace(/^phone:\s*/i, "").trim();
    const headlineBullet = bullets.find((b) => /^headline:\s*/i.test(b))?.replace(/^headline:\s*/i, "").trim();
    const linkBullets = bullets
      .filter((b) => /^(?:link|github|linkedin|portfolio|website):\s*/i.test(b) || /(?:https?:\/\/|github\.com|linkedin\.com)/i.test(b))
      .map((b) => b.replace(/^(?:link|github|linkedin|portfolio|website):\s*/i, "").trim())
      .filter(Boolean);

    const normalizeHttp = (url: string, hint?: string) => normalizeExternalUrl(url, hint);

    const githubLink = linkBullets.find((l) => /github\.com|^github[:\-\s]/i.test(l));
    const linkedinLink = linkBullets.find((l) => /linkedin\.com|^linkedin[:\-\s]/i.test(l));
    const portfolioLink = linkBullets.find((l) => !/github\.com|linkedin\.com|^github[:\-\s]|^linkedin[:\-\s]/i.test(l));

    const candidateFields: Record<string, string | undefined> = {
      displayName: data.organization?.trim() || undefined,
      contactEmail: emailBullet || undefined,
      phone: phoneBullet || undefined,
      location: data.location?.trim() || undefined,
      headline: (data.descriptionContext || headlineBullet || "").trim().slice(0, 160) || undefined,
      githubUrl: githubLink ? normalizeHttp(githubLink, "GitHub").slice(0, 500) || undefined : undefined,
      linkedinUrl: linkedinLink ? normalizeHttp(linkedinLink, "LinkedIn").slice(0, 500) || undefined : undefined,
      portfolioUrl: portfolioLink ? normalizeHttp(portfolioLink, "Portfolio").slice(0, 500) || undefined : undefined,
    };

    const nonEmptyKeys = Object.keys(candidateFields).filter((k) => Boolean(candidateFields[k]));
    if (nonEmptyKeys.length === 0) return;

    const userUpdates: Record<string, any> = {};

    if (options.overwriteExisting) {
      for (const k of nonEmptyKeys) {
        userUpdates[k] = candidateFields[k];
      }
    } else {
      const [existing] = await db
        .select({
          displayName: users.displayName,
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
        .limit(1);

      if (!existing) return;
      for (const k of nonEmptyKeys) {
        const cur = (existing as Record<string, any>)[k];
        if (!cur || (typeof cur === "string" && cur.trim().length === 0)) {
          userUpdates[k] = candidateFields[k];
        }
      }
    }

    if (Object.keys(userUpdates).length > 0) {
      userUpdates.updatedAt = new Date();
      await db.update(users).set(userUpdates).where(eq(users.id, userId));
    }
  }

  /**
   * Batch insert staged items (bounded round trips, no per-row loops)
   */
  static async addStagedItems(
    userId: string,
    batchId: string,
    items: StagedItemInput[]
  ): Promise<string[]> {
    assertValidUserId(userId);
    if (items.length === 0) return [];

    const stagedRecords = items.map((item) => ({
      id: `staged_${crypto.randomUUID()}`,
      userId,
      batchId,
      entryType: item.entryType,
      rawSnippet: item.rawSnippet || null,
      parsedDataJson: item.parsedDataJson,
      confidence: item.confidence ?? 0.9,
      status: "pending",
    }));

    await db.transaction(async (tx) => {
      await tx.insert(stagedItems).values(stagedRecords);
      await tx
        .update(importBatches)
        .set({
          totalItems: stagedRecords.length,
          stagedItemsCount: stagedRecords.length,
        })
        .where(and(eq(importBatches.userId, userId), eq(importBatches.id, batchId)));
    });

    return stagedRecords.map((r) => r.id);
  }

  /**
   * Get staged items for an import batch
   */
  static async getStagedItems(userId: string, batchId: string) {
    assertValidUserId(userId);
    return db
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
      .where(and(eq(stagedItems.userId, userId), eq(stagedItems.batchId, batchId)))
      .orderBy(stagedItems.createdAt)
      .limit(250);
  }

  /**
   * Commit accepted staged items to Bank Entries and Bullets in a single transaction.
   * Section 7.10 performance requirement: bulk acceptance in <= 5 bounded round trips.
   */
  static async commitStagedItems(
    userId: string,
    batchId: string,
    acceptedItems: Array<{
      stagedItemId: string;
      overrideData?: Partial<StagedItemInput["parsedDataJson"]>;
    }>
  ): Promise<{ committedCount: number; entryIds: string[] }> {
    assertValidUserId(userId);
    if (acceptedItems.length === 0) return { committedCount: 0, entryIds: [] };

    const acceptedIds = acceptedItems.map((a) => a.stagedItemId);
    const overrideMap = new Map(acceptedItems.map((a) => [a.stagedItemId, a.overrideData]));
    const newEntryIds: string[] = [];
    let committedCount = 0;

    await db.transaction(async (tx) => {
      // Atomically claim pending staged rows inside transaction to prevent duplicate commits
      const rows = await tx
        .update(stagedItems)
        .set({ status: "accepted" })
        .where(
          and(
            eq(stagedItems.userId, userId),
            eq(stagedItems.batchId, batchId),
            eq(stagedItems.status, "pending"),
            inArray(stagedItems.id, acceptedIds)
          )
        )
        .returning();

      if (rows.length === 0) return;
      committedCount = rows.length;

      const [batchRecord] = await tx
        .select({ sourceId: importBatches.sourceId })
        .from(importBatches)
        .where(and(eq(importBatches.userId, userId), eq(importBatches.id, batchId)))
        .limit(1);

      const sourceId = batchRecord?.sourceId || null;
      const entryInserts: Array<typeof bankEntries.$inferInsert> = [];
      const bulletInserts: Array<typeof achievementBullets.$inferInsert> = [];
      const factInserts: Array<typeof bulletFacts.$inferInsert> = [];
      const evidenceInserts: Array<typeof sourceEvidence.$inferInsert> = [];
      const statusUpdates: string[] = [];

      for (const row of rows) {
        const rawData = row.parsedDataJson as StagedItemInput["parsedDataJson"];
        const overrides = overrideMap.get(row.id) || {};
        const data = { ...rawData, ...overrides };

        const entryId = `entry_${crypto.randomUUID()}`;
        newEntryIds.push(entryId);
        statusUpdates.push(row.id);

        if (row.entryType === "profile" && /personal\s*details|contact/i.test(data.title)) {
          const bullets = data.bullets || [];
          const emailBullet = bullets.find((b) => /^email:\s*/i.test(b))?.replace(/^email:\s*/i, "").trim();
          const phoneBullet = bullets.find((b) => /^phone:\s*/i.test(b))?.replace(/^phone:\s*/i, "").trim();
          const headlineBullet = bullets.find((b) => /^headline:\s*/i.test(b))?.replace(/^headline:\s*/i, "").trim();
          const linkBullets = bullets
            .filter((b) => /^(?:link|github|linkedin|portfolio|website):\s*/i.test(b) || /(?:https?:\/\/|github\.com|linkedin\.com)/i.test(b))
            .map((b) => b.replace(/^(?:link|github|linkedin|portfolio|website):\s*/i, "").trim())
            .filter(Boolean);
          const normalizeHttp = (url: string) => (url.startsWith("http") ? url : `https://${url}`);
          const githubBullet = linkBullets.find((b) => /github\.com/i.test(b));
          const linkedinBullet = linkBullets.find((b) => /linkedin\.com/i.test(b));
          const portfolioBullet = linkBullets.find((b) => !/github\.com|linkedin\.com/i.test(b));

          const userUpdates: Record<string, any> = {};
          if (data.organization) userUpdates.displayName = data.organization;
          if (emailBullet) userUpdates.contactEmail = emailBullet;
          if (phoneBullet) userUpdates.phone = phoneBullet;
          if (data.location) userUpdates.location = data.location;
          if (data.descriptionContext || headlineBullet) {
            userUpdates.headline = (data.descriptionContext || headlineBullet || "").slice(0, 160);
          }
          if (githubBullet) userUpdates.githubUrl = normalizeHttp(githubBullet);
          if (linkedinBullet) userUpdates.linkedinUrl = normalizeHttp(linkedinBullet);
          if (portfolioBullet) userUpdates.portfolioUrl = normalizeHttp(portfolioBullet);

          if (Object.keys(userUpdates).length > 0) {
            userUpdates.updatedAt = new Date();
            await tx.update(users).set(userUpdates).where(eq(users.id, userId));
          }
        }

        let evidenceId: string | null = null;
        if (sourceId) {
          evidenceId = `ev_${crypto.randomUUID()}`;
          const snippetText = row.rawSnippet || data.title || "Imported content";
          evidenceInserts.push({
            id: evidenceId,
            userId,
            sourceId,
            sourceLocator: `import_batch:${batchId}:${row.entryType}`,
            snippet: snippetText.substring(0, 1000),
            contentHash: crypto.createHash("sha256").update(snippetText).digest("hex"),
            confidence: row.confidence ?? 0.9,
          });
        }

        const rawEndStr = data.endDate != null ? String(data.endDate).trim() : "";
        const rawStartStr = data.startDate != null ? String(data.startDate).trim() : "";
        const isCurrent = Boolean(
          data.isCurrent ||
          (rawEndStr && /^(present|current|now|ongoing)$/i.test(rawEndStr))
        );

        entryInserts.push({
          id: entryId,
          userId,
          entryType: row.entryType,
          title: typeof data.title === "string" && data.title.trim() ? data.title.trim() : "Imported Item",
          organization: typeof data.organization === "string" && data.organization.trim() ? data.organization.trim() : null,
          location: typeof data.location === "string" && data.location.trim() ? data.location.trim() : null,
          startDate: safePostgresDate(rawStartStr || null, false),
          endDate: isCurrent ? null : safePostgresDate(rawEndStr || null, true),
          isCurrent,
          descriptionContext: typeof data.descriptionContext === "string" && data.descriptionContext.trim() ? data.descriptionContext.trim() : null,
          visibility: "private",
          verificationStatus: "user_verified",
          sortOrder: 0,
          rowVersion: 1,
        });

        const safeBullets = Array.isArray(data.bullets)
          ? data.bullets.map((b) => (typeof b === "string" ? b.trim() : String(b ?? "").trim())).filter(Boolean)
          : [];

        if (safeBullets.length > 0) {
          safeBullets.forEach((bulletText, bIdx) => {
            const bulletId = `bullet_${crypto.randomUUID()}`;
            bulletInserts.push({
              id: bulletId,
              userId,
              entryId,
              text: bulletText,
              normalizedText: bulletText.toLowerCase(),
              visibility: "private",
              verificationStatus: "user_verified",
              usagePolicy: "eligible",
              sortOrder: bIdx,
              rowVersion: 1,
              sourceId: sourceId || undefined,
            });

            // Index each skill as an individual fact for precise ATS / role matching
            // Must obey bullet_facts_parent_check XOR constraint: set bulletId OR entryId, never both
            if (row.entryType === "skill_group" || row.entryType === "skill") {
              factInserts.push({
                id: `fact_${crypto.randomUUID()}`,
                userId,
                bulletId,
                entryId: null,
                factType: "tool",
                factKey: "skill",
                valueText: bulletText,
                verificationStatus: "user_verified",
              });
            }
          });
        }
      }

      // 1. Batch insert source evidence if present
      if (evidenceInserts.length > 0) {
        await tx.insert(sourceEvidence).values(evidenceInserts);
      }

      // 2. Batch insert entries (1 query)
      if (entryInserts.length > 0) {
        await tx.insert(bankEntries).values(entryInserts);
      }

      // 3. Batch insert bullets (1 query)
      if (bulletInserts.length > 0) {
        await tx.insert(achievementBullets).values(bulletInserts);
      }

      // 4. Batch insert individual skill/tool facts (1 query)
      if (factInserts.length > 0) {
        await tx.insert(bulletFacts).values(factInserts);
      }

      // 4. Update staged items status (1 query)
      if (statusUpdates.length > 0) {
        await tx
          .update(stagedItems)
          .set({ status: "accepted" })
          .where(
            and(
              eq(stagedItems.userId, userId),
              inArray(stagedItems.id, statusUpdates)
            )
          );
      }

      // 5. Update batch status (1 query)
      await tx
        .update(importBatches)
        .set({ batchStatus: "committed" })
        .where(and(eq(importBatches.userId, userId), eq(importBatches.id, batchId)));
    });

    return { committedCount, entryIds: newEntryIds };
  }

  /**
   * Reject staged items
   */
  static async rejectStagedItems(userId: string, batchId: string, stagedItemIds: string[]) {
    assertValidUserId(userId);
    if (stagedItemIds.length === 0) return;

    await db
      .update(stagedItems)
      .set({ status: "rejected" })
      .where(
        and(
          eq(stagedItems.userId, userId),
          eq(stagedItems.batchId, batchId),
          inArray(stagedItems.id, stagedItemIds)
        )
      );
  }
}
