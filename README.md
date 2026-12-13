# Edgeline Picks And Props

What I need to do is re-create the mobile app I made my screen recording and did a video and I need to re-create it as a website. I need this website to like fully linked thing all the feature features single features and where it pulls information all the beds live all of that that type of stuff. It’s just a helper better whatever you go to call it.

This project was built with [Lovable](https://lovable.dev).

## Build with Lovable

Continue developing this project in the [Lovable editor](https://lovable.dev/projects/58897d28-e127-47b9-b2d8-f80d3f652c98).

- **Ship faster**: describe what you want to build and Lovable handles the code.
- **Stay in sync**: every change made in Lovable is committed straight to this repository.
- **Full ownership**: this code is yours. Push to `main` on GitHub and your changes sync back into Lovable, ready for your next prompt.

## Development

Prefer working locally? You need Node.js and npm — [install with nvm](https://github.com/nvm-sh/nvm#installing-and-updating).

```sh
git clone <this-repository-url>
cd <repository-name>
npm i
npm run dev
```


## Live odds (FanDuel / DraftKings) & school networks

The browser **never** calls FanDuel or DraftKings. Scrapers run on the **server** only.

- Use the **FanDuel** / **DraftKings** tabs on Games and Props — odds are **not mixed**.
- If you run `npm run dev` on a school laptop and the board stays empty, the **school network** is blocking outbound requests to sportsbook APIs from that machine.
- Fix: deploy the app (Vercel, Railway, a VPS) so scrapes run in the cloud, **or** set a proxy the server can use:

```bash
export SCRAPER_PROXY=http://127.0.0.1:7890   # any HTTP proxy that can reach the books + ESPN
npm run dev

# Proxy applies to FanDuel, DraftKings, and all ESPN stats calls (scoreboard, injuries, gamelogs).
```

Your laptop only needs to reach **your app’s URL**.


## Proxy / relay on Lovable

Lovable runs on cloud servers. `http://127.0.0.1:7890` will **never** work there.

### Option A — no proxy (default)
Leave secrets empty. Scrapers call FanDuel, DraftKings, and ESPN directly.

### Option B — Cloudflare relay (works with Lovable)
1. Deploy `relay-worker/` (`npx wrangler deploy`).
2. In Lovable → **Secrets** add:

```
SCRAPER_RELAY_URL = https://edgeline-scraper-relay.<you>.workers.dev
SCRAPER_RELAY_KEY = (optional) shared secret
```

3. Republish preview.

### Option C — classic HTTP proxy (Node only)
```
SCRAPER_PROXY = http://user:pass@host:port
```
Use on your own VPS / local Node. Cloudflare Workers often cannot open CONNECT tunnels.

Paste to Lovable:

```
Server scrapers use scraperFetch in src/lib/scraper-proxy.ts.
Prefer SCRAPER_RELAY_URL (query ?url=) for Lovable; optional SCRAPER_RELAY_KEY.
Never set SCRAPER_PROXY to 127.0.0.1 on Lovable.
Never use VITE_ prefix for these secrets.
```
