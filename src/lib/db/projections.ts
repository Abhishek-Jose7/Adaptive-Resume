import { and, eq, isNull } from "drizzle-orm";
import { db } from "./client";
import { achievementBullets, bankEntries, bulletFacts } from "./schema";

export const BANK_ENTRY_COLUMNS = {
  id: bankEntries.id,
  userId: bankEntries.userId,
  entryType: bankEntries.entryType,
  title: bankEntries.title,
  organization: bankEntries.organization,
  location: bankEntries.location,
  startDate: bankEntries.startDate,
  endDate: bankEntries.endDate,
  isCurrent: bankEntries.isCurrent,
  descriptionContext: bankEntries.descriptionContext,
  visibility: bankEntries.visibility,
  verificationStatus: bankEntries.verificationStatus,
  sortOrder: bankEntries.sortOrder,
  rowVersion: bankEntries.rowVersion,
  createdAt: bankEntries.createdAt,
  updatedAt: bankEntries.updatedAt,
  deletedAt: bankEntries.deletedAt,
};

export const ACHIEVEMENT_BULLET_COLUMNS = {
  id: achievementBullets.id,
  userId: achievementBullets.userId,
  entryId: achievementBullets.entryId,
  text: achievementBullets.text,
  normalizedText: achievementBullets.normalizedText,
  visibility: achievementBullets.visibility,
  verificationStatus: achievementBullets.verificationStatus,
  usagePolicy: achievementBullets.usagePolicy,
  sortOrder: achievementBullets.sortOrder,
  rowVersion: achievementBullets.rowVersion,
  sourceId: achievementBullets.sourceId,
  createdAt: achievementBullets.createdAt,
  updatedAt: achievementBullets.updatedAt,
  deletedAt: achievementBullets.deletedAt,
};

export const BULLET_FACT_COLUMNS = {
  id: bulletFacts.id,
  userId: bulletFacts.userId,
  bulletId: bulletFacts.bulletId,
  entryId: bulletFacts.entryId,
  factType: bulletFacts.factType,
  factKey: bulletFacts.factKey,
  valueText: bulletFacts.valueText,
  valueNumber: bulletFacts.valueNumber,
  unit: bulletFacts.unit,
  currencyCode: bulletFacts.currencyCode,
  metricKind: bulletFacts.metricKind,
  sourceEvidenceId: bulletFacts.sourceEvidenceId,
  verificationStatus: bulletFacts.verificationStatus,
  createdAt: bulletFacts.createdAt,
};

export function fetchActiveBankEntries(userId: string, limit = 250) {
  return db
    .select(BANK_ENTRY_COLUMNS)
    .from(bankEntries)
    .where(and(eq(bankEntries.userId, userId), isNull(bankEntries.deletedAt)))
    .limit(limit);
}

export function fetchActiveBullets(userId: string, limit = 1500) {
  return db
    .select(ACHIEVEMENT_BULLET_COLUMNS)
    .from(achievementBullets)
    .where(and(eq(achievementBullets.userId, userId), isNull(achievementBullets.deletedAt)))
    .limit(limit);
}

export function fetchUserBulletFacts(userId: string, limit = 3000) {
  return db
    .select(BULLET_FACT_COLUMNS)
    .from(bulletFacts)
    .where(eq(bulletFacts.userId, userId))
    .limit(limit);
}
