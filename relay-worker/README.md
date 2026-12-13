# Edgeline scraper relay

Tiny Cloudflare Worker so Lovable can reach FanDuel / DraftKings / ESPN when direct egress is blocked or fingerprinted.

## Deploy

```bash
cd relay-worker
npm i
npx wrangler login
npx wrangler deploy
```

Optional lock:

```bash
npx wrangler secret put RELAY_KEY
# enter a random string
```

## Lovable Secrets (Project → Secrets)

| Name | Value |
|------|--------|
| `SCRAPER_RELAY_URL` | `https://edgeline-scraper-relay.YOUR_SUBDOMAIN.workers.dev` |
| `SCRAPER_RELAY_KEY` | same string as `RELAY_KEY` (if you set one) |

Do **not** use `VITE_` prefix. Do **not** set `SCRAPER_PROXY=http://127.0.0.1:...` on Lovable.
