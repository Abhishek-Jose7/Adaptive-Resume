import { jsPDF } from "jspdf";
import { ResumeDoc } from "@/types/resume";
import { formatResumeDate, formatResumeDateRange } from "@/lib/editor/onePageA4Budgeter";
import { normalizeResumeForExport } from "@/lib/export/docNormalizer";
import {
  shortenProjectDescription,
  getGroupedSkills,
  cleanBulletText,
  sanitizeBullets,
} from "@/lib/utils/projectUtils";
import { normalizeDistinctAwardIssuer } from "@/lib/tailoring/projectAngleSelector";
import {
  formatLinkForExport,
  formatProjectUrlForExport,
  type ExportLinkMode,
} from "@/lib/export/linkUtils";

export type PdfExportMode = ExportLinkMode;

export interface PdfLayoutPreset {
  margin: number;
  basePt: number;
  lineGap: number;
  secGap: number;
  itemGap: number;
}

export interface PdfRenderResult {
  blob: Blob;
  usedPreset: PdfLayoutPreset;
  endY: number;
  pageHeightPt: number;
  fillRatio: number;
  overflowed: boolean;
}

function sanitizeFilenamePart(raw: string): string {
  return raw
    .trim()
    .replace(/[^a-zA-Z0-9]+/g, "_")
    .replace(/^_+|_+$/g, "");
}

const BIO_HEADLINE_PATTERN =
  /\b(?:student|undergraduate|sophomore|junior|senior|graduate|aspiring|enthusiast|seeking|looking\s+for|passionate|who\s+likes|currently\s+enrolled)\b/i;

const GENERIC_RESUME_TITLE_PATTERN =
  /^(?:tailored\s+resume|untitled(?:\s+resume)?|my\s+resume|resume|cv|draft)$/i;

/**
 * Formats a concise, recruiter-friendly export filename as `<FirstName>_<ShortRole>.<ext>`
 * capped safely so long JD snippets, bios, or UUIDs never produce bloated filenames.
 */
export function buildResumeExportFilename(
  doc: Partial<ResumeDoc> | null | undefined,
  extension: "pdf" | "docx" | "txt" = "pdf",
  options?: { resumeTitle?: string | null; fallbackFirstName?: string | null }
): string {
  const fullName = (
    options?.fallbackFirstName ||
    doc?.profile?.fullName ||
    doc?.profile?.name ||
    "Resume"
  ).trim();
  const rawFirst = sanitizeFilenamePart(fullName.split(/\s+/)[0] || "Resume") || "Resume";
  const firstName = rawFirst.slice(0, 14);

  const explicitTitle = (options?.resumeTitle || "").trim();
  const headline = (doc?.profile?.headline || "").trim();

  let candidateRole = "";
  if (explicitTitle && !GENERIC_RESUME_TITLE_PATTERN.test(explicitTitle)) {
    candidateRole = explicitTitle
      .replace(/^(?:tailored\s+(?:resume|cv)\s*(?:for|[-–—:])\s*)/i, "")
      .replace(/^(?:role|title|position)\s*:\s*/i, "")
      .replace(/\s+(?:resume|cv|draft)$/i, "")
      .split(/\s+[—–|]\s+|\s+-\s+|\s+(?:at|working\s+on|based\s+in)\s+|\r?\n|[.;!?]/i)[0]
      .trim();
  } else if (headline && !BIO_HEADLINE_PATTERN.test(headline) && headline.split(/\s+/).length <= 5) {
    candidateRole = headline.replace(/\s+(?:resume|cv)$/i, "").trim();
  }

  let roleSlug = "Resume";
  if (
    candidateRole &&
    !GENERIC_RESUME_TITLE_PATTERN.test(candidateRole) &&
    !BIO_HEADLINE_PATTERN.test(candidateRole) &&
    !/^(?:minimum|preferred|required|about|responsibilities|qualifications)\b/i.test(candidateRole) &&
    candidateRole.split(/\s+/).length <= 7
  ) {
    const words = candidateRole
      .replace(/[^a-zA-Z0-9\s]+/g, " ")
      .trim()
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 4);

    const packed: string[] = [];
    for (const w of words) {
      const next = [...packed, w].join("_");
      if (next.length <= 30 || packed.length === 0) {
        packed.push(packed.length === 0 ? w.slice(0, 20) : w);
      } else {
        break;
      }
    }
    const built = sanitizeFilenamePart(packed.join("_"));
    if (built) roleSlug = built;
  }

  return `${firstName}_${roleSlug}.${extension}`;
}

/**
 * Formats the downloaded PDF filename cleanly (e.g. `Abhishek_Resume.pdf` or `Alex_AI_Engineer_Agent_Development.pdf`).
 */
export function buildResumePdfFilename(
  doc: ResumeDoc,
  options?: { resumeTitle?: string; fallbackFirstName?: string }
): string {
  return buildResumeExportFilename(doc, "pdf", options);
}

function isPipeTechLine(text: string): boolean {
  const trimmed = text.trim();
  return Boolean(trimmed) && trimmed.includes("|") && trimmed.length <= 140 && !/[.!?]\s+[A-Z]/.test(trimmed);
}

function splitOptionalLeadLabel(text: string): { lead: string; rest: string } | null {
  const match = text.match(/^([A-Za-z0-9 &/+()-]{2,38}:)\s+(.+)$/);
  if (!match?.[1] || !match?.[2]) return null;
  // Avoid false splits on URLs or timestamps
  if (/^https?:$/i.test(match[1])) return null;
  return { lead: `${match[1]} `, rest: match[2] };
}

function renderSinglePdfAttempt(
  doc: ResumeDoc,
  preset: PdfLayoutPreset,
  mode: PdfExportMode = "send"
): PdfRenderResult {
  const normalized = normalizeResumeForExport(doc);
  const isA4 = normalized.pageSize !== "LETTER";
  const pageWidthPt = isA4 ? 595.28 : 612;
  const pageHeightPt = isA4 ? 841.89 : 792;

  const headline = (normalized.headline || "").trim();
  const summary = (normalized.summary || "").trim();
  const showSummary = Boolean(summary) && summary.toLowerCase() !== headline.toLowerCase();

  const pdf = new jsPDF({
    orientation: "portrait",
    unit: "pt",
    format: isA4 ? "a4" : "letter",
  });

  const bodyPt = Math.max(7.2, preset.basePt - 0.25);
  const headingPt = preset.basePt + 0.65;
  const contentWidth = pageWidthPt - preset.margin * 2;
  let y = preset.margin + 15;
  let overflowed = false;

  const ensureSpace = (neededPt: number) => {
    if (y + neededPt > pageHeightPt - preset.margin) {
      overflowed = true;
      return false;
    }
    return true;
  };

  const drawSectionHeading = (label: string) => {
    y += preset.secGap;
    if (!ensureSpace(18)) return;
    pdf.setFont("times", "bold");
    pdf.setFontSize(headingPt);
    pdf.setTextColor(15, 23, 42);
    pdf.text(label.toUpperCase(), preset.margin, y);
    y += 3.5;
    pdf.setDrawColor(17, 24, 39);
    pdf.setLineWidth(0.9);
    pdf.line(preset.margin, y, pageWidthPt - preset.margin, y);
    y += headingPt * preset.lineGap * 0.96;
  };

  const protectCompoundTokens = (text: string): string =>
    text
      .replace(/\b([A-Za-z0-9-]+)\s+(\d+(?:\.\d+)+)\b/g, "$1\u00A0$2")
      .replace(/\b(Cloudflare)\s+(Workers|D1|R2|Queues|Pages)\b/gi, "$1\u00A0$2")
      .replace(/\b(Cloud)\s+(SQL)\b/gi, "$1\u00A0$2")
      .replace(/\b(Machine|Deep)\s+(Learning)\b/gi, "$1\u00A0$2");

  const splitAtomicText = (rawText: string, maxWidth: number): string[] => {
    const protectedText = protectCompoundTokens(rawText);
    if (protectedText.includes(" | ")) {
      const segments = protectedText
        .split(/\s*\|\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      const lines: string[] = [];
      let current = "";
      for (const seg of segments) {
        const candidate = current ? `${current} | ${seg}` : seg;
        if (pdf.getTextWidth(candidate) <= maxWidth || !current) {
          current = candidate;
        } else {
          lines.push(current);
          current = seg;
        }
      }
      if (current) lines.push(current);
      // Avoid lonely 1-token short orphans (e.g. a single <=8 char item alone on final line)
      if (lines.length >= 2 && lines[lines.length - 1].length <= 8 && !lines[lines.length - 1].includes("|")) {
        const last = lines.pop()!;
        lines[lines.length - 1] = `${lines[lines.length - 1]} | ${last}`;
      }
      return lines;
    }

    const words = protectedText.split(/ +/);
    const lines: string[] = [];
    let current = "";
    for (const w of words) {
      const candidate = current ? `${current} ${w}` : w;
      if (pdf.getTextWidth(candidate) <= maxWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = w;
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  const drawWrappedLines = (
    text: string,
    opts: {
      x: number;
      maxWidth: number;
      fontSize: number;
      bold?: boolean;
      italic?: boolean;
      bullet?: boolean;
      color?: [number, number, number];
    }
  ) => {
    const cleanText = cleanBulletText(text);
    if (!cleanText) return;
    pdf.setFont("times", opts.bold ? "bold" : opts.italic ? "italic" : "normal");
    pdf.setFontSize(opts.fontSize);
    if (opts.color) pdf.setTextColor(opts.color[0], opts.color[1], opts.color[2]);
    const lines = splitAtomicText(cleanText, opts.maxWidth).filter((l) => l.trim().length > 0);
    const lineStep = opts.fontSize * preset.lineGap;
    for (let i = 0; i < lines.length; i++) {
      if (!ensureSpace(lineStep)) break;
      if (opts.bullet && i === 0) {
        pdf.text("•", opts.x - 10, y);
      }
      pdf.text(lines[i], opts.x, y);
      y += lineStep;
    }
  };

  /**
   * Draws an inline mixed-style paragraph starting with `prefixText` (e.g. bold skill category
   * or bold project title) immediately followed by wrapped `bodyText` seamlessly on line 1+.
   */
  const drawMixedWrappedLine = (opts: {
    x: number;
    maxWidth: number;
    fontSize: number;
    bullet?: boolean;
    prefixText: string;
    prefixStyle: "bold" | "normal" | "italic";
    prefixColor?: [number, number, number];
    bodyText: string;
    bodyStyle: "bold" | "normal" | "italic";
    bodyColor?: [number, number, number];
  }) => {
    const lineStep = opts.fontSize * preset.lineGap;
    const pCol = opts.prefixColor || [15, 23, 42];
    const bCol = opts.bodyColor || [31, 41, 55];
    const prefixText = (opts.prefixText || "").replace(/[\r\n]+/g, " ");
    const bodyText = cleanBulletText(opts.bodyText);
    if (!prefixText.trim() && !bodyText) return;

    if (!bodyText) {
      drawWrappedLines(prefixText.trimEnd(), {
        x: opts.x,
        maxWidth: opts.maxWidth,
        fontSize: opts.fontSize,
        bold: opts.prefixStyle === "bold",
        italic: opts.prefixStyle === "italic",
        bullet: opts.bullet,
        color: pCol,
      });
      return;
    }

    pdf.setFont("times", opts.prefixStyle);
    pdf.setFontSize(opts.fontSize);
    const prefixWidth = pdf.getTextWidth(prefixText);

    // If prefix alone takes almost the whole line, wrap prefix cleanly then flow body underneath
    if (prefixWidth >= opts.maxWidth * 0.78) {
      drawWrappedLines(prefixText.trimEnd(), {
        x: opts.x,
        maxWidth: opts.maxWidth,
        fontSize: opts.fontSize,
        bold: opts.prefixStyle === "bold",
        italic: opts.prefixStyle === "italic",
        bullet: opts.bullet,
        color: pCol,
      });
      drawWrappedLines(bodyText, {
        x: opts.x,
        maxWidth: opts.maxWidth,
        fontSize: opts.fontSize,
        bold: opts.bodyStyle === "bold",
        italic: opts.bodyStyle === "italic",
        color: bCol,
      });
      return;
    }

    const protectedBody = protectCompoundTokens(bodyText);
    const remainingWidthLine1 = Math.max(40, opts.maxWidth - prefixWidth);
    pdf.setFont("times", opts.bodyStyle);
    pdf.setFontSize(opts.fontSize);

    const units = protectedBody.includes(" | ")
      ? protectedBody.split(/\s*\|\s*/).map((s) => s.trim()).filter(Boolean)
      : protectedBody.split(/ +/);
    const joiner = protectedBody.includes(" | ") ? " | " : " ";

    let line1Body = "";
    let idx = 0;
    while (idx < units.length) {
      const candidate = line1Body ? `${line1Body}${joiner}${units[idx]}` : units[idx];
      if (pdf.getTextWidth(candidate) <= remainingWidthLine1 || !line1Body) {
        if (pdf.getTextWidth(candidate) > remainingWidthLine1 && !line1Body) {
          break;
        }
        line1Body = candidate;
        idx++;
      } else {
        break;
      }
    }

    if (!ensureSpace(lineStep)) return;
    if (opts.bullet) {
      pdf.setFont("times", "bold");
      pdf.setTextColor(pCol[0], pCol[1], pCol[2]);
      pdf.text("•", opts.x - 10, y);
    }

    pdf.setFont("times", opts.prefixStyle);
    pdf.setFontSize(opts.fontSize);
    pdf.setTextColor(pCol[0], pCol[1], pCol[2]);
    pdf.text(prefixText, opts.x, y);

    if (line1Body) {
      pdf.setFont("times", opts.bodyStyle);
      pdf.setFontSize(opts.fontSize);
      pdf.setTextColor(bCol[0], bCol[1], bCol[2]);
      pdf.text(line1Body, opts.x + prefixWidth, y);
    }
    y += lineStep;

    const restBody = units.slice(idx).join(joiner).trim();
    if (restBody) {
      drawWrappedLines(restBody, {
        x: opts.x,
        maxWidth: opts.maxWidth,
        fontSize: opts.fontSize,
        bold: opts.bodyStyle === "bold",
        italic: opts.bodyStyle === "italic",
        color: bCol,
      });
    }
  };

  // Centered Header
  pdf.setFont("times", "bold");
  pdf.setFontSize(19.5);
  pdf.setTextColor(15, 23, 42);
  const nameStr = (normalized.candidateName || "Candidate").toUpperCase();
  pdf.text(nameStr, pageWidthPt / 2, y, { align: "center" });
  y += 14.5;

  if (headline) {
    pdf.setFont("times", "bold");
    pdf.setFontSize(preset.basePt + 0.3);
    pdf.setTextColor(31, 41, 55);
    const headlineLines = pdf.splitTextToSize(headline, Math.max(120, contentWidth - 20)) as string[];
    for (let hIdx = 0; hIdx < headlineLines.length; hIdx++) {
      pdf.text(headlineLines[hIdx], pageWidthPt / 2, y, { align: "center" });
      y += hIdx < headlineLines.length - 1 ? (preset.basePt + 0.3) * 1.2 : 12.5;
    }
  }

  const contactEntries: Array<{ text: string; url?: string }> = [];
  if (normalized.phone?.trim()) contactEntries.push({ text: normalized.phone.trim() });
  if (normalized.email?.trim()) {
    const cleanEmail = normalized.email.trim();
    contactEntries.push({
      text: cleanEmail,
      url: mode === "send" ? `mailto:${cleanEmail}` : undefined,
    });
  }
  if (normalized.location?.trim()) contactEntries.push({ text: normalized.location.trim() });
  for (const l of normalized.links || []) {
    const formatted = formatLinkForExport(l, mode);
    if (formatted?.displayText) {
      contactEntries.push({
        text: formatted.displayText,
        url: mode === "send" ? formatted.url : undefined,
      });
    }
  }

  if (contactEntries.length > 0) {
    const contactPt = Math.max(7.2, preset.basePt - 0.35);
    const sep = "   |   ";
    pdf.setFont("times", "normal");
    pdf.setFontSize(contactPt);
    const sepWidth = pdf.getTextWidth(sep);

    type LineSeg = { text: string; url?: string; width: number };
    const wrappedLines: LineSeg[][] = [];
    let currentLine: LineSeg[] = [];
    let currentWidth = 0;

    for (const entry of contactEntries) {
      const segW = pdf.getTextWidth(entry.text);
      if (currentLine.length === 0) {
        if (segW > contentWidth) {
          const splitParts = pdf.splitTextToSize(entry.text, contentWidth) as string[];
          for (const part of splitParts) {
            wrappedLines.push([{ text: part, url: entry.url, width: pdf.getTextWidth(part) }]);
          }
        } else {
          currentLine.push({ text: entry.text, url: entry.url, width: segW });
          currentWidth = segW;
        }
        continue;
      }

      if (currentWidth + sepWidth + segW <= contentWidth) {
        currentLine.push({ text: entry.text, url: entry.url, width: segW });
        currentWidth += sepWidth + segW;
      } else {
        wrappedLines.push(currentLine);
        if (segW > contentWidth) {
          const splitParts = pdf.splitTextToSize(entry.text, contentWidth) as string[];
          for (const part of splitParts) {
            wrappedLines.push([{ text: part, url: entry.url, width: pdf.getTextWidth(part) }]);
          }
          currentLine = [];
          currentWidth = 0;
        } else {
          currentLine = [{ text: entry.text, url: entry.url, width: segW }];
          currentWidth = segW;
        }
      }
    }
    if (currentLine.length > 0) {
      wrappedLines.push(currentLine);
    }

    for (const lineSegs of wrappedLines) {
      const lineTotalW =
        lineSegs.reduce((sum, seg) => sum + seg.width, 0) +
        Math.max(0, lineSegs.length - 1) * sepWidth;
      let cursorX = (pageWidthPt - lineTotalW) / 2;

      lineSegs.forEach((seg, idx) => {
        if (seg.url) {
          pdf.setTextColor(21, 72, 132);
          pdf.text(seg.text, cursorX, y);
          pdf.setDrawColor(21, 72, 132);
          pdf.setLineWidth(0.45);
          pdf.line(cursorX, y + 1.1, cursorX + seg.width, y + 1.1);
          pdf.link(cursorX, y - contactPt * 0.85, seg.width, contactPt * 1.15, { url: seg.url });
        } else {
          pdf.setTextColor(31, 41, 55);
          pdf.text(seg.text, cursorX, y);
        }
        cursorX += seg.width;
        if (idx < lineSegs.length - 1) {
          pdf.setTextColor(107, 114, 128);
          pdf.text(sep, cursorX, y);
          cursorX += sepWidth;
        }
      });

      y += contactPt * preset.lineGap;
    }
  }

  if (showSummary) {
    drawSectionHeading("Summary");
    drawWrappedLines(summary, {
      x: preset.margin,
      maxWidth: contentWidth,
      fontSize: bodyPt,
      color: [31, 41, 55],
    });
  }

  const renderedSections = new Set<string>();
  const sectionRenderers: Record<string, () => void> = {
    skills: () => {
      if (normalized.skills.length === 0) return;
      drawSectionHeading("Technical Skills");
      const grouped = getGroupedSkills(normalized.skills);
      const hasCategories =
        grouped.length > 1 || (grouped.length === 1 && Boolean(grouped[0].category));
      if (hasCategories) {
        for (const g of grouped) {
          if (g.category) {
            drawMixedWrappedLine({
              x: preset.margin + 10,
              maxWidth: contentWidth - 10,
              fontSize: bodyPt,
              bullet: true,
              prefixText: `${g.category}: `,
              prefixStyle: "bold",
              prefixColor: [15, 23, 42],
              bodyText: g.items.join(", "),
              bodyStyle: "normal",
              bodyColor: [31, 41, 55],
            });
          } else {
            drawWrappedLines(g.items.join(", "), {
              x: preset.margin + 10,
              maxWidth: contentWidth - 10,
              fontSize: bodyPt,
              bullet: true,
              color: [31, 41, 55],
            });
          }
        }
      } else {
        drawWrappedLines(normalized.skills.map((s) => s.name).join(", "), {
          x: preset.margin,
          maxWidth: contentWidth,
          fontSize: bodyPt,
          color: [31, 41, 55],
        });
      }
    },
    experience: () => {
      if (normalized.experiences.length === 0) return;
      drawSectionHeading("Experience");
      for (let eIdx = 0; eIdx < normalized.experiences.length; eIdx++) {
        const exp = normalized.experiences[eIdx];
        if (!ensureSpace(26)) break;
        const dateStr = formatResumeDateRange(exp.startDate, exp.endDate, {
          isCurrent: exp.isCurrent,
        });

        pdf.setFont("times", "bold");
        pdf.setFontSize(bodyPt - 0.15);
        const dateWidth = dateStr ? pdf.getTextWidth(dateStr) : 0;
        const posMaxWidth = dateWidth > 0 ? Math.max(120, contentWidth - dateWidth - 14) : contentWidth;

        pdf.setFont("times", "bold");
        pdf.setFontSize(preset.basePt + 0.15);
        pdf.setTextColor(15, 23, 42);
        const posLines = pdf.splitTextToSize(exp.position || "", posMaxWidth) as string[];
        if (dateStr) {
          pdf.setFont("times", "bold");
          pdf.setFontSize(bodyPt - 0.15);
          pdf.setTextColor(31, 41, 55);
          pdf.text(dateStr, pageWidthPt - preset.margin, y, { align: "right" });
        }
        pdf.setFont("times", "bold");
        pdf.setFontSize(preset.basePt + 0.15);
        pdf.setTextColor(15, 23, 42);
        for (const pLine of posLines) {
          pdf.text(pLine, preset.margin, y);
          y += (preset.basePt + 0.15) * preset.lineGap;
        }

        if (exp.company || exp.location) {
          pdf.setFont("times", "italic");
          pdf.setFontSize(bodyPt);
          const locWidth = exp.location ? pdf.getTextWidth(exp.location) : 0;
          const compMaxWidth = locWidth > 0 ? Math.max(120, contentWidth - locWidth - 14) : contentWidth;
          pdf.setTextColor(55, 65, 81);
          if (exp.location) {
            pdf.text(exp.location, pageWidthPt - preset.margin, y, { align: "right" });
          }
          const compLines = pdf.splitTextToSize(exp.company || "", compMaxWidth) as string[];
          for (const cLine of compLines.length ? compLines : [""]) {
            if (cLine) pdf.text(cLine, preset.margin, y);
            y += bodyPt * preset.lineGap;
          }
        }

        for (const b of sanitizeBullets(exp.bullets)) {
          const split = splitOptionalLeadLabel(b.text);
          if (split) {
            drawMixedWrappedLine({
              x: preset.margin + 11,
              maxWidth: contentWidth - 11,
              fontSize: bodyPt,
              bullet: true,
              prefixText: split.lead,
              prefixStyle: "bold",
              prefixColor: [15, 23, 42],
              bodyText: split.rest,
              bodyStyle: "normal",
              bodyColor: [31, 41, 55],
            });
          } else {
            drawWrappedLines(b.text, {
              x: preset.margin + 11,
              maxWidth: contentWidth - 11,
              fontSize: bodyPt,
              bullet: true,
              color: [31, 41, 55],
            });
          }
        }
        if (eIdx < normalized.experiences.length - 1) y += preset.itemGap;
      }
    },
    projects: () => {
      if (normalized.projects.length === 0) return;
      drawSectionHeading("Projects");
      for (let pI = 0; pI < normalized.projects.length; pI++) {
        const proj = normalized.projects[pI];
        if (!ensureSpace(24)) break;
        const cleanProjBullets = sanitizeBullets(proj.bullets);
        const firstBullet = cleanProjBullets[0]?.text || "";
        const hasStackBullet = isPipeTechLine(firstBullet);
        const rawStackLine = hasStackBullet
          ? firstBullet.replace(/\.$/, "")
          : shortenProjectDescription(proj.description) || proj.role || "";
        const stackLine = (rawStackLine.includes("|") ? rawStackLine.replace(/\.$/, "").trim() : rawStackLine)
          .replace(/\b([A-Za-z0-9-]+) (\d+(?:\.\d+)+)\b/g, "$1\u00A0$2");
        const displayBullets = hasStackBullet ? cleanProjBullets.slice(1) : cleanProjBullets;

        const formattedProjUrl = proj.url ? formatProjectUrlForExport(proj.url, mode) : null;
        let titleMaxWidth = contentWidth;
        if (formattedProjUrl) {
          const projLinkPt = Math.max(7.2, preset.basePt - 0.55);
          pdf.setFont("times", mode === "send" ? "normal" : "italic");
          pdf.setFontSize(projLinkPt);
          const linkW = pdf.getTextWidth(formattedProjUrl.displayText);
          if (linkW < contentWidth * 0.44) {
            const linkX = preset.margin + contentWidth - linkW;
            if (mode === "send") {
              pdf.setTextColor(21, 72, 132);
              pdf.text(formattedProjUrl.displayText, linkX, y);
              pdf.setDrawColor(21, 72, 132);
              pdf.setLineWidth(0.4);
              pdf.line(linkX, y + 1.0, linkX + linkW, y + 1.0);
              pdf.link(linkX, y - projLinkPt * 0.85, linkW, projLinkPt * 1.15, { url: formattedProjUrl.url });
            } else {
              pdf.setTextColor(71, 85, 105);
              pdf.text(formattedProjUrl.displayText, linkX, y);
            }
            titleMaxWidth = Math.max(contentWidth * 0.5, contentWidth - linkW - 14);
          }
        }

        if (stackLine && formattedProjUrl) {
          // Put project title + right-aligned URL on line 1 (guaranteed zero collision),
          // and draw the atomic tech stack cleanly on line 2 across full contentWidth.
          drawWrappedLines(proj.name, {
            x: preset.margin,
            maxWidth: titleMaxWidth,
            fontSize: preset.basePt + 0.1,
            bold: true,
            color: [15, 23, 42],
          });
          drawWrappedLines(stackLine, {
            x: preset.margin,
            maxWidth: contentWidth,
            fontSize: bodyPt - 0.15,
            italic: true,
            color: [55, 65, 81],
          });
        } else if (stackLine) {
          drawMixedWrappedLine({
            x: preset.margin,
            maxWidth: titleMaxWidth,
            fontSize: preset.basePt + 0.1,
            prefixText: `${proj.name}  |  `,
            prefixStyle: "bold",
            prefixColor: [15, 23, 42],
            bodyText: stackLine,
            bodyStyle: "italic",
            bodyColor: [55, 65, 81],
          });
        } else {
          drawWrappedLines(proj.name, {
            x: preset.margin,
            maxWidth: titleMaxWidth,
            fontSize: preset.basePt + 0.1,
            bold: true,
            color: [15, 23, 42],
          });
        }

        for (const b of displayBullets) {
          const split = splitOptionalLeadLabel(b.text);
          if (split) {
            drawMixedWrappedLine({
              x: preset.margin + 11,
              maxWidth: contentWidth - 11,
              fontSize: bodyPt,
              bullet: true,
              prefixText: split.lead,
              prefixStyle: "bold",
              prefixColor: [15, 23, 42],
              bodyText: split.rest,
              bodyStyle: "normal",
              bodyColor: [31, 41, 55],
            });
          } else {
            drawWrappedLines(b.text, {
              x: preset.margin + 11,
              maxWidth: contentWidth - 11,
              fontSize: bodyPt,
              bullet: true,
              color: [31, 41, 55],
            });
          }
        }
        if (pI < normalized.projects.length - 1) y += preset.itemGap;
      }
    },
    education: () => {
      if (normalized.educations.length === 0) return;
      drawSectionHeading("Education");
      for (const edu of normalized.educations) {
        if (!ensureSpace(22)) break;
        const dateRange = formatResumeDateRange(edu.startDate, edu.endDate, {
          isEducation: true,
        });

        pdf.setFont("times", "bold");
        pdf.setFontSize(bodyPt - 0.1);
        const eduDateW = dateRange ? pdf.getTextWidth(dateRange) : 0;
        const instMaxW = eduDateW > 0 ? Math.max(120, contentWidth - eduDateW - 14) : contentWidth;

        if (dateRange) {
          pdf.setTextColor(31, 41, 55);
          pdf.text(dateRange, pageWidthPt - preset.margin, y, { align: "right" });
        }

        pdf.setFont("times", "bold");
        pdf.setFontSize(preset.basePt + 0.1);
        pdf.setTextColor(15, 23, 42);
        const instLines = pdf.splitTextToSize(edu.institution || "", instMaxW) as string[];
        for (const iLine of instLines.length ? instLines : [""]) {
          if (iLine) pdf.text(iLine, preset.margin, y);
          y += (preset.basePt + 0.1) * preset.lineGap;
        }

        const deg = `${edu.degree || "Degree"}${edu.field ? ` — ${edu.field}` : ""}`;
        drawWrappedLines(deg, {
          x: preset.margin,
          maxWidth: contentWidth,
          fontSize: bodyPt,
          italic: true,
          color: [31, 41, 55],
        });
        y += 2;
      }
    },
    certifications: () => {
      const awards = normalized.awards || [];
      const certs = normalized.certifications || [];
      if (awards.length === 0 && certs.length === 0) return;
      drawSectionHeading("Achievements & Certifications");
      for (const a of awards) {
        const distinctIssuer = normalizeDistinctAwardIssuer(a.name, a.issuer);
        const tail = `${distinctIssuer ? `${distinctIssuer}` : ""}${a.issueDate ? ` (${formatResumeDate(a.issueDate)})` : ""}`.trim();
        drawMixedWrappedLine({
          x: preset.margin + 11,
          maxWidth: contentWidth - 11,
          fontSize: bodyPt,
          bullet: true,
          prefixText: tail ? `${a.name}${distinctIssuer ? ": " : " "}` : a.name,
          prefixStyle: "bold",
          prefixColor: [15, 23, 42],
          bodyText: tail,
          bodyStyle: "normal",
          bodyColor: [31, 41, 55],
        });
      }
      for (const c of certs) {
        const tailParts = [c.issuer ? c.issuer : "", c.issueDate ? `(${formatResumeDate(c.issueDate)})` : ""].filter(Boolean);
        const tail = tailParts.join(" ");
        drawMixedWrappedLine({
          x: preset.margin + 11,
          maxWidth: contentWidth - 11,
          fontSize: bodyPt,
          bullet: true,
          prefixText: tail ? `${c.name} — ` : c.name,
          prefixStyle: "bold",
          prefixColor: [15, 23, 42],
          bodyText: tail,
          bodyStyle: "normal",
          bodyColor: [31, 41, 55],
        });
      }
    },
  };

  for (const rawType of normalized.orderedSectionTypes) {
    const key = rawType === "awards" ? "certifications" : rawType;
    if (renderedSections.has(key)) continue;
    const fn = sectionRenderers[key];
    if (fn) {
      renderedSections.add(key);
      fn();
    }
  }

  return {
    blob: pdf.output("blob"),
    usedPreset: preset,
    endY: y,
    pageHeightPt,
    fillRatio: Number((y / pageHeightPt).toFixed(3)),
    overflowed,
  };
}

/**
 * Renders a crisp, single-page vector ATS-friendly PDF (A4 or Letter) directly from `ResumeDoc`,
 * selecting the largest readable typography that fits cleanly on 1 page and expanding spacing
 * when vertical slack remains so the page stays full and well-proportioned.
 */
export function renderResumePdfWithMetrics(
  doc: ResumeDoc,
  options?: { mode?: PdfExportMode }
): PdfRenderResult {
  const mode: PdfExportMode = options?.mode === "print" ? "print" : "send";
  const presets: PdfLayoutPreset[] = [
    { margin: 28, basePt: 10.5, lineGap: 1.26, secGap: 9.0, itemGap: 5.2 },
    { margin: 26, basePt: 10.2, lineGap: 1.24, secGap: 8.2, itemGap: 4.8 },
    { margin: 25, basePt: 9.9, lineGap: 1.22, secGap: 7.4, itemGap: 4.3 },
    { margin: 24, basePt: 9.6, lineGap: 1.20, secGap: 6.8, itemGap: 3.9 },
    { margin: 23, basePt: 9.3, lineGap: 1.18, secGap: 6.0, itemGap: 3.5 },
    { margin: 22, basePt: 9.0, lineGap: 1.15, secGap: 5.4, itemGap: 3.1 },
    { margin: 21, basePt: 8.7, lineGap: 1.13, secGap: 4.8, itemGap: 2.7 },
    { margin: 20, basePt: 8.4, lineGap: 1.11, secGap: 4.2, itemGap: 2.4 },
    { margin: 19, basePt: 8.0, lineGap: 1.08, secGap: 3.6, itemGap: 2.0 },
    { margin: 18, basePt: 7.5, lineGap: 1.06, secGap: 3.2, itemGap: 1.7 },
  ];

  let bestFit: PdfRenderResult | null = null;
  for (const preset of presets) {
    const attempt = renderSinglePdfAttempt(doc, preset, mode);
    bestFit = attempt;
    if (!attempt.overflowed) break;
  }

  // Eliminate large empty bottom margins by gently expanding typography & rhythm inside 1 page
  if (bestFit && !bestFit.overflowed) {
    const p = bestFit.usedPreset;
    const bottomLimit = bestFit.pageHeightPt - p.margin;
    const slack = bottomLimit - bestFit.endY;

    if (slack > 28) {
      const stretchCandidates: PdfLayoutPreset[] = [
        {
          margin: p.margin,
          basePt: Math.min(10.8, Number((p.basePt + (slack >= 110 ? 0.55 : 0.3)).toFixed(2))),
          lineGap: Math.min(1.36, Number((p.lineGap + Math.min(0.11, slack / 1300)).toFixed(3))),
          secGap: Math.min(14.5, Number((p.secGap + Math.min(5.5, slack * 0.05)).toFixed(2))),
          itemGap: Math.min(9.5, Number((p.itemGap + Math.min(3.8, slack * 0.035)).toFixed(2))),
        },
        {
          margin: p.margin,
          basePt: p.basePt,
          lineGap: Math.min(1.36, Number((p.lineGap + Math.min(0.12, slack / 1100)).toFixed(3))),
          secGap: Math.min(15.0, Number((p.secGap + Math.min(6.0, slack * 0.06)).toFixed(2))),
          itemGap: Math.min(10.0, Number((p.itemGap + Math.min(4.0, slack * 0.04)).toFixed(2))),
        },
      ];

      for (const candidatePreset of stretchCandidates) {
        const expanded = renderSinglePdfAttempt(doc, candidatePreset, mode);
        if (!expanded.overflowed && expanded.endY > bestFit.endY) {
          bestFit = expanded;
          break;
        }
      }
    }
  }

  return bestFit!;
}

export function generateResumePdfBlob(
  doc: ResumeDoc,
  options?: { resumeTitle?: string; mode?: PdfExportMode }
): Blob {
  return renderResumePdfWithMetrics(doc, { mode: options?.mode }).blob;
}

/**
 * Generates the resume PDF client-side and immediately triggers a direct file download.
 */
export function downloadResumePdf(
  doc: ResumeDoc,
  options?: { resumeTitle?: string; fallbackFirstName?: string; mode?: PdfExportMode }
): string {
  const filename = buildResumePdfFilename(doc, options);
  const blob = generateResumePdfBlob(doc, options);
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  document.body.removeChild(anchor);
  setTimeout(() => URL.revokeObjectURL(url), 1500);
  return filename;
}
