import https from "node:https";
import net from "node:net";

type DnsAnswer = { type: number; data: string; TTL?: number };
type DnsResponse = { Status?: number; Answer?: DnsAnswer[] };

const dnsOverHttpsResolvers = [
  { address: "8.8.8.8", serverName: "dns.google", pathPrefix: "/resolve" },
  { address: "1.1.1.1", serverName: "cloudflare-dns.com", pathPrefix: "/dns-query" },
] as const;

const MIN_DNS_CACHE_TTL_MS = 60_000;
const MAX_DNS_CACHE_TTL_MS = 300_000;
const dnsCache = new Map<string, { addresses: string[]; expiresAt: number }>();
const inFlightDnsQueries = new Map<string, Promise<string[]>>();

export function clearNeonDnsCache(): void {
  dnsCache.clear();
  inFlightDnsQueries.clear();
}

function getCachedDnsAddresses(hostname: string): string[] | null {
  const cached = dnsCache.get(hostname);
  if (!cached) return null;
  if (cached.expiresAt <= Date.now()) {
    dnsCache.delete(hostname);
    return null;
  }
  return cached.addresses;
}

function resolveIpv4(hostname: string, resolver: (typeof dnsOverHttpsResolvers)[number]) {
  return new Promise<{ addresses: string[]; ttlMs: number }>((resolve, reject) => {
    const path = `${resolver.pathPrefix}?name=${encodeURIComponent(hostname)}&type=A`;
    const request = https.get(
      {
        hostname: resolver.address,
        servername: resolver.serverName,
        path,
        headers: { host: resolver.serverName, accept: "application/dns-json" },
        timeout: 2500,
      },
      (response) => {
        let body = "";
        response.setEncoding("utf8");
        response.on("data", (chunk: string) => { body += chunk; });
        response.on("end", () => {
          try {
            if (response.statusCode !== 200) throw new Error(`DNS resolver returned ${response.statusCode}`);
            const answer = JSON.parse(body) as DnsResponse;
            const matching = (answer.Answer ?? []).filter(
              (item) => item.type === 1 && net.isIPv4(item.data),
            );
            const addresses = matching.map((item) => item.data);
            if (answer.Status !== 0 || addresses.length === 0) throw new Error("No IPv4 address returned");
            const minTtlSeconds = matching.reduce(
              (min, item) => (typeof item.TTL === "number" && item.TTL > 0 ? Math.min(min, item.TTL) : min),
              300,
            );
            const ttlMs = Math.max(
              MIN_DNS_CACHE_TTL_MS,
              Math.min(MAX_DNS_CACHE_TTL_MS, minTtlSeconds * 1000),
            );
            resolve({ addresses, ttlMs });
          } catch (error) {
            reject(error);
          }
        });
      },
    );

    request.on("timeout", () => request.destroy(new Error("DNS-over-HTTPS request timed out")));
    request.on("error", reject);
  });
}

export async function resolveWithFallback(hostname: string): Promise<string[]> {
  const cached = getCachedDnsAddresses(hostname);
  if (cached) return cached;

  const existingFlight = inFlightDnsQueries.get(hostname);
  if (existingFlight) return existingFlight;

  const promise = (async () => {
    let lastError: unknown;
    for (const resolver of dnsOverHttpsResolvers) {
      try {
        const result = await resolveIpv4(hostname, resolver);
        dnsCache.set(hostname, {
          addresses: result.addresses,
          expiresAt: Date.now() + result.ttlMs,
        });
        return result.addresses;
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError ?? new Error("Could not resolve Neon database host");
  })().finally(() => {
    inFlightDnsQueries.delete(hostname);
  });

  inFlightDnsQueries.set(hostname, promise);
  return promise;
}

function connectTcp(address: string, port: number, tlsServerName: string) {
  return new Promise<net.Socket>((resolve, reject) => {
    const socket = new net.Socket();
    socket.once("connect", () => {
      // postgres.js uses this value for TLS SNI when it upgrades the socket.
      (socket as net.Socket & { host?: string }).host = tlsServerName;
      resolve(socket);
    });
    socket.once("error", (error) => {
      socket.destroy();
      reject(error);
    });
    socket.connect(port, address);
  });
}

/**
 * Optional fallback for local environments whose OS DNS resolver is temporarily
 * unavailable. It is used only after EAI_AGAIN/ENOTFOUND and only with Neon hosts.
 */
export async function createNeonDnsFallbackSocket({ host, port }: { host: string[]; port: number[] }) {
  const hostname = host[0];
  const portNumber = port[0];

  if (hostname.endsWith(".neon.tech")) {
    const cachedAddresses = getCachedDnsAddresses(hostname);
    if (cachedAddresses) {
      for (const address of cachedAddresses) {
        try {
          return await connectTcp(address, portNumber, hostname);
        } catch {
          // Stale or unreachable IP; fall through to live OS DNS + DoH refresh.
        }
      }
      dnsCache.delete(hostname);
    }
  }

  return connectTcp(hostname, portNumber, hostname).catch(async (error: NodeJS.ErrnoException) => {
    if (!hostname.endsWith(".neon.tech") || !["EAI_AGAIN", "ENOTFOUND"].includes(error.code ?? "")) {
      throw error;
    }

    const addresses = await resolveWithFallback(hostname);
    let lastError: unknown = error;
    for (const address of addresses) {
      try {
        return await connectTcp(address, portNumber, hostname);
      } catch (fallbackError) {
        lastError = fallbackError;
      }
    }
    throw lastError;
  });
}
