#!/usr/bin/env python3
"""
draftkings_odds_scraper.py
Production DraftKings Sportsbook odds collector.

API:
  https://sportsbook-nash.draftkings.com/api/sportscontent/{region}/v1/leagues/{id}
  .../leagues/{id}/categories/{categoryId}

Hardening:
  - multi-host + multi-region failover
  - rotating Chrome fingerprints (UA + sec-ch-ua + platform)
  - session warm-up (homepage cookie seed)
  - exponential backoff with full jitter
  - adaptive throttle (slows on 429/5xx, speeds on clean 200s)
  - soft circuit-breaker per host
  - gzip, keep-alive, real browser headers
  - empty-body / partial-JSON retry
  - optional rotating proxy list

lang: Python 3.10+
deps: requests
schema: matches fanduel_odds_scraper.py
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
from email.utils import parsedate_to_datetime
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

# ---------------------------------------------------------------------------
# League map
# ---------------------------------------------------------------------------

LEAGUE_IDS = {
    "nfl": 88808,
    "nba": 42648,
    "nhl": 42133,
    "mlb": 84240,
    "ncaaf": 87637,
    "cfb": 87637,
    "ncaab": 92483,
    "cbb": 92483,
    "wnba": 94682,
    "ufc": 9034,
    "mma": 9034,
    "soccer": 40253,
    "epl": 40253,
}

CONTENT_REGIONS = ["dkusnj", "dkussb", "dkusil", "dkuspa", "dkusva", "dkusmi"]
BASE_HOSTS = [
    "https://sportsbook-nash.draftkings.com",
    "https://sportsbook.draftkings.com",
]

# Realistic desktop Chrome fingerprints (UA must match sec-ch-ua major)
FINGERPRINTS = [
    {
        "ua": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "sec_ch_ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
        "platform": '"Windows"',
    },
    {
        "ua": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
        "sec_ch_ua": '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"',
        "platform": '"Windows"',
    },
    {
        "ua": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "sec_ch_ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
        "platform": '"macOS"',
    },
    {
        "ua": "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0.0.0 Safari/537.36",
        "sec_ch_ua": '"Chromium";v="130", "Google Chrome";v="130", "Not?A_Brand";v="99"',
        "platform": '"macOS"',
    },
    {
        "ua": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
        "sec_ch_ua": '"Google Chrome";v="131", "Chromium";v="131", "Not_A Brand";v="24"',
        "platform": '"Linux"',
    },
]

PROP_CATEGORY_HINTS = (
    "player prop", "goalscorer", "shots", "points", "assists", "rebounds",
    "passing", "rush", "receiving", "touchdown", "goalie", "blocks",
    "game prop", "team total", "period", "quarter", "half", "scorer",
)

_MAIN_NAMES = {
    "moneyline", "spread", "puck line", "run line", "total", "total points",
    "total goals", "total runs", "point spread", "game total", "handicap",
}

_PROP_HINTS = (
    "player", "anytime", "scorer", "shots", "assists", "points", "rebounds",
    "threes", "3pt", "yards", "passing", "rushing", "receiving", "touchdown",
    "saves", "hits", "strikeouts", "home run", "to score", "goalscorer",
    "goal scorer", "double double", "powerplay", "combo",
)

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(message)s",
    datefmt="%H:%M:%S",
)
log = logging.getLogger("dk")


# ---------------------------------------------------------------------------
# Models
# ---------------------------------------------------------------------------

@dataclass
class Selection:
    name: str
    american: Optional[int]
    decimal: Optional[float]
    handicap: Optional[float] = None
    selection_id: Optional[str] = None


@dataclass
class Market:
    market_id: str
    name: str
    market_type: str
    category: str
    in_play: bool
    selections: list[Selection] = field(default_factory=list)


@dataclass
class EventOdds:
    event_id: str
    name: str
    start_time: Optional[str]
    competition: Optional[str]
    sport: str
    in_play: bool
    markets: list[Market] = field(default_factory=list)
    market_counts: dict = field(default_factory=dict)
    scraped_at: str = field(default_factory=lambda: datetime.now(timezone.utc).isoformat())


# ---------------------------------------------------------------------------
# Resilience helpers
# ---------------------------------------------------------------------------

def full_jitter(base: float, cap: float) -> float:
    """AWS full-jitter style: random between 0 and min(cap, base)."""
    return random.uniform(0.0, min(cap, max(0.05, base)))


class HostHealth:
    """Soft circuit breaker per origin."""

    def __init__(self, fail_threshold: int = 3, cool_seconds: float = 45.0):
        self.fail_threshold = fail_threshold
        self.cool_seconds = cool_seconds
        self._fails: dict[str, int] = {}
        self._open_until: dict[str, float] = {}

    def allow(self, host: str) -> bool:
        until = self._open_until.get(host, 0.0)
        if time.time() < until:
            return False
        return True

    def success(self, host: str) -> None:
        self._fails[host] = 0
        self._open_until.pop(host, None)

    def failure(self, host: str) -> None:
        n = self._fails.get(host, 0) + 1
        self._fails[host] = n
        if n >= self.fail_threshold:
            self._open_until[host] = time.time() + self.cool_seconds
            self._fails[host] = 0
            log.warning("circuit open for %s (%.0fs)", host, self.cool_seconds)


# ---------------------------------------------------------------------------
# HTTP client
# ---------------------------------------------------------------------------

class DraftKingsClient:
    def __init__(
        self,
        timeout: float = 30.0,
        min_delay: float = 0.35,
        max_delay: float = 1.1,
        max_retries: int = 5,
        proxies: Optional[dict] = None,
        proxy_list: Optional[list[str]] = None,
        session: Any = None,
        warm: bool = True,
    ):
        self.timeout = timeout
        self.min_delay = min_delay
        self.max_delay = max_delay
        self.max_retries = max_retries
        self.proxies = proxies
        self.proxy_list = list(proxy_list or [])
        self._proxy_idx = 0
        self._last = 0.0
        self._base: Optional[str] = None
        self._fp = random.choice(FINGERPRINTS)
        self._health = HostHealth()
        self._delay_scale = 1.0  # adaptive: climbs on stress, decays on success
        self._req_count = 0
        self._rotate_every = random.randint(12, 20)

        if session is not None:
            self.session = session
        elif requests is not None:
            self.session = requests.Session()
            # urllib3 connection pool + modest transport retries for connect errors
            if HTTPAdapter and Retry:
                retry = Retry(
                    total=2,
                    connect=2,
                    read=0,
                    backoff_factor=0.4,
                    status_forcelist=(502, 503, 504),
                    allowed_methods=frozenset(["GET", "HEAD"]),
                    raise_on_status=False,
                )
                adapter = HTTPAdapter(max_retries=retry, pool_connections=8, pool_maxsize=8)
                self.session.mount("https://", adapter)
                self.session.mount("http://", adapter)
        else:
            self.session = None

        if warm and self.session is not None:
            self._warm_session()

    # -- identity -----------------------------------------------------------

    def _rotate_fingerprint(self) -> None:
        self._fp = random.choice(FINGERPRINTS)
        log.debug("fingerprint rotated")

    def _headers(self) -> dict:
        fp = self._fp
        return {
            "User-Agent": fp["ua"],
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "en-US,en;q=0.9",
            "Accept-Encoding": "gzip, deflate",
            "Origin": "https://sportsbook.draftkings.com",
            "Referer": "https://sportsbook.draftkings.com/",
            "sec-ch-ua": fp["sec_ch_ua"],
            "sec-ch-ua-mobile": "?0",
            "sec-ch-ua-platform": fp["platform"],
            "sec-fetch-dest": "empty",
            "sec-fetch-mode": "cors",
            "sec-fetch-site": "same-site",
            "Connection": "keep-alive",
            "DNT": "1",
            "Cache-Control": "no-cache",
            "Pragma": "no-cache",
        }

    def _current_proxies(self) -> Optional[dict]:
        if self.proxy_list:
            p = self.proxy_list[self._proxy_idx % len(self.proxy_list)]
            return {"http": p, "https": p}
        return self.proxies

    def _rotate_proxy(self) -> None:
        if self.proxy_list:
            self._proxy_idx = (self._proxy_idx + 1) % len(self.proxy_list)
            log.info("proxy rotated → index %d", self._proxy_idx)

    # -- pacing -------------------------------------------------------------

    def _throttle(self) -> None:
        target = random.uniform(self.min_delay, self.max_delay) * self._delay_scale
        target = min(target, 8.0)
        elapsed = time.time() - self._last
        wait = target - elapsed
        if wait > 0:
            time.sleep(wait)
        self._last = time.time()

    def _on_success(self) -> None:
        self._delay_scale = max(1.0, self._delay_scale * 0.92)

    def _on_stress(self, factor: float = 1.35) -> None:
        self._delay_scale = min(4.0, self._delay_scale * factor)

    # -- warm-up ------------------------------------------------------------

    def _warm_session(self) -> None:
        """Hit the public sportsbook origin so the session carries normal cookies."""
        if self.session is None:
            return
        warm_urls = [
            "https://sportsbook.draftkings.com/",
            "https://sportsbook-nash.draftkings.com/",
        ]
        for url in warm_urls:
            try:
                self.session.get(
                    url,
                    headers={
                        "User-Agent": self._fp["ua"],
                        "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
                        "Accept-Language": "en-US,en;q=0.9",
                        "Upgrade-Insecure-Requests": "1",
                    },
                    timeout=12,
                    proxies=self._current_proxies(),
                    allow_redirects=True,
                )
                log.debug("warm %s ok", url)
                break
            except Exception as e:
                log.debug("warm %s failed: %s", url, e)

    # -- core request -------------------------------------------------------

    def _host_of(self, url: str) -> str:
        # https://host/...
        try:
            return url.split("/")[2]
        except IndexError:
            return url

    def _raw_get_once(self, url: str) -> tuple[int, str, dict]:
        """Single attempt. Returns (status, text, headers_dict)."""
        if self.session is not None and requests is not None:
            r = self.session.get(
                url,
                headers=self._headers(),
                timeout=(min(10.0, self.timeout), self.timeout),  # connect, read
                proxies=self._current_proxies(),
            )
            return r.status_code, r.text or "", dict(r.headers)
        import urllib.request

        req = urllib.request.Request(url, headers=self._headers())
        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
            body = resp.read().decode("utf-8", errors="replace")
            return getattr(resp, "status", 200), body, dict(resp.headers)

    def _parse_retry_after(self, headers: dict) -> Optional[float]:
        ra = headers.get("Retry-After") or headers.get("retry-after")
        if not ra:
            return None
        try:
            return float(ra)
        except ValueError:
            try:
                dt = parsedate_to_datetime(ra)
                return max(0.0, (dt - datetime.now(timezone.utc)).total_seconds())
            except Exception:
                return None

    def get_json(self, url: str) -> dict:
        """
        Resilient GET → JSON.
        Retries on: timeout, connection error, 429, 5xx, 403, empty body, bad JSON.
        Rotates fingerprint / proxy / host-health on repeated failures.
        """
        host = self._host_of(url)
        last_err: Optional[Exception] = None

        for attempt in range(1, self.max_retries + 1):
            if not self._health.allow(host):
                raise RuntimeError(f"circuit open for {host}")

            # periodic fingerprint rotation
            self._req_count += 1
            if self._req_count % self._rotate_every == 0:
                self._rotate_fingerprint()
                self._rotate_every = random.randint(12, 22)

            self._throttle()

            try:
                status, text, hdrs = self._raw_get_once(url)
            except Exception as e:
                last_err = e
                self._on_stress(1.5)
                self._health.failure(host)
                backoff = full_jitter(0.6 * (2 ** (attempt - 1)), 12.0)
                log.warning("attempt %d/%d transport error: %s — sleep %.1fs", attempt, self.max_retries, e, backoff)
                time.sleep(backoff)
                if attempt >= 2:
                    self._rotate_fingerprint()
                    self._rotate_proxy()
                continue

            # success path
            if status == 200 and text.strip().startswith(("{", "[")):
                try:
                    data = json.loads(text)
                except json.JSONDecodeError as e:
                    last_err = e
                    self._on_stress(1.25)
                    backoff = full_jitter(0.5 * attempt, 6.0)
                    log.warning("attempt %d/%d bad JSON — sleep %.1fs", attempt, self.max_retries, backoff)
                    time.sleep(backoff)
                    continue
                self._health.success(host)
                self._on_success()
                return data

            # rate limit
            if status == 429:
                ra = self._parse_retry_after(hdrs)
                wait = ra if ra is not None else full_jitter(2.0 * (2 ** (attempt - 1)), 30.0)
                self._on_stress(1.8)
                log.warning("429 rate limit — sleep %.1fs", wait)
                time.sleep(wait)
                last_err = RuntimeError("429")
                continue

            # soft block / challenge
            if status in (403, 401, 407):
                self._health.failure(host)
                self._on_stress(1.6)
                self._rotate_fingerprint()
                self._rotate_proxy()
                wait = full_jitter(1.5 * (2 ** (attempt - 1)), 20.0)
                log.warning("attempt %d/%d status %d — rotate + sleep %.1fs", attempt, self.max_retries, status, wait)
                time.sleep(wait)
                last_err = RuntimeError(f"HTTP {status}")
                continue

            # upstream errors
            if status >= 500:
                self._on_stress(1.4)
                wait = full_jitter(0.8 * (2 ** (attempt - 1)), 15.0)
                log.warning("attempt %d/%d status %d — sleep %.1fs", attempt, self.max_retries, status, wait)
                time.sleep(wait)
                last_err = RuntimeError(f"HTTP {status}")
                continue

            # empty / HTML interstitial
            if status == 200 and not text.strip().startswith(("{", "[")):
                self._on_stress(1.3)
                wait = full_jitter(0.7 * attempt, 8.0)
                log.warning("attempt %d/%d empty/non-json body (len=%d) — sleep %.1fs", attempt, self.max_retries, len(text), wait)
                time.sleep(wait)
                last_err = RuntimeError("empty body")
                continue

            last_err = RuntimeError(f"HTTP {status}")
            wait = full_jitter(0.5 * attempt, 6.0)
            time.sleep(wait)

        raise RuntimeError(f"exhausted retries for {url}: {last_err}")

    # -- endpoint helpers ---------------------------------------------------

    def _resolve(self, league_id: int) -> str:
        if self._base:
            return self._base
        last_err: Optional[Exception] = None
        # shuffle order so we don't stampede one host
        hosts = list(BASE_HOSTS)
        regions = list(CONTENT_REGIONS)
        random.shuffle(hosts)
        random.shuffle(regions)
        for host in hosts:
            if not self._health.allow(self._host_of(host)):
                continue
            for region in regions:
                base = f"{host}/api/sportscontent/{region}/v1"
                url = f"{base}/leagues/{league_id}"
                try:
                    data = self.get_json(url)
                    if data.get("events") is not None or data.get("markets") is not None:
                        self._base = base
                        log.info("using %s", base)
                        return base
                except Exception as e:
                    last_err = e
                    log.debug("resolve miss %s: %s", url, e)
                    continue
        raise RuntimeError(f"no working sportscontent host. last={last_err}")

    def league(self, league_id: int) -> dict:
        base = self._resolve(league_id)
        return self.get_json(f"{base}/leagues/{league_id}")

    def category(self, league_id: int, category_id: int | str) -> dict:
        base = self._resolve(league_id)
        return self.get_json(f"{base}/leagues/{league_id}/categories/{category_id}")


# ---------------------------------------------------------------------------
# Parse (unchanged logic, tightened)
# ---------------------------------------------------------------------------

def parse_american(raw: Any) -> Optional[int]:
    if raw is None:
        return None
    s = str(raw).strip().replace("\u2212", "-").replace("+", "")
    try:
        return int(float(s))
    except (TypeError, ValueError):
        return None


def american_to_decimal(american: Optional[int]) -> Optional[float]:
    if american is None:
        return None
    if american > 0:
        return round(1 + american / 100.0, 4)
    if american < 0:
        return round(1 + 100.0 / abs(american), 4)
    return None


def classify_market(name: str, is_main_flag: bool = False) -> str:
    low = (name or "").strip().lower()
    if is_main_flag or low in _MAIN_NAMES:
        return "main"
    if any(h in low for h in _PROP_HINTS):
        return "prop"
    if any(x in low for x in ("alt", "period", "quarter", "half", "1st", "2nd", "3rd")):
        return "other"
    return "other"


def merge_payloads(base: dict, extra: dict) -> dict:
    out = dict(base)
    for key in ("markets", "selections", "events", "categories", "subcategories"):
        have = {str(x.get("id")) for x in (out.get(key) or []) if isinstance(x, dict)}
        merged = list(out.get(key) or [])
        for item in extra.get(key) or []:
            if not isinstance(item, dict):
                continue
            iid = str(item.get("id"))
            if iid not in have:
                merged.append(item)
                have.add(iid)
        out[key] = merged
    return out


def parse_payload(sport: str, data: dict, *, games_only: bool = True) -> list[EventOdds]:
    events = data.get("events") or []
    markets = data.get("markets") or []
    selections = data.get("selections") or []
    leagues = data.get("leagues") or []
    competition = leagues[0].get("name") if leagues else None

    sels_by_market: dict[str, list[dict]] = {}
    for s in selections:
        mid = str(s.get("marketId") or "")
        sels_by_market.setdefault(mid, []).append(s)

    markets_by_event: dict[str, list[dict]] = {}
    for m in markets:
        eid = str(m.get("eventId") or "")
        markets_by_event.setdefault(eid, []).append(m)

    event_map = {str(e.get("id")): e for e in events}
    results: list[EventOdds] = []

    for eid, ev in event_map.items():
        name = str(ev.get("name") or eid)
        if games_only:
            low = name.lower()
            parts = ev.get("participants") or []
            if not any(x in low for x in ("@", " vs ", " v ")) and not parts:
                continue
            if parts and ("@" not in name and " vs " not in low):
                labels = [p.get("name") for p in parts if isinstance(p, dict) and p.get("name")]
                if len(labels) >= 2:
                    name = f"{labels[0]} @ {labels[1]}"

        start = ev.get("startEventDate") or ev.get("startDate")
        status = (ev.get("status") or "").upper()
        in_play_ev = status in ("STARTED", "LIVE", "INPROGRESS", "IN_PROGRESS")

        mlist: list[Market] = []
        for m in markets_by_event.get(eid, []):
            mid = str(m.get("id") or "")
            mname = str(m.get("name") or "")
            is_main = bool(m.get("main"))
            outs = sels_by_market.get(mid, [])
            sels: list[Selection] = []
            for o in outs:
                american = parse_american((o.get("displayOdds") or {}).get("american"))
                if american is None:
                    american = parse_american(o.get("oddsAmerican"))
                pts = o.get("points")
                try:
                    handicap = float(pts) if pts is not None else None
                except (TypeError, ValueError):
                    handicap = None
                label = str(o.get("label") or "")
                participants = o.get("participants") or []
                if participants and isinstance(participants[0], dict):
                    pname = participants[0].get("name")
                    if pname and pname not in label:
                        label = f"{pname} {label}".strip()
                sels.append(
                    Selection(
                        name=label,
                        american=american,
                        decimal=american_to_decimal(american),
                        handicap=handicap,
                        selection_id=str(o.get("id") or "") or None,
                    )
                )
            if not sels:
                continue
            mlist.append(
                Market(
                    market_id=mid,
                    name=mname,
                    market_type=str(m.get("marketType") or ""),
                    category=classify_market(mname, is_main),
                    in_play=in_play_ev,
                    selections=sels,
                )
            )

        counts = {"main": 0, "prop": 0, "other": 0, "total": len(mlist)}
        for m in mlist:
            counts[m.category] = counts.get(m.category, 0) + 1

        results.append(
            EventOdds(
                event_id=eid,
                name=name,
                start_time=str(start) if start else None,
                competition=competition,
                sport=sport,
                in_play=in_play_ev or any(m.in_play for m in mlist),
                markets=mlist,
                market_counts=counts,
            )
        )

    return results


def pick_prop_categories(data: dict, max_cats: int = 10) -> list[tuple[str, str]]:
    out: list[tuple[str, str]] = []
    for c in data.get("categories") or []:
        cid = str(c.get("id") or "")
        name = str(c.get("name") or "")
        low = name.lower()
        if low == "game lines":
            continue
        if any(h in low for h in PROP_CATEGORY_HINTS):
            out.append((cid, name))
    return out[:max_cats]


# ---------------------------------------------------------------------------
# Scrape
# ---------------------------------------------------------------------------

def scrape_sport(
    client: DraftKingsClient,
    sport: str,
    *,
    detail: bool = True,
    games_only: bool = True,
    max_events: Optional[int] = None,
    max_categories: int = 10,
    categories_filter: Optional[set[str]] = None,
) -> list[EventOdds]:
    key = sport.lower()
    if key not in LEAGUE_IDS:
        raise ValueError(f"unknown sport '{sport}'. known: {', '.join(sorted(LEAGUE_IDS))}")

    league_id = LEAGUE_IDS[key]
    log.info("league sport=%s id=%s", sport, league_id)
    data = client.league(league_id)

    if detail:
        for cid, cname in pick_prop_categories(data, max_cats=max_categories):
            try:
                log.info("category %s (%s)", cname, cid)
                extra = client.category(league_id, cid)
                data = merge_payloads(data, extra)
            except Exception as e:
                log.warning("category %s failed: %s", cid, e)

    events = parse_payload(sport, data, games_only=games_only)
    if max_events is not None:
        events = events[:max_events]

    if categories_filter:
        for e in events:
            e.markets = [m for m in e.markets if m.category in categories_filter]
            e.market_counts = {
                "main": sum(1 for m in e.markets if m.category == "main"),
                "prop": sum(1 for m in e.markets if m.category == "prop"),
                "other": sum(1 for m in e.markets if m.category == "other"),
                "total": len(e.markets),
            }

    return events


def scrape_many(
    sports: list[str],
    *,
    detail: bool = True,
    games_only: bool = True,
    max_events: Optional[int] = None,
    max_categories: int = 10,
    categories_filter: Optional[set[str]] = None,
    proxies: Optional[dict] = None,
    proxy_list: Optional[list[str]] = None,
    warm: bool = True,
) -> dict[str, list[dict]]:
    client = DraftKingsClient(proxies=proxies, proxy_list=proxy_list, warm=warm)
    out: dict[str, list[dict]] = {}
    for s in sports:
        try:
            events = scrape_sport(
                client,
                s,
                detail=detail,
                games_only=games_only,
                max_events=max_events,
                max_categories=max_categories,
                categories_filter=categories_filter,
            )
            out[s] = [asdict(e) for e in events]
            totals = {"main": 0, "prop": 0, "other": 0}
            for e in events:
                for k in totals:
                    totals[k] += e.market_counts.get(k, 0)
            log.info(
                "%s → %d events | markets main=%d prop=%d other=%d",
                s,
                len(events),
                totals["main"],
                totals["prop"],
                totals["other"],
            )
        except Exception as e:
            log.error("%s failed: %s", s, e)
            out[s] = []
    return out


# ---------------------------------------------------------------------------
# CLI
# ---------------------------------------------------------------------------

def main(argv: Optional[list[str]] = None) -> int:
    p = argparse.ArgumentParser(description="DraftKings live odds scraper (hardened sportscontent)")
    p.add_argument("-s", "--sport", action="append", default=[], help="nfl nba nhl mlb ncaaf ...")
    p.add_argument("--no-detail", action="store_true")
    p.add_argument("--include-futures", action="store_true")
    p.add_argument("--max-events", type=int, default=None)
    p.add_argument("--max-categories", type=int, default=10)
    p.add_argument("--mains-only", action="store_true")
    p.add_argument("--props-only", action="store_true")
    p.add_argument("-o", "--out", default="-")
    p.add_argument("--pretty", action="store_true")
    p.add_argument("--proxy", default=None, help="single proxy http://user:pass@host:port")
    p.add_argument(
        "--proxy-file",
        default=None,
        help="file with one proxy URL per line — rotated on 403/transport errors",
    )
    p.add_argument("--no-warm", action="store_true", help="skip homepage cookie warm-up")
    p.add_argument("-v", "--verbose", action="store_true")
    args = p.parse_args(argv)

    if args.verbose:
        log.setLevel(logging.DEBUG)

    sports = args.sport or ["nhl", "nba"]
    proxies = {"http": args.proxy, "https": args.proxy} if args.proxy else None
    proxy_list = None
    if args.proxy_file:
        with open(args.proxy_file, encoding="utf-8") as f:
            proxy_list = [ln.strip() for ln in f if ln.strip() and not ln.strip().startswith("#")]

    categories_filter = None
    if args.mains_only:
        categories_filter = {"main"}
    elif args.props_only:
        categories_filter = {"prop"}

    data = scrape_many(
        sports,
        detail=not args.no_detail,
        games_only=not args.include_futures,
        max_events=args.max_events,
        max_categories=args.max_categories,
        categories_filter=categories_filter,
        proxies=proxies,
        proxy_list=proxy_list,
        warm=not args.no_warm,
    )

    payload = {
        "source": "draftkings",
        "api": "sportscontent",
        "scraped_at": datetime.now(timezone.utc).isoformat(),
        "sports": data,
    }
    text = json.dumps(payload, indent=2 if args.pretty else None, ensure_ascii=False)

    if args.out == "-":
        sys.stdout.write(text)
        if not text.endswith("\n"):
            sys.stdout.write("\n")
    else:
        with open(args.out, "w", encoding="utf-8") as f:
            f.write(text)
        log.info("wrote %s", args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
