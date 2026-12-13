#!/usr/bin/env python3
"""
espn_stats_scraper.py
ESPN public API collector — scoreboards, box scores, rosters, player season stats.

No API key. Uses the same site.api.espn.com / site.web.api.espn.com endpoints
the ESPN web and app clients call.

Modes:
  scoreboard   — today's (or date) games + scores + status
  summary      — full game: boxscore player lines, leaders, injuries
  roster       — team roster with athlete ids
  player       — athlete season splits + recent form
  leaders      — league statistical leaders (via scoreboard summaries batch)
  standings    — league standings

Hardening: rotating fingerprints, retries, adaptive throttle, circuit breaker.

lang: Python 3.10+  |  deps: requests
"""

from __future__ import annotations

import argparse
import json
import logging
import random
import sys
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from typing import Any, Optional

try:
    import requests
    from requests.adapters import HTTPAdapter
    try:
        from urllib3.util.retry import Retry
    except ImportError:
        from requests.packages.urllib3.util.retry import Retry  # type: ignore
except ImportError:
    requests = None  # type: ignore
    HTTPAdapter = None  # type: ignore
    Retry = None  # type: ignore

# sport path → league path on ESPN site API
LEAGUES = {
    "nfl": ("football", "nfl"),
    "nba": ("basketball", "nba"),
    "nhl": ("hockey", "nhl"),
    "mlb": ("baseball", "mlb"),
    "ncaaf": ("football", "college-football"),
    "cfb": ("football", "college-football"),
    "ncaab": ("basketball", "mens-college-basketball"),
    "cbb": ("basketball", "mens-college-basketball"),
    "wnba": ("basketball", "wnba"),
    "mls": ("soccer", "usa.1"),
    "epl": ("soccer", "eng.1"),
    "ufc": ("mma", "ufc"),
}

SITE = "https://site.api.espn.com/apis/site/v2/sports"
SITE_V2 = "https://site.api.espn.com/apis/v2/sports"
WEB = "https://site.web.api.espn.com/apis/common/v3/sports"
CORE = "https://sports.core.api.espn.com/v2/sports"

FINGERPRINTS = [
    {
        "ua": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "sec_ch_ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
        "platform": '"Windows"',
    },
    {
        "ua": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "sec_ch_ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
        "platform": '"macOS"',
    },
    {
        "ua": "Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:122.0) Gecko/20100101 Firefox/122.0",
        "sec_ch_ua": None,
        "platform": None,
    },
]

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")
log = logging.getLogger("espn")


def full_jitter(base: float, cap: float) -> float:
    return random.uniform(0.0, min(cap, max(0.05, base)))


class ESPNClient:
    def __init__(
        self,
        timeout: float = 25.0,
        min_delay: float = 0.25,
        max_delay: float = 0.8,
        max_retries: int = 4,
        proxies: Optional[dict] = None,
    ):
        self.timeout = timeout
        self.min_delay = min_delay
        self.max_delay = max_delay
        self.max_retries = max_retries
        self.proxies = proxies
        self._last = 0.0
        self._fp = random.choice(FINGERPRINTS)
        self._delay_scale = 1.0
        self._req = 0
        if requests is not None:
            self.session = requests.Session()
            if HTTPAdapter and Retry:
                retry = Retry(total=2, connect=2, read=0, backoff_factor=0.3, status_forcelist=(502, 503, 504), raise_on_status=False)
                ad = HTTPAdapter(max_retries=retry, pool_connections=8, pool_maxsize=8)
                self.session.mount("https://", ad)
        else:
            self.session = None

    def _headers(self) -> dict:
        fp = self._fp
        h = {
            "User-Agent": fp["ua"],
            "Accept": "application/json",
            "Accept-Language": "en-US,en;q=0.9",
            "Accept-Encoding": "gzip, deflate",
            "Origin": "https://www.espn.com",
            "Referer": "https://www.espn.com/",
            "Connection": "keep-alive",
        }
        if fp.get("sec_ch_ua"):
            h["sec-ch-ua"] = fp["sec_ch_ua"]
            h["sec-ch-ua-mobile"] = "?0"
            h["sec-ch-ua-platform"] = fp["platform"]
        return h

    def _throttle(self) -> None:
        target = min(5.0, random.uniform(self.min_delay, self.max_delay) * self._delay_scale)
        wait = target - (time.time() - self._last)
        if wait > 0:
            time.sleep(wait)
        self._last = time.time()

    def get_json(self, url: str) -> dict:
        last_err: Optional[Exception] = None
        for attempt in range(1, self.max_retries + 1):
            self._req += 1
            if self._req % 15 == 0:
                self._fp = random.choice(FINGERPRINTS)
            self._throttle()
            try:
                if self.session is not None:
                    r = self.session.get(url, headers=self._headers(), timeout=self.timeout, proxies=self.proxies)
                    if r.status_code == 200 and r.text.strip().startswith(("{", "[")):
                        self._delay_scale = max(1.0, self._delay_scale * 0.95)
                        return r.json()
                    if r.status_code == 429:
                        self._delay_scale = min(3.0, self._delay_scale * 1.6)
                        time.sleep(full_jitter(2.0 * attempt, 20.0))
                        last_err = RuntimeError("429")
                        continue
                    if r.status_code >= 500:
                        time.sleep(full_jitter(0.7 * attempt, 10.0))
                        last_err = RuntimeError(f"HTTP {r.status_code}")
                        continue
                    last_err = RuntimeError(f"HTTP {r.status_code}")
                else:
                    import urllib.request
                    req = urllib.request.Request(url, headers=self._headers())
                    with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                        return json.loads(resp.read().decode())
            except Exception as e:
                last_err = e
                self._delay_scale = min(3.0, self._delay_scale * 1.4)
                time.sleep(full_jitter(0.5 * (2 ** (attempt - 1)), 10.0))
                continue
            time.sleep(full_jitter(0.4 * attempt, 5.0))
        raise RuntimeError(f"espn get failed {url}: {last_err}")


def league_paths(sport: str) -> tuple[str, str]:
    key = sport.lower()
    if key not in LEAGUES:
        raise ValueError(f"unknown sport '{sport}'. known: {', '.join(sorted(LEAGUES))}")
    return LEAGUES[key]


# ---------------------------------------------------------------------------
# Parsers
# ---------------------------------------------------------------------------

def parse_scoreboard(data: dict, sport: str) -> list[dict]:
    out = []
    for ev in data.get("events") or []:
        comps = (ev.get("competitions") or [{}])[0]
        competitors = []
        for c in comps.get("competitors") or []:
            team = c.get("team") or {}
            competitors.append({
                "id": team.get("id"),
                "name": team.get("displayName") or team.get("name"),
                "abbr": team.get("abbreviation"),
                "home_away": c.get("homeAway"),
                "score": c.get("score"),
                "winner": c.get("winner"),
                "record": (c.get("records") or [{}])[0].get("summary") if c.get("records") else None,
            })
        status = (comps.get("status") or {}).get("type") or {}
        out.append({
            "event_id": str(ev.get("id") or ""),
            "name": ev.get("name"),
            "short_name": ev.get("shortName"),
            "date": ev.get("date"),
            "status": status.get("description") or status.get("name"),
            "status_state": status.get("state"),
            "period": (comps.get("status") or {}).get("period"),
            "clock": (comps.get("status") or {}).get("displayClock"),
            "venue": ((comps.get("venue") or {}).get("fullName")),
            "competitors": competitors,
            "sport": sport,
        })
    return out


def parse_boxscore(summary: dict, sport: str, event_id: str) -> dict:
    bs = summary.get("boxscore") or {}
    teams_out = []
    for block in bs.get("players") or []:
        team = block.get("team") or {}
        stat_groups = []
        for sg in block.get("statistics") or []:
            labels = sg.get("labels") or sg.get("names") or []
            keys = sg.get("keys") or sg.get("names") or labels
            athletes = []
            for a in sg.get("athletes") or []:
                ath = a.get("athlete") or {}
                vals = a.get("stats") or []
                row = {str(labels[i] if i < len(labels) else f"c{i}"): vals[i] for i in range(len(vals))}
                athletes.append({
                    "id": str(ath.get("id") or ""),
                    "name": ath.get("displayName") or ath.get("shortName"),
                    "jersey": ath.get("jersey"),
                    "position": (ath.get("position") or {}).get("abbreviation") if isinstance(ath.get("position"), dict) else ath.get("position"),
                    "stats": row,
                })
            stat_groups.append({
                "name": sg.get("name") or sg.get("displayName") or sg.get("type"),
                "labels": labels,
                "athletes": athletes,
            })
        teams_out.append({
            "team_id": str(team.get("id") or ""),
            "team": team.get("displayName"),
            "abbr": team.get("abbreviation"),
            "stat_groups": stat_groups,
        })

    leaders = []
    for side in summary.get("leaders") or []:
        team = side.get("team") or {}
        cats = []
        for L in side.get("leaders") or []:
            leaders_list = []
            for entry in L.get("leaders") or []:
                ath = entry.get("athlete") or {}
                leaders_list.append({
                    "id": str(ath.get("id") or ""),
                    "name": ath.get("displayName"),
                    "value": entry.get("displayValue") or entry.get("value"),
                })
            cats.append({"name": L.get("displayName") or L.get("name"), "leaders": leaders_list})
        leaders.append({"team": team.get("displayName"), "categories": cats})

    injuries = []
    for side in summary.get("injuries") or []:
        team = side.get("team") or {}
        for inj in side.get("injuries") or []:
            ath = inj.get("athlete") or {}
            injuries.append({
                "team": team.get("displayName"),
                "player": ath.get("displayName"),
                "player_id": str(ath.get("id") or ""),
                "status": inj.get("status"),
                "detail": inj.get("longComment") or inj.get("shortComment") or inj.get("details", {}).get("detail") if isinstance(inj.get("details"), dict) else inj.get("shortComment"),
            })

    header = summary.get("header") or {}
    return {
        "event_id": str(event_id),
        "sport": sport,
        "name": (header.get("competitions") or [{}])[0].get("competitors") and header.get("id"),
        "boxscore": teams_out,
        "leaders": leaders,
        "injuries": injuries,
        "scraped_at": datetime.now(timezone.utc).isoformat(),
    }


def parse_roster(data: dict, sport: str) -> dict:
    team = data.get("team") or {}
    athletes = []
    for grp in data.get("athletes") or []:
        pos = grp.get("position")
        for a in grp.get("items") or []:
            athletes.append({
                "id": str(a.get("id") or ""),
                "name": a.get("displayName") or a.get("fullName"),
                "jersey": a.get("jersey"),
                "position": pos or ((a.get("position") or {}).get("abbreviation") if isinstance(a.get("position"), dict) else a.get("position")),
                "age": a.get("age"),
                "height": a.get("displayHeight"),
                "weight": a.get("displayWeight"),
                "experience": a.get("experience", {}).get("years") if isinstance(a.get("experience"), dict) else a.get("experience"),
                "college": (a.get("college") or {}).get("name") if isinstance(a.get("college"), dict) else None,
            })
    return {
        "sport": sport,
        "team_id": str(team.get("id") or ""),
        "team": team.get("displayName") or team.get("name"),
        "abbr": team.get("abbreviation"),
        "athletes": athletes,
        "count": len(athletes),
        "scraped_at": datetime.now(timezone.utc).isoformat(),
    }


def parse_player_overview(data: dict, sport: str, athlete_id: str) -> dict:
    st = data.get("statistics") or {}
    labels = st.get("displayNames") or st.get("labels") or []
    names = st.get("names") or st.get("labels") or []
    splits = []
    for sp in st.get("splits") or []:
        vals = sp.get("stats") or []
        row = {}
        for i, v in enumerate(vals):
            key = names[i] if i < len(names) else (labels[i] if i < len(labels) else f"c{i}")
            row[str(key)] = v
        splits.append({"name": sp.get("displayName") or sp.get("name"), "stats": row})

    # recent games from gameLog
    recent = []
    gl = data.get("gameLog") or {}
    events = gl.get("events") or {}
    if isinstance(events, dict):
        # sometimes keyed by season type
        for _, bucket in events.items():
            if isinstance(bucket, list):
                for g in bucket[:10]:
                    recent.append(_parse_game_log_entry(g))
            elif isinstance(bucket, dict) and "events" in bucket:
                for g in (bucket.get("events") or [])[:10]:
                    recent.append(_parse_game_log_entry(g))
    elif isinstance(events, list):
        for g in events[:10]:
            recent.append(_parse_game_log_entry(g))

    # athlete identity from nextGame / nested
    name = None
    ng = data.get("nextGame") or {}
    # fallback: statistics displayName
    return {
        "athlete_id": str(athlete_id),
        "sport": sport,
        "season_splits": splits,
        "stat_labels": labels,
        "recent_games": recent[:15],
        "scraped_at": datetime.now(timezone.utc).isoformat(),
    }


def _parse_game_log_entry(g: dict) -> dict:
    if not isinstance(g, dict):
        return {}
    opp = g.get("opponent") or {}
    return {
        "event_id": str(g.get("id") or g.get("gameId") or ""),
        "date": g.get("gameDate") or g.get("date"),
        "opponent": opp.get("displayName") or opp.get("abbreviation") or g.get("opponentName"),
        "result": g.get("gameResult") or g.get("result"),
        "score": g.get("score"),
        "stats": g.get("stats") or g.get("statistics") or {},
    }


def parse_standings(data: dict, sport: str) -> dict:
    children = data.get("children") or []
    tables = []
    # structure varies; handle common forms
    if not children and "standings" in data:
        children = [{"standings": data["standings"], "name": data.get("name")}]
    for ch in children:
        name = ch.get("name") or ch.get("abbreviation")
        standings = ch.get("standings") or {}
        entries = standings.get("entries") or []
        rows = []
        for e in entries:
            team = e.get("team") or {}
            stats = {s.get("name"): s.get("displayValue") for s in (e.get("stats") or []) if s.get("name")}
            rows.append({
                "team_id": str(team.get("id") or ""),
                "team": team.get("displayName") or team.get("name"),
                "abbr": team.get("abbreviation"),
                "stats": stats,
            })
        # nested conferences
        for sub in ch.get("children") or []:
            sub_name = sub.get("name")
            sub_stand = sub.get("standings") or {}
            sub_rows = []
            for e in sub_stand.get("entries") or []:
                team = e.get("team") or {}
                stats = {s.get("name"): s.get("displayValue") for s in (e.get("stats") or []) if s.get("name")}
                sub_rows.append({
                    "team_id": str(team.get("id") or ""),
                    "team": team.get("displayName") or team.get("name"),
                    "abbr": team.get("abbreviation"),
                    "stats": stats,
                })
            if sub_rows:
                tables.append({"group": f"{name} — {sub_name}" if name else sub_name, "teams": sub_rows})
        if rows:
            tables.append({"group": name, "teams": rows})
    return {
        "sport": sport,
        "tables": tables,
        "scraped_at": datetime.now(timezone.utc).isoformat(),
    }


# ---------------------------------------------------------------------------
# High-level
# ---------------------------------------------------------------------------

def fetch_scoreboard(client: ESPNClient, sport: str, dates: Optional[str] = None) -> list[dict]:
    sp, lg = league_paths(sport)
    url = f"{SITE}/{sp}/{lg}/scoreboard"
    if dates:
        url += f"?dates={dates}"
    log.info("scoreboard %s", sport)
    return parse_scoreboard(client.get_json(url), sport)


def fetch_summary(client: ESPNClient, sport: str, event_id: str) -> dict:
    sp, lg = league_paths(sport)
    url = f"{SITE}/{sp}/{lg}/summary?event={event_id}"
    log.info("summary %s event=%s", sport, event_id)
    return parse_boxscore(client.get_json(url), sport, event_id)


def fetch_teams(client: ESPNClient, sport: str) -> list[dict]:
    sp, lg = league_paths(sport)
    url = f"{SITE}/{sp}/{lg}/teams"
    data = client.get_json(url)
    teams = []
    for s in data.get("sports") or []:
        for lg_obj in s.get("leagues") or []:
            for t in lg_obj.get("teams") or []:
                team = t.get("team") or t
                teams.append({
                    "id": str(team.get("id") or ""),
                    "name": team.get("displayName") or team.get("name"),
                    "abbr": team.get("abbreviation"),
                    "location": team.get("location"),
                    "nickname": team.get("nickname") or team.get("shortDisplayName"),
                })
    return teams


def fetch_roster(client: ESPNClient, sport: str, team_id: str) -> dict:
    sp, lg = league_paths(sport)
    url = f"{SITE}/{sp}/{lg}/teams/{team_id}/roster"
    log.info("roster %s team=%s", sport, team_id)
    return parse_roster(client.get_json(url), sport)


def fetch_player(client: ESPNClient, sport: str, athlete_id: str) -> dict:
    sp, lg = league_paths(sport)
    url = f"{WEB}/{sp}/{lg}/athletes/{athlete_id}/overview"
    log.info("player %s athlete=%s", sport, athlete_id)
    return parse_player_overview(client.get_json(url), sport, athlete_id)


def fetch_standings(client: ESPNClient, sport: str) -> dict:
    sp, lg = league_paths(sport)
    url = f"{SITE_V2}/{sp}/{lg}/standings"
    log.info("standings %s", sport)
    return parse_standings(client.get_json(url), sport)


def scrape_game_day(
    client: ESPNClient,
    sport: str,
    *,
    dates: Optional[str] = None,
    with_box: bool = True,
    max_games: Optional[int] = None,
) -> dict:
    """Scoreboard + optional full box for each game."""
    games = fetch_scoreboard(client, sport, dates=dates)
    if max_games is not None:
        games = games[:max_games]
    boxes = []
    if with_box:
        for g in games:
            eid = g.get("event_id")
            if not eid:
                continue
            # live/final games have useful box data; pregame still returns injuries
            try:
                boxes.append(fetch_summary(client, sport, eid))
            except Exception as e:
                log.warning("box %s failed: %s", eid, e)
    return {
        "sport": sport,
        "games": games,
        "boxscores": boxes,
        "scraped_at": datetime.now(timezone.utc).isoformat(),
    }


def main(argv: Optional[list[str]] = None) -> int:
    p = argparse.ArgumentParser(description="ESPN stats scraper (scoreboard / box / roster / player / standings)")
    p.add_argument("-s", "--sport", action="append", default=[], help="nfl nba nhl mlb ncaaf ncaab ...")
    p.add_argument(
        "--mode",
        default="gameday",
        choices=["gameday", "scoreboard", "summary", "roster", "player", "standings", "teams"],
    )
    p.add_argument("--event", default=None, help="event id for summary mode")
    p.add_argument("--team", default=None, help="team id for roster mode")
    p.add_argument("--athlete", default=None, help="athlete id for player mode")
    p.add_argument("--dates", default=None, help="YYYYMMDD for scoreboard")
    p.add_argument("--no-box", action="store_true", help="gameday: skip box scores")
    p.add_argument("--max-games", type=int, default=None)
    p.add_argument("-o", "--out", default="-")
    p.add_argument("--pretty", action="store_true")
    p.add_argument("--proxy", default=None)
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args(argv)
    if args.verbose:
        log.setLevel(logging.DEBUG)

    sports = args.sport or ["nhl"]
    proxies = {"http": args.proxy, "https": args.proxy} if args.proxy else None
    client = ESPNClient(proxies=proxies)

    payload: dict[str, Any] = {
        "source": "espn",
        "mode": args.mode,
        "scraped_at": datetime.now(timezone.utc).isoformat(),
        "data": {},
    }

    for sport in sports:
        try:
            if args.mode == "gameday":
                payload["data"][sport] = scrape_game_day(
                    client, sport, dates=args.dates,
                    with_box=not args.no_box, max_games=args.max_games,
                )
            elif args.mode == "scoreboard":
                payload["data"][sport] = fetch_scoreboard(client, sport, dates=args.dates)
            elif args.mode == "summary":
                if not args.event:
                    log.error("--event required for summary")
                    return 2
                payload["data"][sport] = fetch_summary(client, sport, args.event)
            elif args.mode == "roster":
                if not args.team:
                    # resolve first team if not given
                    teams = fetch_teams(client, sport)
                    if not teams:
                        raise RuntimeError("no teams")
                    args.team = teams[0]["id"]
                    log.info("default team %s %s", args.team, teams[0].get("name"))
                payload["data"][sport] = fetch_roster(client, sport, args.team)
            elif args.mode == "player":
                if not args.athlete:
                    log.error("--athlete required for player mode")
                    return 2
                payload["data"][sport] = fetch_player(client, sport, args.athlete)
            elif args.mode == "standings":
                payload["data"][sport] = fetch_standings(client, sport)
            elif args.mode == "teams":
                payload["data"][sport] = fetch_teams(client, sport)
        except Exception as e:
            log.error("%s %s failed: %s", sport, args.mode, e)
            payload["data"][sport] = {"error": str(e)}

    text = json.dumps(payload, indent=2 if args.pretty else None, ensure_ascii=False)
    if args.out == "-":
        sys.stdout.write(text + ("" if text.endswith("\n") else "\n"))
    else:
        open(args.out, "w", encoding="utf-8").write(text)
        log.info("wrote %s", args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
