"use client";

import React, { useRef, useState } from "react";
import { FileUp, CheckCircle2, AlertCircle } from "lucide-react";
import { InlineSpinner } from "@/components/ui/LoadingSkeletons";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";

interface JdPdfUploadButtonProps {
  onExtractedText: (text: string, meta?: { filename: string; pageCount?: number }) => void;
  className?: string;
  compact?: boolean;
  label?: string;
  busyLabel?: string;
  documentKind?: "job description" | "resume" | "document";
}

export function JdPdfUploadButton({
  onExtractedText,
  className,
  compact = false,
  label = "Upload JD PDF",
  busyLabel,
  documentKind = "job description",
}: JdPdfUploadButtonProps) {
  const inputRef = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<{ type: "ok" | "error"; text: string } | null>(null);

  const handleFile = async (file: File) => {
    if (file.size > 10 * 1024 * 1024) {
      setFeedback({ type: "error", text: `File exceeds the 10 MB limit.` });
      return;
    }

    setBusy(true);
    setFeedback(null);

    try {
      const lowerName = file.name.toLowerCase();

      if (lowerName.endsWith(".txt") || lowerName.endsWith(".md")) {
        const text = (await file.text()).trim();
        if (text.length < 10) {
          throw new Error(`Could not find readable text inside ${file.name}.`);
        }
        onExtractedText(text, { filename: file.name });
        setFeedback({ type: "ok", text: `Loaded ${text.length.toLocaleString()} chars from ${file.name}` });
        return;
      }

      if (lowerName.endsWith(".docx")) {
        const { parseDocxBuffer } = await import("@/lib/parsers/browserDocxParser");
        const buffer = await file.arrayBuffer();
        const result = await parseDocxBuffer(buffer, file.name);
        const cleanText = (result.text || "").trim();
        if (cleanText.length < 10) {
          throw new Error(`Could not extract readable text from ${file.name}.`);
        }
        onExtractedText(cleanText, { filename: file.name });
        setFeedback({ type: "ok", text: `Loaded ${cleanText.length.toLocaleString()} chars from ${file.name}` });
        return;
      }

      if (lowerName.endsWith(".pdf") || file.type === "application/pdf") {
        const { parsePdfBuffer } = await import("@/lib/parsers/browserPdfParser");
        const buffer = await file.arrayBuffer();
        const parsed = await parsePdfBuffer(buffer, file.name);
        const directText = (parsed.text || "").trim();

        if (!parsed.isScanned && directText.length >= 25) {
          onExtractedText(directText, { filename: file.name, pageCount: parsed.pageCount });
          setFeedback({
            type: "ok",
            text: `Extracted ${parsed.pageCount} page${parsed.pageCount === 1 ? "" : "s"} from ${file.name}`,
          });
          return;
        }

        // Fallback for image-only / scanned JD PDFs
        await fetchWithTimeout(
          "/api/v1/ocr/consent",
          {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify({ action: "grant" }),
          },
          10_000,
        ).catch(() => undefined);

        const formData = new FormData();
        formData.append("file", file);
        const ocrRes = await fetchWithTimeout(
          "/api/v1/ocr",
          { method: "POST", body: formData },
          60_000,
        );
        const ocrJson = await ocrRes.json().catch(() => ({}));
        if (!ocrRes.ok) {
          throw new Error(ocrJson?.error?.message || `Could not read scanned PDF "${file.name}".`);
        }
        const ocrRaw =
          ocrJson.text ||
          ocrJson.data?.text ||
          ocrJson.rawText ||
          ocrJson.data?.rawText ||
          (Array.isArray(ocrJson.items || ocrJson.data?.items)
            ? (ocrJson.items || ocrJson.data.items)
                .map((it: any) => [it.title, ...(it.bullets || [])].filter(Boolean).join("\n"))
                .join("\n\n")
            : "");
        const fallbackText = String(ocrRaw || directText).trim();
        if (fallbackText.length < 15) {
          throw new Error(`No readable ${documentKind} text found in "${file.name}".`);
        }
        onExtractedText(fallbackText, { filename: file.name, pageCount: parsed.pageCount });
        setFeedback({ type: "ok", text: `Extracted scanned ${documentKind} from ${file.name}` });
        return;
      }

      throw new Error(`Please select a .pdf, .docx, or .txt ${documentKind} file.`);
    } catch (err: any) {
      setFeedback({ type: "error", text: err?.message || `Failed to read ${documentKind} file.` });
    } finally {
      setBusy(false);
      if (inputRef.current) {
        inputRef.current.value = "";
      }
    }
  };

  return (
    <div className={className || "inline-flex flex-col items-start gap-1"}>
      <input
        ref={inputRef}
        type="file"
        accept=".pdf,.docx,.txt,.md,application/pdf"
        className="hidden"
        onChange={(e) => {
          const f = e.target.files?.[0];
          if (f) void handleFile(f);
        }}
      />
      <button
        type="button"
        disabled={busy}
        onClick={() => inputRef.current?.click()}
        className={
          compact
            ? "inline-flex items-center gap-1.5 rounded border border-rule bg-paper px-2.5 py-1.5 text-[11.5px] font-semibold text-ink hover:border-ink hover:bg-paper-deep disabled:opacity-50 transition-colors cursor-pointer"
            : "inline-flex items-center gap-1.5 rounded border border-rule bg-white px-3 py-1.5 text-xs font-semibold text-ink hover:border-ink hover:bg-paper-alt disabled:opacity-50 transition-colors cursor-pointer"
        }
        title={`Upload a ${documentKind} PDF, DOCX, or text file`}
      >
        {busy ? <InlineSpinner className="h-3.5 w-3.5" /> : <FileUp className="h-3.5 w-3.5 text-stamp" strokeWidth={1.9} />}
        <span>{busy ? (busyLabel || (documentKind === "job description" ? "Reading JD…" : "Reading file…")) : label}</span>
      </button>

      {feedback && (
        <span
          className={`inline-flex items-center gap-1 text-[11px] font-medium ${
            feedback.type === "ok" ? "text-[#315849]" : "text-red-700"
          }`}
        >
          {feedback.type === "ok" ? (
            <CheckCircle2 className="h-3 w-3 shrink-0" />
          ) : (
            <AlertCircle className="h-3 w-3 shrink-0" />
          )}
          <span className="truncate max-w-[260px]">{feedback.text}</span>
        </span>
      )}
    </div>
  );
}
