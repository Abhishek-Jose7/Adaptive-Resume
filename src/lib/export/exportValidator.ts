import JSZip from "jszip";
import type { ResumeDoc } from "@/types/resume";
import { normalizeResumeForExport } from "@/lib/export/docNormalizer";
import { formatLinkForExport, type ExportLinkMode } from "@/lib/export/linkUtils";
import { parsePdfBuffer } from "@/lib/parsers/browserPdfParser";

export interface ExportValidationReport {
  format: "pdf" | "docx";
  mode: ExportLinkMode;
  passed: boolean;
  pageCount: number;
  targetPageCount: number;
  withinPageBudget: boolean;
  hasSelectableText: boolean;
  readingOrderValid: boolean;
  hyperlinksValid: boolean;
  whitespaceBalance: "balanced" | "sparse" | "overcrowded";
  extractedCharCount: number;
  presentSections: string[];
  missingSections: string[];
  missingItems: string[];
  missingHyperlinks: string[];
  duplicateLines: string[];
  rawUrlLeaksInPrint: string[];
  clippingOrOverflowIssues: string[];
  criticalIssues: string[];
  warnings: string[];
  extractedText: string;
  extractedUrls: string[];
}

function normalizeTextForSearch(text: string): string {
  return text
    .toLowerCase()
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\s+/g, " ")
    .trim();
}

function normalizeUrlForComparison(url: string): string {
  return url
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\/(www\.)?/, "")
    .replace(/\/+$/, "");
}

function findHeadingOffset(rawExtractedText: string, candidates: string[]): number {
  const lines = rawExtractedText.split(/\r?\n/);
  let cursor = 0;

  // First pass: exact standalone heading lines (case-insensitive, short line <= 48 chars)
  for (const rawLine of lines) {
    const cleanLine = rawLine.trim().replace(/[:\-–—]+$/, "").trim();
    const lowerLine = cleanLine.toLowerCase();
    if (cleanLine.length <= 48 && candidates.some((c) => lowerLine === c.toLowerCase())) {
      return cursor;
    }
    cursor += rawLine.length + 1;
  }

  // Second pass: uppercase headings embedded by PDF stream extraction
  for (const label of candidates) {
    const upperIdx = rawExtractedText.indexOf(label.toUpperCase());
    if (upperIdx >= 0) return upperIdx;
  }

  // Final fallback: word-boundary line search
  const norm = normalizeTextForSearch(rawExtractedText);
  for (const label of candidates) {
    const escaped = label.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const m = norm.match(new RegExp(`(?:^|\\s)${escaped}(?=\\s|:|$)`));
    if (m && typeof m.index === "number") return m.index;
  }
  return -1;
}

/**
 * Validates a generated PDF binary via full PDF.js extraction:
 * checks selectable text, section coverage, reading order, duplicate lines,
 * clipping/overflow, clickable link annotations, raw print-mode URL leaks, and page count.
 */
export async function validatePdfExport(
  pdfBytes: Uint8Array | ArrayBuffer,
  doc: ResumeDoc,
  options?: { mode?: ExportLinkMode }
): Promise<ExportValidationReport> {
  const mode: ExportLinkMode = options?.mode === "print" ? "print" : "send";
  const normalized = normalizeResumeForExport(doc);
  const targetPageCount = Math.max(1, doc.page?.targetPages || 1);

  const bytes =
    pdfBytes instanceof Uint8Array
      ? pdfBytes
      : new Uint8Array(pdfBytes);

  const headerSig = String.fromCharCode(...bytes.slice(0, 5));
  if (headerSig !== "%PDF-") {
    return {
      format: "pdf",
      mode,
      passed: false,
      pageCount: 0,
      targetPageCount,
      withinPageBudget: false,
      hasSelectableText: false,
      readingOrderValid: false,
      hyperlinksValid: false,
      whitespaceBalance: "sparse",
      extractedCharCount: 0,
      presentSections: [],
      missingSections: ["All"],
      missingItems: ["PDF binary header invalid"],
      missingHyperlinks: [],
      duplicateLines: [],
      rawUrlLeaksInPrint: [],
      clippingOrOverflowIssues: ["Invalid %PDF- header"],
      criticalIssues: ["Generated file is not a valid PDF document."],
      warnings: [],
      extractedText: "",
      extractedUrls: [],
    };
  }

  const parsed = await parsePdfBuffer(bytes, "exported-resume.pdf");
  const extractedText = parsed.text || "";
  const normText = normalizeTextForSearch(extractedText);
  const extractedUrls = parsed.extractedLinks || [];
  const extractedUrlSet = new Set(extractedUrls.map(normalizeUrlForComparison));

  const criticalIssues: string[] = [];
  const warnings: string[] = [];
  const presentSections: string[] = [];
  const missingSections: string[] = [];
  const missingItems: string[] = [];
  const duplicateLines: string[] = [];
  const clippingOrOverflowIssues: string[] = [];

  const hasSelectableText = !parsed.isScanned && extractedText.trim().length >= 80;
  if (!hasSelectableText) {
    criticalIssues.push("PDF lacks selectable extracted text or appears image-based.");
  }

  const expectedSections: Array<{ key: string; headings: string[]; required: boolean }> = [
    ...(normalized.skills.length > 0
      ? [{ key: "skills", headings: ["technical skills", "skills"], required: true }]
      : []),
    ...(normalized.experiences.length > 0
      ? [{ key: "experience", headings: ["experience", "professional experience"], required: true }]
      : []),
    ...(normalized.projects.length > 0
      ? [{ key: "projects", headings: ["projects", "selected projects"], required: true }]
      : []),
    ...(normalized.educations.length > 0
      ? [{ key: "education", headings: ["education"], required: true }]
      : []),
    ...(normalized.awards.length > 0 || normalized.certifications.length > 0
      ? [
          {
            key: "certifications",
            headings: ["achievements & certifications", "certifications", "awards"],
            required: false,
          },
        ]
      : []),
  ];

  // Check section presence & reading order respecting orderedSectionTypes
  const orderMap = new Map(normalized.orderedSectionTypes.map((t, i) => [t, i]));
  const orderedExpected = [...expectedSections].sort(
    (a, b) => (orderMap.get(a.key) ?? 99) - (orderMap.get(b.key) ?? 99)
  );

  const detectedOffsets: Array<{ key: string; offset: number }> = [];
  for (const sec of orderedExpected) {
    const offset = findHeadingOffset(extractedText, sec.headings);
    if (offset >= 0) {
      presentSections.push(sec.key);
      detectedOffsets.push({ key: sec.key, offset });
    } else if (sec.required) {
      missingSections.push(sec.key);
      criticalIssues.push(`Expected section "${sec.key}" missing from extracted PDF text.`);
    }
  }

  let readingOrderValid = true;
  for (let i = 1; i < detectedOffsets.length; i++) {
    if (detectedOffsets[i].offset < detectedOffsets[i - 1].offset) {
      readingOrderValid = false;
      criticalIssues.push(
        `Reading order mismatch: "${detectedOffsets[i].key}" appears before "${detectedOffsets[i - 1].key}".`
      );
    }
  }

  // Verify candidate name + core items rendered (not clipped/dropped off bottom of page!)
  const candidateName = normalized.candidateName.trim();
  if (candidateName && !normText.includes(normalizeTextForSearch(candidateName))) {
    missingItems.push(candidateName);
    criticalIssues.push(`Candidate name "${candidateName}" missing from extracted PDF text.`);
  }

  for (const exp of normalized.experiences) {
    if (exp.position && !normText.includes(normalizeTextForSearch(exp.position))) {
      missingItems.push(exp.position);
    }
    if (exp.company && !normText.includes(normalizeTextForSearch(exp.company))) {
      missingItems.push(exp.company);
    }
  }
  for (const proj of normalized.projects) {
    if (proj.name && !normText.includes(normalizeTextForSearch(proj.name))) {
      missingItems.push(proj.name);
    }
  }
  for (const edu of normalized.educations) {
    if (edu.institution && !normText.includes(normalizeTextForSearch(edu.institution))) {
      missingItems.push(edu.institution);
    }
  }
  if (missingItems.length > 0) {
    clippingOrOverflowIssues.push(`Missing/clipped items in PDF render: ${missingItems.join(", ")}`);
    warnings.push(`Some resume items were omitted or clipped on PDF page(s): ${missingItems.join(", ")}`);
  }

  // Check duplicate consecutive lines and split compound technical terms / orphan fragments
  const splitTechMatch = extractedText.match(
    /\b(?:JSON-RPC|HTTP|OAuth|React|Vue|Cloudflare|Scikit|Machine|Next)\s*\n\s*(?:\d+(?:\.\d+)?|D1|R2|Workers|Learning)\b/gi
  );
  if (splitTechMatch && splitTechMatch.length > 0) {
    const cleanedSplits = splitTechMatch.map((s) => s.replace(/\s*\n\s*/, " "));
    clippingOrOverflowIssues.push(`Split compound technical term across line break: ${cleanedSplits.join(", ")}`);
    criticalIssues.push(`Technical terms split across wrapped PDF lines: ${cleanedSplits.join(", ")}`);
  }

  const allRawLines = extractedText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  for (const orphanCandidate of allRawLines) {
    if (
      orphanCandidate.length <= 6 &&
      /^(?:v?\d+(?:\.\d+)+|2\.0|D1|R2|\|)\.?$/i.test(orphanCandidate)
    ) {
      clippingOrOverflowIssues.push(`Orphan wrapped fragment: "${orphanCandidate}"`);
      criticalIssues.push(`Orphan wrapped fragment detected on its own PDF line: "${orphanCandidate}"`);
    }
  }

  const rawLines = extractedText
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 18);
  for (let i = 1; i < rawLines.length; i++) {
    if (rawLines[i].toLowerCase() === rawLines[i - 1].toLowerCase()) {
      duplicateLines.push(rawLines[i]);
    }
  }
  if (duplicateLines.length > 0) {
    warnings.push(`Detected ${duplicateLines.length} duplicate line(s) in extracted PDF.`);
  }

  // Hyperlink & print-mode URL checks
  const expectedSendUrls: string[] = [];
  for (const link of normalized.links) {
    const fmt = formatLinkForExport(link, mode);
    if (fmt?.url) expectedSendUrls.push(fmt.url);
  }
  for (const proj of normalized.projects) {
    if (proj.url) expectedSendUrls.push(proj.url);
  }

  const missingHyperlinks: string[] = [];
  const rawUrlLeaksInPrint: string[] = [];

  if (mode === "send") {
    for (const url of expectedSendUrls) {
      if (!extractedUrlSet.has(normalizeUrlForComparison(url))) {
        missingHyperlinks.push(url);
      }
    }
  } else {
    // Print mode must not leak raw https:// URLs in text or render broken link text
    const leakedUrls = extractedText.match(/https?:\/\/[^\s|]+/gi) || [];
    rawUrlLeaksInPrint.push(...leakedUrls);
    if (leakedUrls.length > 0) {
      criticalIssues.push(`Print-mode PDF leaked raw URL text: ${leakedUrls.join(", ")}`);
    }
  }

  if (missingHyperlinks.length > 0) {
    criticalIssues.push(`Send-mode PDF missing clickable URI annotations for: ${missingHyperlinks.join(", ")}`);
  }

  const withinPageBudget = parsed.pageCount <= targetPageCount;
  if (!withinPageBudget) {
    clippingOrOverflowIssues.push(
      `PDF spilled onto ${parsed.pageCount} page(s), exceeding target ${targetPageCount} page(s).`
    );
    warnings.push(`Page overflow: ${parsed.pageCount} pages vs target ${targetPageCount}.`);
  }

  const extractedCharCount = extractedText.replace(/\s+/g, " ").trim().length;
  const charsPerPage = extractedCharCount / Math.max(1, parsed.pageCount);
  const whitespaceBalance: ExportValidationReport["whitespaceBalance"] =
    charsPerPage < 1500 ? "sparse" : charsPerPage > 4800 ? "overcrowded" : "balanced";

  const hyperlinksValid =
    mode === "send" ? missingHyperlinks.length === 0 : rawUrlLeaksInPrint.length === 0;

  const passed =
    criticalIssues.length === 0 &&
    hasSelectableText &&
    readingOrderValid &&
    hyperlinksValid &&
    missingSections.length === 0;

  return {
    format: "pdf",
    mode,
    passed,
    pageCount: parsed.pageCount,
    targetPageCount,
    withinPageBudget,
    hasSelectableText,
    readingOrderValid,
    hyperlinksValid,
    whitespaceBalance,
    extractedCharCount,
    presentSections,
    missingSections,
    missingItems,
    missingHyperlinks,
    duplicateLines,
    rawUrlLeaksInPrint,
    clippingOrOverflowIssues,
    criticalIssues,
    warnings,
    extractedText,
    extractedUrls,
  };
}

/**
 * Validates a generated DOCX blob/buffer via JSZip XML inspection:
 * checks valid OOXML structure, selectable XML text, reading order,
 * hyperlink targets in `document.xml.rels`, and print-mode raw URL hygiene.
 */
export async function validateDocxExport(
  docxInput: Blob | Uint8Array | ArrayBuffer,
  doc: ResumeDoc,
  options?: { mode?: ExportLinkMode }
): Promise<ExportValidationReport> {
  const mode: ExportLinkMode = options?.mode === "print" ? "print" : "send";
  const normalized = normalizeResumeForExport(doc);
  const targetPageCount = Math.max(1, doc.page?.targetPages || 1);

  const bytes =
    docxInput instanceof Uint8Array
      ? docxInput
      : docxInput instanceof ArrayBuffer
        ? new Uint8Array(docxInput)
        : new Uint8Array(await docxInput.arrayBuffer());

  const zip = await JSZip.loadAsync(bytes);
  const documentXml = (await zip.file("word/document.xml")?.async("string")) || "";
  const relsXml = (await zip.file("word/_rels/document.xml.rels")?.async("string")) || "";

  const decodedText = documentXml
    .replace(/<\/w:p>/g, "\n")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/[ \t]+/g, " ")
    .trim();

  const normText = normalizeTextForSearch(decodedText);
  const urlMatches = Array.from(relsXml.matchAll(/Target="(https?:\/\/[^"]+)"/gi)).map((m) => m[1]);
  const urlSet = new Set(urlMatches.map(normalizeUrlForComparison));

  const criticalIssues: string[] = [];
  const warnings: string[] = [];
  const presentSections: string[] = [];
  const missingSections: string[] = [];
  const missingItems: string[] = [];
  const missingHyperlinks: string[] = [];
  const rawUrlLeaksInPrint: string[] = [];

  if (!documentXml) {
    criticalIssues.push("DOCX archive lacks word/document.xml.");
  }

  const sectionChecks: Array<{ key: string; headings: string[]; active: boolean }> = [
    { key: "skills", headings: ["skills"], active: normalized.skills.length > 0 },
    { key: "experience", headings: ["professional experience", "experience"], active: normalized.experiences.length > 0 },
    { key: "projects", headings: ["projects"], active: normalized.projects.length > 0 },
    { key: "education", headings: ["education"], active: normalized.educations.length > 0 },
  ];

  const orderMap = new Map(normalized.orderedSectionTypes.map((t, i) => [t, i]));
  const ordered = sectionChecks
    .filter((s) => s.active)
    .sort((a, b) => (orderMap.get(a.key) ?? 99) - (orderMap.get(b.key) ?? 99));

  const offsets: Array<{ key: string; offset: number }> = [];
  for (const sec of ordered) {
    const offset = findHeadingOffset(decodedText, sec.headings);
    if (offset >= 0) {
      presentSections.push(sec.key);
      offsets.push({ key: sec.key, offset });
    } else {
      missingSections.push(sec.key);
      criticalIssues.push(`Expected DOCX section "${sec.key}" missing.`);
    }
  }

  let readingOrderValid = true;
  for (let i = 1; i < offsets.length; i++) {
    if (offsets[i].offset < offsets[i - 1].offset) {
      readingOrderValid = false;
      criticalIssues.push(`DOCX section order mismatch (${offsets[i].key} before ${offsets[i - 1].key}).`);
    }
  }

  for (const proj of normalized.projects) {
    if (proj.name && !normText.includes(normalizeTextForSearch(proj.name))) {
      missingItems.push(proj.name);
    }
  }

  if (mode === "send") {
    for (const link of normalized.links) {
      const fmt = formatLinkForExport(link, "send");
      if (fmt?.url && !urlSet.has(normalizeUrlForComparison(fmt.url))) {
        missingHyperlinks.push(fmt.url);
      }
    }
    if (missingHyperlinks.length > 0) {
      criticalIssues.push(`DOCX missing ExternalHyperlink relationships: ${missingHyperlinks.join(", ")}`);
    }
  } else {
    const leaks = decodedText.match(/https?:\/\/[^\s|<]+/gi) || [];
    rawUrlLeaksInPrint.push(...leaks);
    if (leaks.length > 0) {
      criticalIssues.push(`Print-mode DOCX leaked raw URLs: ${leaks.join(", ")}`);
    }
  }

  const extractedCharCount = decodedText.replace(/\s+/g, " ").trim().length;
  const hyperlinksValid =
    mode === "send" ? missingHyperlinks.length === 0 : rawUrlLeaksInPrint.length === 0;

  return {
    format: "docx",
    mode,
    passed: criticalIssues.length === 0 && readingOrderValid && hyperlinksValid && missingSections.length === 0,
    pageCount: 1,
    targetPageCount,
    withinPageBudget: true,
    hasSelectableText: extractedCharCount >= 80,
    readingOrderValid,
    hyperlinksValid,
    whitespaceBalance: extractedCharCount < 1500 ? "sparse" : extractedCharCount > 5000 ? "overcrowded" : "balanced",
    extractedCharCount,
    presentSections,
    missingSections,
    missingItems,
    missingHyperlinks,
    duplicateLines: [],
    rawUrlLeaksInPrint,
    clippingOrOverflowIssues: [],
    criticalIssues,
    warnings,
    extractedText: decodedText,
    extractedUrls: urlMatches,
  };
}
