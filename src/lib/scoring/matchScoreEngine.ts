import { JDAnalysis, JDKeyword, SeniorityLevel } from "@/types/job";
import { ResumeDoc } from "@/types/resume";
import { BankEntry } from "@/types/bank";
import { matchesTermWithBoundary } from "@/lib/tailoring/projectAngleSelector";

export interface MatchEvidenceDetail {
  keyword: string;
  importance: number | string;
  status: "matched_on_resume" | "in_bank_not_on_resume" | "missing";
  matchedLocations: string[];
  bankEvidence: string[];
}

export interface MatchScoreBreakdown {
  totalScore: number; // 0 to 100
  scoringVersion: "1.0";
  confidence: number;
  isAvailable: boolean;
  unavailableReason?: string;
  evidenceDetails?: MatchEvidenceDetail[];
  dimensions: {
    mustHaveKeywords: { score: number; max: 30; covered: string[]; missing: string[] };
    niceToHaveKeywords: { score: number; max: 10; covered: string[]; missing: string[] };
    relevantAchievements: { score: number; max: 20; details: string };
    responsibilityAlignment: { score: number; max: 15; matchedCount: number; totalCount: number };
    experienceSeniority: { score: number; max: 10; candidateSeniority: string; requiredSeniority: string };
    skillsEvidenceRecency: { score: number; max: 5; recentEvidencedSkillsCount: number };
    parseabilityFormatting: { score: number; max: 10; passFlags: string[]; warnings: string[] };
  };
}

export class MatchScoreEngine {
  /**
   * Calculates Resume-JD Match Score according to PRD Section 10.5
   */
  static calculateScore(
    resume: ResumeDoc,
    jdAnalysis: JDAnalysis,
    bankEntries: BankEntry[] = []
  ): MatchScoreBreakdown {
    // Check if score is unavailable due to low confidence or missing key requirements
    if (jdAnalysis.confidence < 0.3 || jdAnalysis.keywords.length === 0) {
      return {
        totalScore: 0,
        scoringVersion: "1.0",
        confidence: jdAnalysis.confidence,
        isAvailable: false,
        unavailableReason: "Score unavailable — review job requirements",
        dimensions: {
          mustHaveKeywords: { score: 0, max: 30, covered: [], missing: [] },
          niceToHaveKeywords: { score: 0, max: 10, covered: [], missing: [] },
          relevantAchievements: { score: 0, max: 20, details: "Confidence too low" },
          responsibilityAlignment: { score: 0, max: 15, matchedCount: 0, totalCount: 0 },
          experienceSeniority: { score: 0, max: 10, candidateSeniority: "unknown", requiredSeniority: jdAnalysis.role.seniority },
          skillsEvidenceRecency: { score: 0, max: 5, recentEvidencedSkillsCount: 0 },
          parseabilityFormatting: { score: 0, max: 10, passFlags: [], warnings: [] },
        },
      };
    }

    // Extract all text content from resume (supporting both top-level arrays and canonical doc.sections)
    const resumeTextParts: string[] = [];
    const profile = resume.profile || ({} as any);
    if (profile.summary) resumeTextParts.push(profile.summary);
    if (profile.headline) resumeTextParts.push(profile.headline);

    const sections = Array.isArray((resume as any).sections) ? (resume as any).sections : [];
    const sectionItemsByKind = (kinds: string[]) =>
      sections
        .filter((s: any) => kinds.includes(String(s.kind || s.id || "").toLowerCase()) && s.visible !== false)
        .flatMap((s: any) => s.items || []);

    const experiences = (resume.experience && resume.experience.length > 0)
      ? resume.experience
      : sectionItemsByKind(["experience"]);
    const projects = (resume.projects && resume.projects.length > 0)
      ? resume.projects
      : sectionItemsByKind(["projects", "project"]);
    const skillsList = (resume.skills && resume.skills.length > 0)
      ? resume.skills
      : sectionItemsByKind(["skills", "skill_group"]);

    const resumeBulletTexts: string[] = [];
    for (const exp of experiences) {
      if ((exp as any).position) resumeTextParts.push((exp as any).position);
      if ((exp as any).role) resumeTextParts.push((exp as any).role);
      if ((exp as any).company) resumeTextParts.push((exp as any).company);
      if ((exp as any).organization) resumeTextParts.push((exp as any).organization);
      for (const b of exp.bullets || []) {
        if (b.text) {
          resumeTextParts.push(b.text);
          resumeBulletTexts.push(b.text);
        }
      }
    }
    for (const proj of projects) {
      if ((proj as any).name) resumeTextParts.push((proj as any).name);
      if ((proj as any).title) resumeTextParts.push((proj as any).title);
      for (const b of proj.bullets || []) {
        if (b.text) {
          resumeTextParts.push(b.text);
          resumeBulletTexts.push(b.text);
        }
      }
    }
    for (const skill of skillsList) {
      if ((skill as any).name) resumeTextParts.push((skill as any).name);
      if ((skill as any).title) resumeTextParts.push((skill as any).title);
      if ((skill as any).category) resumeTextParts.push((skill as any).category);
      if (Array.isArray((skill as any).items)) {
        resumeTextParts.push(...(skill as any).items);
      }
      if (Array.isArray((skill as any).bullets)) {
        for (const sb of (skill as any).bullets) {
          if (sb?.text) resumeTextParts.push(sb.text);
        }
      }
    }

    const fullResumeText = resumeTextParts.join(" ").toLowerCase();

    // Set of all keywords verified in Data Bank (preserve internal dots for next.js / node.js)
    const bankKeywords = new Set<string>();
    const addBankTokens = (raw: string) => {
      const lower = raw.toLowerCase();
      bankKeywords.add(lower.trim());
      lower.split(/[\s,;()]+/).forEach((w) => {
        const clean = w.replace(/^[.]+|[.]+$/g, "");
        if (clean.length > 1) bankKeywords.add(clean);
      });
    };
    for (const entry of bankEntries) {
      if (entry.title) addBankTokens(entry.title);
      if (entry.descriptionContext) addBankTokens(entry.descriptionContext);
      if (entry.facts) {
        entry.facts.forEach((f) => bankKeywords.add(f.valueText.toLowerCase()));
      }
      if (entry.bullets) {
        entry.bullets.forEach((b) => addBankTokens(b.text));
      }
    }

    // 1. Must-have Keyword Coverage (Weight: 30)
    const mustHaveKeywords = jdAnalysis.keywords.filter(
      (k) => k.priority === "must_have" && k.userOverride !== "removed"
    );
    const coveredMustHave: string[] = [];
    const missingMustHave: string[] = [];

    for (const kw of mustHaveKeywords) {
      const match = this.isKeywordCovered(kw, fullResumeText, bankKeywords);
      if (match) {
        coveredMustHave.push(kw.canonical);
      } else {
        missingMustHave.push(kw.canonical);
      }
    }

    const mustHaveScore =
      mustHaveKeywords.length > 0
        ? Math.round((coveredMustHave.length / mustHaveKeywords.length) * 30)
        : 30;

    // 2. Nice-to-have Keyword Coverage (Weight: 10)
    const niceToHaveKeywords = jdAnalysis.keywords.filter(
      (k) => k.priority === "nice_to_have" && k.userOverride !== "removed"
    );
    const coveredNice: string[] = [];
    const missingNice: string[] = [];

    for (const kw of niceToHaveKeywords) {
      const match = this.isKeywordCovered(kw, fullResumeText, bankKeywords);
      if (match) {
        coveredNice.push(kw.canonical);
      } else {
        missingNice.push(kw.canonical);
      }
    }

    const niceToHaveScore =
      niceToHaveKeywords.length > 0
        ? Math.round((coveredNice.length / niceToHaveKeywords.length) * 10)
        : 10;

    // 3. Relevant Achievement Coverage (Weight: 20)
    // Measures metric density & outcome presence in bullets
    let metricBulletCount = 0;
    for (const bullet of resumeBulletTexts) {
      if (/\d+[%xkm]?/i.test(bullet) || /\$(?:\d+)/i.test(bullet)) {
        metricBulletCount++;
      }
    }
    const achievementRatio =
      resumeBulletTexts.length > 0 ? metricBulletCount / resumeBulletTexts.length : 0;
    const relevantAchievementScore = Math.min(20, Math.round(achievementRatio * 20 * 1.5));

    // 4. Responsibility Alignment (Weight: 15)
    let matchedResponsibilities = 0;
    for (const resp of jdAnalysis.responsibilities) {
      const respWords = resp.text
        .toLowerCase()
        .split(/\s+/)
        .filter((w) => w.length > 4);
      const isMatched = respWords.some((word) => fullResumeText.includes(word));
      if (isMatched) matchedResponsibilities++;
    }
    const responsibilityScore =
      jdAnalysis.responsibilities.length > 0
        ? Math.round((matchedResponsibilities / jdAnalysis.responsibilities.length) * 15)
        : 15;

    // 5. Experience / Seniority Alignment (Weight: 10)
    const candidateSeniority = this.estimateCandidateSeniority(resume, experiences);
    const reqSeniority = jdAnalysis.role.seniority;
    let seniorityScore = 7;

    if (reqSeniority === candidateSeniority) {
      seniorityScore = 10;
    } else if (
      (reqSeniority === "entry" && candidateSeniority === "intern") ||
      (reqSeniority === "intern" && candidateSeniority === "entry")
    ) {
      seniorityScore = 9;
    } else if (
      (reqSeniority === "senior" && candidateSeniority === "lead") ||
      (reqSeniority === "mid" && (candidateSeniority === "senior" || candidateSeniority === "lead"))
    ) {
      seniorityScore = 10; // Senior enough
    } else if (
      (reqSeniority === "lead" || reqSeniority === "senior") &&
      (candidateSeniority === "entry" || candidateSeniority === "intern")
    ) {
      seniorityScore = 3;
    } else if (reqSeniority === "mid" && (candidateSeniority === "entry" || candidateSeniority === "intern")) {
      seniorityScore = 6;
    }

    // 6. Skills Evidence and Recency (Weight: 5)
    let recentSkillsScore = 0;
    if (experiences.length > 0 && (coveredMustHave.length > 0 || resumeBulletTexts.length > 0)) {
      recentSkillsScore = 5;
    } else if (skillsList.length > 0 || projects.length > 0) {
      recentSkillsScore = 3;
    }

    // 7. Parseability and Formatting (Weight: 10)
    const passFlags: string[] = [];
    const warnings: string[] = [];
    let parseabilityScore = 10;

    const candidateName = profile.fullName || profile.name;
    if (candidateName && profile.email) {
      passFlags.push("Standard Contact Information Header");
    } else {
      warnings.push("Missing email or full name in header");
      parseabilityScore -= 3;
    }

    if (experiences.length > 0) {
      passFlags.push("Clear Chronological Experience Section");
    } else {
      warnings.push("Missing Experience Section");
      parseabilityScore -= 4;
    }

    if (resumeBulletTexts.length === 0) {
      warnings.push("No achievement bullets present yet");
      parseabilityScore -= 2;
    } else if (resumeBulletTexts.every((b) => b.length < 350)) {
      passFlags.push("Scannable, concise bullet lengths");
    } else {
      warnings.push("Some bullets are excessively long (>350 chars)");
      parseabilityScore -= 2;
    }

    parseabilityScore = Math.max(0, parseabilityScore);

    // Sum overall score
    const totalScore = Math.min(
      100,
      mustHaveScore +
        niceToHaveScore +
        relevantAchievementScore +
        responsibilityScore +
        seniorityScore +
        recentSkillsScore +
        parseabilityScore
    );

    const evidenceDetails = this.buildExplainableEvidence(resume, jdAnalysis.keywords, bankEntries);

    return {
      totalScore,
      scoringVersion: "1.0",
      confidence: jdAnalysis.confidence,
      isAvailable: true,
      evidenceDetails,
      dimensions: {
        mustHaveKeywords: {
          score: mustHaveScore,
          max: 30,
          covered: coveredMustHave,
          missing: missingMustHave,
        },
        niceToHaveKeywords: {
          score: niceToHaveScore,
          max: 10,
          covered: coveredNice,
          missing: missingNice,
        },
        relevantAchievements: {
          score: relevantAchievementScore,
          max: 20,
          details: `${metricBulletCount} of ${resumeBulletTexts.length} bullets contain quantified metrics`,
        },
        responsibilityAlignment: {
          score: responsibilityScore,
          max: 15,
          matchedCount: matchedResponsibilities,
          totalCount: jdAnalysis.responsibilities.length,
        },
        experienceSeniority: {
          score: seniorityScore,
          max: 10,
          candidateSeniority,
          requiredSeniority: reqSeniority,
        },
        skillsEvidenceRecency: {
          score: recentSkillsScore,
          max: 5,
          recentEvidencedSkillsCount: skillsList.length,
        },
        parseabilityFormatting: {
          score: parseabilityScore,
          max: 10,
          passFlags,
          warnings,
        },
      },
    };
  }

  /**
   * Helper to check if a keyword or synonym is covered in resume text and grounded in Data Bank
   */
  private static estimateCandidateSeniority(
    resume: ResumeDoc,
    experiences: NonNullable<ResumeDoc["experience"]> = []
  ): SeniorityLevel {
    const profileText = `${resume.profile?.headline || ""} ${resume.profile?.summary || ""}`.toLowerCase();
    const isActiveStudent =
      /\b(?:student|b\.?e\.?|b\.?tech|bachelor|undergraduate|expected\s+20\d\d|pursuing)\b/i.test(
        `${profileText} ${(resume.education || []).map((ed) => `${ed.degree} ${ed.endDate || ""}`).join(" ")}`
      );

    // Compute union-merged tenure months so parallel club roles & internships never inflate years
    const intervals: Array<[number, number]> = [];
    const nowMs = Date.now();
    for (const exp of experiences) {
      const startMs = exp.startDate ? Date.parse(exp.startDate) : NaN;
      if (Number.isNaN(startMs)) continue;
      let endMs = exp.endDate ? Date.parse(exp.endDate) : NaN;
      if (Number.isNaN(endMs) || exp.isCurrent) endMs = Math.max(nowMs, startMs);
      // Cap future-dated planned internships reasonably to avoid distorting seniority
      const cappedEnd = Math.min(endMs, nowMs + 30 * 86400_000);
      if (cappedEnd >= startMs) intervals.push([startMs, cappedEnd]);
    }
    intervals.sort((a, b) => a[0] - b[0]);
    let mergedMs = 0;
    let curStart = -1;
    let curEnd = -1;
    for (const [s, e] of intervals) {
      if (curStart === -1) {
        curStart = s;
        curEnd = e;
      } else if (s <= curEnd) {
        curEnd = Math.max(curEnd, e);
      } else {
        mergedMs += curEnd - curStart;
        curStart = s;
        curEnd = e;
      }
    }
    if (curStart !== -1) mergedMs += curEnd - curStart;

    const totalExpYears =
      intervals.length > 0 ? mergedMs / (365.25 * 86400_000) : experiences.length * 1.2;

    const titleText = experiences.map((e) => e.position || "").join(" ");
    const hasSeniorRole = /\b(?:senior|staff|principal|engineering manager|vp|director)\b/i.test(titleText);
    const hasInternOnly =
      experiences.length > 0 &&
      experiences.every((e) => /\b(?:intern|associate|student|trainee|volunteer|council|club)\b/i.test(e.position || ""));

    if (hasSeniorRole && totalExpYears >= 6 && !isActiveStudent) return "lead";
    if ((hasSeniorRole || totalExpYears >= 4.5) && !isActiveStudent) return "senior";
    if (isActiveStudent && (hasInternOnly || totalExpYears < 2.2)) return "intern";
    if (totalExpYears <= 2.0) return "entry";
    return "mid";
  }

  private static buildExplainableEvidence(
    resume: ResumeDoc,
    keywords: JDKeyword[],
    bankEntries: BankEntry[]
  ): MatchEvidenceDetail[] {
    const sections: Array<{ label: string; text: string }> = [
      { label: "Summary", text: resume.profile?.summary || "" },
      ...(resume.experience || []).map((e) => ({
        label: `Experience: ${e.position} @ ${e.company}`,
        text: `${e.position} ${e.company} ${(e.bullets || []).map((b) => b.text).join(" ")}`,
      })),
      ...(resume.projects || []).map((p) => ({
        label: `Project: ${p.name}`,
        text: `${p.name} ${p.description || ""} ${(p.bullets || []).map((b) => b.text).join(" ")}`,
      })),
      { label: "Skills", text: (resume.skills || []).map((s) => s.name).join(" ") },
    ];

    return keywords
      .filter((kw) => kw.userOverride !== "removed")
      .map((kw) => {
        const terms = [kw.canonical, ...(kw.synonyms || [])].filter(Boolean);
        const matchedLocations = sections
          .filter((sec) => terms.some((t) => matchesTermWithBoundary(sec.text, t)))
          .map((sec) => sec.label);

        const bankEvidence = bankEntries
          .filter((entry) => {
            const entryText = `${entry.title || ""} ${entry.descriptionContext || ""} ${(entry.bullets || []).map((b) => b.text).join(" ")}`;
            return terms.some((t) => matchesTermWithBoundary(entryText, t));
          })
          .map((entry) => entry.title || entry.entryType)
          .slice(0, 4);

        const status: MatchEvidenceDetail["status"] =
          matchedLocations.length > 0
            ? "matched_on_resume"
            : bankEvidence.length > 0
              ? "in_bank_not_on_resume"
              : "missing";

        return {
          keyword: kw.canonical,
          importance: kw.importance,
          status,
          matchedLocations,
          bankEvidence,
        };
      });
  }

  private static isKeywordCovered(
    keyword: JDKeyword,
    resumeText: string,
    bankKeywords: Set<string>
  ): boolean {
    const canonical = keyword.canonical.toLowerCase();
    const terms = [keyword.canonical, ...(keyword.synonyms || [])].filter(Boolean);
    const inResume = terms.some((term) => matchesTermWithBoundary(resumeText, term));

    if (!inResume) return false;

    // Grounding check: Must be in bank or confirmed by user override (empty bank allows self-contained docs)
    if (keyword.userOverride === "promoted") {
      return true;
    }

    const bankJoined = Array.from(bankKeywords).join(" ");
    const inBank =
      bankKeywords.has(canonical) ||
      terms.some((term) => bankKeywords.has(term.toLowerCase()) || matchesTermWithBoundary(bankJoined, term));

    return inBank;
  }
}
