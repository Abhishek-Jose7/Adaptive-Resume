import type { ResumeDoc, ResumeLink, ResumeMetadataDoc, ResumeProfileDoc } from "@/types/resume";

export type ExportLinkMode = "send" | "print";

export type ResumeProfileLinkItem = ResumeLink;

export type LinkProvider =
  | "github"
  | "linkedin"
  | "x"
  | "gitlab"
  | "leetcode"
  | "kaggle"
  | "huggingface"
  | "medium"
  | "stackoverflow"
  | "portfolio"
  | "other";

export interface FormattedExportLink {
  provider: LinkProvider;
  label: string;
  url: string;
  displayText: string;
  handle?: string;
}

export interface UserProfileLinkSeed {
  displayName?: string | null;
  email?: string | null;
  contactEmail?: string | null;
  phone?: string | null;
  location?: string | null;
  headline?: string | null;
  githubUrl?: string | null;
  linkedinUrl?: string | null;
  portfolioUrl?: string | null;
}

const GITHUB_RESERVED_PATHS = new Set([
  "about",
  "apps",
  "collections",
  "contact",
  "customer-stories",
  "enterprise",
  "events",
  "explore",
  "features",
  "issues",
  "login",
  "marketplace",
  "notifications",
  "orgs",
  "pricing",
  "pulls",
  "readme",
  "search",
  "security",
  "settings",
  "signup",
  "sponsors",
  "team",
  "topics",
  "trending",
  "users",
]);

const LINKEDIN_RESERVED_PATHS = new Set([
  "about",
  "company",
  "directory",
  "feed",
  "groups",
  "help",
  "in",
  "jobs",
  "learning",
  "legal",
  "login",
  "m",
  "messaging",
  "mwlite",
  "mynetwork",
  "notifications",
  "posts",
  "pub",
  "pulse",
  "sales",
  "school",
  "search",
  "showcase",
  "signup",
  "talent",
]);

const TRACKING_QUERY_PARAMS = new Set([
  "utm_source",
  "utm_medium",
  "utm_campaign",
  "utm_term",
  "utm_content",
  "trk",
  "trkinfo",
  "originalsubdomain",
  "lipi",
  "lici",
  "ref",
  "fbclid",
  "gclid",
]);

function safeDecode(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

function cleanRawInput(raw: string): string {
  return raw
    .trim()
    .replace(/^<+|>$/g, "")
    .replace(/^["']+|["']+$/g, "")
    .replace(/,+$/g, "")
    .trim();
}

function isEmptyPlaceholder(value: string): boolean {
  const lower = value.trim().toLowerCase();
  return !lower || lower === "n/a" || lower === "na" || lower === "none" || lower === "-" || lower === "null" || lower === "undefined";
}

function inferProviderFromHint(hintLabel?: string): LinkProvider | null {
  if (!hintLabel) return null;
  const h = hintLabel.trim().toLowerCase();
  if (!h) return null;
  if (h.includes("github") || h === "gh") return "github";
  if (h.includes("linkedin") || h === "li") return "linkedin";
  if (h === "x" || h.includes("twitter") || h.includes("x /")) return "x";
  if (h.includes("gitlab")) return "gitlab";
  if (h.includes("leetcode")) return "leetcode";
  if (h.includes("kaggle")) return "kaggle";
  if (h.includes("hugging")) return "huggingface";
  if (h.includes("medium")) return "medium";
  if (h.includes("stack overflow") || h.includes("stackoverflow")) return "stackoverflow";
  if (h.includes("portfolio") || h.includes("website") || h.includes("personal site") || h === "web" || h === "site") {
    return "portfolio";
  }
  return null;
}

function cleanHandle(raw: string): string {
  return safeDecode(raw)
    .trim()
    .replace(/^@+/, "")
    .replace(/[/?#]+$/g, "")
    .trim();
}

function parseUrlSafely(normalizedUrl: string): URL | null {
  try {
    return new URL(normalizedUrl);
  } catch {
    return null;
  }
}

function stripTrackingParams(parsed: URL): string {
  const keys = Array.from(parsed.searchParams.keys());
  for (const key of keys) {
    if (TRACKING_QUERY_PARAMS.has(key.toLowerCase())) {
      parsed.searchParams.delete(key);
    }
  }
  // Strip trailing slash for non-root paths while preserving root cleanliness
  let out = parsed.toString();
  if (parsed.pathname !== "/" && !parsed.search && !parsed.hash) {
    out = out.replace(/\/+$/, "");
  } else if (parsed.pathname === "/" && !parsed.search && !parsed.hash) {
    out = out.replace(/\/+$/, "");
  }
  return out;
}

/**
 * Normalizes messy user/LLM-entered URLs or bare handles into a clean external URL.
 */
export function normalizeExternalUrl(rawUrl?: string | null, hintLabel?: string): string {
  if (!rawUrl || typeof rawUrl !== "string") return "";
  let cleaned = cleanRawInput(rawUrl);
  if (isEmptyPlaceholder(cleaned)) return "";

  const lower = cleaned.toLowerCase();
  if (lower.startsWith("javascript:") || lower.startsWith("data:") || lower.startsWith("vbscript:")) {
    return "";
  }

  if (lower.startsWith("mailto:") || lower.startsWith("tel:")) {
    return cleaned;
  }

  // Handle pasted "GitHub: username" or "GitHub - username" or "LinkedIn - handle"
  const labeledHandleMatch = cleaned.match(/^(github|linkedin|twitter|x|gitlab|leetcode|kaggle)\s*[:\-–—]\s*(.+)$/i);
  if (labeledHandleMatch && !cleaned.includes(".")) {
    const providerToken = labeledHandleMatch[1].toLowerCase();
    const rest = cleanHandle(labeledHandleMatch[2]);
    if (providerToken === "github") return rest ? `https://github.com/${rest}` : "";
    if (providerToken === "linkedin") {
      const slug = rest.replace(/^in\//i, "");
      return slug ? `https://www.linkedin.com/in/${slug}` : "";
    }
    if (providerToken === "twitter" || providerToken === "x") return rest ? `https://x.com/${rest}` : "";
    if (providerToken === "gitlab") return rest ? `https://gitlab.com/${rest}` : "";
    if (providerToken === "leetcode") return rest ? `https://leetcode.com/u/${rest}` : "";
    if (providerToken === "kaggle") return rest ? `https://www.kaggle.com/${rest}` : "";
  }

  // Fix duplicated scheme e.g. https://https://github.com/user
  cleaned = cleaned.replace(/^(https?:\/\/)+(https?:\/\/)/i, "$2");

  // Protocol-relative
  if (cleaned.startsWith("//")) {
    cleaned = `https:${cleaned}`;
  }

  // Handle bare "/in/username" or "in/username"
  if (/^\/?in\/[^/\s]+/i.test(cleaned) && !cleaned.includes(".")) {
    const slug = cleanHandle(cleaned.replace(/^\/?in\//i, "").split(/[/?#]/)[0] || "");
    if (slug) return `https://www.linkedin.com/in/${slug}`;
  }

  // If missing scheme...
  if (!/^https?:\/\//i.test(cleaned)) {
    const hinted = inferProviderFromHint(hintLabel);
    if (!cleaned.includes(".") && !cleaned.includes("/")) {
      const handle = cleanHandle(cleaned);
      if (!handle || /\s/.test(handle)) return "";
      if (hinted === "github") return `https://github.com/${handle}`;
      if (hinted === "linkedin") return `https://www.linkedin.com/in/${handle}`;
      if (hinted === "x") return `https://x.com/${handle}`;
      if (hinted === "gitlab") return `https://gitlab.com/${handle}`;
      if (hinted === "leetcode") return `https://leetcode.com/u/${handle}`;
      if (hinted === "kaggle") return `https://www.kaggle.com/${handle}`;
      if (hinted === "huggingface") return `https://huggingface.co/${handle}`;
      if (hinted === "medium") return `https://medium.com/@${handle}`;
      return "";
    }

    // Bare "@username" with no domain
    if (cleaned.startsWith("@") && !cleaned.includes(".")) {
      const handle = cleanHandle(cleaned);
      if (!handle) return "";
      if (hinted === "linkedin") return `https://www.linkedin.com/in/${handle}`;
      if (hinted === "x") return `https://x.com/${handle}`;
      if (hinted === "medium") return `https://medium.com/@${handle}`;
      if (hinted === "github") return `https://github.com/${handle}`;
      return "";
    }

    // Strip leading @ if someone wrote @github.com/user
    if (/^@[a-z0-9.-]+\.[a-z]{2,}/i.test(cleaned)) {
      cleaned = cleaned.slice(1);
    }

    if (cleaned.includes(".")) {
      cleaned = `https://${cleaned}`;
    } else {
      return "";
    }
  }

  // Collapse accidental spaces around slashes if any
  const parsed = parseUrlSafely(cleaned);
  if (!parsed || (parsed.protocol !== "http:" && parsed.protocol !== "https:")) {
    return "";
  }

  const host = parsed.hostname.toLowerCase();
  if (!host.includes(".")) return "";

  // Upgrade major code/profile hosts from http to https
  if (
    parsed.protocol === "http:" &&
    (host === "github.com" ||
      host.endsWith(".github.com") ||
      host === "linkedin.com" ||
      host.endsWith(".linkedin.com") ||
      host === "x.com" ||
      host === "twitter.com" ||
      host === "gitlab.com" ||
      host === "leetcode.com" ||
      host === "kaggle.com" ||
      host === "huggingface.co")
  ) {
    parsed.protocol = "https:";
  }

  // Strip @ from github.com/@username path
  if ((host === "github.com" || host === "www.github.com") && parsed.pathname.startsWith("/@")) {
    parsed.pathname = `/${parsed.pathname.slice(2)}`;
  }

  return stripTrackingParams(parsed);
}

export function detectLinkProvider(rawUrl?: string | null, rawLabel?: string | null): LinkProvider {
  const normalized = normalizeExternalUrl(rawUrl, rawLabel ?? undefined);
  const labelHint = inferProviderFromHint(rawLabel ?? undefined);

  if (normalized) {
    const parsed = parseUrlSafely(normalized);
    if (parsed) {
      const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
      if (host === "github.com" || host === "gist.github.com") return "github";
      if (host.endsWith(".github.io")) {
        return labelHint === "github" ? "github" : "portfolio";
      }
      if (host === "linkedin.com" || host.endsWith(".linkedin.com") || host === "lnkd.in") return "linkedin";
      if (host === "x.com" || host === "twitter.com" || host === "mobile.twitter.com") return "x";
      if (host === "gitlab.com" || host.endsWith(".gitlab.com")) return "gitlab";
      if (host === "leetcode.com") return "leetcode";
      if (host === "kaggle.com") return "kaggle";
      if (host === "huggingface.co") return "huggingface";
      if (host === "medium.com" || host.endsWith(".medium.com")) return "medium";
      if (host === "stackoverflow.com") return "stackoverflow";
      return labelHint === "portfolio" ? "portfolio" : "portfolio";
    }
  }

  return labelHint || "other";
}

/**
 * Extracts a clean GitHub username from any GitHub URL or profile value.
 * Handles www, gist, query strings, hashes, trailing slashes, /users/, /orgs/, /sponsors/,
 * @username prefixes, and *.github.io subdomains.
 */
export function extractGitHubUsername(rawUrl?: string | null, rawLabel?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = cleanRawInput(rawUrl);
  if (isEmptyPlaceholder(trimmed)) return null;

  // Handle "GitHub - username" or bare username when context is GitHub
  const labeledMatch = trimmed.match(/^github\s*[:\-–—]\s*(.+)$/i);
  if (labeledMatch && !trimmed.includes(".")) {
    const handle = cleanHandle(labeledMatch[1].split(/[/?#]/)[0] || "");
    return handle || null;
  }

  const normalized = normalizeExternalUrl(trimmed, rawLabel || "GitHub");
  if (!normalized) return null;
  const parsed = parseUrlSafely(normalized);
  if (!parsed) return null;

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host.endsWith(".github.io")) {
    const sub = host.slice(0, -".github.io".length);
    return sub && !sub.includes(".") ? cleanHandle(sub) : null;
  }

  if (host !== "github.com" && host !== "gist.github.com") {
    return null;
  }

  const segments = parsed.pathname
    .split("/")
    .map((s) => safeDecode(s).trim())
    .filter(Boolean);

  if (segments.length === 0) return null;

  const first = segments[0].toLowerCase();
  if (first === "users" || first === "orgs" || first === "sponsors") {
    const next = cleanHandle(segments[1] || "");
    return next || null;
  }

  if (GITHUB_RESERVED_PATHS.has(first)) {
    return null;
  }

  const username = cleanHandle(segments[0]);
  return username || null;
}

/**
 * Extracts `owner/repo` when the GitHub URL targets a specific repository,
 * otherwise falls back to the GitHub username.
 */
export function extractGitHubRepoOrUser(rawUrl?: string | null, rawLabel?: string | null): string | null {
  const normalized = normalizeExternalUrl(rawUrl, rawLabel || "GitHub");
  if (!normalized) return null;
  const parsed = parseUrlSafely(normalized);
  if (!parsed) return null;

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host !== "github.com") {
    return extractGitHubUsername(rawUrl, rawLabel);
  }

  const segments = parsed.pathname
    .split("/")
    .map((s) => safeDecode(s).trim())
    .filter(Boolean);

  if (segments.length === 0) return null;
  const owner = cleanHandle(segments[0]);
  if (!owner || GITHUB_RESERVED_PATHS.has(owner.toLowerCase())) {
    return extractGitHubUsername(rawUrl, rawLabel);
  }

  const repo = segments[1] ? safeDecode(segments[1]).trim().replace(/\.git$/i, "") : "";
  if (repo && !GITHUB_RESERVED_PATHS.has(repo.toLowerCase())) {
    return `${owner}/${repo}`;
  }
  return owner;
}

/**
 * Extracts a clean LinkedIn profile/company slug from any LinkedIn URL variant.
 * Handles www, country subdomains (in.linkedin.com, uk.linkedin.com),
 * mobile prefixes (/mwlite/in/, /m/in/), legacy /pub/<slug>/..., /company/, /school/,
 * trailing slashes, query parameters, hashes, and URL-encoded Unicode slugs.
 */
export function extractLinkedInHandle(rawUrl?: string | null, rawLabel?: string | null): string | null {
  if (!rawUrl || typeof rawUrl !== "string") return null;
  const trimmed = cleanRawInput(rawUrl);
  if (isEmptyPlaceholder(trimmed)) return null;

  const labeledMatch = trimmed.match(/^linkedin\s*[:\-–—]\s*(.+)$/i);
  if (labeledMatch && !trimmed.includes(".")) {
    const stripped = labeledMatch[1].replace(/^\/?(in|pub)\//i, "").split(/[/?#]/)[0] || "";
    const handle = cleanHandle(stripped);
    return handle || null;
  }

  const normalized = normalizeExternalUrl(trimmed, rawLabel || "LinkedIn");
  if (!normalized) return null;
  const parsed = parseUrlSafely(normalized);
  if (!parsed) return null;

  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  if (host === "lnkd.in") {
    return null;
  }
  if (host !== "linkedin.com" && !host.endsWith(".linkedin.com")) {
    return null;
  }

  const segments = parsed.pathname
    .split("/")
    .map((s) => safeDecode(s).trim())
    .filter(Boolean);

  if (segments.length === 0) return null;

  // Handle /mwlite/in/<slug> or /m/in/<slug>
  if ((segments[0].toLowerCase() === "mwlite" || segments[0].toLowerCase() === "m") && segments.length >= 3) {
    if (segments[1].toLowerCase() === "in") {
      return cleanHandle(segments[2]) || null;
    }
  }

  // Standard /in/<slug>(/details/...)
  if (segments[0].toLowerCase() === "in" && segments[1]) {
    return cleanHandle(segments[1]) || null;
  }

  // Legacy /pub/<slug>/... (excluding /pub/dir/...)
  if (segments[0].toLowerCase() === "pub" && segments[1]) {
    if (segments[1].toLowerCase() === "dir") return null;
    return cleanHandle(segments[1]) || null;
  }

  // Company / school / showcase pages
  if (
    (segments[0].toLowerCase() === "company" ||
      segments[0].toLowerCase() === "school" ||
      segments[0].toLowerCase() === "showcase") &&
    segments[1]
  ) {
    return cleanHandle(segments[1]) || null;
  }

  // Fallback if user pasted linkedin.com/abhishek-jose without /in/
  if (!LINKEDIN_RESERVED_PATHS.has(segments[0].toLowerCase())) {
    return cleanHandle(segments[0]) || null;
  }

  return null;
}

function extractGenericHandle(provider: LinkProvider, normalizedUrl: string): string | null {
  const parsed = parseUrlSafely(normalizedUrl);
  if (!parsed) return null;
  const host = parsed.hostname.toLowerCase().replace(/^www\./, "");
  const segments = parsed.pathname
    .split("/")
    .map((s) => safeDecode(s).trim())
    .filter(Boolean);

  if (provider === "x" && segments[0]) {
    const first = cleanHandle(segments[0]);
    if (first && !["home", "explore", "search", "i", "intent"].includes(first.toLowerCase())) {
      return first;
    }
  }

  if (provider === "gitlab" && segments[0]) {
    return cleanHandle(segments[0]) || null;
  }

  if (provider === "leetcode") {
    if (segments[0]?.toLowerCase() === "u" && segments[1]) return cleanHandle(segments[1]) || null;
    if (segments[0] && !["problemset", "problems", "explore", "contest", "discuss"].includes(segments[0].toLowerCase())) {
      return cleanHandle(segments[0]) || null;
    }
  }

  if (provider === "kaggle" && segments[0]) {
    if (!["datasets", "competitions", "code", "models", "learn"].includes(segments[0].toLowerCase())) {
      return cleanHandle(segments[0]) || null;
    }
  }

  if (provider === "huggingface" && segments[0]) {
    if (!["models", "datasets", "spaces", "docs", "papers"].includes(segments[0].toLowerCase())) {
      return cleanHandle(segments[0]) || null;
    }
  }

  if (provider === "medium") {
    if (host !== "medium.com" && host.endsWith(".medium.com")) {
      return cleanHandle(host.slice(0, -".medium.com".length)) || null;
    }
    if (segments[0]?.startsWith("@")) {
      return cleanHandle(segments[0]) || null;
    }
  }

  if (provider === "stackoverflow") {
    if (segments[0]?.toLowerCase() === "users") {
      return cleanHandle(segments[2] || segments[1] || "") || null;
    }
  }

  return null;
}

/**
 * Strips protocol, www., tracking query params, hashes, and trailing slashes
 * so portfolio/website domains read cleanly on printed resumes.
 */
export function formatCleanDomainDisplay(rawUrl: string): string {
  const normalized = normalizeExternalUrl(rawUrl);
  if (!normalized) return rawUrl.trim();
  const parsed = parseUrlSafely(normalized);
  if (!parsed) return rawUrl.trim();

  const host = parsed.hostname.replace(/^www\./i, "");
  const pathname = parsed.pathname === "/" ? "" : parsed.pathname.replace(/\/+$/, "");
  const search = parsed.search || "";
  return `${host}${pathname}${search}`;
}

function defaultLabelForProvider(provider: LinkProvider, normalizedUrl: string): string {
  switch (provider) {
    case "github":
      return "GitHub";
    case "linkedin":
      return "LinkedIn";
    case "x":
      return "X";
    case "gitlab":
      return "GitLab";
    case "leetcode":
      return "LeetCode";
    case "kaggle":
      return "Kaggle";
    case "huggingface":
      return "Hugging Face";
    case "medium":
      return "Medium";
    case "stackoverflow":
      return "Stack Overflow";
    default:
      return formatCleanDomainDisplay(normalizedUrl) || "Portfolio";
  }
}

function labelLooksLikeUrl(label: string): boolean {
  const trimmed = label.trim();
  if (!trimmed) return true;
  if (/^https?:\/\//i.test(trimmed) || /^www\./i.test(trimmed)) return true;
  if (/(github\.com|linkedin\.com|twitter\.com|x\.com|gitlab\.com|leetcode\.com|kaggle\.com)/i.test(trimmed)) {
    return true;
  }
  return false;
}

/**
 * Formats a profile link cleanly for either "send" (clickable hyperlinks)
 * or "print" (clean text handles, e.g. `GitHub - username`, `LinkedIn - handle`, zero raw URLs).
 */
export function formatLinkForExport(
  link: Partial<ResumeLink> | string,
  mode: ExportLinkMode = "send"
): FormattedExportLink | null {
  const rawLabel = typeof link === "string" ? "" : (link.label || "").trim();
  const rawUrl = typeof link === "string" ? link : (link.url || "").trim();

  const url = normalizeExternalUrl(rawUrl, rawLabel);
  if (!url) return null;

  const provider = detectLinkProvider(url, rawLabel);

  let handle: string | undefined;
  if (provider === "github") {
    handle = extractGitHubUsername(url, rawLabel) || undefined;
  } else if (provider === "linkedin") {
    handle = extractLinkedInHandle(url, rawLabel) || undefined;
  } else {
    handle = extractGenericHandle(provider, url) || undefined;
  }

  const providerTitle = defaultLabelForProvider(provider, url);
  const cleanSendLabel =
    rawLabel && !labelLooksLikeUrl(rawLabel)
      ? rawLabel
      : provider === "portfolio" || provider === "other"
      ? formatCleanDomainDisplay(url)
      : providerTitle;

  if (mode === "send") {
    return {
      provider,
      label: cleanSendLabel,
      url,
      displayText: cleanSendLabel,
      handle,
    };
  }

  // Print mode: never show raw https:// URLs or link targets; emit crisp handle strings
  let printText: string;
  if (handle && provider !== "portfolio" && provider !== "other") {
    printText = `${providerTitle} - ${handle}`;
  } else if (provider === "github" || provider === "linkedin") {
    printText = `${providerTitle} - ${formatCleanDomainDisplay(url)}`;
  } else {
    printText = formatCleanDomainDisplay(url);
  }

  return {
    provider,
    label: cleanSendLabel,
    url,
    displayText: printText,
    handle,
  };
}

/**
 * Formats a project URL cleanly for either "send" (short clickable domain or repo label)
 * or "print" (`GitHub - owner/repo` or clean stripped domain without `https://`).
 */
export function formatProjectUrlForExport(
  rawUrl?: string | null,
  mode: ExportLinkMode = "send"
): { displayText: string; url: string } | null {
  const url = normalizeExternalUrl(rawUrl);
  if (!url) return null;

  const provider = detectLinkProvider(url);
  if (provider === "github") {
    const repoOrUser = extractGitHubRepoOrUser(url);
    if (mode === "print") {
      return {
        displayText: repoOrUser ? `GitHub - ${repoOrUser}` : formatCleanDomainDisplay(url),
        url,
      };
    }
    return {
      displayText: repoOrUser ? `github.com/${repoOrUser}` : "GitHub",
      url,
    };
  }

  return {
    displayText: formatCleanDomainDisplay(url),
    url,
  };
}

/**
 * Extracts and deduplicates all valid links from a ResumeDoc, handling:
 * - modern `{ label, url }` objects in `profile.links`
 * - legacy string links or `{ text, href }` shapes from older drafts
 * - legacy top-level `(doc as any).contact?.links`
 */
export function extractAndNormalizeLinks(doc: ResumeDoc): ResumeProfileLinkItem[] {
  const candidates: Array<{ label: string; url: string }> = [];

  const pushCandidate = (item: unknown) => {
    if (!item) return;
    if (typeof item === "string") {
      const url = normalizeExternalUrl(item);
      if (url) {
        const formatted = formatLinkForExport(url, "send");
        candidates.push({ label: formatted?.label || formatCleanDomainDisplay(url), url });
      }
      return;
    }

    if (typeof item === "object") {
      const obj = item as Record<string, unknown>;
      const rawUrl =
        (typeof obj.url === "string" && obj.url) ||
        (typeof obj.href === "string" && obj.href) ||
        (typeof obj.value === "string" && obj.value) ||
        "";
      const rawLabel =
        (typeof obj.label === "string" && obj.label) ||
        (typeof obj.title === "string" && obj.title) ||
        (typeof obj.text === "string" && obj.text) ||
        (typeof obj.platform === "string" && obj.platform) ||
        "";

      const url = normalizeExternalUrl(rawUrl, rawLabel);
      if (!url) return;

      const formatted = formatLinkForExport({ label: rawLabel, url }, "send");
      candidates.push({
        label: formatted?.label || rawLabel || formatCleanDomainDisplay(url),
        url,
      });
    }
  };

  if (Array.isArray(doc.profile?.links)) {
    for (const item of doc.profile.links) {
      pushCandidate(item);
    }
  }

  const legacyContact = (doc as unknown as { contact?: { links?: unknown[]; githubUrl?: string; linkedinUrl?: string; portfolioUrl?: string } }).contact;
  if (legacyContact) {
    if (Array.isArray(legacyContact.links)) {
      for (const item of legacyContact.links) {
        pushCandidate(item);
      }
    }
    if (legacyContact.githubUrl) pushCandidate({ label: "GitHub", url: legacyContact.githubUrl });
    if (legacyContact.linkedinUrl) pushCandidate({ label: "LinkedIn", url: legacyContact.linkedinUrl });
    if (legacyContact.portfolioUrl) pushCandidate({ label: "Portfolio", url: legacyContact.portfolioUrl });
  }

  // Deduplicate by canonical normalized URL lowercase
  const seenUrls = new Set<string>();
  const deduped: ResumeProfileLinkItem[] = [];
  for (const item of candidates) {
    const key = item.url.toLowerCase().replace(/\/+$/, "");
    if (seenUrls.has(key)) continue;
    seenUrls.add(key);
    deduped.push(item);
  }

  return deduped;
}

/**
 * Finds the first link URL matching a given provider inside `links`.
 */
export function findLinkByProvider(
  links: Array<Partial<ResumeLink> | string> | undefined,
  provider: LinkProvider
): string {
  if (!Array.isArray(links)) return "";
  for (const item of links) {
    const formatted = formatLinkForExport(item, "send");
    if (formatted && formatted.provider === provider) {
      return formatted.url;
    }
  }
  return "";
}

/**
 * Sets or replaces a provider link (GitHub / LinkedIn / Portfolio) cleanly while preserving other links.
 */
export function upsertProviderLink(
  existingLinks: ResumeLink[] | undefined,
  provider: "github" | "linkedin" | "portfolio",
  rawUrl: string
): ResumeLink[] {
  const defaultLabel = provider === "github" ? "GitHub" : provider === "linkedin" ? "LinkedIn" : "Portfolio";
  const normalizedUrl = normalizeExternalUrl(rawUrl, defaultLabel);

  const normalizedExisting = (existingLinks || [])
    .map((l) => {
      const fmt = formatLinkForExport(l, "send");
      return fmt ? { label: l.label?.trim() || fmt.label, url: fmt.url, provider: fmt.provider } : null;
    })
    .filter((l): l is { label: string; url: string; provider: LinkProvider } => Boolean(l));

  const targetIndex = normalizedExisting.findIndex((item) => item.provider === provider);

  if (!normalizedUrl) {
    if (targetIndex === -1) return normalizedExisting.map(({ label, url }) => ({ label, url }));
    return normalizedExisting
      .filter((_, idx) => idx !== targetIndex)
      .map(({ label, url }) => ({ label, url }));
  }

  const nextEntry = { label: defaultLabel, url: normalizedUrl, provider };
  if (targetIndex === -1) {
    // Keep GitHub / LinkedIn / Portfolio ordered nicely at the front if inserted
    return [...normalizedExisting.map(({ label, url }) => ({ label, url })), { label: nextEntry.label, url: nextEntry.url }];
  }

  return normalizedExisting.map((item, idx) =>
    idx === targetIndex ? { label: defaultLabel, url: normalizedUrl } : { label: item.label, url: item.url }
  );
}

/**
 * Backfills missing contact fields and profile links from the user's account profile
 * onto existing drafted resumes without overwriting links the user customized or intentionally removed.
 */
export function mergeMissingUserLinksIntoDoc(
  doc: ResumeDoc,
  userProfile?: UserProfileLinkSeed | null,
  options?: { backfillContact?: boolean }
): ResumeDoc {
  if (!doc || !doc.profile) return doc;

  const existingNormalized = extractAndNormalizeLinks(doc);
  const metadata = (doc.metadata || {}) as ResumeMetadataDoc & { customizedLinks?: boolean };
  const skipUserLinkBackfill = metadata.customizedLinks === true;

  const mergedLinks: ResumeLink[] = existingNormalized.map((item) => ({
    label: item.label,
    url: item.url,
  }));

  if (userProfile && !skipUserLinkBackfill) {
    const existingProviders = new Set(
      mergedLinks.map((l) => detectLinkProvider(l.url, l.label))
    );

    const addIfMissingProvider = (provider: "github" | "linkedin" | "portfolio", label: string, rawUrl?: string | null) => {
      if (!rawUrl || existingProviders.has(provider)) return;
      const url = normalizeExternalUrl(rawUrl, label);
      if (!url) return;
      const key = url.toLowerCase().replace(/\/+$/, "");
      if (mergedLinks.some((l) => l.url.toLowerCase().replace(/\/+$/, "") === key)) return;
      mergedLinks.push({ label, url });
      existingProviders.add(provider);
    };

    addIfMissingProvider("github", "GitHub", userProfile.githubUrl);
    addIfMissingProvider("linkedin", "LinkedIn", userProfile.linkedinUrl);
    addIfMissingProvider("portfolio", "Portfolio", userProfile.portfolioUrl);
  }

  const backfillContact = options?.backfillContact === true;
  const nextProfile: ResumeProfileDoc = {
    ...doc.profile,
    ...(backfillContact
      ? {
          fullName: doc.profile.fullName || doc.profile.name || userProfile?.displayName || doc.profile.fullName,
          name: doc.profile.name || doc.profile.fullName || userProfile?.displayName || doc.profile.name || "",
          email: doc.profile.email || userProfile?.contactEmail || userProfile?.email || doc.profile.email,
          phone: doc.profile.phone || userProfile?.phone || doc.profile.phone,
          location: doc.profile.location || userProfile?.location || doc.profile.location,
          headline: doc.profile.headline || userProfile?.headline || doc.profile.headline,
        }
      : {}),
    links: mergedLinks,
  };

  return {
    ...doc,
    profile: nextProfile,
  };
}
