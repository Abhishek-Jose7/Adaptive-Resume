import { ResumeDoc } from "@/types/resume";

export interface PageDimensions {
  isA4: boolean;
  pageWidthPx: number;
  pageHeightPx: number;
}

/**
 * Returns canonical CSS pixel dimensions at 96 DPI for A4 (210x297mm) or US Letter (8.5x11in).
 */
export function getPageDimensions(doc?: Partial<ResumeDoc> | null): PageDimensions {
  const isA4 = (doc?.page?.size || "A4") !== "LETTER";
  return {
    isA4,
    pageWidthPx: isA4 ? 794 : 816,
    pageHeightPx: isA4 ? 1123 : 1056,
  };
}

export interface AutoFitSettings {
  step: number; // 1 to 8
  stepDescription: string;
  sectionGapRem: number;
  lineHeight: number;
  fontSizePt: number;
  marginInches: number;
  isCompactVariant: boolean;
  suggestedBulletRemovals: Array<{
    bulletId: string;
    bulletText: string;
    experienceId: string;
    company: string;
  }>;
  overflowWarning?: string;
}

export class AutoFitLadder {
  private static readonly MAX_PAGE_ESTIMATED_CHARS = 4400; // ~1 page dense A4 / US Letter

  /**
   * Recommends the minimum AutoFit ladder step (1..8) needed to fit the document cleanly
   * onto a single A4/LETTER resume page without hiding content.
   */
  static recommendedStepForOnePage(doc: ResumeDoc): number {
    const tid = doc.template?.id || "classic-ats";
    const baseChars = this.calculateTotalChars(doc);
    // Wider/2-column templates wrap slightly taller per character, so nudge effective density up gently.
    const layoutWeight =
      tid === "luxurious-grid"
        ? 1.24
        : tid === "technical-scholar" || tid === "minimal-executive"
          ? 1.14
          : tid === "modern-ats"
            ? 1.08
            : tid === "dense-single-page"
              ? 1.04
              : 1.0;
    const totalChars = Math.round(baseChars * layoutWeight);
    if (totalChars <= 2000) return 1;
    if (totalChars <= 2400) return 2;
    if (totalChars <= 2800) return 3;
    if (totalChars <= 3200) return 4;
    if (totalChars <= 3600) return 5;
    if (totalChars <= 3950) return 6;
    if (totalChars <= 4300) return 7;
    return 8;
  }

  /**
   * Computes gently expanded typography and spacing when a 1-page resume leaves >12% blank space
   * at the bottom of an A4/Letter sheet, while preventing overflow.
   */
  static computeExpandedParams(
    current: {
      fontSizePt: number;
      lineHeight: number;
      sectionGapRem: number;
      marginInches: number;
    },
    measuredHeightPx: number,
    targetHeightPx: number
  ): {
    fontSizePt: number;
    lineHeight: number;
    sectionGapRem: number;
    marginInches: number;
  } {
    if (measuredHeightPx >= targetHeightPx * 0.88 || measuredHeightPx <= 120) {
      return current;
    }
    const headroomRatio = Math.min(1.22, (targetHeightPx * 0.94) / measuredHeightPx);
    return {
      fontSizePt: Math.min(10.6, Number((current.fontSizePt * Math.pow(headroomRatio, 0.32)).toFixed(2))),
      lineHeight: Math.min(1.36, Number((current.lineHeight * Math.pow(headroomRatio, 0.4)).toFixed(3))),
      sectionGapRem: Math.min(0.88, Number((current.sectionGapRem * Math.pow(headroomRatio, 0.85)).toFixed(3))),
      marginInches: current.marginInches,
    };
  }

  /**
   * Computes proportionally tightened typography and spacing values so an overflowing template
   * compresses cleanly onto 1 A4/Letter page on first paint without incremental resize flicker.
   */
  static computeTighterParams(
    current: {
      fontSizePt: number;
      lineHeight: number;
      sectionGapRem: number;
      marginInches: number;
    },
    measuredHeightPx: number,
    targetHeightPx: number
  ): {
    fontSizePt: number;
    lineHeight: number;
    sectionGapRem: number;
    marginInches: number;
  } {
    if (measuredHeightPx <= targetHeightPx || measuredHeightPx <= 0) {
      return current;
    }
    const overflowRatio = Math.max(0.7, Math.min(0.99, (targetHeightPx - 6) / measuredHeightPx));
    return {
      fontSizePt: Math.max(7.2, Number((current.fontSizePt * Math.pow(overflowRatio, 0.72)).toFixed(2))),
      lineHeight: Math.max(1.06, Number((current.lineHeight * Math.pow(overflowRatio, 0.55)).toFixed(3))),
      sectionGapRem: Math.max(0.24, Number((current.sectionGapRem * Math.pow(overflowRatio, 1.35)).toFixed(3))),
      marginInches: Math.max(0.24, Number((current.marginInches * Math.pow(overflowRatio, 1.15)).toFixed(3))),
    };
  }

  /**
   * Calculates deterministic auto-fit ladder settings for 1-page fit
   * PRD Section 10.6
   */
  static evaluateFit(doc: ResumeDoc, currentStep: number = 1): AutoFitSettings {
    const totalChars = this.calculateTotalChars(doc);

    // Baseline settings (Step 1)
    let sectionGapRem = 1.0;
    let lineHeight = 1.4;
    let fontSizePt = 10.5;
    let marginInches = 0.75;
    let isCompactVariant = false;
    let stepDescription = "Standard template spacing & typography";
    const suggestedBulletRemovals: AutoFitSettings["suggestedBulletRemovals"] = [];
    let overflowWarning: string | undefined;

    if (currentStep >= 2) {
      sectionGapRem = 0.65;
      stepDescription = "Step 2: Reduced section gaps to save vertical space";
    }
    if (currentStep >= 3) {
      lineHeight = 1.25;
      stepDescription = "Step 3: Reduced line spacing within readable limits (1.25)";
    }
    if (currentStep >= 4) {
      fontSizePt = 9.5;
      stepDescription = "Step 4: Compact 9.5pt body typography for single-page A4 fit";
    }
    if (currentStep >= 5) {
      marginInches = 0.5;
      stepDescription = "Step 5: Compact print margins (0.5 in)";
    }
    if (currentStep >= 6) {
      sectionGapRem = 0.52;
      stepDescription = "Step 6: Tight section rhythm for single-page A4 fit";
      for (const exp of doc.experience || []) {
        if (exp.bullets.length > 3) {
          for (let i = 3; i < exp.bullets.length; i++) {
            suggestedBulletRemovals.push({
              bulletId: exp.bullets[i].id,
              bulletText: exp.bullets[i].text,
              experienceId: exp.id,
              company: exp.company,
            });
          }
        }
      }
    }
    if (currentStep >= 7) {
      isCompactVariant = true;
      fontSizePt = 9.0;
      lineHeight = 1.18;
      marginInches = 0.42;
      sectionGapRem = 0.45;
      stepDescription = "Step 7: High-density 1-page A4 preset enabled";
    }
    if (currentStep >= 8) {
      isCompactVariant = true;
      fontSizePt = 8.5;
      lineHeight = 1.14;
      marginInches = 0.34;
      sectionGapRem = 0.38;
      stepDescription = "Step 8: Dense single-page ATS layout (zero wasted space)";
    }
    if (totalChars > this.MAX_PAGE_ESTIMATED_CHARS) {
      overflowWarning =
        "One-page fit cannot be achieved without content removal. Review and accept removing non-critical bullets.";
    }

    return {
      step: currentStep,
      stepDescription,
      sectionGapRem,
      lineHeight,
      fontSizePt,
      marginInches,
      isCompactVariant,
      suggestedBulletRemovals,
      overflowWarning,
    };
  }

  private static calculateTotalChars(doc: ResumeDoc): number {
    let count = 0;
    if (doc.profile.summary) count += doc.profile.summary.length;

    const exps = doc.experience && doc.experience.length > 0
      ? doc.experience
      : doc.sections?.find((s) => s.type === "experience")?.items || [];
    for (const exp of exps as any[]) {
      count += (exp.position || exp.title || exp.role || "").length + (exp.company || exp.organization || "").length;
      for (const b of exp.bullets || []) {
        count += (typeof b === "string" ? b : b.text || "").length;
      }
    }

    const edus = doc.education && doc.education.length > 0
      ? doc.education
      : doc.sections?.find((s) => s.type === "education")?.items || [];
    for (const edu of edus as any[]) {
      count += (edu.institution || edu.school || edu.organization || "").length + (edu.degree || edu.title || "").length;
    }

    const projs = doc.projects && doc.projects.length > 0
      ? doc.projects
      : doc.sections?.find((s) => s.type === "projects")?.items || [];
    for (const proj of projs as any[]) {
      count += (proj.name || proj.title || "").length + (proj.description || "").length;
      for (const b of proj.bullets || []) {
        count += (typeof b === "string" ? b : b.text || "").length;
      }
    }

    const skills = doc.skills && doc.skills.length > 0
      ? doc.skills
      : doc.sections?.find((s) => s.type === "skills")?.items || [];
    for (const s of skills as any[]) {
      count += (s.name || s.title || s.category || "").length;
      if (Array.isArray(s.items)) {
        count += s.items.join(" ").length;
      }
    }
    return count;
  }
}
