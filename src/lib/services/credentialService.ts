import { db } from "../db/client";
import { providerCredentials, auditEvents } from "../db/schema";
import { eq, and, asc, desc, gt, ne } from "drizzle-orm";
import { EncryptionService } from "../crypto/encryption";
import { ProviderFactory } from "../ai/providerFactory";
import type { LlmProvider } from "../ai/providerInterface";
import {
  deserializeByokPayload,
  getProviderCatalogEntry,
  serializeByokPayload,
} from "../ai/providerCatalog";

export interface StoredCredentialSummary {
  id: string;
  provider: string;
  last4: string;
  isValid: boolean;
  lastTestedAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
}

function validateOptionalBaseUrl(raw?: string | null): string | undefined {
  if (!raw || !raw.trim()) return undefined;
  let parsed: URL;
  try {
    parsed = new URL(raw.trim());
  } catch {
    throw new Error("Custom Base URL must be a valid https:// URL.");
  }
  if (parsed.protocol !== "https:" && parsed.protocol !== "http:") {
    throw new Error("Base URL must start with https:// or http://.");
  }
  const host = parsed.hostname.toLowerCase();
  if (host === "169.254.169.254" || host.startsWith("169.254.")) {
    throw new Error("Metadata IP addresses are blocked for security.");
  }
  return parsed.toString().replace(/\/+$/, "");
}

export class CredentialService {
  /**
   * Lists all provider credentials for user (never returning plain keys)
   */
  static async listCredentials(userId: string): Promise<StoredCredentialSummary[]> {
    const creds = await db
      .select({
        id: providerCredentials.id,
        provider: providerCredentials.provider,
        last4: providerCredentials.last4,
        isValid: providerCredentials.isValid,
        lastTestedAt: providerCredentials.lastTestedAt,
        createdAt: providerCredentials.createdAt,
        updatedAt: providerCredentials.updatedAt,
      })
      .from(providerCredentials)
      .where(eq(providerCredentials.userId, userId))
      .limit(50);

    return creds;
  }

  /**
   * Stores an encrypted BYOK API key with unique AES-256-GCM nonce
   * PRD Section 7.5 & 11.2
   */
  static async storeCredential(
    userId: string,
    provider: string,
    apiKey: string,
    options?: { baseUrl?: string; model?: string }
  ) {
    const cleanProvider = provider.trim().toLowerCase();
    const catalog = getProviderCatalogEntry(cleanProvider);
    if (!catalog) {
      throw new Error(`Unsupported provider "${provider}".`);
    }

    const trimmedKey = apiKey.trim();
    if (!trimmedKey) throw new Error("API key cannot be empty");

    const baseUrl = validateOptionalBaseUrl(options?.baseUrl);
    if (catalog.requiresBaseUrl && !baseUrl) {
      throw new Error("Base URL is required for custom OpenAI-compatible providers.");
    }
    const model = options?.model?.trim() || undefined;

    const last4 = trimmedKey.slice(-4);
    const payloadString = serializeByokPayload({
      apiKey: trimmedKey,
      baseUrl,
      model,
    });
    const { ciphertext, nonce, keyVersion } = EncryptionService.encrypt(payloadString);

    const id = `cred_${crypto.randomUUID()}`;
    const now = new Date();

    // Upsert on (userId, provider)
    const [stored] = await db
      .insert(providerCredentials)
      .values({
        id,
        userId,
        provider: cleanProvider,
        encryptedApiKey: ciphertext,
        keyNonce: nonce,
        keyVersion,
        last4,
        isValid: true,
        lastTestedAt: now,
        updatedAt: now,
      })
      .onConflictDoUpdate({
        target: [providerCredentials.userId, providerCredentials.provider],
        set: {
          encryptedApiKey: ciphertext,
          keyNonce: nonce,
          keyVersion,
          last4,
          isValid: true,
          lastTestedAt: now,
          updatedAt: now,
        },
      })
      .returning({
        id: providerCredentials.id,
        provider: providerCredentials.provider,
        last4: providerCredentials.last4,
        isValid: providerCredentials.isValid,
        lastTestedAt: providerCredentials.lastTestedAt,
      });

    // Record audit event
    await db.insert(auditEvents).values({
      id: `audit_${crypto.randomUUID()}`,
      userId,
      action: "byok_added",
      resourceType: "provider_credential",
      resourceId: stored.id,
      metadataJson: { provider: cleanProvider, last4, keyVersion, hasCustomModel: Boolean(model) },
    });

    return stored;
  }

  /**
   * Decrypts and retrieves stored API key payload for server-side AI execution
   */
  static async getDecryptedKey(userId: string, provider: string): Promise<string | null> {
    const creds = await db
      .select({
        encryptedApiKey: providerCredentials.encryptedApiKey,
        keyNonce: providerCredentials.keyNonce,
        keyVersion: providerCredentials.keyVersion,
      })
      .from(providerCredentials)
      .where(and(eq(providerCredentials.userId, userId), eq(providerCredentials.provider, provider)))
      .limit(1);

    if (creds.length === 0) return null;

    const cred = creds[0];
    return EncryptionService.decrypt({
      ciphertext: cred.encryptedApiKey,
      nonce: cred.keyNonce,
      keyVersion: cred.keyVersion,
    });
  }

  /**
   * Resolves a user's active BYOK provider (e.g. Claude, OpenAI, Gemini, DeepSeek, Custom)
   * or falls back seamlessly to platform defaults.
   */
  static async resolveUserPreferredProvider(
    userId: string,
    role: "parser" | "reasoning" | "generic" = "reasoning",
    userEmail?: string | null
  ): Promise<LlmProvider> {
    const creds = await db
      .select({
        provider: providerCredentials.provider,
        encryptedApiKey: providerCredentials.encryptedApiKey,
        keyNonce: providerCredentials.keyNonce,
        keyVersion: providerCredentials.keyVersion,
      })
      .from(providerCredentials)
      .where(and(eq(providerCredentials.userId, userId), eq(providerCredentials.isValid, true)))
      .orderBy(desc(providerCredentials.updatedAt))
      .limit(1);

    if (creds.length > 0) {
      try {
        const decrypted = EncryptionService.decrypt({
          ciphertext: creds[0].encryptedApiKey,
          nonce: creds[0].keyNonce,
          keyVersion: creds[0].keyVersion,
        });
        const decoded = deserializeByokPayload(decrypted);
        if (decoded.apiKey) {
          return ProviderFactory.getProvider(creds[0].provider, decrypted, role, userEmail);
        }
      } catch {
        // Fall through cleanly if credential cannot decrypt
      }
    }

    return ProviderFactory.getProvider(undefined, undefined, role, userEmail);
  }

  /**
   * Tests credential validity against the respective LLM provider
   */
  static async testCredential(userId: string, id: string): Promise<boolean> {
    const creds = await db
      .select({
        provider: providerCredentials.provider,
        encryptedApiKey: providerCredentials.encryptedApiKey,
        keyNonce: providerCredentials.keyNonce,
        keyVersion: providerCredentials.keyVersion,
      })
      .from(providerCredentials)
      .where(and(eq(providerCredentials.userId, userId), eq(providerCredentials.id, id)))
      .limit(1);

    if (creds.length === 0) throw new Error("Credential not found");
    const cred = creds[0];

    let isValid = false;
    try {
      const apiKey = EncryptionService.decrypt({
        ciphertext: cred.encryptedApiKey,
        nonce: cred.keyNonce,
        keyVersion: cred.keyVersion,
      });

      const provider = ProviderFactory.getProvider(cred.provider, apiKey);
      // Run minimal test prompt
      await provider.generateStructured({
        task: "analyze_jd",
        systemPrompt: "Health check",
        userPayload: { rawText: "Software Engineer with TypeScript skills." },
        schema: {},
        temperature: 0.1,
        maxOutputTokens: 256,
      });
      isValid = true;
    } catch (err) {
      console.warn(`Credential test failed for provider ${cred.provider}:`, err);
      isValid = false;
    }

    const now = new Date();
    await db
      .update(providerCredentials)
      .set({ isValid, lastTestedAt: now, updatedAt: now })
      .where(and(eq(providerCredentials.userId, userId), eq(providerCredentials.id, id)));

    return isValid;
  }

  /**
   * Deletes a credential
   */
  static async deleteCredential(userId: string, id: string): Promise<boolean> {
    const [deleted] = await db
      .delete(providerCredentials)
      .where(and(eq(providerCredentials.userId, userId), eq(providerCredentials.id, id)))
      .returning();

    if (deleted) {
      await db.insert(auditEvents).values({
        id: `audit_${crypto.randomUUID()}`,
        userId,
        action: "byok_removed",
        resourceType: "provider_credential",
        resourceId: id,
        metadataJson: { provider: deleted.provider },
      });
    }

    return Boolean(deleted);
  }

  private static async fetchRotationBatch(
    targetKeyVersion: number,
    batchSize: number,
    targetUserId?: string,
    cursorId?: string
  ) {
    const conditions = [ne(providerCredentials.keyVersion, targetKeyVersion)];
    if (targetUserId) {
      conditions.push(eq(providerCredentials.userId, targetUserId));
    }
    if (cursorId) {
      conditions.push(gt(providerCredentials.id, cursorId));
    }

    return db
      .select({
        id: providerCredentials.id,
        userId: providerCredentials.userId,
        provider: providerCredentials.provider,
        encryptedApiKey: providerCredentials.encryptedApiKey,
        keyNonce: providerCredentials.keyNonce,
        keyVersion: providerCredentials.keyVersion,
      })
      .from(providerCredentials)
      .where(and(...conditions))
      .orderBy(asc(providerCredentials.id))
      .limit(batchSize);
  }

  /**
   * Rotates stored BYOK credentials to a new key version with round-trip verification
   * and transactional audit logging.
   */
  static async rotateCredentials(
    targetKeyVersion: number,
    newSecret?: string,
    targetUserId?: string
  ): Promise<{ rotatedCount: number; failureCount: number; errors: string[] }> {
    let rotatedCount = 0;
    let failureCount = 0;
    const errors: string[] = [];
    const batchSize = 100;
    let cursorId: string | undefined;

    while (true) {
      const batch = await CredentialService.fetchRotationBatch(
        targetKeyVersion,
        batchSize,
        targetUserId,
        cursorId
      );

      if (batch.length === 0) break;

      for (const cred of batch) {
        try {
          // 1. Decrypt existing key using stored keyVersion
          const plaintext = EncryptionService.decrypt({
            ciphertext: cred.encryptedApiKey,
            nonce: cred.keyNonce,
            keyVersion: cred.keyVersion,
          });

          // 2. Re-encrypt with new secret or targetKeyVersion
          const reencrypted = newSecret
            ? EncryptionService.encryptWithSecret(plaintext, newSecret, targetKeyVersion)
            : EncryptionService.encrypt(plaintext, targetKeyVersion);

          // 3. Verify round-trip decryption BEFORE modifying database
          const verifyDecrypted = newSecret
            ? EncryptionService.decryptWithSecret(reencrypted, newSecret)
            : EncryptionService.decrypt(reencrypted);

          if (verifyDecrypted !== plaintext) {
            throw new Error("Integrity check failed: Round-trip decrypted key does not match original plaintext.");
          }

          // 4. Atomically persist update and write audit log
          await db.transaction(async (tx) => {
            await tx
              .update(providerCredentials)
              .set({
                encryptedApiKey: reencrypted.ciphertext,
                keyNonce: reencrypted.nonce,
                keyVersion: targetKeyVersion,
                updatedAt: new Date(),
              })
              .where(eq(providerCredentials.id, cred.id));

            await tx.insert(auditEvents).values({
              id: `audit_${crypto.randomUUID()}`,
              userId: cred.userId,
              action: "byok_key_rotated",
              resourceType: "provider_credential",
              resourceId: cred.id,
              metadataJson: {
                provider: cred.provider,
                oldKeyVersion: cred.keyVersion,
                newKeyVersion: targetKeyVersion,
              },
            });
          });

          rotatedCount++;
        } catch (err: any) {
          failureCount++;
          errors.push(`Failed to rotate credential ${cred.id} (${cred.provider}) for user ${cred.userId}: ${err.message}`);
        }
      }

      if (batch.length < batchSize) break;
      cursorId = batch[batch.length - 1].id;
    }

    return { rotatedCount, failureCount, errors };
  }
}

