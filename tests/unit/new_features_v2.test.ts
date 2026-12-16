import { describe, expect, it } from "vitest";
import {
  AI_PROVIDER_CATALOG,
  deserializeByokPayload,
  getProviderCatalogEntry,
  serializeByokPayload,
} from "@/lib/ai/providerCatalog";
import { ProviderFactory } from "@/lib/ai/providerFactory";
import {
  parseSkillTokensInput,
  suggestRelatedSkillsFromExisting,
} from "@/lib/services/vaultSuggestionService";
import manifest from "@/app/manifest";
import type { BankEntry } from "@/types/bank";

describe("Multi-Provider BYOK Support (Claude, OpenAI, Custom & Built-in)", () => {
  it("exposes Anthropic (Claude), OpenAI, Gemini, Groq, OpenRouter, DeepSeek, Mistral, xAI, Together, and Custom endpoints", () => {
    const ids = AI_PROVIDER_CATALOG.map((p) => p.id);
    expect(ids).toContain("anthropic");
    expect(ids).toContain("openai");
    expect(ids).toContain("gemini");
    expect(ids).toContain("groq");
    expect(ids).toContain("openrouter");
    expect(ids).toContain("deepseek");
    expect(ids).toContain("mistral");
    expect(ids).toContain("xai");
    expect(ids).toContain("together");
    expect(ids).toContain("openai_compatible");

    expect(getProviderCatalogEntry("anthropic")?.label).toContain("Claude");
    expect(getProviderCatalogEntry("openai_compatible")?.requiresBaseUrl).toBe(true);
  });

  it("serializes and deserializes BYOK keys with optional custom model and base URL cleanly", () => {
    expect(serializeByokPayload({ apiKey: "sk-ant-plain" })).toBe("sk-ant-plain");
    expect(deserializeByokPayload("sk-ant-plain")).toEqual({ apiKey: "sk-ant-plain" });

    const packed = serializeByokPayload({
      apiKey: "sk-custom-1234",
      baseUrl: "https://api.example.com/v1",
      model: "claude-sonnet-4-20250514",
    });
    expect(packed).toContain("__arByok");
    expect(deserializeByokPayload(packed)).toEqual({
      apiKey: "sk-custom-1234",
      baseUrl: "https://api.example.com/v1",
      model: "claude-sonnet-4-20250514",
    });
  });

  it("instantiates working adapters for Anthropic Claude, OpenAI, DeepSeek, Mistral, xAI, Together, and Custom URLs", () => {
    const claude = ProviderFactory.getProvider("anthropic", "sk-ant-test-key");
    expect(claude.name).toBe("anthropic");

    const openai = ProviderFactory.getProvider("openai", "sk-openai-test-key");
    expect(openai.name).toBe("openai");

    const customPayload = serializeByokPayload({
      apiKey: "custom-key",
      baseUrl: "https://api.perplexity.ai",
      model: "sonar-pro",
    });
    const custom = ProviderFactory.getProvider("openai_compatible", customPayload);
    expect(custom.name).toBe("openai_compatible");

    expect(ProviderFactory.getProvider("deepseek", "sk-ds").name).toBe("deepseek");
    expect(ProviderFactory.getProvider("mistral", "sk-ms").name).toBe("mistral");
    expect(ProviderFactory.getProvider("xai", "xai-key").name).toBe("xai");
    expect(ProviderFactory.getProvider("together", "tok-key").name).toBe("together");
  });
});

describe("Multi-Skill Input Parsing & Complementary Suggestions", () => {
  it("parses comma, newline, bullet, and semicolon lists into deduplicated individual skills", () => {
    const parsed = parseSkillTokensInput("React, TypeScript\n- Tailwind CSS; react; PostgreSQL", [
      "PostgreSQL",
      "Docker",
    ]);
    expect(parsed.tokensToAdd).toEqual(["React", "TypeScript", "Tailwind CSS"]);
    expect(parsed.duplicateCount).toBe(2);
  });

  it("suggests complementary skills across technical and non-technical domains from existing Vault skills", () => {
    const entries: BankEntry[] = [
      {
        id: "ent_sg_1",
        userId: "u1",
        entryType: "skill_group",
        title: "Frontend Stack",
        isCurrent: false,
        visibility: "resume",
        verificationStatus: "user_verified",
        sortOrder: 0,
        rowVersion: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        bullets: [
          {
            id: "b1",
            userId: "u1",
            entryId: "ent_sg_1",
            text: "React",
            normalizedText: "react",
            visibility: "resume",
            verificationStatus: "user_verified",
            usagePolicy: "eligible",
            sortOrder: 0,
            rowVersion: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
      {
        id: "ent_sg_2",
        userId: "u1",
        entryType: "skill_group",
        title: "Analytics & Finance",
        isCurrent: false,
        visibility: "resume",
        verificationStatus: "user_verified",
        sortOrder: 1,
        rowVersion: 1,
        createdAt: "2026-01-01T00:00:00.000Z",
        updatedAt: "2026-01-01T00:00:00.000Z",
        bullets: [
          {
            id: "b2",
            userId: "u1",
            entryId: "ent_sg_2",
            text: "Excel",
            normalizedText: "excel",
            visibility: "resume",
            verificationStatus: "user_verified",
            usagePolicy: "eligible",
            sortOrder: 0,
            rowVersion: 1,
            createdAt: "2026-01-01T00:00:00.000Z",
            updatedAt: "2026-01-01T00:00:00.000Z",
          },
        ],
      },
    ];

    const suggested = suggestRelatedSkillsFromExisting({
      existingEntries: entries,
      draftText: "TypeScript, ",
    });

    expect(suggested).not.toContain("React");
    expect(suggested).not.toContain("TypeScript");
    expect(suggested).toContain("Next.js");
    expect(suggested).toContain("Financial Modeling");
  });
});

describe("PWA Manifest Specification", () => {
  it("generates a valid installable PWA manifest with standalone display and 192/512 PNG icons", () => {
    const m = manifest();
    expect(m.name).toBe("Adaptive Resume");
    expect(m.display).toBe("standalone");
    expect(m.start_url).toBe("/");
    const iconSizes = (m.icons || []).map((i) => i.sizes);
    expect(iconSizes).toContain("192x192");
    expect(iconSizes).toContain("512x512");
  });
});
