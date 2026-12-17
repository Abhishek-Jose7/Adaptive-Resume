import type { BankEntry } from "@/types/bank";
import type { JDAnalysis } from "@/types/job";
import type { ResumeDoc } from "@/types/resume";
import { classifyResumeSkillCategory, isSoftOrGenericSkillFluff } from "@/lib/services/portfolioSkillGrouping";
import {
  computeTokenJaccard,
  containsGenericMotivationalSummary,
  detectTargetRoleArchetype,
  isVagueGenericProjectBullet,
  scoreBulletTechnicalQuality,
} from "@/lib/tailoring/contentIntelligence";
import { matchesTermWithBoundary } from "@/lib/tailoring/projectAngleSelector";

export type QualityDimensionKey =
  | "technicalSpecificity"
  | "achievementStrength"
  | "roleRelevance"
  | "evidenceReliability"
  | "contentDensity"
  | "readability"
  | "atsCompatibility"
  | "redundancy"
  | "skillsOrganization"
  | "projectDifferentiation";

export interface QualityDimensionScore {
  key: QualityDimensionKey;
  label: string;
  score: number; // 0 to 10
  maxScore: 10;
  summary: string;
  evidence: string[];
  ceilingApplied?: string;
}

export interface QualityRecommendation {
  dimension: QualityDimensionKey;
  severity: "critical" | "warning" | "suggestion";
  whatIsWrong: string;
  whyItMatters: string;
  affectedSection: "profile" | "summary" | "skills" | "experience" | "projects" | "education" | "validation";
  recommendedChange: string;
  requiresUserEvidence: boolean;
}

export interface QualityScoringMethodology {
  scoringVersion: "2.0";
  disclaimer: string;
  dimensionRules: Record<QualityDimensionKey, string>;
}

export interface ResumeQualityEvaluation {
  overallScore: number; // 0 to 100
  grade: "A" | "B" | "C" | "D";
  jdMatchScore?: number | null; // Kept explicitly separate from overall quality
  keywordStuffingPenalty: number;
  dimensions: Record<QualityDimensionKey, QualityDimensionScore>;
  recommendations: QualityRecommendation[];
  methodology: QualityScoringMethodology;
  summaryStats: {
    totalChars: number;
    bulletCount: number;
    avgBulletWords: number;
    experienceCount: number;
    projectCount: number;
    skillCount: number;
    duplicatePairCount: number;
    ungroundedClaimCount: number;
  };
}

function clamp10(n: number): number {
  return Math.max(0, Math.min(10, Math.round(n * 10) / 10));
}

function wordCount(text: string): number {
  return text.trim() ? text.trim().split(/\s+/).length : 0;
}

const MECHANISM_DEPTH_PATTERNS: Array<{ label: string; pattern: RegExp }> = [
  { label: "algorithms/parsing", pattern: /\b(?:topological|constraint\s+optimization|deterministic\s+[\w-]*ranking|commit-parsing|bfs|dfs|dijkstra|heuristic|scoring)\b/i },
  { label: "database/storage", pattern: /\b(?:acid|connection\s+pool[a-z]*|pgvector|index(?:ing|ed)?|caching|sqlite|relational\s+state|migration|schema)\b/i },
  { label: "concurrency/consistency", pattern: /\b(?:distributed\s+locks?|idempoten[a-z]*|atomic|concurrency|failover|queues?|backoff|rollback|0%\s*(?:data\s+)?corruption)\b/i },
  { label: "api/protocol", pattern: /\b(?:stdio\s+json-rpc|json-rpc\s+2\.0|mcp\s+server|hmac-signed|webhook|rate\s+limit|rest(?:ful)?\s+api|authoring\s+workflow|approval\s+pipeline)\b/i },
  { label: "retrieval/ml", pattern: /\b(?:vector\s+embeddings?|semantic\s+(?:legal\s+)?retrieval|rag\s+pipeline|chunk(?:ing|ed)|evaluation|regression|classification|crop-ranking\s+fallback)\b/i },
  { label: "testing/resilience", pattern: /\b(?:playwright|selenium|vitest|pytest|ci\s+testing|intermittent\s+connectivity|fallback\s+workflow|headless\s+chromium|automated\s+pdf)\b/i },
];

const ROUTINE_DUTY_PATTERN =
  /^(?:Organised|Coordinated|Managed|Maintained|Built and maintained|Supported|Handled|Served|Assisted)\b.*\b(?:website|operations|logistics|registration|launch|events?|initiatives?)\b/i;

const QUALITY_METHODOLOGY: QualityScoringMethodology = {
  scoringVersion: "2.0",
  disclaimer:
    "Intrinsic structural & technical quality rubric (0-100). Kept separate from JD Match % and is NOT an automated test against third-party commercial ATS vendors.",
  dimensionRules: {
    technicalSpecificity:
      "Evaluates implementation depth (mechanisms, algorithms, DB/concurrency/protocol choices) minus tech-stack laundry lists. Capped at 7.0 if <50% of bullets show mechanism+context, and 8.5 if <4 distinct engineering depth categories appear.",
    achievementStrength:
      "Distinguishes verified outcomes/complexity from routine coordination or site maintenance duties. Capped at 7.5 when <55% of bullets prove measurable outcomes or architectural complexity.",
    roleRelevance:
      "Rewards prominence in Summary, top 2 Skill Groups, Experience #1, and top 2 Projects (capped at 6.8 if target keywords miss the upper fold).",
    evidenceReliability:
      "Measures source provenance, Bank coverage, and absence of ungrounded skills/numbers or cross-version date contradictions.",
    contentDensity:
      "Checks single-page information density balance (sweet spot 2,400-4,250 chars cleanly within target pages).",
    readability:
      "Evaluates human F-pattern scanability: front-loaded verbs, concise bullet lengths (<=30 words), crisp <=2-line summaries, zero split versioned tokens or raw URL header clutter.",
    atsCompatibility:
      "Deterministic structural parseability audit (standard headings, complete contact info, date consistency, link hygiene). Not a commercial ATS guarantee; capped at 8.5 if any entry lacks standard start/end dates.",
    redundancy:
      "Penalizes intra-entry bullet paraphrases and cross-role repetition.",
    skillsOrganization:
      "Checks canonical technical buckets without soft-skill fluff or HTML/CSS in Programming Languages, plus anti-keyword-stuffing caps.",
    projectDifferentiation:
      "Evaluates distinct engineering problems solved across projects without boilerplate repetition or vague pitch phrasing; capped at 7.8 if multiple projects lack testing/failure/tradeoff signals.",
  },
};

/**
 * Evaluates intrinsic resume quality across 10 independent dimensions — separated from
 * JD keyword match % with realistic score ceilings and transparent evidence notes.
 */
export class ResumeQualityScorer {
  static evaluate(
    doc: ResumeDoc,
    options?: {
      jdAnalysis?: JDAnalysis | null;
      jdMatchScore?: number | null;
      bankEntries?: BankEntry[];
      ungroundedClaims?: string[];
      versionContradictions?: string[];
    }
  ): ResumeQualityEvaluation {
    const profile = doc.profile || { name: "", links: [] };
    const headline = profile.headline || "";
    const summary = profile.summary || "";
    const experiences = doc.experience || [];
    const projects = doc.projects || [];
    const skills = (doc.skills || [])
      .map((s: any) =>
        typeof s === "string"
          ? { name: s, category: undefined }
          : { name: s?.name || s?.skill || "", category: s?.category }
      )
      .filter((s) => Boolean(s.name));
    const educations = doc.education || [];
    const jdKeywords = (options?.jdAnalysis?.keywords || []).map((k) => k.canonical).filter(Boolean);
    const jdTitle = options?.jdAnalysis?.role?.title || null;
    const roleArchetype = detectTargetRoleArchetype(jdTitle, jdKeywords);

    const recommendations: QualityRecommendation[] = [];

    const expBullets = experiences.flatMap((e) => (e.bullets || []).map((b) => ({ owner: e.company || e.position, bullet: b })));
    const projBullets = projects.flatMap((p) => (p.bullets || []).map((b) => ({ owner: p.name, bullet: b })));
    const allContentBullets = [
      ...expBullets,
      ...projBullets.filter((pb) => !pb.bullet.text.includes(" | ")),
    ];

    const bulletQualities = allContentBullets.map((item) => {
      const q = scoreBulletTechnicalQuality(item.bullet.text);
      const distinctMechanisms = MECHANISM_DEPTH_PATTERNS.filter((m) =>
        m.pattern.test(item.bullet.text)
      ).map((m) => m.label);
      const toolHits = (
        item.bullet.text.match(
          /\b(?:Next\.js|React|TypeScript|JavaScript|Python|Go|Rust|Java|SQL|SQLite|PostgreSQL|Redis|MySQL|Supabase|Cloudflare|Workers|D1|R2|Queues|Chromium|Docker|Prisma|FastAPI|Node\.js|Flutter|RAG|LLMs?|Embeddings|MCP|JSON-RPC|Railway|Groq)\b/gi
        ) || []
      ).length;
      const isStackListWithoutDepth = toolHits >= 4 && !q.hasEngineeringContext && distinctMechanisms.length <= 1;
      const isRoutineDuty = ROUTINE_DUTY_PATTERN.test(item.bullet.text.trim()) || q.isLowTechLogistics;

      return {
        ...item,
        q,
        distinctMechanisms,
        isStackListWithoutDepth,
        isRoutineDuty,
        words: wordCount(item.bullet.text),
      };
    });

    // 1. Technical Specificity (0-10, implementation depth not keyword count)
    const deepBulletsCount = bulletQualities.filter(
      (b) => b.distinctMechanisms.length >= 1 && (b.q.hasEngineeringContext || b.q.hasTechnicalImplementation) && !b.isStackListWithoutDepth
    ).length;
    const totalDepthCategoriesCovered = new Set(bulletQualities.flatMap((b) => b.distinctMechanisms)).size;
    const stackListCount = bulletQualities.filter((b) => b.isStackListWithoutDepth).length;
    const vagueCount = bulletQualities.filter((b) => isVagueGenericProjectBullet(b.bullet.text)).length;
    const lowTechCount = bulletQualities.filter((b) => b.isRoutineDuty).length;

    const deepRatio = bulletQualities.length > 0 ? deepBulletsCount / bulletQualities.length : 0;
    const mechanismBreadthScore = Math.min(4.0, (totalDepthCategoriesCovered / 5) * 4.0);
    let techSpecRaw = deepRatio * 6.0 + mechanismBreadthScore - stackListCount * 0.8 - vagueCount * 1.2 - lowTechCount * 0.7;
    let techSpecCeiling: string | undefined;
    if (deepRatio < 0.5) {
      techSpecRaw = Math.min(techSpecRaw, 7.0);
      techSpecCeiling = "Capped at 7.0 because <50% of bullets explain internal mechanisms + engineering constraints.";
    } else if (totalDepthCategoriesCovered < 4) {
      techSpecRaw = Math.min(techSpecRaw, 8.5);
      techSpecCeiling = "Capped at 8.5 until >=4 mechanism dimensions (algorithms, DB, concurrency, testing/resilience) are evidenced.";
    }
    const technicalSpecificityScore = clamp10(techSpecRaw);

    if (technicalSpecificityScore < 7.8) {
      recommendations.push({
        dimension: "technicalSpecificity",
        severity: vagueCount > 0 ? "warning" : "suggestion",
        whatIsWrong:
          vagueCount > 0
            ? `${vagueCount} bullet(s) rely on vague marketing claims without concrete architectural mechanisms.`
            : `${Math.max(0, bulletQualities.length - deepBulletsCount)} bullet(s) name technologies without explaining algorithms, database design, failure handling, or performance trade-offs.`,
        whyItMatters:
          "Recruiters and technical interviewers distinguish wrappers from engineering depth by checking how systems actually handle state, latency, consistency, and failure.",
        affectedSection: projects.length > 0 ? "projects" : "experience",
        recommendedChange:
          "Use the Career Vault Evidence-Gap prompts to supply real DB indexing, algorithm logic, testing, or fallback behavior for your key entries.",
        requiresUserEvidence: true,
      });
    }

    // 2. Achievement Strength (0-10, outcomes vs routine duties)
    const activeVerbRatio =
      bulletQualities.length > 0
        ? bulletQualities.filter((b) => b.q.hasStrongActionVerb).length / bulletQualities.length
        : 0;
    const gerundCount = bulletQualities.filter((b) =>
      /^(?:Building|Coordinating|Developing|Managing|Supporting|Handling|Serving|Assisting)\b/i.test(
        b.bullet.text.trim()
      )
    ).length;
    const quantifiedOutcomeBullets = bulletQualities.filter((b) => b.q.hasVerifiedOutcome && !b.isRoutineDuty).length;
    const outcomeOrComplexityBullets = bulletQualities.filter(
      (b) => (b.q.hasVerifiedOutcome || (b.q.hasEngineeringContext && b.distinctMechanisms.length >= 1)) && !b.isRoutineDuty
    ).length;
    const outcomeRatio = bulletQualities.length > 0 ? outcomeOrComplexityBullets / bulletQualities.length : 0;

    let achieveRaw =
      activeVerbRatio * 3.5 +
      outcomeRatio * 4.5 +
      Math.min(2.0, (quantifiedOutcomeBullets / Math.max(1, bulletQualities.length)) * 4.0) -
      gerundCount * 1.1 -
      lowTechCount * 0.6;
    let achieveCeiling: string | undefined;
    if (outcomeRatio < 0.55) {
      achieveRaw = Math.min(achieveRaw, 7.5);
      achieveCeiling = "Capped at 7.5 because <55% of bullets establish verified outcomes or technical complexity beyond duties.";
    }
    const achievementStrengthScore = clamp10(achieveRaw);

    if (gerundCount > 0 || achievementStrengthScore < 7.8) {
      recommendations.push({
        dimension: "achievementStrength",
        severity: gerundCount > 0 ? "warning" : "suggestion",
        whatIsWrong:
          gerundCount > 0
            ? `${gerundCount} bullet(s) start with passive gerunds instead of completed past-tense ownership.`
            : `${quantifiedOutcomeBullets}/${Math.max(1, bulletQualities.length)} bullets include verified measurable impact; remaining items read partly like responsibilities.`,
        whyItMatters:
          "Concrete user scale, latency targets, time saved, or technical complexity separate impactful builders from general task executors.",
        affectedSection: "experience",
        recommendedChange:
          "Answer targeted Evidence-Gap questions in Career Vault to attach verified team counts, turnaround improvements, or failure-mode guarantees.",
        requiresUserEvidence: true,
      });
    }

    // 3. Role Relevance (0-10, prominence above the fold)
    const summaryText = summary.trim();
    const topTwoSkillCategories = Array.from(new Set(skills.map((s) => s.category || ""))).slice(0, 2);
    const upperFoldText = [
      summaryText,
      ...skills.filter((s) => topTwoSkillCategories.includes(s.category || "")).map((s) => s.name),
      ...(experiences[0]?.bullets || []).map((b) => b.text),
      ...projects.slice(0, 2).map((p) => `${p.name} ${p.description || ""} ${(p.bullets || []).map((b) => b.text).join(" ")}`),
    ].join(" ");
    const fullBody = [
      summaryText,
      ...expBullets.map((b) => b.bullet.text),
      ...projects.map((p) => `${p.name} ${p.description || ""} ${(p.bullets || []).map((b) => b.text).join(" ")}`),
    ].join(" ");

    const jdHitsFull = jdKeywords.filter((kw) => matchesTermWithBoundary(fullBody, kw)).length;
    const jdHitsUpperFold = jdKeywords.filter((kw) => matchesTermWithBoundary(upperFoldText, kw)).length;
    const jdCoverageRatio = jdKeywords.length > 0 ? jdHitsFull / jdKeywords.length : 0.72;
    const prominenceRatio = jdHitsFull > 0 ? jdHitsUpperFold / jdHitsFull : 1;
    const summaryMatchesRole =
      !jdTitle || new RegExp(`\\b${jdTitle.split(/\s+/)[0].replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\b`, "i").test(summaryText);
    const hasMotivationalSummary = containsGenericMotivationalSummary(summaryText);

    const archetypeSignal =
      roleArchetype === "backend"
        ? /\b(?:postgresql|sqlite|redis|api|workers|distributed|locking|mcp|json-rpc)\b/i.test(upperFoldText)
        : roleArchetype === "aiml"
          ? /\b(?:rag|embeddings|llms|nlp|ml|classification|groq|python)\b/i.test(upperFoldText)
          : roleArchetype === "fullstack"
            ? /\b(?:next\.js|react|flutter|typescript|api|workers|supabase|postgresql)\b/i.test(upperFoldText)
            : true;

    let roleRelRaw =
      (jdKeywords.length > 0 ? Math.min(1, jdCoverageRatio * 1.15) * 4.5 + prominenceRatio * 2.5 : 6.0) +
      (summaryMatchesRole ? 1.5 : 0) +
      (archetypeSignal ? 1.5 : 0.3) -
      (hasMotivationalSummary ? 2.5 : 0);
    let roleCeiling: string | undefined;
    if (jdKeywords.length > 0 && (!summaryMatchesRole || prominenceRatio < 0.55)) {
      roleRelRaw = Math.min(roleRelRaw, 6.8);
      roleCeiling = "Capped at 6.8 because target role keywords are absent from Summary or buried below the upper fold.";
    }
    const roleRelevanceScore = clamp10(roleRelRaw);

    if (hasMotivationalSummary || roleRelevanceScore < 7) {
      recommendations.push({
        dimension: "roleRelevance",
        severity: hasMotivationalSummary ? "critical" : "suggestion",
        whatIsWrong: hasMotivationalSummary
          ? "Summary includes generic motivational phrases instead of concrete role alignment."
          : "Primary role competencies are underrepresented above the fold (Summary, top 2 Skill Groups, top Role & top 2 Projects).",
        whyItMatters:
          "Human reviewers scan the top half of page 1 first; high-value experience and matching stack belong prominently near the top.",
        affectedSection: "summary",
        recommendedChange:
          "Align Summary, first 2 skill groups, and Project #1–2 explicitly with the target JD's primary specialization.",
        requiresUserEvidence: false,
      });
    }

    // 4. Evidence & Factual Reliability (0-10)
    const bankTexts = (options?.bankEntries || [])
      .map((e) => `${e.title || ""} ${e.organization || ""} ${e.descriptionContext || ""} ${(e.bullets || []).map((b) => b.text).join(" ")}`)
      .join(" \n ");
    const bankCompact = bankTexts.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const ungroundedClaims = options?.ungroundedClaims || [];
    const versionContradictions = options?.versionContradictions || [];
    const tracedBulletsCount =
      allContentBullets.filter((b) => (b.bullet.sourceBulletIds && b.bullet.sourceBulletIds.length > 0) || b.bullet.provenance === "bank")
        .length;
    const provenanceRatio =
      allContentBullets.length > 0
        ? options?.bankEntries && options.bankEntries.length > 0
          ? tracedBulletsCount / allContentBullets.length
          : 0.85
        : 0;
    const missingBankCoveragePenalty =
      options?.bankEntries && options.bankEntries.length > 0 && bankTexts.length > 0
        ? skills.filter((s) => {
            if (isSoftOrGenericSkillFluff(s.name)) return false;
            const compact = s.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
            return !matchesTermWithBoundary(bankTexts, s.name) && !(compact.length >= 4 && bankCompact.includes(compact));
          }).length * 0.6
        : 0;
    const evidenceReliabilityScore = clamp10(
      provenanceRatio * 10 -
        ungroundedClaims.length * 1.8 -
        versionContradictions.length * 2.2 -
        missingBankCoveragePenalty
    );

    if (ungroundedClaims.length > 0 || versionContradictions.length > 0 || evidenceReliabilityScore < 7.5) {
      recommendations.push({
        dimension: "evidenceReliability",
        severity: versionContradictions.length > 0 || ungroundedClaims.length > 0 ? "critical" : "warning",
        whatIsWrong:
          versionContradictions.length > 0
            ? `Version or date conflict detected: ${versionContradictions[0]}`
            : ungroundedClaims.length > 0
              ? `Unsupported claim or unverified skill detected: ${ungroundedClaims[0]}`
              : "Some bullets or skills lack direct Career Data Bank provenance links.",
        whyItMatters:
          "Every claim, metric, date, and technology must withstand technical deep-dives and verification.",
        affectedSection: "validation",
        recommendedChange:
          "Remove unverified technologies or confirm missing source evidence in your Career Data Bank before exporting.",
        requiresUserEvidence: true,
      });
    }

    // 5. Content Density (0-10)
    const serialized = [
      profile.fullName || profile.name || "",
      headline,
      summaryText,
      ...skills.map((s) => `${s.category || ""}: ${s.name}`),
      ...experiences.map((e) => `${e.position} ${e.company} ${(e.bullets || []).map((b) => b.text).join(" ")}`),
      ...projects.map((p) => `${p.name} ${p.description || ""} ${(p.bullets || []).map((b) => b.text).join(" ")}`),
      ...educations.map((ed) => `${ed.institution} ${ed.degree}`),
    ].join(" ");
    const totalChars = serialized.length;
    let densityScore = 9.5;
    if (totalChars < 1200) densityScore = 4.5;
    else if (totalChars < 2000) densityScore = 6.8;
    else if (totalChars <= 4250) densityScore = 9.5;
    else if (totalChars <= 4800) densityScore = 7.8;
    else densityScore = Math.max(4, 7.8 - (totalChars - 4800) / 500);

    if (totalChars > 4600 || totalChars < 1600) {
      recommendations.push({
        dimension: "contentDensity",
        severity: "suggestion",
        whatIsWrong:
          totalChars > 4600
            ? `Content length (${totalChars} chars) exceeds comfortable 1-page density and risks crowding.`
            : `Sparse resume content (${totalChars} chars) leaves major sections under-utilized.`,
        whyItMatters:
          "High-signal 1-page resumes balance crisp technical depth with scannable white space.",
        affectedSection: totalChars > 4600 ? "projects" : "experience",
        recommendedChange:
          totalChars > 4600
            ? "Select Concise style or trim redundant phrases across secondary entries."
            : "Add concrete engineering project or internship achievements backed by your Career Data Bank.",
        requiresUserEvidence: totalChars < 1600,
      });
    }

    // 6. Readability (0-10, human scanability)
    const avgBulletWords =
      bulletQualities.length > 0
        ? bulletQualities.reduce((s, b) => s + b.words, 0) / bulletQualities.length
        : 0;
    const summaryWords = wordCount(summaryText);
    const hasRawUrlInHeadline = /https?:\/\/|github\.com\/|linkedin\.com\//i.test(headline);
    const bloatedBullets = bulletQualities.filter((b) => b.words > 32).length;
    const frontLoadedRatio =
      bulletQualities.length > 0
        ? bulletQualities.filter((b) => b.q.hasStrongActionVerb && b.words >= 8 && b.words <= 32).length /
          bulletQualities.length
        : 0;
    const longProjHeaders = projects.filter(
      (p) => `${p.name} ${p.description || ""}`.length > 105 && Boolean(p.url)
    ).length;

    let readRaw =
      4.5 +
      frontLoadedRatio * 4.8 +
      (summaryWords >= 25 && summaryWords <= 68 ? 0.7 : 0) -
      (hasRawUrlInHeadline ? 2.5 : 0) -
      (summaryWords > 75 ? 1.5 : 0) -
      bloatedBullets * 0.6 -
      longProjHeaders * 0.5 -
      (avgBulletWords > 27 ? (avgBulletWords - 27) * 0.25 : 0);
    let readCeiling: string | undefined;
    if (bloatedBullets >= 2 || longProjHeaders > 0) {
      readRaw = Math.min(readRaw, 8.2);
      readCeiling = "Capped at 8.2 due to multi-line bullets (>32 words) or long project headers sharing space with repo links.";
    }
    const readabilityScore = clamp10(readRaw);

    if (hasRawUrlInHeadline || bloatedBullets > 0) {
      recommendations.push({
        dimension: "readability",
        severity: hasRawUrlInHeadline ? "critical" : "suggestion",
        whatIsWrong: hasRawUrlInHeadline
          ? "Profile headline embeds raw URL text beside header links."
          : `${bloatedBullets} bullet(s) exceed 32 words, slowing human F-pattern scanning.`,
        whyItMatters:
          "Concise front-loaded bullets and clean project headers let engineering managers scan achievements in under 15 seconds.",
        affectedSection: hasRawUrlInHeadline ? "profile" : "projects",
        recommendedChange: hasRawUrlInHeadline
          ? "Strip raw URLs from the headline field."
          : "Tighten verbose secondary clauses while preserving concrete stack and metrics.",
        requiresUserEvidence: false,
      });
    }

    // 7. ATS Compatibility (0-10, structural parseability ONLY — calibrated with honest ceiling)
    const hasEmail = Boolean(profile.email && profile.email.includes("@"));
    const hasPhoneOrLoc = Boolean(profile.phone || profile.location);
    const hasSections = experiences.length + projects.length >= 2 && educations.length >= 1;
    const allExpsHaveDates = experiences.every((e) => Boolean(e.startDate));
    const allEdusHaveDates = educations.every((ed) => Boolean(ed.startDate || ed.endDate));
    const trailingFillerCount = bulletQualities.filter((b) =>
      /,\s*including development and deployment\b/i.test(b.bullet.text)
    ).length;

    let atsRaw =
      (hasEmail ? 2.2 : 0) +
      (profile.fullName || profile.name ? 1.8 : 0) +
      (hasPhoneOrLoc ? 1.0 : 0) +
      (hasSections ? 2.5 : 1.0) +
      (skills.length > 0 ? 1.0 : 0) +
      (allExpsHaveDates && allEdusHaveDates ? 0.5 : 0) -
      (hasRawUrlInHeadline ? 1.8 : 0) -
      trailingFillerCount * 0.8;
    let atsCeiling: string | undefined;
    if (!allExpsHaveDates || !allEdusHaveDates) {
      atsRaw = Math.min(atsRaw, 8.0);
      atsCeiling = "Capped at 8.0 because one or more experience/education entries lack standardized dates.";
    } else {
      atsRaw = Math.min(atsRaw, 9.0);
      atsCeiling = "Capped at 9.0: internal structural parseability check does not claim compatibility with external commercial ATS products.";
    }
    const atsCompatibilityScore = clamp10(atsRaw);

    // 8. Redundancy (0-10; 10 = zero redundancy)
    let duplicatePairCount = 0;
    for (const exp of experiences) {
      const bList = (exp.bullets || []).map((b) => b.text);
      for (let i = 0; i < bList.length; i++) {
        for (let j = i + 1; j < bList.length; j++) {
          if (computeTokenJaccard(bList[i], bList[j]) >= 0.44) duplicatePairCount++;
        }
      }
    }
    for (const proj of projects) {
      const bList = (proj.bullets || []).filter((b) => !b.text.includes(" | ")).map((b) => b.text);
      for (let i = 0; i < bList.length; i++) {
        for (let j = i + 1; j < bList.length; j++) {
          if (computeTokenJaccard(bList[i], bList[j]) >= 0.44) duplicatePairCount++;
        }
      }
    }
    const redundancyScore = clamp10(10 - duplicatePairCount * 2.2);

    if (duplicatePairCount > 0) {
      recommendations.push({
        dimension: "redundancy",
        severity: "warning",
        whatIsWrong: `Detected ${duplicatePairCount} near-duplicate bullet pair(s) repeating the same work within an entry.`,
        whyItMatters:
          "Repeating the same achievement in two bullets wastes prime 1-page space and weakens signal-to-noise ratio.",
        affectedSection: "projects",
        recommendedChange:
          "Consolidate overlapping bullets into one concise statement retaining unique mechanisms and numbers.",
        requiresUserEvidence: false,
      });
    }

    // 9. Skills Organization (0-10)
    const softFluffInSkills = skills.filter((s) => isSoftOrGenericSkillFluff(s.name));
    const misclassifiedMarkupInLang = skills.filter(
      (s) => /language/i.test(s.category || "") && /\b(?:html|css)\b/i.test(s.name)
    );
    const mixedCategorySkills = skills.filter(
      (s) =>
        (/database/i.test(s.category || "") && /\b(?:git|github|playwright|selenium)\b/i.test(s.name)) ||
        (/backend/i.test(s.category || "") && /\b(?:html|css|tailwind)\b/i.test(s.name))
    );
    const keywordStuffingPenalty = skills.length > 36 ? Math.min(20, (skills.length - 36) * 1.2) : 0;
    const uncategorizedCount = skills.filter(
      (s) => !s.category && classifyResumeSkillCategory(s.name) !== null
    ).length;

    const skillsOrganizationScore = clamp10(
      (skills.length > 0 ? 10 : 3) -
        softFluffInSkills.length * 1.2 -
        misclassifiedMarkupInLang.length * 1.8 -
        mixedCategorySkills.length * 1.0 -
        Math.min(2.5, uncategorizedCount * 0.25) -
        (skills.length > 36 ? 2.5 : 0)
    );

    if (
      softFluffInSkills.length > 0 ||
      misclassifiedMarkupInLang.length > 0 ||
      mixedCategorySkills.length > 0
    ) {
      recommendations.push({
        dimension: "skillsOrganization",
        severity: "warning",
        whatIsWrong: [
          softFluffInSkills.length > 0
            ? `Soft-skill filler (${softFluffInSkills.map((s) => s.name).slice(0, 3).join(", ")}) mixed into TECHNICAL SKILLS`
            : "",
          misclassifiedMarkupInLang.length > 0
            ? "HTML/CSS listed under Programming Languages"
            : "",
          mixedCategorySkills.length > 0
            ? "Databases mixed with developer tools or testing utilities"
            : "",
        ]
          .filter(Boolean)
          .join("; "),
        whyItMatters:
          "Misclassified markup languages or personality traits inside Technical Skills undermine technical credibility.",
        affectedSection: "skills",
        recommendedChange:
          "Organize tools into Programming Languages, Frontend Development, Backend Development, Databases, Cloud & Infrastructure, AI/ML, and Developer Tools.",
        requiresUserEvidence: false,
      });
    }

    // 10. Project Differentiation (0-10, uniqueness & technical diversity across projects)
    const projectSignatures = projects.map((p) => {
      const text = `${p.description || ""} ${(p.bullets || []).map((b) => b.text).join(" ")}`;
      const mechanisms = MECHANISM_DEPTH_PATTERNS.filter((m) => m.pattern.test(text)).map((m) => m.label);
      const hasVaguePitch = (p.bullets || []).some((b) => isVagueGenericProjectBullet(b.text));
      const hasTestOrEval =
        /\b(?:test|tests|testing|vitest|playwright|selenium|pytest|ci\s+testing|eval(?:uation)?|benchmark|0%\s*(?:data\s+)?corruption)\b/i.test(
          text
        );
      const opensIdentically = /^(?:Built\s+a\s+(?:mobile|web|collaborative|AI-powered))/i.test(
        ((p.bullets || []).find((b) => !b.text.includes(" | "))?.text || "").trim()
      );
      return { name: p.name, mechanisms, hasVaguePitch, hasTestOrEval, opensIdentically };
    });

    const uniqueMechanismKinds = new Set(projectSignatures.flatMap((s) => s.mechanisms)).size;
    const distinctStrongProjects = projectSignatures.filter(
      (s) => s.mechanisms.length >= 1 && !s.hasVaguePitch
    ).length;
    const boilerplateCount = projectSignatures.filter((s) => s.opensIdentically).length;
    const testedProjectCount = projectSignatures.filter((s) => s.hasTestOrEval).length;

    let projDiffRaw =
      projects.length > 0
        ? (distinctStrongProjects / projects.length) * 5.0 +
          Math.min(2.5, (uniqueMechanismKinds / 5) * 2.5) +
          (testedProjectCount / projects.length) * 2.5 -
          Math.max(0, boilerplateCount - 1) * 0.8
        : 5;
    let projDiffCeiling: string | undefined;
    if (projects.length >= 2 && testedProjectCount < Math.ceil(projects.length / 2)) {
      projDiffRaw = Math.min(projDiffRaw, 7.8);
      projDiffCeiling = "Capped at 7.8 because fewer than half of projects document explicit testing, benchmarks, or evaluation.";
    }
    const projectDifferentiationScore = clamp10(projDiffRaw);

    if (projects.length > 0 && projectDifferentiationScore < 7.8) {
      recommendations.push({
        dimension: "projectDifferentiation",
        severity: "suggestion",
        whatIsWrong:
          testedProjectCount < projects.length
            ? `Only ${testedProjectCount}/${projects.length} projects document failure handling, evaluation, or validation strategy.`
            : "Projects share repetitive opening structures instead of spotlighting unique engineering problems.",
        whyItMatters:
          "Interviewers expect each listed project to prove a distinct engineering capability rather than variations of the same CRUD/AI wrapper.",
        affectedSection: "projects",
        recommendedChange:
          "Specify distinct algorithms, retrieval/eval strategies, or failure recovery mechanisms for projects missing testing/resilience evidence.",
        requiresUserEvidence: true,
      });
    }

    const dimensions: Record<QualityDimensionKey, QualityDimensionScore> = {
      technicalSpecificity: {
        key: "technicalSpecificity",
        label: "Technical Specificity",
        score: technicalSpecificityScore,
        maxScore: 10,
        summary: `${deepBulletsCount}/${Math.max(1, bulletQualities.length)} bullets demonstrate implementation depth across ${totalDepthCategoriesCovered} mechanism categories.`,
        evidence: [
          `Depth bullets: ${deepBulletsCount}/${bulletQualities.length}`,
          `Distinct mechanism categories: ${totalDepthCategoriesCovered}`,
          ...(stackListCount > 0 ? [`Tech stack lists lacking mechanism context: ${stackListCount}`] : []),
        ],
        ceilingApplied: techSpecCeiling,
      },
      achievementStrength: {
        key: "achievementStrength",
        label: "Achievement Strength",
        score: achievementStrengthScore,
        maxScore: 10,
        summary: `${quantifiedOutcomeBullets}/${Math.max(1, bulletQualities.length)} bullets show verified outcomes; ${lowTechCount} routine duty bullet(s).`,
        evidence: [
          `Quantified outcome bullets: ${quantifiedOutcomeBullets}/${bulletQualities.length}`,
          `Verified outcomes or complexity: ${outcomeOrComplexityBullets}/${bulletQualities.length}`,
          `Routine coordination/site duties: ${lowTechCount}`,
        ],
        ceilingApplied: achieveCeiling,
      },
      roleRelevance: {
        key: "roleRelevance",
        label: "Role Relevance",
        score: roleRelevanceScore,
        maxScore: 10,
        summary: hasMotivationalSummary
          ? "Generic summary weakens target role prominence."
          : `${jdHitsUpperFold}/${Math.max(1, jdHitsFull)} matched JD terms appear prominently in the upper fold.`,
        evidence: [
          `Upper-fold JD coverage: ${jdHitsUpperFold}/${Math.max(1, jdKeywords.length)}`,
          `Summary names target role: ${summaryMatchesRole ? "yes" : "no"}`,
        ],
        ceilingApplied: roleCeiling,
      },
      evidenceReliability: {
        key: "evidenceReliability",
        label: "Evidence & Factual Reliability",
        score: evidenceReliabilityScore,
        maxScore: 10,
        summary:
          ungroundedClaims.length + versionContradictions.length === 0
            ? `${tracedBulletsCount}/${Math.max(1, allContentBullets.length)} bullets traced cleanly to source evidence.`
            : `${ungroundedClaims.length + versionContradictions.length} reliability issue(s) flagged.`,
        evidence: [
          `Traced bullets: ${tracedBulletsCount}/${allContentBullets.length}`,
          `Ungrounded claims: ${ungroundedClaims.length}`,
          `Date/version contradictions: ${versionContradictions.length}`,
        ],
      },
      contentDensity: {
        key: "contentDensity",
        label: "Content Density",
        score: clamp10(densityScore),
        maxScore: 10,
        summary: `${totalChars} total characters across ${experiences.length} experience(s) and ${projects.length} project(s).`,
        evidence: [`Total characters: ${totalChars}`, `Sections: ${experiences.length} exp, ${projects.length} proj`],
      },
      readability: {
        key: "readability",
        label: "Readability",
        score: readabilityScore,
        maxScore: 10,
        summary: `Avg ${Math.round(avgBulletWords)} words/bullet; ${Math.round(frontLoadedRatio * 100)}% front-loaded active bullets.`,
        evidence: [
          `Front-loaded crisp bullets: ${Math.round(frontLoadedRatio * 100)}%`,
          `Bullets >32 words: ${bloatedBullets}`,
          `Summary word count: ${summaryWords}`,
        ],
        ceilingApplied: readCeiling,
      },
      atsCompatibility: {
        key: "atsCompatibility",
        label: "Structural Parseability (Internal Heuristic)",
        score: atsCompatibilityScore,
        maxScore: 10,
        summary: hasSections ? "Clean single-column structural hierarchy and standard headings." : "Incomplete core sections.",
        evidence: [
          `Contact fields complete: ${hasEmail && hasPhoneOrLoc ? "yes" : "partial"}`,
          `Standard section dates present: ${allExpsHaveDates && allEdusHaveDates ? "yes" : "incomplete"}`,
        ],
        ceilingApplied: atsCeiling,
      },
      redundancy: {
        key: "redundancy",
        label: "Low Redundancy",
        score: redundancyScore,
        maxScore: 10,
        summary: duplicatePairCount === 0 ? "Zero intra-entry duplicated bullets." : `${duplicatePairCount} overlapping bullet pair(s).`,
        evidence: [`Duplicate pairs detected: ${duplicatePairCount}`],
      },
      skillsOrganization: {
        key: "skillsOrganization",
        label: "Skills Organization",
        score: skillsOrganizationScore,
        maxScore: 10,
        summary:
          softFluffInSkills.length === 0 && misclassifiedMarkupInLang.length === 0
            ? `${skills.length} skills grouped cleanly across ${topTwoSkillCategories.length > 0 ? "canonical categories" : "skills"}.`
            : `${softFluffInSkills.length} soft fluff + ${misclassifiedMarkupInLang.length} miscategorized skill(s).`,
        evidence: [
          `Total skills: ${skills.length}`,
          `Soft-skill fluff items: ${softFluffInSkills.length}`,
          `Markup in Languages: ${misclassifiedMarkupInLang.length}`,
        ],
      },
      projectDifferentiation: {
        key: "projectDifferentiation",
        label: "Project Differentiation",
        score: projectDifferentiationScore,
        maxScore: 10,
        summary: `${distinctStrongProjects}/${Math.max(1, projects.length)} projects show unique mechanisms; ${testedProjectCount}/${Math.max(1, projects.length)} include validation/resilience.`,
        evidence: [
          `Distinct mechanism kinds across projects: ${uniqueMechanismKinds}`,
          `Projects with testing/failure evidence: ${testedProjectCount}/${projects.length}`,
        ],
        ceilingApplied: projDiffCeiling,
      },
    };

    const rawAverage100 =
      (Object.values(dimensions).reduce((acc, d) => acc + d.score, 0) / 100) * 100;
    const overallScore = Math.max(0, Math.min(100, Math.round(rawAverage100 - keywordStuffingPenalty)));
    const grade: "A" | "B" | "C" | "D" =
      overallScore >= 86 ? "A" : overallScore >= 72 ? "B" : overallScore >= 58 ? "C" : "D";

    return {
      overallScore,
      grade,
      jdMatchScore: options?.jdMatchScore ?? null,
      keywordStuffingPenalty: Math.round(keywordStuffingPenalty),
      dimensions,
      recommendations,
      methodology: QUALITY_METHODOLOGY,
      summaryStats: {
        totalChars,
        bulletCount: allContentBullets.length,
        avgBulletWords: Math.round(avgBulletWords * 10) / 10,
        experienceCount: experiences.length,
        projectCount: projects.length,
        skillCount: skills.length,
        duplicatePairCount,
        ungroundedClaimCount: ungroundedClaims.length + versionContradictions.length,
      },
    };
  }
}
