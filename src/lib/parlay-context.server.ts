import { espn, getJson } from "./espn.server";
import { weatherSummary } from "./parlay-context";
import type { Game, LeagueId } from "./sports";

type StatCategory = { name?: string; stats?: { name?: string; value?: number; displayValue?: string }[] };
type TeamStats = { results?: { stats?: { categories?: StatCategory[] }; opponent?: StatCategory[] } };
type Competitor = { homeAway?: string; team?: { id?: string; displayName?: string; abbreviation?: string }; records?: { name?: string; type?: string; summary?: string }[] };
type Board = { events?: { date?: string; weather?: { displayValue?: string; temperature?: number }; competitions?: { venue?: { indoor?: boolean; address?: { city?: string; state?: string; country?: string } }; competitors?: Competitor[] }[] }[] };

async function chunks<T, R>(items: T[], fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  for (let i = 0; i < items.length; i += 3) out.push(...await Promise.all(items.slice(i, i + 3).map(fn)));
  return out;
}
function statsText(d: TeamStats | null): string {
  const own = d?.results?.stats?.categories ?? [];
  const opp = d?.results?.opponent ?? [];
  const pick = (cats: StatCategory[], names: string[]) => [...new Map(cats.flatMap((c) => c.stats ?? []).filter((s) => names.includes(s.name ?? "") && (s.value !== undefined || s.displayValue !== undefined)).map((s) => [s.name, `${s.name}=${s.displayValue ?? s.value}`])).values()].slice(0, 12).join(", ");
  const offense = pick(own, ["passingAttempts", "rushingAttempts", "passingYards", "rushingYards", "passingTouchdowns", "rushingTouchdowns", "totalPoints", "pointsPerGame", "avgPoints", "totalYards", "turnovers", "sacks"]);
  const defense = pick(opp, ["passingAttempts", "rushingAttempts", "passingYards", "rushingYards", "passingTouchdowns", "rushingTouchdowns", "totalPoints", "pointsPerGame", "avgPoints", "totalYards", "turnovers"]);
  return `Season offense totals: ${offense || "unavailable"}. Opponents' production allowed (season totals, NOT league ranks): ${defense || "unavailable"}.`;
}
export async function loadParlayContext(league: LeagueId, day: string, games: Game[]): Promise<Map<string, string>> {
  const board = await espn<Board>(league, `scoreboard?dates=${day.replaceAll("-", "")}`, 5 * 60_000);
  const teamIds = [...new Set((board?.events ?? []).flatMap((e) => (e.competitions?.[0]?.competitors ?? []).map((c) => c.team?.id).filter((id): id is string => !!id)))];
  const teamStats = new Map(await chunks(teamIds.slice(0, 40), async (id) => [id, statsText(await espn<TeamStats>(league, `teams/${id}/statistics`, 60 * 60_000))] as const));
  return new Map(await chunks(games, async (game) => {
    const event = board?.events?.find((e) => {
      const names = e.competitions?.[0]?.competitors?.map((c) => c.team?.displayName) ?? [];
      return names.includes(game.home.name) && names.includes(game.away.name);
    });
    const competition = event?.competitions?.[0];
    const venue = competition?.venue;
    let weather = weatherSummary(venue?.indoor);
    // Forecast the kickoff hour rather than using today's city weather. Never guess outside the forecast window.
    if (venue?.indoor !== true && venue?.address?.city && ["nfl", "ncaaf", "mlb", "soccer"].includes(league)) {
      const geo = await getJson<{ results?: { latitude: number; longitude: number; admin1?: string; country?: string }[] }>(`https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(venue.address.city)}&count=5&language=en&format=json`, 24 * 3600_000);
      const coord = geo?.results?.find((c) => c.admin1 === venue.address?.state || c.country === venue.address?.country) ?? geo?.results?.[0];
      if (coord) {
        const f = await getJson<{ hourly?: { time: string[]; precipitation_probability: (number | null)[]; wind_speed_10m: (number | null)[]; temperature_2m: (number | null)[] } }>(`https://api.open-meteo.com/v1/forecast?latitude=${coord.latitude}&longitude=${coord.longitude}&hourly=temperature_2m,precipitation_probability,wind_speed_10m&temperature_unit=fahrenheit&wind_speed_unit=mph&forecast_days=16&timezone=UTC`, 30 * 60_000);
        const hour = game.commence.slice(0, 13) + ":00";
        const idx = f?.hourly?.time.indexOf(hour) ?? -1;
        if (idx >= 0 && f?.hourly) weather = weatherSummary(venue.indoor, { rain: f.hourly.precipitation_probability[idx] ?? null, wind: f.hourly.wind_speed_10m[idx] ?? null, temp: f.hourly.temperature_2m[idx] ?? null });
      }
    }
    if (venue?.indoor !== true && event?.weather?.displayValue) weather += ` ESPN report: ${event.weather.displayValue}.`;
    const teams = (competition?.competitors ?? []).map((c) => `${c.team?.displayName}: record ${c.records?.find((r) => r.type === "total" || r.name === "overall")?.summary ?? "unknown"}; ${teamStats.get(c.team?.id ?? "") ?? "team stats unavailable"}`).join("\n");
    const form = game.form ? [game.form.home, game.form.away].map((t) => `${t.name}: recent wins ${t.l10W}/${t.l10N}, scoring ${t.ppg.toFixed(1)}, allowed ${t.papg.toFixed(1)} per game, recent points-allowed rank ${t.defRank}/${game.form?.teams}`).join("; ") : "Recent team form unavailable";
    return [`${game.away.name}|${game.home.name}`, `${game.away.name} at ${game.home.name}: ${weather}\n${teams || "Team matchup statistics unavailable"}\n${form}`] as const;
  }));
}
