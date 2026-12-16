import { describe, expect, it } from "vitest";
import JSZip from "jszip";
import * as pdfjsLib from "pdfjs-dist/legacy/build/pdf.mjs";
import type { ResumeDoc } from "@/types/resume";
import {
  extractAndNormalizeLinks,
  extractGitHubRepoOrUser,
  extractGitHubUsername,
  extractLinkedInHandle,
  formatLinkForExport,
  formatProjectUrlForExport,
  mergeMissingUserLinksIntoDoc,
  normalizeExternalUrl,
} from "@/lib/export/linkUtils";
import { generateResumePdfBlob } from "@/lib/export/pdfGenerator";
import { DocxGenerator } from "@/lib/export/docxGenerator";
import { PlainTextSerializer } from "@/lib/export/plainTextSerializer";

function buildFixtureDoc(overrides?: Partial<ResumeDoc>): ResumeDoc {
  return {
    schemaVersion: 1,
    documentId: "res_fixture_1",
    versionId: "ver_fixture_1",
    profile: {
      name: "Abhishek Jose",
      fullName: "Abhishek Jose",
      headline: "Full-Stack Systems Engineer",
      email: "abhishek@example.com",
      phone: "+1 (555) 123-4567",
      location: "Austin, TX",
      summary: "Built low-latency web applications and distributed APIs.",
      links: [
        { label: "GitHub", url: "https://github.com/abhishekjose?tab=repositories" },
        { label: "LinkedIn", url: "https://in.linkedin.com/in/abhishek-jose/" },
        { label: "Portfolio", url: "https://www.abhishekjose.dev/" },
      ],
    },
    sections: [],
    template: { id: "classic-ats", version: "1.0", theme: {} },
    page: { size: "A4", targetPages: 1 },
    metadata: { createdAt: "2026-10-01T00:00:00.000Z" },
    experience: [
      {
        id: "exp_1",
        company: "Vercel Labs",
        position: "Software Engineer",
        startDate: "2024-01",
        isCurrent: true,
        location: "Remote",
        bullets: [
          {
            id: "bul_1",
            text: "Reduced dashboard cold load latency by 48% through route-level code splitting and PostgreSQL query projection.",
            provenance: "bank",
            sourceBulletIds: ["src_1"],
            sourceFactIds: [],
            validatorStatus: "passed",
          },
        ],
      },
    ],
    projects: [
      {
        id: "proj_1",
        name: "Adaptive Resume",
        role: "Creator",
        url: "https://github.com/abhishekjose/adaptive-resume",
        description: "Next.js | TypeScript | PostgreSQL",
        bullets: [
          {
            id: "pbul_1",
            text: "Implemented PDF export engine with interactive hyperlinks and print-mode handle sanitization.",
            provenance: "bank",
            sourceBulletIds: ["src_2"],
            sourceFactIds: [],
            validatorStatus: "passed",
          },
        ],
      },
    ],
    education: [
      {
        id: "edu_1",
        institution: "State University",
        degree: "B.S.",
        field: "Computer Science",
        startDate: "2020-09",
        endDate: "2024-05",
      },
    ],
    skills: [
      { name: "TypeScript", category: "Languages" },
      { name: "Next.js", category: "Frameworks" },
      { name: "PostgreSQL", category: "Databases" },
    ],
    certifications: [],
    awards: [],
    ...overrides,
  };
}

async function inspectPdf(blob: Blob): Promise<{ text: string; linkUrls: string[] }> {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const doc = await pdfjsLib.getDocument({ data: bytes, verbosity: 0 }).promise;
  let fullText = "";
  const linkUrls: string[] = [];

  for (let pageNo = 1; pageNo <= doc.numPages; pageNo++) {
    const page = await doc.getPage(pageNo);
    const textContent = await page.getTextContent();
    fullText += textContent.items
      .map((item) => ("str" in item ? item.str : ""))
      .join(" ");
    const annotations = await page.getAnnotations();
    for (const ann of annotations) {
      if (ann.subtype === "Link" && typeof ann.url === "string") {
        linkUrls.push(ann.url);
      }
    }
  }

  return { text: fullText, linkUrls };
}

describe("Link Extraction & Normalization Edge Cases", () => {
  it("extracts GitHub usernames accurately across URL variants", () => {
    expect(extractGitHubUsername("https://github.com/abhishekjose")).toBe("abhishekjose");
    expect(extractGitHubUsername("http://www.github.com/abhishekjose/")).toBe("abhishekjose");
    expect(extractGitHubUsername("github.com/abhishekjose?tab=repositories")).toBe("abhishekjose");
    expect(extractGitHubUsername("https://github.com/abhishekjose#readme")).toBe("abhishekjose");
    expect(extractGitHubUsername("https://github.com/@abhishekjose")).toBe("abhishekjose");
    expect(extractGitHubUsername("https://gist.github.com/abhishekjose/44e12f")).toBe("abhishekjose");
    expect(extractGitHubUsername("https://github.com/users/alice-dev")).toBe("alice-dev");
    expect(extractGitHubUsername("https://github.com/orgs/openai")).toBe("openai");
    expect(extractGitHubUsername("https://github.com/sponsors/octocat")).toBe("octocat");
    expect(extractGitHubUsername("https://octocat.github.io/portfolio/", "GitHub")).toBe("octocat");
    expect(extractGitHubUsername("@octocat", "GitHub")).toBe("octocat");
    expect(extractGitHubUsername("GitHub - abhishekjose")).toBe("abhishekjose");
    expect(extractGitHubUsername("https://https://github.com/fixed-user/")).toBe("fixed-user");
    expect(extractGitHubUsername("https://github.com/explore")).toBeNull();
    expect(extractGitHubRepoOrUser("https://github.com/abhishekjose/adaptive-resume/tree/main")).toBe(
      "abhishekjose/adaptive-resume"
    );
  });

  it("extracts LinkedIn handles accurately across subdomains, mobile paths, and legacy URLs", () => {
    expect(extractLinkedInHandle("https://www.linkedin.com/in/abhishek-jose/")).toBe("abhishek-jose");
    expect(
      extractLinkedInHandle("https://in.linkedin.com/in/abhishek-jose?originalSubdomain=in&trk=public_profile")
    ).toBe("abhishek-jose");
    expect(extractLinkedInHandle("https://www.linkedin.com/mwlite/in/abhishek-jose")).toBe("abhishek-jose");
    expect(extractLinkedInHandle("https://www.linkedin.com/m/in/abhishek-jose/details/experience/")).toBe(
      "abhishek-jose"
    );
    expect(extractLinkedInHandle("https://www.linkedin.com/pub/jane-doe/12/345/678")).toBe("jane-doe");
    expect(extractLinkedInHandle("https://www.linkedin.com/in/jos%C3%A9-p%C3%A9rez-123/")).toBe(
      "josé-pérez-123"
    );
    expect(extractLinkedInHandle("linkedin.com/company/openai/")).toBe("openai");
    expect(extractLinkedInHandle("/in/abhishek-jose")).toBe("abhishek-jose");
    expect(extractLinkedInHandle("abhishek-jose", "LinkedIn")).toBe("abhishek-jose");
    expect(extractLinkedInHandle("https://www.linkedin.com/feed/")).toBeNull();
  });

  it("formats links differently for send mode vs print mode", () => {
    const ghSend = formatLinkForExport(
      { label: "https://github.com/abhishekjose", url: "github.com/abhishekjose/" },
      "send"
    );
    expect(ghSend?.displayText).toBe("GitHub");
    expect(ghSend?.url).toBe("https://github.com/abhishekjose");

    const ghPrint = formatLinkForExport(
      { label: "GitHub", url: "https://www.github.com/abhishekjose?tab=stars" },
      "print"
    );
    expect(ghPrint?.displayText).toBe("GitHub - abhishekjose");

    const liPrint = formatLinkForExport(
      { label: "LinkedIn", url: "https://uk.linkedin.com/in/abhishek-jose/" },
      "print"
    );
    expect(liPrint?.displayText).toBe("LinkedIn - abhishek-jose");

    const sitePrint = formatLinkForExport(
      { label: "Portfolio", url: "https://www.abhishekjose.dev/?utm_source=resume" },
      "print"
    );
    expect(sitePrint?.displayText).toBe("abhishekjose.dev");

    const projPrint = formatProjectUrlForExport("https://github.com/abhishekjose/resume-ai", "print");
    expect(projPrint?.displayText).toBe("GitHub - abhishekjose/resume-ai");

    expect(normalizeExternalUrl("javascript:alert(1)")).toBe("");
  });
});

describe("Existing Users & Legacy Drafted Resumes Hydration", () => {
  it("normalizes legacy link shapes and backfills missing links from user profile", () => {
    const legacyDraft = buildFixtureDoc({
      profile: {
        name: "Existing User",
        fullName: "Existing User",
        email: "",
        links: [],
      },
    });

    const hydrated = mergeMissingUserLinksIntoDoc(
      legacyDraft,
      {
        displayName: "Existing User",
        contactEmail: "existing@example.com",
        phone: "+1 555 222 3333",
        location: "New York, NY",
        githubUrl: "github.com/existingdev",
        linkedinUrl: "linkedin.com/in/existing-dev/",
        portfolioUrl: "https://existingdev.io",
      },
      { backfillContact: true }
    );

    expect(hydrated.profile.email).toBe("existing@example.com");
    expect(hydrated.profile.links).toEqual([
      { label: "GitHub", url: "https://github.com/existingdev" },
      { label: "LinkedIn", url: "https://linkedin.com/in/existing-dev" },
      { label: "Portfolio", url: "https://existingdev.io" },
    ]);
  });

  it("respects user-customized links and extracts legacy string/contact formats", () => {
    const legacyContactDraft = buildFixtureDoc({
      profile: { name: "Legacy User", fullName: "Legacy User", links: [] },
      metadata: { createdAt: "2025-01-01T00:00:00.000Z" },
    }) as ResumeDoc & { contact?: { links?: unknown[]; githubUrl?: string } };
    legacyContactDraft.contact = {
      links: ["https://www.linkedin.com/in/legacy-user/", { text: "Site", href: "legacyuser.dev" }],
      githubUrl: "legacy-gh",
    };

    const normalized = extractAndNormalizeLinks(legacyContactDraft);
    expect(normalized.map((l) => l.url)).toContain("https://www.linkedin.com/in/legacy-user");
    expect(normalized.map((l) => l.url)).toContain("https://legacyuser.dev");

    const customizedDraft = buildFixtureDoc({
      profile: {
        name: "Custom User",
        fullName: "Custom User",
        links: [],
      },
      metadata: {
        createdAt: "2026-01-01T00:00:00.000Z",
        customizedLinks: true,
      },
    });

    const afterBackfill = mergeMissingUserLinksIntoDoc(customizedDraft, {
      githubUrl: "https://github.com/should-not-restore",
    });
    expect(afterBackfill.profile.links).toEqual([]);
  });
});

describe("PDF & DOCX Send vs Print Exports", () => {
  it("embeds clickable PDF Link annotations in send mode and emits clean handles without links in print mode", async () => {
    const doc = buildFixtureDoc();

    const sendBlob = generateResumePdfBlob(doc, { mode: "send" });
    const sendParsed = await inspectPdf(sendBlob);
    expect(sendParsed.linkUrls).toContain("mailto:abhishek@example.com");
    expect(sendParsed.linkUrls).toContain("https://github.com/abhishekjose?tab=repositories");
    expect(sendParsed.linkUrls).toContain("https://in.linkedin.com/in/abhishek-jose");
    expect(sendParsed.linkUrls).toContain("https://www.abhishekjose.dev/");
    expect(sendParsed.linkUrls).toContain("https://github.com/abhishekjose/adaptive-resume");
    expect(sendParsed.text).toContain("GitHub");
    expect(sendParsed.text).toContain("LinkedIn");

    const printBlob = generateResumePdfBlob(doc, { mode: "print" });
    const printParsed = await inspectPdf(printBlob);
    expect(printParsed.linkUrls).toHaveLength(0);
    expect(printParsed.text).not.toMatch(/https?:\/\//i);
    expect(printParsed.text).toContain("GitHub - abhishekjose");
    expect(printParsed.text).toContain("LinkedIn - abhishek-jose");
    expect(printParsed.text).toContain("abhishekjose.dev");
    expect(printParsed.text).toContain("GitHub - abhishekjose/adaptive-resume");
  });

  it("embeds ExternalHyperlink relationships in DOCX send mode and clean handles in print mode", async () => {
    const doc = buildFixtureDoc();

    const sendBlob = await DocxGenerator.generateDocxBlob(doc, { mode: "send" });
    const sendZip = await JSZip.loadAsync(await sendBlob.arrayBuffer());
    const sendRels = await sendZip.file("word/_rels/document.xml.rels")?.async("text");
    const sendXml = await sendZip.file("word/document.xml")?.async("text");
    expect(sendRels).toContain("https://github.com/abhishekjose");
    expect(sendRels).toContain("https://in.linkedin.com/in/abhishek-jose");
    expect(sendRels).toContain("mailto:abhishek@example.com");
    expect(sendXml).toContain("w:hyperlink");

    const printBlob = await DocxGenerator.generateDocxBlob(doc, { mode: "print" });
    const printZip = await JSZip.loadAsync(await printBlob.arrayBuffer());
    const printXml = await printZip.file("word/document.xml")?.async("text");
    expect(printXml).not.toContain("w:hyperlink");
    expect(printXml).toContain("GitHub - abhishekjose");
    expect(printXml).toContain("LinkedIn - abhishek-jose");
    expect(printXml).toContain("abhishekjose.dev");

    const plainPrint = PlainTextSerializer.serialize(doc, { mode: "print" });
    expect(plainPrint).toContain("GitHub - abhishekjose | LinkedIn - abhishek-jose | abhishekjose.dev");
  });
});
