/**
 * Server-only outbound fetch for ESPN + FanDuel + DraftKings.
 *
 * Modes (first match wins):
 * 1) SCRAPER_RELAY_URL  — HTTP relay that works on Lovable / Cloudflare Workers
 *    Example: https://edgeline-relay.yourname.workers.dev
 *    Request becomes: GET {RELAY}?url={encodeURIComponent(target)}
 *    Optional: SCRAPER_RELAY_KEY sent as X-Relay-Key
 *
 * 2) SCRAPER_PROXY / HTTPS_PROXY / HTTP_PROXY — classic HTTP CONNECT proxy via undici
 *    Example: http://user:pass@proxy-host:8080
 *    Works on Node. Often fails on Cloudflare Workers (use relay instead).
 *
 * Browser never calls this. Secrets must NOT use a VITE_ prefix.
 */

export function scraperProxyUrl(): string | undefined {
  const v =
    process.env["SCRAPER_PROXY"] ||
    process.env["HTTPS_PROXY"] ||
    process.env["HTTP_PROXY"] ||
    process.env["https_proxy"] ||
    process.env["http_proxy"];
  return v && v.trim() ? v.trim() : undefined;
}

export function scraperRelayUrl(): string | undefined {
  const v = process.env["SCRAPER_RELAY_URL"];
  return v && v.trim() ? v.trim().replace(/\/$/, "") : undefined;
}

export function scraperRelayKey(): string | undefined {
  const v = process.env["SCRAPER_RELAY_KEY"];
  return v && v.trim() ? v.trim() : undefined;
}

type FetchInit = RequestInit & { dispatcher?: unknown };

let warnedProxy = false;
let warnedRelay = false;

function stripDispatcher(init: FetchInit): RequestInit {
  const { dispatcher: _d, ...rest } = init;
  return rest;
}

async function fetchViaRelay(targetUrl: string, init: RequestInit): Promise<Response> {
  const relay = scraperRelayUrl()!;
  const key = scraperRelayKey();
  const endpoint = `${relay}/?url=${encodeURIComponent(targetUrl)}`;

  const headers = new Headers(init.headers || {});
  // Relay re-applies host-specific headers; forward Accept / UA as hints.
  if (key) headers.set("X-Relay-Key", key);
  headers.set("X-Target-Url", targetUrl);

  const res = await fetch(endpoint, {
    method: init.method || "GET",
    headers,
    ...(init.signal ? { signal: init.signal } : {}),
    // body only for non-GET (sports scrapers are GET)
    ...(init.body != null ? { body: init.body } : {}),
    redirect: "follow",
  });

  if (!res.ok && !warnedRelay) {
    warnedRelay = true;
    console.warn("[edgeline] relay responded", res.status, relay);
  }
  return res;
}

async function fetchViaConnectProxy(targetUrl: string, init: RequestInit): Promise<Response> {
  const proxy = scraperProxyUrl()!;
  try {
    const undici = await import(/* @vite-ignore */ "undici");
    const agent = new undici.ProxyAgent(proxy);
    return undici.fetch(targetUrl, {
      ...init,
      dispatcher: agent,
    } as never) as unknown as Promise<Response>;
  } catch (e) {
    if (!warnedProxy) {
      warnedProxy = true;
      console.warn(
        "[edgeline] SCRAPER_PROXY failed (common on Workers). Set SCRAPER_RELAY_URL instead.",
        e instanceof Error ? e.message : e,
      );
    }
    return fetch(targetUrl, init);
  }
}

/**
 * Drop-in replacement for fetch() used by ESPN / FanDuel / DraftKings server modules.
 */
export async function scraperFetch(url: string, init: FetchInit = {}): Promise<Response> {
  const rest = stripDispatcher(init);

  if (scraperRelayUrl()) {
    return fetchViaRelay(url, rest);
  }
  if (scraperProxyUrl()) {
    return fetchViaConnectProxy(url, rest);
  }
  return fetch(url, rest);
}

/** @deprecated */
export async function proxyDispatcher(): Promise<unknown | undefined> {
  return undefined;
}
