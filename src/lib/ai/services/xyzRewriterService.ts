import { ProviderFactory } from "../providerFactory";
import { AchievementBullet, StructuredFact, BankEntry } from "@/types/bank";
import { RewrittenBullet, RewrittenBulletClaim } from "@/types/job";
import { TruthBoundValidator } from "@/lib/tailoring/truthBoundValidator";
import { normalizeActionBulletText } from "@/lib/tailoring/contentIntelligence";

export interface XyzStructure {
  accomplishedX: string;
  measuredByY: string | null;
  byDoingZ: string;
}

export interface XyzRewriteResult {
  rewrittenText: string;
  originalText: string;
  xyzStructure: XyzStructure;
  hasVerifiedMetric: boolean;
  suggestedMetricQuestion: string | null;
  claimMap: RewrittenBulletClaim[];
  sourceBulletIds: string[];
  sourceFactIds: string[];
  passedValidation: boolean;
  validationNotes: string[];
}

export class XyzRewriterService {
  /**
   * System prompt implementing Google's XYZ Achievement-Writing Methodology
   * "Accomplished [X], as measured by [Y], by doing [Z]"
   */
  private static readonly SYSTEM_PROMPT = `You are an elite Career & Resume Intelligence Engine operating as Pipeline B.
You write resume bullets following Google's XYZ Achievement-Writing Methodology:
"Accomplished [X], as measured by [Y], by doing [Z]"

Where:
- Action + Technical Implementation + Engineering Context + Outcome: lead with a precise ownership verb (Built, Architected, Optimized, Automated, Maintained, Coordinated), name the real technical components/mechanisms, frame the engineering context/constraint, and cite verified outcome or scope when present.
- Do NOT force every bullet into a synthetic metric formula: architectural complexity, protocol depth, or verified scale are valid outcomes when no latency/% number exists.

STRICT TRUTH-BOUND & ANTI-FABRICATION RULES (MANDATORY):
1. NEVER invent, estimate, or hallucinate metrics, numbers, percentages, dollar values, user counts, or team sizes.
2. Distinguish ownership verbs truthfully: reserve "Architected" for multi-component system design, "Optimized" for verified throughput/latency/cost gains, "Built" for end-to-end feature/service delivery, "Maintained" for ongoing ops/fixes, and "Coordinated" for multi-team/event execution. Never promote "assisted" or "worked on" into "architected", "founded", or "directed".
3. If verified metrics exist in the provided source bullet or structured facts, keep exact metrics intact.
4. If no metric exists in source evidence:
   - Produce the strongest honest, specific architectural bullet without fabricated numbers.
   - Formulate a targeted confirmation question in "suggestedMetricQuestion" so the user can supply real evidence if available.
5. Avoid generic AI/marketing fluff ("AI-powered platform", "seamless integration", "intelligent recommendations", "including development and deployment", "spearheaded a paradigm shift") unless paired with concrete implementation mechanisms.

OUTPUT JSON SCHEMA:
{
  "rewrittenText": "Active, concise achievement bullet following XYZ structure",
  "accomplishedX": "The result or outcome achieved",
  "measuredByY": "The verified metric/measurement, or null if no metric was in the source",
  "byDoingZ": "The action, technology, and method used",
  "suggestedMetricQuestion": "Question prompting user for a measurable metric if none existed, or null",
  "claimMap": [
    {
      "claim": "Claim text",
      "evidenceIds": ["bullet_id_1"],
      "claimType": "action" | "tool" | "metric" | "scope" | "outcome" | "other"
    }
  ]
}`;

  /**
   * Rewrites an individual bullet using Google's XYZ methodology and truth-bound validation
   */
  static async rewriteBullet(
    sourceBullet: { id: string; text: string; facts?: StructuredFact[] },
    parentEntry: { id?: string; title: string; organization?: string | null; descriptionContext?: string | null },
    allFacts: StructuredFact[] = [],
    targetJdKeywords: string[] = [],
    options?: { apiKey?: string; model?: string; forceLocal?: boolean; userEmail?: string | null }
  ): Promise<XyzRewriteResult> {
    const verifiedNumbers = this.extractNumericTokens(sourceBullet.text);
    for (const f of sourceBullet.facts || []) {
      if (f.valueNumeric !== null && f.valueNumeric !== undefined) {
        verifiedNumbers.add(String(f.valueNumeric));
      }
      if (f.valueText) {
        for (const num of this.extractNumericTokens(f.valueText)) {
          verifiedNumbers.add(num);
        }
      }
    }

    const hasVerifiedMetric = verifiedNumbers.size > 0;

    // Fast local deterministic path if requested or if using local adapter
    const provider = ProviderFactory.getReasoningProvider(options?.apiKey, options?.model, options?.userEmail);

    if (options?.forceLocal || provider.name === "local-deterministic") {
      return this.localDeterministicXyzRewrite(sourceBullet, parentEntry, hasVerifiedMetric, targetJdKeywords);
    }

    const userPayload = {
      sourceBullet: {
        id: sourceBullet.id,
        text: sourceBullet.text,
      },
      parentEntry: {
        title: parentEntry.title,
        organization: parentEntry.organization,
        descriptionContext: parentEntry.descriptionContext,
      },
      verifiedFacts: (sourceBullet.facts || []).map((f) => ({
        type: f.factType,
        text: f.valueText,
        number: f.valueNumeric,
      })),
      targetJdKeywords: targetJdKeywords.slice(0, 8),
      hasVerifiedMetric,
    };

    try {
      const response = await provider.generateStructured<{
        rewrittenText: string;
        accomplishedX: string;
        measuredByY: string | null;
        byDoingZ: string;
        suggestedMetricQuestion: string | null;
        claimMap: RewrittenBulletClaim[];
      }>({
        task: "rewrite",
        systemPrompt: this.SYSTEM_PROMPT,
        userPayload,
        schema: {},
        maxOutputTokens: 512,
        temperature: 0.1,
      });

      const data = response.data;
      let candidateText = data.rewrittenText ? data.rewrittenText.trim() : sourceBullet.text;

      // Anti-hallucination verification: check for unverified numbers in rewritten text
      const outputNumbers = this.extractNumericTokens(candidateText);
      const unverifiedNums: string[] = [];
      for (const num of outputNumbers) {
        if (!verifiedNumbers.has(num)) {
          unverifiedNums.push(num);
        }
      }

      const notes: string[] = [];
      let passedValidation = true;

      if (unverifiedNums.length > 0) {
        // Hallucinated metric detected! Reject invented number
        notes.push(
          `Hallucinated metric rejected: [${unverifiedNums.join(", ")}] not present in source evidence. Stripping ungrounded metrics.`
        );
        passedValidation = false;
        // Fall back to clean non-numeric XYZ rewrite
        const cleanFallback = this.localDeterministicXyzRewrite(sourceBullet, parentEntry, false, targetJdKeywords);
        candidateText = cleanFallback.rewrittenText;
      }

      return {
        rewrittenText: candidateText,
        originalText: sourceBullet.text,
        xyzStructure: {
          accomplishedX: data.accomplishedX || "Accomplished core objective",
          measuredByY: unverifiedNums.length > 0 ? null : data.measuredByY || null,
          byDoingZ: data.byDoingZ || "Implementing targeted solution",
        },
        hasVerifiedMetric: hasVerifiedMetric && unverifiedNums.length === 0,
        suggestedMetricQuestion: data.suggestedMetricQuestion || (hasVerifiedMetric ? null : this.generateMetricQuestion(sourceBullet.text)),
        claimMap: Array.isArray(data.claimMap) && data.claimMap.length > 0
          ? data.claimMap
          : [{ claim: candidateText, evidenceIds: [sourceBullet.id], claimType: "action" }],
        sourceBulletIds: [sourceBullet.id],
        sourceFactIds: (sourceBullet.facts || []).map((f) => f.id),
        passedValidation,
        validationNotes: notes.length > 0 ? notes : ["Passed Google XYZ truth-bound validation."],
      };
    } catch (err: any) {
      console.warn("Pipeline B XYZ reasoning failed, falling back to local deterministic model:", err.message);
      return this.localDeterministicXyzRewrite(sourceBullet, parentEntry, hasVerifiedMetric, targetJdKeywords);
    }
  }

  /**
   * Deterministic XYZ rewriter for offline / zero-cost fallback
   */
  static localDeterministicXyzRewrite(
    sourceBullet: { id: string; text: string; facts?: StructuredFact[] },
    parentEntry: { title: string; organization?: string | null },
    hasVerifiedMetric: boolean,
    targetJdKeywords: string[] = []
  ): XyzRewriteResult {
    let cleanText = sourceBullet.text.replace(/^[•\-\*]\s*/, "").trim();

    // Replace passive/participatory openings with truthful active verbs without inflating seniority
    cleanText = cleanText
      .replace(/^Worked on\b/i, "Developed")
      .replace(/^Responsible for\b/i, "Delivered")
      .replace(/^Helped with\b/i, "Supported")
      .replace(/^Assisted in\b/i, "Contributed to");

    cleanText = normalizeActionBulletText(cleanText);

    const question = hasVerifiedMetric ? null : this.generateMetricQuestion(sourceBullet.text);
    const extractedNums = Array.from(this.extractNumericTokens(cleanText));
    const metricSnippet = extractedNums.length > 0 ? extractedNums.join(", ") : null;

    const claimMap = [{ claim: cleanText, evidenceIds: [sourceBullet.id], claimType: "action" as const }];
    const validation = TruthBoundValidator.validate(
      {
        text: cleanText,
        sourceBulletIds: [sourceBullet.id],
        sourceFactIds: (sourceBullet.facts || []).map((f) => f.id),
        claimMap,
        validatorStatus: "not_applicable",
      },
      [
        {
          id: sourceBullet.id,
          userId: "",
          entryId: "",
          text: sourceBullet.text,
          visibility: "private",
          verificationStatus: "unverified",
          usagePolicy: "eligible",
          sortOrder: 0,
          rowVersion: 1,
          createdAt: "",
          updatedAt: "",
          facts: sourceBullet.facts || [],
        },
      ],
      sourceBullet.facts || [],
      [],
      undefined,
      { targetKeywords: targetJdKeywords }
    );

    return {
      rewrittenText: cleanText,
      originalText: sourceBullet.text,
      xyzStructure: {
        accomplishedX: cleanText.replace(/\.$/, ""),
        measuredByY: hasVerifiedMetric ? metricSnippet : null,
        byDoingZ: parentEntry.title ? `Work performed in ${parentEntry.title}` : cleanText.replace(/\.$/, ""),
      },
      hasVerifiedMetric,
      suggestedMetricQuestion: question,
      claimMap,
      sourceBulletIds: [sourceBullet.id],
      sourceFactIds: (sourceBullet.facts || []).map((f) => f.id),
      passedValidation: validation.isValid,
      validationNotes: validation.isValid
        ? ["Passed TruthBoundValidator via deterministic XYZ engine."]
        : validation.failures.map((v) => v.message),
    };
  }

  /**
   * Helper to generate a contextual metric question when no metric exists
   */
  static generateMetricQuestion(bulletText: string): string {
    const lower = bulletText.toLowerCase();
    if (lower.includes("api") || lower.includes("backend") || lower.includes("server") || lower.includes("database")) {
      return "What was the measurable impact on latency, throughput, or query time? (e.g., % speedup, requests/sec)";
    }
    if (lower.includes("user") || lower.includes("frontend") || lower.includes("client") || lower.includes("ui")) {
      return "How many users, clients, or participants interacted with this feature? (e.g., 500+ active users)";
    }
    if (lower.includes("event") || lower.includes("hackathon") || lower.includes("organized") || lower.includes("lead")) {
      return "How many participants, teams, or colleges attended or competed? (e.g., 1000+ attendees)";
    }
    return "Can you quantify the measurable outcome of this task? (e.g., % time saved, scale, or accuracy)";
  }

  /**
   * Numeric token extractor
   */
  private static extractNumericTokens(text: string): Set<string> {
    const tokens = new Set<string>();
    // Matches percentages, counts, currency, multipliers (e.g., 35%, $50K, 1,000+, 2x, 100ms)
    const regex = /\b(?:\$|€|£)?\d+(?:[.,]\d+)*(?:%|[xX]|k|K|m|M|ms|s|\+)?\b/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(text)) !== null) {
      tokens.add(match[0].toLowerCase().replace(/[,\+]/g, ""));
    }
    return tokens;
  }
}
