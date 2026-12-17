"use client";

import React, { useCallback, useEffect, useState } from "react";
import {
  ShieldCheck,
  Sparkles,
  FlaskConical,
  AlertTriangle,
  RefreshCw,
  CheckCircle2,
  FileText,
  ArrowRight,
  ChevronDown,
  ChevronUp,
  Layers,
} from "lucide-react";
import type { EvidenceGapCategory, TargetedEvidenceQuestion } from "@/lib/intelligence/evidenceGapEngine";
import type { EvaluationEvidenceAssessment, ProjectEvaluationEvidence } from "@/lib/intelligence/evaluationEvidence";
import type { CollectedEvidenceRecord, EvidenceSourceClassification } from "@/lib/intelligence/evidenceProvenance";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";

interface DashboardCardItem {
  entryId: string;
  entryType: "experience" | "project" | "education" | "certification";
  entryTitle: string;
  organization?: string | null;
  completenessPct: number;
  missingDimensions: EvidenceGapCategory[];
  presentDimensions: EvidenceGapCategory[];
  resolvedDimensions: EvidenceGapCategory[];
  deferredDimensions: EvidenceGapCategory[];
  unresolvedClaimsCount: number;
  defensibleClaimsCount: number;
  availableSupportingEvidence: string[];
  suggestedQuestions: TargetedEvidenceQuestion[];
  evaluationEvidence: ProjectEvaluationEvidence | null;
  evaluationAssessment: EvaluationEvidenceAssessment;
  supportedResumeBullets: Array<{ resumeId: string; resumeTitle: string; bulletText: string }>;
}

interface DashboardResumeSummary {
  id: string;
  title: string;
  jobId: string | null;
  latestVersionId: string | null;
}

interface RegenerationResult {
  newVersionId: string;
  previousVersionId: string | null;
  versionNumber: number;
  changesFromNewEvidence: Array<{
    entryId: string;
    entryTitle: string;
    afterText: string;
    reason: string;
  }>;
  omittedEvidence: Array<{ entryTitle: string; reason: string }>;
  beforeQuality: { overallScore: number };
  afterQuality: { overallScore: number };
  beforeMatch: { totalScore: number } | null;
  afterMatch: { totalScore: number } | null;
}

interface VaultEvidenceDashboardProps {
  refreshToken?: number;
  onInspectEntry: (
    entryId: string,
    tab: "gaps" | "evaluation" | "defense",
    questionId?: string
  ) => void;
  onResumeUpdated?: () => void;
}

const DIM_LABELS: Record<EvidenceGapCategory, string> = {
  architecture_design: "Architecture",
  algorithms: "Algorithms",
  database_architecture: "DB / Cache",
  api_integration: "API Contracts",
  concurrency_consistency: "Concurrency",
  performance_characteristics: "Performance",
  testing_evaluation: "Testing & Eval",
  retrieval_evaluation: "Retrieval / RAG",
  failure_handling: "Failure Recovery",
  deployment_ops: "Deployment / Ops",
  scale_operational_constraints: "Scale Constraints",
};

const PROVENANCE_LABELS: Record<EvidenceSourceClassification, string> = {
  user_confirmed_implementation: "Confirmed implementation",
  user_reported_measurement: "User-reported metric",
  automatically_extracted: "Auto-extracted",
  inferred_information: "Inferred (gated)",
  unverified_claim: "Deferred / unverified",
};

export function VaultEvidenceDashboard({
  refreshToken = 0,
  onInspectEntry,
  onResumeUpdated,
}: VaultEvidenceDashboardProps) {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cards, setCards] = useState<DashboardCardItem[]>([]);
  const [avgCompleteness, setAvgCompleteness] = useState(0);
  const [totalGaps, setTotalGaps] = useState(0);
  const [collectedRecords, setCollectedRecords] = useState<CollectedEvidenceRecord[]>([]);
  const [resumes, setResumes] = useState<DashboardResumeSummary[]>([]);
  const [selectedResumeId, setSelectedResumeId] = useState<string>("");
  const [regenerating, setRegenerating] = useState(false);
  const [regenResult, setRegenResult] = useState<RegenerationResult | null>(null);
  const [showProvenance, setShowProvenance] = useState(false);

  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetchWithTimeout("/api/v1/bank/evidence-gaps", { cache: "no-store" }, 15_000);
      const payload = await res.json();
      if (!res.ok || payload?.error) {
        throw new Error(payload?.error?.message || "Could not load engineering evidence dashboard.");
      }

      const data = payload;
      setCards(data.entryDashboardCards || []);
      setAvgCompleteness(data.evidenceAudit?.averageCompletenessPct ?? 0);
      setTotalGaps(data.evidenceAudit?.totalGapsFound ?? 0);
      setCollectedRecords(data.collectedRecords || []);
      const resumeList: DashboardResumeSummary[] = data.resumes || [];
      setResumes(resumeList);
      setSelectedResumeId((prev) =>
        prev && resumeList.some((r) => r.id === prev) ? prev : resumeList[0]?.id || ""
      );
    } catch (err) {
      setError(err instanceof Error ? err.message : "Failed to load Evidence Hub.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadDashboard();
  }, [loadDashboard, refreshToken]);

  async function handleRegenerateResume() {
    if (!selectedResumeId) return;
    setRegenerating(true);
    setError(null);
    try {
      const res = await fetchWithTimeout(
        "/api/v1/bank/evidence-gaps",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            action: "regenerate_resume_with_evidence",
            resumeId: selectedResumeId,
          }),
        },
        20_000
      );
      const payload = await res.json();
      if (!res.ok || payload?.error) {
        throw new Error(payload?.error?.message || "Failed to integrate evidence into resume.");
      }
      setRegenResult(payload as RegenerationResult);
      onResumeUpdated?.();
      await loadDashboard();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Resume evidence refresh failed.");
    } finally {
      setRegenerating(false);
    }
  }

  if (loading && cards.length === 0) {
    return (
      <div className="border border-rule rounded-xl bg-paper p-6 text-xs text-graphite">
        Auditing engineering depth, claim defensibility, and provenance across Career Vault...
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {error && (
        <div className="p-3 rounded-lg border border-red-500/30 bg-red-500/10 text-xs text-red-700 dark:text-red-400">
          {error}
        </div>
      )}

      {/* Repository Overview Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <div className="border border-rule rounded-lg bg-paper p-3.5">
          <div className="text-[11px] text-graphite">Evidence Completeness</div>
          <div className="text-xl font-bold text-ink mt-0.5 font-mono">{avgCompleteness}%</div>
          <div className="w-full h-1.5 rounded-full bg-paper-dark mt-2 overflow-hidden">
            <div className="h-full bg-stamp" style={{ width: `${avgCompleteness}%` }} />
          </div>
        </div>

        <div className="border border-rule rounded-lg bg-paper p-3.5">
          <div className="text-[11px] text-graphite">Audited Projects &amp; Roles</div>
          <div className="text-xl font-bold text-ink mt-0.5 font-mono">{cards.length}</div>
          <div className="text-[10.5px] text-graphite mt-1">Progressive multi-session tracking</div>
        </div>

        <div className="border border-rule rounded-lg bg-paper p-3.5">
          <div className="text-[11px] text-graphite">Unaddressed Dimensions</div>
          <div className="text-xl font-bold text-ink mt-0.5 font-mono">{totalGaps}</div>
          <div className="text-[10.5px] text-graphite mt-1">Zero metrics forced if N/A</div>
        </div>

        <div className="border border-rule rounded-lg bg-paper p-3.5">
          <div className="text-[11px] text-graphite">Recorded Provenance Notes</div>
          <div className="text-xl font-bold text-ink mt-0.5 font-mono">{collectedRecords.length}</div>
          <button
            type="button"
            onClick={() => setShowProvenance((s) => !s)}
            className="text-[10.5px] text-stamp hover:underline inline-flex items-center gap-1 mt-1"
          >
            {showProvenance ? "Hide ledger" : "Inspect provenance"}
            {showProvenance ? <ChevronUp className="w-3 h-3" /> : <ChevronDown className="w-3 h-3" />}
          </button>
        </div>
      </div>

      {/* Collapsible Provenance Ledger */}
      {showProvenance && (
        <div className="border border-rule rounded-xl bg-paper p-4 space-y-2.5">
          <div className="flex items-center justify-between">
            <h3 className="text-xs font-bold text-ink">Evidence Provenance Log</h3>
            <span className="text-[11px] text-graphite">
              Only verified implementations and user-reported measurements may enter resumes
            </span>
          </div>
          {collectedRecords.length === 0 ? (
            <p className="text-xs text-graphite">No interactive evidence responses recorded yet.</p>
          ) : (
            <div className="space-y-2 max-h-60 overflow-y-auto pr-1">
              {collectedRecords.map((rec) => (
                <div
                  key={rec.id}
                  className="p-2.5 rounded-lg border border-rule bg-paper-dark/30 text-[11px] space-y-1"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="font-semibold text-ink">
                      {rec.entryTitle} · {rec.category}
                    </span>
                    <div className="flex items-center gap-1.5">
                      <span className="px-2 py-0.5 rounded bg-paper border border-rule text-graphite">
                        {PROVENANCE_LABELS[rec.sourceClassification]}
                      </span>
                      <span className="font-mono text-[10px] text-graphite">{rec.verificationStatus}</span>
                    </div>
                  </div>
                  <p className="text-graphite">{rec.originalResponse}</p>
                  {rec.followUpResponse && (
                    <p className="text-ink/80">
                      <span className="font-semibold">Follow-up:</span> {rec.followUpResponse}
                    </p>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Targeted Evidence-Backed Resume Refresh */}
      {resumes.length > 0 && (
        <div className="border border-stamp/35 bg-stamp-soft/25 rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <div className="flex items-center gap-1.5 text-xs font-bold text-ink">
                <FileText className="w-4 h-4 text-stamp" />
                Integrate Verified Evidence into Tailored Resume
              </div>
              <p className="text-[11px] text-graphite">
                Applies only role-relevant verified evidence, preserves prior resume versions cleanly, and recalculates
                quality and JD match scores.
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-2">
              <select
                value={selectedResumeId}
                onChange={(e) => setSelectedResumeId(e.target.value)}
                aria-label="Select resume to refresh with verified evidence"
                className="rounded-md border border-rule bg-paper px-2.5 py-1.5 text-xs text-ink"
              >
                {resumes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.title}
                  </option>
                ))}
              </select>
              <button
                type="button"
                disabled={regenerating || !selectedResumeId}
                onClick={handleRegenerateResume}
                className="btn btn-primary btn-xs inline-flex items-center gap-1.5"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${regenerating ? "animate-spin" : ""}`} />
                {regenerating ? "Refreshing..." : "Refresh resume"}
              </button>
            </div>
          </div>

          {regenResult && (
            <div className="p-3 rounded-lg border border-rule bg-paper space-y-2.5 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="inline-flex items-center gap-1.5 font-semibold text-emerald-700">
                  <CheckCircle2 className="w-4 h-4" />
                  Saved v{regenResult.versionNumber} (previous version preserved)
                </span>
                <div className="flex items-center gap-3 font-mono text-[11px] text-ink">
                  <span>
                    Quality: {regenResult.beforeQuality.overallScore}{" "}
                    <ArrowRight className="w-3 h-3 inline" /> {regenResult.afterQuality.overallScore}
                  </span>
                  {regenResult.beforeMatch !== null && regenResult.afterMatch !== null && (
                    <span>
                      Match: {regenResult.beforeMatch.totalScore}%{" "}
                      <ArrowRight className="w-3 h-3 inline" /> {regenResult.afterMatch.totalScore}%
                    </span>
                  )}
                </div>
              </div>

              {regenResult.changesFromNewEvidence.length > 0 ? (
                <div className="space-y-1">
                  <div className="text-[11px] font-semibold text-ink">Changes sourced from new evidence:</div>
                  {regenResult.changesFromNewEvidence.map((ch, idx) => (
                    <div key={idx} className="text-[11px] text-graphite pl-2 border-l-2 border-stamp">
                      <strong className="text-ink">{ch.entryTitle}:</strong> {ch.afterText}{" "}
                      <span className="text-graphite/80">({ch.reason})</span>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-graphite">
                  No new bullet insertions required for this role; existing verified claims preserved.
                </p>
              )}

              {regenResult.omittedEvidence.length > 0 && (
                <div className="text-[11px] text-graphite pt-1 border-t border-rule">
                  <span className="font-semibold text-ink">Intentionally excluded: </span>
                  {regenResult.omittedEvidence.map((o) => `${o.entryTitle} (${o.reason})`).join("; ")}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* Per-Project / Per-Role Engineering Evidence Cards */}
      {cards.length === 0 ? (
        <div className="border border-rule rounded-xl bg-paper p-8 text-center text-xs text-graphite">
          Add an experience or project entry in the Facts tab to begin structured engineering evidence tracking.
        </div>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {cards.map((card) => (
            <div key={card.entryId} className="border border-rule rounded-xl bg-paper p-4 flex flex-col gap-3">
              {/* Card Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2 text-[10px] font-semibold uppercase tracking-wider text-stamp">
                    <span>{card.entryType}</span>
                    {card.organization ? <span className="text-graphite">· {card.organization}</span> : null}
                  </div>
                  <h3 className="text-sm font-bold text-ink truncate mt-0.5">{card.entryTitle}</h3>
                </div>
                <span className="font-mono text-xs font-bold px-2 py-0.5 rounded bg-paper-dark text-ink border border-rule shrink-0">
                  {card.completenessPct}%
                </span>
              </div>

              {/* Completeness Progress Bar */}
              <div className="w-full h-1.5 rounded-full bg-paper-dark overflow-hidden">
                <div className="h-full bg-stamp transition-all" style={{ width: `${card.completenessPct}%` }} />
              </div>

              {/* Claims & Eval Badges */}
              <div className="flex flex-wrap items-center gap-2 text-[11px]">
                <span
                  className={`px-2 py-0.5 rounded border inline-flex items-center gap-1 ${
                    card.unresolvedClaimsCount === 0
                      ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/25"
                      : "bg-amber-500/10 text-amber-700 border-amber-500/25"
                  }`}
                >
                  <ShieldCheck className="w-3 h-3" />
                  {card.defensibleClaimsCount} defensible · {card.unresolvedClaimsCount} unresolved
                </span>

                <span
                  className={`px-2 py-0.5 rounded border inline-flex items-center gap-1 ${
                    card.evaluationAssessment.confusesTestingWithDeployment
                      ? "bg-amber-500/10 text-amber-700 border-amber-500/25"
                      : card.evaluationAssessment.hasEvaluationEvidence
                      ? "bg-emerald-500/10 text-emerald-700 border-emerald-500/25"
                      : "bg-paper-dark text-graphite border-rule"
                  }`}
                >
                  {card.evaluationAssessment.confusesTestingWithDeployment ? (
                    <AlertTriangle className="w-3 h-3" />
                  ) : (
                    <FlaskConical className="w-3 h-3" />
                  )}
                  {card.evaluationAssessment.hasEvaluationEvidence
                    ? card.evaluationAssessment.hasQuantitativeMetrics
                      ? "Benchmark metrics recorded"
                      : "Qualitative testing verified"
                    : card.evaluationAssessment.confusesTestingWithDeployment
                    ? "Deployment only (needs tests)"
                    : "Testing unrecorded"}
                </span>
              </div>

              {/* Missing Dimensions */}
              {card.missingDimensions.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10.5px] font-semibold text-graphite">Missing technical dimensions</div>
                  <div className="flex flex-wrap gap-1">
                    {card.missingDimensions.map((dim) => (
                      <span
                        key={dim}
                        className="text-[10px] px-2 py-0.5 rounded bg-paper-dark text-graphite border border-rule"
                      >
                        {DIM_LABELS[dim] || dim}
                      </span>
                    ))}
                  </div>
                </div>
              )}

              {/* Available Supporting Evidence */}
              {card.availableSupportingEvidence.length > 0 && (
                <div className="space-y-1">
                  <div className="text-[10.5px] font-semibold text-graphite">Available supporting evidence</div>
                  <ul className="space-y-0.5 text-[11px] text-ink/85">
                    {card.availableSupportingEvidence.slice(0, 3).map((ev, i) => (
                      <li key={i} className="truncate">
                        • {ev}
                      </li>
                    ))}
                  </ul>
                </div>
              )}

              {/* Next Progressive Question */}
              {card.suggestedQuestions[0] && (
                <div className="p-2.5 rounded-lg bg-stamp-soft/30 border border-stamp/25 space-y-1.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-stamp">
                    Suggested next question
                  </div>
                  <p className="text-[11px] text-ink leading-snug">{card.suggestedQuestions[0].question}</p>
                  <button
                    type="button"
                    onClick={() => onInspectEntry(card.entryId, "gaps", card.suggestedQuestions[0].id)}
                    className="btn btn-secondary btn-xs"
                  >
                    Answer this question
                  </button>
                </div>
              )}

              {/* Resume Bullets Supported by this Entry */}
              {card.supportedResumeBullets.length > 0 && (
                <div className="space-y-1 pt-1 border-t border-rule">
                  <div className="text-[10.5px] font-semibold text-graphite">
                    Resume bullets grounded by this entry ({card.supportedResumeBullets.length})
                  </div>
                  <p className="text-[11px] text-graphite truncate">
                    [{card.supportedResumeBullets[0].resumeTitle}] {card.supportedResumeBullets[0].bulletText}
                  </p>
                </div>
              )}

              {/* Footer Actions */}
              <div className="pt-2 mt-auto border-t border-rule flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => onInspectEntry(card.entryId, "gaps")}
                  className="btn btn-primary btn-xs inline-flex items-center gap-1"
                >
                  <Layers className="w-3 h-3" />
                  Evidence Q&amp;A
                </button>
                <button
                  type="button"
                  onClick={() => onInspectEntry(card.entryId, "evaluation")}
                  className="btn btn-secondary btn-xs inline-flex items-center gap-1"
                >
                  <FlaskConical className="w-3 h-3" />
                  Testing &amp; Eval
                </button>
                <button
                  type="button"
                  onClick={() => onInspectEntry(card.entryId, "defense")}
                  className="btn btn-secondary btn-xs inline-flex items-center gap-1"
                >
                  <Sparkles className="w-3 h-3" />
                  Defensibility
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export default VaultEvidenceDashboard;
