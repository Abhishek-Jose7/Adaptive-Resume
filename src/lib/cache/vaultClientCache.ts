import type { BankEntry, CompletenessReport } from "@/types/bank";
import { fetchWithTimeout } from "@/lib/utils/fetchWithTimeout";

export interface VaultCachedSnapshot {
  items: BankEntry[];
  completeness?: CompletenessReport;
  fetchedAt: number;
}

const STORAGE_KEY = "ar_vault_cache_v2";
const RESUMES_STORAGE_KEY = "ar_resumes_cache_v1";
const CACHE_TTL_MS = 120_000; // 2 minutes stale-while-revalidate window

let memorySnapshot: VaultCachedSnapshot | null = null;
let inflightBankRequest: Promise<VaultCachedSnapshot> | null = null;

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return localStorage.getItem(key) ?? sessionStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.setItem(key, value);
  } catch {
    // Ignore storage quota errors
  }
  try {
    sessionStorage.setItem(key, value);
  } catch {
    // Ignore storage quota errors
  }
}

function removeStorage(key: string): void {
  if (typeof window === "undefined") return;
  try {
    localStorage.removeItem(key);
    sessionStorage.removeItem(key);
  } catch {
    // Ignore storage errors
  }
}

/**
 * Counts unique individual skills across all `skill_group` and `skill` entries,
 * splitting grouped strings (e.g. "Python, TypeScript, SQL") into individual skills.
 */
export function countIndividualSkills(
  entries: Array<{
    entryType: string;
    title?: string;
    bullets?: Array<{ text: string }>;
  }>
): number {
  const uniqueSkills = new Set<string>();

  for (const entry of entries) {
    if (entry.entryType !== "skill_group" && entry.entryType !== "skill") continue;
    const bullets = entry.bullets || [];
    if (bullets.length === 0) {
      if (entry.entryType === "skill" && entry.title?.trim()) {
        uniqueSkills.add(entry.title.trim().toLowerCase());
      }
      continue;
    }

    for (const bullet of bullets) {
      const text = (bullet.text || "").trim();
      if (!text) continue;
      // Strip optional "Category: ..." prefix before splitting items
      const colonIdx = text.indexOf(":");
      const rawBody = colonIdx > 0 && colonIdx < 28 ? text.slice(colonIdx + 1) : text;
      const tokens = rawBody
        .split(/[,•|\n;]+/)
        .map((t) => t.trim())
        .filter((t) => t.length > 0);
      for (const token of tokens) {
        uniqueSkills.add(token.toLowerCase());
      }
    }
  }

  return uniqueSkills.size;
}

export function getCachedVaultSnapshot(): VaultCachedSnapshot | null {
  if (memorySnapshot) return memorySnapshot;
  try {
    const raw = readStorage(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as VaultCachedSnapshot;
    if (parsed && Array.isArray(parsed.items)) {
      memorySnapshot = parsed;
      return parsed;
    }
  } catch {
    // Ignore storage read errors
  }
  return null;
}

export function setCachedVaultSnapshot(snapshot: VaultCachedSnapshot): void {
  memorySnapshot = snapshot;
  try {
    writeStorage(STORAGE_KEY, JSON.stringify(snapshot));
  } catch {
    // Ignore serialization errors
  }
}

export function invalidateVaultCache(): void {
  memorySnapshot = null;
  inflightBankRequest = null;
  removeStorage(STORAGE_KEY);
  removeStorage(RESUMES_STORAGE_KEY);
}

/**
 * Deduplicates simultaneous /api/v1/bank/entries?limit=100 fetches across layout and pages,
 * returning fresh cache immediately when valid or revalidating in a single network round-trip.
 */
export async function fetchBankEntriesCached(options?: {
  forceRefresh?: boolean;
}): Promise<VaultCachedSnapshot> {
  const cached = getCachedVaultSnapshot();
  const isFresh = Boolean(cached && Date.now() - cached.fetchedAt < CACHE_TTL_MS);

  if (!options?.forceRefresh && isFresh && cached) {
    return cached;
  }

  if (inflightBankRequest) {
    return inflightBankRequest;
  }

  inflightBankRequest = fetchWithTimeout("/api/v1/bank/entries?limit=100", { cache: "no-store" }, 20_000)
    .then(async (res) => {
      if (!res.ok) {
        throw new Error("Failed to load Career Vault entries");
      }
      const data = await res.json();
      const snapshot: VaultCachedSnapshot = {
        items: Array.isArray(data?.items) ? data.items : [],
        completeness: data?.completeness,
        fetchedAt: Date.now(),
      };
      setCachedVaultSnapshot(snapshot);
      return snapshot;
    })
    .finally(() => {
      inflightBankRequest = null;
    });

  return inflightBankRequest;
}

export function getCachedResumesList<T = unknown>(): T[] | null {
  return readTimedCache<T[]>(RESUMES_STORAGE_KEY)?.data ?? null;
}

export function setCachedResumesList<T = unknown>(list: T[]): void {
  writeTimedCache(RESUMES_STORAGE_KEY, list);
}

const CLIENT_CACHE_FRESH_WINDOW_MS = 45_000;
const CLIENT_CACHE_SCOPE_KEY = "ar_client_cache_scope_v1";

const EXTRA_STORAGE_KEYS = {
  jobsSummary: "ar_jobs_summary_cache_v1",
  meProfile: "ar_me_profile_cache_v1",
  settings: "ar_settings_cache_v1",
  applications: "ar_applications_cache_v1",
  coverLetters: "ar_cover_letters_cache_v1",
  usageLimits: "ar_usage_limits_cache_v1",
  interviewChat: "ar_interview_chat_cache_v1",
} as const;

const RESUME_DETAIL_PREFIX = "ar_resume_detail_v1:";

type TimedCacheEnvelope<T> = {
  data: T;
  fetchedAt: number;
};

const memoryCache = new Map<string, TimedCacheEnvelope<unknown>>();
const inflightRequests = new Map<string, Promise<unknown>>();

function readTimedCache<T>(storageKey: string): TimedCacheEnvelope<T> | null {
  const mem = memoryCache.get(storageKey) as TimedCacheEnvelope<T> | undefined;
  if (mem) return mem;

  try {
    const raw = readStorage(storageKey);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (Array.isArray(parsed)) {
      const envelope = { data: parsed as unknown as T, fetchedAt: 0 };
      memoryCache.set(storageKey, envelope);
      return envelope;
    }
    if (parsed && typeof parsed === "object" && "data" in parsed) {
      const envelope: TimedCacheEnvelope<T> = {
        data: parsed.data as T,
        fetchedAt: typeof parsed.fetchedAt === "number" ? parsed.fetchedAt : 0,
      };
      memoryCache.set(storageKey, envelope);
      return envelope;
    }
  } catch {
    return null;
  }
  return null;
}

function writeTimedCache<T>(storageKey: string, data: T): void {
  const envelope: TimedCacheEnvelope<T> = { data, fetchedAt: Date.now() };
  memoryCache.set(storageKey, envelope);
  try {
    writeStorage(storageKey, JSON.stringify(envelope));
  } catch {
    // Ignore quota/storage errors
  }
}

function invalidateKey(storageKey: string): void {
  memoryCache.delete(storageKey);
  inflightRequests.delete(storageKey);
  try {
    if (typeof window !== "undefined") {
      window.sessionStorage.removeItem(storageKey);
    }
  } catch {
    // Ignore storage removal errors
  }
}

function isFreshEnvelope(envelope: TimedCacheEnvelope<unknown> | null, freshMs = CLIENT_CACHE_FRESH_WINDOW_MS): boolean {
  if (!envelope) return false;
  return Date.now() - envelope.fetchedAt < freshMs;
}

async function fetchTimedResource<T>(
  storageKey: string,
  fetcher: () => Promise<T>,
  options?: { forceRefresh?: boolean; freshMs?: number; signal?: AbortSignal },
): Promise<T> {
  if (options?.signal?.aborted) {
    throw new DOMException("Aborted", "AbortError");
  }

  const cached = readTimedCache<T>(storageKey);
  if (!options?.forceRefresh && isFreshEnvelope(cached, options?.freshMs)) {
    return cached!.data;
  }

  if (!options?.forceRefresh) {
    const existingFlight = inflightRequests.get(storageKey) as Promise<T> | undefined;
    if (existingFlight) return existingFlight;
  }

  const promise = fetcher()
    .then((data) => {
      writeTimedCache(storageKey, data);
      return data;
    })
    .finally(() => {
      inflightRequests.delete(storageKey);
    });

  inflightRequests.set(storageKey, promise);
  return promise;
}

export function setClientCacheUserScope(userId?: string | null): void {
  if (typeof window === "undefined") return;
  try {
    const nextScope = userId || "anon";
    const prevScope = window.sessionStorage.getItem(CLIENT_CACHE_SCOPE_KEY);
    if (prevScope && prevScope !== nextScope) {
      invalidateAllResourceCaches();
    }
    window.sessionStorage.setItem(CLIENT_CACHE_SCOPE_KEY, nextScope);
  } catch {
    // Ignore sessionStorage errors
  }
}

export function invalidateAllResourceCaches(): void {
  invalidateVaultCache();
  invalidateResumesCache();
  invalidateJobsCache();
  invalidateMeCache();
  invalidateSettingsCache();
  invalidateApplicationsCache();
  invalidateCoverLettersCache();
  invalidateUsageLimitsCache();
  invalidateKey(EXTRA_STORAGE_KEYS.interviewChat);
  for (const key of Array.from(memoryCache.keys())) {
    if (key.startsWith(RESUME_DETAIL_PREFIX)) {
      memoryCache.delete(key);
    }
  }
  if (typeof window !== "undefined") {
    try {
      for (let i = window.sessionStorage.length - 1; i >= 0; i -= 1) {
        const k = window.sessionStorage.key(i);
        if (k && k.startsWith(RESUME_DETAIL_PREFIX)) {
          window.sessionStorage.removeItem(k);
        }
      }
    } catch {
      // Ignore sessionStorage errors
    }
  }
}

export function getCachedResumesListTimed<T = unknown>(): TimedCacheEnvelope<T[]> | null {
  return readTimedCache<T[]>(RESUMES_STORAGE_KEY);
}

export function invalidateResumesCache(): void {
  invalidateKey(RESUMES_STORAGE_KEY);
}

export async function fetchResumesCached<T = unknown>(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<T[]> {
  return fetchTimedResource<T[]>(
    RESUMES_STORAGE_KEY,
    async () => {
      const res = await fetchWithTimeout("/api/v1/resumes", { cache: "no-store" }, 20_000);
      if (!res.ok) throw new Error("Failed to load resumes");
      const json = await res.json();
      const list = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : json?.items || [];
      return list as T[];
    },
    options,
  );
}

export function getCachedJobsSummary<T = unknown>(): T[] | null {
  return readTimedCache<T[]>(EXTRA_STORAGE_KEYS.jobsSummary)?.data ?? null;
}

export function invalidateJobsCache(): void {
  invalidateKey(EXTRA_STORAGE_KEYS.jobsSummary);
}

export async function fetchJobsSummaryCached<T = unknown>(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<T[]> {
  return fetchTimedResource<T[]>(
    EXTRA_STORAGE_KEYS.jobsSummary,
    async () => {
      const res = await fetchWithTimeout("/api/v1/jobs?view=summary", { cache: "no-store" }, 20_000);
      if (!res.ok) throw new Error("Failed to load jobs");
      const json = await res.json();
      const list = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
      return list as T[];
    },
    options,
  );
}

export function getCachedMeProfile<T = unknown>(): T | null {
  return readTimedCache<T>(EXTRA_STORAGE_KEYS.meProfile)?.data ?? null;
}

export function setCachedMeProfile<T = unknown>(data: T): void {
  writeTimedCache(EXTRA_STORAGE_KEYS.meProfile, data);
}

export function invalidateMeCache(): void {
  invalidateKey(EXTRA_STORAGE_KEYS.meProfile);
}

export async function fetchMeCached<T = unknown>(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<T> {
  return fetchTimedResource<T>(
    EXTRA_STORAGE_KEYS.meProfile,
    async () => {
      const res = await fetchWithTimeout("/api/v1/me", { cache: "no-store" }, 15_000);
      if (!res.ok) throw new Error("Failed to load profile");
      return (await res.json()) as T;
    },
    options,
  );
}

export function getCachedWorkspaceSettings<T = unknown>(): T | null {
  return readTimedCache<T>(EXTRA_STORAGE_KEYS.settings)?.data ?? null;
}

export function setCachedWorkspaceSettings<T = unknown>(data: T): void {
  writeTimedCache(EXTRA_STORAGE_KEYS.settings, data);
}

export function invalidateSettingsCache(): void {
  invalidateKey(EXTRA_STORAGE_KEYS.settings);
}

export async function fetchSettingsCached<T = unknown>(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<T> {
  return fetchTimedResource<T>(
    EXTRA_STORAGE_KEYS.settings,
    async () => {
      const res = await fetchWithTimeout("/api/v1/settings", { cache: "no-store" }, 15_000);
      if (!res.ok) throw new Error("Failed to load settings");
      return (await res.json()) as T;
    },
    options,
  );
}

export function getCachedApplications<T = unknown>(): T[] | null {
  return readTimedCache<T[]>(EXTRA_STORAGE_KEYS.applications)?.data ?? null;
}

export function invalidateApplicationsCache(): void {
  invalidateKey(EXTRA_STORAGE_KEYS.applications);
}

export async function fetchApplicationsCached<T = unknown>(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<T[]> {
  return fetchTimedResource<T[]>(
    EXTRA_STORAGE_KEYS.applications,
    async () => {
      const res = await fetchWithTimeout("/api/v1/applications", { cache: "no-store" }, 20_000);
      if (!res.ok) throw new Error("Failed to load applications");
      const json = await res.json();
      const list = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
      return list as T[];
    },
    options,
  );
}

export function getCachedCoverLetters<T = unknown>(): T[] | null {
  return readTimedCache<T[]>(EXTRA_STORAGE_KEYS.coverLetters)?.data ?? null;
}

export function invalidateCoverLettersCache(): void {
  invalidateKey(EXTRA_STORAGE_KEYS.coverLetters);
}

export async function fetchCoverLettersCached<T = unknown>(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<T[]> {
  return fetchTimedResource<T[]>(
    EXTRA_STORAGE_KEYS.coverLetters,
    async () => {
      const res = await fetchWithTimeout("/api/v1/cover-letters", { cache: "no-store" }, 20_000);
      if (!res.ok) throw new Error("Failed to load cover letters");
      const json = await res.json();
      const list = Array.isArray(json) ? json : Array.isArray(json?.data) ? json.data : [];
      return list as T[];
    },
    options,
  );
}

export function getCachedUsageLimits<T = unknown>(): T | null {
  return readTimedCache<T>(EXTRA_STORAGE_KEYS.usageLimits)?.data ?? null;
}

export function invalidateUsageLimitsCache(): void {
  invalidateKey(EXTRA_STORAGE_KEYS.usageLimits);
}

export async function fetchUsageLimitsCached<T = unknown>(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<T> {
  return fetchTimedResource<T>(
    EXTRA_STORAGE_KEYS.usageLimits,
    async () => {
      const res = await fetchWithTimeout("/api/v1/usage/limits", { cache: "no-store" }, 15_000);
      if (!res.ok) throw new Error("Failed to load usage limits");
      return (await res.json()) as T;
    },
    options,
  );
}

export function getCachedResumeDetail<T = unknown>(resumeId: string): T | null {
  if (!resumeId) return null;
  return readTimedCache<T>(`${RESUME_DETAIL_PREFIX}${resumeId}`)?.data ?? null;
}

export function seedResumeDetailCache<T = unknown>(resumeId: string, data: T): void {
  if (!resumeId) return;
  writeTimedCache(`${RESUME_DETAIL_PREFIX}${resumeId}`, data);
}

export function invalidateResumeDetailCache(resumeId?: string): void {
  if (!resumeId) return;
  invalidateKey(`${RESUME_DETAIL_PREFIX}${resumeId}`);
}

export async function fetchResumeDetailCached<T = unknown>(
  resumeId: string,
  options?: { forceRefresh?: boolean; includeEditor?: boolean; signal?: AbortSignal }
): Promise<T> {
  const storageKey = `${RESUME_DETAIL_PREFIX}${resumeId}`;
  return fetchTimedResource<T>(
    storageKey,
    async () => {
      const suffix = options?.includeEditor !== false ? "?include=editor" : "";
      const res = await fetchWithTimeout(`/api/v1/resumes/${resumeId}${suffix}`, { cache: "no-store" }, 20_000);
      if (!res.ok) throw new Error("Failed to load resume");
      const json = await res.json();
      return (json.data || json) as T;
    },
    options,
  );
}

export function getCachedInterviewChat<T = unknown>(): T | null {
  return readTimedCache<T>(EXTRA_STORAGE_KEYS.interviewChat)?.data ?? null;
}

export function invalidateInterviewChatCache(): void {
  invalidateKey(EXTRA_STORAGE_KEYS.interviewChat);
}

export async function fetchInterviewChatCached<T = unknown>(options?: {
  forceRefresh?: boolean;
  signal?: AbortSignal;
}): Promise<T> {
  return fetchTimedResource<T>(
    EXTRA_STORAGE_KEYS.interviewChat,
    async () => {
      const res = await fetchWithTimeout("/api/v1/interview-chat", { cache: "no-store" }, 20_000);
      if (!res.ok) throw new Error("Failed to load skills interview chat");
      const json = await res.json();
      return (json?.data || json) as T;
    },
    options,
  );
}

export interface AddVaultSkillInput {
  skill: string;
  vaultGroup: string;
}

/**
 * Adds one or more user-confirmed skills into matching Career Vault `skill_group` entries,
 * creating the category entry if needed, then refreshes the local Vault cache.
 */
export async function addSkillsToVault(
  items: AddVaultSkillInput[],
  existingEntries?: Array<{
    id: string;
    entryType: string;
    title: string;
    bullets?: Array<{ text: string }>;
  }>,
): Promise<BankEntry[]> {
  if (items.length === 0) {
    return (await fetchBankEntriesCached()).items;
  }

  const baseEntries = existingEntries ?? (await fetchBankEntriesCached()).items;
  const grouped = new Map<string, { title: string; skills: string[] }>();

  for (const item of items) {
    const cleanSkill = item.skill.trim();
    const cleanGroup = item.vaultGroup.trim() || "Core Skills";
    if (!cleanSkill) continue;
    const key = cleanGroup.toLowerCase();
    const bucket = grouped.get(key) ?? { title: cleanGroup, skills: [] };
    if (!bucket.skills.some((s) => s.toLowerCase() === cleanSkill.toLowerCase())) {
      bucket.skills.push(cleanSkill);
    }
    grouped.set(key, bucket);
  }

  for (const [key, bucket] of grouped.entries()) {
    const existingGroup = baseEntries.find(
      (e) => e.entryType === "skill_group" && e.title.trim().toLowerCase() === key,
    );

    const existingTokens = new Set<string>();
    if (existingGroup?.bullets) {
      for (const b of existingGroup.bullets) {
        const text = (b.text || "").trim();
        const colonIdx = text.indexOf(":");
        const rawBody = colonIdx > 0 && colonIdx < 28 ? text.slice(colonIdx + 1) : text;
        for (const tok of rawBody.split(/[,•|\n;]+/)) {
          const norm = tok.trim().toLowerCase();
          if (norm) existingTokens.add(norm);
        }
      }
    }

    const toInsert = bucket.skills.filter((s) => !existingTokens.has(s.toLowerCase()));
    if (toInsert.length === 0) continue;

    const bulletText = toInsert.join(", ");
    if (existingGroup) {
      const res = await fetchWithTimeout(
        `/api/v1/bank/entries/${existingGroup.id}/bullets`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            text: bulletText,
            visibility: "resume",
            verificationStatus: "user_verified",
            usagePolicy: "eligible",
            sortOrder: existingGroup.bullets?.length ?? 0,
          }),
        },
        15_000,
      );
      if (!res.ok) {
        throw new Error(`Could not add ${toInsert[0]} to ${bucket.title}`);
      }
    } else {
      const res = await fetchWithTimeout(
        "/api/v1/bank/entries",
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            entryType: "skill_group",
            title: bucket.title,
            visibility: "resume",
            verificationStatus: "user_verified",
            bullets: [
              {
                text: bulletText,
                visibility: "resume",
                verificationStatus: "user_verified",
                usagePolicy: "eligible",
                sortOrder: 0,
              },
            ],
          }),
        },
        15_000,
      );
      if (!res.ok) {
        throw new Error(`Could not create skill group ${bucket.title}`);
      }
    }
  }

  invalidateVaultCache();
  const refreshed = await fetchBankEntriesCached({ forceRefresh: true });
  return refreshed.items;
}
