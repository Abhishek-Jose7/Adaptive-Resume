import { db } from "@/lib/db/client";
import { bankEntries, achievementBullets, bulletFacts, projectMetadata } from "@/lib/db/schema";
import { eq, and, isNull, inArray } from "drizzle-orm";
import { JDAnalysis, ProjectRecommendation } from "@/types/job";
import { ProjectMaturityLevel } from "@/types/bank";
import { shortenProjectDescription } from "@/lib/utils/projectUtils";
import {
  ACHIEVEMENT_BULLET_COLUMNS,
  BANK_ENTRY_COLUMNS,
  fetchUserBulletFacts,
} from "@/lib/db/projections";

const PROJECT_METADATA_COLUMNS = {
  id: projectMetadata.id,
  userId: projectMetadata.userId,
  entryId: projectMetadata.entryId,
  maturityLevel: projectMetadata.maturityLevel,
  actualContribution: projectMetadata.actualContribution,
  implementationGaps: projectMetadata.implementationGaps,
  unfinishedFeatures: projectMetadata.unfinishedFeatures,
  limitations: projectMetadata.limitations,
  isProductionReady: projectMetadata.isProductionReady,
  architectureNotes: projectMetadata.architectureNotes,
  repositoryUrl: projectMetadata.repositoryUrl,
  liveUrl: projectMetadata.liveUrl,
  createdAt: projectMetadata.createdAt,
  updatedAt: projectMetadata.updatedAt,
};

export class ProjectRecommenderService {
  /**
   * Analyzes all projects in the candidate's Data Bank and produces a ranked shortlist
   * based on relevance to the JD, while strictly respecting project maturity and honest scope.
   */
  static async recommendProjects(
    userId: string,
    jdAnalysis: JDAnalysis
  ): Promise<ProjectRecommendation[]> {
    // 1. Fetch user projects from bank_entries
    const projects = await db
      .select(BANK_ENTRY_COLUMNS)
      .from(bankEntries)
      .where(
        and(
          eq(bankEntries.userId, userId),
          eq(bankEntries.entryType, "project"),
          isNull(bankEntries.deletedAt)
        )
      )
      .limit(100);

    if (projects.length === 0) return [];

    const projectIds = projects.map((p) => p.id);

    // 2. Fetch associated bullets and metadata concurrently, scoped to projects
    const [bullets, facts, metaList] = await Promise.all([
      db
        .select(ACHIEVEMENT_BULLET_COLUMNS)
        .from(achievementBullets)
        .where(
          and(
            eq(achievementBullets.userId, userId),
            inArray(achievementBullets.entryId, projectIds),
            isNull(achievementBullets.deletedAt)
          )
        )
        .limit(1000),
      fetchUserBulletFacts(userId),
      db
        .select(PROJECT_METADATA_COLUMNS)
        .from(projectMetadata)
        .where(and(eq(projectMetadata.userId, userId), inArray(projectMetadata.entryId, projectIds)))
        .limit(100),
    ]);

    const metaMap = new Map(metaList.map((m) => [m.entryId, m]));

    // 3. Extract JD target skills & requirements
    const jdKeywords = (jdAnalysis.keywords || [])
      .map((k) => (k.canonical || (k as any).term || "").toLowerCase())
      .filter(Boolean);

    const recommendations: ProjectRecommendation[] = [];

    for (const proj of projects) {
      const projBullets = bullets.filter((b) => b.entryId === proj.id);
      const projBulletIds = new Set(projBullets.map((b) => b.id));
      const projFacts = facts.filter((f) => f.entryId === proj.id || (f.bulletId && projBulletIds.has(f.bulletId)));
      const meta = metaMap.get(proj.id);

      // Collect project skills and words
      const demonstratedSkills = new Set<string>();
      projFacts.forEach((f) => {
        if (f.factType === "tool" || f.factType === "technology") {
          demonstratedSkills.add(f.valueText);
        }
      });

      const combinedText = [
        proj.title,
        proj.descriptionContext || "",
        ...projBullets.map((b) => b.text),
      ].join(" ").toLowerCase();

      // Find matching requirements
      const supportedRequirements: string[] = [];
      for (const kw of jdKeywords) {
        if (combinedText.includes(kw)) {
          supportedRequirements.push(kw);
          demonstratedSkills.add(kw);
        }
      }

      // Calculate genuine keyword relevance (0.0 to 1.0) without inflating unmatched projects
      const keywordOverlap = supportedRequirements.length;
      const relevanceScore =
        keywordOverlap === 0
          ? 0
          : Math.min(
              1.0,
              parseFloat(
                (keywordOverlap / Math.max(1, Math.min(jdKeywords.length, 4)) * 0.8 +
                  (projBullets.length > 0 ? 0.2 : 0)).toFixed(2)
              )
            );

      // Determine maturity and known gaps from user-confirmed metadata
      const maturityLevel: ProjectMaturityLevel = (meta?.maturityLevel as ProjectMaturityLevel) || "functional_prototype";
      const knownGaps: string[] = [];
      if (meta?.implementationGaps) {
        knownGaps.push(meta.implementationGaps);
      }
      if (meta?.unfinishedFeatures) {
        knownGaps.push(`Unfinished features: ${meta.unfinishedFeatures}`);
      }
      if (meta?.limitations) {
        knownGaps.push(`Known limitations: ${meta.limitations}`);
      }

      // Generate honest, non-inflated draft description strictly from project evidence
      let tailoredDescription =
        shortenProjectDescription(proj.descriptionContext) ||
        projBullets.map((b) => b.text).join(" ") ||
        "";
      if (!tailoredDescription && demonstratedSkills.size > 0) {
        tailoredDescription = `Implemented core project workflows using ${Array.from(demonstratedSkills).slice(0, 3).join(", ")}.`;
      }

      // Ensure NO inflated forbidden terms ("production-ready", "enterprise-grade") appear unless user verified
      if (!meta?.isProductionReady) {
        tailoredDescription = tailoredDescription
          .replace(/production-ready/gi, "functional")
          .replace(/enterprise-grade/gi, "robust")
          .replace(/fully functional/gi, "implemented");
      }

      const rationale =
        supportedRequirements.length > 0
          ? `Directly evidences ${supportedRequirements.slice(0, 3).join(", ")} from your project record. Status: ${maturityLevel.replace(/_/g, " ")}.`
          : `No direct keyword overlap with the target posting yet. Status: ${maturityLevel.replace(/_/g, " ")}.`;

      recommendations.push({
        projectId: proj.id,
        entryId: proj.id,
        title: proj.title,
        projectTitle: proj.title,
        organization: proj.organization,
        maturityLevel,
        relevanceScore: Math.round(relevanceScore * 100),
        relevanceRationale: rationale,
        relevanceExplanation: rationale,
        demonstratedSkills: Array.from(demonstratedSkills),
        supportedRequirements,
        supportedJobRequirements: supportedRequirements,
        existingEvidenceCount: projBullets.length + projFacts.length,
        knownGaps,
        userContribution: meta?.actualContribution || "Builder / Contributor (role unannotated)",
        selected: false, // User MUST explicitly select
        tailoredDescription,
        userApproved: false,
        metadata: meta || undefined,
      } as any);
    }

    // Sort by relevance descending
    recommendations.sort((a, b) => b.relevanceScore - a.relevanceScore);
    return recommendations;
  }

  /**
   * Updates or saves project maturity and honesty metadata
   */
  static async upsertProjectMetadata(
    userId: string,
    entryId: string,
    data: {
      maturityLevel: ProjectMaturityLevel;
      actualContribution?: string;
      implementationGaps?: string;
      unfinishedFeatures?: string;
      limitations?: string;
      isProductionReady?: boolean;
      architectureNotes?: string;
      repositoryUrl?: string;
      liveUrl?: string;
    }
  ): Promise<any> {
    const existing = await db
      .select({ id: projectMetadata.id })
      .from(projectMetadata)
      .where(and(eq(projectMetadata.userId, userId), eq(projectMetadata.entryId, entryId)))
      .limit(1);

    const now = new Date();
    if (existing.length > 0) {
      const [updated] = await db
        .update(projectMetadata)
        .set({
          maturityLevel: data.maturityLevel,
          actualContribution: data.actualContribution,
          implementationGaps: data.implementationGaps,
          unfinishedFeatures: data.unfinishedFeatures,
          limitations: data.limitations,
          isProductionReady: data.isProductionReady ?? false,
          architectureNotes: data.architectureNotes,
          repositoryUrl: data.repositoryUrl,
          liveUrl: data.liveUrl,
          updatedAt: now,
        })
        .where(eq(projectMetadata.id, existing[0].id))
        .returning();
      return updated;
    } else {
      const id = `pm_${Date.now()}`;
      const [inserted] = await db
        .insert(projectMetadata)
        .values({
          id,
          userId,
          entryId,
          maturityLevel: data.maturityLevel,
          actualContribution: data.actualContribution,
          implementationGaps: data.implementationGaps,
          unfinishedFeatures: data.unfinishedFeatures,
          limitations: data.limitations,
          isProductionReady: data.isProductionReady ?? false,
          architectureNotes: data.architectureNotes,
          repositoryUrl: data.repositoryUrl,
          liveUrl: data.liveUrl,
          createdAt: now,
          updatedAt: now,
        })
        .returning();
      return inserted;
    }
  }
}
