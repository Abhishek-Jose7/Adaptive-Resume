"use client";

import React, { useState, useRef, useEffect } from "react";
import { Download, ChevronDown, Send, Printer, FileText } from "lucide-react";
import type { PdfExportMode } from "@/lib/export/pdfGenerator";

interface PdfDownloadActionProps {
  onDownloadPdf: (mode: PdfExportMode) => void;
  onDownloadDocx?: (mode: PdfExportMode) => void;
  onDownloadTxt?: () => void;
  printHref?: string;
  label?: string;
  loadingLabel?: string;
  isBusy?: boolean;
  align?: "left" | "right";
  buttonClassName?: string;
  size?: "sm" | "md";
}

export function PdfDownloadAction({
  onDownloadPdf,
  onDownloadDocx,
  onDownloadTxt,
  printHref,
  label = "Download",
  loadingLabel = "Preparing…",
  isBusy = false,
  align = "right",
  buttonClassName,
  size = "sm",
}: PdfDownloadActionProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    document.addEventListener("pointerdown", handlePointerDown);
    document.addEventListener("keydown", handleKeyDown);
    return () => {
      document.removeEventListener("pointerdown", handlePointerDown);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  return (
    <div ref={rootRef} className="relative inline-block shrink-0">
      <button
        type="button"
        disabled={isBusy}
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        className={
          buttonClassName ||
          `btn ${size === "sm" ? "btn-sm" : ""} btn-primary inline-flex items-center gap-1.5`
        }
      >
        <Download className="h-3.5 w-3.5 shrink-0" strokeWidth={1.8} />
        <span>{isBusy ? loadingLabel : label}</span>
        <ChevronDown
          className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-180" : ""}`}
          strokeWidth={1.8}
        />
      </button>

      {open && (
        <div
          role="menu"
          className={`absolute ${
            align === "left" ? "left-0" : "right-0"
          } mt-1.5 w-72 max-w-[calc(100vw-24px)] z-50 rounded-lg border border-rule bg-sheet shadow-plate p-1.5 text-ink`}
        >
          <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-graphite">
            Choose PDF format
          </div>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onDownloadPdf("send");
            }}
            className="w-full text-left flex items-start gap-2.5 rounded-md px-2.5 py-2.5 hover:bg-stamp-soft transition-colors"
          >
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md bg-stamp/10 text-stamp">
              <Send className="h-3.5 w-3.5" strokeWidth={1.9} />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-ink">Download to Send</div>
              <p className="text-[11px] text-graphite leading-snug mt-0.5">
                Clickable GitHub, LinkedIn &amp; project links for applications and email.
              </p>
            </div>
          </button>

          <button
            type="button"
            role="menuitem"
            onClick={() => {
              setOpen(false);
              onDownloadPdf("print");
            }}
            className="w-full text-left flex items-start gap-2.5 rounded-md px-2.5 py-2.5 hover:bg-paper-deep transition-colors"
          >
            <div className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-md border border-rule bg-paper text-ink">
              <Printer className="h-3.5 w-3.5" strokeWidth={1.8} />
            </div>
            <div className="min-w-0">
              <div className="text-[12.5px] font-semibold text-ink">Download to Print</div>
              <p className="text-[11px] text-graphite leading-snug mt-0.5">
                Paper-ready text (e.g. GitHub - username), no raw URLs or hyperlinks.
              </p>
            </div>
          </button>

          {(onDownloadDocx || onDownloadTxt || printHref) && (
            <div className="mt-1 border-t border-rule pt-1.5 px-2 pb-1 space-y-1">
              {onDownloadDocx && (
                <div className="flex items-center justify-between gap-2 py-1">
                  <span className="text-[11px] font-medium text-graphite">Word (.docx)</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onDownloadDocx("send");
                      }}
                      className="px-2 py-1 text-[11px] font-semibold rounded border border-rule bg-paper hover:bg-stamp-soft text-ink"
                    >
                      Send
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onDownloadDocx("print");
                      }}
                      className="px-2 py-1 text-[11px] font-semibold rounded border border-rule bg-paper hover:bg-paper-deep text-ink"
                    >
                      Print
                    </button>
                  </div>
                </div>
              )}

              {(onDownloadTxt || printHref) && (
                <div className="flex items-center gap-2 pt-0.5">
                  {printHref && (
                    <a
                      href={printHref}
                      target="_blank"
                      rel="noreferrer"
                      onClick={() => setOpen(false)}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border border-rule hover:bg-paper-deep text-ink"
                    >
                      <Printer className="h-3 w-3" /> Print Preview
                    </a>
                  )}
                  {onDownloadTxt && (
                    <button
                      type="button"
                      onClick={() => {
                        setOpen(false);
                        onDownloadTxt();
                      }}
                      className="flex-1 inline-flex items-center justify-center gap-1 px-2 py-1.5 text-[11px] font-medium rounded border border-rule hover:bg-paper-deep text-ink"
                    >
                      <FileText className="h-3 w-3" /> Plain Text
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
