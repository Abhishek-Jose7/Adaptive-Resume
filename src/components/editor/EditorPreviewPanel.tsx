"use client";

import React, { useState, useMemo, useCallback, useEffect, useRef, useDeferredValue } from "react";
import dynamic from "next/dynamic";
import { ResumeDocStore, EditorState } from "@/lib/editor/resumeDocStore";
import { TemplateRenderer, FitMeasuredReport } from "@/components/templates/TemplateRenderer";
import { AtsLinter } from "@/lib/editor/atsLinter";
import { AutoFitLadder, getPageDimensions } from "@/lib/editor/autoFitLadder";
import { budgetResumeForOnePageA4 } from "@/lib/editor/onePageA4Budgeter";
import { downloadResumePdf, type PdfExportMode } from "@/lib/export/pdfGenerator";
import { PdfDownloadAction } from "@/components/export/PdfDownloadAction";
import { PlainTextSerializer } from "@/lib/export/plainTextSerializer";
import {
  Undo,
  Redo,
  Printer,
  FileDown,
  Download,
  ShieldCheck,
  AlertTriangle,
  Layers,
  Check,
  Share2,
  GitCompare,
  Terminal,
  Copy,
  Eye,
  Sparkles,
  SlidersHorizontal,
  X,
} from "lucide-react";
import Link from "next/link";
import type { RegenerateDraftSuccessPayload } from "@/components/editor/RegenerateDraftModal";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";

const ShareModal = dynamic(
  () => import("@/components/share/ShareModal").then((m) => m.ShareModal),
  { ssr: false }
);
const QualityGateModal = dynamic(
  () => import("@/components/export/QualityGateModal").then((m) => m.QualityGateModal),
  { ssr: false }
);
const VersionDiffModal = dynamic(
  () => import("@/components/editor/VersionDiffModal").then((m) => m.VersionDiffModal),
  { ssr: false }
);
const RegenerateDraftModal = dynamic(
  () => import("@/components/editor/RegenerateDraftModal").then((m) => m.RegenerateDraftModal),
  { ssr: false }
);

interface Props {
  store: ResumeDocStore;
  editorState: EditorState;
  resumeId: string;
  resumeTitle?: string;
  autosaveStatus: "saved" | "saving" | "conflict" | "error";
  initialVersions?: any[];
}

export function EditorPreviewPanel({
  store,
  editorState,
  resumeId,
  resumeTitle,
  autosaveStatus,
  initialVersions,
}: Props) {
  const doc = editorState.doc;
  const deferredDoc = useDeferredValue(doc);
  const templateId = doc.template?.id || "classic-ats";
  const [autoFitStep, setAutoFitStep] = useState<number>(() =>
    AutoFitLadder.recommendedStepForOnePage(doc)
  );
  const [showLintDrawer, setShowLintDrawer] = useState<boolean>(false);
  const [showShareModal, setShowShareModal] = useState<boolean>(false);
  const [showQualityGateModal, setShowQualityGateModal] = useState<boolean>(false);
  const [showVersionDiffModal, setShowVersionDiffModal] = useState<boolean>(false);
  const [showRegenerateModal, setShowRegenerateModal] = useState<boolean>(false);
  const [showMobileTools, setShowMobileTools] = useState<boolean>(false);
  const [previewLinkMode, setPreviewLinkMode] = useState<PdfExportMode>("send");
  const [regenNotice, setRegenNotice] = useState<RegenerateDraftSuccessPayload | null>(null);
  const [resumeVersions, setResumeVersions] = useState<any[]>(() => initialVersions || []);
  const [exporting, setExporting] = useState<string | null>(null);
  const [previewMode, setPreviewMode] = useState<"visual" | "ats-text">("visual");
  const [copiedAtsText, setCopiedAtsText] = useState(false);

  const viewportRef = useRef<HTMLDivElement>(null);
  const [viewportWidth, setViewportWidth] = useState<number>(0);

  useEffect(() => {
    if (initialVersions && initialVersions.length > 0) {
      setResumeVersions(initialVersions);
    }
  }, [initialVersions]);

  const loadVersions = useCallback(async (signal?: AbortSignal) => {
    try {
      const res = await fetchWithTimeout(
        `/api/v1/resumes/${resumeId}/versions`,
        { signal },
        20_000,
      );
      if (res.ok && !signal?.aborted) {
        const data = await res.json();
        setResumeVersions(Array.isArray(data) ? data : data.items || []);
      }
    } catch (err) {
      if ((err as Error)?.name !== "AbortError") {
        console.error("Failed to load resume versions:", err);
      }
    }
  }, [resumeId]);

  useEffect(() => {
    if (!resumeId || (initialVersions && initialVersions.length > 0)) return;
    const controller = new AbortController();
    void loadVersions(controller.signal);
    return () => {
      controller.abort();
    };
  }, [resumeId, initialVersions, loadVersions]);

  useEffect(() => {
    const el = viewportRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const measure = () => {
      const style = window.getComputedStyle(el);
      const padLeft = parseFloat(style.paddingLeft || "0");
      const padRight = parseFloat(style.paddingRight || "0");
      setViewportWidth(Math.max(0, el.clientWidth - padLeft - padRight));
    };
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  const lintReport = useMemo(() => AtsLinter.lint(deferredDoc), [deferredDoc]);
  const fitSettings = useMemo(() => AutoFitLadder.evaluateFit(deferredDoc, autoFitStep), [deferredDoc, autoFitStep]);
  const plainTextPreview = useMemo(
    () => (previewMode === "ats-text" ? PlainTextSerializer.serialize(deferredDoc, { mode: previewLinkMode }) : ""),
    [deferredDoc, previewMode, previewLinkMode]
  );
  const currentPageSize = doc.page?.size === "LETTER" ? "LETTER" : "A4";
  const { pageWidthPx, pageHeightPx } = getPageDimensions(doc);
  const paperRef = useRef<HTMLDivElement>(null);
  const [fitReport, setFitReport] = useState<FitMeasuredReport>({
    naturalHeightPx: pageHeightPx,
    finalHeightPx: pageHeightPx,
    pageHeightPx,
    overflows: false,
    fitZoom: 1,
  });

  const handleFitMeasured = useCallback((report: FitMeasuredReport) => {
    setFitReport((prev) =>
      prev.finalHeightPx === report.finalHeightPx &&
      prev.overflows === report.overflows &&
      prev.fitZoom === report.fitZoom
        ? prev
        : report
    );
  }, []);

  const overflowsOnePage = fitReport.overflows;
  const renderedHeightPx = fitReport.finalHeightPx;
  const currentDensityStyle: "concise" | "detailed" =
    doc.metadata?.densityStyle === "detailed" ? "detailed" : "concise";
  const handleToggleDensityStyle = () => {
    const nextStyle: "concise" | "detailed" =
      currentDensityStyle === "concise" ? "detailed" : "concise";
    const updatedDoc = budgetResumeForOnePageA4(
      {
        ...doc,
        metadata: {
          ...doc.metadata,
          densityStyle: nextStyle,
        },
      },
      { densityStyle: nextStyle, preserveOrder: true }
    );
    store.applyDocumentUpdate(updatedDoc);
    setAutoFitStep(AutoFitLadder.recommendedStepForOnePage(updatedDoc));
  };

  const handleTrimToFitOnePage = () => {
    const fitted = budgetResumeForOnePageA4(doc, { densityStyle: "concise" });
    store.applyDocumentUpdate(fitted);
    setAutoFitStep(AutoFitLadder.recommendedStepForOnePage(fitted));
  };

  const handleTemplateChange = (newTemplate: string) => {
    const nextStep = AutoFitLadder.recommendedStepForOnePage({
      ...doc,
      template: { ...doc.template, id: newTemplate },
    });
    setAutoFitStep(nextStep);
    store.setTemplateId(newTemplate);
  };

  const handleExportTxt = async () => {
    setExporting("txt");
    try {
      window.location.href = `/api/v1/resumes/${resumeId}/export/txt?mode=${previewLinkMode}`;
    } finally {
      setTimeout(() => setExporting(null), 1000);
    }
  };

  const handleExportDocx = async (mode: PdfExportMode = "send") => {
    setExporting("docx");
    try {
      window.location.href = `/api/v1/resumes/${resumeId}/export/docx?mode=${mode}`;
    } finally {
      setTimeout(() => setExporting(null), 1000);
    }
  };

  const handleDownloadPdf = (mode: PdfExportMode = "send") => {
    setExporting("pdf");
    try {
      downloadResumePdf(doc, { resumeTitle, mode });
    } finally {
      setTimeout(() => setExporting(null), 800);
    }
  };

  const handleQualityGateProceed = (format: "pdf" | "docx", mode: PdfExportMode = "send") => {
    setShowQualityGateModal(false);
    if (format === "docx") {
      handleExportDocx(mode);
    } else {
      handleDownloadPdf(mode);
    }
  };

  const paperScale =
    viewportWidth > 0 && viewportWidth < pageWidthPx ? Math.max(0.32, viewportWidth / pageWidthPx) : 1;
  const scaledPaperHeight = Math.max(pageHeightPx, renderedHeightPx) * paperScale;

  return (
    <div className="relative flex h-full flex-col overflow-hidden bg-paper-deep/40">
      <div className="shrink-0 border-b border-rule bg-sheet">
        {/* Top Row: Compact on mobile, full quick controls on md+ */}
        <div className="flex items-center justify-between gap-2 px-3 py-2">
          <div className="flex items-center gap-2 min-w-0">
            <div className="flex items-center overflow-hidden border border-rule shrink-0">
              <button
                onClick={() => store.undo()}
                disabled={editorState.past.length === 0}
                className="p-1.5 text-ink hover:bg-paper-deep disabled:opacity-30"
                title="Undo"
              >
                <Undo className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
              <span className="h-4 w-px bg-rule" />
              <button
                onClick={() => store.redo()}
                disabled={editorState.future.length === 0}
                className="p-1.5 text-ink hover:bg-paper-deep disabled:opacity-30"
                title="Redo"
              >
                <Redo className="h-3.5 w-3.5" strokeWidth={1.7} />
              </button>
            </div>

            <span className="font-mono text-[10.5px] text-graphite truncate">
              {autosaveStatus === "saving" && "saving"}
              {autosaveStatus === "saved" && "saved"}
              {autosaveStatus === "conflict" && <span className="text-marker-dark">conflict 409</span>}
              {autosaveStatus === "error" && <span className="text-alarm">save failed</span>}
            </span>
          </div>

          {/* Mobile compact controls (< 768px) */}
          <div className="flex items-center gap-1.5 md:hidden">
            <button
              type="button"
              onClick={() => setShowMobileTools((v) => !v)}
              className={`btn btn-sm inline-flex items-center gap-1 ${showMobileTools ? "border-ink bg-paper-deep" : ""}`}
            >
              <SlidersHorizontal className="h-3.5 w-3.5" strokeWidth={1.7} />
              Tools
            </button>
            <PdfDownloadAction
              label="Download"
              loadingLabel="Saving…"
              isBusy={exporting === "pdf" || exporting === "docx"}
              onDownloadPdf={(mode) => handleDownloadPdf(mode)}
              onDownloadDocx={(mode) => handleExportDocx(mode)}
              onDownloadTxt={handleExportTxt}
              printHref={`/resumes/${resumeId}/print`}
            />
          </div>

          {/* Desktop formatting controls (md+) */}
          <div className="ml-auto hidden md:flex flex-wrap items-center gap-1.5">
            <select
              value={templateId}
              onChange={(e) => handleTemplateChange(e.target.value)}
              className="border border-rule bg-sheet px-1.5 py-1 text-[11.5px] font-medium text-ink"
            >
              <option value="dense-single-page">Dense 1-Page ATS</option>
              <option value="classic-ats">Classic ATS</option>
              <option value="modern-ats">Modern ATS</option>
              <option value="minimal-executive">Minimal Executive</option>
              <option value="technical-scholar">Technical Scholar</option>
              <option value="luxurious-grid">Luxurious Grid (2-Column)</option>
              <option value="compact-engineer">Compact Engineer</option>
            </select>

            <select
              value={currentPageSize}
              onChange={(e) => store.setPageSize(e.target.value as "A4" | "LETTER")}
              className="border border-rule bg-sheet px-1.5 py-1 text-[11.5px] font-medium text-ink"
              title="Page size for PDF & DOCX"
            >
              <option value="A4">A4</option>
              <option value="LETTER">Letter</option>
            </select>

            <button
              type="button"
              onClick={() => setPreviewLinkMode((m) => (m === "send" ? "print" : "send"))}
              className={`inline-flex items-center gap-1 border px-1.5 py-1 text-[11.5px] font-medium ${
                previewLinkMode === "print"
                  ? "border-stamp bg-stamp-soft text-stamp"
                  : "border-rule bg-sheet text-ink hover:bg-paper-deep"
              }`}
              title="Preview link style: Send Links vs Print Handles"
            >
              {previewLinkMode === "print" ? "Print View" : "Send View"}
            </button>

            <button
              onClick={() => setPreviewMode((m) => (m === "visual" ? "ats-text" : "visual"))}
              className={`inline-flex items-center gap-1 border px-1.5 py-1 text-[11.5px] font-medium ${previewMode === "ats-text"
                ? "border-ink bg-ink text-cream"
                : "border-rule bg-sheet text-ink hover:bg-paper-deep"
                }`}
              title="Preview exact plain-text parse order read by ATS systems"
            >
              {previewMode === "ats-text" ? <Eye className="h-3.5 w-3.5" /> : <Terminal className="h-3.5 w-3.5 text-stamp" />}
              {previewMode === "ats-text" ? "Visual" : "ATS Parse"}
            </button>

            <button
              onClick={() => setAutoFitStep((prev) => (prev < 8 ? prev + 1 : 1))}
              className="inline-flex items-center gap-1 border border-rule bg-sheet px-1.5 py-1 text-[11.5px] font-medium text-ink hover:bg-paper-deep"
              title="Cycle the eight-step one-page fit ladder"
            >
              <Layers className="h-3.5 w-3.5 text-stamp" strokeWidth={1.7} />
              Fit {autoFitStep}/8
            </button>

            <button
              onClick={() => setShowLintDrawer(!showLintDrawer)}
              className={`inline-flex items-center gap-1 border px-1.5 py-1 text-[11.5px] font-medium ${lintReport.score >= 80
                ? "border-press/35 bg-press-soft text-press"
                : "border-marker/40 bg-marker-soft text-marker-dark"
                }`}
              title="ATS readiness report"
            >
              <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.7} />
              ATS {lintReport.score}
            </button>
          </div>
        </div>

        {/* Mobile collapsible tools drawer (< 768px) */}
        {showMobileTools && (
          <div className="border-t border-rule bg-paper px-3 py-3 space-y-2.5 md:hidden">
            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block font-mono text-[10px] uppercase text-graphite mb-1">Template</label>
                <select
                  value={templateId}
                  onChange={(e) => handleTemplateChange(e.target.value)}
                  className="w-full border border-rule bg-sheet px-2 py-1.5 text-[12px] font-medium text-ink"
                >
                  <option value="dense-single-page">Dense 1-Page ATS</option>
                  <option value="classic-ats">Classic ATS</option>
                  <option value="modern-ats">Modern ATS</option>
                  <option value="minimal-executive">Minimal Executive</option>
                  <option value="technical-scholar">Technical Scholar</option>
                  <option value="luxurious-grid">Luxurious Grid</option>
                  <option value="compact-engineer">Compact Engineer</option>
                </select>
              </div>
              <div>
                <label className="block font-mono text-[10px] uppercase text-graphite mb-1">Page &amp; Link View</label>
                <div className="flex gap-1.5">
                  <select
                    value={currentPageSize}
                    onChange={(e) => store.setPageSize(e.target.value as "A4" | "LETTER")}
                    className="flex-1 border border-rule bg-sheet px-2 py-1.5 text-[12px] font-medium text-ink"
                  >
                    <option value="A4">A4</option>
                    <option value="LETTER">Letter</option>
                  </select>
                  <button
                    type="button"
                    onClick={() => setPreviewLinkMode((m) => (m === "send" ? "print" : "send"))}
                    className="border border-rule bg-sheet px-2 py-1.5 text-[11px] font-medium text-ink"
                  >
                    {previewLinkMode === "print" ? "Print View" : "Send View"}
                  </button>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setShowMobileTools(false);
                  setShowRegenerateModal(true);
                }}
                className="btn btn-sm"
              >
                <Sparkles className="h-3.5 w-3.5 text-stamp" /> Regenerate
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileTools(false);
                  setShowLintDrawer(!showLintDrawer);
                }}
                className="btn btn-sm"
              >
                <ShieldCheck className="h-3.5 w-3.5 text-press" /> ATS {lintReport.score}
              </button>
              <button
                type="button"
                onClick={() => setAutoFitStep((prev) => (prev < 8 ? prev + 1 : 1))}
                className="btn btn-sm"
              >
                <Layers className="h-3.5 w-3.5" /> Fit {autoFitStep}/8
              </button>
              <button
                type="button"
                onClick={() => setPreviewMode((m) => (m === "visual" ? "ats-text" : "visual"))}
                className="btn btn-sm"
              >
                <Terminal className="h-3.5 w-3.5" /> {previewMode === "ats-text" ? "Visual" : "ATS Parse"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileTools(false);
                  setShowVersionDiffModal(true);
                }}
                className="btn btn-sm"
              >
                <GitCompare className="h-3.5 w-3.5" /> Versions
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileTools(false);
                  setShowShareModal(true);
                }}
                className="btn btn-sm"
              >
                <Share2 className="h-3.5 w-3.5" /> Share
              </button>
              <button
                type="button"
                onClick={handleToggleDensityStyle}
                className="btn btn-sm"
                title="Switch between concise 1-page density and detailed density"
              >
                {currentDensityStyle === "concise" ? "Concise 1P" : "Detailed"}
              </button>
              <button
                type="button"
                onClick={() => {
                  setShowMobileTools(false);
                  setShowQualityGateModal(true);
                }}
                className="btn btn-sm"
              >
                <ShieldCheck className="h-3.5 w-3.5" /> Quality gate
              </button>
            </div>
          </div>
        )}

        {/* Desktop actions row (md+) */}
        <div className="no-scrollbar hidden md:flex items-center gap-1.5 overflow-x-auto border-t border-rule px-3 py-1.5">
          <button
            type="button"
            onClick={() => setShowRegenerateModal(true)}
            className="btn btn-sm border-stamp/50 bg-paper text-ink hover:bg-paper-deep"
            title="Regenerate this draft with custom instructions"
          >
            <Sparkles className="h-3.5 w-3.5 text-stamp" strokeWidth={1.8} />
            Regenerate draft
          </button>
          <button onClick={() => setShowVersionDiffModal(true)} className="btn btn-sm">
            <GitCompare className="h-3.5 w-3.5" strokeWidth={1.7} />
            Versions
          </button>
          <button
            type="button"
            onClick={handleToggleDensityStyle}
            className="btn btn-sm"
            title="Switch between concise 1-page density and detailed density"
          >
            {currentDensityStyle === "concise" ? "Concise 1P" : "Detailed"}
          </button>
          <button onClick={() => setShowQualityGateModal(true)} className="btn btn-sm">
            <ShieldCheck className="h-3.5 w-3.5" strokeWidth={1.7} />
            Quality gate
          </button>
          <PdfDownloadAction
            label="Download"
            loadingLabel="Saving…"
            isBusy={exporting === "pdf" || exporting === "docx"}
            onDownloadPdf={(mode) => handleDownloadPdf(mode)}
            onDownloadDocx={(mode) => handleExportDocx(mode)}
            onDownloadTxt={handleExportTxt}
            printHref={`/resumes/${resumeId}/print`}
          />
          <Link href={`/resumes/${resumeId}/print`} target="_blank" className="btn btn-sm">
            <Printer className="h-3.5 w-3.5" strokeWidth={1.7} />
            Print
          </Link>
          <button onClick={() => setShowShareModal(true)} className="btn btn-sm">
            <Share2 className="h-3.5 w-3.5" strokeWidth={1.7} />
            Share
          </button>
          <button onClick={() => handleExportDocx("send")} disabled={exporting === "docx"} className="btn btn-sm">
            <FileDown className="h-3.5 w-3.5" strokeWidth={1.7} />
            DOCX
          </button>
          <button onClick={handleExportTxt} disabled={exporting === "txt"} className="btn btn-sm">
            <Download className="h-3.5 w-3.5" strokeWidth={1.7} />
            Text
          </button>
        </div>
      </div>

      {showShareModal && (
        <ShareModal
          resumeVersionId={doc.versionId || resumeId}
          isOpen={showShareModal}
          onClose={() => setShowShareModal(false)}
          previewDoc={doc}
        />
      )}

      {showQualityGateModal && (
        <QualityGateModal
          isOpen={showQualityGateModal}
          onClose={() => setShowQualityGateModal(false)}
          resumeId={resumeId}
          currentDoc={doc}
          onProceedExport={handleQualityGateProceed}
        />
      )}

      {showVersionDiffModal && (
        <VersionDiffModal
          isOpen={showVersionDiffModal}
          onClose={() => setShowVersionDiffModal(false)}
          resumeId={resumeId}
          versions={resumeVersions}
          onRestoreVersion={async (vId) => {
            const res = await fetchWithTimeout(
              `/api/v1/resume-versions/${vId}/restore`,
              { method: "POST" },
              20_000,
            );
            if (res.ok) {
              const json = await res.json();
              const restored = json?.data ?? json;
              if (restored?.resumeDocJson) {
                store.setDocument(restored.resumeDocJson);
              }
              await loadVersions();
            }
          }}
          onBranchCreated={loadVersions}
        />
      )}

      {showRegenerateModal && (
        <RegenerateDraftModal
          isOpen={showRegenerateModal}
          onClose={() => setShowRegenerateModal(false)}
          resumeId={resumeId}
          currentDoc={doc}
          onSuccess={(payload) => {
            store.applyDocumentUpdate(payload.document);
            setAutoFitStep(AutoFitLadder.recommendedStepForOnePage(payload.document));
            setRegenNotice(payload);
          }}
        />
      )}

      <div ref={viewportRef} className="flex flex-1 justify-center overflow-y-auto p-3 sm:p-6">
        <div className="relative w-full" style={{ maxWidth: `${pageWidthPx}px` }}>
          {regenNotice && (
            <div className="mb-3 border border-stamp/40 bg-sheet px-3 py-2.5 text-[12px] shadow-sm">
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="inline-flex items-center gap-1 font-semibold text-ink">
                      <Sparkles className="h-3.5 w-3.5 text-stamp" />
                      Draft updated
                    </span>
                    <span className="border border-rule bg-paper-alt px-1.5 py-0.5 font-mono text-[10px] text-graphite">
                      {regenNotice.providerLabel}
                    </span>
                  </div>
                  <p className="mt-1 text-graphite leading-snug">{regenNotice.changeSummary}</p>
                  {regenNotice.fallbackReason && (
                    <p className="mt-0.5 font-mono text-[10.5px] text-marker-dark">
                      {regenNotice.fallbackReason}
                    </p>
                  )}
                </div>
                <div className="flex shrink-0 items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      store.undo();
                      setRegenNotice(null);
                    }}
                    disabled={editorState.past.length === 0}
                    className="rounded border border-rule bg-paper px-2 py-0.5 text-[11px] font-medium text-ink hover:bg-paper-deep disabled:opacity-40"
                  >
                    Undo
                  </button>
                  <button
                    type="button"
                    onClick={() => setRegenNotice(null)}
                    className="p-0.5 text-graphite hover:text-ink"
                    aria-label="Dismiss notice"
                  >
                    <X className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            </div>
          )}

          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 border border-rule bg-sheet px-2.5 py-1.5 text-[11.5px]">
            <span className={overflowsOnePage ? "text-marker-dark font-medium" : "text-press font-medium"}>
              {overflowsOnePage
                ? `Exceeds 1 ${currentPageSize} page (${Math.round((renderedHeightPx / pageHeightPx) * 100)}% height)`
                : `Fits 1 ${currentPageSize} page · ${fitSettings.stepDescription}`}
            </span>
            <div className="flex items-center gap-2">
              {overflowsOnePage && (
                <button
                  type="button"
                  onClick={handleTrimToFitOnePage}
                  className="rounded border border-ink bg-ink px-2 py-0.5 text-[11px] font-semibold text-cream hover:opacity-90"
                >
                  Trim to fit 1 {currentPageSize} page
                </button>
              )}
              {autoFitStep > 1 && (
                <button
                  type="button"
                  onClick={() => setAutoFitStep(1)}
                  className="shrink-0 font-medium text-stamp underline decoration-stamp/30 underline-offset-2"
                >
                  Reset fit
                </button>
              )}
            </div>
          </div>

          {previewMode === "ats-text" ? (
            <div className="border border-rule bg-sheet p-5 shadow-plate space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 border-b border-rule pb-3">
                <div>
                  <h3 className="font-display text-[15px] font-semibold text-ink">
                    Real-Time ATS &amp; Plain-Text Export Simulation
                  </h3>
                  <p className="text-[11.5px] text-graphite">
                    Exact linear text order parsed by recruiter ATS tools and `.txt` export ({plainTextPreview.split(/\s+/).filter(Boolean).length} words · {currentPageSize}).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    navigator.clipboard.writeText(plainTextPreview);
                    setCopiedAtsText(true);
                    setTimeout(() => setCopiedAtsText(false), 1800);
                  }}
                  className="btn btn-sm"
                >
                  {copiedAtsText ? <Check className="h-3.5 w-3.5 text-press" /> : <Copy className="h-3.5 w-3.5" />}
                  {copiedAtsText ? "Copied" : "Copy text"}
                </button>
              </div>
              <pre className="whitespace-pre-wrap break-words font-mono text-[11.5px] leading-relaxed text-ink bg-paper p-4 border border-rule">
                {plainTextPreview}
              </pre>
            </div>
          ) : (
            <div
              className="mx-auto overflow-hidden"
              style={
                paperScale < 1
                  ? {
                      width: `${Math.floor(pageWidthPx * paperScale)}px`,
                      height: `${Math.ceil(scaledPaperHeight)}px`,
                    }
                  : { width: "100%", maxWidth: `${pageWidthPx}px` }
              }
            >
              <div
                ref={paperRef}
                className="relative bg-sheet shadow-plate"
                style={
                  paperScale < 1
                    ? {
                        width: `${pageWidthPx}px`,
                        transform: `scale(${paperScale})`,
                        transformOrigin: "top left",
                      }
                    : undefined
                }
              >
                <TemplateRenderer
                  doc={deferredDoc}
                  templateId={templateId}
                  fontSizePt={fitSettings.fontSizePt}
                  lineHeight={fitSettings.lineHeight}
                  sectionGapRem={fitSettings.sectionGapRem}
                  marginInches={fitSettings.marginInches}
                  fitOnePage={true}
                  linkDisplayMode={previewLinkMode}
                  onFitMeasured={handleFitMeasured}
                  onElementClick={(section, id) => store.setActiveLocation(section, id)}
                />
                {overflowsOnePage && (
                  <div
                    aria-hidden="true"
                    className="pointer-events-none absolute inset-x-0 border-t-2 border-dashed border-alarm/60"
                    style={{ top: `${pageHeightPx}px` }}
                  >
                    <span className="ml-2 -mt-2.5 inline-block bg-alarm px-1.5 py-0.5 font-mono text-[9.5px] font-semibold uppercase tracking-wide text-white">
                      End of {currentPageSize} Page 1
                    </span>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>

      {showLintDrawer && (
        <div className="absolute inset-y-0 right-0 z-20 flex w-full max-w-[320px] flex-col overflow-y-auto border-l border-rule bg-sheet p-4">
          <div className="flex items-center justify-between border-b border-rule pb-2">
            <h3 className="font-display text-[15px] font-semibold tracking-tight">ATS readiness</h3>
            <button
              onClick={() => setShowLintDrawer(false)}
              className="btn btn-icon text-[15px] leading-none"
              aria-label="Close report"
            >
              ×
            </button>
          </div>

          <div className="mt-3 flex items-baseline gap-2 border border-rule px-3 py-2">
            <span className="font-display text-[30px] font-semibold leading-none tracking-tightest">
              {lintReport.score}
            </span>
            <span className="font-mono text-[10.5px] text-graphite">/ 100 parseable</span>
          </div>

          <div className="mt-4 space-y-2">
            <h4 className="text-[12px] font-semibold">
              Fixes ({lintReport.issues.length})
            </h4>
            {lintReport.issues.length === 0 ? (
              <p className="text-[12px] text-press">No issues found.</p>
            ) : (
              lintReport.issues.map((iss) => (
                <div
                  key={iss.id}
                  className={`border px-2.5 py-2 text-[11.5px] ${iss.severity === "error"
                    ? "border-alarm/35 bg-alarm-soft text-alarm"
                    : "border-marker/40 bg-marker-soft text-marker-dark"
                    }`}
                >
                  <div className="flex items-center gap-1 font-medium">
                    <AlertTriangle className="h-3 w-3" strokeWidth={1.8} />
                    {iss.rule}
                  </div>
                  <p className="mt-0.5 leading-relaxed text-ink">{iss.message}</p>
                </div>
              ))
            )}
          </div>

          <div className="mt-4 space-y-1 border-t border-rule pt-3">
            <h4 className="text-[11.5px] font-semibold">Passing</h4>
            <ul className="space-y-1">
              {lintReport.passedChecks.map((chk, idx) => (
                <li key={idx} className="flex items-start gap-1 text-[11.5px] text-press">
                  <Check className="mt-0.5 h-3 w-3 shrink-0" strokeWidth={2} />
                  {chk}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
