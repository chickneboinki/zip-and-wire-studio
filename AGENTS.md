<!-- LOVABLE:BEGIN -->
> [!IMPORTANT]
> This project is connected to [Lovable](https://lovable.dev). Avoid rewriting
> published git history — force pushing, or rebasing/amending/squashing commits
> that are already pushed — as it rewrites history on Lovable's side and the
> user will likely lose their project history.
>
> Commits you push to the connected branch sync back to Lovable and show up in
> the editor, so keep the branch in a working state.

## What Lovable manages

Rules outside this block are the project's own. Change the pieces below in
Lovable, not by hand. With the [Lovable MCP](https://mcp.lovable.dev)
connected, `send_message` asks Lovable to do it; otherwise ask the user to
use the editor.

- **Database.** Do not add or edit `supabase/migrations/` or `drizzle/`.
  Ask Lovable to change the schema.
- **Generated files.** Do not edit a file whose header says it is automatically
  generated.
- **AI gateway.** Keep model calls on Lovable's gateway, and keep
  `LOVABLE_API_KEY` out of browser code.
- **Connectors.** Lovable provides native connectors. `list_connectors` shows
  which are enabled; `add_connector` only returns the dashboard link. When a
  connector is enabled, calls go through the connector gateway and need
  `LOVABLE_API_KEY`. When Lovable does not provide one, users can bring their
  own key and store it in Secrets.
- **Secrets.** Lovable manages them. Do not put secret values in the repo.
<!-- LOVABLE:END -->

## Project rules
- Dehydrate and hydrate the per-request QueryClient through the router, so server-loaded player histories survive hydration without disappearing or being fetched twice.
- Odds come first from live FanDuel (`src/lib/fanduel.server.ts`, public sbapi, no key, cached 2–5 min) for games and player props; then The Odds API (`ODDS_API_KEY`), ESPN posted lines, seeded samples, so pages never break.
- Betting math lives in pure `src/lib/odds-math.ts` / `src/lib/ev.ts` with tests in `src/test/` — keep EV logic out of components.
- Sample data must be seeded (`seeded()` in `src/lib/sports.ts`), never Math.random, so SSR and client render the same.
- Picks are stored in the browser (`src/lib/picks.ts`) until accounts exist.
- NBA sportsbook props come from The Odds API per-event endpoint (~4 credits per game, cached 5 min). All leagues fall back to roster/season-average projections from `src/lib/projections.server.ts`, real players only — no made-up player fallback (empty day shows no props); football rosters are grouped under `items` and use Last-5 totals / 5, plus quarter props at 25% share; projections never use invented sportsbook prices. ESPN access is centralized in `src/lib/espn.server.ts`; live box stats are in `src/lib/live.server.ts`. Stats, game logs, team form and injuries use ESPN's free public site API — no key, unofficial, so every caller must handle null/empty.
- `/props` list lives in `props.index.tsx` so `/props/$id` renders as its own page (a parent `props.tsx` without `<Outlet />` swallowed it).
- Games, Props and Trends take an optional `day` (YYYY-MM-DD) search param, carried across the nav by `__root.tsx`; past-day projection props are graded from ESPN final box scores via `loadBoxValues`/`boxStat` in `live.server.ts`.
- Parlay selection context lives in `parlay-context.server.ts`; use observed ESPN team/injury data and kickoff-hour Open-Meteo forecasts, explicitly mark unknowns, and never equate season totals with league defense ranks.
- Parlay eligibility and weather scope rules live in pure `parlay-context.ts` with tests; unavailable players are excluded, questionable/returning players require contextual review.
- Shared parlays are bounded, validated URL-fragment snapshots, not stored records or placed wagers; canvas image export runs only on user action, so sharing never triggers AI inference.
- Player logs use four-item client bundles and three-player server waves to stay within outbound limits; ESPN JSON lookups deduplicate in-flight requests and prefer site.api with site.web fallback because published player searches can be blocked. Never cache empty searches, so "Pull stats" can recover misses.
- No shared daily sync/admin page: `cached()` in `snapshots.server.ts` always pulls live, per visitor (user removed the sync).
- Fresh ESPN scoreboard/box data is queried separately from daily snapshots via sports-live.functions.ts; daily odds must never be labeled confirmed in-play offers.
- Live eligibility, exact two-team matching and prop progress are pure helpers in live-props.ts, with focused tests; completed props are hidden on list and detail paths.
- Parlay AI excludes started games from pregame candidates and returns a no-slip explanation for live requests until the feed verifies open in-play markets; this prevents stale prices masquerading as live bets.
- Past-day props show final WON/LOST grades via `gradeProp` (live-props.ts); today hides ended props.
- When the AI Gateway call fails, Parlay AI falls back to a stats-only picker (fallbackPick) so users still get a slip.
