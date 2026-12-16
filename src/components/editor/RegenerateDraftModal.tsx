"use client";

import React, { useState, useEffect } from "react";
import { Sparkles, X, AlertCircle } from "lucide-react";
import { ResumeDoc } from "@/types/resume";
import { InlineSpinner } from "@/components/ui/LoadingSkeletons";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";

export interface RegenerateDraftSuccessPayload {
  document: ResumeDoc;
  changeSummary: string;
  appliedPoints: string[];
  engine: "ai" | "deterministic";
  model: string;
  providerLabel: string;
  fallbackReason?: string | null;
}

interface RegenerateDraftModalProps {
  isOpen: boolean;
  onClose: () => void;
  resumeId: string;
  currentDoc: ResumeDoc;
  onSuccess: (payload: RegenerateDraftSuccessPayload) => void;
}

const QUICK_DIRECTIONS = [
  "Condense bullets to fit cleanly on 1 page",
  "Focus more on backend systems, APIs & databases",
  "Highlight AI, LLMs, RAG & retrieval work",
  "Put Projects before Experience",
  "Strengthen action verbs & measurable outcomes",
  "Keep summary concise and direct",
];

export function RegenerateDraftModal({
  isOpen,
  onClose,
  resumeId,
  currentDoc,
  onSuccess,
}: RegenerateDraftModalProps) {
  const [instruction, setInstruction] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (isOpen) {
      setError(null);
    }
  }, [isOpen]);

  if (!isOpen) return null;

  const appendSuggestion = (point: string) => {
    setInstruction((prev) => {
      const trimmed = prev.trim();
      if (!trimmed) return point;
      if (trimmed.toLowerCase().includes(point.toLowerCase())) return prev;
      return `${trimmed}. ${point}`;
    });
  };

  const handleSubmit = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    if (submitting) return;

    setSubmitting(true);
    setError(null);
    try {
      const res = await fetchWithTimeout(
        `/api/v1/resumes/${resumeId}/regenerate`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            instruction: instruction.trim(),
            currentDoc,
          }),
        },
        60_000,
      );

      const json = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(json?.error?.message || "Could not regenerate draft right now.");
      }

      const payload = (json?.data ?? json) as RegenerateDraftSuccessPayload;
      if (!payload?.document) {
        throw new Error("Regeneration did not return an updated draft.");
      }

      onSuccess(payload);
      setInstruction("");
      onClose();
    } catch (err: any) {
      setError(err?.message || "Something went wrong while regenerating the draft.");
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="regenerate-draft-title"
    >
      <div className="w-full max-w-lg border border-rule bg-sheet shadow-plate">
        <div className="flex items-start justify-between border-b border-rule px-5 py-3.5">
          <div>
            <h2
              id="regenerate-draft-title"
              className="flex items-center gap-2 font-display text-[17px] font-semibold tracking-tight text-ink"
            >
              <Sparkles className="h-4 w-4 text-stamp" strokeWidth={1.8} />
              Regenerate draft
            </h2>
            <p className="mt-0.5 text-[12px] text-graphite">
              Specify what to change, reorder, emphasize, or tighten — grounded in your Career Vault.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={submitting}
            className="btn btn-icon"
            aria-label="Close"
          >
            <X className="h-4 w-4" strokeWidth={1.8} />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="space-y-4 px-5 py-4">
          <div>
            <label htmlFor="regenerate-instruction-input" className="field-label">
              What exactly should change?
            </label>
            <textarea
              id="regenerate-instruction-input"
              rows={4}
              value={instruction}
              onChange={(e) => setInstruction(e.target.value)}
              onKeyDown={(e) => {
                if ((e.metaKey || e.ctrlKey) && e.key === "Enter") {
                  e.preventDefault();
                  void handleSubmit();
                }
              }}
              placeholder="e.g. Move Projects above Experience, feature ideOS first with emphasis on topological parsing, make summary 2 crisp sentences, and tighten bullets to fit 1 page."
              maxLength={2000}
              disabled={submitting}
              autoFocus
              className="textarea text-[13px] leading-relaxed"
            />
            <div className="mt-1 flex items-center justify-between text-[11px] text-graphite">
              <span>Leave blank for a clean general regeneration, or specify exact changes.</span>
              <span className="font-mono">{instruction.length}/2000</span>
            </div>
          </div>

          <div>
            <span className="mb-1.5 block font-mono text-[10.5px] font-semibold uppercase tracking-wide text-graphite">
              Quick directions
            </span>
            <div className="flex flex-wrap gap-1.5">
              {QUICK_DIRECTIONS.map((dir) => (
                <button
                  key={dir}
                  type="button"
                  disabled={submitting}
                  onClick={() => appendSuggestion(dir)}
                  className="border border-rule bg-paper-alt px-2.5 py-1 text-[11px] font-medium text-ink transition-colors hover:border-stamp hover:bg-sheet disabled:opacity-50"
                >
                  + {dir}
                </button>
              ))}
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 border border-alarm/35 bg-alarm-soft px-3 py-2 text-[12px] text-alarm">
              <AlertCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-between border-t border-rule pt-4">
            <span className="font-mono text-[10.5px] text-graphite">Ctrl/⌘ + Enter · Undoable</span>
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={submitting}
                className="btn btn-quiet"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={submitting}
                className="btn btn-primary inline-flex items-center gap-1.5"
              >
                {submitting ? (
                  <>
                    <InlineSpinner />
                    Regenerating draft…
                  </>
                ) : (
                  <>
                    <Sparkles className="h-3.5 w-3.5" strokeWidth={1.8} />
                    Regenerate draft
                  </>
                )}
              </button>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
}
