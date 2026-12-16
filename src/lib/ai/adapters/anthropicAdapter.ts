import { LlmProvider, StructuredLlmInput, TokenUsage } from "../providerInterface";
import { GroqAdapter } from "./groqAdapter";

/**
 * Anthropic Claude Provider Adapter (Messages API v1)
 * Supports BYOK keys for Claude Sonnet, Opus, and Haiku models.
 */
export class AnthropicAdapter implements LlmProvider {
  name = "anthropic";
  private apiKey: string;
  private model: string;

  constructor(apiKey?: string, model?: string) {
    this.apiKey = (apiKey || process.env.ANTHROPIC_API_KEY || "").trim();
    this.model = (model || process.env.ANTHROPIC_MODEL || "claude-sonnet-4-20250514").trim();
  }

  async generateStructured<T>(
    input: StructuredLlmInput<T>
  ): Promise<{ data: T; model: string; usage?: TokenUsage }> {
    if (!this.apiKey) {
      throw new Error("ANTHROPIC_API_KEY is not configured.");
    }

    const endpoint = "https://api.anthropic.com/v1/messages";
    const systemPrompt = `${input.systemPrompt}\n\nIMPORTANT: Return ONLY a valid raw JSON object matching the requested schema. Do not wrap in markdown or add prose.`;

    const contentBlocks: Array<Record<string, unknown>> = [];
    if (input.images && input.images.length > 0) {
      for (const img of input.images) {
        contentBlocks.push({
          type: "image",
          source: {
            type: "base64",
            media_type: img.mimeType || "image/png",
            data: img.base64Data,
          },
        });
      }
    }
    contentBlocks.push({
      type: "text",
      text: `Task: ${input.task}\n\nSchema Reference:\n${JSON.stringify(input.schema)}\n\nInput Payload:\n${JSON.stringify(input.userPayload, null, 2)}`,
    });

    const body = {
      model: this.model,
      max_tokens: input.maxOutputTokens ?? 2048,
      temperature: Math.min(1, Math.max(0, input.temperature ?? 0.2)),
      system: systemPrompt,
      messages: [
        {
          role: "user",
          content: contentBlocks,
        },
      ],
    };

    let attempts = 0;
    const maxAttempts = 2;
    let delay = 1000;

    while (attempts < maxAttempts) {
      attempts++;
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 30_000);
      try {
        const response = await fetch(endpoint, {
          method: "POST",
          headers: {
            "x-api-key": this.apiKey,
            "anthropic-version": "2023-06-01",
            "content-type": "application/json",
          },
          body: JSON.stringify(body),
          signal: controller.signal,
        });
        clearTimeout(timeoutId);

        if (response.status === 429 && attempts < maxAttempts) {
          const retryAfter = response.headers.get("retry-after");
          const waitTime = retryAfter ? parseInt(retryAfter, 10) * 1000 : delay;
          await new Promise((res) => setTimeout(res, Math.min(waitTime, 5000)));
          delay *= 2;
          continue;
        }

        if (!response.ok) {
          const errText = await response.text().catch(() => "");
          throw new Error(`Anthropic API Error (${response.status}): ${errText.slice(0, 240)}`);
        }

        const result = (await response.json()) as {
          content?: Array<{ type?: string; text?: string }>;
          model?: string;
          usage?: { input_tokens?: number; output_tokens?: number };
        };

        const rawText = (result.content || [])
          .filter((b) => b.type === "text" && typeof b.text === "string")
          .map((b) => b.text)
          .join("\n")
          .trim();

        if (!rawText) {
          throw new Error("Empty response returned by Anthropic Claude.");
        }

        const parsedData = GroqAdapter.cleanAndParseJson<T>(rawText);
        const promptTokens = result.usage?.input_tokens || 0;
        const completionTokens = result.usage?.output_tokens || 0;

        return {
          data: parsedData,
          model: result.model || this.model,
          usage: {
            promptTokens,
            completionTokens,
            totalTokens: promptTokens + completionTokens,
          },
        };
      } catch (err) {
        clearTimeout(timeoutId);
        if (attempts >= maxAttempts) throw err;
        await new Promise((res) => setTimeout(res, delay));
        delay *= 2;
      }
    }

    throw new Error("Anthropic adapter failed to generate structured output.");
  }
}
