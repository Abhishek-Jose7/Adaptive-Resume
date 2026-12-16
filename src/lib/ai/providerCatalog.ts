export type AiProviderId =
  | "anthropic"
  | "openai"
  | "gemini"
  | "groq"
  | "openrouter"
  | "deepseek"
  | "mistral"
  | "xai"
  | "together"
  | "openai_compatible";

export interface ProviderCatalogEntry {
  id: AiProviderId;
  label: string;
  shortLabel: string;
  defaultModel: string;
  defaultBaseUrl?: string;
  keyPlaceholder: string;
  supportsCustomModel: boolean;
  supportsCustomBaseUrl: boolean;
  requiresBaseUrl: boolean;
  helperText: string;
}

export const AI_PROVIDER_CATALOG: ProviderCatalogEntry[] = [
  {
    id: "anthropic",
    label: "Anthropic (Claude)",
    shortLabel: "Claude",
    defaultModel: "claude-sonnet-4-20250514",
    keyPlaceholder: "sk-ant-api03-...",
    supportsCustomModel: true,
    supportsCustomBaseUrl: false,
    requiresBaseUrl: false,
    helperText: "Supports Claude Sonnet 4, Claude 3.7 Sonnet, and Claude 3.5 Haiku.",
  },
  {
    id: "openai",
    label: "OpenAI (ChatGPT / GPT)",
    shortLabel: "OpenAI",
    defaultModel: "gpt-4o-mini",
    defaultBaseUrl: "https://api.openai.com/v1",
    keyPlaceholder: "sk-proj-...",
    supportsCustomModel: true,
    supportsCustomBaseUrl: false,
    requiresBaseUrl: false,
    helperText: "Supports GPT-4o, GPT-4o mini, GPT-4.1, and reasoning models.",
  },
  {
    id: "gemini",
    label: "Google Gemini",
    shortLabel: "Gemini",
    defaultModel: "gemini-2.0-flash",
    keyPlaceholder: "AIzaSy...",
    supportsCustomModel: true,
    supportsCustomBaseUrl: false,
    requiresBaseUrl: false,
    helperText: "Supports Gemini 2.0 Flash, Gemini 2.5 Flash, and Gemini 2.5 Pro.",
  },
  {
    id: "groq",
    label: "Groq",
    shortLabel: "Groq",
    defaultModel: "llama-3.3-70b-versatile",
    keyPlaceholder: "gsk_...",
    supportsCustomModel: true,
    supportsCustomBaseUrl: false,
    requiresBaseUrl: false,
    helperText: "Ultra-fast inference for Llama 3.3, Qwen, and Mixtral models.",
  },
  {
    id: "openrouter",
    label: "OpenRouter",
    shortLabel: "OpenRouter",
    defaultModel: "openai/gpt-4o-mini",
    keyPlaceholder: "sk-or-v1-...",
    supportsCustomModel: true,
    supportsCustomBaseUrl: false,
    requiresBaseUrl: false,
    helperText: "Access Claude, GPT, Gemini, DeepSeek, and free models through one key.",
  },
  {
    id: "deepseek",
    label: "DeepSeek",
    shortLabel: "DeepSeek",
    defaultModel: "deepseek-chat",
    defaultBaseUrl: "https://api.deepseek.com/v1",
    keyPlaceholder: "sk-...",
    supportsCustomModel: true,
    supportsCustomBaseUrl: false,
    requiresBaseUrl: false,
    helperText: "Supports DeepSeek V3 (deepseek-chat) and DeepSeek R1.",
  },
  {
    id: "mistral",
    label: "Mistral AI",
    shortLabel: "Mistral",
    defaultModel: "mistral-small-latest",
    defaultBaseUrl: "https://api.mistral.ai/v1",
    keyPlaceholder: "Paste Mistral API key",
    supportsCustomModel: true,
    supportsCustomBaseUrl: false,
    requiresBaseUrl: false,
    helperText: "Supports Mistral Small, Mistral Medium, and Mistral Large.",
  },
  {
    id: "xai",
    label: "xAI (Grok)",
    shortLabel: "xAI Grok",
    defaultModel: "grok-3-mini",
    defaultBaseUrl: "https://api.x.ai/v1",
    keyPlaceholder: "xai-...",
    supportsCustomModel: true,
    supportsCustomBaseUrl: false,
    requiresBaseUrl: false,
    helperText: "Supports Grok 3, Grok 3 Mini, and Grok 2 models.",
  },
  {
    id: "together",
    label: "Together AI",
    shortLabel: "Together AI",
    defaultModel: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
    defaultBaseUrl: "https://api.together.xyz/v1",
    keyPlaceholder: "Paste Together API key",
    supportsCustomModel: true,
    supportsCustomBaseUrl: false,
    requiresBaseUrl: false,
    helperText: "Run open-weights Llama, Qwen, and Mixtral models.",
  },
  {
    id: "openai_compatible",
    label: "Other OpenAI-Compatible API",
    shortLabel: "Custom API",
    defaultModel: "gpt-4o-mini",
    defaultBaseUrl: "",
    keyPlaceholder: "Paste API key or bearer token",
    supportsCustomModel: true,
    supportsCustomBaseUrl: true,
    requiresBaseUrl: true,
    helperText: "Works with Fireworks, Perplexity, Azure OpenAI, LiteLLM, vLLM, or any /v1/chat/completions endpoint.",
  },
];

export const AI_PROVIDER_MAP: Record<string, ProviderCatalogEntry> = Object.fromEntries(
  AI_PROVIDER_CATALOG.map((entry) => [entry.id, entry])
);

export function getProviderCatalogEntry(providerId: string): ProviderCatalogEntry | undefined {
  return AI_PROVIDER_MAP[providerId.toLowerCase().trim()];
}

export interface DecodedByokPayload {
  apiKey: string;
  baseUrl?: string;
  model?: string;
}

const BYOK_ENVELOPE_MARKER = "__arByok";

/**
 * Packs API key + optional custom baseUrl/model cleanly for encrypted single-column storage
 * while staying 100% backward-compatible with legacy plaintext API keys.
 */
export function serializeByokPayload(input: {
  apiKey: string;
  baseUrl?: string | null;
  model?: string | null;
}): string {
  const apiKey = input.apiKey.trim();
  const baseUrl = input.baseUrl?.trim() || "";
  const model = input.model?.trim() || "";

  if (!baseUrl && !model) {
    return apiKey;
  }

  return JSON.stringify({
    [BYOK_ENVELOPE_MARKER]: 1,
    apiKey,
    ...(baseUrl ? { baseUrl } : {}),
    ...(model ? { model } : {}),
  });
}

/**
 * Extracts raw API key and optional baseUrl/model from decrypted storage text.
 */
export function deserializeByokPayload(rawDecrypted?: string | null): DecodedByokPayload {
  const trimmed = (rawDecrypted || "").trim();
  if (!trimmed) return { apiKey: "" };

  if (trimmed.startsWith("{") && trimmed.includes(BYOK_ENVELOPE_MARKER)) {
    try {
      const parsed = JSON.parse(trimmed) as Record<string, unknown>;
      if (typeof parsed.apiKey === "string") {
        return {
          apiKey: parsed.apiKey.trim(),
          baseUrl: typeof parsed.baseUrl === "string" && parsed.baseUrl.trim() ? parsed.baseUrl.trim() : undefined,
          model: typeof parsed.model === "string" && parsed.model.trim() ? parsed.model.trim() : undefined,
        };
      }
    } catch {
      // Treat as raw key fallback
    }
  }

  return { apiKey: trimmed };
}
