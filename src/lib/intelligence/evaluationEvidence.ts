import { z } from "zod";
import type { BankEntry, BulletFact } from "@/types/bank";

export const ProjectEvaluationEvidenceSchema = z.object({
  id: z.string().optional(),
  entryId: z.string().min(1),
  testMethodology: z.string().min(3).max(500),
  testCases: z.array(z.string().min(2).max(240)).max(25).default([]),
  datasetSize: z.string().max(160).nullable().optional(),
  benchmarkConditions: z.string().max(300).nullable().optional(),
  baselineComparison: z.string().max(300).nullable().optional(),
  evaluationMetrics: z.string().max(300).nullable().optional(),
  observedFailures: z.array(z.string().min(2).max(240)).max(20).default([]),
  limitations: z.string().max(400).nullable().optional(),
  isProductionDeployment: z.boolean().default(false),
  recordedAt: z.string().optional(),
  sourceId: z.string().optional(),
  sourceEvidenceId: z.string().optional(),
  verificationStatus: z.enum(["user_verified", "unverified"]).default("user_verified"),
});

export type ProjectEvaluationEvidence = z.infer<typeof ProjectEvaluationEvidenceSchema>;

export interface EvaluationEvidenceAssessment {
  hasEvaluationEvidence: boolean;
  hasQuantitativeMetrics: boolean;
  hasQualitativeDepth: boolean;
  confusesTestingWithDeployment: boolean;
  evidenceSummary: string;
  missingFields: string[];
}

/**
 * Evaluates a project's dedicated test & evaluation evidence, accepting concrete
 * qualitative testing evidence (test methodology, checked cases, observed failures/limitations)
 * when numerical benchmarks are unavailable, while strictly distinguishing testing from deployment.
 */
export function assessProjectEvaluationEvidence(
  record?: ProjectEvaluationEvidence | null,
  entry?: BankEntry
): EvaluationEvidenceAssessment {
  if (!record) {
    // Check if entry bullets or facts already carry explicit testing/benchmark details
    const combined = entry
      ? `${entry.descriptionContext || ""} ${(entry.bullets || []).map((b) => b.text).join(" ")}`
      : "";
    const mentionsDeploymentOnly =
      /\b(?:deployed|hosted|running in production|live on vercel|railway|workers)\b/i.test(combined) &&
      !/\b(?:unit tests?|integration tests?|vitest|jest|pytest|playwright|selenium|eval(?:uation)?|benchmark|test cases|0%\s*data\s*corruption)\b/i.test(
        combined
      );

    return {
      hasEvaluationEvidence: false,
      hasQuantitativeMetrics: false,
      hasQualitativeDepth: false,
      confusesTestingWithDeployment: mentionsDeploymentOnly,
      evidenceSummary: mentionsDeploymentOnly
        ? "Deployment host mentioned, but explicit testing or evaluation evidence has not been recorded."
        : "No structured testing or evaluation evidence recorded yet.",
      missingFields: ["testMethodology", "testCases", "observedFailures_or_limitations"],
    };
  }

  const hasQuantitativeMetrics = Boolean(
    record.evaluationMetrics &&
      /\d/.test(record.evaluationMetrics)
  );
  const hasQualitativeDepth = Boolean(
    record.testMethodology.trim().length >= 5 &&
      (record.testCases.length > 0 ||
        record.observedFailures.length > 0 ||
        Boolean(record.limitations?.trim()) ||
        Boolean(record.benchmarkConditions?.trim()))
  );

  // Testing must never be inferred merely because `isProductionDeployment === true`
  const confusesTestingWithDeployment =
    record.isProductionDeployment &&
    /\b(?:deployed|hosted|live site|public url)\b/i.test(record.testMethodology) &&
    record.testCases.length === 0 &&
    !hasQuantitativeMetrics &&
    record.observedFailures.length === 0;

  const missingFields: string[] = [];
  if (!record.testMethodology.trim()) missingFields.push("testMethodology");
  if (record.testCases.length === 0) missingFields.push("testCases");
  if (record.observedFailures.length === 0 && !record.limitations?.trim()) {
    missingFields.push("observedFailures_or_limitations");
  }

  const parts: string[] = [record.testMethodology.trim()];
  if (record.testCases.length > 0) parts.push(`${record.testCases.length} test scenario(s) checked`);
  if (record.evaluationMetrics?.trim()) parts.push(`Metrics: ${record.evaluationMetrics.trim()}`);
  else if (record.observedFailures.length > 0) parts.push(`Observed edge issues: ${record.observedFailures[0]}`);

  return {
    hasEvaluationEvidence: hasQualitativeDepth || hasQuantitativeMetrics,
    hasQuantitativeMetrics,
    hasQualitativeDepth,
    confusesTestingWithDeployment,
    evidenceSummary: parts.join(" · "),
    missingFields,
  };
}

/**
 * Extracts serialized ProjectEvaluationEvidence records stored in `bulletFacts`
 * (`factType === "evaluation_evidence"`) without needing new database tables.
 */
export function extractEvaluationEvidenceFromFacts(facts: BulletFact[] = []): ProjectEvaluationEvidence | null {
  const evalFact = facts.find(
    (f) => f.factType === "evaluation_evidence" || f.factKey === "project_evaluation_evidence"
  );
  if (!evalFact) return null;

  try {
    const parsedJson = JSON.parse(evalFact.valueText);
    const result = ProjectEvaluationEvidenceSchema.safeParse({
      ...parsedJson,
      id: evalFact.id,
      entryId: evalFact.entryId || parsedJson.entryId,
      sourceEvidenceId: evalFact.sourceEvidenceId || parsedJson.sourceEvidenceId,
      verificationStatus: evalFact.verificationStatus === "user_verified" ? "user_verified" : "unverified",
    });
    return result.success ? result.data : null;
  } catch {
    return null;
  }
}
