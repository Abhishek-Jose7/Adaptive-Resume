"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";
import {
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  FileCode2,
  Flame,
  Lightbulb,
  MessageSquareText,
  Send,
  ShieldAlert,
  Sparkles,
  Zap,
} from "lucide-react";
import type {
  InterviewChatAction,
  InterviewChatHistoryTurn,
  InterviewChatMode,
  InterviewCoachReply,
  InterviewEvaluation,
  InterviewQaCard,
} from "@/lib/services/interviewChatService";
import { getCachedVaultSnapshot, fetchInterviewChatCached, getCachedInterviewChat } from "@/lib/cache/vaultClientCache";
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
    label: "Mock Griller",
    shortLabel: "Mock Griller",
  },
  active_qa: {
    label: "Active Q&A",
    shortLabel: "Active Q&A",
  },
  system_design: {
    label: "System Design",
    shortLabel: "System Design",
  },
};

function shortTitle(title: string): string {
  return (title || "").split(/\s+[—–-]\s+/)[0].trim();
}

export function SkillsInterviewChat() {
  const [mode, setMode] = useState<InterviewChatMode>("mock_griller");
  const [focusEntryId, setFocusEntryId] = useState<string | null>(null);
  const [selectedJobId, setSelectedJobId] = useState<string>("");
  const [showCustomJd, setShowCustomJd] = useState(false);
  const [customJdText, setCustomJdText] = useState("");
  const [appliedCustomJd, setAppliedCustomJd] = useState("");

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
  const [timeline, setTimeline] = useState<ChatTimelineItem[]>([]);
  const [qaDeck, setQaDeck] = useState<InterviewQaCard[]>([]);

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
  const [mobileControlsOpen, setMobileControlsOpen] = useState(false);
  const [mobileSection, setMobileSection] = useState<"coach" | "deck">("coach");
  const [repoUrlInput, setRepoUrlInput] = useState("");
  const [fetchingRepo, setFetchingRepo] = useState(false);
  const [repoFetchError, setRepoFetchError] = useState<string | null>(null);
  const [contextNotesByKey, setContextNotesByKey] = useState<Record<string, string>>({});
  const [draftContextNote, setDraftContextNote] = useState("");

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const userInteractedRef = useRef(false);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

  const activeContextKey = focusEntryId || "__global__";
  const activeAttachedContext = contextNotesByKey[activeContextKey] || contextNotesByKey["__global__"] || "";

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
    [appliedCustomJd, buildHistoryPayload, contextNotesByKey, focusEntryId, mode, selectedJobId]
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

  // Fast bootstrap: hydrate immediately from client cache, then upgrade with live Groq/AI reasoning
  useEffect(() => {
    const controller = new AbortController();
    let cancelled = false;

    const applyInitialChatPayload = (payload: any) => {
      if (Array.isArray(payload?.focusOptions)) {
        setFocusOptions(payload.focusOptions);
      }
      if (Array.isArray(payload?.jobs)) {
        setJobOptions(payload.jobs);
      }

      const initialReply = payload?.initialReply as InterviewCoachReply | undefined;
      if (initialReply && !userInteractedRef.current) {
        const initialItem: ChatTimelineItem = {
          id: `coach_init_${Date.now()}`,
          role: "assistant",
          content: `${initialReply.message}\n\nQuestion: ${initialReply.nextQuestion.question}`,
          reply: initialReply,
          timestamp: new Date().toISOString(),
        };
        setTimeline((prev) => (prev.length > 0 ? prev : [initialItem]));
        const nextDeck = initialReply.qaDeck;
        if (nextDeck && nextDeck.length > 0) {
          setQaDeck((prev) => (prev.length > 0 ? prev : nextDeck));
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
        const payload = await fetchInterviewChatCached<any>({ signal: controller.signal });
        if (cancelled) return;

        const appliedReply = applyInitialChatPayload(payload);
        if (!appliedReply && timeline.length === 0) {
          setBootstrapping(false);
        }

        // Proactively upgrade opening kickoff with live Groq/AI reasoning if user hasn't started typing yet
        if ((payload?.focusOptions || []).length > 0 && !userInteractedRef.current) {
          setAiUpgrading(true);
          try {
            const aiReply = await requestCoachTurn({
              action: "kickoff",
              nextMode: "mock_griller",
              nextFocusEntryId: null,
              nextJobId: "",
              nextCustomJd: "",
              nextAttachedContext: "",
              baseTimeline: [],
            }).catch(() => null);
            if (
              !cancelled &&
              aiReply &&
              aiReply.source === "ai_grounded" &&
              !userInteractedRef.current
            ) {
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
            }
          } catch {
            // Silent fallback: deterministic opening is already live!
          } finally {
            if (!cancelled) setAiUpgrading(false);
          }
        }
      } catch (err: any) {
        if (!cancelled && err?.name !== "AbortError") {
          setError(err?.message || "Could not load your Career Vault for interview chat.");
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

  const triggerActiveKickoff = async (overrides?: {
    nextMode?: InterviewChatMode;
    nextFocusEntryId?: string | null;
    nextJobId?: string;
    nextCustomJd?: string;
    nextAttachedContext?: string;
  }) => {
    userInteractedRef.current = true;
    setError(null);
    setThinking(true);
    try {
      const reply = await requestCoachTurn({
        action: "kickoff",
        nextMode: overrides?.nextMode,
        nextFocusEntryId: overrides?.nextFocusEntryId,
        nextJobId: overrides?.nextJobId,
        nextCustomJd: overrides?.nextCustomJd,
        nextAttachedContext: overrides?.nextAttachedContext,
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
      }
    } catch (err: any) {
      setError(err?.message || "Could not switch interview focus.");
    } finally {
      setThinking(false);
    }
  };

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
          ? "Give me a hint grounded in my Vault."
          : "Hit me with a fresh interview question.");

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
        "Give me a hint from my Vault",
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

  const activeProviderLabel =
    aiUpgrading
      ? "Upgrading opener with AI..."
      : latestReply?.providerLabel || "Active Vault Coach";

  const selectedFocusLabel = focusEntryId
    ? shortTitle(focusOptions.find((f) => f.id === focusEntryId)?.title || "Selected Focus")
    : "All Experience";

  return (
    <div className="md:-mt-4 space-y-2.5">
      {/* Mobile Quick Guide + Practice vs Q&A Deck Switcher (< 768px) */}
      <div className="md:hidden space-y-2">
        <div className="panel px-3 py-2 flex items-center justify-between gap-2 bg-paper">
          <div className="min-w-0">
            <p className="text-[12px] font-bold text-ink leading-tight">
              {MODE_META[mode].label} · {selectedFocusLabel}
            </p>
            <p className="text-[11px] text-graphite truncate mt-0.5">
              Read a question below, type your answer, get instant feedback.
            </p>
          </div>
          <button
            type="button"
            onClick={() => setMobileControlsOpen((v) => !v)}
            className="shrink-0 inline-flex items-center gap-1 rounded border border-rule bg-white px-2.5 py-1.5 text-[11px] font-semibold text-ink"
          >
            {mobileControlsOpen ? "Done" : "Change Mode / Role"}
            <ChevronDown className={`h-3.5 w-3.5 transition-transform ${mobileControlsOpen ? "rotate-180" : ""}`} />
          </button>
        </div>

        <div className="grid grid-cols-2 gap-1.5 rounded border border-rule bg-paper-alt p-1">
          <button
            type="button"
            onClick={() => setMobileSection("coach")}
            className={`rounded py-1.5 text-[12px] font-bold transition ${
              mobileSection === "coach"
                ? "bg-[#10241c] text-[#eee9df]"
                : "text-graphite"
            }`}
          >
            Practice Coach
          </button>
          <button
            type="button"
            onClick={() => setMobileSection("deck")}
            className={`rounded py-1.5 text-[12px] font-bold transition ${
              mobileSection === "deck"
                ? "bg-[#10241c] text-[#eee9df]"
                : "text-graphite"
            }`}
          >
            Q&amp;A Cards ({qaDeck.length})
          </button>
        </div>
      </div>

      {/* Control Bar: always visible on desktop, expandable on mobile */}
      <section className={`panel px-3.5 py-2 ${mobileControlsOpen ? "block" : "hidden md:block"}`}>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="hidden md:flex flex-wrap items-center gap-2 min-w-0">
            <span className="inline-flex items-center gap-1 rounded-sm bg-[#10241c] px-2 py-0.5 font-mono text-[10px] font-bold tracking-[0.12em] text-[#e6f45c] uppercase shrink-0">
              <Flame className="h-3 w-3" />
              Chat w/ Skills
            </span>
            <span className="inline-flex items-center gap-1.5 rounded-sm border border-rule bg-paper-alt px-2 py-0.5 font-mono text-[10.5px] font-medium text-ink truncate max-w-[240px]">
              {aiUpgrading && <InlineSpinner className="h-3 w-3" />}
              <BrainCircuit className="h-3 w-3 shrink-0 text-ink" />
              <span className="truncate">{activeProviderLabel}</span>
            </span>
          </div>

          <div className="flex flex-wrap items-center gap-1.5 w-full md:w-auto">
            <div className="inline-flex rounded-sm border border-rule bg-paper-alt p-0.5 w-full sm:w-auto justify-between">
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
                      triggerActiveKickoff({ nextMode: mKey });
                    }}
                    className={`flex-1 sm:flex-none rounded-sm px-2.5 py-1 text-[11px] font-bold transition whitespace-nowrap ${
                      isSelected ? "bg-ink text-[#e6f45c]" : "text-graphite hover:text-ink"
                    }`}
                  >
                    {meta.shortLabel}
                  </button>
                );
              })}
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
                setSelectedJobId(val);
                triggerActiveKickoff({ nextJobId: val, nextCustomJd: "" });
              }}
              className="w-full sm:w-auto rounded-sm border border-rule bg-white px-2 py-1 text-[11px] font-medium text-ink focus:border-ink focus:outline-none sm:max-w-[185px]"
            >
              <option value="">General Role (Any Field)</option>
              {jobOptions.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title || "Target Role"}
                  {job.company ? ` @ ${job.company}` : ""}
                </option>
              ))}
              {appliedCustomJd && <option value="__custom__">Custom JD (Active)</option>}
            </select>

            <button
              type="button"
              onClick={() => {
                setShowCustomJd((v) => !v);
                setShowContextDrawer(false);
              }}
              className={`rounded-sm border px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${appliedCustomJd
                ? "border-ink bg-[#e6f45c] text-ink"
                : "border-rule bg-paper-alt text-ink hover:border-ink"
                }`}
            >
              {showCustomJd ? "Close JD" : appliedCustomJd ? "JD Attached" : "+ Paste JD"}
            </button>

            <button
              type="button"
              onClick={() => {
                setShowContextDrawer((v) => !v);
                setShowCustomJd(false);
              }}
              className={`inline-flex items-center gap-1 rounded-sm border px-2 py-1 text-[11px] font-semibold whitespace-nowrap ${activeAttachedContext.trim()
                ? "border-ink bg-[#e6f45c] text-ink"
                : "border-rule bg-paper-alt text-ink hover:border-ink"
                }`}
            >
              <FileCode2 className="h-3 w-3" />
              {showContextDrawer
                ? "Close Code/README"
                : activeAttachedContext.trim()
                  ? "README Loaded"
                  : "+ Code / README"}
            </button>
          </div>
        </div>

        {/* Single Horizontal Focus Row */}
        <div className="mt-1.5 border-t border-rule pt-1.5 flex items-center gap-1.5 overflow-x-auto">
          <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-graphite shrink-0 mr-0.5">
            Focus:
          </span>
          <button
            type="button"
            onClick={() => {
              setFocusEntryId(null);
              triggerActiveKickoff({ nextFocusEntryId: null });
            }}
            className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${focusEntryId === null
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
                  triggerActiveKickoff({ nextFocusEntryId: opt.id });
                }}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition whitespace-nowrap shrink-0 ${active
                  ? "border-ink bg-[#e6f45c] text-ink"
                  : "border-rule bg-white text-graphite hover:border-ink hover:text-ink"
                  }`}
              >
                <span>
                  {shortTitle(opt.title)}
                  {opt.entryType === "experience" ? " (Exp)" : ""}
                </span>
                {hasSavedNote && <span className="h-1.5 w-1.5 rounded-full bg-green-700" title="README / Notes attached" />}
              </button>
            );
          })}
        </div>

        {showCustomJd && (
          <div className="mt-2 rounded-sm border border-rule bg-paper-alt p-2.5 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold text-graphite">
                Paste JD text or upload a JD PDF:
              </span>
              <JdPdfUploadButton
                compact
                label="Upload JD PDF"
                onExtractedText={(txt) => setCustomJdText(txt)}
              />
            </div>
            <textarea
              rows={2}
              value={customJdText}
              onChange={(e) => setCustomJdText(e.target.value)}
              placeholder="Paste a specific job description here so the coach drills its exact requirements & gaps..."
              className="w-full rounded-sm border border-rule bg-white p-2 text-xs text-ink focus:border-ink focus:outline-none"
            />
            <div className="flex items-center gap-2 justify-end">
              {appliedCustomJd && (
                <button
                  type="button"
                  onClick={() => {
                    setCustomJdText("");
                    setAppliedCustomJd("");
                    setShowCustomJd(false);
                    triggerActiveKickoff({ nextCustomJd: "" });
                  }}
                  className="rounded-sm border border-rule bg-white px-2.5 py-1 text-xs font-semibold text-ink"
                >
                  Clear JD
                </button>
              )}
              <button
                type="button"
                disabled={customJdText.trim().length < 15 || thinking}
                onClick={() => {
                  const clean = customJdText.trim();
                  setAppliedCustomJd(clean);
                  setShowCustomJd(false);
                  setMobileControlsOpen(false);
                  triggerActiveKickoff({ nextCustomJd: clean, nextJobId: "" });
                }}
                className="rounded-sm bg-[#10241c] text-[#f7f4ec] hover:bg-[#193529] font-bold text-xs py-1 px-3 disabled:opacity-50"
              >
                Apply Role &amp; Drill
              </button>
            </div>
          </div>
        )}

        {showContextDrawer && (
          <div className="mt-2 rounded-sm border border-rule bg-paper-alt p-3 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="font-mono text-[10.5px] font-bold uppercase tracking-wider text-ink">
                Attach Project Code / README / Architecture Notes
              </span>
              <span className="text-[11px] text-graphite">
                So the coach drills how your project actually works under the hood (not just resume bullets).
              </span>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="text"
                value={repoUrlInput}
                onChange={(e) => setRepoUrlInput(e.target.value)}
                placeholder="GitHub repo URL or owner/repo (e.g. https://github.com/user/ideos)"
                className="flex-1 rounded-sm border border-rule bg-white px-2.5 py-1.5 text-xs text-ink focus:border-ink focus:outline-none"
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

            {repoFetchError && (
              <p className="text-[11px] font-semibold text-red-800">{repoFetchError}</p>
            )}

            <textarea
              rows={3}
              value={draftContextNote}
              onChange={(e) => setDraftContextNote(e.target.value)}
              placeholder="Or paste README sections, database schema, API routes, locking/caching choices, or implementation notes here..."
              className="w-full rounded-sm border border-rule bg-white p-2 text-xs text-ink focus:border-ink focus:outline-none"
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
                    triggerActiveKickoff({ nextAttachedContext: "" });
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
                  triggerActiveKickoff({ nextAttachedContext: clean });
                }}
                className="rounded-sm bg-[#10241c] text-[#f7f4ec] hover:bg-[#193529] font-bold text-xs py-1 px-3 disabled:opacity-50"
              >
                Save &amp; Grill Deeper
              </button>
            </div>
          </div>
        )}
      </section>

      {error && (
        <div className="rounded-sm border border-red-700/30 bg-red-50 px-3 py-1.5 text-xs font-semibold text-red-900 flex items-center justify-between gap-3">
          <span>{error}</span>
          <Link href="/bank" className="underline">
            Check Career Vault
          </Link>
        </div>
      )}

      {/* Viewport-Locked 2-Column Arena: header + scrollable messages + pinned input always visible */}
      <div className="grid grid-cols-1 gap-3.5 lg:grid-cols-12 items-stretch">
        <section className={`panel lg:col-span-7 xl:col-span-8 flex-col overflow-hidden h-[calc(100dvh-250px)] min-h-[370px] lg:h-[clamp(370px,calc(100vh-205px),680px)] ${mobileSection === "coach" ? "flex" : "hidden lg:flex"}`}>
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
                handleSendMessage("Skip this and ask a tougher interview question.", "next_question")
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
                <p className="text-sm font-semibold text-ink">Ready to drill your Vault.</p>
                <p className="text-xs text-graphite">
                  Add projects in{" "}
                  <Link href="/bank" className="underline font-semibold text-ink">
                    Career Vault
                  </Link>{" "}
                  or click New Question above to begin.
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

                      {/* Answer Critique Block */}
                      {evalData && (
                        <div className="rounded-sm border border-rule bg-paper-alt p-3 space-y-2">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 font-mono text-[10.5px] font-bold ${evalData.scoreOutOf10 >= 8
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
                                Sample Vault-Grounded Framing (1st Person)
                              </div>
                              <p>{evalData.modelAnswer}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Unmistakable Single Question Prompt Box */}
                      {reply?.nextQuestion && (
                        <div className="rounded-sm border-2 border-[#10241c] bg-[#f4f7df] p-3.5 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="inline-flex items-center rounded-sm bg-[#10241c] px-2 py-0.5 font-mono text-[10px] font-bold uppercase tracking-wider text-[#e6f45c] whitespace-nowrap shrink-0">
                              Question to Answer
                            </span>
                            {!activeAttachedContext.trim() && (
                              <span className="font-mono text-[10px] text-graphite truncate">
                                Based on resume bullets ·{" "}
                                <button
                                  type="button"
                                  onClick={() => setShowContextDrawer(true)}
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
                                  "Show me a model answer for this exact question using my Vault.",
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

                      {/* Compact Vault Anchors */}
                      {reply?.talkingPoints && reply.talkingPoints.length > 0 && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1 border-t border-rule">
                          <span className="font-mono text-[9.5px] font-bold uppercase tracking-wider text-graphite mr-0.5">
                            Vault Anchors:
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
                <span>Evaluating your answer against Career Vault evidence &amp; preparing follow-up...</span>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Always-Visible Pinned Composer */}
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
                placeholder="Type your answer to the question above (Enter to send, Shift+Enter for new line)"
                className="flex-1 min-h-[40px] max-h-[84px] resize-none rounded-sm border border-rule bg-[#faf8f1] px-3 py-2 text-[13px] text-ink placeholder:text-graphite/70 focus:border-ink focus:bg-white focus:outline-none"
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

        {/* Right Panel: Compact Readiness + Scrollable Q&A Deck */}
        <aside className={`lg:col-span-5 xl:col-span-4 flex-col gap-2.5 lg:h-[clamp(370px,calc(100vh-205px),680px)] ${mobileSection === "deck" ? "flex" : "hidden lg:flex"}`}>
          {/* Compact Single-Bar Session Readiness */}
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

          {/* High-Probability Q&A Deck */}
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
                Add at least one project or experience in Career Vault to generate Q&amp;A cards.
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
                          className={`rounded-sm px-1.5 py-0.5 font-mono text-[9px] font-bold uppercase ${card.difficulty === "Curveball"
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
                              Model Answer (Grounded in Your Vault)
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
