"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";
import {
  BrainCircuit,
  Briefcase,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  FileCode2,
  FileText,
  Flame,
  Layers,
  Lightbulb,
  Link2,
  MessageSquareText,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
  Zap,
} from "lucide-react";
import type {
  InterviewAlignmentMap,
  InterviewChatAction,
  InterviewChatHistoryTurn,
  InterviewChatMode,
  InterviewCoachReply,
  InterviewEvaluation,
  InterviewQaCard,
  ResumeProjectLinkItem,
} from "@/lib/services/interviewChatService";
import {
  getCachedVaultSnapshot,
  fetchInterviewChatCached,
  getCachedInterviewChat,
} from "@/lib/cache/vaultClientCache";
import { InlineSpinner, ShimmerBar } from "@/components/ui/LoadingSkeletons";
import { JdPdfUploadButton } from "@/components/jobs/JdPdfUploadButton";

interface FocusOption {
  id: string;
  entryType: string;
  title: string;
  organization: string | null;
  bulletCount: number;
}

interface TargetJobOption {
  id: string;
  title: string | null;
  company: string | null;
}

interface GeneratedResumeOption {
  id: string;
  title: string;
  jobId: string | null;
  updatedAt?: string;
}

interface ChatTimelineItem {
  id: string;
  role: "user" | "assistant";
  content: string;
  reply?: InterviewCoachReply;
  timestamp: string;
}

const MODE_META: Record<
  InterviewChatMode,
  { label: string; shortLabel: string }
> = {
  mock_griller: {
    label: "Mock Interview",
    shortLabel: "Mock Interview",
  },
  active_qa: {
    label: "Guided Q&A",
    shortLabel: "Guided Q&A",
  },
  system_design: {
    label: "Deep Architecture",
    shortLabel: "Architecture",
  },
};

function shortTitle(title: string): string {
  return (title || "").split(/\s+[—–-]\s+/)[0].trim();
}

export function SkillsInterviewChat() {
  const [mode, setMode] = useState<InterviewChatMode>("mock_griller");
  const [focusEntryId, setFocusEntryId] = useState<string | null>(null);

  // Target Job Description state (saved job OR pasted/uploaded JD)
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [showCustomJd, setShowCustomJd] = useState(false);
  const [customJdText, setCustomJdText] = useState("");
  const [appliedCustomJd, setAppliedCustomJd] = useState("");

  // Submitted Resume state (generated resume OR uploaded/pasted resume sent to company)
  const [selectedResumeId, setSelectedResumeId] = useState<string>("");
  const [showCustomResume, setShowCustomResume] = useState(false);
  const [customResumeText, setCustomResumeText] = useState("");
  const [appliedCustomResume, setAppliedCustomResume] = useState("");
  const [uploadedResumeName, setUploadedResumeName] = useState<string>("");

  // Setup panel open state: starts open when user needs to pick/paste JD & resume cleanly
  const [setupOpen, setSetupOpen] = useState(true);
  const [alignmentExpanded, setAlignmentExpanded] = useState(true);

  const [focusOptions, setFocusOptions] = useState<FocusOption[]>(() => {
    const cached = getCachedVaultSnapshot()?.items || [];
    return cached
      .filter((e) => e.entryType === "project" || e.entryType === "experience")
      .map((e) => ({
        id: e.id,
        entryType: e.entryType,
        title: e.title,
        organization: e.organization || null,
        bulletCount: e.bullets?.length || 0,
      }));
  });
  const [jobOptions, setJobOptions] = useState<TargetJobOption[]>([]);
  const [resumeOptions, setResumeOptions] = useState<GeneratedResumeOption[]>([]);
  const [timeline, setTimeline] = useState<ChatTimelineItem[]>([]);
  const [qaDeck, setQaDeck] = useState<InterviewQaCard[]>([]);
  const [alignmentMap, setAlignmentMap] = useState<InterviewAlignmentMap | null>(null);

  const [bootstrapping, setBootstrapping] = useState(true);
  const [thinking, setThinking] = useState(false);
  const [aiUpgrading, setAiUpgrading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [inputText, setInputText] = useState("");
  const [revealedHints, setRevealedHints] = useState<Record<string, boolean>>({});
  const [revealedEvalModels, setRevealedEvalModels] = useState<Record<string, boolean>>({});
  const [revealedDeckIds, setRevealedDeckIds] = useState<Record<string, boolean>>({});

  // Optional project implementation context (GitHub README/files + user architecture notes)
  const [showContextDrawer, setShowContextDrawer] = useState(false);
  const [mobileSection, setMobileSection] = useState<"setup" | "coach" | "deck">("coach");
  const [repoUrlInput, setRepoUrlInput] = useState("");
  const [fetchingRepo, setFetchingRepo] = useState(false);
  const [repoFetchError, setRepoFetchError] = useState<string | null>(null);
  const [contextNotesByKey, setContextNotesByKey] = useState<Record<string, string>>({});
  const [draftContextNote, setDraftContextNote] = useState("");

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const userInteractedRef = useRef(false);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const activeContextKey = focusEntryId || "__global__";
  const activeAttachedContext =
    contextNotesByKey[activeContextKey] || contextNotesByKey["__global__"] || "";

  useEffect(() => {
    try {
      const saved = localStorage.getItem("ar_chat_project_context_v1");
      if (saved) {
        const parsed = JSON.parse(saved);
        if (parsed && typeof parsed === "object") {
          setContextNotesByKey(parsed);
          setDraftContextNote(parsed["__global__"] || "");
        }
      }
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    setDraftContextNote(contextNotesByKey[activeContextKey] || "");
    setRepoFetchError(null);
  }, [activeContextKey, contextNotesByKey]);

  const latestReply = useMemo(() => {
    const rev = [...timeline].reverse().find((item) => item.role === "assistant" && item.reply);
    return rev?.reply || null;
  }, [timeline]);

  const sessionStats = useMemo(() => {
    const evals: InterviewEvaluation[] = [];
    const topics = new Set<string>();
    for (const item of timeline) {
      if (item.reply?.evaluation) evals.push(item.reply.evaluation);
      if (item.reply?.nextQuestion?.topic) topics.add(item.reply.nextQuestion.topic);
    }
    const avgScore =
      evals.length > 0
        ? (evals.reduce((sum, e) => sum + e.scoreOutOf10, 0) / evals.length).toFixed(1)
        : null;
    return {
      answeredCount: evals.length,
      avgScore,
      topicsCovered: topics.size,
    };
  }, [timeline]);

  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: "smooth", block: "end" });
  }, [timeline.length, thinking]);

  const buildHistoryPayload = useCallback((items: ChatTimelineItem[]): InterviewChatHistoryTurn[] => {
    return items.slice(-14).map((item) => ({
      role: item.role,
      content: item.content,
      questionAsked: item.reply?.nextQuestion?.question,
      topic: item.reply?.nextQuestion?.topic,
    }));
  }, []);

  const requestCoachTurn = useCallback(
    async (params: {
      action: InterviewChatAction;
      nextMode?: InterviewChatMode;
      nextFocusEntryId?: string | null;
      nextJobId?: string;
      nextCustomJd?: string;
      nextResumeId?: string;
      nextSubmittedResumeText?: string;
      nextAttachedContext?: string;
      userMessage?: string;
      baseTimeline: ChatTimelineItem[];
    }): Promise<InterviewCoachReply | null> => {
      const effectiveMode = params.nextMode ?? mode;
      const effectiveFocus =
        params.nextFocusEntryId !== undefined ? params.nextFocusEntryId : focusEntryId;
      const effectiveJobId = params.nextJobId !== undefined ? params.nextJobId : selectedJobId;
      const effectiveCustomJd =
        params.nextCustomJd !== undefined ? params.nextCustomJd : appliedCustomJd;
      const effectiveResumeId =
        params.nextResumeId !== undefined ? params.nextResumeId : selectedResumeId;
      const effectiveSubmittedResume =
        params.nextSubmittedResumeText !== undefined
          ? params.nextSubmittedResumeText
          : appliedCustomResume;
      const effectiveContextKey = effectiveFocus || "__global__";
      const attachedCtx =
        params.nextAttachedContext !== undefined
          ? params.nextAttachedContext
          : contextNotesByKey[effectiveContextKey] || contextNotesByKey["__global__"] || "";

      const res = await fetchWithTimeout(
        "/api/v1/interview-chat",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: params.action,
            mode: effectiveMode,
            focusEntryId: effectiveFocus,
            jobId: effectiveCustomJd.trim() ? null : effectiveJobId || null,
            customJdText: effectiveCustomJd.trim() || null,
            resumeId: effectiveSubmittedResume.trim() ? null : effectiveResumeId || null,
            submittedResumeText: effectiveSubmittedResume.trim() || null,
            attachedContext: attachedCtx.trim() || null,
            userMessage: params.userMessage,
            history: buildHistoryPayload(params.baseTimeline),
          }),
        },
        45_000,
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.reply) {
        throw new Error(payload?.error?.message || "Failed to generate interview coach response.");
      }
      return payload.reply as InterviewCoachReply;
    },
    [
      appliedCustomJd,
      appliedCustomResume,
      buildHistoryPayload,
      contextNotesByKey,
      focusEntryId,
      mode,
      selectedJobId,
      selectedResumeId,
    ]
  );

  const persistContextNotes = (nextMap: Record<string, string>) => {
    setContextNotesByKey(nextMap);
    try {
      localStorage.setItem("ar_chat_project_context_v1", JSON.stringify(nextMap));
    } catch {
      // Ignore storage quota issues
    }
  };

  const handleFetchGithubContext = async () => {
    const clean = repoUrlInput.trim();
    if (!clean || fetchingRepo) return;
    setFetchingRepo(true);
    setRepoFetchError(null);
    try {
      const res = await fetchWithTimeout(
        "/api/v1/interview-chat/repo-context",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ repoUrl: clean }),
        },
        20_000,
      );
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.repoContext?.contextDigest) {
        throw new Error(payload?.error?.message || "Could not fetch repository details.");
      }
      const digest = String(payload.repoContext.contextDigest);
      setDraftContextNote((prev) =>
        prev.trim() ? `${digest}\n\nYour Architecture Notes:\n${prev.trim()}` : digest
      );
      setRepoUrlInput("");
    } catch (err: any) {
      setRepoFetchError(err?.message || "Failed to read GitHub repository.");
    } finally {
      setFetchingRepo(false);
    }
  };

  const triggerActiveKickoff = useCallback(
    async (overrides?: {
      nextMode?: InterviewChatMode;
      nextFocusEntryId?: string | null;
      nextJobId?: string;
      nextCustomJd?: string;
      nextResumeId?: string;
      nextSubmittedResumeText?: string;
      nextAttachedContext?: string;
      openingPrompt?: string;
    }) => {
      userInteractedRef.current = true;
      setError(null);
      setThinking(true);
      try {
        const reply = await requestCoachTurn({
          action: overrides?.openingPrompt ? "message" : "kickoff",
          nextMode: overrides?.nextMode,
          nextFocusEntryId: overrides?.nextFocusEntryId,
          nextJobId: overrides?.nextJobId,
          nextCustomJd: overrides?.nextCustomJd,
          nextResumeId: overrides?.nextResumeId,
          nextSubmittedResumeText: overrides?.nextSubmittedResumeText,
          nextAttachedContext: overrides?.nextAttachedContext,
          userMessage: overrides?.openingPrompt,
          baseTimeline: [],
        });
        if (reply) {
          setTimeline((prev) => [
            ...prev,
            {
              id: `coach_${Date.now()}`,
              role: "assistant",
              content: `${reply.message}\n\nQuestion: ${reply.nextQuestion.question}`,
              reply,
              timestamp: new Date().toISOString(),
            },
          ]);
          if (reply.qaDeck?.length) {
            setQaDeck(reply.qaDeck);
          }
          if (reply.alignmentMap) {
            setAlignmentMap(reply.alignmentMap);
          }
        }
      } catch (err: any) {
        setError(err?.message || "Could not prepare interview session.");
      } finally {
        setThinking(false);
      }
    },
    [requestCoachTurn]
  );

  // Fast bootstrap: hydrate from cache, check URL query params (?jobId=&resumeId=), and upgrade via AI
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    let queryJobId = "";
    let queryResumeId = "";
    let pendingOverviewJd = "";

    if (typeof window !== "undefined") {
      const search = new URLSearchParams(window.location.search);
      queryJobId = search.get("jobId") || "";
      queryResumeId = search.get("resumeId") || "";
      try {
        pendingOverviewJd = window.sessionStorage.getItem("pending_interview_jd") || "";
        if (pendingOverviewJd) {
          window.sessionStorage.removeItem("pending_interview_jd");
        }
      } catch {
        // Ignore storage errors
      }
    }

    if (queryJobId) setSelectedJobId(queryJobId);
    if (queryResumeId) setSelectedResumeId(queryResumeId);
    if (pendingOverviewJd.trim().length >= 15) {
      setCustomJdText(pendingOverviewJd);
      setAppliedCustomJd(pendingOverviewJd.trim());
    }

    const applyInitialChatPayload = (payload: any) => {
      if (Array.isArray(payload?.focusOptions)) {
        setFocusOptions(payload.focusOptions);
      }
      if (Array.isArray(payload?.jobs)) {
        setJobOptions(payload.jobs);
      }
      if (Array.isArray(payload?.resumes)) {
        setResumeOptions(payload.resumes);
      }

      const initialReply = payload?.initialReply as InterviewCoachReply | undefined;
      if (initialReply && !userInteractedRef.current && !queryJobId && !queryResumeId && !pendingOverviewJd) {
        const initialItem: ChatTimelineItem = {
          id: `coach_init_${Date.now()}`,
          role: "assistant",
          content: `${initialReply.message}\n\nQuestion: ${initialReply.nextQuestion.question}`,
          reply: initialReply,
          timestamp: new Date().toISOString(),
        };
        setTimeline((prev) => (prev.length > 0 ? prev : [initialItem]));
        if (initialReply.qaDeck?.length) {
          setQaDeck((prev) => (prev.length > 0 ? prev : initialReply.qaDeck!));
        }
        if (initialReply.alignmentMap) {
          setAlignmentMap((prev) => prev || initialReply.alignmentMap!);
        }
        setBootstrapping(false);
        return initialReply;
      }
      return undefined;
    };

    const cachedPayload = getCachedInterviewChat<any>();
    if (cachedPayload) {
      applyInitialChatPayload(cachedPayload);
    }

    (async () => {
      try {
        const payload = await fetchInterviewChatCached<any>({
          signal: controller.signal,
          forceRefresh: Boolean(queryJobId || queryResumeId),
        });
        if (cancelled) return;

        const appliedReply = applyInitialChatPayload(payload);
        if (!appliedReply && timeline.length === 0) {
          setBootstrapping(false);
        }

        const hasPreloadedTarget = Boolean(
          queryJobId || queryResumeId || pendingOverviewJd.trim().length >= 15
        );

        if (hasPreloadedTarget || ((payload?.focusOptions || []).length > 0 && !userInteractedRef.current)) {
          setAiUpgrading(true);
          try {
            const linkedJobFromResume =
              !queryJobId && queryResumeId && Array.isArray(payload?.resumes)
                ? payload.resumes.find((r: GeneratedResumeOption) => r.id === queryResumeId)?.jobId || ""
                : "";
            const effectiveInitJobId = queryJobId || linkedJobFromResume;
            if (effectiveInitJobId && !queryJobId) {
              setSelectedJobId(effectiveInitJobId);
            }

            const aiReply = await requestCoachTurn({
              action: "kickoff",
              nextMode: "mock_griller",
              nextFocusEntryId: null,
              nextJobId: effectiveInitJobId,
              nextCustomJd: pendingOverviewJd.trim() || "",
              nextResumeId: queryResumeId,
              nextSubmittedResumeText: "",
              nextAttachedContext: "",
              baseTimeline: [],
            }).catch(() => null);

            if (!cancelled && aiReply && (!userInteractedRef.current || hasPreloadedTarget)) {
              setTimeline([
                {
                  id: `coach_ai_${Date.now()}`,
                  role: "assistant",
                  content: `${aiReply.message}\n\nQuestion: ${aiReply.nextQuestion.question}`,
                  reply: aiReply,
                  timestamp: new Date().toISOString(),
                },
              ]);
              if (aiReply.qaDeck?.length) {
                setQaDeck(aiReply.qaDeck);
              }
              if (aiReply.alignmentMap) {
                setAlignmentMap(aiReply.alignmentMap);
              }
            }
          } catch {
            // Silent fallback: deterministic opening is live
          } finally {
            if (!cancelled) setAiUpgrading(false);
          }
        }
      } catch (err: any) {
        if (!cancelled && err?.name !== "AbortError") {
          setError(err?.message || "Could not load your Career Vault for interview prep.");
        }
      } finally {
        if (!cancelled) setBootstrapping(false);
      }
    })();

    return () => {
      cancelled = true;
      controller.abort();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleSendMessage = async (
    customText?: string,
    action: InterviewChatAction = "message"
  ) => {
    const text = (customText ?? inputText).trim();
    if (!text && action === "message") return;
    if (thinking) return;

    userInteractedRef.current = true;
    setError(null);

    const userMsgText =
      text ||
      (action === "model_answer"
        ? "Show me a model Vault-grounded answer for this question."
        : action === "hint"
          ? "Give me a hint grounded in my Vault and resume."
          : "Hit me with a fresh interview question linking my resume to this job.");

    const userItem: ChatTimelineItem = {
      id: `user_${Date.now()}`,
      role: "user",
      content: userMsgText,
      timestamp: new Date().toISOString(),
    };
    const nextTimeline = [...timeline, userItem];
    setTimeline(nextTimeline);
    if (!customText) setInputText("");
    setThinking(true);

    try {
      const reply = await requestCoachTurn({
        action,
        userMessage: userMsgText,
        baseTimeline: nextTimeline,
      });
      if (reply) {
        setTimeline((prev) => [
          ...prev,
          {
            id: `coach_${Date.now() + 1}`,
            role: "assistant",
            content: `${reply.message}\n\nQuestion: ${reply.nextQuestion.question}`,
            reply,
            timestamp: new Date().toISOString(),
          },
        ]);
        if (reply.alignmentMap) {
          setAlignmentMap(reply.alignmentMap);
        }
      }
    } catch (err: any) {
      setError(err?.message || "Interview coach hit an error. Please try again.");
    } finally {
      setThinking(false);
    }
  };

  const handlePracticeDeckCard = (card: InterviewQaCard) => {
    userInteractedRef.current = true;
    const practiceReply: InterviewCoachReply = {
      providerLabel: latestReply?.providerLabel || "Active Vault Coach",
      modelName: latestReply?.modelName || null,
      source: latestReply?.source || "deterministic_fallback",
      headline: `Live Drill · ${card.sourceTitle}`,
      message: `Let's practice this ${card.category} prompt cleanly. Answer out loud or type how you'd respond in a real interview, and I'll critique it and push with the follow-up.`,
      nextQuestion: {
        question: card.question,
        topic: card.topic,
        whyAsked: card.whyInterviewerAsks,
        hint: card.sampleAnswer,
      },
      talkingPoints: [card.sourceTitle, `Expected follow-up: ${card.followUpProbe}`],
      suggestedReplies: [
        "Give me a model STAR answer",
        "Give me a hint from my resume",
        "Grill me harder on failure modes",
      ],
    };

    setTimeline((prev) => [
      ...prev,
      {
        id: `drill_${Date.now()}`,
        role: "assistant",
        content: `${practiceReply.message}\n\nQuestion: ${card.question}`,
        reply: practiceReply,
        timestamp: new Date().toISOString(),
      },
    ]);
    setMobileSection("coach");
    composerRef.current?.focus();
  };

  const handleDrillProjectLink = (proj: ResumeProjectLinkItem) => {
    const matchingVault = focusOptions.find(
      (f) =>
        f.title.toLowerCase().includes(proj.title.toLowerCase()) ||
        proj.title.toLowerCase().includes(shortTitle(f.title).toLowerCase())
    );
    if (matchingVault) {
      setFocusEntryId(matchingVault.id);
    }
    setMobileSection("coach");
    void handleSendMessage(
      `Drill me specifically on "${proj.title}" from my resume${
        proj.matchedJdSkills.length > 0
          ? ` and how it proves ${proj.matchedJdSkills.join(", ")} for this job.`
          : " and how it supports this role."
      }`,
      "message"
    );
  };

  const handleBuildCustomPrep = () => {
    const nextCustomJd = customJdText.trim();
    const nextCustomResume = customResumeText.trim();

    if (nextCustomJd.length >= 15) {
      setAppliedCustomJd(nextCustomJd);
      setShowCustomJd(false);
    } else if (!nextCustomJd) {
      setAppliedCustomJd("");
    }

    if (nextCustomResume.length >= 20) {
      setAppliedCustomResume(nextCustomResume);
      setShowCustomResume(false);
    } else if (!nextCustomResume) {
      setAppliedCustomResume("");
    }

    setAlignmentExpanded(true);
    setMobileSection("coach");
    void triggerActiveKickoff({
      nextJobId: nextCustomJd.length >= 15 ? "" : selectedJobId,
      nextCustomJd: nextCustomJd.length >= 15 ? nextCustomJd : "",
      nextResumeId: nextCustomResume.length >= 20 ? "" : selectedResumeId,
      nextSubmittedResumeText: nextCustomResume.length >= 20 ? nextCustomResume : "",
    });
  };

  const activeProviderLabel =
    aiUpgrading
      ? "Preparing w/ AI..."
      : latestReply?.providerLabel || "Active Vault Coach";

  const activeJobLabel = appliedCustomJd
    ? `Custom JD (${alignmentMap?.roleTitle || "Pasted/Uploaded"})`
    : selectedJobId
      ? jobOptions.find((j) => j.id === selectedJobId)?.title || "Saved Role"
      : "General Role (Any Field)";

  const activeResumeLabel = appliedCustomResume
    ? uploadedResumeName || "Uploaded / Pasted Resume"
    : selectedResumeId
      ? resumeOptions.find((r) => r.id === selectedResumeId)?.title || "Generated Resume"
      : "Career Vault";

  const hasJdAttached = Boolean(appliedCustomJd.trim() || selectedJobId);
  const hasResumeAttached = Boolean(appliedCustomResume.trim() || selectedResumeId);

  const setupAndLinkPanel = (
    <section className="panel p-3.5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="inline-flex items-center gap-1 rounded-sm bg-[#10241c] px-2 py-0.5 font-mono text-[10px] font-bold tracking-[0.12em] text-[#e6f45c] uppercase shrink-0">
              <Flame className="h-3 w-3" />
              Prepare for Interview
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-sm border border-rule bg-paper-alt px-2 py-0.5 font-mono text-[10.5px] font-medium text-ink truncate max-w-[260px]">
              {aiUpgrading && <InlineSpinner className="h-3 w-3" />}
              <BrainCircuit className="h-3 w-3 shrink-0 text-ink" />
              <span className="truncate">{activeProviderLabel}</span>
            </span>
          </div>
          <p className="mt-1 text-xs text-graphite">
            Pair <strong>any target JD</strong> (saved, pasted, or PDF) with{" "}
            <strong>the exact resume you sent</strong> (a generated resume or any uploaded PDF/DOCX) to see how your projects link to what this company wants.
          </p>
        </div>

        <button
          type="button"
          onClick={() => setSetupOpen((v) => !v)}
          className="hidden lg:inline-flex items-center gap-1 rounded border border-rule bg-paper-alt px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-ink"
        >
          {setupOpen ? "Collapse setup" : "Change JD / Resume"}
          <ChevronDown className={`h-3.5 w-3.5 transition-transform ${setupOpen ? "rotate-180" : ""}`} />
        </button>
      </div>

      {setupOpen && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-3 border-t border-rule pt-3">
          {/* 1. Target Job Description Picker / Uploader */}
          <div className="rounded border border-rule bg-paper-alt/70 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-bold uppercase tracking-wider font-mono text-ink flex items-center gap-1.5">
                <Target className="h-3.5 w-3.5 text-stamp" />
                1. Job Description (JD)
              </label>
              <div className="flex items-center gap-1.5">
                <JdPdfUploadButton
                  compact
                  label="Upload JD PDF"
                  documentKind="job description"
                  onExtractedText={(txt) => {
                    setCustomJdText(txt);
                    setAppliedCustomJd(txt.trim());
                    setShowCustomJd(true);
                    setSelectedJobId("");
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowCustomJd((v) => !v)}
                  className="rounded border border-rule bg-white px-2 py-1 text-[11px] font-semibold text-ink hover:border-ink"
                >
                  {showCustomJd ? "Hide box" : appliedCustomJd ? "Edit pasted JD" : "Paste JD"}
                </button>
              </div>
            </div>

            <select
              aria-label="Target job context"
              value={appliedCustomJd ? "__custom__" : selectedJobId}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "__custom__") {
                  setShowCustomJd(true);
                  return;
                }
                setShowCustomJd(false);
                setAppliedCustomJd("");
                setCustomJdText("");
                setSelectedJobId(val);
              }}
              className="w-full min-h-[38px] rounded border border-rule bg-white px-2.5 py-1.5 text-sm sm:text-xs font-medium text-ink focus:border-ink focus:outline-none"
            >
              <option value="">General Role (Any Field)</option>
              {jobOptions.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title || "Target Role"}
                  {job.company ? ` @ ${job.company}` : ""}
                </option>
              ))}
              {appliedCustomJd && <option value="__custom__">Uploaded / Pasted JD (Active)</option>}
            </select>

            {(showCustomJd || appliedCustomJd) && (
              <div className="space-y-1.5">
                <textarea
                  rows={3}
                  value={customJdText}
                  onChange={(e) => setCustomJdText(e.target.value)}
                  placeholder="Paste the full job description or requirements here, or use Upload JD PDF above..."
                  className="w-full rounded border border-rule bg-white p-2 text-sm sm:text-xs text-ink focus:border-ink focus:outline-none"
                />
                {appliedCustomJd && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomJdText("");
                      setAppliedCustomJd("");
                      setShowCustomJd(false);
                    }}
                    className="text-[11px] font-semibold text-graphite underline hover:text-ink"
                  >
                    Clear uploaded/pasted JD
                  </button>
                )}
              </div>
            )}
          </div>

          {/* 2. Resume Submitted to This Company */}
          <div className="rounded border border-rule bg-paper-alt/70 p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="text-[11px] font-bold uppercase tracking-wider font-mono text-ink flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-stamp" />
                2. Resume Sent to Company
              </label>
              <div className="flex items-center gap-1.5">
                <JdPdfUploadButton
                  compact
                  label="Upload Resume PDF"
                  busyLabel="Reading resume…"
                  documentKind="resume"
                  onExtractedText={(txt, meta) => {
                    setCustomResumeText(txt);
                    setAppliedCustomResume(txt.trim());
                    setUploadedResumeName(meta?.filename || "Uploaded Resume");
                    setShowCustomResume(true);
                    setSelectedResumeId("");
                  }}
                />
                <button
                  type="button"
                  onClick={() => setShowCustomResume((v) => !v)}
                  className="rounded border border-rule bg-white px-2 py-1 text-[11px] font-semibold text-ink hover:border-ink"
                >
                  {showCustomResume
                    ? "Hide box"
                    : appliedCustomResume
                      ? "Edit resume text"
                      : "Paste resume"}
                </button>
              </div>
            </div>

            <select
              aria-label="Resume submitted to company"
              value={appliedCustomResume ? "__uploaded__" : selectedResumeId}
              onChange={(e) => {
                const val = e.target.value;
                if (val === "__uploaded__") {
                  setShowCustomResume(true);
                  return;
                }
                setShowCustomResume(false);
                setAppliedCustomResume("");
                setCustomResumeText("");
                setUploadedResumeName("");
                setSelectedResumeId(val);

                // If user picks a generated resume linked to a job and hasn't attached another JD yet, preselect it
                if (val && !appliedCustomJd && !selectedJobId) {
                  const chosen = resumeOptions.find((r) => r.id === val);
                  if (chosen?.jobId) setSelectedJobId(chosen.jobId);
                }
              }}
              className="w-full min-h-[38px] rounded border border-rule bg-white px-2.5 py-1.5 text-sm sm:text-xs font-medium text-ink focus:border-ink focus:outline-none"
            >
              <option value="">Use my full Career Vault (default)</option>
              {resumeOptions.map((res) => (
                <option key={res.id} value={res.id}>
                  Generated: {res.title}
                </option>
              ))}
              {appliedCustomResume && (
                <option value="__uploaded__">
                  {uploadedResumeName ? `Uploaded: ${uploadedResumeName}` : "Uploaded / Pasted Resume"}
                </option>
              )}
            </select>

            {(showCustomResume || appliedCustomResume) && (
              <div className="space-y-1.5">
                <textarea
                  rows={3}
                  value={customResumeText}
                  onChange={(e) => setCustomResumeText(e.target.value)}
                  placeholder="Upload your resume PDF above or paste the exact resume text you gave this company..."
                  className="w-full rounded border border-rule bg-white p-2 text-sm sm:text-xs text-ink focus:border-ink focus:outline-none"
                />
                {appliedCustomResume && (
                  <button
                    type="button"
                    onClick={() => {
                      setCustomResumeText("");
                      setAppliedCustomResume("");
                      setUploadedResumeName("");
                      setShowCustomResume(false);
                    }}
                    className="text-[11px] font-semibold text-graphite underline hover:text-ink"
                  >
                    Clear uploaded/pasted resume
                  </button>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Action row: Mode switch + Build Prep CTA + Optional GitHub/README */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-t border-rule pt-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          <div className="inline-flex rounded-sm border border-rule bg-paper-alt p-0.5">
            {(Object.keys(MODE_META) as InterviewChatMode[]).map((mKey) => {
              const meta = MODE_META[mKey];
              const isSelected = mode === mKey;
              return (
                <button
                  key={mKey}
                  type="button"
                  onClick={() => {
                    if (mode === mKey) return;
                    setMode(mKey);
                    void triggerActiveKickoff({ nextMode: mKey });
                  }}
                  className={`rounded-sm px-2.5 py-1 text-[11px] font-bold transition whitespace-nowrap ${
                    isSelected ? "bg-ink text-[#e6f45c]" : "text-graphite hover:text-ink"
                  }`}
                >
                  {meta.shortLabel}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setShowContextDrawer((v) => !v)}
            className={`inline-flex items-center gap-1 rounded-sm border px-2.5 py-1 text-[11px] font-semibold whitespace-nowrap ${
              activeAttachedContext.trim()
                ? "border-ink bg-[#e6f45c] text-ink"
                : "border-rule bg-paper-alt text-ink hover:border-ink"
            }`}
          >
            <FileCode2 className="h-3 w-3" />
            {showContextDrawer
              ? "Hide Code / README"
              : activeAttachedContext.trim()
                ? "README Loaded"
                : "+ Code / README"}
          </button>
        </div>

        <button
          type="button"
          disabled={thinking}
          onClick={handleBuildCustomPrep}
          className="w-full sm:w-auto inline-flex items-center justify-center gap-1.5 rounded bg-[#10241c] text-[#e6f45c] hover:bg-[#193529] px-4 py-2 text-xs font-bold disabled:opacity-50 transition-colors cursor-pointer"
        >
          {thinking ? <InlineSpinner className="h-3.5 w-3.5" /> : <Link2 className="h-3.5 w-3.5" />}
          <span>{thinking ? "Linking & Preparing…" : "Build Prep & Link Everything"}</span>
        </button>
      </div>

      {/* Optional Project Focus Pills */}
      <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5">
        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-graphite shrink-0 mr-0.5">
          Focus:
        </span>
        <button
          type="button"
          onClick={() => {
            setFocusEntryId(null);
            void triggerActiveKickoff({ nextFocusEntryId: null });
          }}
          className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
            focusEntryId === null
              ? "border-ink bg-[#e6f45c] text-ink"
              : "border-rule bg-white text-graphite hover:border-ink hover:text-ink"
          }`}
        >
          All Projects &amp; Skills
        </button>
        {focusOptions.map((opt) => {
          const active = focusEntryId === opt.id;
          const hasSavedNote = Boolean(contextNotesByKey[opt.id]?.trim());
          return (
            <button
              key={opt.id}
              type="button"
              onClick={() => {
                setFocusEntryId(opt.id);
                void triggerActiveKickoff({ nextFocusEntryId: opt.id });
              }}
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${
                active
                  ? "border-ink bg-[#e6f45c] text-ink"
                  : "border-rule bg-white text-graphite hover:border-ink hover:text-ink"
              }`}
            >
              <span>
                {shortTitle(opt.title)}
                {opt.entryType === "experience" ? " (Role)" : ""}
              </span>
              {hasSavedNote && (
                <span className="h-1.5 w-1.5 rounded-full bg-green-700" title="README / Notes attached" />
              )}
            </button>
          );
        })}
      </div>

      {showContextDrawer && (
        <div className="rounded-sm border border-rule bg-paper-alt p-3 space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-ink">
              Attach Project Code / README / Implementation Notes
            </span>
            <span className="text-[11px] text-graphite">
              So the coach asks deep how-you-built-it questions rather than generic prompts.
            </span>
          </div>

          <div className="flex flex-col sm:flex-row gap-2">
            <input
              type="text"
              value={repoUrlInput}
              onChange={(e) => setRepoUrlInput(e.target.value)}
              placeholder="GitHub repo URL or owner/repo (optional)"
              className="flex-1 rounded-sm border border-rule bg-white px-2.5 py-1.5 text-sm sm:text-xs text-ink focus:border-ink focus:outline-none"
            />
            <button
              type="button"
              disabled={fetchingRepo || repoUrlInput.trim().length < 3}
              onClick={handleFetchGithubContext}
              className="rounded-sm border border-ink bg-white px-3 py-1.5 text-xs font-bold text-ink hover:bg-[#e6f45c] disabled:opacity-50 inline-flex items-center justify-center gap-1.5 whitespace-nowrap"
            >
              {fetchingRepo && <InlineSpinner className="h-3 w-3" />}
              {fetchingRepo ? "Reading Repo..." : "Fetch GitHub README"}
            </button>
          </div>

          {repoFetchError && <p className="text-[11px] font-semibold text-red-800">{repoFetchError}</p>}

          <textarea
            rows={3}
            value={draftContextNote}
            onChange={(e) => setDraftContextNote(e.target.value)}
            placeholder="Paste project architecture notes, API routes, tradeoffs, or domain workflows..."
            className="w-full rounded-sm border border-rule bg-white p-2 text-sm sm:text-xs text-ink focus:border-ink focus:outline-none"
          />

          <div className="flex items-center justify-end gap-2">
            {contextNotesByKey[activeContextKey] && (
              <button
                type="button"
                onClick={() => {
                  const nextMap = { ...contextNotesByKey };
                  delete nextMap[activeContextKey];
                  persistContextNotes(nextMap);
                  setDraftContextNote("");
                  setShowContextDrawer(false);
                  void triggerActiveKickoff({ nextAttachedContext: "" });
                }}
                className="rounded-sm border border-rule bg-white px-2.5 py-1 text-xs font-semibold text-ink"
              >
                Clear
              </button>
            )}
            <button
              type="button"
              disabled={thinking || !draftContextNote.trim()}
              onClick={() => {
                const clean = draftContextNote.trim();
                const nextMap = { ...contextNotesByKey, [activeContextKey]: clean };
                persistContextNotes(nextMap);
                setShowContextDrawer(false);
                void triggerActiveKickoff({ nextAttachedContext: clean });
              }}
              className="rounded-sm bg-[#10241c] text-[#f7f4ec] hover:bg-[#193529] font-bold text-xs py-1 px-3 disabled:opacity-50"
            >
              Save &amp; Drill Deeper
            </button>
          </div>
        </div>
      )}
    </section>
  );

  const alignmentBridgePanel = alignmentMap && (alignmentMap.projectLinks.length > 0 || alignmentMap.jdRequirementLinks.length > 0) && (
    <section className="panel overflow-hidden">
      <button
        type="button"
        onClick={() => setAlignmentExpanded((v) => !v)}
        className="w-full px-3.5 py-2.5 bg-paper-alt border-b border-rule flex items-center justify-between gap-2 text-left"
      >
        <div className="flex items-center gap-2 min-w-0">
          <Layers className="h-4 w-4 text-stamp shrink-0" />
          <div className="min-w-0">
            <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-ink block">
              How Your Projects, Resume &amp; This Job Link Together
            </span>
            <p className="text-[11.5px] text-graphite truncate">
              {alignmentMap.overallConnectionSummary}
            </p>
          </div>
        </div>
        <ChevronDown
          className={`h-4 w-4 shrink-0 text-graphite transition-transform ${
            alignmentExpanded ? "rotate-180" : ""
          }`}
        />
      </button>

      {alignmentExpanded && (
        <div className="p-3.5 space-y-3.5 bg-[#faf8f1]">
          <p className="text-xs leading-relaxed text-ink bg-white border border-rule rounded p-2.5">
            {alignmentMap.overallConnectionSummary}
          </p>

          {alignmentMap.projectLinks.length > 0 && (
            <div className="space-y-2">
              <div className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-graphite">
                {alignmentMap.hasSubmittedResume
                  ? `Projects & Roles on ${alignmentMap.resumeLabel || "Your Resume"}`
                  : "Projects & Roles Ready for This Interview"}
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {alignmentMap.projectLinks.slice(0, 4).map((proj) => (
                  <div
                    key={proj.id}
                    className="rounded border border-rule bg-white p-3 space-y-2 flex flex-col justify-between"
                  >
                    <div className="space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0">
                          <div className="flex items-center gap-1.5">
                            <Briefcase className="h-3.5 w-3.5 text-stamp shrink-0" />
                            <h4 className="text-xs font-bold text-ink truncate">{proj.title}</h4>
                          </div>
                          {proj.subtitle && (
                            <p className="text-[11px] text-graphite truncate mt-0.5">{proj.subtitle}</p>
                          )}
                        </div>
                        <span className="shrink-0 rounded bg-paper-alt border border-rule px-1.5 py-0.5 font-mono text-[9.5px] uppercase text-graphite">
                          {proj.entryType}
                        </span>
                      </div>

                      {proj.matchedJdSkills.length > 0 && (
                        <div className="flex flex-wrap gap-1">
                          {proj.matchedJdSkills.slice(0, 4).map((sk) => (
                            <span
                              key={sk}
                              className="rounded bg-green-100/80 border border-green-700/20 px-1.5 py-0.5 text-[10px] font-semibold text-green-900"
                            >
                              ✓ {sk}
                            </span>
                          ))}
                        </div>
                      )}

                      <p className="text-[11.5px] text-graphite leading-snug">{proj.interviewHook}</p>

                      {proj.extraVaultHooks.length > 0 && (
                        <div className="rounded bg-[#f4f7df] border border-[#10241c]/15 px-2 py-1.5 text-[10.5px] text-ink">
                          <strong className="font-mono uppercase text-[9.5px]">Unprinted Vault Edge:</strong>{" "}
                          {proj.extraVaultHooks[0]}
                        </div>
                      )}
                    </div>

                    <button
                      type="button"
                      disabled={thinking}
                      onClick={() => handleDrillProjectLink(proj)}
                      className="w-full mt-1 inline-flex items-center justify-center gap-1 rounded border border-ink/25 bg-paper-alt px-2.5 py-1.5 text-[11px] font-bold text-ink hover:bg-[#e6f45c] hover:border-ink disabled:opacity-50 transition-colors cursor-pointer"
                    >
                      <Zap className="h-3 w-3" />
                      Drill this project for the JD
                    </button>
                  </div>
                ))}
              </div>
            </div>
          )}

          {alignmentMap.jdRequirementLinks.length > 0 && (
            <div className="space-y-1.5 border-t border-rule pt-2.5">
              <div className="text-[10.5px] font-mono font-bold uppercase tracking-wider text-graphite">
                JD Requirements Coverage Map
              </div>
              <div className="flex flex-wrap gap-1.5">
                {alignmentMap.jdRequirementLinks.map((req) => (
                  <span
                    key={req.skill}
                    title={req.guidance}
                    className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${
                      req.status === "on_resume"
                        ? "border-green-700/30 bg-green-50 text-green-900"
                        : req.status === "in_vault_only"
                          ? "border-amber-700/35 bg-amber-50 text-amber-900"
                          : "border-rule bg-white text-graphite"
                    }`}
                  >
                    <span>
                      {req.status === "on_resume" ? "✓" : req.status === "in_vault_only" ? "◐" : "○"}{" "}
                      {req.skill}
                    </span>
                    {req.linkedProjectTitles[0] && (
                      <small className="opacity-75 font-normal">
                        ({req.linkedProjectTitles[0]})
                      </small>
                    )}
                  </span>
                ))}
              </div>
              <p className="text-[10.5px] text-graphite">
                ✓ Proven on resume · ◐ In Career Vault (bring up verbally) · ○ Gap (prep honest bridge)
              </p>
            </div>
          )}
        </div>
      )}
    </section>
  );

  return (
    <div className="md:-mt-4 space-y-2.5">
      {/* Mobile Quick Guide & 3-Tab Switcher (< 1024px) */}
      <div className="lg:hidden space-y-2">
        <div className="panel px-3 py-2 flex items-center justify-between gap-2 bg-paper">
          <div className="min-w-0">
            <p className="text-[12px] font-bold text-ink truncate">
              {hasJdAttached ? activeJobLabel : MODE_META[mode].label}
            </p>
            <p className="text-[11px] text-graphite truncate mt-0.5">
              {hasResumeAttached ? `Resume: ${activeResumeLabel}` : "Attach JD PDF & Resume in Role & Links"}
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileSection((prev) => (prev === "setup" ? "coach" : "setup"))}
            className="shrink-0 inline-flex items-center gap-1 rounded border border-rule bg-white px-2.5 py-1.5 text-[11px] font-semibold text-ink"
          >
            {mobileSection === "setup" ? "Back to Coach" : "JD + Resume"}
          </button>
        </div>

        <div className="grid grid-cols-3 gap-1 rounded border border-rule bg-paper-alt p-1">
          <button
            type="button"
            onClick={() => setMobileSection("setup")}
            className={`rounded py-1.5 text-[11.5px] font-bold transition ${
              mobileSection === "setup" ? "bg-[#10241c] text-[#eee9df]" : "text-graphite"
            }`}
          >
            Role &amp; Links
          </button>
          <button
            type="button"
            onClick={() => setMobileSection("coach")}
            className={`rounded py-1.5 text-[11.5px] font-bold transition ${
              mobileSection === "coach" ? "bg-[#10241c] text-[#eee9df]" : "text-graphite"
            }`}
          >
            Practice Coach
          </button>
          <button
            type="button"
            onClick={() => setMobileSection("deck")}
            className={`rounded py-1.5 text-[11.5px] font-bold transition ${
              mobileSection === "deck" ? "bg-[#10241c] text-[#eee9df]" : "text-graphite"
            }`}
          >
            Q&amp;A ({qaDeck.length})
          </button>
        </div>
      </div>

      {/* Desktop always shows setup + link map; mobile shows it inside "Role & Links" tab */}
      <div className={`space-y-2.5 ${mobileSection === "setup" ? "block" : "hidden lg:block"}`}>
        {setupAndLinkPanel}
        {alignmentBridgePanel}
      </div>

      {error && (
        <div className="rounded-sm border border-red-700/30 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-900 flex items-center justify-between gap-3">
          <span>{error}</span>
          <Link href="/bank" className="underline">
            Check Career Vault
          </Link>
        </div>
      )}

      {/* 2-Column Interactive Practice Arena + Q&A Cards */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12 items-stretch">
        <section
          className={`panel lg:col-span-7 xl:col-span-8 flex-col overflow-hidden h-[calc(100dvh-260px)] min-h-[380px] lg:h-[clamp(390px,calc(100vh-205px),680px)] ${
            mobileSection === "coach" ? "flex" : "hidden lg:flex"
          }`}
        >
          <div className="shrink-0 flex items-center justify-between gap-2 border-b border-rule bg-paper-alt px-4 py-2">
            <div className="flex items-center gap-2 min-w-0">
              <MessageSquareText className="h-3.5 w-3.5 shrink-0 text-ink" />
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink truncate">
                {latestReply?.headline || "Interactive Interview Session"}
              </span>
            </div>
            <button
              type="button"
              disabled={thinking || bootstrapping}
              onClick={() =>
                handleSendMessage(
                  "Skip this and ask a tougher interview question connecting my resume to the JD.",
                  "next_question"
                )
              }
              className="inline-flex items-center gap-1 rounded-sm border border-rule bg-white px-2 py-1 text-[11px] font-semibold text-ink hover:border-ink disabled:opacity-50 shrink-0"
            >
              <Zap className="h-3 w-3" />
              New Question
            </button>
          </div>

          <div className="flex-1 min-h-0 p-3.5 space-y-3 overflow-y-auto bg-[#faf8f1]">
            {bootstrapping ? (
              <div className="space-y-3">
                <ShimmerBar className="h-4 w-48" />
                <ShimmerBar className="h-20 w-full" />
                <ShimmerBar className="h-24 w-full" />
              </div>
            ) : timeline.length === 0 ? (
              <div className="rounded-sm border border-rule bg-white p-5 text-center space-y-1.5">
                <p className="text-sm font-semibold text-ink">Ready to drill your resume &amp; target job.</p>
                <p className="text-xs text-graphite">
                  Pick or upload a JD and resume above, or click New Question to start immediately.
                </p>
              </div>
            ) : (
              timeline.map((item) => {
                if (item.role === "user") {
                  return (
                    <div key={item.id} className="flex justify-end">
                      <div className="max-w-[85%] rounded-sm bg-[#10241c] px-3.5 py-2.5 text-[13px] text-[#f7f4ec] leading-relaxed shadow-sm">
                        <div className="font-mono text-[9.5px] uppercase tracking-wider text-[#e6f45c] mb-0.5">
                          Your Response
                        </div>
                        <p className="whitespace-pre-wrap">{item.content}</p>
                      </div>
                    </div>
                  );
                }

                const reply = item.reply;
                const evalData = reply?.evaluation;
                const hintOpen = !!revealedHints[item.id];
                const evalModelOpen = !!revealedEvalModels[item.id];

                return (
                  <div key={item.id} className="space-y-2.5">
                    <div className="rounded-sm border border-rule bg-white p-3.5 space-y-2.5 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink">
                          <Sparkles className="h-3 w-3 text-ink" />
                          {reply?.providerLabel || "Interview Coach"}
                        </span>
                        {reply?.nextQuestion?.topic && (
                          <span className="rounded-full bg-paper-alt border border-rule px-2 py-0.5 font-mono text-[10px] font-bold text-ink">
                            Topic: {reply.nextQuestion.topic}
                          </span>
                        )}
                      </div>

                      {reply?.message && (
                        <p className="text-[13px] text-graphite leading-snug">{reply.message}</p>
                      )}

                      {evalData && (
                        <div className="rounded-sm border border-rule bg-paper-alt p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 font-mono text-[10.5px] font-bold ${
                                evalData.scoreOutOf10 >= 8
                                  ? "bg-green-100 text-green-900"
                                  : evalData.scoreOutOf10 >= 6
                                    ? "bg-amber-100 text-amber-900"
                                    : "bg-red-100 text-red-900"
                              }`}
                            >
                              {evalData.scoreOutOf10}/10 · {evalData.verdict}
                            </span>

                            <button
                              type="button"
                              onClick={() =>
                                setRevealedEvalModels((prev) => ({
                                  ...prev,
                                  [item.id]: !evalModelOpen,
                                }))
                              }
                              className="inline-flex items-center gap-1 text-[11px] font-bold text-ink underline"
                            >
                              {evalModelOpen ? "Hide Sample Answer" : "Compare w/ Model Answer"}
                            </button>
                          </div>

                          {evalData.whatWorked.length > 0 && (
                            <ul className="space-y-1 text-xs text-green-900">
                              {evalData.whatWorked.map((w, idx) => (
                                <li key={idx} className="flex items-start gap-1.5">
                                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0 mt-0.5" />
                                  <span>{w}</span>
                                </li>
                              ))}
                            </ul>
                          )}

                          {evalData.whatToSharpen.length > 0 && (
                            <ul className="space-y-1 text-xs text-amber-950">
                              {evalData.whatToSharpen.map((s, idx) => (
                                <li key={idx} className="flex items-start gap-1.5">
                                  <ShieldAlert className="h-3.5 w-3.5 shrink-0 mt-0.5 text-amber-700" />
                                  <span>{s}</span>
                                </li>
                              ))}
                            </ul>
                          )}

                          {evalModelOpen && (
                            <div className="mt-1.5 rounded-sm border border-rule bg-white p-2.5 text-xs text-ink leading-relaxed">
                              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-graphite mb-1">
                                Sample Grounded Answer (1st Person)
                              </div>
                              <p>{evalData.modelAnswer}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {reply?.nextQuestion && (
                        <div className="rounded-sm border-2 border-[#10241c] bg-[#f4f7df] p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center rounded-sm bg-[#10241c] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#e6f45c] whitespace-nowrap shrink-0">
                              Question to Answer
                            </span>
                            {!activeAttachedContext.trim() && (
                              <span className="font-mono text-[10px] text-graphite truncate">
                                {hasResumeAttached ? "From submitted resume · " : "From Vault · "}
                                <button
                                  type="button"
                                  onClick={() => {
                                    setSetupOpen(true);
                                    setShowContextDrawer(true);
                                    setMobileSection("setup");
                                  }}
                                  className="underline font-bold text-ink"
                                >
                                  attach code/README
                                </button>
                              </span>
                            )}
                          </div>

                          <p className="text-[14.5px] sm:text-[15px] font-bold text-ink leading-snug">
                            {reply.nextQuestion.question}
                          </p>

                          {reply.nextQuestion.whyAsked && (
                            <p className="text-[11.5px] text-graphite leading-snug">
                              <strong>Why they ask:</strong> {reply.nextQuestion.whyAsked}
                            </p>
                          )}

                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedHints((prev) => ({
                                  ...prev,
                                  [item.id]: !hintOpen,
                                }))
                              }
                              className="inline-flex items-center gap-1 rounded-sm border border-ink/25 bg-white px-2 py-0.5 text-[11px] font-semibold text-ink hover:border-ink"
                            >
                              <Lightbulb className="h-3 w-3" />
                              {hintOpen ? "Hide Hint" : "Need a Hint?"}
                            </button>
                            <button
                              type="button"
                              disabled={thinking}
                              onClick={() =>
                                handleSendMessage(
                                  "Show me a model answer for this exact question using my submitted resume and Vault.",
                                  "model_answer"
                                )
                              }
                              className="inline-flex items-center gap-1 rounded-sm border border-ink/25 bg-white px-2 py-0.5 text-[11px] font-semibold text-ink hover:border-ink disabled:opacity-50"
                            >
                              Show Model Answer
                            </button>
                          </div>

                          {hintOpen && (
                            <p className="rounded-sm bg-white/90 px-2.5 py-1.5 text-xs text-ink leading-relaxed border border-ink/15">
                              <strong>Cue:</strong> {reply.nextQuestion.hint}
                            </p>
                          )}
                        </div>
                      )}

                      {reply?.talkingPoints && reply.talkingPoints.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-rule">
                          <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-graphite mr-0.5">
                            Key Evidence:
                          </span>
                          {reply.talkingPoints.slice(0, 3).map((tp, idx) => (
                            <span
                              key={idx}
                              className="rounded-sm border border-rule bg-paper-alt px-2 py-0.5 text-[10.5px] text-ink"
                            >
                              {tp}
                            </span>
                          ))}
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {thinking && (
              <div className="flex items-center gap-2 rounded-sm border border-rule bg-white px-3.5 py-2.5 text-xs font-semibold text-ink">
                <InlineSpinner className="h-3.5 w-3.5" />
                <span>Evaluating against your resume, target JD &amp; Vault…</span>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Pinned Composer */}
          <div className="shrink-0 border-t border-rule bg-white px-3.5 py-2.5 space-y-2">
            {latestReply?.suggestedReplies && latestReply.suggestedReplies.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                {latestReply.suggestedReplies.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={thinking || bootstrapping}
                    onClick={() => handleSendMessage(chip, "message")}
                    className="rounded-full border border-rule bg-paper-alt px-2.5 py-0.5 text-[11px] font-semibold text-ink hover:border-ink disabled:opacity-50 whitespace-nowrap shrink-0"
                  >
                    {chip}
                  </button>
                ))}
              </div>
            )}

            <form
              onSubmit={(e) => {
                e.preventDefault();
                handleSendMessage();
              }}
              className="flex flex-row gap-2 items-center"
            >
              <textarea
                ref={composerRef}
                rows={1}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder="Type your answer (Enter to send, Shift+Enter for new line)"
                className="flex-1 min-h-[40px] max-h-[84px] resize-none rounded-sm border border-rule bg-[#faf8f1] px-3 py-2 text-sm sm:text-[13px] text-ink placeholder:text-graphite/70 focus:border-ink focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={thinking || bootstrapping || inputText.trim().length === 0}
                className="shrink-0 h-[40px] rounded-sm bg-[#10241c] text-[#f7f4ec] hover:bg-[#193529] inline-flex items-center justify-center gap-1.5 px-4 text-xs font-bold disabled:opacity-50"
              >
                {thinking ? <InlineSpinner className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
                <span>{thinking ? "Checking" : "Answer"}</span>
              </button>
            </form>
          </div>
        </section>

        {/* Right Panel: Readiness + Tailored Q&A Cards */}
        <aside
          className={`lg:col-span-5 xl:col-span-4 flex-col gap-2.5 lg:h-[clamp(390px,calc(100vh-205px),680px)] ${
            mobileSection === "deck" ? "flex" : "hidden lg:flex"
          }`}
        >
          <div className="shrink-0 panel px-3.5 py-2 flex items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <Compass className="h-3.5 w-3.5 text-graphite" />
              <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink">
                Readiness
              </span>
            </div>
            <div className="flex items-center gap-3 font-mono text-[11px]">
              <span>
                <strong className="text-ink">{sessionStats.answeredCount}</strong>{" "}
                <span className="text-graphite">practiced</span>
              </span>
              <span>
                <strong className="text-ink">
                  {sessionStats.avgScore ? `${sessionStats.avgScore}/10` : "—"}
                </strong>{" "}
                <span className="text-graphite">avg</span>
              </span>
              <span>
                <strong className="text-ink">{qaDeck.length}</strong>{" "}
                <span className="text-graphite">Q&amp;As</span>
              </span>
            </div>
          </div>

          <div className="flex-1 min-h-0 panel flex flex-col overflow-hidden">
            <div className="shrink-0 border-b border-rule px-3.5 py-2.5">
              <h3 className="text-xs font-bold uppercase tracking-wider font-mono text-ink">
                High-Probability Q&amp;A Deck
              </h3>
            </div>

            {bootstrapping ? (
              <div className="p-3.5 space-y-2.5">
                <ShimmerBar className="h-20 w-full" />
                <ShimmerBar className="h-20 w-full" />
              </div>
            ) : qaDeck.length === 0 ? (
              <p className="p-4 text-xs text-graphite">
                Attach a resume/JD above or add at least one project or experience in Career Vault to generate Q&amp;A cards.
              </p>
            ) : (
              <div className="flex-1 min-h-0 p-3 space-y-2.5 overflow-y-auto">
                {qaDeck.map((card) => {
                  const isOpen = !!revealedDeckIds[card.id];
                  return (
                    <div
                      key={card.id}
                      className="rounded-sm border border-rule bg-paper-alt p-3 space-y-1.5"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-ink">
                          {card.category}
                        </span>
                        <span
                          className={`rounded-sm px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${
                            card.difficulty === "Curveball"
                              ? "bg-amber-100 text-amber-900"
                              : card.difficulty === "Senior Probe"
                                ? "bg-indigo-100 text-indigo-900"
                                : "bg-white text-ink border border-rule"
                          }`}
                        >
                          {card.difficulty}
                        </span>
                      </div>

                      <div className="text-[11px] font-semibold text-graphite">
                        Source: {card.sourceTitle}
                      </div>

                      <p className="text-xs font-semibold text-ink leading-snug">{card.question}</p>

                      <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                        <button
                          type="button"
                          onClick={() =>
                            setRevealedDeckIds((prev) => ({ ...prev, [card.id]: !isOpen }))
                          }
                          className="inline-flex items-center gap-1 text-[11px] font-bold text-ink underline"
                        >
                          {isOpen ? (
                            <>
                              <ChevronDown className="h-3.5 w-3.5" />
                              Hide Q&amp;A Answer
                            </>
                          ) : (
                            <>
                              <ChevronRight className="h-3.5 w-3.5" />
                              Reveal Tailored Answer
                            </>
                          )}
                        </button>

                        <button
                          type="button"
                          onClick={() => handlePracticeDeckCard(card)}
                          className="rounded-sm bg-ink px-2 py-0.5 font-mono text-[10px] font-bold text-[#e6f45c] hover:opacity-90"
                        >
                          Practice Live
                        </button>
                      </div>

                      {isOpen && (
                        <div className="mt-1.5 space-y-1.5 rounded-sm border border-rule bg-white p-2.5 text-xs text-ink leading-relaxed">
                          <div>
                            <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-graphite block">
                              Why Interviewers Ask This
                            </span>
                            <p className="text-[11px] text-graphite">{card.whyInterviewerAsks}</p>
                          </div>
                          <div>
                            <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-graphite block">
                              Model Answer (Grounded in Your Resume &amp; Vault)
                            </span>
                            <p className="text-[11.5px]">{card.sampleAnswer}</p>
                          </div>
                          <div className="border-t border-rule pt-1">
                            <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-amber-800 block">
                              Likely Follow-Up Trap
                            </span>
                            <p className="text-[11px] text-ink">{card.followUpProbe}</p>
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </aside>
      </div>
    </div>
  );
}
