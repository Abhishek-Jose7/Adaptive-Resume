import {
  Document,
  Paragraph,
  TextRun,
  ExternalHyperlink,
  HeadingLevel,
  Packer,
  AlignmentType,
  BorderStyle,
  TabStopType,
} from "docx";
import { ResumeDoc } from "@/types/resume";
import { shortenProjectDescription, getGroupedSkills } from "@/lib/utils/projectUtils";
import { formatResumeDateRange } from "@/lib/editor/onePageA4Budgeter";
import { isPipeTechStackLine } from "@/lib/tailoring/projectAngleSelector";
import { normalizeResumeForExport } from "./docNormalizer";
import {
  formatLinkForExport,
  formatProjectUrlForExport,
  type ExportLinkMode,
} from "./linkUtils";

export class DocxGenerator {
  static async generate(doc: ResumeDoc, options?: { mode?: ExportLinkMode }): Promise<Blob> {
    return this.generateDocxBlob(doc, options);
  }

  /**
   * Generates a standard Microsoft Word .docx buffer from a ResumeDoc
   * Supports both top-level arrays and canonical doc.sections[], links, certifications, and page sizes.
   */
  static async generateDocxBlob(
    doc: ResumeDoc,
    options?: { mode?: ExportLinkMode }
  ): Promise<Blob> {
    const mode: ExportLinkMode = options?.mode === "print" ? "print" : "send";
    const normalized = normalizeResumeForExport(doc);
    const paragraphs: Paragraph[] = [];

    // Header: Name
    paragraphs.push(
      new Paragraph({
        alignment: AlignmentType.CENTER,
        heading: HeadingLevel.TITLE,
        children: [
          new TextRun({
            text: normalized.candidateName.toUpperCase(),
            bold: true,
            size: 28, // 14pt
            font: "Calibri",
          }),
        ],
      })
    );

    // Headline
    if (normalized.headline) {
      paragraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          children: [
            new TextRun({
              text: normalized.headline,
              italics: true,
              size: 22,
              font: "Calibri",
              color: "555555",
            }),
          ],
        })
      );
    }

    // Contact info & profile links
    const contactChildren: Array<TextRun | ExternalHyperlink> = [];
    const pushContactEntry = (entry: TextRun | ExternalHyperlink) => {
      if (contactChildren.length > 0) {
        contactChildren.push(new TextRun({ text: "  |  ", size: 19, font: "Calibri", color: "666666" }));
      }
      contactChildren.push(entry);
    };

    if (normalized.email) {
      if (mode === "send") {
        pushContactEntry(
          new ExternalHyperlink({
            link: `mailto:${normalized.email}`,
            children: [
              new TextRun({
                text: normalized.email,
                size: 19,
                font: "Calibri",
                color: "154884",
                underline: {},
              }),
            ],
          })
        );
      } else {
        pushContactEntry(new TextRun({ text: normalized.email, size: 19, font: "Calibri" }));
      }
    }
    if (normalized.phone) {
      pushContactEntry(new TextRun({ text: normalized.phone, size: 19, font: "Calibri" }));
    }
    if (normalized.location) {
      pushContactEntry(new TextRun({ text: normalized.location, size: 19, font: "Calibri" }));
    }

    if (contactChildren.length > 0) {
      paragraphs.push(
        new Paragraph({
          alignment: AlignmentType.CENTER,
          spacing: { after: normalized.links.length > 0 ? 40 : 200 },
          children: contactChildren,
        })
      );
    }

    if (normalized.links.length > 0) {
      const linkChildren: Array<TextRun | ExternalHyperlink> = [];
      normalized.links.forEach((rawLink) => {
        const formatted = formatLinkForExport(rawLink, mode);
        if (!formatted) return;
        if (linkChildren.length > 0) {
          linkChildren.push(new TextRun({ text: "  |  ", size: 18, font: "Calibri", color: "666666" }));
        }
        if (mode === "send") {
          linkChildren.push(
            new ExternalHyperlink({
              link: formatted.url,
              children: [
                new TextRun({
                  text: formatted.displayText,
                  size: 18,
                  font: "Calibri",
                  color: "154884",
                  underline: {},
                }),
              ],
            })
          );
        } else {
          linkChildren.push(
            new TextRun({
              text: formatted.displayText,
              size: 18,
              font: "Calibri",
              color: "2B4C7E",
            })
          );
        }
      });

      if (linkChildren.length > 0) {
        paragraphs.push(
          new Paragraph({
            alignment: AlignmentType.CENTER,
            spacing: { after: 200 },
            children: linkChildren,
          })
        );
      }
    }

    const rightTabTwips = normalized.pageSize === "A4" ? 9638 : 10080;

    const addSectionHeader = (title: string) => {
      paragraphs.push(
        new Paragraph({
          spacing: { before: 200, after: 100 },
          heading: HeadingLevel.HEADING_2,
          keepNext: true,
          border: {
            bottom: {
              color: "333333",
              space: 1,
              style: BorderStyle.SINGLE,
              size: 6,
            },
          },
          children: [
            new TextRun({
              text: title.toUpperCase(),
              bold: true,
              size: 22, // 11pt
              font: "Calibri",
              color: "222222",
            }),
          ],
        })
      );
    };

    // Summary
    if (normalized.summary) {
      addSectionHeader("Professional Summary");
      paragraphs.push(
        new Paragraph({
          spacing: { after: 150 },
          children: [
            new TextRun({
              text: normalized.summary,
              size: 20,
              font: "Calibri",
            }),
          ],
        })
      );
    }

    const renderers: Record<string, () => void> = {
      experience: () => {
        if (normalized.experiences.length === 0) return;
        addSectionHeader("Professional Experience");
        for (const exp of normalized.experiences) {
          const dateRange = formatResumeDateRange(exp.startDate, exp.endDate, {
            isCurrent: exp.isCurrent,
          });
          paragraphs.push(
            new Paragraph({
              spacing: { before: 120, after: 40 },
              keepNext: true,
              tabStops: [{ type: TabStopType.RIGHT, position: rightTabTwips }],
              children: [
                new TextRun({ text: `${exp.position}`, bold: true, size: 21, font: "Calibri" }),
                new TextRun({
                  text: exp.company ? `  |  ${exp.company}` : "",
                  bold: false,
                  color: "444444",
                  size: 21,
                  font: "Calibri",
                }),
                new TextRun({ text: `\t${dateRange}`, italics: true, size: 19, font: "Calibri" }),
              ],
            })
          );
          for (const bullet of exp.bullets || []) {
            paragraphs.push(
              new Paragraph({
                bullet: { level: 0 },
                spacing: { after: 30 },
                children: [new TextRun({ text: bullet.text, size: 20, font: "Calibri" })],
              })
            );
          }
        }
      },
      education: () => {
        if (normalized.educations.length === 0) return;
        addSectionHeader("Education");
        for (const edu of normalized.educations) {
          paragraphs.push(
            new Paragraph({
              spacing: { before: 80, after: 40 },
              keepNext: true,
              tabStops: [{ type: TabStopType.RIGHT, position: rightTabTwips }],
              children: [
                new TextRun({ text: edu.degree || "Degree", bold: true, size: 20, font: "Calibri" }),
                new TextRun({ text: edu.field ? ` in ${edu.field}` : "", bold: true, size: 20, font: "Calibri" }),
                new TextRun({ text: `  -  ${edu.institution}`, bold: true, size: 20, font: "Calibri" }),
                new TextRun({
                  text: `\t${formatResumeDateRange(edu.startDate, edu.endDate, { isEducation: true })}`,
                  italics: true,
                  size: 19,
                  font: "Calibri",
                }),
              ],
            })
          );
        }
      },
      skills: () => {
        if (normalized.skills.length === 0) return;
        addSectionHeader("Skills");
        const grouped = getGroupedSkills(normalized.skills);
        const hasCategories = grouped.length > 1 || (grouped.length === 1 && Boolean(grouped[0].category));
        if (hasCategories) {
          for (const g of grouped) {
            paragraphs.push(
              new Paragraph({
                spacing: { after: 60 },
                children: [
                  new TextRun({ text: `${g.category}: `, bold: true, size: 20, font: "Calibri" }),
                  new TextRun({ text: g.items.join("  •  "), size: 20, font: "Calibri" }),
                ],
              })
            );
          }
        } else {
          paragraphs.push(
            new Paragraph({
              spacing: { after: 120 },
              children: [
                new TextRun({
                  text: normalized.skills.map((s) => s.name).join("  •  "),
                  size: 20,
                  font: "Calibri",
                }),
              ],
            })
          );
        }
      },
      projects: () => {
        if (normalized.projects.length === 0) return;
        addSectionHeader("Key Projects");
        for (const proj of normalized.projects) {
          const firstBullet = proj.bullets?.[0]?.text || "";
          const hasStackBullet = isPipeTechStackLine(firstBullet);
          const rawStack = hasStackBullet
            ? firstBullet.replace(/\.$/, "")
            : shortenProjectDescription(proj.description) || proj.role || "";
          const stackLine = (rawStack.includes("|") ? rawStack.replace(/\.$/, "").trim() : rawStack)
            .replace(/\b([A-Za-z0-9-]+)\s+(\d+(?:\.\d+)+)\b/g, "$1\u00A0$2");
          const displayBullets = hasStackBullet ? (proj.bullets || []).slice(1) : proj.bullets || [];

          const formattedProjUrl = proj.url ? formatProjectUrlForExport(proj.url, mode) : null;
          const projLinkRuns: Array<TextRun | ExternalHyperlink> = [];
          if (formattedProjUrl) {
            projLinkRuns.push(new TextRun({ text: "\t", size: 18, color: "666666", font: "Calibri" }));
            if (mode === "send") {
              projLinkRuns.push(
                new ExternalHyperlink({
                  link: formattedProjUrl.url,
                  children: [
                    new TextRun({
                      text: formattedProjUrl.displayText,
                      size: 18,
                      color: "154884",
                      font: "Calibri",
                      underline: {},
                    }),
                  ],
                })
              );
            } else {
              projLinkRuns.push(
                new TextRun({
                  text: formattedProjUrl.displayText,
                  size: 18,
                  color: "444444",
                  font: "Calibri",
                })
              );
            }
          }

          paragraphs.push(
            new Paragraph({
              spacing: { before: 100, after: stackLine ? 20 : 40 },
              keepNext: true,
              tabStops: [{ type: TabStopType.RIGHT, position: rightTabTwips }],
              children: [
                new TextRun({ text: proj.name, bold: true, size: 20, font: "Calibri" }),
                ...(proj.role
                  ? [new TextRun({ text: ` (${proj.role})`, bold: true, size: 20, font: "Calibri" })]
                  : []),
                ...projLinkRuns,
              ],
            })
          );
          if (stackLine) {
            paragraphs.push(
              new Paragraph({
                spacing: { after: 40 },
                keepNext: true,
                children: [new TextRun({ text: stackLine, italics: true, color: "374151", size: 19, font: "Calibri" })],
              })
            );
          }
          for (const bullet of displayBullets) {
            paragraphs.push(
              new Paragraph({
                bullet: { level: 0 },
                spacing: { after: 30 },
                children: [new TextRun({ text: bullet.text.replace(/\s+/g, " ").trim(), size: 20, font: "Calibri" })],
              })
            );
          }
        }
      },
      awards: () => {
        if (normalized.awards.length === 0) return;
        addSectionHeader("Achievements & Awards");
        for (const a of normalized.awards) {
          paragraphs.push(
            new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 30 },
              children: [
                new TextRun({ text: a.name, bold: true, size: 20, font: "Calibri" }),
                ...(a.issuer
                  ? [new TextRun({ text: ` — ${a.issuer}`, size: 20, font: "Calibri", color: "444444" })]
                  : []),
                ...(a.issueDate
                  ? [new TextRun({ text: ` (${a.issueDate})`, italics: true, size: 19, font: "Calibri" })]
                  : []),
              ],
            })
          );
        }
      },
      certifications: () => {
        if (normalized.certifications.length === 0) return;
        addSectionHeader("Certifications & Credentials");
        for (const c of normalized.certifications) {
          paragraphs.push(
            new Paragraph({
              bullet: { level: 0 },
              spacing: { after: 30 },
              children: [
                new TextRun({ text: c.name, bold: true, size: 20, font: "Calibri" }),
                ...(c.issuer
                  ? [new TextRun({ text: ` — ${c.issuer}`, size: 20, font: "Calibri", color: "444444" })]
                  : []),
                ...(c.issueDate
                  ? [new TextRun({ text: ` (${c.issueDate})`, italics: true, size: 19, font: "Calibri" })]
                  : []),
              ],
            })
          );
        }
      },
    };

    const rendered = new Set<string>();
    for (const sectionType of normalized.orderedSectionTypes) {
      if (rendered.has(sectionType)) continue;
      rendered.add(sectionType);

      if (renderers[sectionType]) {
        renderers[sectionType]();
        continue;
      }

      const customSec = normalized.extraSections.find((s) => s.type === sectionType);
      if (customSec && customSec.items.length > 0) {
        addSectionHeader(customSec.heading);
        for (const item of customSec.items) {
          paragraphs.push(
            new Paragraph({
              spacing: { before: 80, after: 30 },
              children: [
                new TextRun({ text: item.title || "", bold: true, size: 20, font: "Calibri" }),
                ...(item.organization
                  ? [new TextRun({ text: `  |  ${item.organization}`, size: 20, color: "444444", font: "Calibri" })]
                  : []),
              ],
            })
          );
          for (const b of item.bullets || []) {
            paragraphs.push(
              new Paragraph({
                bullet: { level: 0 },
                spacing: { after: 30 },
                children: [new TextRun({ text: b.text, size: 20, font: "Calibri" })],
              })
            );
          }
        }
      }
    }

    // Page dimensions in twentieths of a point (twips):
    // A4 = 210mm x 297mm -> 11906 x 16838 twips; LETTER = 8.5in x 11in -> 12240 x 15840 twips
    const pageSizeConfig =
      normalized.pageSize === "A4"
        ? { width: 11906, height: 16838 }
        : { width: 12240, height: 15840 };

    const wordDoc = new Document({
      sections: [
        {
          properties: {
            page: {
              size: pageSizeConfig,
              margin: {
                top: 720, // 0.5 in
                bottom: 720,
                left: 720,
                right: 720,
              },
            },
          },
          children: paragraphs,
        },
      ],
    });

    return await Packer.toBlob(wordDoc);
  }
}
