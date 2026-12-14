# Roadmap
- [x] Games, game detail, Props, player detail, Trends, Pro EV+, My Picks, Account screens
- [x] Live odds connected (The Odds API)
- [x] All-league games with posted or clearly labeled sample lines
- [x] All-league player props from current rosters and season averages when sportsbook props are unavailable
- [x] Live scores and player box stats on game pages
- [ ] Saving picks to an account (currently saved in this browser)

- [x] Parlay matchup/weather/injury context
- [x] Parlay image downloads and snapshot links

- [x] FanDuel + DraftKings live scrapers wired (no Odds API key required)
- [x] Multi-book merge on games + props
- [x] ESPN scoreboard/status enrichment hardened

## Live sports update
- [ ] Fresh live/final game status and prop progress; remove ended props.
- [ ] Live-game and milestone-only filters, with safe live Parlay AI handling.
- [x] Remove shared ESPN sync; each visitor pulls their own stats.
- [ ] Focused checks and save changes.

## ESPN history repair
- [x] Prefer the working ESPN API host, deduplicate lookups, and keep player batches small.
- [x] Read Props list/detail, Parlay AI and projection paths; retry empty histories instead of treating them as loaded.
- [x] Verify recent history in the preview and save the repair.
