import { afterEach, describe, expect, it, vi } from "vitest";
import { getJson } from "@/lib/espn.server";
import { scraperFetch } from "@/lib/scraper-proxy";

vi.mock("@/lib/scraper-proxy", () => ({ scraperFetch: vi.fn() }));
afterEach(() => vi.resetAllMocks());

describe("ESPN histories", () => {
  it("uses the alternate ESPN host and shares concurrent player lookups", async () => {
    const stats = { games: [12, 18, 20, 9, 15] };
    vi.mocked(scraperFetch).mockResolvedValue(new Response(JSON.stringify(stats)));
    const url = "https://site.web.api.espn.com/apis/common/v3/search?query=test-dedup";
    const [a, b] = await Promise.all([getJson(url, 0), getJson(url, 0)]);
    expect(a).toEqual(stats);
    expect(b).toEqual(stats);
    expect(scraperFetch).toHaveBeenCalledTimes(1);
    expect(vi.mocked(scraperFetch).mock.calls[0]?.[0]).toBe(url.replace("site.web.api", "site.api"));
  });

  it("retries the other ESPN host when the first host is blocked", async () => {
    vi.mocked(scraperFetch).mockResolvedValueOnce(new Response(null, { status: 403 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ names: ["points"] })));
    const url = "https://site.web.api.espn.com/apis/common/v3/sports/test/gamelog";
    expect(await getJson(url, 0)).toEqual({ names: ["points"] });
    expect(vi.mocked(scraperFetch).mock.calls[1]?.[0]).toBe(url);
  });
});