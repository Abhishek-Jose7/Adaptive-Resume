"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FigmaIcon } from "@/components/ui/FigmaIcon";
import { shortenProjectDescription } from "@/lib/utils/projectUtils";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";
import {
  countIndividualSkills,
  fetchBankEntriesCached,
  fetchMeCached,
  fetchResumesCached,
  getCachedResumesList,
  getCachedVaultSnapshot,
  invalidateJobsCache,
  invalidateResumesCache,
  invalidateVaultCache,
  setCachedResumesList,
} from "@/lib/cache/vaultClientCache";
import { ShimmerBar, InlineSpinner } from "@/components/ui/LoadingSkeletons";
import { emitRouteNavigationStart } from "@/components/layout/DashboardNavigationEnhancer";
import { compareReverseChronological } from "@/lib/utils/resumeOrderUtils";
import {
  analyzeRoleFitAgainstVault,
  sanitizeRoleTitle,
  type RoleFitAssessmentView,
  type RoleFitEngineKind,
  type RoleSkillSuggestions,
} from "@/lib/scoring/roleFitInsight";
import { SuggestedSkillsPanel } from "@/components/skills/SuggestedSkillsPanel";
import { JdPdfUploadButton } from "@/components/jobs/JdPdfUploadButton";
import { X, Link2 } from "lucide-react";
import {
  adaptSummaryForRole,
  extractCanonicalJdKeywords,
  extractOrderedSkillsFromVault,
  extractProfileSummaryFromEntries,
  normalizeDistinctAwardIssuer,
  selectExperienceBulletsForRole,
  selectProjectAnglePoints,
  sortProjectsByConfidenceAndRelevance,
} from "@/lib/tailoring/projectAngleSelector";

interface BankEntry {
  id: string;
  entryType: string;
  title: string;
  organization?: string | null;
  location?: string | null;
  startDate?: string | null;
  endDate?: string | null;
  isCurrent?: boolean;
  sortOrder?: number;
  descriptionContext?: string | null;
  facts?: Array<{ factType: string; valueText: string }>;
  bullets?: Array<{ id: string; text: string; sortOrder?: number; facts?: Array<{ factType: string; valueText: string }> }>;
}

interface ResumeListItem {
  id: string;
  title: string;
  jobTitle?: string | null;
  targetCompany?: string | null;
  updatedAt?: string;
  matchScore?: number;
  status?: string;
}

export function FigmaDashboardView() {
  const router = useRouter();
  const [jobText, setJobText] = useState("");
  const [analyzed, setAnalyzed] = useState(false);
  const [analysisResult, setAnalysisResult] = useState<{
    activeEngine: RoleFitEngineKind;
    primaryEngine: RoleFitEngineKind;
    ai: RoleFitAssessmentView;
    deterministic: RoleFitAssessmentView;
    suggestedSkills?: RoleSkillSuggestions;
  } | null>(null);
  const [analyzingRole, setAnalyzingRole] = useState(false);
  const [analyzeStatus, setAnalyzeStatus] = useState<"idle" | "analyzing" | "accepted">("idle");
  const [tailorStage, setTailorStage] = useState<
    "idle" | "saving_job" | "analyzing_jd" | "tailoring_bullets" | "accepted_creating" | "accepted_done"
  >("idle");
  const [tailorAcceptedSummary, setTailorAcceptedSummary] = useState<string | null>(null);
  const [bankEntries, setBankEntries] = useState<BankEntry[]>([]);
  const [resumes, setResumes] = useState<ResumeListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [vaultError, setVaultError] = useState<string | null>(null);
  const [tailorError, setTailorError] = useState<string | null>(null);
  const [creatingResume, setCreatingResume] = useState(false);
  const [profileLinksState, setProfileLinksState] = useState<{
    loaded: boolean;
    linkedinUrl: string;
    githubUrl: string;
    portfolioUrl: string;
    headline: string;
  }>({
    loaded: false,
    linkedinUrl: "",
    githubUrl: "",
    portfolioUrl: "",
    headline: "",
  });
  const [linksReminderDismissed, setLinksReminderDismissed] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const loadDashboardData = useCallback(async (forceRefresh = false) => {
    try {
      setVaultError(null);
      const [bankRes, resumesRes, meRes] = await Promise.allSettled([
        fetchBankEntriesCached({ forceRefresh }),
        fetchResumesCached<ResumeListItem>({ forceRefresh }),
        fetchMeCached<Record<string, any>>({ forceRefresh }),
      ]);

      if (bankRes.status === "fulfilled" && bankRes.value?.items) {
        setBankEntries(bankRes.value.items as unknown as BankEntry[]);
      } else if (bankRes.status === "rejected") {
        setVaultError("Unable to sync Career Vault right now. Your saved data is safe.");
      }
      if (resumesRes.status === "fulfilled") {
        const list = Array.isArray(resumesRes.value) ? resumesRes.value : [];
        setResumes(list);
        setCachedResumesList(list);
      }
      if (meRes.status === "fulfilled" && meRes.value) {
        setProfileLinksState({
          loaded: true,
          linkedinUrl: meRes.value.linkedinUrl || "",
          githubUrl: meRes.value.githubUrl || "",
          portfolioUrl: meRes.value.portfolioUrl || "",
          headline: meRes.value.headline || "",
        });
      }
    } catch {
      setVaultError("Unable to sync Career Vault right now. Your saved data is safe.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;
    try {
      if (window.sessionStorage.getItem("ar_dismiss_links_reminder_v1") === "1") {
        setLinksReminderDismissed(true);
      }
    } catch {
      // Ignore storage errors
    }

    // Instant hydration from cached snapshot so returning to Overview never flashes "Upload resume first"
    const cachedVault = getCachedVaultSnapshot();
    const cachedResumes = getCachedResumesList<ResumeListItem>();
    if (cachedVault?.items) {
      setBankEntries(cachedVault.items as unknown as BankEntry[]);
      setLoading(false);
    }
    if (cachedResumes) {
      setResumes(cachedResumes);
    }

    if (isMounted) {
      void loadDashboardData();
    }
    return () => {
      isMounted = false;
    };
  }, [loadDashboardData]);

  const activeRoleFitView = analysisResult
    ? analysisResult.activeEngine === "ai"
      ? analysisResult.ai
      : analysisResult.deterministic
    : null;

  function formatRoleFitDetails(view: RoleFitAssessmentView | null, hasVaultEntries: boolean): string {
    if (!view) return "0 skills matched · 0 strong evidence points found";
    if (!view.available) return view.fallbackReason || "This engine did not return a result for the current job.";
    if (!hasVaultEntries) return "0 facts in Career Vault · Add your experience first";
    const totalChecked = view.matchedSkills.length + view.missingSkills.length;
    return totalChecked > 0
      ? `${view.matchedSkills.length} of ${totalChecked} role criteria matched · ${view.totalFactsCount} verified facts`
      : `${view.totalFactsCount} verified facts checked against role`;
  }

  async function handleAnalyze() {
    const trimmed = jobText.trim();
    if (trimmed.length < 10) {
      setTailorError("Paste at least a short job description (10+ characters) to analyze role fit.");
      document.getElementById("job-input")?.focus();
      return;
    }
    setTailorError(null);
    setAnalyzingRole(true);
    setAnalyzeStatus("analyzing");

    const controller = new AbortController();
    const abortTimer = setTimeout(() => controller.abort(), 14500);
    try {
      const res = await fetch("/api/v1/overview/analyze-role", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText: trimmed }),
        signal: controller.signal,
      });

      if (res.ok) {
        const data = await res.json();
        const localFallback = analyzeRoleFitAgainstVault(trimmed, bankEntries);
        const detView: RoleFitAssessmentView = data?.deterministic || {
          engine: "deterministic",
          providerLabel: "Regex & Taxonomy Engine (Deterministic)",
          modelName: "roleFitInsight-taxonomy-v1.3",
          extractedTitle: data?.extractedTitle || localFallback.extractedTitle,
          score: typeof data?.score === "number" ? data.score : localFallback.score,
          suitabilityVerdict: data?.suitabilityVerdict || localFallback.suitabilityVerdict,
          summaryInsight: data?.summaryInsight || localFallback.summaryInsight,
          matchedSkills: Array.isArray(data?.matchedSkills) ? data.matchedSkills : localFallback.matchedSkills,
          tagOnlySkills: Array.isArray(data?.tagOnlySkills) ? data.tagOnlySkills : localFallback.tagOnlySkills,
          missingSkills: Array.isArray(data?.missingSkills) ? data.missingSkills : localFallback.missingSkills,
          relevantEvidenceLabels: localFallback.relevantEvidenceLabels,
          totalFactsCount: data?.totalFactsCount ?? localFallback.totalFactsCount,
          available: true,
        };
        const aiView: RoleFitAssessmentView = data?.ai || {
          engine: "ai",
          providerLabel:
            data?.source === "ai_grounded" ? data?.providerLabel || "AI Advisor" : "AI Advisor (Unavailable)",
          modelName: data?.modelName ?? null,
          extractedTitle: data?.extractedTitle || detView.extractedTitle,
          score: typeof data?.score === "number" ? data.score : 0,
          suitabilityVerdict: data?.suitabilityVerdict || "AI Assessment",
          summaryInsight: data?.summaryInsight || "",
          matchedSkills: Array.isArray(data?.matchedSkills) ? data.matchedSkills : [],
          tagOnlySkills: Array.isArray(data?.tagOnlySkills) ? data.tagOnlySkills : detView.tagOnlySkills,
          missingSkills: Array.isArray(data?.missingSkills) ? data.missingSkills : [],
          relevantEvidenceLabels: detView.relevantEvidenceLabels,
          totalFactsCount: detView.totalFactsCount,
          available: data?.source === "ai_grounded",
          fallbackReason: data?.source === "ai_grounded" ? null : "AI response was unavailable.",
        };
        const defaultEngine: RoleFitEngineKind =
          data?.primaryEngine === "ai" && aiView.available ? "ai" : "deterministic";

        setAnalysisResult({
          activeEngine: defaultEngine,
          primaryEngine: defaultEngine,
          ai: aiView,
          deterministic: detView,
          suggestedSkills: data?.suggestedSkills ?? localFallback.suggestedSkills,
        });
        setAnalyzeStatus("accepted");
        setAnalyzed(true);
        return;
      }
    } catch {
      // Fallback to local evidence engine if network unavailable or timed out
    } finally {
      clearTimeout(abortTimer);
      setAnalyzingRole(false);
    }

    const insight = analyzeRoleFitAgainstVault(trimmed, bankEntries);
    setAnalysisResult({
      activeEngine: "deterministic",
      primaryEngine: "deterministic",
      ai: {
        engine: "ai",
        providerLabel: "AI Advisor (Unavailable)",
        modelName: null,
        extractedTitle: insight.extractedTitle,
        score: 0,
        suitabilityVerdict: "AI Assessment Unavailable",
        summaryInsight: "",
        matchedSkills: [],
        tagOnlySkills: insight.tagOnlySkills,
        missingSkills: [],
        relevantEvidenceLabels: insight.relevantEvidenceLabels,
        totalFactsCount: insight.totalFactsCount,
        available: false,
        fallbackReason: "Could not reach the server AI endpoint (offline or request timed out).",
      },
      deterministic: {
        engine: "deterministic",
        providerLabel: "Regex & Taxonomy Engine (Deterministic)",
        modelName: "roleFitInsight-taxonomy-v1.3",
        extractedTitle: insight.extractedTitle,
        score: insight.score,
        suitabilityVerdict: insight.suitabilityVerdict,
        summaryInsight: insight.summaryInsight,
        matchedSkills: insight.matchedSkills,
        tagOnlySkills: insight.tagOnlySkills,
        missingSkills: insight.missingSkills,
        relevantEvidenceLabels: insight.relevantEvidenceLabels,
        totalFactsCount: insight.totalFactsCount,
        available: true,
      },
      suggestedSkills: insight.suggestedSkills,
    });
    setAnalyzeStatus("accepted");
    setAnalyzed(true);
  }

  async function handleCreateTailoredResume() {
    const trimmedJd = jobText.trim();
    if (trimmedJd.length < 10) {
      setTailorError("Please paste at least a short job description (10+ characters) first.");
      document.getElementById("job-input")?.focus();
      return;
    }
    setCreatingResume(true);
    setTailorError(null);
    setTailorAcceptedSummary(null);
    setTailorStage("saving_job");
    try {
      try {
        sessionStorage.removeItem("pending_job_desc");
      } catch {
        // Ignore storage errors
      }

      const roleTitle = sanitizeRoleTitle(activeRoleFitView?.extractedTitle, trimmedJd);

      // 1. Create target job
      const jobRes = await fetchWithTimeout(
        "/api/v1/jobs",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: roleTitle,
            rawText: trimmedJd,
          }),
        },
        20_000,
      );

      const jobPayload = await jobRes.json().catch(() => ({}));
      if (!jobRes.ok || !jobPayload?.job?.id) {
        throw new Error(
          jobPayload?.error?.message || "Could not save the target job right now. Please try again."
        );
      }
      const { job } = jobPayload;

      // 2. Run & await structured JD analysis before tailoring so /tailor never hits a missing-analysis error
      setTailorStage("analyzing_jd");
      const analyzeRes = await fetchWithTimeout(
        `/api/v1/jobs/${job.id}/analyze`,
        { method: "POST" },
        45_000,
      ).catch(() => null);
      const analyzeData: any = analyzeRes?.ok ? await analyzeRes.json().catch(() => null) : null;
      const localFit = analyzeRoleFitAgainstVault(trimmedJd, bankEntries);
      const jdKeywords = extractCanonicalJdKeywords([
        ...((analyzeData?.analysis?.keywords || []).map((k: any) => k?.canonical) as string[]),
        ...((analyzeData?.analysis?.role?.domain || []) as string[]),
        ...localFit.matchedSkills,
        ...localFit.missingSkills,
      ]);

      // 3. Tailor bullets from Career Vault with auto-accept & 22-second safety timeout
      setTailorStage("tailoring_bullets");
      let tailoredResults: any[] = [];
      if (analyzeRes?.ok) {
        const tailorController = new AbortController();
        const timeoutId = setTimeout(() => tailorController.abort(), 22000);
        try {
          const tailorRes = await fetch(`/api/v1/jobs/${job.id}/tailor`, {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ mode: "full_resume", autoAcceptPassed: true }),
            signal: tailorController.signal,
          });
          if (tailorRes.ok) {
            const tailorData = await tailorRes.json().catch(() => null);
            tailoredResults = tailorData?.results || [];
          }
        } catch (tailorErr) {
          console.warn("Tailoring timeout or fallback to vault bullets:", tailorErr);
        } finally {
          clearTimeout(timeoutId);
        }
      }

      setTailorStage("accepted_creating");
      const passedRewritesCount = tailoredResults.filter(
        (r) => r?.validatorStatus === "passed"
      ).length;

      // 4. Fetch candidate profile for contact headers (using cached profile when fresh)
      const meRes: any = await fetchMeCached().catch(() => ({}));

      // 5. Build tailored resume document (preserving exact validatorStatus, Vault bullet order, reverse-chronological dates, and certifications)
      const bulletResultMap = new Map<string, any>();
      for (const r of tailoredResults) {
        bulletResultMap.set(r.bulletId, r);
      }
      const mapBullet = (b: any) => {
        const res = bulletResultMap.get(b.id);
        const passed = res && res.validatorStatus === "passed";
        return {
          id: b.id,
          text: (passed ? res.rewrittenText : b.text).replace(/\s+/g, " ").trim(),
          provenance: passed ? ("ai-rewrite" as const) : ("bank" as const),
          sourceBulletIds: [b.id],
          sourceFactIds: [],
          validatorStatus: res?.validatorStatus || ("not_applicable" as const),
        };
      };

      const coveredExpTexts: string[] = [];
      const orderedExperience = bankEntries
        .filter((e) => e.entryType === "experience")
        .sort(compareReverseChronological)
        .slice(0, 3)
        .map((e, idx) => {
          const rankedBullets = selectExperienceBulletsForRole({
            bullets: (e.bullets || []).map(mapBullet),
            jdKeywords,
            jdTitle: roleTitle,
            maxBullets: idx <= 1 ? 4 : 3,
            avoidCoveredTexts: idx > 0 ? [...coveredExpTexts] : undefined,
          });
          coveredExpTexts.push(...rankedBullets.map((b) => b.text));
          return {
            ...e,
            rankedBullets,
          };
        });
      const orderedProjects = sortProjectsByConfidenceAndRelevance(
        bankEntries.filter((e) => e.entryType === "project").map((e) => ({ ...e, bullets: e.bullets || [] })),
        jdKeywords,
        roleTitle
      ).map((e, idx) => {
        const mappedBullets = (e.bullets || []).map(mapBullet);
        const mappedByText = new Map(mappedBullets.map((b) => [b.text.trim(), b]));
        const angleSelection = selectProjectAnglePoints({
          title: e.title,
          descriptionContext: e.descriptionContext,
          bullets: mappedBullets.map((b, bIdx) => ({
            id: b.id,
            text: b.text,
            sortOrder: bIdx,
          })),
          jdKeywords,
          jdTitle: roleTitle,
          confidenceRank: typeof e.sortOrder === "number" ? e.sortOrder : idx,
          maxBullets: 2,
        });
        const selectedBullets = angleSelection.bullets.map((text, bIdx) => {
          const existing = mappedByText.get(text.trim());
          if (existing) return existing;
          return {
            id: `${e.id}_ctx_${bIdx}`,
            text,
            provenance: "bank" as const,
            sourceBulletIds: [],
            sourceFactIds: [],
            validatorStatus: "not_applicable" as const,
          };
        });
        return {
          entry: e,
          confidenceRank: typeof e.sortOrder === "number" ? e.sortOrder : idx,
          selectedBullets,
        };
      });
      const orderedEducation = bankEntries
        .filter((e) => e.entryType === "education")
        .sort(compareReverseChronological);
      const rawSummary = extractProfileSummaryFromEntries(bankEntries, meRes.headline || "");
      const narrativeSummary = adaptSummaryForRole({
        rawSummary,
        headline: meRes.headline || "",
        entries: bankEntries,
        jdKeywords,
        jdTitle: roleTitle,
      });

      const sections = [
        {
          id: "section-experience",
          type: "experience",
          heading: "Experience",
          visible: true,
          items: orderedExperience.map((e) => ({
            id: e.id,
            sourceEntryId: e.id,
            sourceBulletIds: e.rankedBullets.flatMap((b) => b.sourceBulletIds),
            title: e.title,
            organization: e.organization || undefined,
            dates: { start: e.startDate || undefined, end: e.endDate || undefined, current: e.isCurrent },
            location: e.location || undefined,
            bullets: e.rankedBullets,
          })),
        },
        {
          id: "section-projects",
          type: "projects",
          heading: "Projects",
          visible: true,
          items: orderedProjects.map(({ entry: e, selectedBullets }) => ({
            id: e.id,
            sourceEntryId: e.id,
            sourceBulletIds: selectedBullets.flatMap((b) => b.sourceBulletIds),
            title: e.title,
            organization: e.organization || undefined,
            dates: { start: e.startDate || undefined, end: e.endDate || undefined, current: e.isCurrent },
            location: e.location || undefined,
            bullets: selectedBullets,
          })),
        },
        {
          id: "section-education",
          type: "education",
          heading: "Education",
          visible: true,
          items: orderedEducation.map((e) => ({
            id: e.id,
            sourceEntryId: e.id,
            sourceBulletIds: (e.bullets || []).map((b) => b.id),
            title: e.title,
            organization: e.organization || undefined,
            dates: { start: e.startDate || undefined, end: e.endDate || undefined, current: e.isCurrent },
            location: e.location || undefined,
            bullets: (e.bullets || []).map((b) => ({
              id: b.id,
              text: b.text,
              provenance: "bank",
              sourceBulletIds: [b.id],
              sourceFactIds: [],
              validatorStatus: "passed",
            })),
          })),
        },
        {
          id: "section-skills",
          type: "skills",
          heading: "Skills",
          visible: true,
          items: bankEntries
            .filter((e) => e.entryType === "skill_group" || e.entryType === "skill")
            .map((e) => ({
              id: e.id,
              sourceEntryId: e.id,
              sourceBulletIds: (e.bullets || []).map((b) => b.id),
              title: e.title,
              bullets: (e.bullets || []).map((b) => ({
                id: b.id,
                text: b.text,
                provenance: "bank",
                sourceBulletIds: [b.id],
                sourceFactIds: [],
                validatorStatus: "passed",
              })),
            })),
        },
      ].filter((s) => s.items.length > 0);

      const certifications = bankEntries
        .filter((e) => e.entryType === "certification")
        .map((c) => ({
          id: c.id,
          name: c.title,
          issuer: c.organization || "",
          issueDate: c.startDate || c.endDate || undefined,
        }));

      const awards = bankEntries
        .filter((e) => e.entryType === "award")
        .map((a) => ({
          id: a.id,
          name: a.title,
          issuer: normalizeDistinctAwardIssuer(a.title, a.organization || (a.bullets?.[0]?.text ?? "")),
          issueDate: a.startDate || a.endDate || undefined,
        }));

      const resumeDoc = {
        schemaVersion: 1,
        documentId: "",
        versionId: "",
        jobId: job.id,
        profile: {
          name: meRes.displayName || "",
          fullName: meRes.displayName || "",
          headline: meRes.headline || "",
          summary: narrativeSummary,
          email: meRes.email || "",
          phone: meRes.phone || "",
          location: meRes.location || "",
          links: [
            ["GitHub", meRes.githubUrl],
            ["LinkedIn", meRes.linkedinUrl],
            ["Portfolio", meRes.portfolioUrl],
          ].filter(([, u]) => Boolean(u)).map(([l, u]) => ({ label: l!, url: u! })),
        },
        sections,
        template: {
          id: "dense-single-page",
          version: "1.0",
          theme: {
            sectionOrder: ["profile", "skills", "experience", "projects", "education", "certifications"],
          },
        },
        page: { size: "A4", targetPages: 1 },
        metadata: { createdAt: new Date().toISOString() },
        experience: orderedExperience.map((e) => ({
          id: e.id,
          company: e.organization || "Company",
          position: e.title,
          startDate: e.startDate || "",
          endDate: e.endDate || null,
          isCurrent: e.isCurrent ?? false,
          location: e.location || undefined,
          bullets: e.rankedBullets,
        })),
        projects: orderedProjects.map(({ entry: e, confidenceRank, selectedBullets }) => ({
          id: e.id,
          name: e.title,
          role: e.organization || undefined,
          description: shortenProjectDescription(e.descriptionContext),
          confidenceRank,
          bullets: selectedBullets,
        })),
        education: orderedEducation.map((e) => ({
          id: e.id,
          institution: e.organization || "Institution",
          degree: e.title || "Degree",
          field: e.descriptionContext || undefined,
          startDate: e.startDate || "",
          endDate: e.endDate || undefined,
        })),
        skills: extractOrderedSkillsFromVault(bankEntries, jdKeywords),
        certifications,
        awards,
      };

      const resolvedResumeTitle = sanitizeRoleTitle(job.title, trimmedJd);

      // 6. Create the resume and navigate directly to the live draft editor
      const createRes = await fetchWithTimeout(
        "/api/v1/resumes",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            title: `${resolvedResumeTitle !== "Target Role" ? resolvedResumeTitle : roleTitle} resume`,
            jobId: job.id,
            initialDoc: resumeDoc,
          }),
        },
        20_000,
      );

      const createdPayload = await createRes.json().catch(() => ({}));
      if (!createRes.ok || !createdPayload?.id) {
        throw new Error(
          createdPayload?.error?.message || "Could not create resume draft right now. Please try again."
        );
      }

      invalidateVaultCache();
      invalidateResumesCache();
      invalidateJobsCache();
      setTailorStage("accepted_done");
      setTailorAcceptedSummary(
        passedRewritesCount > 0
          ? `Accepted · ${passedRewritesCount} role-adapted bullets applied — Opening editor…`
          : "Accepted · Tailored draft built from your Career Vault — Opening editor…"
      );
      const targetUrl = `/resumes/${createdPayload.id}/edit`;
      emitRouteNavigationStart(targetUrl);
      router.push(targetUrl);
    } catch (err: any) {
      console.error("Resume creation error:", err);
      setTailorStage("idle");
      setTailorError(err?.message || "Could not build tailored resume right now. Please try again.");
    } finally {
      setCreatingResume(false);
    }
  }

  // Calculate real vault stats from actual user Data Bank entries
  const skillsCount = countIndividualSkills(bankEntries);
  const projectsCount = bankEntries.filter((e) => e.entryType === "project").length;
  const rolesCount = bankEntries.filter((e) => e.entryType === "experience").length;
  const metricsCount = bankEntries
    .filter((e) => e.entryType !== "skill_group" && e.entryType !== "skill")
    .reduce((acc, e) => acc + (e.bullets?.length || 0), 0);
  const totalFacts = skillsCount + projectsCount + rolesCount + metricsCount;
  const showOnboardingPrompt = !loading && !vaultError && totalFacts === 0;
  const hasPopulatedVault = totalFacts > 0;

  const missingLinkedin = profileLinksState.loaded && !profileLinksState.linkedinUrl.trim();
  const missingPortfolio = profileLinksState.loaded && !profileLinksState.portfolioUrl.trim();
  const missingGithub = profileLinksState.loaded && !profileLinksState.githubUrl.trim();
  const showProfileLinksReminder =
    profileLinksState.loaded &&
    !linksReminderDismissed &&
    (missingLinkedin || missingPortfolio || missingGithub);

  const isTechProfileHint =
    /engineer|developer|software|data|ml|ai|devops|cloud|backend|frontend|full[- ]?stack|cs|computer/i.test(
      profileLinksState.headline
    ) || projectsCount > 0;

  // Real recent facts to display in Vault Foundation panel (most current roles/projects first)
  const displayFacts = [...bankEntries]
    .filter((e) => e.entryType !== "profile")
    .sort(compareReverseChronological)
    .slice(0, 2);

  const welcomeCardBlock = (
    <div className="welcome-card">
      <div>
        <span>
          {loading && totalFacts === 0
            ? "CAREER VAULT · LOADING YOUR RECORD"
            : vaultError && totalFacts === 0
              ? "CAREER VAULT · CONNECTION ISSUE"
              : totalFacts > 0
                ? `CAREER VAULT · ${totalFacts} VERIFIED FACTS`
                : "STEP 1 · BUILD YOUR CAREER VAULT FIRST"}
        </span>
        {showOnboardingPrompt ? (
          <>
            <h2>
              Upload your resume first.
              <br />
              <em>We’ll adapt your real facts.</em>
            </h2>
            <p>
              Before tailoring resumes, your Career Vault needs your real projects, skills, and experience.
              Upload your resume or paste career details once—we’ll adapt your verified facts for any job with zero hallucinations.
            </p>
          </>
        ) : vaultError && totalFacts === 0 ? (
          <>
            <h2>
              Your records are safe.
              <br />
              <em>Retry syncing Vault.</em>
            </h2>
            <p>{vaultError}</p>
          </>
        ) : (
          <>
            <h2>
              Your experience is ready.
              <br />
              <em>Where are we applying?</em>
            </h2>
            <p>
              {loading && totalFacts === 0
                ? "Loading your verified Career Vault records…"
                : "Paste or upload any job description above to check match strength and generate a tailored resume."}
            </p>
          </>
        )}
      </div>
      {showOnboardingPrompt ? (
        <Link href="/bank/intake" className="welcome-cta">
          Upload resume to Vault <FigmaIcon name="arrow" />
        </Link>
      ) : vaultError && totalFacts === 0 ? (
        <button
          type="button"
          onClick={() => {
            setLoading(true);
            void loadDashboardData(true);
          }}
        >
          Retry syncing Vault <FigmaIcon name="arrow" />
        </button>
      ) : (
        <Link href="/bank" className="welcome-cta">
          Manage Career Vault <FigmaIcon name="arrow" />
        </Link>
      )}
      <div className="welcome-graphic">
        <span>{totalFacts > 0 ? totalFacts : loading ? "···" : vaultError ? "!" : "0"}</span>
        <small>{totalFacts > 0 ? "TRUTHS" : loading ? "SYNC" : vaultError ? "RETRY" : "START"}</small>
      </div>
    </div>
  );

  const profileLinksReminderBlock = showProfileLinksReminder ? (
    <div className="mb-4 rounded-lg border border-[#a98452]/40 bg-[#faf8f2] px-4 py-3 text-[#10241c] flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
      <div className="flex items-start gap-2.5 min-w-0">
        <Link2 className="mt-0.5 h-4 w-4 shrink-0 text-[#a98452]" />
        <div className="min-w-0">
          <p className="text-[13px] font-bold text-[#10241c]">
            Add your profile links for clickable resumes
          </p>
          <p className="mt-0.5 text-[12px] leading-snug text-[#536259]">
            {[
              missingLinkedin ? "LinkedIn" : null,
              missingPortfolio ? "Portfolio / Website / Other Links" : null,
              missingGithub
                ? isTechProfileHint
                  ? "GitHub (optional)"
                  : "GitHub (optional — for tech & code roles only)"
                : null,
            ]
              .filter(Boolean)
              .join(" · ")}{" "}
            {missingLinkedin || missingPortfolio
              ? "not set yet. Add them once to include clickable links on your resumes."
              : "is optional if you're in a non-technical role."}
          </p>
        </div>
      </div>
      <div className="flex items-center gap-2 shrink-0">
        <Link
          href="/profile"
          className="inline-flex items-center gap-1 rounded bg-[#10241c] px-3 py-1.5 text-[11.5px] font-bold text-[#eee9df] hover:opacity-90"
        >
          Add links <FigmaIcon name="arrow" size={14} />
        </Link>
        <button
          type="button"
          onClick={() => {
            setLinksReminderDismissed(true);
            try {
              window.sessionStorage.setItem("ar_dismiss_links_reminder_v1", "1");
            } catch {
              // Ignore storage errors
            }
          }}
          className="p-1.5 text-[#536259] hover:text-[#10241c]"
          aria-label="Dismiss links reminder"
          title="Dismiss"
        >
          <X className="h-4 w-4" />
        </button>
      </div>
    </div>
  ) : null;

  return (
    <>
      {/* If user already has Career Vault experience, prioritize Target a Job on top */}
      {!hasPopulatedVault && welcomeCardBlock}
      {profileLinksReminderBlock}

      {/* Dashboard Grid: Target a Job & Career Vault Foundation */}
      <div className="dashboard-grid">
        {/* Quick Start: Target a Job */}
        <section className="target-panel">
          <div className="panel-title">
            <div>
              <span>QUICK START</span>
              <h3>Target a job</h3>
            </div>
            <FigmaIcon name="target" />
          </div>

          {!analyzed ? (
            <>
              {showOnboardingPrompt && (
                <div className="mb-3 rounded border border-[#a98452]/30 bg-[#fdfaf3] p-3 text-[12.5px] leading-relaxed text-[#10241c]">
                  <strong>Notice:</strong> Please upload your resume or add experience in the Career Vault first. Once facts are saved, paste or upload any job post here to match against your verified experience.
                </div>
              )}
              <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[12px] text-[#536259]">
                  Paste the job description or upload a JD PDF / DOCX:
                </span>
                <JdPdfUploadButton
                  compact
                  label="Upload JD PDF"
                  onExtractedText={(text) => {
                    setJobText(text);
                    setTailorError(null);
                  }}
                />
              </div>
              <textarea
                id="job-input"
                value={jobText}
                onChange={(e) => setJobText(e.target.value)}
                placeholder="Paste the job description here, or upload a JD PDF above…&#10;&#10;Tip: include responsibilities and requirements for a more precise match."
              />
              {tailorError && (
                <div className="mb-3 rounded border border-red-700/25 bg-red-50/70 px-3 py-2 text-[12.5px] font-medium text-red-900">
                  {tailorError}
                </div>
              )}
              {tailorAcceptedSummary && (
                <div className="mb-3 rounded border border-green-700/25 bg-green-50/80 px-3 py-2 text-[12.5px] font-semibold text-green-900">
                  ✓ {tailorAcceptedSummary}
                </div>
              )}
              <div className="input-footer">
                <span>{jobText.length} characters</span>
                <div className="flex w-full flex-wrap items-center justify-end gap-2 sm:w-auto">
                  <button
                    type="button"
                    className="analyze-btn"
                    disabled={analyzingRole || creatingResume}
                    onClick={handleAnalyze}
                  >
                    {analyzingRole ? (
                      <>
                        <InlineSpinner />
                        Analysing fit…
                      </>
                    ) : (
                      <>Analyse role <FigmaIcon name="spark" size={16} /></>
                    )}
                  </button>
                  <button
                    type="button"
                    className={jobText.trim().length >= 10 ? "ready" : ""}
                    disabled={analyzingRole || creatingResume}
                    onClick={handleCreateTailoredResume}
                  >
                    {tailorStage === "saving_job" ? (
                      <>
                        <InlineSpinner />
                        1/4 Saving role…
                      </>
                    ) : tailorStage === "analyzing_jd" ? (
                      <>
                        <InlineSpinner />
                        2/4 Analysing JD…
                      </>
                    ) : tailorStage === "tailoring_bullets" ? (
                      <>
                        <InlineSpinner />
                        3/4 Adapting bullets…
                      </>
                    ) : tailorStage === "accepted_creating" ? (
                      <>
                        <InlineSpinner />
                        4/4 Building draft…
                      </>
                    ) : tailorStage === "accepted_done" ? (
                      <>✓ Draft Accepted <FigmaIcon name="arrow" size={16} /></>
                    ) : (
                      <>Tailor a resume <FigmaIcon name="arrow" size={16} /></>
                    )}
                  </button>
                </div>
              </div>
            </>
          ) : (
            <div className="analysis-result">
              {/* Engine Toggle & Explicit Provenance Strip */}
              {analysisResult && (
                <div className="rolefit-toggle-header" data-testid="rolefit-engine-header">
                  <div className="rolefit-toggle-group" role="tablist" aria-label="Role-fit analysis engine">
                    <button
                      type="button"
                      role="tab"
                      aria-selected={analysisResult.activeEngine === "ai"}
                      className={`rolefit-toggle-btn ${analysisResult.activeEngine === "ai" ? "active" : ""}`}
                      onClick={() =>
                        setAnalysisResult((prev) => (prev ? { ...prev, activeEngine: "ai" } : prev))
                      }
                    >
                      <span>AI Advisor</span>
                      <span className="rolefit-toggle-score">
                        {analysisResult.ai.available ? `${analysisResult.ai.score}%` : "N/A"}
                      </span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={analysisResult.activeEngine === "deterministic"}
                      className={`rolefit-toggle-btn ${
                        analysisResult.activeEngine === "deterministic" ? "active" : ""
                      }`}
                      onClick={() =>
                        setAnalysisResult((prev) =>
                          prev ? { ...prev, activeEngine: "deterministic" } : prev
                        )
                      }
                    >
                      <span>Regex / Taxonomy</span>
                      <span className="rolefit-toggle-score">
                        {analysisResult.deterministic.score}%
                      </span>
                    </button>
                  </div>
                  <div className="rolefit-attribution-row">
                    <span className="rolefit-attribution-badge" data-testid="rolefit-provider-label">
                      Output by: <strong>{activeRoleFitView?.providerLabel}</strong>
                    </span>
                    <span className="rolefit-comparison-hint">
                      {analysisResult.activeEngine === "ai"
                        ? `Regex / Taxonomy engine scored ${analysisResult.deterministic.score}%`
                        : analysisResult.ai.available
                          ? `${analysisResult.ai.providerLabel} scored ${analysisResult.ai.score}%`
                          : "AI output unavailable for this run"}
                    </span>
                  </div>
                </div>
              )}

              {tailorError && (
                <div className="mb-3 rounded border border-red-700/25 bg-red-50/70 px-3 py-2 text-[12.5px] font-medium text-red-900">
                  {tailorError}
                </div>
              )}
              {tailorAcceptedSummary && (
                <div className="mb-3 rounded border border-green-700/25 bg-green-50/80 px-3 py-2 text-[12.5px] font-semibold text-green-900">
                  ✓ {tailorAcceptedSummary}
                </div>
              )}

              {activeRoleFitView && !activeRoleFitView.available ? (
                <div className="suitability-box" data-testid="rolefit-unavailable-notice">
                  <div className="suitability-verdict">
                    <span className="suitability-pill">
                      {activeRoleFitView.providerLabel}
                    </span>
                  </div>
                  <p className="suitability-note">
                    {activeRoleFitView.fallbackReason ||
                      "AI assessment was unavailable for this request."}
                  </p>
                  <div>
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 rounded bg-[#10241c] px-3 py-1.5 text-[12px] font-bold text-[#f7f4ec]"
                      onClick={() =>
                        setAnalysisResult((prev) =>
                          prev ? { ...prev, activeEngine: "deterministic" } : prev
                        )
                      }
                    >
                      View Regex / Taxonomy Result ({analysisResult?.deterministic.score}%)
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  <div className="analysis-top-row">
                    <div className="result-score">
                      <span>{activeRoleFitView?.score ?? 0}%</span>
                      <small>MATCH</small>
                    </div>
                    <div className="analysis-role-meta">
                      <div className="flex flex-wrap items-center gap-2 mb-1">
                        <span className="match-level-badge">
                          {(activeRoleFitView?.score || 0) >= 75
                            ? "STRONG MATCH"
                            : (activeRoleFitView?.score || 0) >= 50
                              ? "SOLID MATCH"
                              : "STRETCH MATCH"}
                        </span>
                        {analyzeStatus === "accepted" && (
                          <span className="status-accepted-pill">
                            {activeRoleFitView?.engine === "ai"
                              ? `✓ ${activeRoleFitView.providerLabel}`
                              : "✓ Regex & Taxonomy Engine"}
                          </span>
                        )}
                      </div>
                      <h3>{activeRoleFitView?.extractedTitle || "Target Engineering Role"}</h3>
                      <p>{formatRoleFitDetails(activeRoleFitView, bankEntries.length > 0)}</p>
                    </div>
                  </div>

                  {/* Role Suitability Verdict & Advice */}
                  <div className="suitability-box">
                    <div className="suitability-verdict">
                      <span className="suitability-pill">
                        {activeRoleFitView?.suitabilityVerdict}
                      </span>
                    </div>
                    <p className="suitability-note">
                      {activeRoleFitView?.summaryInsight}
                    </p>

                    {/* Requirements Breakdown */}
                    <div className="requirements-breakdown">
                      {activeRoleFitView?.matchedSkills && activeRoleFitView.matchedSkills.length > 0 && (
                        <div className="req-group">
                          <span className="req-group-title">
                            <i className="dot-green" /> Verified Skills ({activeRoleFitView.matchedSkills.slice(0, 8).length})
                          </span>
                          <div className="req-pills">
                            {activeRoleFitView.matchedSkills.slice(0, 8).map((sk) => (
                              <span key={sk} className="pill-matched">
                                ✓ {sk}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {activeRoleFitView?.tagOnlySkills && activeRoleFitView.tagOnlySkills.length > 0 && (
                        <div className="req-group">
                          <span className="req-group-title">
                            <i className="dot-neutral" /> Listed in Skills Only — Needs Bullet Proof ({activeRoleFitView.tagOnlySkills.slice(0, 4).length})
                          </span>
                          <div className="req-pills">
                            {activeRoleFitView.tagOnlySkills.slice(0, 4).map((sk) => (
                              <span key={sk} className="pill-unrecorded">
                                ◐ {sk}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}

                      {(() => {
                        const tagSet = new Set(activeRoleFitView?.tagOnlySkills || []);
                        const strictlyMissing = (activeRoleFitView?.missingSkills || [])
                          .filter((sk) => !tagSet.has(sk))
                          .slice(0, 6);
                        if (strictlyMissing.length === 0) return null;
                        return (
                          <div className="req-group">
                            <span className="req-group-title">
                              <i className="dot-neutral" /> Unrecorded Role Requirements ({strictlyMissing.length})
                            </span>
                            <div className="req-pills">
                              {strictlyMissing.map((sk) => (
                                <span key={sk} className="pill-unrecorded">
                                  ○ {sk}
                                </span>
                              ))}
                            </div>
                          </div>
                        );
                      })()}
                    </div>

                    <SuggestedSkillsPanel
                      suggestions={analysisResult?.suggestedSkills}
                      bankEntries={bankEntries}
                      onVaultUpdated={(updatedEntries) => {
                        setBankEntries(updatedEntries);
                        const refreshedInsight = analyzeRoleFitAgainstVault(jobText.trim(), updatedEntries);
                        setAnalysisResult((prev) =>
                          prev
                            ? {
                                ...prev,
                                deterministic: {
                                  ...prev.deterministic,
                                  extractedTitle: refreshedInsight.extractedTitle,
                                  score: refreshedInsight.score,
                                  suitabilityVerdict: refreshedInsight.suitabilityVerdict,
                                  summaryInsight: refreshedInsight.summaryInsight,
                                  matchedSkills: refreshedInsight.matchedSkills,
                                  tagOnlySkills: refreshedInsight.tagOnlySkills,
                                  missingSkills: refreshedInsight.missingSkills,
                                  relevantEvidenceLabels: refreshedInsight.relevantEvidenceLabels,
                                  totalFactsCount: refreshedInsight.totalFactsCount,
                                },
                                suggestedSkills: refreshedInsight.suggestedSkills,
                              }
                            : prev
                        );
                      }}
                    />
                  </div>
                </>
              )}

              <div className="analysis-actions-row">
                <button
                  type="button"
                  className="start-over-btn"
                  disabled={creatingResume}
                  onClick={() => {
                    setAnalyzed(false);
                    setAnalyzeStatus("idle");
                    setTailorStage("idle");
                    setTailorAcceptedSummary(null);
                    setTailorError(null);
                    setJobText("");
                  }}
                >
                  Start over
                </button>
                <button
                  type="button"
                  className="start-over-btn"
                  disabled={creatingResume}
                  onClick={() => {
                    try {
                      if (jobText.trim().length >= 10) {
                        window.sessionStorage.setItem("pending_interview_jd", jobText.trim());
                      }
                    } catch {
                      // Ignore storage errors
                    }
                    emitRouteNavigationStart("/chat");
                    router.push("/chat");
                  }}
                >
                  Prepare for interview
                </button>
                <button
                  type="button"
                  className="create-resume"
                  disabled={creatingResume || analyzingRole}
                  onClick={handleCreateTailoredResume}
                >
                  {tailorStage === "saving_job" ? (
                    <>1/4 Saving role… <FigmaIcon name="spark" size={17} /></>
                  ) : tailorStage === "analyzing_jd" ? (
                    <>2/4 Analysing JD… <FigmaIcon name="spark" size={17} /></>
                  ) : tailorStage === "tailoring_bullets" ? (
                    <>3/4 Adapting bullets… <FigmaIcon name="spark" size={17} /></>
                  ) : tailorStage === "accepted_creating" ? (
                    <>4/4 Accepted · Building… <FigmaIcon name="spark" size={17} /></>
                  ) : tailorStage === "accepted_done" ? (
                    <>✓ Draft Accepted <FigmaIcon name="arrow" size={17} /></>
                  ) : (
                    <>Create tailored resume <FigmaIcon name="arrow" size={17} /></>
                  )}
                </button>
              </div>
            </div>
          )}
        </section>

        {/* Foundation: Career Vault */}
        <section className="vault-panel">
          <div className="panel-title">
            <div>
              <span>YOUR FOUNDATION</span>
              <h3>Career Vault</h3>
            </div>
            <Link
              href="/bank/intake"
              className="inline-flex items-center gap-1.5 px-3 py-1.5 text-[12.5px] font-bold rounded bg-[#eee9df] text-[#10241c] hover:bg-[#e2dcd2]"
            >
              <FigmaIcon name="plus" size={15} /> Add fact
            </Link>
          </div>

          <input ref={fileRef} type="file" hidden accept=".pdf,.doc,.docx" />

          {/* Dynamic counts based on real Data Bank */}
          <div className="vault-stats">
            <div>
              <b>{skillsCount}</b>
              <span>Skills</span>
            </div>
            <div>
              <b>{projectsCount}</b>
              <span>Projects</span>
            </div>
            <div>
              <b>{rolesCount}</b>
              <span>Roles</span>
            </div>
            <div>
              <b>{metricsCount}</b>
              <span>Metrics</span>
            </div>
          </div>

          {/* Real verified items from Data Bank */}
          {displayFacts.length > 0 ? (
            displayFacts.map((entry, idx) => (
              <div className="fact-row" key={entry.id}>
                <span className={`fact-icon ${idx % 2 === 1 ? "purple" : "orange"}`}>
                  <FigmaIcon name="briefcase" size={17} />
                </span>
                <div>
                  <b>{entry.title}</b>
                  <small>
                    {entry.entryType.replace("_", " ")} · {entry.bullets?.length || 0} bullet
                    {(entry.bullets?.length || 0) === 1 ? "" : "s"}
                  </small>
                </div>
                <span className="verified">
                  <FigmaIcon name="check" size={13} /> Verified
                </span>
              </div>
            ))
          ) : loading ? (
            <div className="space-y-3 border-t border-[rgba(16,36,28,0.1)] pt-3" role="status" aria-label="Syncing Career Vault">
              {[0, 1, 2].map((row) => (
                <div key={row} className="flex items-center gap-3 py-1.5">
                  <ShimmerBar className="h-9 w-9 shrink-0 rounded-md" />
                  <div className="flex-1 space-y-1.5">
                    <ShimmerBar className="h-3.5 w-3/5" />
                    <ShimmerBar className="h-3 w-2/5" />
                  </div>
                  <ShimmerBar className="h-5 w-16 shrink-0 rounded-full" />
                </div>
              ))}
            </div>
          ) : (
            <div className="py-6 text-center border-t border-[rgba(16,36,28,0.1)]">
              <p className="text-[14px] font-bold text-[#10241c]">
                Your Career Vault is empty
              </p>
              <p className="mt-1 text-[12.5px] text-[#536259]">
                Upload your resume or paste your career history to extract and approve your verified facts.
              </p>
              <Link
                href="/bank/intake"
                className="mt-3.5 inline-flex items-center gap-1.5 rounded bg-[#10241c] px-4 py-2 text-xs font-bold uppercase tracking-wider text-[#eee9df] hover:opacity-90 transition-opacity"
              >
                Upload resume now <FigmaIcon name="arrow" size={14} />
              </Link>
            </div>
          )}

          <Link href="/bank" className="view-all">
            Open Career Vault <FigmaIcon name="arrow" size={17} />
          </Link>
        </section>
      </div>

      {hasPopulatedVault && <div className="mt-5">{welcomeCardBlock}</div>}

      {/* Recent Resumes */}
      <section className="recent-section">
        <div className="recent-head">
          <div>
            <span>RECENT WORK</span>
            <h3>Your resumes</h3>
          </div>
          <Link
            href="/resumes"
            className="inline-flex items-center gap-2 text-[13px] font-bold text-[#10241c] hover:text-[#a98452]"
          >
            View all <FigmaIcon name="arrow" size={16} />
          </Link>
        </div>

        <div className="resume-list">
          {resumes.length > 0 ? (
            resumes.slice(0, 3).map((item, idx) => (
              <Link
                href={`/resumes/${item.id}/edit`}
                className="resume-item"
                key={item.id}
              >
                <div className={`mini-doc ${idx % 2 === 1 ? "lilac" : ""}`}>
                  <span />
                </div>
                <div className="min-w-0">
                  <b className="block truncate">{item.title || item.jobTitle || "Tailored Resume"}</b>
                  <small className="block truncate">
                    {item.targetCompany ? `${item.targetCompany} · ` : ""}
                    {item.updatedAt
                      ? `Updated ${new Date(item.updatedAt).toLocaleDateString()}`
                      : "Recently edited"}
                  </small>
                </div>
                {typeof item.matchScore === "number" ? (
                  <span className="score high">{item.matchScore}% match</span>
                ) : (
                  <span className="score">Tailored draft</span>
                )}
                <span className={`status ${item.status === "exported" ? "exported" : "draft"}`}>
                  {item.status || "Draft"}
                </span>
                <span aria-hidden="true" className="text-[#536259]">
                  <FigmaIcon name="chevron" />
                </span>
              </Link>
            ))
          ) : loading ? (
            <div className="space-y-3 py-3 border-t border-[rgba(16,36,28,0.17)]" role="status" aria-label="Loading resumes">
              {[0, 1].map((row) => (
                <div key={row} className="flex items-center gap-3 py-1.5">
                  <ShimmerBar className="h-10 w-8 shrink-0 rounded-sm" />
                  <div className="flex-1 space-y-1.5">
                    <ShimmerBar className="h-3.5 w-48 max-w-full" />
                    <ShimmerBar className="h-3 w-28" />
                  </div>
                  <ShimmerBar className="h-5 w-16 shrink-0 rounded-full" />
                </div>
              ))}
            </div>
          ) : (
            <div className="py-7 text-center border-t border-[rgba(16,36,28,0.17)]">
              <p className="text-[13.5px] text-[#536259]">
                No tailored resumes yet. Paste a job description above to generate your first
                truth-backed resume.
              </p>
            </div>
          )}
        </div>
      </section>
    </>
  );
}
