"use client";

import React, { useState, useEffect } from "react";
import { FileText, Plus, X } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ResumeListSkeleton, InlineSpinner } from "@/components/ui/LoadingSkeletons";
import { emitRouteNavigationStart } from "@/components/layout/DashboardNavigationEnhancer";
import {
  fetchResumesCached,
  getCachedResumesList,
  invalidateResumesCache,
} from "@/lib/cache/vaultClientCache";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";
import type { PdfExportMode } from "@/lib/export/pdfGenerator";
import { PdfDownloadAction } from "@/components/export/PdfDownloadAction";
import type { ResumeDoc } from "@/types/resume";

interface ResumeRecord {
  id: string;
  title: string;
  jobId: string | null;
  createdAt: string;
  updatedAt: string;
}

export default function ResumesPage() {
  const router = useRouter();
  const [resumes, setResumes] = useState<ResumeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [newTitle, setNewTitle] = useState("");
  const [creating, setCreating] = useState(false);
  const [downloadingId, setDownloadingId] = useState<string | null>(null);

  const handleDownloadPdfFromList = async (resume: ResumeRecord, mode: PdfExportMode) => {
    setDownloadingId(resume.id);
    try {
      const res = await fetchWithTimeout(`/api/v1/resumes/${resume.id}`, {}, 20_000);
      if (res.ok) {
        const json = await res.json();
        const data = json.data || json;
        const doc = (data.latestVersion?.resumeDocJson || data.documentJson) as ResumeDoc | undefined;
        if (doc) {
          const { downloadResumePdf } = await import("@/lib/export/pdfGenerator");
          downloadResumePdf(doc, { resumeTitle: resume.title, mode });
        }
      }
    } catch (err) {
      console.error("Failed to download PDF from resumes list", err);
    } finally {
      setDownloadingId(null);
    }
  };

  const fetchResumes = async (forceRefresh = false) => {
    try {
      const list = await fetchResumesCached<ResumeRecord>({ forceRefresh });
      setResumes(list);
    } catch (err) {
      console.error("Failed to load resumes", err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    const cached = getCachedResumesList<ResumeRecord>();
    if (cached) {
      setResumes(cached);
      setLoading(false);
    }
    void fetchResumes(false);
  }, []);

  const handleCreateResume = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTitle.trim()) return;

    setCreating(true);
    try {
      const res = await fetchWithTimeout(
        "/api/v1/resumes",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ title: newTitle.trim() }),
        },
        20_000,
      );

      if (res.ok) {
        const json = await res.json();
        const created = json.data || json;
        invalidateResumesCache();
        const target = `/resumes/${created.id}/edit`;
        emitRouteNavigationStart(target);
        router.push(target);
      }
    } catch (err) {
      console.error("Create resume error:", err);
    } finally {
      setCreating(false);
    }
  };

  return (
    <div>
      <header className="mb-6 flex flex-col gap-4 border-b border-rule pb-5 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h2 className="font-display text-[26px] font-semibold leading-tight tracking-tightest">
            Resumes
          </h2>
          <p className="mt-1.5 max-w-[64ch] text-[13px] leading-relaxed text-graphite">
            One document per version you would actually send. Open the editor to change a layout, tighten
            a page, or tailor the wording to a posting.
          </p>
        </div>

        <button onClick={() => setShowCreateModal(true)} className="btn btn-primary self-start sm:self-auto">
          <Plus className="h-4 w-4" strokeWidth={1.9} />
          New resume
        </button>
      </header>

      {loading && resumes.length === 0 ? (
        <ResumeListSkeleton />
      ) : resumes.length === 0 ? (
        <div className="panel px-6 py-14 text-center">
          <FileText className="mx-auto h-6 w-6 text-rule-strong" strokeWidth={1.4} />
          <h3 className="mt-3 font-display text-[18px] font-semibold">No documents yet</h3>
          <p className="mx-auto mt-2 max-w-[46ch] text-[13px] leading-relaxed text-graphite">
            Start with a job description and build a draft from experience you’ve saved. Make final edits before you export.
          </p>
          <button onClick={() => setShowCreateModal(true)} className="btn btn-primary mt-5">
            Create the first resume
          </button>
        </div>
      ) : (
        <div className="panel">
          <div className="plate-caption">
            <span>{resumes.length} documents</span>
            <span>print · docx · text</span>
          </div>
          <ul className="divide-y divide-rule">
            {resumes.map((resume) => (
              <li key={resume.id} className="group px-4 py-3.5 hover:bg-paper-alt sm:px-5">
                <div className="flex items-center gap-3">
                  <Link
                    href={`/resumes/${resume.id}/edit`}
                    className="min-w-0 flex-1"
                  >
                    <h3 className="truncate text-[14.5px] font-semibold tracking-tight group-hover:text-stamp">
                      {resume.title}
                    </h3>
                    <p className="mt-0.5 font-mono text-[11px] text-graphite">
                      edited {new Date(resume.updatedAt).toLocaleDateString()}
                    </p>
                  </Link>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <PdfDownloadAction
                      label="Download"
                      loadingLabel="Saving…"
                      isBusy={downloadingId === resume.id}
                      onDownloadPdf={(mode) => handleDownloadPdfFromList(resume, mode)}
                      onDownloadDocx={(mode) => {
                        window.location.href = `/api/v1/resumes/${resume.id}/export/docx?mode=${mode}`;
                      }}
                      onDownloadTxt={() => {
                        window.location.href = `/api/v1/resumes/${resume.id}/export/txt`;
                      }}
                      printHref={`/resumes/${resume.id}/print`}
                      buttonClassName="btn btn-sm inline-flex items-center gap-1.5"
                    />
                    <Link
                      href={`/chat?resumeId=${encodeURIComponent(resume.id)}${resume.jobId ? `&jobId=${encodeURIComponent(resume.jobId)}` : ""}`}
                      className="btn btn-sm"
                      title="Prepare for interview using this resume and linked JD"
                    >
                      Prep
                    </Link>
                    <Link href={`/resumes/${resume.id}/edit`} className="btn btn-sm btn-primary">
                      Edit
                    </Link>
                  </div>
                </div>
              </li>
            ))}
          </ul>
        </div>
      )}

      {showCreateModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4">
          <div className="w-full max-w-md border border-rule bg-sheet">
            <div className="flex items-center justify-between border-b border-rule px-5 py-3.5">
              <h2 className="font-display text-[17px] font-semibold tracking-tight">New resume</h2>
              <button onClick={() => setShowCreateModal(false)} className="btn btn-icon" aria-label="Close">
                <X className="h-4 w-4" strokeWidth={1.8} />
              </button>
            </div>

            <form onSubmit={handleCreateResume} className="space-y-4 px-5 py-5">
              <div>
                <label className="field-label">Title</label>
                <input
                  type="text"
                  required
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Senior backend engineer, 2026"
                  className="input"
                  autoFocus
                />
                <p className="mt-1.5 text-[11.5px] text-graphite">
                  Name it after the role it is for — you will keep several.
                </p>
              </div>

              <div className="flex justify-end gap-2 border-t border-rule pt-4">
                <button type="button" onClick={() => setShowCreateModal(false)} className="btn btn-quiet">
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !newTitle.trim()}
                  className="btn btn-primary inline-flex items-center gap-2"
                >
                  {creating ? (
                    <>
                      <InlineSpinner />
                      Creating…
                    </>
                  ) : (
                    "Create and open"
                  )}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
