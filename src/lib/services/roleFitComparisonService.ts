import { z } from "zod";
import { ProviderFactory } from "@/lib/ai/providerFactory";
import type { LlmProvider } from "@/lib/ai/providerInterface";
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
      ProviderFactory.getReasoningProvider(undefined, undefined, options?.userEmail);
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
            "You are a candid, grounded technical hiring advisor comparing a candidate's verified Career Vault against a target job description.",
            "Rules:",
            "1. Only claim strengths genuinely evidenced in the candidate's Career Vault entries/bullets below. Never invent skills, metrics, or work history.",
            "2. Never lift section headings like 'Minimum qualifications:' or 'Preferred qualifications:' as roleTitle; extract the true job/program title.",
            "3. Explicitly distinguish hands-on experience (internships/clubs) vs independent projects vs standalone skill-list tags without bullet proof.",
            "4. Give an independent, nuanced evaluation of overall fit, research/engineering rigor, and actionable gaps in 2-4 crisp sentences.",
            "5. Reply with pure valid JSON ONLY using EXACTLY this schema:",
            '{ "roleTitle": string, "matchScore": number (0-100 integer), "verdict": string (short 3-7 word label like "Strong Fit · High Relevance" or "Solid Engineering Fit · Needs Research"), "summaryInsight": string (2-4 crisp sentences), "matchedStrengths": string[], "unclearOrMissing": string[] }',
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
              suitabilityVerdict: parsed.data.verdict,
              summaryInsight: parsed.data.summaryInsight,
              matchedSkills: parsed.data.matchedStrengths,
              tagOnlySkills: baseline.tagOnlySkills,
              missingSkills: parsed.data.unclearOrMissing,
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
