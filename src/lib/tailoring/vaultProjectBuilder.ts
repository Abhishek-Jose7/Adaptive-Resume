import { BankEntry } from "@/types/bank";
import { ResumeBulletDoc, ResumeDoc, ResumeProject } from "@/types/resume";
import { estimateA4DensityUnits, getA4TargetUnits } from "@/lib/editor/onePageA4Budgeter";
import { isPipeTechStackLine, selectProjectAnglePoints } from "@/lib/tailoring/projectAngleSelector";
import { cleanBulletText, sanitizeBullets, shortenProjectDescription } from "@/lib/utils/projectUtils";

function normalizeProjectKey(raw?: string | null): string {
  const cleaned = cleanBulletText(raw).toLowerCase();
  if (!cleaned) return "";
  const primarySegment = cleaned.split(/\s+[—–-]\s+/)[0]?.trim() || cleaned;
  return primarySegment.replace(/[^a-z0-9]+/g, "");
}

/**
 * Finds the matching `ResumeProject` in the current draft for a Career Vault entry, if present.
 */
export function findMatchingProjectInDoc(
  doc: Pick<ResumeDoc, "projects">,
  entry: BankEntry
): ResumeProject | undefined {
  const entryKey = normalizeProjectKey(entry.title);
  const entryBulletIds = new Set((entry.bullets || []).map((b) => b.id));

  return (doc.projects || []).find((proj) => {
    if (entryKey && normalizeProjectKey(proj.name) === entryKey) return true;
    return (proj.bullets || []).some((b) =>
      (b.sourceBulletIds || []).some((sid) => entryBulletIds.has(sid))
    );
  });
}

/**
 * Checks whether a Career Vault project entry is already represented in the current resume draft.
 */
export function isVaultProjectInDoc(doc: Pick<ResumeDoc, "projects">, entry: BankEntry): boolean {
  return Boolean(findMatchingProjectInDoc(doc, entry));
}

function buildDescriptionFallback(entry: BankEntry, bulletsText: string[], hasStackOrRole: boolean): string | undefined {
  if (hasStackOrRole || bulletsText.length >= 2) return undefined;
  const shortened = shortenProjectDescription(entry.descriptionContext, 75);
  if (!shortened) return undefined;
  const lowerShort = shortened.toLowerCase();
  if (bulletsText.some((b) => b.toLowerCase().includes(lowerShort.slice(0, 24)))) {
    return undefined;
  }
  return shortened;
}

/**
 * Builds a single crisp, sanitized `ResumeProject` from a Career Vault project entry,
 * keeping its pipe tech stack header (if present or derivable from grounded tool facts)
 * and selecting high-impact bullets tailored to the draft's active role/skills context.
 */
export function buildFittedResumeProjectFromVaultEntry(
  entry: BankEntry,
  options?: {
    jdKeywords?: string[];
    targetTitle?: string | null;
    maxAchievementBullets?: number;
    idSuffix?: string;
  }
): ResumeProject {
  const cleanTitle = cleanBulletText(entry.title) || "Untitled Project";
  const cleanOrg = cleanBulletText(entry.organization);

  const eligibleBullets = (entry.bullets || [])
    .slice()
    .sort((a, b) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0))
    .map((b) => ({
      ...b,
      cleanText: cleanBulletText(b.text),
    }))
    .filter((b) => b.cleanText.length > 0 && b.usagePolicy !== "never_use");

  const bulletByCleanText = new Map(eligibleBullets.map((b) => [b.cleanText, b]));

  const selection = selectProjectAnglePoints({
    title: cleanTitle,
    descriptionContext: entry.descriptionContext,
    bullets: eligibleBullets.map((b) => ({
      id: b.id,
      text: b.cleanText,
      sortOrder: b.sortOrder,
    })),
    jdKeywords: options?.jdKeywords || [],
    jdTitle: options?.targetTitle,
    confidenceRank: typeof entry.sortOrder === "number" ? entry.sortOrder : 0,
    maxBullets: Math.max(1, options?.maxAchievementBullets ?? 2),
  });

  const finalStrings = [...selection.bullets];
  const hasExplicitStackLine = finalStrings.length > 0 && isPipeTechStackLine(finalStrings[0]);

  if (!hasExplicitStackLine && entry.facts && entry.facts.length > 0) {
    const techFacts = Array.from(
      new Set(
        entry.facts
          .filter((f) => f.factType === "tool" || f.factType === "technology")
          .map((f) => cleanBulletText(f.valueText))
          .filter(Boolean)
      )
    ).slice(0, 6);
    if (techFacts.length >= 2) {
      finalStrings.unshift(techFacts.join(" | "));
    }
  }

  const projectId = options?.idSuffix || `proj_${entry.id}_${Date.now()}`;
  const bullets: ResumeBulletDoc[] = finalStrings
    .map((rawText, idx): ResumeBulletDoc | null => {
      const text = cleanBulletText(rawText);
      if (!text) return null;
      const sourceBullet = bulletByCleanText.get(text);
      return {
        id: `${projectId}_b_${idx}`,
        text,
        provenance: "bank",
        sourceBulletIds: sourceBullet ? [sourceBullet.id] : [],
        sourceFactIds: sourceBullet?.facts ? sourceBullet.facts.map((f) => f.id) : [],
        validatorStatus: "passed",
      };
    })
    .filter((b): b is ResumeBulletDoc => b !== null);

  const hasStack = bullets.length > 0 && isPipeTechStackLine(bullets[0].text);
  const role = !hasStack && cleanOrg ? cleanOrg : undefined;

  return {
    id: projectId,
    name: cleanTitle,
    role,
    description: buildDescriptionFallback(
      entry,
      bullets.map((b) => b.text),
      hasStack || Boolean(role)
    ),
    confidenceRank: typeof entry.sortOrder === "number" ? entry.sortOrder : undefined,
    bullets,
  };
}

/**
 * Trims unpinned extra bullets (beyond stack + 2 achievements) from sibling projects when
 * inserting an additional project onto a single-page A4 resume, without removing any project.
 */
function trimOverflowingSiblingBullets(
  projects: ResumeProject[],
  protectedProjectId: string
): ResumeProject[] {
  return projects.map((proj) => {
    if (proj.id === protectedProjectId) return proj;
    const cleaned = sanitizeBullets(proj.bullets);
    const hasStack = cleaned.length > 0 && isPipeTechStackLine(cleaned[0].text);
    const maxLen = hasStack ? 3 : 2;
    if (cleaned.length <= maxLen && !proj.description) return { ...proj, bullets: cleaned };

    const kept: ResumeBulletDoc[] = [];
    for (let i = 0; i < cleaned.length; i++) {
      if (i < maxLen || cleaned[i].pinned) {
        kept.push(cleaned[i]);
      }
    }
    return {
      ...proj,
      description: kept.length > 0 ? undefined : proj.description,
      bullets: kept,
    };
  });
}

/**
 * Inserts (or replaces) a Career Vault project into `doc` with sanitized, A4-fitted points
 * while guaranteeing the chosen project itself stays present in the draft.
 */
export function insertFittedProjectIntoDoc(
  doc: ResumeDoc,
  entry: BankEntry,
  options?: {
    jdKeywords?: string[];
    replaceProjectId?: string;
    idSuffix?: string;
  }
): ResumeDoc {
  const inferredKeywords =
    options?.jdKeywords && options.jdKeywords.length > 0
      ? options.jdKeywords
      : [
          ...(doc.skills || []).map((s) => cleanBulletText(s.name)),
          cleanBulletText(doc.profile?.headline),
        ].filter(Boolean);

  const sanitizedExisting: ResumeProject[] = (doc.projects || []).map((proj) => ({
    ...proj,
    bullets: sanitizeBullets(proj.bullets),
  }));

  const targetUnits = getA4TargetUnits(doc);

  const assembleProjects = (newProj: ResumeProject, trimSiblings: boolean): ResumeProject[] => {
    let nextList: ResumeProject[];
    if (options?.replaceProjectId) {
      const replaceIdx = sanitizedExisting.findIndex((p) => p.id === options.replaceProjectId);
      if (replaceIdx >= 0) {
        nextList = [...sanitizedExisting];
        nextList[replaceIdx] = newProj;
      } else {
        nextList = [...sanitizedExisting, newProj];
      }
    } else {
      nextList = [...sanitizedExisting, newProj];
    }
    return trimSiblings ? trimOverflowingSiblingBullets(nextList, newProj.id) : nextList;
  };

  const makeDoc = (projects: ResumeProject[]): ResumeDoc => ({
    ...doc,
    experience: (doc.experience || []).map((exp) => ({
      ...exp,
      bullets: sanitizeBullets(exp.bullets),
    })),
    projects,
  });

  // Try richest -> tighter bullet counts for the inserted project so it fits A4 comfortably
  for (const cap of [3, 2]) {
    const candidate = buildFittedResumeProjectFromVaultEntry(entry, {
      jdKeywords: inferredKeywords,
      targetTitle: doc.profile?.headline,
      maxAchievementBullets: cap,
      idSuffix: options?.idSuffix,
    });
    const directDoc = makeDoc(assembleProjects(candidate, false));
    if (estimateA4DensityUnits(directDoc) <= targetUnits) {
      return directDoc;
    }
  }

  // Try gently trimming overflowing sibling descriptions / >2-bullet projects first while keeping 2 crisp bullets on the selected project
  const twoBulletCandidate = buildFittedResumeProjectFromVaultEntry(entry, {
    jdKeywords: inferredKeywords,
    targetTitle: doc.profile?.headline,
    maxAchievementBullets: 2,
    idSuffix: options?.idSuffix,
  });
  const siblingTrimmedDoc = makeDoc(assembleProjects(twoBulletCandidate, true));
  if (estimateA4DensityUnits(siblingTrimmedDoc) <= targetUnits) {
    return siblingTrimmedDoc;
  }

  // Tight A4 draft: fit 1 punchy achievement bullet (plus stack line if present) so everything stays on 1 page
  const compactCandidate = buildFittedResumeProjectFromVaultEntry(entry, {
    jdKeywords: inferredKeywords,
    targetTitle: doc.profile?.headline,
    maxAchievementBullets: 1,
    idSuffix: options?.idSuffix,
  });
  const compactDoc = makeDoc(assembleProjects(compactCandidate, true));
  if (estimateA4DensityUnits(compactDoc) <= targetUnits) {
    return compactDoc;
  }

  // If existing draft is already beyond heuristic threshold, prefer 2 concise bullets (or whatever fits best in AutoFitLadder) without ever dropping the selected project
  return siblingTrimmedDoc;
}
