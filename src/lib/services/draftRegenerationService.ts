import { z } from "zod";
import { db } from "@/lib/db/client";
import {
  aiRuns,
  achievementBullets,
  bankEntries,
  bulletFacts,
  jdAnalyses,
  jobs,
  users,
} from "@/lib/db/schema";
import { and, desc, eq, isNull } from "drizzle-orm";
import crypto from "crypto";
import { ResumeService } from "@/lib/services/resumeService";
import { UsageLimitService } from "@/lib/services/usageLimitService";
import { ProviderFactory } from "@/lib/ai/providerFactory";
import { CredentialService } from "./credentialService";
import type { LlmProvider } from "@/lib/ai/providerInterface";
import { CanaryDetector } from "@/lib/intelligence/canaryDetector";
import { TruthBoundValidator } from "@/lib/tailoring/truthBoundValidator";
import { BulletRetriever } from "@/lib/tailoring/bulletRetriever";
import {
  fetchActiveBankEntries,
  fetchActiveBullets,
  fetchUserBulletFacts,
} from "@/lib/db/projections";
import {
  adaptSummaryForRole,
  consolidateAwardsForDisplay,
  evaluateCanonicalJdMatches,
  extractCanonicalJdKeywords,
  extractOrderedSkillsFromVault,
  extractProfileSummaryFromEntries,
  normalizeDistinctAwardIssuer,
  selectExperienceBulletsForRole,
  selectProjectAnglePoints,
  sortProjectsByConfidenceAndRelevance,
} from "@/lib/tailoring/projectAngleSelector";
import { budgetResumeForOnePageA4 } from "@/lib/editor/onePageA4Budgeter";
import { compareReverseChronological, sortResumeDocChronologically } from "@/lib/utils/resumeOrderUtils";
import { shortenProjectDescription } from "@/lib/utils/projectUtils";
import { AchievementBullet, BankEntry, StructuredFact } from "@/types/bank";
import { JDAnalysis } from "@/types/job";
import {
  ResumeBulletDoc,
  ResumeCertification,
  ResumeDoc,
  ResumeExperience,
  ResumeProject,
  ResumeSectionDoc,
  ResumeSkill,
} from "@/types/resume";

const SECTION_KEYS = ["profile", "skills", "experience", "projects", "education", "certifications"] as const;

const LlmBulletSchema = z.object({
  id: z.string().optional(),
  text: z.string().min(4).max(600),
  sourceBulletIds: z.array(z.string()).optional(),
});

const LlmExperienceSchema = z.object({
  id: z.string().optional(),
  company: z.string().optional(),
  position: z.string().optional(),
  bullets: z.array(LlmBulletSchema).max(6).default([]),
});

const LlmProjectSchema = z.object({
  id: z.string().optional(),
  name: z.string().optional(),
  role: z.string().optional(),
  description: z.string().nullable().optional(),
  bullets: z.array(LlmBulletSchema).max(5).default([]),
});

const LlmDraftRegenerationSchema = z.object({
  changeSummary: z.string().min(5).max(500),
  appliedPoints: z.array(z.string()).max(8).default([]),
  profile: z
    .object({
      headline: z.string().max(180).optional(),
      summary: z.string().max(1200).optional(),
      hideSummary: z.boolean().optional(),
    })
    .optional(),
  experience: z.array(LlmExperienceSchema).max(5).optional(),
  projects: z.array(LlmProjectSchema).max(5).optional(),
  skills: z
    .array(
      z.object({
        name: z.string().min(1).max(80),
        category: z.string().max(60).optional(),
      })
    )
    .max(50)
    .optional(),
  removeAwards: z.boolean().optional(),
  removeCertifications: z.boolean().optional(),
  sectionOrder: z.array(z.string()).max(10).optional(),
  condenseForOnePage: z.boolean().optional(),
});

export interface RegenerateDraftInput {
  instruction?: string;
  currentDoc?: ResumeDoc;
  providerOverride?: LlmProvider;
  timeoutMs?: number;
}

export interface RegenerateDraftResult {
  document: ResumeDoc;
  changeSummary: string;
  appliedPoints: string[];
  engine: "ai" | "deterministic";
  model: string;
  providerLabel: string;
  fallbackReason: string | null;
}

function cleanText(text?: string | null): string {
  return (text || "").replace(/\s+/g, " ").trim();
}

function normalizeSectionKey(raw: string): string | null {
  const lower = raw.trim().toLowerCase();
  if (!lower) return null;
  if (lower.includes("profile") || lower.includes("summary") || lower.includes("header")) return "profile";
  if (lower.includes("skill")) return "skills";
  if (lower.includes("exp") || lower.includes("work") || lower.includes("leadership")) return "experience";
  if (lower.includes("proj")) return "projects";
  if (lower.includes("edu")) return "education";
  if (lower.includes("cert") || lower.includes("award") || lower.includes("achiev")) return "certifications";
  return null;
}

function formatAiProviderLabel(providerName: string, modelName?: string | null): string {
  const model = (modelName || "").trim();
  if (!model) return `AI (${providerName})`;
  const lowerModel = model.toLowerCase();
  let vendor = providerName;
  if (lowerModel.includes(":free") || lowerModel.startsWith("openrouter/") || providerName.toLowerCase() === "openrouter") {
    vendor = "OpenRouter";
  } else if (providerName.toLowerCase() === "groq") {
    vendor = "Groq";
  } else if (providerName.toLowerCase() === "gemini") {
    vendor = "Gemini";
  }
  return `AI · ${vendor} (${model})`;
}

/**
 * Keeps `doc.sections` synchronized with the flat canonical arrays (`experience`, `projects`, `skills`, etc.)
 * so form tabs, templates, and plain-text exporters always stay consistent.
 */
export function syncResumeSections(doc: ResumeDoc): ResumeDoc {
  const existingMap = new Map((doc.sections || []).map((s) => [s.type, s]));

  const experienceSection: ResumeSectionDoc = {
    id: existingMap.get("experience")?.id || "sec_exp",
    type: "experience",
    heading: existingMap.get("experience")?.heading || "Experience",
    visible: existingMap.get("experience")?.visible ?? true,
    items: (doc.experience || []).map((e) => ({
      id: e.id,
      sourceEntryId: e.id,
      sourceBulletIds: (e.bullets || []).flatMap((b) =>
        b.sourceBulletIds && b.sourceBulletIds.length > 0 ? b.sourceBulletIds : [b.id]
      ),
      title: e.position,
      organization: e.company,
      dates: { start: e.startDate, end: e.endDate || undefined, current: e.isCurrent },
      location: e.location,
      bullets: e.bullets || [],
    })),
  };

  const projectsSection: ResumeSectionDoc = {
    id: existingMap.get("projects")?.id || "sec_projects",
    type: "projects",
    heading: existingMap.get("projects")?.heading || "Projects",
    visible: existingMap.get("projects")?.visible ?? true,
    items: (doc.projects || []).map((p) => ({
      id: p.id,
      sourceEntryId: p.id,
      sourceBulletIds: (p.bullets || []).flatMap((b) =>
        b.sourceBulletIds && b.sourceBulletIds.length > 0 ? b.sourceBulletIds : [b.id]
      ),
      title: p.name,
      organization: p.role,
      bullets: p.bullets || [],
    })),
  };

  const educationSection: ResumeSectionDoc = {
    id: existingMap.get("education")?.id || "sec_edu",
    type: "education",
    heading: existingMap.get("education")?.heading || "Education",
    visible: existingMap.get("education")?.visible ?? true,
    items: (doc.education || []).map((ed) => ({
      id: ed.id,
      sourceEntryId: ed.id,
      sourceBulletIds: [],
      title: ed.degree,
      organization: ed.institution,
      dates: { start: ed.startDate, end: ed.endDate },
      bullets: [],
    })),
  };

  const skillsSection: ResumeSectionDoc = {
    id: existingMap.get("skills")?.id || "sec_skills",
    type: "skills",
    heading: existingMap.get("skills")?.heading || "Skills",
    visible: existingMap.get("skills")?.visible ?? true,
    items: existingMap.get("skills")?.items || [],
  };

  const nextSections: ResumeSectionDoc[] = [
    experienceSection,
    projectsSection,
    educationSection,
    skillsSection,
    ...(doc.sections || []).filter(
      (s) => !["experience", "projects", "education", "skills"].includes(s.type)
    ),
  ];

  return {
    ...doc,
    sections: nextSections,
    metadata: {
      ...doc.metadata,
      updatedAt: new Date().toISOString(),
    },
  };
}

function extractInstructionKeywords(instruction: string): string[] {
  const canonical = extractCanonicalJdKeywords([instruction]);
  const extraTokens = instruction
    .toLowerCase()
    .replace(/[^a-z0-9+.#/\s-]/g, " ")
    .split(/\s+/)
    .filter((w) => w.length >= 3 && !STOP_INSTRUCTION_WORDS.has(w));
  return Array.from(new Set([...canonical, ...extraTokens]));
}

const STOP_INSTRUCTION_WORDS = new Set([
  "the", "and", "for", "with", "that", "this", "from", "into", "more", "less", "make",
  "change", "update", "regenerate", "draft", "resume", "please", "want", "focus",
  "highlight", "emphasize", "put", "move", "above", "below", "before", "after", "first",
  "last", "top", "bottom", "only", "keep", "add", "include", "drop", "remove", "using",
  "according", "point", "section", "bullets", "bullet", "work", "experience", "projects",
]);

function matchesEntryName(entryTitle: string, org: string | null | undefined, instructionLower: string): boolean {
  const candidates = [entryTitle, org || ""]
    .map((s) => s.trim().toLowerCase())
    .filter((s) => s.length >= 3);

  for (const cand of candidates) {
    if (instructionLower.includes(cand)) return true;
    const words = cand.split(/[^a-z0-9]+/).filter((w) => w.length >= 4);
    if (words.some((w) => new RegExp(`\\b${w}\\b`, "i").test(instructionLower))) {
      return true;
    }
  }
  return false;
}

function wantsRemoval(nameCandidates: string[], instructionLower: string): boolean {
  for (const name of nameCandidates) {
    const clean = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!clean || clean.length < 3) continue;
    if (
      new RegExp(`\\b(?:drop|remove|exclude|hide|omit|skip|delete)\\b[^.\\n]{0,35}\\b${clean}`, "i").test(
        instructionLower
      )
    ) {
      return true;
    }
  }
  return false;
}

function wantsInclusionOrPriority(nameCandidates: string[], instructionLower: string): boolean {
  for (const name of nameCandidates) {
    const clean = name.toLowerCase().replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    if (!clean || clean.length < 3) continue;
    if (
      new RegExp(
        `\\b(?:add|include|use|bring|restore|prioritize|highlight|feature|move|put|top|first)\\b[^.\\n]{0,40}\\b${clean}|\\b${clean}[^.\\n]{0,30}\\b(?:first|top|higher|instead)`,
        "i"
      ).test(instructionLower)
    ) {
      return true;
    }
  }
  return false;
}

function deriveRequestedSectionOrder(instruction: string, currentOrder?: string[]): { order: string[] | null; changed: boolean } {
  const baseOrder = Array.from(
    new Set([
      ...(currentOrder || []).map((s) => normalizeSectionKey(s)).filter((s): s is string => Boolean(s)),
      ...SECTION_KEYS,
    ])
  );
  const lower = instruction.toLowerCase();
  let order = [...baseOrder];
  let changed = false;

  const moveBefore = (moving: string, anchor: string) => {
    const mIdx = order.indexOf(moving);
    const aIdx = order.indexOf(anchor);
    if (mIdx !== -1 && aIdx !== -1 && mIdx > aIdx) {
      order.splice(mIdx, 1);
      order.splice(aIdx, 0, moving);
      changed = true;
    }
  };

  if (/\bprojects?\s+(?:before|above)\s+(?:experience|work)\b/i.test(lower) || /\bput\s+projects?\s+first\b/i.test(lower)) {
    moveBefore("projects", "experience");
  }
  if (/\b(?:experience|work)\s+(?:before|above)\s+projects?\b/i.test(lower) || /\bput\s+(?:experience|work)\s+first\b/i.test(lower)) {
    moveBefore("experience", "projects");
  }
  if (/\beducation\s+(?:before|above|top)\b/i.test(lower) || /\beducation\s+first\b/i.test(lower)) {
    moveBefore("education", "skills");
    moveBefore("education", "experience");
  }
  if (/\bskills?\s+(?:at\s+(?:the\s+)?bottom|last|below\s+(?:experience|projects?)|after\s+(?:experience|projects?))\b/i.test(lower)) {
    order = order.filter((s) => s !== "skills");
    const certIdx = order.indexOf("certifications");
    if (certIdx !== -1) order.splice(certIdx, 0, "skills");
    else order.push("skills");
    changed = true;
  } else if (/\bskills?\s+(?:at\s+(?:the\s+)?top|first|before\s+(?:experience|projects?))\b/i.test(lower)) {
    moveBefore("skills", "experience");
    moveBefore("skills", "projects");
  }

  return { order: changed ? order : null, changed };
}

function tightenBulletSentence(text: string): string {
  let next = cleanText(text);
  next = next
    .replace(/^(?:responsible for|tasked with|worked on helping to|helped with|actively)\s+/i, "")
    .replace(/\s+in order to\s+/gi, " to ")
    .replace(/\s+which resulted in\s+/gi, ", achieving ")
    .replace(/\s+for the purpose of\s+/gi, " for ");
  return next.charAt(0).toUpperCase() + next.slice(1);
}

export class DraftRegenerationService {
  static async regenerateDraft(
    userId: string,
    resumeId: string,
    input: RegenerateDraftInput
  ): Promise<RegenerateDraftResult> {
    const instruction = cleanText(input.instruction);

    const [resume, [userRecord], entriesRaw, bulletsRaw, factsRaw] = await Promise.all([
      ResumeService.getResume(userId, resumeId),
      db
        .select({
          email: users.email,
          displayName: users.displayName,
          contactEmail: users.contactEmail,
          phone: users.phone,
          location: users.location,
          headline: users.headline,
          githubUrl: users.githubUrl,
          linkedinUrl: users.linkedinUrl,
          portfolioUrl: users.portfolioUrl,
        })
        .from(users)
        .where(eq(users.id, userId))
        .limit(1),
      fetchActiveBankEntries(userId),
      fetchActiveBullets(userId),
      fetchUserBulletFacts(userId),
    ]);

    if (!resume) {
      throw new Error("Resume not found");
    }

    const baseDocRaw = input.currentDoc || (resume.latestVersion?.resumeDocJson as unknown as ResumeDoc | undefined);
    if (!baseDocRaw) {
      throw new Error("Resume document version not found");
    }

    const targetJobId = baseDocRaw.jobId || resume.document.jobId || null;
    const [jobRows, jdRows] = targetJobId
      ? await Promise.all([
          db
            .select({
              title: jobs.title,
              company: jobs.company,
              rawText: jobs.rawText,
            })
            .from(jobs)
            .where(and(eq(jobs.userId, userId), eq(jobs.id, targetJobId)))
            .limit(1),
          db
            .select({ analysisJson: jdAnalyses.analysisJson })
            .from(jdAnalyses)
            .where(and(eq(jdAnalyses.userId, userId), eq(jdAnalyses.jobId, targetJobId)))
            .orderBy(desc(jdAnalyses.createdAt))
            .limit(1),
        ])
      : [[], []];

    // Assemble grounded Career Vault structures
    const factsByBulletId = new Map<string, StructuredFact[]>();
    for (const f of factsRaw) {
      if (f.bulletId) {
        const list = factsByBulletId.get(f.bulletId) || [];
        list.push(f as unknown as StructuredFact);
        factsByBulletId.set(f.bulletId, list);
      }
    }

    const bulletsByEntryId = new Map<string, AchievementBullet[]>();
    for (const b of bulletsRaw) {
      const list = bulletsByEntryId.get(b.entryId) || [];
      list.push({
        ...(b as unknown as AchievementBullet),
        facts: factsByBulletId.get(b.id) || [],
      });
      bulletsByEntryId.set(b.entryId, list);
    }

    const vaultEntries: BankEntry[] = entriesRaw.map((e) => ({
      ...(e as unknown as BankEntry),
      bullets: bulletsByEntryId.get(e.id) || [],
    }));

    const jdAnalysis = jdRows[0]?.analysisJson as unknown as JDAnalysis | undefined;
    const jobRow = jobRows[0];
    const canaryScan = jobRow?.rawText ? CanaryDetector.detectCanaryTraps(jobRow.rawText) : null;
    const quarantinedKeywords = canaryScan?.quarantinedKeywords || [];
    const jdKeywords = jdAnalysis
      ? extractCanonicalJdKeywords([
          ...(jdAnalysis.keywords || []).map((k) => k.canonical),
          ...(jdAnalysis.role?.domain || []),
        ])
      : [];

    const instructionKeywords = instruction ? extractInstructionKeywords(instruction) : [];
    const combinedFocusKeywords = Array.from(new Set([...instructionKeywords, ...jdKeywords]));

    const userEmail = userRecord?.email || null;
    const provider =
      input.providerOverride ||
      (await CredentialService.resolveUserPreferredProvider(userId, "reasoning", userEmail));
    const isLocalProvider =
      provider.name === "local-deterministic" || provider.name === "local_deterministic";

    let aiAttemptResult: RegenerateDraftResult | null = null;
    let fallbackReason: string | null = null;

    if (!isLocalProvider) {
      let quotaReserved = false;
      try {
        const reservation = await UsageLimitService.checkAndReserveAiGeneration(userId).catch(() => ({
          reserved: true,
        }));
        quotaReserved = Boolean(reservation?.reserved);
      } catch {
        quotaReserved = false;
      }

      if (!quotaReserved) {
        fallbackReason = "Monthly AI quota reached; applied grounded deterministic regeneration instead.";
      } else {
        const timeoutMs = input.timeoutMs ?? 16_000;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          const compactDraft = {
            profile: {
              headline: baseDocRaw.profile?.headline || "",
              summary: baseDocRaw.profile?.summary || "",
            },
            experience: (baseDocRaw.experience || []).map((e) => ({
              id: e.id,
              company: e.company,
              position: e.position,
              startDate: e.startDate,
              endDate: e.endDate,
              isCurrent: e.isCurrent,
              bullets: (e.bullets || []).map((b) => ({
                id: b.id,
                text: b.text,
                sourceBulletIds: b.sourceBulletIds,
              })),
            })),
            projects: (baseDocRaw.projects || []).map((p) => ({
              id: p.id,
              name: p.name,
              role: p.role,
              description: p.description,
              bullets: (p.bullets || []).map((b) => ({
                id: b.id,
                text: b.text,
                sourceBulletIds: b.sourceBulletIds,
              })),
            })),
            skills: baseDocRaw.skills || [],
            awards: baseDocRaw.awards || [],
            certifications: baseDocRaw.certifications || [],
            sectionOrder: baseDocRaw.template?.theme?.sectionOrder || [...SECTION_KEYS],
          };

          const compactVault = vaultEntries
            .filter((e) => e.entryType !== "education")
            .map((e) => ({
              id: e.id,
              type: e.entryType,
              title: e.title,
              org: e.organization || undefined,
              startDate: e.startDate || undefined,
              endDate: e.endDate || undefined,
              isCurrent: e.isCurrent,
              context: e.descriptionContext || undefined,
              bullets: (e.bullets || [])
                .filter((b) => b.usagePolicy !== "never_use")
                .map((b) => ({ id: b.id, text: b.text })),
            }));

          const llmPromise = provider.generateStructured<z.infer<typeof LlmDraftRegenerationSchema>>({
            task: "rewrite",
            systemPrompt: [
              "You are a precision Truth-Bound Resume Editor regenerating an existing resume draft according to the candidate's explicit instruction.",
              "STRICT RULES:",
              "1. Follow the candidate's `instruction` accurately: modify summary/headline, reorder/swap/remove/add projects or experience bullets from `careerVault`, adjust skills focus, reorder sections, or tighten wording cleanly.",
              "2. Summary quality: establish candidate identity, strongest specialization, verified ownership, and target role; NEVER use generic motivational filler ('likes building things', 'picking up new tools quickly', 'turns ideas into working products').",
              "3. Bullets & Projects: frame with Action + Technical Implementation + Engineering Context + Verified Outcome/Complexity; eliminate redundant intra-entry paraphrases and vague pitches ('AI-powered platform', 'seamless integration') without concrete technical mechanisms.",
              "4. Skills taxonomy: categorize cleanly into Programming Languages (excluding HTML/CSS), Frontend Development, Backend Development, Databases, Cloud & Infrastructure, AI/ML, Developer Tools; omit generic soft-skill fluff from TECHNICAL SKILLS and avoid keyword stuffing.",
              "5. Preserve untouched sections/entries cleanly from `currentDraft` unless the instruction requires changing them.",
              "6. TRUTH GROUNDING: NEVER invent jobs, employers, degrees, dates, percentages, numbers, or technologies not evidenced in `careerVault`, `currentDraft`, or explicitly stated in the user's `instruction`.",
              "7. Keep exact `id` and `sourceBulletIds` whenever editing or reusing items/bullets from `currentDraft` or `careerVault`.",
              "8. CANARY TRAP PROTECTION: Never copy fake/quarantined JD terms not backed by `careerVault`.",
              "9. Return valid JSON ONLY matching:",
              '{ "changeSummary": string, "appliedPoints": string[], "profile": { "headline"?: string, "summary"?: string, "hideSummary"?: boolean }, "experience"?: [{ "id"?: string, "company"?: string, "position"?: string, "bullets": [{ "id"?: string, "text": string, "sourceBulletIds"?: string[] }] }], "projects"?: [{ "id"?: string, "name"?: string, "role"?: string, "description"?: string|null, "bullets": [{ "id"?: string, "text": string, "sourceBulletIds"?: string[] }] }], "skills"?: [{ "name": string, "category"?: string }], "removeAwards"?: boolean, "removeCertifications"?: boolean, "sectionOrder"?: string[], "condenseForOnePage"?: boolean }',
            ].join("\n"),
            userPayload: {
              instruction:
                instruction ||
                "Regenerate a cleaner, tighter, role-tailored version of this resume draft using the Career Vault.",
              targetJob: jobRow
                ? {
                    title: jobRow.title,
                    company: jobRow.company,
                    keywords: jdKeywords.slice(0, 15),
                  }
                : null,
              currentDraft: compactDraft,
              careerVault: compactVault,
            },
            schema: {},
            maxOutputTokens: 2600,
            temperature: 0.25,
          });

          const timeoutPromise = new Promise<never>((_, reject) => {
            timer = setTimeout(() => reject(new Error("AI draft regeneration timed out")), timeoutMs);
          });

          const response = await Promise.race([llmPromise, timeoutPromise]);
          const modelName = response?.model || "";
          if (!modelName || modelName === "deterministic-v1") {
            fallbackReason =
              "External AI provider was unavailable or rate-limited; applied deterministic regeneration.";
          } else {
            const parsed = LlmDraftRegenerationSchema.safeParse(response?.data);
            if (!parsed.success) {
              fallbackReason = "AI output could not be validated; applied deterministic regeneration cleanly.";
            } else {
              const mergedDoc = this.applyValidatedAiPatch({
                patch: parsed.data,
                instruction,
                baseDoc: baseDocRaw,
                vaultEntries,
                userFacts: factsRaw as unknown as StructuredFact[],
                jdKeywords: combinedFocusKeywords,
                quarantinedKeywords,
              });

              await db
                .insert(aiRuns)
                .values({
                  id: crypto.randomUUID(),
                  userId,
                  taskType: "rewrite",
                  jobId: targetJobId,
                  resumeVersionId: resume.latestVersion?.id || null,
                  provider: provider.name,
                  model: modelName,
                  promptVersion: "draft-regen-v1.0",
                  tokensIn: response.usage?.promptTokens || 0,
                  tokensOut: response.usage?.completionTokens || 0,
                  validatorReportJson: {
                    instruction,
                    changeSummary: parsed.data.changeSummary,
                    appliedPoints: parsed.data.appliedPoints,
                  } as any,
                })
                .catch(() => undefined);

              if (response.usage?.totalTokens) {
                await UsageLimitService.recordAiTokens(userId, response.usage.totalTokens).catch(() => undefined);
              }

              aiAttemptResult = {
                document: mergedDoc,
                changeSummary: parsed.data.changeSummary,
                appliedPoints:
                  parsed.data.appliedPoints.length > 0
                    ? parsed.data.appliedPoints
                    : [parsed.data.changeSummary],
                engine: "ai",
                model: modelName,
                providerLabel: formatAiProviderLabel(provider.name, modelName),
                fallbackReason: null,
              };
            }
          }
        } catch (err: any) {
          fallbackReason = err?.message || "AI draft regeneration failed; fell back to deterministic regeneration.";
        } finally {
          if (timer) clearTimeout(timer);
        }
      }
    }

    if (aiAttemptResult) {
      return aiAttemptResult;
    }

    return this.applyDeterministicRegeneration({
      instruction,
      baseDoc: baseDocRaw,
      vaultEntries,
      jdKeywords: combinedFocusKeywords,
      userHeadline: userRecord?.headline || baseDocRaw.profile?.headline || "",
      quarantinedKeywords,
      fallbackReason,
    });
  }

  /**
   * Applies an AI-generated patch onto `baseDoc` while enforcing Career Vault grounding,
   * Canary keyword stripping, metadata preservation, and exact section syncing.
   */
  private static applyValidatedAiPatch(params: {
    patch: z.infer<typeof LlmDraftRegenerationSchema>;
    instruction: string;
    baseDoc: ResumeDoc;
    vaultEntries: BankEntry[];
    userFacts: StructuredFact[];
    jdKeywords: string[];
    quarantinedKeywords: string[];
  }): ResumeDoc {
    const { patch, instruction, baseDoc, vaultEntries, userFacts, jdKeywords, quarantinedKeywords } = params;

    const baseExpById = new Map((baseDoc.experience || []).map((e) => [e.id, e]));
    const baseExpByTitle = new Map(
      (baseDoc.experience || []).map((e) => [`${e.position}::${e.company}`.toLowerCase(), e])
    );
    const vaultExpById = new Map(vaultEntries.filter((e) => e.entryType === "experience").map((e) => [e.id, e]));
    const vaultExpByTitle = new Map(
      vaultEntries
        .filter((e) => e.entryType === "experience")
        .map((e) => [e.title.trim().toLowerCase(), e])
    );

    const baseProjById = new Map((baseDoc.projects || []).map((p) => [p.id, p]));
    const baseProjByName = new Map((baseDoc.projects || []).map((p) => [p.name.trim().toLowerCase(), p]));
    const vaultProjById = new Map(vaultEntries.filter((e) => e.entryType === "project").map((e) => [e.id, e]));
    const vaultProjByName = new Map(
      vaultEntries
        .filter((e) => e.entryType === "project")
        .map((e) => [e.title.trim().toLowerCase(), e])
    );

    const allBulletMap = new Map<string, AchievementBullet>();
    for (const entry of vaultEntries) {
      for (const b of entry.bullets || []) {
        allBulletMap.set(b.id, b);
      }
    }

    const quarantineSet = new Set(quarantinedKeywords.map((k) => k.toLowerCase()));
    const containsQuarantined = (text: string): boolean => {
      const lower = text.toLowerCase();
      for (const q of quarantineSet) {
        if (q && lower.includes(q)) return true;
      }
      return false;
    };

    // Build grounded corpus per entry for numeric/entity verification (includes user instruction so explicit user edits pass)
    const sanitizeBulletForEntry = (
      candidate: z.infer<typeof LlmBulletSchema>,
      fallbackBulletText: string | undefined,
      entryObj: BankEntry | undefined,
      existingBaseBullets: ResumeBulletDoc[]
    ): ResumeBulletDoc | null => {
      const proposed = cleanText(candidate.text);
      if (!proposed) return null;
      if (containsQuarantined(proposed)) {
        return fallbackBulletText
          ? {
              id: candidate.id || `bul_${crypto.randomUUID()}`,
              text: fallbackBulletText,
              provenance: "bank",
              sourceBulletIds: candidate.sourceBulletIds || [],
              sourceFactIds: [],
              validatorStatus: "passed",
            }
          : null;
      }

      const matchedVaultBullet =
        (candidate.id ? allBulletMap.get(candidate.id) : undefined) ??
        (candidate.sourceBulletIds?.[0] ? allBulletMap.get(candidate.sourceBulletIds[0]) : undefined) ??
        (entryObj?.bullets || []).find(
          (b) => b.text.trim().toLowerCase() === (fallbackBulletText || "").trim().toLowerCase()
        );

      const allowedSourceParts = [
        instruction,
        entryObj?.title || "",
        entryObj?.organization || "",
        entryObj?.descriptionContext || "",
        ...(entryObj?.bullets || []).map((b) => b.text),
        ...existingBaseBullets.map((b) => b.text),
      ];
      const allowedText = allowedSourceParts.join(" ");
      const scopedFacts = entryObj
        ? (entryObj.bullets || []).flatMap((b) => b.facts || [])
        : userFacts;

      const check = TruthBoundValidator.findUngroundedTokens(
        proposed,
        allowedText,
        entryObj ? [entryObj] : vaultEntries,
        scopedFacts,
        quarantinedKeywords
      );

      const safeText =
        check.ungroundedNumbers.length > 0 || check.ungroundedEntities.length > 0
          ? fallbackBulletText || matchedVaultBullet?.text || proposed
          : proposed;

      const sourceIds =
        candidate.sourceBulletIds && candidate.sourceBulletIds.length > 0
          ? candidate.sourceBulletIds.filter((id) => allBulletMap.has(id))
          : matchedVaultBullet
            ? [matchedVaultBullet.id]
            : [];

      const unchanged = matchedVaultBullet && cleanText(matchedVaultBullet.text) === cleanText(safeText);
      return {
        id: candidate.id || matchedVaultBullet?.id || `bul_${crypto.randomUUID()}`,
        text: cleanText(safeText),
        provenance: unchanged ? "bank" : sourceIds.length > 0 ? "ai-rewrite" : "manual",
        sourceBulletIds: sourceIds,
        sourceFactIds: (matchedVaultBullet?.facts || []).map((f) => f.id),
        validatorStatus: "passed",
      };
    };

    // Profile patch
    const nextHeadline =
      patch.profile?.headline !== undefined ? cleanText(patch.profile.headline) : baseDoc.profile?.headline || "";
    const nextSummary = patch.profile?.hideSummary
      ? ""
      : patch.profile?.summary !== undefined
        ? cleanText(patch.profile.summary)
        : baseDoc.profile?.summary || "";

    // Experience merge (guard against accidental empty array wiping section unless explicitly emptied)
    const nextExperience: ResumeExperience[] =
      patch.experience && patch.experience.length > 0
        ? patch.experience
          .map((item): ResumeExperience | null => {
            const baseItem =
              (item.id ? baseExpById.get(item.id) : undefined) ??
              (item.position && item.company
                ? baseExpByTitle.get(`${item.position}::${item.company}`.toLowerCase())
                : undefined) ??
              (item.position
                ? (baseDoc.experience || []).find(
                    (e) => e.position.toLowerCase() === item.position!.trim().toLowerCase()
                  )
                : undefined);

            const vaultItem =
              (item.id ? vaultExpById.get(item.id) : undefined) ??
              (item.position ? vaultExpByTitle.get(item.position.trim().toLowerCase()) : undefined);

            if (!baseItem && !vaultItem) return null;

            const baseBulletsMap = new Map((baseItem?.bullets || []).map((b) => [b.id, b]));
            const nextBullets = (item.bullets || [])
              .map((b, idx) => {
                const fallbackText =
                  (b.id ? baseBulletsMap.get(b.id)?.text : undefined) ??
                  (b.sourceBulletIds?.[0] ? allBulletMap.get(b.sourceBulletIds[0])?.text : undefined) ??
                  baseItem?.bullets?.[idx]?.text;
                return sanitizeBulletForEntry(
                  b,
                  fallbackText,
                  vaultItem,
                  baseItem?.bullets || []
                );
              })
              .filter((b): b is ResumeBulletDoc => Boolean(b));

            return {
              id: baseItem?.id || vaultItem!.id,
              company: cleanText(item.company) || baseItem?.company || vaultItem?.organization || "",
              position: cleanText(item.position) || baseItem?.position || vaultItem!.title,
              startDate: baseItem?.startDate ?? vaultItem?.startDate ?? "",
              endDate: baseItem?.endDate ?? vaultItem?.endDate ?? null,
              isCurrent: baseItem?.isCurrent ?? Boolean(vaultItem?.isCurrent),
              location: baseItem?.location ?? vaultItem?.location ?? undefined,
              bullets:
                nextBullets.length > 0
                  ? nextBullets
                  : baseItem?.bullets ||
                    (vaultItem?.bullets || []).slice(0, 3).map((b) => ({
                      id: b.id,
                      text: cleanText(b.text),
                      provenance: "bank" as const,
                      sourceBulletIds: [b.id],
                      sourceFactIds: [],
                      validatorStatus: "not_applicable" as const,
                    })),
            };
          })
          .filter((e): e is ResumeExperience => Boolean(e))
      : baseDoc.experience || [];

    // Projects merge (guard against accidental empty array wiping section)
    const nextProjects: ResumeProject[] =
      patch.projects && patch.projects.length > 0
        ? patch.projects
          .map((item, idx): ResumeProject | null => {
            const baseItem =
              (item.id ? baseProjById.get(item.id) : undefined) ??
              (item.name ? baseProjByName.get(item.name.trim().toLowerCase()) : undefined);
            const vaultItem =
              (item.id ? vaultProjById.get(item.id) : undefined) ??
              (item.name ? vaultProjByName.get(item.name.trim().toLowerCase()) : undefined);

            if (!baseItem && !vaultItem) return null;

            const baseBulletsMap = new Map((baseItem?.bullets || []).map((b) => [b.id, b]));
            const nextBullets = (item.bullets || [])
              .map((b, bIdx) => {
                const fallbackText =
                  (b.id ? baseBulletsMap.get(b.id)?.text : undefined) ??
                  (b.sourceBulletIds?.[0] ? allBulletMap.get(b.sourceBulletIds[0])?.text : undefined) ??
                  baseItem?.bullets?.[bIdx]?.text;
                return sanitizeBulletForEntry(
                  b,
                  fallbackText,
                  vaultItem,
                  baseItem?.bullets || []
                );
              })
              .filter((b): b is ResumeBulletDoc => Boolean(b));

            const resolvedDesc =
              item.description === null
                ? undefined
                : item.description !== undefined
                  ? shortenProjectDescription(item.description)
                  : baseItem?.description || shortenProjectDescription(vaultItem?.descriptionContext);

            return {
              id: baseItem?.id || vaultItem!.id,
              name: cleanText(item.name) || baseItem?.name || vaultItem!.title,
              role: cleanText(item.role) || baseItem?.role || vaultItem?.organization || undefined,
              url: baseItem?.url,
              description: resolvedDesc,
              confidenceRank: baseItem?.confidenceRank ?? idx,
              bullets:
                nextBullets.length > 0
                  ? nextBullets
                  : baseItem?.bullets ||
                    (vaultItem?.bullets || []).slice(0, 2).map((b) => ({
                      id: b.id,
                      text: cleanText(b.text),
                      provenance: "bank" as const,
                      sourceBulletIds: [b.id],
                      sourceFactIds: [],
                      validatorStatus: "not_applicable" as const,
                    })),
            };
          })
          .filter((p): p is ResumeProject => Boolean(p))
      : baseDoc.projects || [];

    // Skills merge (strip canary traps)
    const nextSkills: ResumeSkill[] = patch.skills
      ? patch.skills
          .map((s) => ({
            name: cleanText(s.name),
            category: s.category ? cleanText(s.category) : "Skills",
          }))
          .filter((s) => s.name && !containsQuarantined(s.name))
      : baseDoc.skills || [];

    // Section order
    const rawOrder = (patch.sectionOrder || [])
      .map((s) => normalizeSectionKey(s))
      .filter((s): s is string => Boolean(s));
    const derivedOrder = deriveRequestedSectionOrder(instruction, baseDoc.template?.theme?.sectionOrder);
    const resolvedOrder =
      rawOrder.length >= 2
        ? Array.from(new Set([...rawOrder, ...(baseDoc.template?.theme?.sectionOrder || SECTION_KEYS)]))
        : derivedOrder.order || baseDoc.template?.theme?.sectionOrder || [...SECTION_KEYS];

    const preserveOrder =
      Boolean(patch.experience || patch.projects || derivedOrder.changed || patch.sectionOrder?.length);

    const candidateDoc: ResumeDoc = {
      ...baseDoc,
      profile: {
        ...baseDoc.profile,
        headline: nextHeadline,
        summary: nextSummary,
      },
      template: {
        ...baseDoc.template,
        theme: {
          ...baseDoc.template?.theme,
          sectionOrder: resolvedOrder,
        },
      },
      metadata: {
        ...baseDoc.metadata,
        preserveManualOrder: preserveOrder || baseDoc.metadata?.preserveManualOrder,
        promptVersion: "draft-regen-v1.0",
        updatedAt: new Date().toISOString(),
      },
      experience: nextExperience,
      projects: nextProjects,
      skills: nextSkills,
      awards: patch.removeAwards ? [] : baseDoc.awards || [],
      certifications: patch.removeCertifications ? [] : baseDoc.certifications || [],
    };

    const fitted = patch.condenseForOnePage
      ? budgetResumeForOnePageA4(candidateDoc, { jdKeywords, preserveOrder: true })
      : sortResumeDocChronologically(candidateDoc);

    return syncResumeSections(fitted);
  }

  /**
   * Deterministic instruction engine: modifies summary, project selection/order, experience bullet selection,
   * skills emphasis, section ordering, and spacing cleanly without external API dependency.
   */
  static applyDeterministicRegeneration(params: {
    instruction: string;
    baseDoc: ResumeDoc;
    vaultEntries: BankEntry[];
    jdKeywords: string[];
    userHeadline: string;
    quarantinedKeywords: string[];
    fallbackReason: string | null;
  }): RegenerateDraftResult {
    const { instruction, baseDoc, vaultEntries, jdKeywords, userHeadline, fallbackReason } = params;
    const lower = instruction.toLowerCase();
    const appliedPoints: string[] = [];

    const wantsCondense =
      /\b(condense|shorten|short|concise|tighten|tighter|compact|1\s*page|one\s*page|1\s*line|one\s*line|trim)\b/i.test(
        lower
      );
    const wantsTwoProjects = /\b(?:2|two)\s+projects?\b/i.test(lower);
    const wantsMaxTwoBullets = /\b(?:2|two)\s+bullets?\b/i.test(lower);

    // 1. Section reordering
    const sectionOrderOutcome = deriveRequestedSectionOrder(
      instruction,
      baseDoc.template?.theme?.sectionOrder
    );
    const nextSectionOrder =
      sectionOrderOutcome.order || baseDoc.template?.theme?.sectionOrder || [...SECTION_KEYS];
    if (sectionOrderOutcome.changed) {
      appliedPoints.push(`Reordered sections (${nextSectionOrder.join(" → ")})`);
    }

    // 2. Profile Summary & Headline handling
    let nextHeadline = baseDoc.profile?.headline || userHeadline;
    let nextSummary = baseDoc.profile?.summary || "";

    const quotedSummaryMatch = instruction.match(/(?:summary|headline)\s*(?:to|:)\s*["']([^"']{8,300})["']/i);
    if (/\b(?:remove|drop|hide|no|omit)\s+(?:the\s+)?summary\b/i.test(lower)) {
      nextSummary = "";
      appliedPoints.push("Removed professional summary per request");
    } else if (quotedSummaryMatch && /headline/i.test(quotedSummaryMatch[0])) {
      nextHeadline = cleanText(quotedSummaryMatch[1]);
      appliedPoints.push(`Updated headline to "${nextHeadline}"`);
    } else if (quotedSummaryMatch && /summary/i.test(quotedSummaryMatch[0])) {
      nextSummary = cleanText(quotedSummaryMatch[1]);
      appliedPoints.push("Updated summary to requested text");
    } else if (!nextSummary || /\b(summary|rewrite|focus|emphasize|highlight|regenerate|fresh|tailor)\b/i.test(lower) || !instruction) {
      const vaultSummary = extractProfileSummaryFromEntries(vaultEntries, nextHeadline);
      const adapted = adaptSummaryForRole({
        rawSummary: baseDoc.profile?.summary || vaultSummary,
        headline: nextHeadline,
        entries: vaultEntries,
        jdKeywords,
      });
      if (wantsCondense && adapted.includes(". ")) {
        nextSummary = `${adapted.split(/\.\s+/)[0].replace(/\.$/, "")}.`;
        appliedPoints.push("Condensed professional summary to a crisp opening sentence");
      } else if (adapted && adapted !== nextSummary) {
        nextSummary = adapted;
        appliedPoints.push("Refreshed summary emphasis from your Career Vault");
      }
    }

    // 3. Experience re-ranking, additions/removals, and bullet tightening
    const vaultExps = vaultEntries.filter((e) => e.entryType === "experience");
    const vaultExpById = new Map(vaultExps.map((e) => [e.id, e]));
    let nextExperience: ResumeExperience[] = (baseDoc.experience || [])
      .filter((e) => !wantsRemoval([e.position, e.company], lower))
      .map((e, idx) => {
        const vaultMatch = vaultExpById.get(e.id);
        const rawPool =
          e.bullets && e.bullets.length > 0
            ? e.bullets
            : (vaultMatch?.bullets || [])
                .filter((b) => b.usagePolicy !== "never_use")
                .map((b) => ({
                  id: b.id,
                  text: cleanText(b.text),
                  provenance: "bank" as const,
                  sourceBulletIds: [b.id],
                  sourceFactIds: [],
                  validatorStatus: "not_applicable" as const,
                }));

        const vaultCombinedPool = [...rawPool];
        for (const vb of vaultMatch?.bullets || []) {
          if (vb.usagePolicy === "never_use") continue;
          if (!vaultCombinedPool.some((cur) => cur.id === vb.id || cur.sourceBulletIds?.includes(vb.id))) {
            vaultCombinedPool.push({
              id: vb.id,
              text: cleanText(vb.text),
              provenance: "bank" as const,
              sourceBulletIds: [vb.id],
              sourceFactIds: [],
              validatorStatus: "not_applicable" as const,
            });
          }
        }

        const cap = wantsMaxTwoBullets ? 2 : wantsCondense ? (idx === 0 ? 3 : 2) : idx <= 1 ? 4 : 3;
        const selected = selectExperienceBulletsForRole({
          bullets: vaultCombinedPool,
          jdKeywords,
          maxBullets: cap,
        }).map((b) => ({
          ...b,
          text: wantsCondense ? tightenBulletSentence(b.text) : cleanText(b.text),
        }));

        return {
          ...e,
          bullets: selected,
        };
      });

    // Bring in any explicitly named Career Vault experience not currently in draft
    for (const ve of vaultExps) {
      if (wantsInclusionOrPriority([ve.title, ve.organization || ""], lower)) {
        const exists = nextExperience.some((e) => e.id === ve.id);
        if (!exists) {
          const bullets = selectExperienceBulletsForRole({
            bullets: (ve.bullets || [])
              .filter((b) => b.usagePolicy !== "never_use")
              .map((b) => ({
                id: b.id,
                text: cleanText(b.text),
                provenance: "bank" as const,
                sourceBulletIds: [b.id],
                sourceFactIds: [],
                validatorStatus: "not_applicable" as const,
              })),
            jdKeywords,
            maxBullets: wantsMaxTwoBullets ? 2 : 3,
          });
          nextExperience.unshift({
            id: ve.id,
            company: ve.organization || "",
            position: ve.title,
            startDate: ve.startDate || "",
            endDate: ve.endDate || null,
            isCurrent: Boolean(ve.isCurrent),
            location: ve.location || undefined,
            bullets,
          });
          appliedPoints.push(`Included "${ve.title}" from Career Vault`);
        }
      }
    }

    const expChangedOrder = nextExperience.some((e) =>
      matchesEntryName(e.position, e.company, lower)
    );
    if (nextExperience.length < (baseDoc.experience || []).length) {
      appliedPoints.push("Removed requested experience entry");
    } else if (instruction && !wantsCondense && jdKeywords.length > 0) {
      appliedPoints.push("Prioritized role bullets matching your requested focus");
    }

    // 4. Projects selection, promotion, removal, and bullet angle adaptation
    const vaultProjects = vaultEntries.filter((e) => e.entryType === "project");
    const draftProjById = new Map((baseDoc.projects || []).map((p) => [p.id, p]));
    const explicitlyRequestedProjects: BankEntry[] = [];
    const removedProjIds = new Set<string>();

    for (const p of baseDoc.projects || []) {
      if (wantsRemoval([p.name, p.role || ""], lower)) {
        removedProjIds.add(p.id);
        appliedPoints.push(`Removed project "${p.name}"`);
      }
    }
    for (const vp of vaultProjects) {
      if (wantsRemoval([vp.title, vp.organization || ""], lower)) {
        removedProjIds.add(vp.id);
      } else if (wantsInclusionOrPriority([vp.title, vp.organization || ""], lower)) {
        explicitlyRequestedProjects.push(vp);
      }
    }

    const candidateVaultProjects = vaultProjects
      .filter((vp) => !removedProjIds.has(vp.id))
      .map((vp, idx) => {
        const existingDraft = draftProjById.get(vp.id);
        const poolBullets =
          existingDraft && existingDraft.bullets.length > 0
            ? [
                ...existingDraft.bullets,
                ...(vp.bullets || [])
                  .filter(
                    (vb) =>
                      vb.usagePolicy !== "never_use" &&
                      !existingDraft.bullets.some(
                        (eb) => eb.id === vb.id || eb.sourceBulletIds?.includes(vb.id)
                      )
                  )
                  .map((vb) => ({
                    id: vb.id,
                    text: cleanText(vb.text),
                    provenance: "bank" as const,
                    sourceBulletIds: [vb.id],
                    sourceFactIds: [],
                    validatorStatus: "not_applicable" as const,
                  })),
              ]
            : (vp.bullets || [])
                .filter((vb) => vb.usagePolicy !== "never_use")
                .map((vb) => ({
                  id: vb.id,
                  text: cleanText(vb.text),
                  provenance: "bank" as const,
                  sourceBulletIds: [vb.id],
                  sourceFactIds: [],
                  validatorStatus: "not_applicable" as const,
                }));

        return {
          ...vp,
          existingDraft,
          poolBullets,
          sortOrder: vp.sortOrder ?? idx,
        };
      });

    const rankedProjects = sortProjectsByConfidenceAndRelevance(
      candidateVaultProjects.map((p) => ({
        ...p,
        bullets: p.poolBullets.map((b, i) => ({ id: b.id, text: b.text, sortOrder: i })),
      })),
      jdKeywords
    );

    const requestedIds = new Set(explicitlyRequestedProjects.map((p) => p.id));
    const orderedCandidates = [
      ...explicitlyRequestedProjects
        .map((req) => rankedProjects.find((r) => r.id === req.id))
        .filter((r): r is NonNullable<typeof r> => Boolean(r)),
      ...rankedProjects.filter((r) => !requestedIds.has(r.id)),
    ];

    const projectCap = wantsTwoProjects ? 2 : Math.max(2, Math.min(3, orderedCandidates.length));
    let nextProjects: ResumeProject[] = orderedCandidates.slice(0, projectCap).map((item, idx) => {
      const fullCand = candidateVaultProjects.find((c) => c.id === item.id)!;
      const angle = selectProjectAnglePoints({
        title: item.title,
        descriptionContext: item.descriptionContext,
        bullets: fullCand.poolBullets.map((b, bIdx) => ({ id: b.id, text: b.text, sortOrder: bIdx })),
        jdKeywords,
        confidenceRank: item.sortOrder,
        maxBullets: wantsMaxTwoBullets || wantsCondense ? 2 : 3,
      });

      const byText = new Map(fullCand.poolBullets.map((b) => [b.text.trim(), b]));
      const bullets: ResumeBulletDoc[] = angle.bullets.map((text, bIdx) => {
        const matched = byText.get(text.trim());
        return {
          id: matched?.id || `${item.id}_regen_${bIdx}`,
          text: wantsCondense ? tightenBulletSentence(text) : cleanText(text),
          provenance: matched?.provenance || "bank",
          sourceBulletIds: matched?.sourceBulletIds || [],
          sourceFactIds: matched?.sourceFactIds || [],
          validatorStatus: "not_applicable",
        };
      });

      return {
        id: item.id,
        name: item.title,
        role: item.organization || fullCand.existingDraft?.role || undefined,
        url: fullCand.existingDraft?.url,
        description: wantsCondense
          ? undefined
          : fullCand.existingDraft?.description || shortenProjectDescription(item.descriptionContext),
        confidenceRank: idx,
        bullets,
      };
    });

    // If baseDoc contained manual projects not in Vault at all, keep them unless removed
    for (const bp of baseDoc.projects || []) {
      if (!removedProjIds.has(bp.id) && !vaultProjects.some((vp) => vp.id === bp.id) && nextProjects.length < projectCap) {
        nextProjects.push({
          ...bp,
          bullets: (bp.bullets || []).slice(0, wantsMaxTwoBullets || wantsCondense ? 2 : 3).map((b) => ({
            ...b,
            text: wantsCondense ? tightenBulletSentence(b.text) : cleanText(b.text),
          })),
        });
      }
    }

    if (explicitlyRequestedProjects.length > 0) {
      appliedPoints.push(
        `Prioritized ${explicitlyRequestedProjects.map((p) => p.title).join(", ")} in Projects`
      );
    } else if (nextProjects.length > 0 && instruction) {
      appliedPoints.push("Re-aligned project selection and bullet angles to your prompt");
    }

    // 5. Skills prioritization
    let nextSkills: ResumeSkill[] = baseDoc.skills || [];
    const vaultSkills = extractOrderedSkillsFromVault(vaultEntries, jdKeywords);
    if (vaultSkills.length > 0 && (jdKeywords.length > 0 || !instruction)) {
      // Score base skills + vault skills by instruction match while preserving user additions
      const existingMap = new Map(
        (baseDoc.skills || []).map((s) => [s.name.toLowerCase(), s])
      );
      const mergedSkills = [...(baseDoc.skills || [])];
      for (const vs of vaultSkills) {
        if (!existingMap.has(vs.name.toLowerCase())) {
          mergedSkills.push(vs);
        }
      }
      nextSkills = [...mergedSkills].sort((a, b) => {
        const aHit = evaluateCanonicalJdMatches(a.name, jdKeywords).weightedScore;
        const bHit = evaluateCanonicalJdMatches(b.name, jdKeywords).weightedScore;
        return bHit - aHit;
      });
      if (jdKeywords.length > 0) {
        appliedPoints.push("Prioritized skills matching your requested focus");
      }
    }

    // 6. Optional Awards / Certifications toggle & consolidation
    const dropAwards = /\b(?:drop|remove|hide|omit)\s+(?:all\s+)?awards?\b/i.test(lower);
    const dropCerts = /\b(?:drop|remove|hide|omit)\s+(?:all\s+)?certifications?\b/i.test(lower);
    const nextAwards = dropAwards
      ? []
      : consolidateAwardsForDisplay(
          (baseDoc.awards || []).map((a) => ({
            ...a,
            issuer: normalizeDistinctAwardIssuer(a.name, a.issuer),
          }))
        );
    const nextCerts = dropCerts ? [] : baseDoc.certifications || [];
    if (dropAwards) appliedPoints.push("Removed Awards section");
    if (dropCerts) appliedPoints.push("Removed Certifications section");

    if (wantsCondense) {
      appliedPoints.push("Condensed phrasing and budgeted layout to fit one page");
    }

    const preserveOrder = Boolean(
      sectionOrderOutcome.changed ||
        explicitlyRequestedProjects.length > 0 ||
        expChangedOrder ||
        baseDoc.metadata?.preserveManualOrder
    );

    const updatedDoc: ResumeDoc = {
      ...baseDoc,
      profile: {
        ...baseDoc.profile,
        headline: nextHeadline,
        summary: nextSummary,
      },
      template: {
        ...baseDoc.template,
        theme: {
          ...baseDoc.template?.theme,
          sectionOrder: nextSectionOrder,
        },
      },
      metadata: {
        ...baseDoc.metadata,
        preserveManualOrder: preserveOrder,
        promptVersion: "draft-regen-v1.0",
        updatedAt: new Date().toISOString(),
      },
      experience: preserveOrder ? nextExperience : nextExperience.sort((a, b) => compareReverseChronological(a, b)),
      projects: nextProjects,
      skills: nextSkills,
      awards: nextAwards,
      certifications: nextCerts,
    };

    const budgetedDoc = wantsCondense
      ? budgetResumeForOnePageA4(updatedDoc, { jdKeywords, preserveOrder: true })
      : sortResumeDocChronologically(updatedDoc);

    const syncedDoc = syncResumeSections(budgetedDoc);
    const summaryText =
      appliedPoints.length > 0
        ? appliedPoints.join(" · ")
        : instruction
          ? `Regenerated draft aligned with "${instruction.slice(0, 90)}"`
          : "Regenerated resume draft cleanly from your Career Vault.";

    return {
      document: syncedDoc,
      changeSummary: summaryText,
      appliedPoints: appliedPoints.length > 0 ? appliedPoints : [summaryText],
      engine: "deterministic",
      model: "draft-regeneration-deterministic-v1",
      providerLabel: "Deterministic Tailoring Engine",
      fallbackReason,
    };
  }
}
