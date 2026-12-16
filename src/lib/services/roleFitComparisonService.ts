import { z } from "zod";
import { ProviderFactory } from "@/lib/ai/providerFactory";
import type { LlmProvider } from "@/lib/ai/providerInterface";
import { CredentialService } from "./credentialService";
import {
  analyzeRoleFitAgainstVault,
  sanitizeRoleTitle,
  type DualRoleFitResult,
  type RoleFitAssessmentView,
  type VaultEntryLite,
} from "@/lib/scoring/roleFitInsight";

const LlmRoleFitSchema = z.object({
  roleTitle: z.string().min(2).max(160),
  matchScore: z.coerce.number().min(0).max(100),
  verdict: z.string().min(2).max(500),
  summaryInsight: z.string().min(10).max(2000),
  matchedStrengths: z.array(z.string()).max(25).default([]),
  unclearOrMissing: z.array(z.string()).max(25).default([]),
});

function singularVerbToSecondPerson(verb: string): string {
  const lower = verb.toLowerCase();
  if (lower === "is") return "are";
  if (lower === "was") return "were";
  if (lower === "has") return "have";
  if (lower === "does") return "do";
  if (lower === "goes") return "go";
  if (/(?:ch|sh|ss|x|z|o)es$/i.test(lower)) return lower.slice(0, -2);
  if (lower.endsWith("ies") && lower.length > 4) return `${lower.slice(0, -3)}y`;
  if (lower.endsWith("s") && !lower.endsWith("ss")) return lower.slice(0, -1);
  return lower;
}

/**
 * Ensures AI-generated role-fit feedback speaks directly to the user ("you" / "your")
 * rather than third-person phrasing ("the candidate" / "their experience"), while preserving
 * third-person references to the hiring company (e.g. "their messy data").
 */
export function personalizeRoleFitText(text: string): string {
  if (!text) return text;
  let out = text.trim();

  out = out.replace(/\b(?:the\s+candidate|this\s+applicant|the\s+applicant)'s\b/gi, (match) =>
    /^[T]/.test(match) ? "Your" : "your"
  );

  out = out.replace(
    /\b(?:the\s+candidate|this\s+applicant|the\s+applicant)\s+(is|was|has|does|goes|[a-z]{3,}s)\b/gi,
    (match, verb: string) => {
      const pronoun = /^[T]/.test(match) ? "You" : "you";
      return `${pronoun} ${singularVerbToSecondPerson(verb)}`;
    }
  );

  out = out.replace(/\b(?:the\s+candidate|this\s+applicant|the\s+applicant)\b/gi, (match) =>
    /^[T]/.test(match) ? "You" : "you"
  );

  out = out.replace(
    /\btheir\s+(experience|work|projects?|skills?|background|resume|cv|internship|internships|portfolio|exposure|capabilit(?:y|ies)|depth|knowledge|familiarity|expertise|strengths?|track\s+record)\b/gi,
    (match, noun: string) => `${match[0] === "T" ? "Your" : "your"} ${noun}`
  );

  out = out.replace(
    /\bthey\s+(are|were|have|lack|need|demonstrate|show|built|used|bring|hold|exhibit|offer|can|should|could|would|do|don't|haven't|might|may)\b/gi,
    (match, aux: string) => `${match[0] === "T" ? "You" : "you"} ${aux}`
  );

  return out;
}

function formatAiProviderLabel(providerName: string, modelName?: string | null): string {
  const model = (modelName || "").trim();
  if (!model) {
    return `AI (${providerName})`;
  }
  const lowerModel = model.toLowerCase();
  let vendor = providerName;
  if (lowerModel.includes(":free") || lowerModel.startsWith("openrouter/")) {
    vendor = "OpenRouter";
  } else if (providerName.toLowerCase() === "groq") {
    vendor = "Groq";
  } else if (providerName.toLowerCase() === "openrouter") {
    vendor = "OpenRouter";
  } else if (providerName.toLowerCase() === "gemini") {
    vendor = "Gemini";
  }
  return `AI · ${vendor} (${model})`;
}

export class RoleFitComparisonService {
  /**
   * Computes BOTH the deterministic regex/taxonomy Role-Fit Check and the AI LLM
   * Role-Fit Check side-by-side, explicitly attributing which engine/model produced each output.
   */
  static async analyzeBoth(
    rawText: string,
    entries: VaultEntryLite[],
    options?: {
      userId?: string;
      userEmail?: string | null;
      providerOverride?: LlmProvider;
      timeoutMs?: number;
    }
  ): Promise<DualRoleFitResult> {
    const baseline = analyzeRoleFitAgainstVault(rawText, entries);

    const deterministicView: RoleFitAssessmentView = {
      engine: "deterministic",
      providerLabel: "Regex & Taxonomy Engine (Deterministic)",
      modelName: "roleFitInsight-taxonomy-v1.3",
      extractedTitle: baseline.extractedTitle,
      score: baseline.score,
      suitabilityVerdict: baseline.suitabilityVerdict,
      summaryInsight: baseline.summaryInsight,
      matchedSkills: baseline.matchedSkills,
      tagOnlySkills: baseline.tagOnlySkills,
      missingSkills: baseline.missingSkills,
      relevantEvidenceLabels: baseline.relevantEvidenceLabels,
      totalFactsCount: baseline.totalFactsCount,
      available: true,
    };

    const vaultDigest = entries
      .filter((e) => e.entryType !== "profile")
      .map((e) => ({
        type: e.entryType,
        title: e.title,
        org: e.organization || undefined,
        context: e.descriptionContext || undefined,
        bullets: (e.bullets || []).map((b) => b.text),
      }));

    let aiView: RoleFitAssessmentView = {
      engine: "ai",
      providerLabel: "AI Advisor (Unavailable)",
      modelName: null,
      extractedTitle: baseline.extractedTitle,
      score: 0,
      suitabilityVerdict: "AI Assessment Unavailable",
      summaryInsight: "",
      matchedSkills: [],
      tagOnlySkills: baseline.tagOnlySkills,
      missingSkills: [],
      relevantEvidenceLabels: baseline.relevantEvidenceLabels,
      totalFactsCount: baseline.totalFactsCount,
      available: false,
      fallbackReason: null,
    };

    const provider =
      options?.providerOverride ||
      (options?.userId
        ? await CredentialService.resolveUserPreferredProvider(
            options.userId,
            "reasoning",
            options.userEmail
          )
        : ProviderFactory.getReasoningProvider(undefined, undefined, options?.userEmail));
    const isLocalProvider =
      provider.name === "local-deterministic" || provider.name === "local_deterministic";

    if (vaultDigest.length === 0) {
      aiView.fallbackReason =
        "Career Vault is empty. Add your resume or experience entries first so the AI advisor can assess your fit.";
    } else if (isLocalProvider) {
      aiView.fallbackReason =
        "No external LLM API key is configured; only deterministic regex/taxonomy analysis ran.";
    } else {
      const timeoutMs = options?.timeoutMs ?? 12000;
      let timer: ReturnType<typeof setTimeout> | undefined;
      try {
        const llmPromise = provider.generateStructured<z.infer<typeof LlmRoleFitSchema>>({
          task: "analyze_jd",
          systemPrompt: [
            "You are a candid, grounded technical hiring coach talking directly TO the user while comparing their verified Career Vault against a target job description.",
            "Rules:",
            "1. CRITICAL VOICE RULE: Always address the user directly in second person ('you', 'your', 'you have'). NEVER write in third person about the user ('the candidate', 'the applicant', 'they', 'their experience', 'them'). When referring to the hiring company, name the company directly (e.g. 'Lunar's') instead of using 'their' cleanly.",
            "2. Only claim strengths genuinely evidenced in your Career Vault entries/bullets below. Never invent skills, metrics, or work history.",
            "3. Never lift section headings like 'Minimum qualifications:' or 'Preferred qualifications:' as roleTitle; extract the true job/program title.",
            "4. Explicitly distinguish hands-on experience (internships/clubs) vs independent projects vs standalone skill-list tags without bullet proof.",
            "5. Give a direct, personalized evaluation of overall fit, engineering rigor, and concrete gaps in 2-4 crisp sentences.",
            "Example summaryInsight tone: 'You bring strong full-stack and backend capabilities, evidenced by shipping ideOS with 1,200+ downloads and tuning Redis/PostgreSQL latency. Your RAG and LLM work aligns well with Lunar's agent deployment needs, though your Vault doesn't yet show manufacturing data pipelines or physical verification systems.'",
            "6. Reply with pure valid JSON ONLY using EXACTLY this schema:",
            '{ "roleTitle": string, "matchScore": number (0-100 integer), "verdict": string (short 3-7 word label like "Strong Fit · High Relevance" or "Solid Engineering Fit · Needs Domain Depth"), "summaryInsight": string (2-4 crisp second-person sentences), "matchedStrengths": string[], "unclearOrMissing": string[] }',
          ].join("\n"),
          userPayload: {
            jobDescription: rawText.slice(0, 8000),
            careerVault: vaultDigest,
          },
          schema: {},
          maxOutputTokens: 900,
          temperature: 0.2,
        });

        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error("AI role-fit analysis timed out")), timeoutMs);
        });

        const response = await Promise.race([llmPromise, timeoutPromise]);
        const modelName = response?.model || "";
        if (!modelName || modelName === "deterministic-v1") {
          aiView.fallbackReason =
            "External LLM provider was rate-limited or unavailable and cascaded to deterministic fallback.";
        } else {
          const parsed = LlmRoleFitSchema.safeParse(response?.data);
          if (parsed.success) {
            const cleanTitle = sanitizeRoleTitle(parsed.data.roleTitle, rawText);
            aiView = {
              engine: "ai",
              providerLabel: formatAiProviderLabel(provider.name, modelName),
              modelName,
              extractedTitle:
                cleanTitle !== "Target Role" ? cleanTitle : baseline.extractedTitle,
              score: Math.max(0, Math.min(100, Math.round(parsed.data.matchScore))),
              suitabilityVerdict: personalizeRoleFitText(parsed.data.verdict),
              summaryInsight: personalizeRoleFitText(parsed.data.summaryInsight),
              matchedSkills: parsed.data.matchedStrengths.map(personalizeRoleFitText),
              tagOnlySkills: baseline.tagOnlySkills,
              missingSkills: parsed.data.unclearOrMissing.map(personalizeRoleFitText),
              relevantEvidenceLabels: baseline.relevantEvidenceLabels,
              totalFactsCount: baseline.totalFactsCount,
              available: true,
              fallbackReason: null,
            };
          } else {
            aiView.fallbackReason =
              "AI response failed schema validation; showing deterministic baseline cleanly.";
          }
        }
      } catch (err: any) {
        aiView.fallbackReason = err?.message || "AI role-fit request failed.";
        console.warn("[RoleFitComparisonService] AI analysis unavailable:", aiView.fallbackReason);
      } finally {
        if (timer) clearTimeout(timer);
      }
    }

    return {
      primaryEngine: aiView.available ? "ai" : "deterministic",
      ai: aiView,
      deterministic: deterministicView,
      suggestedSkills: baseline.suggestedSkills,
    };
  }
}
