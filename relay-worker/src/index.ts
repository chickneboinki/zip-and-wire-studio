/**
 * Minimal HTTPS relay for Edgeline scrapers (Lovable / school-safe path).
 * Deploy: cd relay-worker && npx wrangler deploy
 */
const ALLOW = [
  /^https:\/\/sbapi\.[a-z0-9-]+\.sportsbook\.fanduel\.com\//i,
  /^https:\/\/sportsbook\.fanduel\.com\//i,
  /^https:\/\/sportsbook-nash\.draftkings\.com\//i,
  /^https:\/\/sportsbook\.draftkings\.com\//i,
  /^https:\/\/site\.api\.espn\.com\//i,
  /^https:\/\/site\.web\.api\.espn\.com\//i,
  /^https:\/\/sports\.core\.api\.espn\.com\//i,
  /^https:\/\/geocoding-api\.open-meteo\.com\//i,
  /^https:\/\/api\.open-meteo\.com\//i,
  /^https:\/\/api\.the-odds-api\.com\//i,
];

function allowed(url: string) {
  return ALLOW.some((re) => re.test(url));
}

export default {
  async fetch(req: Request, env: { RELAY_KEY?: string }): Promise<Response> {
    if (req.method === "OPTIONS") {
      return new Response(null, {
        headers: {
          "Access-Control-Allow-Origin": "*",
          "Access-Control-Allow-Methods": "GET,POST,OPTIONS",
          "Access-Control-Allow-Headers": "*, X-Relay-Key, X-Target-Url",
        },
      });
    }

    if (env.RELAY_KEY) {
      const got = req.headers.get("X-Relay-Key") || "";
      if (got !== env.RELAY_KEY) {
        return new Response("unauthorized", { status: 401 });
      }
    }

    const u = new URL(req.url);
    const target = u.searchParams.get("url") || req.headers.get("X-Target-Url") || "";
    if (!target || !/^https:\/\//i.test(target) || !allowed(target)) {
      return new Response("forbidden target", { status: 403 });
    }

    const headers = new Headers();
    for (const h of ["user-agent", "accept", "accept-language", "origin", "referer"]) {
      const v = req.headers.get(h);
      if (v) headers.set(h, v);
    }
    if (!headers.has("user-agent")) {
      headers.set(
        "User-Agent",
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
      );
    }
    if (!headers.has("accept")) headers.set("Accept", "application/json");

    try {
      const upstream = await fetch(target, {
        method: req.method === "POST" ? "POST" : "GET",
        headers,
        body: req.method === "POST" ? await req.arrayBuffer() : undefined,
        redirect: "follow",
      });
      const out = new Headers(upstream.headers);
      out.set("Access-Control-Allow-Origin", "*");
      out.delete("content-encoding");
      return new Response(upstream.body, { status: upstream.status, headers: out });
    } catch (e) {
      return new Response(`upstream error: ${e instanceof Error ? e.message : "fail"}`, { status: 502 });
    }
  },
};
