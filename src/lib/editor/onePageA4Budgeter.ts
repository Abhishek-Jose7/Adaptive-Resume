import { ResumeDoc, ResumeProject, ResumeExperience, ResumeCertification } from "@/types/resume";
import { sortResumeDocChronologically } from "@/lib/utils/resumeOrderUtils";
import {
  confidenceRankToBonus,
  consolidateAwardsForDisplay,
  evaluateCanonicalJdMatches,
  extractCanonicalJdKeywords,
  normalizeDistinctAwardIssuer,
  selectExperienceBulletsForRole,
} from "@/lib/tailoring/projectAngleSelector";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/**
 * Formats ISO dates (`YYYY-MM-DD` / `YYYY-MM`) into concise resume dates (`Jul 2026`),
 * while preserving readable strings like `Present`, `May 2026`, or `2024`.
 */
export function formatResumeDate(raw?: string | null): string {
  if (!raw) return "";
  const trimmed = String(raw).trim();
  if (!trimmed) return "";
  if (/^present$/i.test(trimmed)) return "Present";

  const isoMatch = trimmed.match(/^(\d{4})-(\d{2})(?:-\d{2})?$/);
  if (isoMatch) {
    const year = isoMatch[1];
    const monthIdx = parseInt(isoMatch[2], 10) - 1;
    if (monthIdx >= 0 && monthIdx < 12) {
      return `${MONTHS[monthIdx]} ${year}`;
    }
    return year;
  }
  return trimmed;
}

/**
 * Formats start/end date ranges cleanly across Experience and Education sections:
 * - Converts ISO dates (`2026-07-01` -> `Jul 2026`)
 * - Omits leading hyphens when `startDate` is absent
 * - Marks future Education end dates without a start date as `Expected <Date>`
 */
export function formatResumeDateRange(
  startDate?: string | null,
  endDate?: string | null,
  options?: { isCurrent?: boolean; isEducation?: boolean }
): string {
  const start = formatResumeDate(startDate);
  const rawEnd = (endDate || "").trim();
  const isCurrent = Boolean(options?.isCurrent) || /^present$/i.test(rawEnd);
  const end = isCurrent ? "Present" : formatResumeDate(rawEnd);

  if (start && end) {
    return `${start} – ${end}`;
  }
  if (start && !end) {
    return options?.isCurrent ? `${start} – Present` : start;
  }
  if (!start && end) {
    if (options?.isEducation && !isCurrent && !/^expected\b/i.test(end)) {
      const endYearMatch = end.match(/\b(20\d{2})\b/);
      const currentYear = new Date().getFullYear();
      if (endYearMatch && parseInt(endYearMatch[1], 10) >= currentYear) {
        return `Expected ${end}`;
      }
    }
    return end;
  }
  return options?.isCurrent ? "Present" : "";
}

function cleanBulletWhitespace<T extends { text: string }>(bullets: T[]): T[] {
  return bullets
    .map((b) => ({ ...b, text: (b.text || "").replace(/\s+/g, " ").trim() }))
    .filter((b) => b.text.length > 0);
}

function wrappedLineUnits(text: string, charsPerLine = 92, perLine = 46): number {
  const clean = (text || "").trim();
  if (!clean) return 0;
  return Math.max(1, Math.ceil((clean.length + 4) / charsPerLine)) * perLine;
}

/**
 * Estimates total rendered height on an A4 single sheet (210mm x 297mm) using
 * wrapped line counts plus per-item header/margin overhead.
 */
export function estimateA4DensityUnits(doc: ResumeDoc): number {
  let units = 155; // Name, headline, contact line
  const summary = (doc.profile?.summary || "").trim();
  const headline = (doc.profile?.headline || "").trim();
  if (summary && summary.toLowerCase() !== headline.toLowerCase()) {
    units += 55 + wrappedLineUnits(summary, 96, 46);
  }

  if ((doc.experience?.length || 0) > 0) units += 55;
  for (const exp of doc.experience || []) {
    units += 95; // Position + Company + Dates lines + spacing
    for (const b of exp.bullets || []) {
      units += wrappedLineUnits(b.text, 90, 46) + 6;
    }
  }

  if ((doc.projects?.length || 0) > 0) units += 55;
  for (const proj of doc.projects || []) {
    units += 68;
    if (proj.description) units += wrappedLineUnits(proj.description, 92, 42);
    for (const b of proj.bullets || []) {
      units += wrappedLineUnits(b.text, 90, 46) + 6;
    }
  }

  if ((doc.education?.length || 0) > 0) units += 55;
  for (const edu of doc.education || []) {
    units += 85 + wrappedLineUnits(`${edu.institution || ""} ${edu.degree || ""}`, 90, 44);
  }

  const awardsAndCerts = (doc.awards?.length || 0) + (doc.certifications?.length || 0);
  if (awardsAndCerts > 0) {
    units += 55 + awardsAndCerts * 48;
  }

  if ((doc.skills?.length || 0) > 0) {
    const grouped = new Map<string, string[]>();
    for (const s of doc.skills || []) {
      const cat = s.category || "General";
      const list = grouped.get(cat) || [];
      list.push(s.name);
      grouped.set(cat, list);
    }
    units += 55;
    for (const [cat, items] of grouped.entries()) {
      units += wrappedLineUnits(`${cat}: ${items.join(", ")}`, 96, 46);
    }
  }

  return units;
}

const DEFAULT_TARGET_A4_UNITS = 3250;
const DENSE_TARGET_A4_UNITS = 4250;

export function getA4TargetUnits(doc: Pick<ResumeDoc, "template">): number {
  return doc.template?.id === "dense-single-page"
    ? DENSE_TARGET_A4_UNITS
    : DEFAULT_TARGET_A4_UNITS;
}

/**
 * Shapes a generated/edited ResumeDoc to fit comfortably on a single A4 page (`210mm x 297mm`)
 * while utilizing full page space without leaving large bottom gaps:
 * - Maintains reverse-chronological order for Experience & Education unless user reordered manually
 * - Prioritizes technical/measured experience bullets & user project confidence rank
 * - Retains Professional Summary, Skills at top, 3 projects (when space allows), and awards/certifications
 */
export type ResumeDensityStyle = "concise" | "detailed";

export function budgetResumeForOnePageA4(
  inputDoc: ResumeDoc,
  options?: { jdKeywords?: string[]; preserveOrder?: boolean; densityStyle?: ResumeDensityStyle }
): ResumeDoc {
  const isDenseTemplate = inputDoc.template?.id === "dense-single-page";
  const densityStyle: ResumeDensityStyle =
    options?.densityStyle ||
    ((inputDoc.metadata as unknown as { densityStyle?: ResumeDensityStyle })?.densityStyle === "detailed"
      ? "detailed"
      : "concise");
  const baseTargetUnits = getA4TargetUnits(inputDoc);
  const targetUnits =
    densityStyle === "detailed" ? Math.round(baseTargetUnits * 1.18) : baseTargetUnits;
  const preserveManualOrder =
    Boolean(options?.preserveOrder) || Boolean(inputDoc.metadata?.preserveManualOrder);

  const ordered = preserveManualOrder
    ? {
        ...inputDoc,
        page: {
          size: inputDoc.page?.size || "A4",
          targetPages: densityStyle === "detailed" ? Math.max(1, inputDoc.page?.targetPages || 1) : 1,
        },
      }
    : sortResumeDocChronologically({
        ...inputDoc,
        page: {
          size: inputDoc.page?.size || "A4",
          targetPages: densityStyle === "detailed" ? Math.max(1, inputDoc.page?.targetPages || 1) : 1,
        },
      });

  const jdKeywords = extractCanonicalJdKeywords(options?.jdKeywords || []);

  // Drop redundant summary only when it literally duplicates the headline; sanitize URLs from headline
  const headline = (ordered.profile?.headline || "")
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l && !/^(?:https?:\/\/|www\.|github\.com\/|linkedin\.com\/)/i.test(l))
    .join(" ")
    .replace(/https?:\/\/\S+/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  const summary = (ordered.profile?.summary || "").replace(/https?:\/\/\S+/gi, "").trim();
  const cleanedSummary =
    summary && headline && summary.toLowerCase() === headline.toLowerCase()
      ? ""
      : summary;

  const coveredExpTexts: string[] = [];
  const primaryExpCap = densityStyle === "detailed" ? 4 : isDenseTemplate ? 4 : 3;
  const secondaryExpCap = densityStyle === "detailed" ? 3 : isDenseTemplate ? 3 : 2;
  let experience: ResumeExperience[] = (ordered.experience || []).slice(0, 3).map((e, idx) => {
    const picked = selectExperienceBulletsForRole({
      bullets: cleanBulletWhitespace(e.bullets || []),
      jdKeywords,
      maxBullets: idx <= 1 ? primaryExpCap : secondaryExpCap,
      avoidCoveredTexts: idx > 0 ? [...coveredExpTexts] : undefined,
    });
    coveredExpTexts.push(...picked.map((b) => b.text));
    return {
      ...e,
      bullets: picked,
    };
  });

  // Rank projects by canonical JD relevance + quantified depth + user confidence rank unless manually reordered
  const rawProjects = (ordered.projects || []).map((p, idx) => {
    const cleanedProjectBullets = cleanBulletWhitespace(p.bullets || []);
    const blob = [p.name, p.role || "", p.description || "", ...cleanedProjectBullets.map((b) => b.text)].join(" ");
    const jdEval = evaluateCanonicalJdMatches(blob, jdKeywords);
    const hasMetric = cleanedProjectBullets.some((b) => /\d/.test(b.text));
    const relevanceScore = jdEval.weightedScore + (hasMetric && jdEval.matchedCanonicals.length > 0 ? 6 : 0);
    const rawConf = confidenceRankToBonus(p.confidenceRank);
    const confidenceBonus =
      jdKeywords.length > 0 && jdEval.matchedCanonicals.length === 0
        ? Math.floor(rawConf * 0.2)
        : rawConf;
    return {
      proj: {
        ...p,
        bullets: cleanedProjectBullets,
      },
      score: relevanceScore + confidenceBonus,
      hasConfidenceRank: typeof p.confidenceRank === "number",
      idx,
    };
  });
  if (!preserveManualOrder && (jdKeywords.length > 0 || rawProjects.some((r) => r.hasConfidenceRank))) {
    rawProjects.sort((a, b) => b.score - a.score || a.idx - b.idx);
  }
  let projects: ResumeProject[] = rawProjects.slice(0, isDenseTemplate ? 4 : 3).map((r) => r.proj);

  const awards: ResumeCertification[] = consolidateAwardsForDisplay(
    (ordered.awards || []).map((a) => ({
      ...a,
      issuer: normalizeDistinctAwardIssuer(a.name, a.issuer),
    }))
  );
  const certifications: ResumeCertification[] = [...(ordered.certifications || [])];

  const defaultSectionOrder = ["profile", "skills", "experience", "projects", "education", "certifications"];
  const resolvedSectionOrder =
    ordered.template?.theme?.sectionOrder && ordered.template.theme.sectionOrder.length > 0
      ? ordered.template.theme.sectionOrder
      : defaultSectionOrder;

  const makeCandidate = (): ResumeDoc => ({
    ...ordered,
    profile: {
      ...ordered.profile,
      summary: cleanedSummary,
    },
    template: {
      ...ordered.template,
      theme: {
        ...ordered.template?.theme,
        sectionOrder: resolvedSectionOrder,
      },
    },
    experience,
    projects,
    awards,
    certifications,
    sections: (ordered.sections || []).map((sec) => {
      if (sec.type === "experience") {
        return {
          ...sec,
          items: experience.map((e) => ({
            id: e.id,
            sourceEntryId: e.id,
            sourceBulletIds: e.bullets.flatMap((b) => b.sourceBulletIds || [b.id]),
            title: e.position,
            organization: e.company,
            dates: { start: e.startDate, end: e.endDate || undefined, current: e.isCurrent },
            location: e.location,
            bullets: e.bullets,
          })),
        };
      }
      if (sec.type === "projects") {
        return {
          ...sec,
          items: projects.map((p) => ({
            id: p.id,
            sourceEntryId: p.id,
            sourceBulletIds: p.bullets.flatMap((b) => b.sourceBulletIds || [b.id]),
            title: p.name,
            organization: p.role,
            bullets: p.bullets,
          })),
        };
      }
      return sec;
    }),
  });

  // Pass 1: Remove redundant prose description on projects that already have achievement bullets
  if (estimateA4DensityUnits(makeCandidate()) > targetUnits) {
    projects = projects.map((p) =>
      p.bullets.length > 0 ? { ...p, description: undefined } : p
    );
  }

  // Pass 2: Trim secondary experiences to max 3 bullets, keeping primary roles rich (4 bullets)
  if (estimateA4DensityUnits(makeCandidate()) > targetUnits) {
    experience = experience.map((e, idx) =>
      e.bullets.length > (idx <= 1 ? 4 : 3)
        ? { ...e, bullets: e.bullets.slice(0, idx <= 1 ? 4 : 3) }
        : e
    );
  }

  // Pass 3: Trim project bullets to 3 each (keeping stack line + 2 bullets when applicable)
  if (estimateA4DensityUnits(makeCandidate()) > targetUnits) {
    projects = projects.map((p) =>
      p.bullets.length > 3 ? { ...p, bullets: p.bullets.slice(0, 3) } : p
    );
  }

  // Pass 4: Trim primary experience from 4 -> 3 bullets & project bullets to 2 if still overflowing
  if (estimateA4DensityUnits(makeCandidate()) > targetUnits) {
    experience = experience.map((e) =>
      e.bullets.length > 3 ? { ...e, bullets: e.bullets.slice(0, 3) } : e
    );
  }
  if (estimateA4DensityUnits(makeCandidate()) > targetUnits) {
    projects = projects.map((p) =>
      p.bullets.length > 2 ? { ...p, bullets: p.bullets.slice(0, 2) } : p
    );
  }

  // Pass 5: Gentle cap to 2 bullets on older experiences before dropping a 3rd project
  if (estimateA4DensityUnits(makeCandidate()) > targetUnits) {
    experience = experience.map((e, idx) =>
      idx > 0 && e.bullets.length > 2 ? { ...e, bullets: e.bullets.slice(0, 2) } : e
    );
  }

  // Pass 6: Only if 3+ projects still overflow A4, keep the top 3 or 2 most role-relevant / confident projects
  if (estimateA4DensityUnits(makeCandidate()) > targetUnits && projects.length > 3) {
    projects = projects.slice(0, 3);
  }
  if (estimateA4DensityUnits(makeCandidate()) > targetUnits && projects.length > 2) {
    projects = projects.slice(0, 2);
  }

  return makeCandidate();
}
