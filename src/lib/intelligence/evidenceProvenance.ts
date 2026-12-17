export type EvidenceSourceClassification =
  | "user_confirmed_implementation"
  | "user_reported_measurement"
  | "automatically_extracted"
  | "inferred_information"
  | "unverified_claim";

export type EvidenceResponseMode =
  | "detailed"
  | "short"
  | "unknown"
  | "not_applicable"
  | "skip";

export type EvidenceVerificationStatus =
  | "user_verified"
  | "unverified"
  | "deferred"
  | "not_applicable";

export interface DerivedClaimRecord {
  claimText: string;
  sufficientForResume: boolean;
  reason: string;
}

export interface CollectedEvidenceRecord {
  id: string;
  entryId: string;
  entryTitle: string;
  bulletId?: string | null;
  category: string;
  originalResponse: string;
  responseMode: EvidenceResponseMode;
  recordedAt: string;
  associatedBulletIds: string[];
  verificationStatus: EvidenceVerificationStatus;
  sourceClassification: EvidenceSourceClassification;
  sourceId?: string;
  sourceEvidenceId?: string;
  metricValue?: number | null;
  metricUnit?: string | null;
  generatedClaims: DerivedClaimRecord[];
  followUpQuestionAsked?: string | null;
  followUpResponse?: string | null;
}

const MEASURABLE_CLAIM_PATTERN =
  /(?:<\s*\d+\s*ms|\b\d[\d.,]*(?:\+|%|x|ms|s|sec|min|hrs?|hours?|req\/s|rps|rows|docs|documents|records|users|teams|participants|downloads|IDEs)\b)/i;

const GENERIC_NON_SUBSTANTIVE_RESPONSE_PATTERN =
  /^(?:idk|unknown|n\/a|na|none|nothing|skip|later|not sure|don't know|did not measure|unmeasured|standard|normal|yes|no)\.?$/i;

/**
 * Classifies how an evidence record was obtained and whether claims derived from it
 * are sufficiently grounded to enter an exported resume automatically.
 */
export function classifyCollectedEvidence(params: {
  answerText: string;
  responseMode: EvidenceResponseMode;
  metricValue?: number | null;
  metricUnit?: string | null;
  isManuallyConfirmed?: boolean;
  isExtractedOnly?: boolean;
  isInferred?: boolean;
}): {
  sourceClassification: EvidenceSourceClassification;
  verificationStatus: EvidenceVerificationStatus;
  generatedClaims: DerivedClaimRecord[];
} {
  const clean = (params.answerText || "").trim();

  if (params.isInferred) {
    return {
      sourceClassification: "inferred_information",
      verificationStatus: "unverified",
      generatedClaims: [
        {
          claimText: clean,
          sufficientForResume: false,
          reason: "Inferred from adjacent context without explicit user confirmation; excluded from resume automatically.",
        },
      ],
    };
  }

  if (params.responseMode === "unknown" || params.responseMode === "skip") {
    return {
      sourceClassification: "unverified_claim",
      verificationStatus: "deferred",
      generatedClaims: [],
    };
  }

  if (params.responseMode === "not_applicable") {
    return {
      sourceClassification: "user_confirmed_implementation",
      verificationStatus: "not_applicable",
      generatedClaims: [],
    };
  }

  if (!clean || clean.length < 10 || GENERIC_NON_SUBSTANTIVE_RESPONSE_PATTERN.test(clean)) {
    return {
      sourceClassification: "unverified_claim",
      verificationStatus: "unverified",
      generatedClaims: [
        {
          claimText: clean,
          sufficientForResume: false,
          reason: "Response lacks specific engineering mechanism, scope, or verifiable observation.",
        },
      ],
    };
  }

  const hasMeasurement =
    (params.metricValue !== null && params.metricValue !== undefined && !Number.isNaN(params.metricValue)) ||
    MEASURABLE_CLAIM_PATTERN.test(clean);

  if (params.isExtractedOnly) {
    return {
      sourceClassification: "automatically_extracted",
      verificationStatus: params.isManuallyConfirmed ? "user_verified" : "unverified",
      generatedClaims: [
        {
          claimText: clean,
          sufficientForResume: Boolean(params.isManuallyConfirmed),
          reason: params.isManuallyConfirmed
            ? "Extracted from source artifact and verified by user."
            : "Automatically extracted; awaiting explicit confirmation before resume insertion.",
        },
      ],
    };
  }

  const hasConcreteTechnicalSignal =
    clean.split(/\s+/).length >= 5 &&
    !GENERIC_NON_SUBSTANTIVE_RESPONSE_PATTERN.test(clean);

  const sourceClassification: EvidenceSourceClassification = !hasConcreteTechnicalSignal
    ? "unverified_claim"
    : hasMeasurement
    ? "user_reported_measurement"
    : "user_confirmed_implementation";

  const claimText =
    params.metricValue != null
      ? `${clean}${clean.endsWith(".") ? "" : "."} (${params.metricValue}${params.metricUnit ? ` ${params.metricUnit}` : ""})`
      : clean;

  return {
    sourceClassification,
    verificationStatus: hasConcreteTechnicalSignal ? "user_verified" : "unverified",
    generatedClaims: [
      {
        claimText,
        sufficientForResume: hasConcreteTechnicalSignal,
        reason: hasConcreteTechnicalSignal
          ? `Grounded via ${sourceClassification.replace(/_/g, " ")}.`
          : "Too brief to form a standalone verifiable claim without clarification.",
      },
    ],
  };
}

/**
 * Returns only claims that meet strict provenance and sufficiency requirements
 * (never inferred or unverified claims).
 */
export function filterSufficientResumeClaims(
  records: CollectedEvidenceRecord[]
): Array<CollectedEvidenceRecord & { usableClaims: DerivedClaimRecord[] }> {
  return records
    .filter(
      (r) =>
        r.sourceClassification !== "inferred_information" &&
        r.sourceClassification !== "unverified_claim" &&
        r.verificationStatus === "user_verified"
    )
    .map((r) => ({
      ...r,
      usableClaims: (r.generatedClaims || []).filter((c) => c.sufficientForResume),
    }))
    .filter((r) => r.usableClaims.length > 0);
}
