"use client";

import React, { useState, useEffect, useCallback } from "react";
import { useParams, useRouter } from "next/navigation";
import { JobRecord, JDAnalysis, JDKeyword } from "@/types/job";
import { KeywordManager } from "@/components/jobs/KeywordManager";
import { MatchScorePanel } from "@/components/jobs/MatchScorePanel";
import { TailoringReviewPanel } from "@/components/jobs/TailoringReviewPanel";
import { ProjectRecommendationPanel } from "@/components/jobs/ProjectRecommendationPanel";
import { SkillsRoadmapView } from "@/components/roadmap/SkillsRoadmapView";
import { Sparkles, ArrowLeft, ExternalLink, Save, Edit, RefreshCw, FileText, AlertCircle } from "lucide-react";
import Link from "next/link";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";

export default function JobDetailPage() {
  const params = useParams();
  const router = useRouter();
  const jobId = params?.id as string;

  const [job, setJob] = useState<JobRecord | null>(null);
  const [analysis, setAnalysis] = useState<JDAnalysis | null>(null);
  const [loading, setLoading] = useState(true);
  const [analyzing, setAnalyzing] = useState(false);
  const [creatingResume, setCreatingResume] = useState(false);
  const [isEditingText, setIsEditingText] = useState(false);
  const [editedText, setEditedText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [activeTab, setActiveTab] = useState<"overview" | "projects" | "roadmap">("overview");

  const requestJobRecord = useCallback(
    async (init?: RequestInit) =>
      fetchWithTimeout(`/api/v1/jobs/${jobId}`, init, 20_000),
    [jobId],
  );

  const requestJobAnalyze = useCallback(
    async (init?: RequestInit) =>
      fetchWithTimeout(`/api/v1/jobs/${jobId}/analyze`, init, 45_000),
    [jobId],
  );

  const fetchJobData = useCallback(async (signal?: AbortSignal) => {
    setLoading(true);
    try {
      const res = await requestJobRecord({ signal });
      if (!res.ok) throw new Error("Job not found");
      const data = await res.json();
      if (signal?.aborted) return;
      setJob(data.job);
      setEditedText(data.job.rawText);
      if (data.analysis) {
        setAnalysis(data.analysis.analysisJson);
      }
    } catch (err: any) {
      if (err?.name !== "AbortError" && !signal?.aborted) {
        setError(err.message);
      }
    } finally {
      if (!signal?.aborted) setLoading(false);
    }
  }, [requestJobRecord]);

  useEffect(() => {
    if (!jobId) return;
    const controller = new AbortController();
    void fetchJobData(controller.signal);
    return () => {
      controller.abort();
    };
  }, [jobId, fetchJobData]);

  const handleRunAnalysis = async () => {
    setAnalyzing(true);
    setError(null);
    try {
      const res = await requestJobAnalyze({ method: "POST" });
      if (!res.ok) throw new Error("Analysis failed");
      const data = await res.json();
      setAnalysis(data.analysis);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setAnalyzing(false);
    }
  };

  const handleSaveEditedText = async () => {
    try {
      const res = await requestJobRecord({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ rawText: editedText }),
      });
      if (!res.ok) throw new Error("Failed to save edited JD");
      const updated = await res.json();
      setJob(updated);
      setIsEditingText(false);
      void handleRunAnalysis();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleKeywordsUpdated = async (updatedKeywords: JDKeyword[]) => {
    const res = await requestJobAnalyze({
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ keywords: updatedKeywords }),
    });
    if (res.ok) {
      const data = await res.json();
      setAnalysis(data.analysis);
    }
  };

  if (loading) {
    return (
      <div className="space-y-5" role="status" aria-label="Loading target job">
        <div className="border-b border-rule pb-5 space-y-3">
          <div className="ar-skeleton h-3.5 w-24" />
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
            <div className="space-y-2">
              <div className="ar-skeleton h-7 w-72 max-w-full" />
              <div className="ar-skeleton h-4 w-48" />
            </div>
            <div className="flex gap-2">
              <div className="ar-skeleton h-9 w-32" />
              <div className="ar-skeleton h-9 w-36" />
            </div>
          </div>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
          {[0, 1, 2, 3].map((s) => (
            <div key={s} className="panel px-4 py-3 space-y-2">
              <div className="ar-skeleton h-3 w-16" />
              <div className="ar-skeleton h-4 w-24" />
            </div>
          ))}
        </div>
        <div className="panel p-5 space-y-3">
          <div className="ar-skeleton h-5 w-44" />
          <div className="ar-skeleton h-4 w-full" />
          <div className="ar-skeleton h-4 w-11/12" />
          <div className="ar-skeleton h-4 w-4/5" />
          <div className="ar-skeleton h-32 w-full" />
        </div>
      </div>
    );
  }

  if (!job) {
    return (
      <div className="py-20 text-center">
        <h2 className="font-display text-[20px] font-semibold">This posting is gone</h2>
        <Link href="/jobs" className="mt-2 inline-block text-[13px] text-stamp hover:underline">
          Back to target jobs
        </Link>
      </div>
    );
  }

  const meta = [
    { label: "seniority", value: analysis?.role.seniority || "not read yet" },
    { label: "work mode", value: analysis?.role.workMode || "not read yet" },
    {
      label: "experience",
      value: analysis?.role.yearsExperience.min ? `${analysis.role.yearsExperience.min}+ years` : "unspecified",
    },
    {
      label: "confidence",
      value: analysis ? `${(analysis.confidence * 100).toFixed(0)}%` : "—",
    },
  ];

  return (
    <div>
      <header className="mb-5 border-b border-rule pb-5">
        <Link
          href="/jobs"
          className="mb-2 inline-flex items-center gap-1.5 text-[12px] text-graphite hover:text-ink"
        >
          <ArrowLeft className="h-3.5 w-3.5" strokeWidth={1.8} />
          Target jobs
        </Link>

        <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
          <div className="min-w-0">
            <h2 className="font-display text-[26px] font-semibold leading-tight tracking-tightest">
              {job.title || "Untitled role"}
            </h2>
            <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[12.5px] text-graphite">
              <span className="font-medium text-ink">{job.company || "Company"}</span>
              {job.location && <span>{job.location}</span>}
              {job.sourceUrl && (
                <a
                  href={job.sourceUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="inline-flex items-center gap-1 font-mono text-[11px] text-stamp hover:underline"
                >
                  original posting
                  <ExternalLink className="h-3 w-3" strokeWidth={1.8} />
                </a>
              )}
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button onClick={handleRunAnalysis} disabled={analyzing} className="btn btn-sm">
              {analyzing ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <Sparkles className="h-3.5 w-3.5 text-stamp" strokeWidth={1.8} />
              )}
              {analysis ? "Read again" : "Read requirements"}
            </button>
            <Link
              href={`/chat?jobId=${encodeURIComponent(job.id)}`}
              className="btn btn-sm"
            >
              Prepare for interview
            </Link>
            <button
              onClick={async () => {
                setCreatingResume(true);
                try {
                  const res = await fetchWithTimeout(
                    "/api/v1/resumes",
                    {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify({
                        title: `${job.title}${job.company ? ` — ${job.company}` : ""} Resume`,
                        jobId: job.id,
                      }),
                    },
                    20_000,
                  );
                  if (!res.ok) throw new Error("Failed to create resume draft");
                  const created = await res.json();
                  const payload = created?.data ?? created;
                  router.push(`/resumes/${payload.id}/edit`);
                } catch (err: any) {
                  setError(err?.message || "Could not create resume draft");
                } finally {
                  setCreatingResume(false);
                }
              }}
              disabled={creatingResume}
              className="btn btn-primary btn-sm"
            >
              {creatingResume ? (
                <RefreshCw className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" strokeWidth={1.8} />
              )}
              {creatingResume ? "Creating…" : "Tailor a resume"}
            </button>
          </div>
        </div>
      </header>

      {error && (
        <div className="mb-4 flex items-start gap-2 border border-alarm/35 bg-alarm-soft px-3 py-2 text-[12.5px] text-alarm">
          <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
          <span>{error}</span>
        </div>
      )}

      {analysis && (
        <dl className="mb-5 grid grid-cols-2 gap-x-6 gap-y-3 border border-rule bg-sheet px-4 py-3 sm:grid-cols-4">
          {meta.map((item) => (
            <div key={item.label}>
              <dt className="font-mono text-[10.5px] text-graphite">{item.label}</dt>
              <dd className="mt-0.5 text-[13px] font-medium capitalize">{item.value}</dd>
            </div>
          ))}
        </dl>
      )}

      <div className="tabbar mb-5">
        <button
          className="tab"
          data-active={activeTab === "overview"}
          onClick={() => setActiveTab("overview")}
        >
          Overview
        </button>
        <button
          className="tab"
          data-active={activeTab === "projects"}
          onClick={() => setActiveTab("projects")}
        >
          Project shortlist
        </button>
        <button
          className="tab"
          data-active={activeTab === "roadmap"}
          onClick={() => setActiveTab("roadmap")}
        >
          Skills gap
        </button>
      </div>

      {activeTab === "projects" && <ProjectRecommendationPanel jobId={job.id} />}

      {activeTab === "roadmap" && (
        <SkillsRoadmapView jobId={job.id} jobTitle={job.title || undefined} />
      )}

      {activeTab === "overview" && (
        <div className="space-y-4">
          {analysis && (
            <>
              <KeywordManager
                jobId={job.id}
                initialKeywords={analysis.keywords}
                onKeywordsUpdated={handleKeywordsUpdated}
              />

              <MatchScorePanel jobId={job.id} />

              <TailoringReviewPanel jobId={job.id} />

              {analysis.responsibilities && analysis.responsibilities.length > 0 && (
                <section className="panel">
                  <div className="panel-head">
                    <h3 className="panel-title">Responsibilities read from the posting</h3>
                    <span className="folio">{analysis.responsibilities.length}</span>
                  </div>
                  <ul className="space-y-2 px-5 py-4 text-[13px] leading-relaxed">
                    {analysis.responsibilities.map((resp) => (
                      <li key={resp.id} className="flex gap-2.5">
                        <span className="mt-2 h-px w-2.5 shrink-0 bg-rule-strong" />
                        <span>{resp.text}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              )}
            </>
          )}

          <section className="panel">
            <div className="panel-head">
              <h3 className="panel-title">Posting text</h3>
              {isEditingText ? (
                <button
                  onClick={handleSaveEditedText}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-press hover:underline"
                >
                  <Save className="h-3.5 w-3.5" strokeWidth={1.8} />
                  Save and re-read
                </button>
              ) : (
                <button
                  onClick={() => setIsEditingText(true)}
                  className="inline-flex items-center gap-1 text-[12px] font-medium text-stamp hover:underline"
                >
                  <Edit className="h-3.5 w-3.5" strokeWidth={1.8} />
                  Edit text
                </button>
              )}
            </div>

            <div className="px-4 py-4 sm:px-5">
              {isEditingText ? (
                <textarea
                  value={editedText}
                  onChange={(e) => setEditedText(e.target.value)}
                  rows={12}
                  className="textarea font-mono text-[12px]"
                />
              ) : (
                <div className="max-h-80 overflow-y-auto whitespace-pre-wrap border border-rule bg-paper-alt p-3 font-mono text-[11.5px] leading-relaxed text-ink">
                  {job.rawText}
                </div>
              )}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
