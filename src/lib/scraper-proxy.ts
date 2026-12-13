/**
 * Outbound fetch for ESPN + sportsbooks.
 * When SCRAPER_PROXY / HTTPS_PROXY / HTTP_PROXY is set on the server, traffic
 * is sent through that HTTP(S) proxy (undici ProxyAgent). Browser never uses this.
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

type FetchInit = RequestInit & { dispatcher?: unknown };

let warned = false;

/**
 * drop-in fetch(): uses undici + ProxyAgent when a proxy env is set,
 * otherwise global fetch.
 */
export async function scraperFetch(url: string, init: FetchInit = {}): Promise<Response> {
  const proxy = scraperProxyUrl();
  if (!proxy) {
    const { dispatcher: _d, ...rest } = init;
    return fetch(url, rest);
  }

  try {
    // Vite/client must not bundle this — only server modules call scraperFetch.
    const undici = await import(/* @vite-ignore */ "undici");
    const agent = new undici.ProxyAgent(proxy);
    const { dispatcher: _d, ...rest } = init;
    return undici.fetch(url, { ...rest, dispatcher: agent } as never) as unknown as Promise<Response>;
  } catch (e) {
    if (!warned) {
      warned = true;
      console.warn(
        "[edgeline] proxy set but undici ProxyAgent failed; falling back to direct fetch.",
        e instanceof Error ? e.message : e,
      );
    }
    const { dispatcher: _d, ...rest } = init;
    return fetch(url, rest);
  }
}

/** @deprecated use scraperFetch */
export async function proxyDispatcher(): Promise<unknown | undefined> {
  const proxy = scraperProxyUrl();
  if (!proxy) return undefined;
  try {
    const undici = await import(/* @vite-ignore */ "undici");
    return new undici.ProxyAgent(proxy);
  } catch {
    return undefined;
  }
}
