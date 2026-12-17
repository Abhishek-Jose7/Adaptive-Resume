"use client";

import React, { useMemo, useState } from "react";
import {
  ShieldCheck,
  Sparkles,
  CheckCircle2,
  HelpCircle,
  X,
  Layers,
  FlaskConical,
  AlertTriangle,
  MessageSquarePlus,
  ChevronLeft,
  ChevronRight,
} from "lucide-react";
import type { AchievementBullet, BankEntry, QuantificationQuestion } from "@/types/bank";
import {
  EvidenceGapEngine,
  type AdaptiveFollowUpResult,
  type EvidenceGapCategory,
  type TargetedEvidenceQuestion,
} from "@/lib/intelligence/evidenceGapEngine";
import {
  ClaimDefensibilityEngine,
  type ClaimArchetype,
  type DefenseDimensionKey,
} from "@/lib/intelligence/claimDefensibilityEngine";
import {
  assessProjectEvaluationEvidence,
  extractEvaluationEvidenceFromFacts,
  type ProjectEvaluationEvidence,
} from "@/lib/intelligence/evaluationEvidence";
import type { EvidenceResponseMode, EvidenceSourceClassification } from "@/lib/intelligence/evidenceProvenance";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";

interface EvidenceDefenseModalProps {
  isOpen: boolean;
  onClose: () => void;
  entry: BankEntry;
  allEntries?: BankEntry[];
  focusBullet?: AchievementBullet | null;
  initialTab?: "gaps" | "evaluation" | "defense";
  initialQuestionId?: string;
  savedInterviews?: QuantificationQuestion[];
  existingEvaluation?: ProjectEvaluationEvidence | null;
  onSaved?: () => void;
}

const CATEGORY_LABELS: Record<EvidenceGapCategory, string> = {
  architecture_design: "Architecture & Design",
  algorithms: "Algorithms & Mechanisms",
  database_architecture: "Database & Caching",
  api_integration: "API Contracts & Integrations",
  concurrency_consistency: "Concurrency & Consistency",
  performance_characteristics: "Performance & Scalability",
  testing_evaluation: "Testing & Evaluation",
  retrieval_evaluation: "Retrieval & RAG Eval",
  failure_handling: "Failure Handling & Reliability",
  deployment_ops: "Deployment & Ops Constraints",
  scale_operational_constraints: "Scale & Operational Constraints",
};

const ARCHETYPE_LABELS: Record<ClaimArchetype, string> = {
  architecture_systems: "Systems Architecture",
  optimization_performance: "Performance & Concurrency",
  ai_ml_retrieval: "AI / ML Retrieval",
  implementation_feature: "Feature Implementation",
  coordination_leadership: "Coordination & Leadership",
};

const DEFENSE_CRITERIA_LABELS: Record<DefenseDimensionKey, string> = {
  why_approach: "Why approach chosen",
  alternatives: "Alternatives considered",
  problem_solved: "Problem / constraint solved",
  testing_verification: "Testing & verification",
  source_evidence: "Source provenance",
};

const RESPONSE_MODES: Array<{ id: EvidenceResponseMode; label: string; hint: string }> = [
  { id: "detailed", label: "Detailed answer", hint: "Full implementation & tradeoff context" },
  { id: "short", label: "Short answer", hint: "Concise note (may trigger 1 follow-up)" },
  { id: "unknown", label: "Unknown / Not measured", hint: "Recorded honestly; never fabricated" },
  { id: "not_applicable", label: "Not applicable", hint: "Skip permanently for this entry" },
  { id: "skip", label: "Skip for now", hint: "Save for a later session" },
];

const SOURCE_CLASSIFICATION_LABELS: Record<EvidenceSourceClassification, string> = {
  user_confirmed_implementation: "User-confirmed implementation",
  user_reported_measurement: "User-reported measurement",
  automatically_extracted: "Automatically extracted",
  inferred_information: "Inferred (excluded from resume)",
  unverified_claim: "Deferred / unverified",
};

const DEFENSE_FACT_LABELS: Array<{
  key: string;
  label: string;
  factType: "architecture_decision" | "test_evidence" | "defense_context";
  placeholder: string;
}> = [
  {
    key: "approach_rationale",
    label: "Why approach was selected",
    factType: "architecture_decision",
    placeholder: "e.g., Chose SQLite WAL mode + connection guards to avoid external DB latency on local dev CLI.",
  },
  {
    key: "alternatives_considered",
    label: "Alternatives considered & rejected",
    factType: "defense_context",
    placeholder: "e.g., Evaluated flat JSON files (risked partial writes on crash) vs Redis (required background daemon).",
  },
  {
    key: "problem_solved",
    label: "Technical problem / constraint solved",
    factType: "defense_context",
    placeholder: "e.g., Prevented overlapping council registrations overwriting team roster rows during burst traffic.",
  },
  {
    key: "test_evidence",
    label: "How it was tested / verified",
    factType: "test_evidence",
    placeholder: "e.g., Validated MCP initialization, tool discovery, and stdio error paths across 13 IDE configurations.",
  },
];

export function EvidenceDefenseModal({
  isOpen,
  onClose,
  entry,
  allEntries,
  focusBullet,
  initialTab = "gaps",
  initialQuestionId,
  savedInterviews = [],
  existingEvaluation,
  onSaved,
}: EvidenceDefenseModalProps) {
  const [tab, setTab] = useState<"gaps" | "evaluation" | "defense">(initialTab);
  const [submitting, setSubmitting] = useState(false);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Interactive Question Session state
  const [questionIdx, setQuestionIdx] = useState(0);
  const [responseMode, setResponseMode] = useState<EvidenceResponseMode>("detailed");
  const [answerText, setAnswerText] = useState("");
  const [metricValue, setMetricValue] = useState("");
  const [metricUnit, setMetricUnit] = useState("");
  const [appendAsBullet, setAppendAsBullet] = useState(false);
  const [followUpState, setFollowUpState] = useState<{
    question: TargetedEvidenceQuestion;
    initialAnswer: string;
    initialMode: EvidenceResponseMode;
    classification: EvidenceSourceClassification;
    followUp: AdaptiveFollowUpResult;
  } | null>(null);
  const [followUpResponse, setFollowUpResponse] = useState("");

  // Testing & Evaluation state
  const resolvedEval = useMemo(
    () =>
      existingEvaluation ??
      extractEvaluationEvidenceFromFacts([
        ...(entry.facts || []),
        ...(entry.bullets || []).flatMap((b) => b.facts || []),
      ]),
    [entry, existingEvaluation]
  );

  const [evalMethodology, setEvalMethodology] = useState(resolvedEval?.testMethodology || "");
  const [evalTestCasesText, setEvalTestCasesText] = useState((resolvedEval?.testCases || []).join("\n"));
  const [evalDatasetSize, setEvalDatasetSize] = useState(resolvedEval?.datasetSize || "");
  const [evalBenchmarkConditions, setEvalBenchmarkConditions] = useState(resolvedEval?.benchmarkConditions || "");
  const [evalBaselineComparison, setEvalBaselineComparison] = useState(resolvedEval?.baselineComparison || "");
  const [evalMetrics, setEvalMetrics] = useState(resolvedEval?.evaluationMetrics || "");
  const [evalFailuresText, setEvalFailuresText] = useState((resolvedEval?.observedFailures || []).join("\n"));
  const [evalLimitations, setEvalLimitations] = useState(resolvedEval?.limitations || "");
  const [evalIsProd, setEvalIsProd] = useState(Boolean(resolvedEval?.isProductionDeployment));

  // Claim Defensibility state
  const [activeBulletId, setActiveBulletId] = useState<string | null>(focusBullet?.id || null);
  const [selectedFactDefKey, setSelectedFactDefKey] = useState<string>("approach_rationale");
  const [defenseAnswerText, setDefenseAnswerText] = useState("");

  const auditReport = useMemo(
    () =>
      EvidenceGapEngine.auditEntry(entry, 4, {
        allEntries: allEntries || [entry],
        savedInterviews,
        evaluationEvidence: resolvedEval,
      }),
    [entry, allEntries, savedInterviews, resolvedEval]
  );

  const evalAssessment = useMemo(
    () => assessProjectEvaluationEvidence(resolvedEval, entry),
    [resolvedEval, entry]
  );

  const defenseBreakdowns = useMemo(
    () => ClaimDefensibilityEngine.reviewVaultEntry(entry, allEntries || [entry]),
    [entry, allEntries]
  );

  if (!isOpen) return null;

  const questions = auditReport.targetedQuestions;
  const requestedIdx = initialQuestionId
    ? questions.findIndex((q) => q.id === initialQuestionId)
    : -1;
  const safeQuestionIdx =
    questions.length === 0
      ? 0
      : Math.min(questionIdx === 0 && requestedIdx >= 0 ? requestedIdx : questionIdx, questions.length - 1);
  const activeQuestion = questions[safeQuestionIdx] || null;

  const resetQuestionTurn = (nextIdx?: number) => {
    setFollowUpState(null);
    setFollowUpResponse("");
    setAnswerText("");
    setMetricValue("");
    setMetricUnit("");
    setAppendAsBullet(false);
    setResponseMode("detailed");
    if (typeof nextIdx === "number") setQuestionIdx(nextIdx);
  };

  async function handleSubmitGapTurn(e: React.FormEvent, q: TargetedEvidenceQuestion) {
    e.preventDefault();
    if ((responseMode === "detailed" || responseMode === "short") && answerText.trim().length < 3) {
      setErrorMessage("Please enter concrete implementation context, or select Unknown / Skip.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const parsedMetric =
        metricValue.trim() !== "" && !Number.isNaN(Number(metricValue)) ? Number(metricValue) : undefined;

      const res = await fetchWithTimeout("/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "answer_gap",
          entryId: entry.id,
          questionId: q.id,
          category: q.category,
          promptQuestion: q.question,
          responseMode,
          answerText: answerText.trim(),
          metricValue: parsedMetric,
          metricUnit: metricUnit.trim() || undefined,
          appendAsNewBullet: appendAsBullet,
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.error) {
        throw new Error(payload?.error?.message || "Failed to record evidence answer.");
      }

      const data = payload as {
        classification: { sourceClassification: EvidenceSourceClassification; verificationStatus: string };
        followUp: AdaptiveFollowUpResult;
      };

      onSaved?.();

      if (data.followUp?.followUpNeeded && data.followUp.followUpQuestion) {
        setFollowUpState({
          question: q,
          initialAnswer: answerText.trim(),
          initialMode: responseMode,
          classification: data.classification.sourceClassification,
          followUp: data.followUp,
        });
        setStatusMessage(
          `${data.followUp.acknowledgedNote} (${SOURCE_CLASSIFICATION_LABELS[data.classification.sourceClassification]})`
        );
      } else {
        setStatusMessage(
          `${data.followUp?.acknowledgedNote || "Evidence recorded."} (${SOURCE_CLASSIFICATION_LABELS[data.classification.sourceClassification]})`
        );
        resetQuestionTurn(Math.min(safeQuestionIdx + 1, Math.max(0, questions.length - 1)));
      }
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to save evidence.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSubmitFollowUp(overrideUnknown = false) {
    if (!followUpState) return;
    const reply = overrideUnknown ? "Unknown / not measured yet." : followUpResponse.trim();
    if (!overrideUnknown && reply.length < 3) {
      setErrorMessage("Enter a concrete follow-up detail or choose 'Mark follow-up unknown'.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);

    try {
      const res = await fetchWithTimeout("/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "answer_gap",
          entryId: entry.id,
          questionId: followUpState.question.id,
          category: followUpState.question.category,
          promptQuestion: followUpState.question.question,
          responseMode: overrideUnknown ? "short" : "detailed",
          answerText: followUpState.initialAnswer,
          followUpQuestionAsked: followUpState.followUp.followUpQuestion || undefined,
          followUpResponse: reply,
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.error) {
        throw new Error(payload?.error?.message || "Failed to save follow-up response.");
      }

      setStatusMessage("Follow-up technical context saved with provenance.");
      resetQuestionTurn(Math.min(safeQuestionIdx + 1, Math.max(0, questions.length - 1)));
      onSaved?.();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to save follow-up.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveEvaluation(e: React.FormEvent) {
    e.preventDefault();
    if (evalMethodology.trim().length < 3) {
      setErrorMessage("Describe how you tested or validated this project (even qualitatively).");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    try {
      const parseLines = (raw: string) =>
        raw
          .split(/\n|;/)
          .map((s) => s.trim())
          .filter((s) => s.length >= 2)
          .slice(0, 20);

      const res = await fetchWithTimeout("/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_evaluation_evidence",
          entryId: entry.id,
          testMethodology: evalMethodology.trim(),
          testCases: parseLines(evalTestCasesText),
          datasetSize: evalDatasetSize.trim() || null,
          benchmarkConditions: evalBenchmarkConditions.trim() || null,
          baselineComparison: evalBaselineComparison.trim() || null,
          evaluationMetrics: evalMetrics.trim() || null,
          observedFailures: parseLines(evalFailuresText),
          limitations: evalLimitations.trim() || null,
          isProductionDeployment: evalIsProd,
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.error) {
        throw new Error(payload?.error?.message || "Failed to save evaluation evidence.");
      }

      setStatusMessage("Structured testing & evaluation evidence saved with source provenance.");
      onSaved?.();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to save evaluation evidence.");
    } finally {
      setSubmitting(false);
    }
  }

  async function handleSaveDefenseNote(e: React.FormEvent) {
    e.preventDefault();
    if (defenseAnswerText.trim().length < 5) {
      setErrorMessage("Please enter a specific technical rationale or test method.");
      return;
    }

    setSubmitting(true);
    setErrorMessage(null);
    setStatusMessage(null);

    const spec = DEFENSE_FACT_LABELS.find((f) => f.key === selectedFactDefKey) || DEFENSE_FACT_LABELS[0];

    try {
      const res = await fetchWithTimeout("/api/v1/bank/evidence-gaps", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          action: "save_defense_note",
          entryId: entry.id,
          bulletId: activeBulletId || undefined,
          factType: spec.factType,
          factKey: spec.key,
          answerText: defenseAnswerText.trim(),
        }),
      });

      const payload = await res.json();
      if (!res.ok || payload?.error) {
        throw new Error(payload?.error?.message || "Failed to save defense note.");
      }

      setDefenseAnswerText("");
      setStatusMessage("Interview defensibility evidence linked to Career Vault.");
      onSaved?.();
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Unable to save defense note.");
    } finally {
      setSubmitting(false);
    }
  }

  const defensibleCount = defenseBreakdowns.filter((b) => b.defensibilityStatus === "defensible").length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/50 backdrop-blur-[2px] p-3 sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="evidence-defense-modal-title"
    >
      <div className="bg-paper border border-rule rounded-xl shadow-xl w-full max-w-3xl max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-4 border-b border-rule flex items-start justify-between gap-4 bg-paper-dark/40">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2 text-xs font-medium text-stamp mb-1">
              <span className="inline-flex items-center gap-1">
                <Layers className="w-3.5 h-3.5" />
                Engineering Evidence Studio
              </span>
              <span className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-stamp-soft text-stamp border border-stamp/25">
                {auditReport.completenessPct}% evidenced
              </span>
            </div>
            <h2 id="evidence-defense-modal-title" className="text-base font-bold text-ink truncate">
              {entry.title}
              {entry.organization ? (
                <span className="font-normal text-graphite"> — {entry.organization}</span>
              ) : null}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 rounded-md text-graphite hover:text-ink hover:bg-paper-dark transition-colors"
            aria-label="Close modal"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="px-5 pt-2 border-b border-rule flex flex-wrap gap-2 bg-paper">
          <button
            type="button"
            onClick={() => setTab("gaps")}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === "gaps"
                ? "border-stamp text-ink"
                : "border-transparent text-graphite hover:text-ink"
            }`}
          >
            <HelpCircle className="w-3.5 h-3.5" />
            Interactive Evidence
            {questions.length > 0 && (
              <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-stamp-soft text-stamp">
                {questions.length}
              </span>
            )}
          </button>

          <button
            type="button"
            onClick={() => setTab("evaluation")}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === "evaluation"
                ? "border-stamp text-ink"
                : "border-transparent text-graphite hover:text-ink"
            }`}
          >
            <FlaskConical className="w-3.5 h-3.5" />
            Testing &amp; Eval
            <span
              className={`w-1.5 h-1.5 rounded-full ${
                evalAssessment.hasEvaluationEvidence ? "bg-emerald-600" : "bg-amber-500"
              }`}
            />
          </button>

          <button
            type="button"
            onClick={() => setTab("defense")}
            className={`px-3 py-2 text-xs font-semibold border-b-2 transition-colors flex items-center gap-1.5 ${
              tab === "defense"
                ? "border-stamp text-ink"
                : "border-transparent text-graphite hover:text-ink"
            }`}
          >
            <ShieldCheck className="w-3.5 h-3.5" />
            Claim Defensibility
            <span className="px-1.5 py-0.5 text-[10px] rounded-full bg-paper-dark text-graphite">
              {defensibleCount}/{defenseBreakdowns.length}
            </span>
          </button>
        </div>

        {/* Scrollable Content */}
        <div className="p-5 overflow-y-auto flex-1 space-y-4">
          {statusMessage && (
            <div className="p-3 rounded-lg bg-emerald-500/10 border border-emerald-500/30 text-xs text-ink flex items-center gap-2">
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
              <span>{statusMessage}</span>
            </div>
          )}

          {errorMessage && (
            <div className="p-3 rounded-lg bg-red-500/10 border border-red-500/30 text-xs text-red-700 dark:text-red-400">
              {errorMessage}
            </div>
          )}

          {tab === "gaps" && (
            <div className="space-y-4">
              {/* Progressive Coverage Bar */}
              <div className="p-3 rounded-lg border border-rule bg-paper-dark/30 space-y-2">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="font-semibold text-ink">
                    Engineering Evidence Completeness ({auditReport.presentEvidence.length}/
                    {auditReport.presentEvidence.length + auditReport.missingEvidence.length} dimensions)
                  </span>
                  <span className="font-mono text-graphite">{auditReport.completenessPct}%</span>
                </div>
                <div className="w-full h-1.5 rounded-full bg-paper-dark overflow-hidden">
                  <div
                    className="h-full bg-stamp transition-all"
                    style={{ width: `${auditReport.completenessPct}%` }}
                  />
                </div>
                <div className="flex flex-wrap gap-1.5 pt-0.5">
                  {auditReport.presentEvidence.map((cat) => (
                    <span
                      key={cat}
                      className="text-[10px] px-2 py-0.5 rounded bg-emerald-500/10 text-emerald-700 border border-emerald-500/20"
                    >
                      {CATEGORY_LABELS[cat] || cat}
                    </span>
                  ))}
                  {auditReport.deferredCategories.map((cat) => (
                    <span
                      key={cat}
                      className="text-[10px] px-2 py-0.5 rounded bg-paper-dark text-graphite border border-rule"
                    >
                      {CATEGORY_LABELS[cat] || cat} (deferred/N/A)
                    </span>
                  ))}
                </div>
              </div>

              {questions.length === 0 ? (
                <div className="p-5 rounded-lg border border-rule bg-paper-dark/30 text-center space-y-2">
                  <CheckCircle2 className="w-6 h-6 text-emerald-600 mx-auto" />
                  <div className="text-xs font-semibold text-ink">
                    No unaddressed technical evidence gaps for this session.
                  </div>
                  <p className="text-[11px] text-graphite max-w-md mx-auto">
                    All prioritized dimensions have recorded engineering context or were marked unknown/deferred.
                    You can still enrich Testing &amp; Eval or refine Claim Defensibility notes.
                  </p>
                </div>
              ) : followUpState ? (
                /* Adaptive Multi-Turn Follow-up Card */
                <div className="border border-stamp/40 rounded-lg p-4 bg-stamp-soft/20 space-y-3">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[11px] font-bold text-stamp">
                      <MessageSquarePlus className="w-3.5 h-3.5" />
                      Interviewer Follow-up ({CATEGORY_LABELS[followUpState.question.category]})
                    </span>
                    <span className="text-[10px] px-2 py-0.5 rounded bg-paper border border-rule text-graphite">
                      {SOURCE_CLASSIFICATION_LABELS[followUpState.classification]}
                    </span>
                  </div>

                  <p className="text-[11px] text-graphite italic">
                    Your note: &ldquo;{followUpState.initialAnswer}&rdquo;
                  </p>

                  <div className="p-3 rounded-md bg-paper border border-rule text-xs font-semibold text-ink">
                    {followUpState.followUp.followUpQuestion}
                  </div>

                  <textarea
                    rows={3}
                    value={followUpResponse}
                    onChange={(e) => setFollowUpResponse(e.target.value)}
                    placeholder="Answer specifically based on what you actually implemented or tested..."
                    className="w-full rounded-md border border-rule bg-paper px-3 py-2 text-xs text-ink"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap gap-2">
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() => handleSubmitFollowUp(true)}
                        className="btn btn-secondary btn-xs"
                      >
                        Mark follow-up unknown
                      </button>
                      <button
                        type="button"
                        disabled={submitting}
                        onClick={() =>
                          resetQuestionTurn(Math.min(safeQuestionIdx + 1, Math.max(0, questions.length - 1)))
                        }
                        className="text-[11px] text-graphite hover:text-ink underline"
                      >
                        Skip follow-up for now
                      </button>
                    </div>
                    <button
                      type="button"
                      disabled={submitting}
                      onClick={() => handleSubmitFollowUp(false)}
                      className="btn btn-primary btn-xs"
                    >
                      {submitting ? "Saving..." : "Save follow-up"}
                    </button>
                  </div>
                </div>
              ) : activeQuestion ? (
                /* Progressive 1-Question Interactive Prompt */
                <form
                  onSubmit={(e) => handleSubmitGapTurn(e, activeQuestion)}
                  className="border border-rule rounded-lg p-4 bg-paper space-y-3"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span
                        className={`text-[10px] font-bold uppercase tracking-wider px-2 py-0.5 rounded ${
                          activeQuestion.priority === "high"
                            ? "bg-amber-500/15 text-amber-700"
                            : "bg-paper-dark text-graphite"
                        }`}
                      >
                        {activeQuestion.priority === "high" ? "High impact" : "Depth"}
                      </span>
                      <span className="text-[11px] font-medium text-graphite">
                        {CATEGORY_LABELS[activeQuestion.category] || activeQuestion.category}
                      </span>
                    </div>

                    {/* Question Pagination */}
                    <div className="flex items-center gap-1.5 text-[11px] text-graphite">
                      <button
                        type="button"
                        disabled={safeQuestionIdx === 0}
                        onClick={() => resetQuestionTurn(Math.max(0, safeQuestionIdx - 1))}
                        className="p-1 rounded border border-rule disabled:opacity-40 hover:bg-paper-dark"
                        aria-label="Previous question"
                      >
                        <ChevronLeft className="w-3.5 h-3.5" />
                      </button>
                      <span className="font-mono px-1">
                        {safeQuestionIdx + 1} / {questions.length}
                      </span>
                      <button
                        type="button"
                        disabled={safeQuestionIdx >= questions.length - 1}
                        onClick={() => resetQuestionTurn(Math.min(questions.length - 1, safeQuestionIdx + 1))}
                        className="p-1 rounded border border-rule disabled:opacity-40 hover:bg-paper-dark"
                        aria-label="Next question"
                      >
                        <ChevronRight className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  <div className="text-xs font-semibold text-ink leading-relaxed">
                    {activeQuestion.question}
                  </div>

                  <p className="text-[11px] text-graphite">{activeQuestion.whyItMatters}</p>

                  {activeQuestion.reusedVaultContext && (
                    <div className="p-2.5 rounded bg-paper-dark/50 border border-rule text-[11px] text-graphite">
                      <span className="font-semibold text-ink">Related Vault context: </span>
                      {activeQuestion.reusedVaultContext}
                    </div>
                  )}

                  {/* 5 Explicit Response Modes */}
                  <div className="space-y-1.5">
                    <div className="text-[11px] font-medium text-graphite">How would you like to respond?</div>
                    <div className="flex flex-wrap gap-1.5">
                      {RESPONSE_MODES.map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setResponseMode(m.id)}
                          title={m.hint}
                          className={`text-[11px] px-2.5 py-1 rounded border transition-colors ${
                            responseMode === m.id
                              ? "border-stamp bg-stamp-soft text-ink font-semibold"
                              : "border-rule bg-paper-dark/30 text-graphite hover:text-ink"
                          }`}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {responseMode === "detailed" || responseMode === "short" ? (
                    <>
                      <textarea
                        rows={responseMode === "detailed" ? 3 : 2}
                        value={answerText}
                        onChange={(e) => setAnswerText(e.target.value)}
                        placeholder={activeQuestion.exampleFormat}
                        className="w-full rounded-md border border-rule bg-paper px-3 py-2 text-xs text-ink"
                      />

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <div>
                          <label className="block text-[10px] font-medium text-graphite mb-1">
                            Numeric metric (optional — leave blank if qualitative)
                          </label>
                          <input
                            type="text"
                            inputMode="decimal"
                            value={metricValue}
                            onChange={(e) => setMetricValue(e.target.value)}
                            placeholder="e.g., 13 or 420"
                            className="w-full rounded-md border border-rule bg-paper px-2.5 py-1.5 text-xs text-ink"
                          />
                        </div>
                        <div>
                          <label className="block text-[10px] font-medium text-graphite mb-1">
                            Unit (optional)
                          </label>
                          <input
                            type="text"
                            value={metricUnit}
                            onChange={(e) => setMetricUnit(e.target.value)}
                            placeholder="e.g., ms p95, IDEs, req/s"
                            className="w-full rounded-md border border-rule bg-paper px-2.5 py-1.5 text-xs text-ink"
                          />
                        </div>
                      </div>

                      <label className="flex items-center gap-2 text-[11px] text-graphite cursor-pointer pt-1">
                        <input
                          type="checkbox"
                          checked={appendAsBullet}
                          onChange={(e) => setAppendAsBullet(e.target.checked)}
                        />
                        <span>Also save sufficient verified answer as a Career Vault achievement bullet</span>
                      </label>
                    </>
                  ) : (
                    <div className="p-3 rounded-md border border-rule bg-paper-dark/40 space-y-2">
                      <p className="text-[11px] text-graphite">
                        {responseMode === "unknown" &&
                          "Honest unknown: recorded as deferred without inventing any numbers or assumptions."}
                        {responseMode === "not_applicable" &&
                          "Marked not applicable for this entry so it will not keep resurfacing."}
                        {responseMode === "skip" &&
                          "Skipped for now — you can return across sessions at your own pace."}
                      </p>
                      <input
                        type="text"
                        value={answerText}
                        onChange={(e) => setAnswerText(e.target.value)}
                        placeholder="Optional brief note (e.g., 'Single-user local prototype, load never measured')"
                        className="w-full rounded-md border border-rule bg-paper px-2.5 py-1.5 text-xs text-ink"
                      />
                    </div>
                  )}

                  <div className="flex justify-end pt-1">
                    <button type="submit" disabled={submitting} className="btn btn-primary btn-xs">
                      {submitting
                        ? "Saving..."
                        : responseMode === "skip"
                        ? "Skip for now"
                        : responseMode === "unknown"
                        ? "Record as unknown"
                        : responseMode === "not_applicable"
                        ? "Mark N/A"
                        : "Save & check follow-up"}
                    </button>
                  </div>
                </form>
              ) : null}
            </div>
          )}

          {tab === "evaluation" && (
            <form onSubmit={handleSaveEvaluation} className="space-y-3">
              <div
                className={`p-3 rounded-lg border text-xs flex items-start gap-2 ${
                  evalAssessment.confusesTestingWithDeployment
                    ? "border-amber-500/40 bg-amber-500/10 text-ink"
                    : evalAssessment.hasEvaluationEvidence
                    ? "border-emerald-500/30 bg-emerald-500/10 text-ink"
                    : "border-rule bg-paper-dark/40 text-graphite"
                }`}
              >
                {evalAssessment.confusesTestingWithDeployment ? (
                  <AlertTriangle className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                ) : (
                  <FlaskConical className="w-4 h-4 text-stamp shrink-0 mt-0.5" />
                )}
                <div className="space-y-0.5">
                  <div className="font-semibold text-ink">{evalAssessment.evidenceSummary}</div>
                  <div className="text-[11px] text-graphite">
                    Qualitative test methodology, checked scenarios, observed failures, and limitations count as valid
                    evaluation evidence without requiring artificial numbers. Production deployment is tracked separately.
                  </div>
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold text-ink mb-1">
                  Test / Validation Methodology *
                </label>
                <textarea
                  rows={2}
                  value={evalMethodology}
                  onChange={(e) => setEvalMethodology(e.target.value)}
                  placeholder="e.g., Manual MCP stdio validation across IDE clients + Vitest regression suite against golden fixtures"
                  className="w-full rounded-md border border-rule bg-paper px-3 py-2 text-xs text-ink"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-semibold text-ink mb-1">
                    Test Cases / Scenarios Checked (one per line)
                  </label>
                  <textarea
                    rows={3}
                    value={evalTestCasesText}
                    onChange={(e) => setEvalTestCasesText(e.target.value)}
                    placeholder={"handshake initialization\ntool schema discovery\nmalformed JSON-RPC error response"}
                    className="w-full rounded-md border border-rule bg-paper px-3 py-2 text-xs text-ink"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-semibold text-ink mb-1">
                    Observed Failures / Edge Cases (one per line)
                  </label>
                  <textarea
                    rows={3}
                    value={evalFailuresText}
                    onChange={(e) => setEvalFailuresText(e.target.value)}
                    placeholder={"IDE client closed pipe before shutdown ack\nStrict stdio framing needed LF normalization"}
                    className="w-full rounded-md border border-rule bg-paper px-3 py-2 text-xs text-ink"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-graphite mb-1">
                    Dataset / Input Scope (optional)
                  </label>
                  <input
                    type="text"
                    value={evalDatasetSize}
                    onChange={(e) => setEvalDatasetSize(e.target.value)}
                    placeholder="e.g., 13 AI IDE configurations / 40 legal PDF chunks"
                    className="w-full rounded-md border border-rule bg-paper px-2.5 py-1.5 text-xs text-ink"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-graphite mb-1">
                    Benchmark Conditions (optional)
                  </label>
                  <input
                    type="text"
                    value={evalBenchmarkConditions}
                    onChange={(e) => setEvalBenchmarkConditions(e.target.value)}
                    placeholder="e.g., Windows 11 Node 20 stdio process, local SQLite WAL"
                    className="w-full rounded-md border border-rule bg-paper px-2.5 py-1.5 text-xs text-ink"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-graphite mb-1">
                    Baseline Comparison (optional)
                  </label>
                  <input
                    type="text"
                    value={evalBaselineComparison}
                    onChange={(e) => setEvalBaselineComparison(e.target.value)}
                    placeholder="e.g., Compared against unindexed naive vector lookup"
                    className="w-full rounded-md border border-rule bg-paper px-2.5 py-1.5 text-xs text-ink"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-graphite mb-1">
                    Evaluation Metrics (optional — leave blank if qualitative)
                  </label>
                  <input
                    type="text"
                    value={evalMetrics}
                    onChange={(e) => setEvalMetrics(e.target.value)}
                    placeholder="e.g., 0 corrupted writes under 500 concurrent script runs"
                    className="w-full rounded-md border border-rule bg-paper px-2.5 py-1.5 text-xs text-ink"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-graphite mb-1">
                  Known Limitations / Scope Boundaries
                </label>
                <input
                  type="text"
                  value={evalLimitations}
                  onChange={(e) => setEvalLimitations(e.target.value)}
                  placeholder="e.g., Evaluated manually on local workstation; automated cross-IDE CI harness not yet built."
                  className="w-full rounded-md border border-rule bg-paper px-2.5 py-1.5 text-xs text-ink"
                />
              </div>

              <label className="flex items-start gap-2 text-[11px] text-graphite cursor-pointer pt-1">
                <input
                  type="checkbox"
                  checked={evalIsProd}
                  onChange={(e) => setEvalIsProd(e.target.checked)}
                  className="mt-0.5"
                />
                <span>
                  <strong className="text-ink">Deployed to live users / production</strong> — tracked separately from
                  testing validation so deployment is never mistaken for test coverage.
                </span>
              </label>

              <div className="flex justify-end pt-2">
                <button type="submit" disabled={submitting} className="btn btn-primary btn-xs">
                  {submitting ? "Saving..." : "Save evaluation evidence"}
                </button>
              </div>
            </form>
          )}

          {tab === "defense" && (
            <div className="space-y-4">
              <div className="p-3 rounded-lg bg-paper-dark/40 border border-rule text-xs text-graphite">
                Context-aware interview defensibility: coordination bullets only require problem context and source
                provenance, while architecture, performance, and AI bullets verify design choices and testing evidence.
              </div>

              {defenseBreakdowns.map((b) => {
                const isSelected = activeBulletId === b.bulletId;
                return (
                  <div
                    key={b.bulletId}
                    className={`border rounded-lg p-3.5 space-y-2.5 transition-colors ${
                      isSelected ? "border-stamp bg-stamp-soft/20" : "border-rule bg-paper"
                    }`}
                  >
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <p className="text-xs font-medium text-ink leading-relaxed flex-1 min-w-[200px]">
                        {b.bulletText}
                      </p>
                      <div className="flex items-center gap-1.5 shrink-0">
                        <span className="text-[10px] px-2 py-0.5 rounded bg-paper-dark text-graphite border border-rule">
                          {ARCHETYPE_LABELS[b.claimArchetype]}
                        </span>
                        <span
                          className={`text-[10px] font-bold px-2 py-0.5 rounded ${
                            b.defensibilityStatus === "defensible"
                              ? "bg-emerald-500/15 text-emerald-700"
                              : b.defensibilityStatus === "needs_clarification"
                              ? "bg-amber-500/15 text-amber-700"
                              : "bg-red-500/15 text-red-700"
                          }`}
                        >
                          {b.defensibilityStatus === "defensible"
                            ? "Defensible"
                            : b.defensibilityStatus === "needs_clarification"
                            ? "Needs depth"
                            : "Unsubstantiated"}
                        </span>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 text-[11px]">
                      {b.applicableCriteria.includes("why_approach") && (
                        <div className="text-graphite">
                          <span className="font-semibold text-ink">Why selected: </span>
                          {b.whyApproachSelected || <span className="italic text-amber-700">Missing rationale</span>}
                        </div>
                      )}
                      {b.applicableCriteria.includes("alternatives") && (
                        <div className="text-graphite">
                          <span className="font-semibold text-ink">Alternatives: </span>
                          {b.alternativesConsidered || <span className="italic text-graphite">Not yet recorded</span>}
                        </div>
                      )}
                      {b.applicableCriteria.includes("problem_solved") && (
                        <div className="text-graphite">
                          <span className="font-semibold text-ink">Problem solved: </span>
                          {b.technicalProblemSolved || <span className="italic text-amber-700">Not stated</span>}
                        </div>
                      )}
                      {b.applicableCriteria.includes("testing_verification") && (
                        <div className="text-graphite">
                          <span className="font-semibold text-ink">How tested: </span>
                          {b.howItWasTested || <span className="italic text-amber-700">No verification recorded</span>}
                        </div>
                      )}
                    </div>

                    {b.missingDefenseDimensions.length > 0 && (
                      <div className="flex flex-wrap gap-1 pt-0.5">
                        {b.missingDefenseDimensions.map((dim) => (
                          <span
                            key={dim}
                            className="text-[10px] px-1.5 py-0.5 rounded bg-amber-500/10 text-amber-700 border border-amber-500/20"
                          >
                            Missing: {DEFENSE_CRITERIA_LABELS[dim] || dim}
                          </span>
                        ))}
                      </div>
                    )}

                    <button
                      type="button"
                      onClick={() => setActiveBulletId(isSelected ? null : b.bulletId)}
                      className="text-[11px] font-medium text-stamp hover:underline inline-flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      {isSelected ? "Close defense note editor" : "Add / strengthen defense context"}
                    </button>

                    {isSelected && (
                      <form onSubmit={handleSaveDefenseNote} className="pt-2 border-t border-rule space-y-2.5">
                        <div className="flex flex-wrap gap-1.5">
                          {DEFENSE_FACT_LABELS.map((item) => (
                            <button
                              key={item.key}
                              type="button"
                              onClick={() => setSelectedFactDefKey(item.key)}
                              className={`text-[11px] px-2.5 py-1 rounded border transition-colors ${
                                selectedFactDefKey === item.key
                                  ? "border-stamp bg-stamp-soft text-ink font-semibold"
                                  : "border-rule bg-paper-dark/40 text-graphite"
                              }`}
                            >
                              {item.label}
                            </button>
                          ))}
                        </div>
                        <textarea
                          rows={2}
                          value={defenseAnswerText}
                          onChange={(e) => setDefenseAnswerText(e.target.value)}
                          placeholder={
                            DEFENSE_FACT_LABELS.find((f) => f.key === selectedFactDefKey)?.placeholder || ""
                          }
                          className="w-full rounded-md border border-rule bg-paper px-3 py-2 text-xs text-ink"
                        />
                        <div className="flex justify-end">
                          <button type="submit" disabled={submitting} className="btn btn-primary btn-xs">
                            {submitting ? "Saving..." : "Attach verified defense"}
                          </button>
                        </div>
                      </form>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

export default EvidenceDefenseModal;
