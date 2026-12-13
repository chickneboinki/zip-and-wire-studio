#!/usr/bin/env python3
"""
fanduel_odds_scraper.py
Production FanDuel Sportsbook odds collector for betting apps.

Endpoints (public web client):
  content-managed-page?customPageId={sport}
  event-page?eventId={id}&tab=popular   # full board incl player props

Hardening (same stack as draftkings scraper):
  - multi-region failover (nj/il/pa/mi/va/wv/in/...)
  - rotating Chrome fingerprints
  - session warm-up
  - exponential backoff + full jitter
  - adaptive throttle
  - soft circuit-breaker per host
  - gzip / keep-alive / real browser headers
  - empty-body / partial-JSON retry
  - optional rotating proxy list

lang: Python 3.10+  |  deps: requests
"""

from __future__ import annotations

import argparse
import json
import logging
import random
import re
import sys
import time
from dataclasses import asdict, dataclass, field
from datetime import datetime, timezone
from email.utils import parsedate_to_datetime
from typing import Any, Optional
from urllib.parse import urlencode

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

AK = "FhMFpcPWXMeyZxOx"
REGIONS = ["nj", "il", "pa", "mi", "va", "wv", "in", "az", "co", "ct"]
DEFAULT_REGION = "nj"

SPORT_PAGES = {
    "nfl": "nfl", "nba": "nba", "nhl": "nhl", "mlb": "mlb",
    "ncaaf": "ncaaf", "cfb": "ncaaf", "ncaab": "ncaab", "cbb": "ncaab",
    "ufc": "ufc", "mma": "ufc", "soccer": "soccer", "epl": "soccer",
    "tennis": "tennis", "golf": "golf", "pga": "golf", "wnba": "wnba",
    "boxing": "boxing",
}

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
]

_MAIN_RE = re.compile(
    r"^(moneyline|spread|puck\s*line|point\s*spread|run\s*line|"
    r"total\s*(points|goals|runs)?|game\s*total|"
    r"handicap|match\s*odds|draw\s*no\s*bet)$",
    re.I,
)
_PROP_HINTS = (
    "player", "anytime", "scorer", "shots", "assists", "points", "rebounds",
    "threes", "3pt", "yards", "passing", "rushing", "receiving", "touchdown",
    "saves", "hits", "strikeouts", "home run", "to score", "first goal",
    "last goal", "goal scorer", "double double", "triple double",
)

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s", datefmt="%H:%M:%S")
log = logging.getLogger("fd")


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


def full_jitter(base: float, cap: float) -> float:
    return random.uniform(0.0, min(cap, max(0.05, base)))


class HostHealth:
    def __init__(self, fail_threshold: int = 3, cool_seconds: float = 45.0):
        self.fail_threshold = fail_threshold
        self.cool_seconds = cool_seconds
        self._fails: dict[str, int] = {}
        self._open_until: dict[str, float] = {}

    def allow(self, host: str) -> bool:
        return time.time() >= self._open_until.get(host, 0.0)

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


class FanDuelClient:
    def __init__(
        self,
        region: str = DEFAULT_REGION,
        timeout: float = 30.0,
        min_delay: float = 0.45,
        max_delay: float = 1.2,
        max_retries: int = 5,
        proxies: Optional[dict] = None,
        proxy_list: Optional[list[str]] = None,
        warm: bool = True,
    ):
        self.region = region
        self.timeout = timeout
        self.min_delay = min_delay
        self.max_delay = max_delay
        self.max_retries = max_retries
        self.proxies = proxies
        self.proxy_list = list(proxy_list or [])
        self._proxy_idx = 0
        self._last = 0.0
        self._fp = random.choice(FINGERPRINTS)
        self._health = HostHealth()
        self._delay_scale = 1.0
        self._req_count = 0
        self._rotate_every = random.randint(10, 18)
        self._working_region: Optional[str] = None

        if requests is not None:
            self.session = requests.Session()
            if HTTPAdapter and Retry:
                retry = Retry(
                    total=2, connect=2, read=0, backoff_factor=0.4,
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

    def _base(self, region: Optional[str] = None) -> str:
        r = region or self._working_region or self.region
        return f"https://sbapi.{r}.sportsbook.fanduel.com/api"

    def _rotate_fingerprint(self) -> None:
        self._fp = random.choice(FINGERPRINTS)

    def _headers(self) -> dict:
        fp = self._fp
        return {
            "User-Agent": fp["ua"],
            "Accept": "application/json, text/plain, */*",
            "Accept-Language": "en-US,en;q=0.9",
            "Accept-Encoding": "gzip, deflate",
            "Origin": "https://sportsbook.fanduel.com",
            "Referer": "https://sportsbook.fanduel.com/",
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
            log.info("proxy rotated → %d", self._proxy_idx)

    def _throttle(self) -> None:
        target = min(8.0, random.uniform(self.min_delay, self.max_delay) * self._delay_scale)
        wait = target - (time.time() - self._last)
        if wait > 0:
            time.sleep(wait)
        self._last = time.time()

    def _on_success(self) -> None:
        self._delay_scale = max(1.0, self._delay_scale * 0.92)

    def _on_stress(self, factor: float = 1.35) -> None:
        self._delay_scale = min(4.0, self._delay_scale * factor)

    def _warm_session(self) -> None:
        try:
            self.session.get(
                "https://sportsbook.fanduel.com/",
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
        except Exception as e:
            log.debug("warm failed: %s", e)

    def _host_of(self, url: str) -> str:
        try:
            return url.split("/")[2]
        except IndexError:
            return url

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

    def get_json(self, path: str, params: dict, region: Optional[str] = None) -> dict:
        params = {**params, "_ak": AK}
        regions_try = []
        if region:
            regions_try = [region]
        elif self._working_region:
            regions_try = [self._working_region] + [r for r in REGIONS if r != self._working_region]
        else:
            regions_try = [self.region] + [r for r in REGIONS if r != self.region]

        last_err: Optional[Exception] = None
        for reg in regions_try:
            url = f"{self._base(reg)}{path}?{urlencode(params)}"
            host = self._host_of(url)
            if not self._health.allow(host):
                continue
            for attempt in range(1, self.max_retries + 1):
                self._req_count += 1
                if self._req_count % self._rotate_every == 0:
                    self._rotate_fingerprint()
                    self._rotate_every = random.randint(10, 18)
                self._throttle()
                try:
                    if self.session is not None and requests is not None:
                        r = self.session.get(
                            url,
                            headers=self._headers(),
                            timeout=(min(10.0, self.timeout), self.timeout),
                            proxies=self._current_proxies(),
                        )
                        status, text, hdrs = r.status_code, r.text or "", dict(r.headers)
                    else:
                        import urllib.request
                        req = urllib.request.Request(url, headers=self._headers())
                        with urllib.request.urlopen(req, timeout=self.timeout) as resp:
                            status = getattr(resp, "status", 200)
                            text = resp.read().decode("utf-8", errors="replace")
                            hdrs = dict(resp.headers)
                except Exception as e:
                    last_err = e
                    self._on_stress(1.5)
                    self._health.failure(host)
                    time.sleep(full_jitter(0.6 * (2 ** (attempt - 1)), 12.0))
                    if attempt >= 2:
                        self._rotate_fingerprint()
                        self._rotate_proxy()
                    continue

                if status == 200 and text.strip().startswith(("{", "[")):
                    try:
                        data = json.loads(text)
                    except json.JSONDecodeError as e:
                        last_err = e
                        self._on_stress(1.25)
                        time.sleep(full_jitter(0.5 * attempt, 6.0))
                        continue
                    self._health.success(host)
                    self._working_region = reg
                    self._on_success()
                    return data

                if status == 429:
                    ra = self._parse_retry_after(hdrs)
                    wait = ra if ra is not None else full_jitter(2.0 * (2 ** (attempt - 1)), 30.0)
                    self._on_stress(1.8)
                    log.warning("429 — sleep %.1fs", wait)
                    time.sleep(wait)
                    last_err = RuntimeError("429")
                    continue

                if status in (403, 401, 407):
                    self._health.failure(host)
                    self._on_stress(1.6)
                    self._rotate_fingerprint()
                    self._rotate_proxy()
                    time.sleep(full_jitter(1.5 * (2 ** (attempt - 1)), 20.0))
                    last_err = RuntimeError(f"HTTP {status}")
                    # try next region after a couple hard blocks
                    if attempt >= 2:
                        break
                    continue

                if status >= 500:
                    self._on_stress(1.4)
                    time.sleep(full_jitter(0.8 * (2 ** (attempt - 1)), 15.0))
                    last_err = RuntimeError(f"HTTP {status}")
                    continue

                last_err = RuntimeError(f"HTTP {status} empty={not text.strip()}")
                time.sleep(full_jitter(0.5 * attempt, 6.0))

        raise RuntimeError(f"exhausted FanDuel retries: {last_err}")

    def content_page(self, custom_page_id: str) -> dict:
        return self.get_json(
            "/content-managed-page",
            {
                "currencyCode": "USD",
                "exchangeLocale": "en_US",
                "includePrices": "true",
                "language": "en",
                "regionCode": "NAMERICA",
                "timezone": "America/New_York",
                "page": "CUSTOM",
                "customPageId": custom_page_id,
            },
        )

    def event_page(self, event_id: str | int, tab: str = "popular") -> dict:
        params = {
            "currencyCode": "USD",
            "exchangeLocale": "en_US",
            "includePrices": "true",
            "language": "en",
            "priceHistory": "0",
            "regionCode": "NAMERICA",
            "eventId": str(event_id),
        }
        if tab:
            params["tab"] = tab
        return self.get_json("/event-page", params)


def _american(runner: dict) -> Optional[int]:
    odds = runner.get("winRunnerOdds") or {}
    ad = odds.get("americanDisplayOdds") or {}
    v = ad.get("americanOddsInt")
    if v is None:
        v = ad.get("americanOdds")
    try:
        return int(v) if v is not None else None
    except (TypeError, ValueError):
        return None


def _decimal(runner: dict) -> Optional[float]:
    odds = runner.get("winRunnerOdds") or {}
    true = odds.get("trueOdds") or {}
    dec = (true.get("decimalOdds") or {}).get("decimalOdds")
    try:
        return float(dec) if dec is not None else None
    except (TypeError, ValueError):
        return None


def _handicap(runner: dict) -> Optional[float]:
    h = runner.get("handicap")
    try:
        return float(h) if h is not None else None
    except (TypeError, ValueError):
        return None


def classify_market(name: str, market_type: str = "") -> str:
    n = (name or "").strip()
    if _MAIN_RE.match(n):
        return "main"
    low = n.lower()
    if any(h in low for h in _PROP_HINTS):
        return "prop"
    if any(x in low for x in ("alt ", "alternate", "period", "quarter", "half", "1st", "2nd", "3rd")):
        return "other"
    return "other"


def parse_market(mid: str, raw: dict) -> Market:
    sels = [
        Selection(
            name=str(r.get("runnerName") or r.get("name") or ""),
            american=_american(r),
            decimal=_decimal(r),
            handicap=_handicap(r),
            selection_id=str(r.get("selectionId") or r.get("runnerId") or "") or None,
        )
        for r in (raw.get("runners") or [])
    ]
    name = str(raw.get("marketName") or "")
    mtype = str(raw.get("marketType") or "")
    return Market(
        market_id=str(mid),
        name=name,
        market_type=mtype,
        category=classify_market(name, mtype),
        in_play=bool(raw.get("inPlay")),
        selections=sels,
    )


def parse_event_bundle(sport: str, event_id: str, event_raw: dict, markets_raw: dict, competitions: dict) -> EventOdds:
    comp_id = str(event_raw.get("competitionId") or "")
    comp_name = None
    if comp_id and competitions:
        c = competitions.get(comp_id) or competitions.get(int(comp_id) if comp_id.isdigit() else comp_id)
        if isinstance(c, dict):
            comp_name = c.get("name")
    markets = [parse_market(mid, m) for mid, m in markets_raw.items()]
    counts = {"main": 0, "prop": 0, "other": 0, "total": len(markets)}
    for m in markets:
        counts[m.category] = counts.get(m.category, 0) + 1
    return EventOdds(
        event_id=str(event_id),
        name=str(event_raw.get("name") or ""),
        start_time=event_raw.get("openDate"),
        competition=comp_name,
        sport=sport,
        in_play=any(m.in_play for m in markets),
        markets=markets,
        market_counts=counts,
    )


def is_match_event(name: str) -> bool:
    n = (name or "").lower()
    return "@" in n or " vs " in n or " v " in n


def scrape_sport(
    client: FanDuelClient,
    sport: str,
    *,
    detail: bool = True,
    games_only: bool = True,
    max_events: Optional[int] = None,
    tab: str = "popular",
    categories: Optional[set[str]] = None,
) -> list[EventOdds]:
    page_id = SPORT_PAGES.get(sport.lower(), sport.lower())
    log.info("content-managed-page sport=%s page=%s", sport, page_id)
    data = client.content_page(page_id)
    atts = data.get("attachments") or {}
    events = atts.get("events") or {}
    list_markets = atts.get("markets") or {}
    competitions = atts.get("competitions") or {}

    results: list[EventOdds] = []
    count = 0
    for eid, ev in events.items():
        name = str(ev.get("name") or "")
        if games_only and not is_match_event(name):
            continue
        count += 1
        if max_events is not None and count > max_events:
            break
        if detail:
            try:
                log.info("event-page tab=%s %s %s", tab, eid, name)
                ep = client.event_page(eid, tab=tab)
                ep_atts = ep.get("attachments") or {}
                ep_events = ep_atts.get("events") or {}
                ep_markets = ep_atts.get("markets") or {}
                ep_comps = ep_atts.get("competitions") or competitions
                ev2 = ep_events.get(str(eid)) or ep_events.get(eid) or ev
                if not ep_markets:
                    ep_markets = list_markets
                parsed = parse_event_bundle(sport, str(eid), ev2, ep_markets, ep_comps)
            except Exception as e:
                log.warning("event %s failed: %s — list fallback", eid, e)
                parsed = parse_event_bundle(sport, str(eid), ev, list_markets, competitions)
        else:
            parsed = parse_event_bundle(sport, str(eid), ev, list_markets, competitions)
        if categories:
            parsed.markets = [m for m in parsed.markets if m.category in categories]
            parsed.market_counts = {
                "main": sum(1 for m in parsed.markets if m.category == "main"),
                "prop": sum(1 for m in parsed.markets if m.category == "prop"),
                "other": sum(1 for m in parsed.markets if m.category == "other"),
                "total": len(parsed.markets),
            }
        results.append(parsed)
    return results


def scrape_many(
    sports: list[str],
    *,
    region: str = DEFAULT_REGION,
    detail: bool = True,
    games_only: bool = True,
    max_events: Optional[int] = None,
    tab: str = "popular",
    categories: Optional[set[str]] = None,
    proxies: Optional[dict] = None,
    proxy_list: Optional[list[str]] = None,
    warm: bool = True,
) -> dict[str, list[dict]]:
    client = FanDuelClient(region=region, proxies=proxies, proxy_list=proxy_list, warm=warm)
    out: dict[str, list[dict]] = {}
    for s in sports:
        try:
            events = scrape_sport(
                client, s, detail=detail, games_only=games_only,
                max_events=max_events, tab=tab, categories=categories,
            )
            out[s] = [asdict(e) for e in events]
            totals = {"main": 0, "prop": 0, "other": 0}
            for e in events:
                for k in totals:
                    totals[k] += e.market_counts.get(k, 0)
            log.info("%s → %d events | main=%d prop=%d other=%d", s, len(events), totals["main"], totals["prop"], totals["other"])
        except Exception as e:
            log.error("%s failed: %s", s, e)
            out[s] = []
    return out


def main(argv: Optional[list[str]] = None) -> int:
    p = argparse.ArgumentParser(description="FanDuel live odds scraper (hardened)")
    p.add_argument("-s", "--sport", action="append", default=[])
    p.add_argument("--region", default=DEFAULT_REGION)
    p.add_argument("--tab", default="popular")
    p.add_argument("--no-detail", action="store_true")
    p.add_argument("--include-futures", action="store_true")
    p.add_argument("--max-events", type=int, default=None)
    p.add_argument("--mains-only", action="store_true")
    p.add_argument("--props-only", action="store_true")
    p.add_argument("-o", "--out", default="-")
    p.add_argument("--pretty", action="store_true")
    p.add_argument("--proxy", default=None)
    p.add_argument("--proxy-file", default=None)
    p.add_argument("--no-warm", action="store_true")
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
    categories = {"main"} if args.mains_only else ({"prop"} if args.props_only else None)

    data = scrape_many(
        sports, region=args.region, detail=not args.no_detail,
        games_only=not args.include_futures, max_events=args.max_events,
        tab=args.tab, categories=categories, proxies=proxies,
        proxy_list=proxy_list, warm=not args.no_warm,
    )
    payload = {
        "source": "fanduel",
        "region": args.region,
        "tab": args.tab,
        "scraped_at": datetime.now(timezone.utc).isoformat(),
        "sports": data,
    }
    text = json.dumps(payload, indent=2 if args.pretty else None, ensure_ascii=False)
    if args.out == "-":
        sys.stdout.write(text + ("" if text.endswith("\n") else "\n"))
    else:
        open(args.out, "w", encoding="utf-8").write(text)
        log.info("wrote %s", args.out)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
