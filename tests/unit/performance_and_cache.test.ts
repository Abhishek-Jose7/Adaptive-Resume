import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import https from "node:https";
import { EventEmitter } from "node:events";
import { createHash } from "node:crypto";
import { NextRequest } from "next/server";
import { db } from "@/lib/db/client";
import { jobs, users } from "@/lib/db/schema";
import { eq } from "drizzle-orm";
import { GET as jobsGetHandler } from "@/app/api/v1/jobs/route";
import { getAuthenticatedUser, invalidateAuthUserCache } from "@/lib/auth/clerk";
import { clearNeonDnsCache, resolveWithFallback } from "@/lib/db/neonDnsFallback";
import {
  fetchResumesCached,
  fetchJobsSummaryCached,
  invalidateAllResourceCaches,
  invalidateResumesCache,
} from "@/lib/cache/vaultClientCache";

describe("Performance, Caching & Optimized Queries", () => {
  const testUserA = `usr_perf_a_${Date.now()}`;
  const testUserB = `usr_perf_b_${Date.now()}`;
  const createdJobId = `job_perf_${Date.now()}`;

  afterEach(async () => {
    vi.restoreAllMocks();
    clearNeonDnsCache();
    invalidateAllResourceCaches();
    await db.delete(jobs).where(eq(jobs.id, createdJobId)).catch(() => undefined);
    await db.delete(users).where(eq(users.id, testUserA)).catch(() => undefined);
    await db.delete(users).where(eq(users.id, testUserB)).catch(() => undefined);
  });

  beforeEach(() => {
    process.env.ENABLE_DEV_AUTH_BYPASS = "true";
  });

  it("never leaks cached auth identities across test tenant header overrides", async () => {
    const reqA = new NextRequest("http://localhost:3000/api/v1/jobs", {
      headers: { "x-test-user-id": testUserA, "x-test-user-email": "a@example.com" },
    });
    const reqB = new NextRequest("http://localhost:3000/api/v1/jobs", {
      headers: { "x-test-user-id": testUserB, "x-test-user-email": "b@example.com" },
    });

    const userA = await getAuthenticatedUser(reqA);
    const userB = await getAuthenticatedUser(reqB);

    expect(userA.userId).toBe(testUserA);
    expect(userB.userId).toBe(testUserB);
    expect(() => invalidateAuthUserCache(testUserA)).not.toThrow();
    expect(() => invalidateAuthUserCache()).not.toThrow();
  });

  it("caches DoH IPv4 results across lookups and uses Cloudflare /dns-query fallback path", async () => {
    clearNeonDnsCache();
    const requestedPaths: Array<{ host?: string; path?: string }> = [];

    const httpsGetSpy = vi.spyOn(https, "get").mockImplementation((options: any, cb: any) => {
      requestedPaths.push({ host: options.hostname, path: options.path });
      const req = new EventEmitter() as any;
      req.destroy = vi.fn();

      const res = new EventEmitter() as any;
      res.setEncoding = vi.fn();

      if (options.hostname === "8.8.8.8") {
        res.statusCode = 500;
        queueMicrotask(() => {
          cb(res);
          res.emit("end");
        });
      } else {
        res.statusCode = 200;
        queueMicrotask(() => {
          cb(res);
          res.emit(
            "data",
            JSON.stringify({
              Status: 0,
              Answer: [{ type: 1, data: "104.18.10.20", TTL: 120 }],
            }),
          );
          res.emit("end");
        });
      }
      return req;
    });

    const first = await resolveWithFallback("ep-fast-pooler.us-east-2.aws.neon.tech");
    const second = await resolveWithFallback("ep-fast-pooler.us-east-2.aws.neon.tech");

    expect(first).toEqual(["104.18.10.20"]);
    expect(second).toEqual(["104.18.10.20"]);
    expect(httpsGetSpy).toHaveBeenCalledTimes(2); // 1 attempt on 8.8.8.8 -> fallback to 1.1.1.1, then cache hit!
    expect(requestedPaths[0].path).toContain("/resolve?");
    expect(requestedPaths[1].path).toContain("/dns-query?");
  });

  it("serves compact metadata without bulky rawText when GET /api/v1/jobs?view=summary is requested", async () => {
    const authReq = new NextRequest("http://localhost:3000/api/v1/jobs", {
      headers: { "x-test-user-id": testUserA, "x-test-user-email": "a@example.com" },
    });
    const user = await getAuthenticatedUser(authReq);

    const bulkyJd = `Backend Systems Engineer\n${"Requirements: Go, Rust, PostgreSQL, Redis, Kubernetes. ".repeat(30)}`;
    await db.insert(jobs).values({
      id: createdJobId,
      userId: user.userId,
      title: "Backend Systems Engineer",
      company: "Acme Cloud",
      rawText: bulkyJd,
      contentHash: createHash("sha256").update(bulkyJd).digest("hex"),
    });

    const summaryReq = new NextRequest("http://localhost:3000/api/v1/jobs?view=summary", {
      headers: { "x-test-user-id": testUserA, "x-test-user-email": "a@example.com" },
    });
    const summaryRes = await jobsGetHandler(summaryReq);
    expect(summaryRes.status).toBe(200);
    const summaryRows = await summaryRes.json();
    expect(summaryRows).toHaveLength(1);
    expect(summaryRows[0].id).toBe(createdJobId);
    expect(summaryRows[0].title).toBe("Backend Systems Engineer");
    expect(summaryRows[0].rawText).toBeUndefined();

    const fullReq = new NextRequest("http://localhost:3000/api/v1/jobs", {
      headers: { "x-test-user-id": testUserA, "x-test-user-email": "a@example.com" },
    });
    const fullRes = await jobsGetHandler(fullReq);
    expect(fullRes.status).toBe(200);
    const fullRows = await fullRes.json();
    expect(fullRows).toHaveLength(1);
    expect(fullRows[0].rawText).toBe(bulkyJd);
  });

  it("coalesces concurrent client resource requests and serves fresh cache hits until invalidated", async () => {
    invalidateAllResourceCaches();

    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.includes("/api/v1/resumes")) {
        return new Response(JSON.stringify([{ id: "res_1", title: "ML Engineer" }]), { status: 200 });
      }
      if (url.includes("/api/v1/jobs?view=summary")) {
        return new Response(JSON.stringify([{ id: "job_1", title: "Staff Backend" }]), { status: 200 });
      }
      return new Response(JSON.stringify([]), { status: 200 });
    });

    vi.stubGlobal("fetch", fetchMock);

    const [r1, r2, j1] = await Promise.all([
      fetchResumesCached<{ id: string; title: string }>(),
      fetchResumesCached<{ id: string; title: string }>(),
      fetchJobsSummaryCached<{ id: string; title: string }>(),
    ]);

    expect(r1).toHaveLength(1);
    expect(r2).toHaveLength(1);
    expect(j1[0].id).toBe("job_1");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // Subsequent call within fresh window uses memory cache without hitting network
    const r3 = await fetchResumesCached<{ id: string; title: string }>();
    expect(r3[0].id).toBe("res_1");
    expect(fetchMock).toHaveBeenCalledTimes(2);

    // After invalidation, next call fetches fresh data
    invalidateResumesCache();
    await fetchResumesCached();
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });
});
