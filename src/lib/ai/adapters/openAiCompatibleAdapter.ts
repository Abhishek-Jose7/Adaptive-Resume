import { LlmProvider, StructuredLlmInput, TokenUsage } from "../providerInterface";
import { GroqAdapter } from "./groqAdapter";

export interface OpenAiCompatibleOptions {
  providerId?: string;
  apiKey: string;
  baseUrl?: string;
  model?: string;
  extraHeaders?: Record<string, string>;
}

const DEFAULT_BASE_URLS: Record<string, string> = {
  openai: "https://api.openai.com/v1",
  deepseek: "https://api.deepseek.com/v1",
  mistral: "https://api.mistral.ai/v1",
  xai: "https://api.x.ai/v1",
  together: "https://api.together.xyz/v1",
  openai_compatible: "https://api.openai.com/v1",
};

const DEFAULT_MODELS: Record<string, string> = {
  openai: "gpt-4o-mini",
  deepseek: "deepseek-chat",
  mistral: "mistral-small-latest",
  xai: "grok-3-mini",
  together: "meta-llama/Llama-3.3-70B-Instruct-Turbo",
  openai_compatible: "gpt-4o-mini",
};

function resolveEndpointUrl(rawBaseUrl: string): string {
  const clean = rawBaseUrl.trim().replace(/\/+$/, "");
  if (clean.endsWith("/chat/completions")) {
    return clean;
  }
  return `${clean}/chat/completions`;
}

/**
 * Unified OpenAI Chat Completions Adapter
 * Powers OpenAI, DeepSeek, Mistral, xAI Grok, Together AI, and arbitrary OpenAI-compatible endpoints.
 */
export class OpenAiCompatibleAdapter implements LlmProvider {
  name: string;
  private apiKey: string;
  private baseUrl: string;
  private model: string;
  private extraHeaders: Record<string, string>;

  constructor(options: OpenAiCompatibleOptions) {
    const providerKey = (options.providerId || "openai_compatible").toLowerCase().trim();
    this.name = providerKey;
    this.apiKey = (options.apiKey || "").trim();
    this.baseUrl = (
      options.baseUrl?.trim() ||
      DEFAULT_BASE_URLS[providerKey] ||
      "https://api.openai.com/v1"
    ).trim();
    this.model = (
      options.model?.trim() ||
      DEFAULT_MODELS[providerKey] ||
      "gpt-4o-mini"
    ).trim();
    this.extraHeaders = options.extraHeaders || {};
  }

  async generateStructured<T>(
    input: StructuredLlmInput<T>
  ): Promise<{ data: T; model: string; usage?: TokenUsage }> {
    if (!this.apiKey) {
      throw new Error(`API key is required for ${this.name}.`);
    }

    const endpoint = resolveEndpointUrl(this.baseUrl);
    const systemMessage = `${input.systemPrompt}\n\nIMPORTANT: Return ONLY a valid raw JSON object adhering to the schema. No markdown fences or prose.`;
    const userContent = `Task: ${input.task}\n\nSchema:\n${JSON.stringify(input.schema)}\n\nPayload:\n${JSON.stringify(input.userPayload, null, 2)}`;

    const runCall = async (useJsonFormat: boolean) => {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30_000);
      try {
        const bodyPayload: Record<string, unknown> = {
          model: this.model,
          messages: [
            { role: "system", content: systemMessage },
            { role: "user", content: userContent },
          ],
          temperature: input.temperature ?? 0.2,
          max_tokens: input.maxOutputTokens ?? 2048,
        };
        if (useJsonFormat) {
          bodyPayload.response_format = { type: "json_object" };
        }

        const res = await fetch(endpoint, {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            Authorization: `Bearer ${this.apiKey}`,
            ...this.extraHeaders,
          },
          body: JSON.stringify(bodyPayload),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);
        return res;
      } catch (err) {
        clearTimeout(timeoutId);
        throw err;
      }
    };

    let useJsonFormat = true;
    let attempts = 0;
    const maxAttempts = 2;
    let delay = 1000;

    while (attempts < maxAttempts) {
      attempts++;
      const res = await runCall(useJsonFormat);

      if (res.status === 400 && useJsonFormat && attempts < maxAttempts) {
        // Some OpenAI-compatible proxies/models reject response_format: json_object
        useJsonFormat = false;
        continue;
      }

      if (res.status === 429 && attempts < maxAttempts) {
        await new Promise((r) => setTimeout(r, delay));
        delay *= 2;
        continue;
      }

      if (!res.ok) {
        const errText = await res.text().catch(() => "");
        throw new Error(`${this.name} API Error (${res.status}): ${errText.slice(0, 240)}`);
      }

      const json = (await res.json()) as {
        model?: string;
        choices?: Array<{ message?: { content?: string } }>;
        usage?: { prompt_tokens?: number; completion_tokens?: number; total_tokens?: number };
      };

      const rawText = json.choices?.[0]?.message?.content?.trim();
      if (!rawText) {
        throw new Error(`Empty response returned by ${this.name}.`);
      }

      const parsedData = GroqAdapter.cleanAndParseJson<T>(rawText);
      const promptTokens = json.usage?.prompt_tokens || 0;
      const completionTokens = json.usage?.completion_tokens || 0;
      const totalTokens = json.usage?.total_tokens || promptTokens + completionTokens;

      return {
        data: parsedData,
        model: json.model || this.model,
        usage: {
          promptTokens,
          completionTokens,
          totalTokens,
        },
      };
    }

    throw new Error(`${this.name} adapter failed to return valid JSON.`);
  }
}
