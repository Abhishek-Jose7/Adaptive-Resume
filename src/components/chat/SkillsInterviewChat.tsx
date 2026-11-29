"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import {
  BrainCircuit,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Compass,
  Flame,
  Lightbulb,
  MessageSquareText,
  Send,
  ShieldAlert,
  Sparkles,
  Target,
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
import { getCachedVaultSnapshot } from "@/lib/cache/vaultClientCache";
import { InlineSpinner, ShimmerBar } from "@/components/ui/LoadingSkeletons";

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
  rawText: string;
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
  { label: string; subtitle: string; badge: string }
> = {
  mock_griller: {
    label: "Mock Griller",
    subtitle: "Active 1-on-1 interview probes + grading + follow-ups",
    badge: "ACTIVE INTERVIEWER",
  },
  active_qa: {
    label: "Active Q&A Study",
    subtitle: "Targeted Vault Q&A drills with hidden sample answers",
    badge: "Q&A COACH",
  },
  system_design: {
    label: "System Deep-Dive",
    subtitle: "Concurrency, locks, RAG failure modes & 10x scaling",
    badge: "ARCHITECTURE",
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

  const chatEndRef = useRef<HTMLDivElement | null>(null);
  const userInteractedRef = useRef(false);
  const composerRef = useRef<HTMLTextAreaElement | null>(null);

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
      userMessage?: string;
      baseTimeline: ChatTimelineItem[];
    }): Promise<InterviewCoachReply | null> => {
      const effectiveMode = params.nextMode ?? mode;
      const effectiveFocus =
        params.nextFocusEntryId !== undefined ? params.nextFocusEntryId : focusEntryId;
      const effectiveJobId = params.nextJobId !== undefined ? params.nextJobId : selectedJobId;
      const effectiveCustomJd =
        params.nextCustomJd !== undefined ? params.nextCustomJd : appliedCustomJd;

      const res = await fetch("/api/v1/interview-chat", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: params.action,
          mode: effectiveMode,
          focusEntryId: effectiveFocus,
          jobId: effectiveCustomJd.trim() ? null : effectiveJobId || null,
          customJdText: effectiveCustomJd.trim() || null,
          userMessage: params.userMessage,
          history: buildHistoryPayload(params.baseTimeline),
        }),
      });
      const payload = await res.json().catch(() => ({}));
      if (!res.ok || !payload?.reply) {
        throw new Error(payload?.error?.message || "Failed to generate interview coach response.");
      }
      return payload.reply as InterviewCoachReply;
    },
    [appliedCustomJd, buildHistoryPayload, focusEntryId, mode, selectedJobId]
  );

  // Fast bootstrap: instant deterministic Q&A deck + opening question, followed by AI upgrade
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const res = await fetch("/api/v1/interview-chat", { method: "GET" });
        const payload = await res.json().catch(() => ({}));
        if (!active) return;

        if (Array.isArray(payload?.focusOptions)) {
          setFocusOptions(payload.focusOptions);
        }
        if (Array.isArray(payload?.jobs)) {
          setJobOptions(payload.jobs);
        }

        const initialReply = payload?.initialReply as InterviewCoachReply | undefined;
        if (initialReply) {
          const initialItem: ChatTimelineItem = {
            id: `coach_init_${Date.now()}`,
            role: "assistant",
            content: `${initialReply.message}\n\nQuestion: ${initialReply.nextQuestion.question}`,
            reply: initialReply,
            timestamp: new Date().toISOString(),
          };
          setTimeline([initialItem]);
          if (initialReply.qaDeck) {
            setQaDeck(initialReply.qaDeck);
          }
          setBootstrapping(false);

          // Proactively upgrade opening kickoff with live Groq/AI reasoning if user hasn't started typing yet
          if ((payload?.focusOptions || []).length > 0) {
            setAiUpgrading(true);
            try {
              const aiRes = await fetch("/api/v1/interview-chat", {
                method: "POST",
                headers: { "Content-Type": "application/json" },
                body: JSON.stringify({
                  action: "kickoff",
                  mode: "mock_griller",
                }),
              });
              const aiPayload = await aiRes.json().catch(() => ({}));
              const aiReply = aiPayload?.reply as InterviewCoachReply | undefined;
              if (
                active &&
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
              if (active) setAiUpgrading(false);
            }
          }
          return;
        }
      } catch (err: any) {
        if (active) {
          setError(err?.message || "Could not load your Career Vault for interview chat.");
        }
      } finally {
        if (active) setBootstrapping(false);
      }
    })();

    return () => {
      active = false;
    };
  }, []);

  const triggerActiveKickoff = async (overrides?: {
    nextMode?: InterviewChatMode;
    nextFocusEntryId?: string | null;
    nextJobId?: string;
    nextCustomJd?: string;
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
    composerRef.current?.focus();
  };

  const activeProviderLabel =
    aiUpgrading
      ? "Upgrading opener with Groq AI..."
      : latestReply?.providerLabel || "Active Vault Coach";

  return (
    <div className="space-y-5">
      {/* Header & Proactive Mode Switcher */}
      <section className="panel p-5 sm:p-6">
        <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
          <div>
            <div className="flex flex-wrap items-center gap-2 mb-2">
              <span className="inline-flex items-center gap-1.5 rounded-sm bg-[#10241c] px-2.5 py-1 font-mono text-[10px] font-bold tracking-[0.14em] text-[#e6f45c] uppercase">
                <Flame className="h-3 w-3" />
                Chat w/ Skills · Active Coach
              </span>
              <span className="inline-flex items-center gap-1.5 rounded-sm border border-rule bg-paper-alt px-2.5 py-1 font-mono text-[11px] font-medium text-ink">
                {aiUpgrading && <InlineSpinner className="h-3 w-3" />}
                <BrainCircuit className="h-3.5 w-3.5 text-ink" />
                {activeProviderLabel}
              </span>
            </div>
            <h2 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-ink">
              Interview Prep Grounded in Your Real Work
            </h2>
            <p className="mt-1 text-sm text-graphite max-w-2xl">
              An active interviewer &amp; Q&amp;A partner trained on your Career Vault projects,
              skills, and metrics—probing weak spots, grading your answers, and prepping follow-ups.
            </p>
          </div>

          <div className="flex flex-wrap gap-2">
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
                  className={`rounded-sm border px-3 py-2 text-left transition ${
                    isSelected
                      ? "border-ink bg-ink text-white"
                      : "border-rule bg-paper-alt text-ink hover:border-ink"
                  }`}
                >
                  <div className="font-mono text-[10px] font-bold tracking-wider uppercase opacity-80">
                    {meta.badge}
                  </div>
                  <div className="text-xs font-bold mt-0.5">{meta.label}</div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Vault Project/Experience Focus Chips & Target JD Context */}
        <div className="mt-5 border-t border-rule pt-4 space-y-3">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-graphite mr-1">
              Drill Focus:
            </span>
            <button
              type="button"
              onClick={() => {
                setFocusEntryId(null);
                triggerActiveKickoff({ nextFocusEntryId: null });
              }}
              className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                focusEntryId === null
                  ? "border-ink bg-[#e6f45c] text-ink"
                  : "border-rule bg-white text-graphite hover:border-ink hover:text-ink"
              }`}
            >
              All Projects &amp; Skills
            </button>
            {focusOptions.map((opt) => {
              const active = focusEntryId === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => {
                    setFocusEntryId(opt.id);
                    triggerActiveKickoff({ nextFocusEntryId: opt.id });
                  }}
                  className={`rounded-full border px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? "border-ink bg-[#e6f45c] text-ink"
                      : "border-rule bg-white text-graphite hover:border-ink hover:text-ink"
                  }`}
                >
                  {shortTitle(opt.title)}
                  {opt.entryType === "experience" ? " (Exp)" : ""}
                </button>
              );
            })}
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <span className="inline-flex items-center gap-1 font-mono text-[11px] font-bold uppercase tracking-wider text-graphite">
              <Target className="h-3.5 w-3.5" />
              Role Context:
            </span>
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
              className="rounded-sm border border-rule bg-white px-2.5 py-1.5 text-xs font-medium text-ink focus:border-ink focus:outline-none"
            >
              <option value="">General SWE / AI Engineering Interview</option>
              {jobOptions.map((job) => (
                <option key={job.id} value={job.id}>
                  {job.title || "Target Role"}
                  {job.company ? ` @ ${job.company}` : ""}
                </option>
              ))}
              {appliedCustomJd && <option value="__custom__">Custom Pasted JD (Active)</option>}
            </select>

            <button
              type="button"
              onClick={() => setShowCustomJd((v) => !v)}
              className="rounded-sm border border-rule bg-paper-alt px-2.5 py-1.5 text-xs font-semibold text-ink hover:border-ink"
            >
              {showCustomJd ? "Hide JD Box" : "Paste Custom JD"}
            </button>
          </div>

          {showCustomJd && (
            <div className="rounded-sm border border-rule bg-paper-alt p-3 space-y-2">
              <textarea
                rows={3}
                value={customJdText}
                onChange={(e) => setCustomJdText(e.target.value)}
                placeholder="Paste a specific job description here so the coach drills its exact requirements & gaps..."
                className="w-full rounded-sm border border-rule bg-white p-2.5 text-xs text-ink focus:border-ink focus:outline-none"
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
                    className="rounded-sm border border-rule bg-white px-3 py-1.5 text-xs font-semibold text-ink"
                  >
                    Clear Custom JD
                  </button>
                )}
                <button
                  type="button"
                  disabled={customJdText.trim().length < 15 || thinking}
                  onClick={() => {
                    const clean = customJdText.trim();
                    setAppliedCustomJd(clean);
                    setShowCustomJd(false);
                    triggerActiveKickoff({ nextCustomJd: clean, nextJobId: "" });
                  }}
                  className="rounded-sm bg-[#10241c] text-[#f7f4ec] hover:bg-[#193529] font-bold text-xs py-1.5 px-3 disabled:opacity-50"
                >
                  Apply Role &amp; Start Grilling
                </button>
              </div>
            </div>
          )}
        </div>
      </section>

      {error && (
        <div className="rounded-sm border border-red-700/30 bg-red-50 px-4 py-3 text-xs font-semibold text-red-900 flex items-center justify-between gap-3">
          <span>{error}</span>
          <Link href="/bank" className="underline">
            Check Career Vault
          </Link>
        </div>
      )}

      {/* Main 2-Column Arena */}
      <div className="grid grid-cols-1 gap-5 lg:grid-cols-12 items-start">
        {/* Chat Column */}
        <section className="panel lg:col-span-7 xl:col-span-8 flex flex-col overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule bg-paper-alt px-5 py-3">
            <div className="flex items-center gap-2">
              <MessageSquareText className="h-4 w-4 text-ink" />
              <span className="font-mono text-xs font-bold uppercase tracking-wider text-ink">
                {latestReply?.headline || "Interactive Interview Session"}
              </span>
            </div>
            <button
              type="button"
              disabled={thinking || bootstrapping}
              onClick={() => handleSendMessage("Skip this and ask a tougher interview question.", "next_question")}
              className="inline-flex items-center gap-1.5 rounded-sm border border-rule bg-white px-2.5 py-1 text-xs font-semibold text-ink hover:border-ink disabled:opacity-50"
            >
              <Zap className="h-3.5 w-3.5" />
              New Question
            </button>
          </div>

          <div className="p-4 sm:p-5 space-y-5 max-h-[650px] overflow-y-auto bg-[#faf8f1]">
            {bootstrapping ? (
              <div className="space-y-4">
                <ShimmerBar className="h-5 w-48" />
                <ShimmerBar className="h-24 w-full" />
                <ShimmerBar className="h-28 w-full" />
              </div>
            ) : timeline.length === 0 ? (
              <div className="rounded-sm border border-rule bg-white p-6 text-center space-y-2">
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
                      <div className="max-w-[85%] rounded-sm bg-[#10241c] px-4 py-3 text-sm text-[#f7f4ec] leading-relaxed shadow-sm">
                        <div className="font-mono text-[10px] uppercase tracking-wider text-[#e6f45c] mb-1">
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
                  <div key={item.id} className="space-y-3">
                    <div className="rounded-sm border border-rule bg-white p-4 sm:p-5 space-y-3.5 shadow-sm">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="inline-flex items-center gap-1.5 font-mono text-[10px] font-bold uppercase tracking-wider text-ink">
                          <Sparkles className="h-3.5 w-3.5 text-ink" />
                          {reply?.providerLabel || "Interview Coach"}
                        </span>
                        {reply?.nextQuestion?.topic && (
                          <span className="rounded-full bg-paper-alt border border-rule px-2.5 py-0.5 font-mono text-[10px] font-bold text-ink">
                            Topic: {reply.nextQuestion.topic}
                          </span>
                        )}
                      </div>

                      <p className="text-sm text-ink leading-relaxed">{reply?.message || item.content}</p>

                      {/* Answer Critique Block */}
                      {evalData && (
                        <div className="rounded-sm border border-rule bg-paper-alt p-3.5 space-y-2.5">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center gap-1.5 rounded-sm px-2 py-0.5 font-mono text-[11px] font-bold ${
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
                              className="inline-flex items-center gap-1 text-xs font-bold text-ink underline"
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
                            <div className="mt-2 rounded-sm border border-rule bg-white p-3 text-xs text-ink leading-relaxed">
                              <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-graphite mb-1">
                                Sample Vault-Grounded Framing (1st Person)
                              </div>
                              <p>{evalData.modelAnswer}</p>
                            </div>
                          )}
                        </div>
                      )}

                      {/* Active Interview Question Card */}
                      {reply?.nextQuestion && (
                        <div className="rounded-sm border-l-4 border-[#10241c] bg-[#f4f7df] p-3.5 sm:p-4 space-y-2">
                          <div className="flex items-center justify-between gap-2">
                            <span className="font-mono text-[10px] font-bold uppercase tracking-[0.14em] text-ink">
                              Active Interview Question
                            </span>
                            <span className="font-mono text-[10px] text-graphite">
                              {reply.nextQuestion.whyAsked}
                            </span>
                          </div>
                          <p className="text-[14.5px] font-semibold text-ink leading-snug">
                            {reply.nextQuestion.question}
                          </p>

                          <div className="flex flex-wrap items-center gap-2 pt-1">
                            <button
                              type="button"
                              onClick={() =>
                                setRevealedHints((prev) => ({
                                  ...prev,
                                  [item.id]: !hintOpen,
                                }))
                              }
                              className="inline-flex items-center gap-1 rounded-sm border border-ink/20 bg-white px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-ink"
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
                              className="inline-flex items-center gap-1 rounded-sm border border-ink/20 bg-white px-2.5 py-1 text-[11px] font-semibold text-ink hover:border-ink disabled:opacity-50"
                            >
                              Show Model Answer
                            </button>
                          </div>

                          {hintOpen && (
                            <p className="rounded-sm bg-white/80 px-3 py-2 text-xs text-ink leading-relaxed border border-ink/10">
                              <strong>Cue:</strong> {reply.nextQuestion.hint}
                            </p>
                          )}
                        </div>
                      )}

                      {/* Anchor Talking Points from Vault */}
                      {reply?.talkingPoints && reply.talkingPoints.length > 0 && (
                        <div className="border-t border-rule pt-2.5">
                          <div className="font-mono text-[10px] font-bold uppercase tracking-wider text-graphite mb-1.5">
                            Verified Vault Anchors
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {reply.talkingPoints.slice(0, 3).map((tp, idx) => (
                              <span
                                key={idx}
                                className="rounded-sm border border-rule bg-paper-alt px-2 py-1 text-[11px] text-ink"
                              >
                                {tp}
                              </span>
                            ))}
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                );
              })
            )}

            {thinking && (
              <div className="flex items-center gap-2.5 rounded-sm border border-rule bg-white px-4 py-3 text-xs font-semibold text-ink">
                <InlineSpinner className="h-3.5 w-3.5" />
                <span>Evaluating your answer against Career Vault evidence &amp; preparing follow-up...</span>
              </div>
            )}

            <div ref={chatEndRef} />
          </div>

          {/* Quick Follow-Up Actions & Composer */}
          <div className="border-t border-rule bg-white p-4 space-y-3">
            {latestReply?.suggestedReplies && latestReply.suggestedReplies.length > 0 && (
              <div className="flex flex-wrap gap-1.5">
                {latestReply.suggestedReplies.map((chip) => (
                  <button
                    key={chip}
                    type="button"
                    disabled={thinking || bootstrapping}
                    onClick={() => handleSendMessage(chip, "message")}
                    className="rounded-full border border-rule bg-paper-alt px-3 py-1 text-[11px] font-semibold text-ink hover:border-ink disabled:opacity-50"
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
              className="flex flex-col sm:flex-row gap-2.5 items-stretch sm:items-end"
            >
              <textarea
                ref={composerRef}
                rows={2}
                value={inputText}
                onChange={(e) => setInputText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter" && !e.shiftKey) {
                    e.preventDefault();
                    handleSendMessage();
                  }
                }}
                placeholder="Type your interview answer as you'd speak it (or ask 'how should I explain X?') — Enter to send"
                className="flex-1 resize-none rounded-sm border border-rule bg-[#faf8f1] px-3.5 py-2.5 text-sm text-ink placeholder:text-graphite/70 focus:border-ink focus:bg-white focus:outline-none"
              />
              <button
                type="submit"
                disabled={thinking || bootstrapping || inputText.trim().length === 0}
                className="rounded-sm bg-[#10241c] text-[#f7f4ec] hover:bg-[#193529] inline-flex items-center justify-center gap-2 px-4 py-3 text-xs font-bold disabled:opacity-50"
              >
                {thinking ? <InlineSpinner className="h-3.5 w-3.5" /> : <Send className="h-3.5 w-3.5" />}
                <span>{thinking ? "Reviewing..." : "Answer"}</span>
              </button>
            </form>
          </div>
        </section>

        {/* Right Panel: Session Readiness & Proactive Q&A Deck */}
        <aside className="lg:col-span-5 xl:col-span-4 space-y-4">
          {/* Session Pulse */}
          <div className="panel p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="font-mono text-[11px] font-bold uppercase tracking-wider text-ink">
                Session Readiness
              </span>
              <Compass className="h-4 w-4 text-graphite" />
            </div>
            <div className="grid grid-cols-3 gap-2 text-center">
              <div className="rounded-sm border border-rule bg-paper-alt p-2.5">
                <div className="text-lg font-bold text-ink">{sessionStats.answeredCount}</div>
                <div className="font-mono text-[10px] text-graphite uppercase">Practiced</div>
              </div>
              <div className="rounded-sm border border-rule bg-paper-alt p-2.5">
                <div className="text-lg font-bold text-ink">
                  {sessionStats.avgScore ? `${sessionStats.avgScore}/10` : "—"}
                </div>
                <div className="font-mono text-[10px] text-graphite uppercase">Avg Score</div>
              </div>
              <div className="rounded-sm border border-rule bg-paper-alt p-2.5">
                <div className="text-lg font-bold text-ink">{qaDeck.length}</div>
                <div className="font-mono text-[10px] text-graphite uppercase">Prepared Q&amp;As</div>
              </div>
            </div>
          </div>

          {/* Active Q&A Prep Deck */}
          <div className="panel p-4 sm:p-5 space-y-3">
            <div className="flex items-center justify-between border-b border-rule pb-2.5">
              <div>
                <h3 className="text-sm font-bold text-ink">High-Probability Q&amp;A Deck</h3>
                <p className="text-[11px] text-graphite">
                  Generated from your Career Vault bullets, metrics &amp; unbacked skill tags
                </p>
              </div>
            </div>

            {bootstrapping ? (
              <div className="space-y-3">
                <ShimmerBar className="h-24 w-full" />
                <ShimmerBar className="h-24 w-full" />
                <ShimmerBar className="h-24 w-full" />
              </div>
            ) : qaDeck.length === 0 ? (
              <p className="text-xs text-graphite py-4">
                Add at least one project or experience in Career Vault to generate Q&amp;A cards.
              </p>
            ) : (
              <div className="space-y-3 max-h-[600px] overflow-y-auto pr-1">
                {qaDeck.map((card) => {
                  const isOpen = !!revealedDeckIds[card.id];
                  return (
                    <div
                      key={card.id}
                      className="rounded-sm border border-rule bg-paper-alt p-3.5 space-y-2"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-1.5">
                        <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-ink">
                          {card.category}
                        </span>
                        <span
                          className={`rounded-sm px-1.5 py-0.5 font-mono text-[9.5px] font-bold uppercase ${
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
                          className="rounded-sm bg-ink px-2.5 py-1 font-mono text-[10px] font-bold text-[#e6f45c] hover:opacity-90"
                        >
                          Practice Live
                        </button>
                      </div>

                      {isOpen && (
                        <div className="mt-2 space-y-2 rounded-sm border border-rule bg-white p-3 text-xs text-ink leading-relaxed">
                          <div>
                            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-graphite block mb-0.5">
                              Why Interviewers Ask This
                            </span>
                            <p className="text-[11.5px] text-graphite">{card.whyInterviewerAsks}</p>
                          </div>
                          <div>
                            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-graphite block mb-0.5">
                              Model Answer (Grounded in Your Vault)
                            </span>
                            <p>{card.sampleAnswer}</p>
                          </div>
                          <div className="border-t border-rule pt-1.5">
                            <span className="font-mono text-[10px] font-bold uppercase tracking-wider text-amber-800 block mb-0.5">
                              Likely Follow-Up Trap
                            </span>
                            <p className="text-[11.5px] text-ink">{card.followUpProbe}</p>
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
