# STUMBLE CLUB

> The internet is bigger than your algorithm. — Get lost. Find something.

A human-curated, anonymous internet discovery platform. React + Vite + Tailwind on Cloudflare Pages,
Pages Functions API, D1 database, optional KV / R2 / Turnstile.

Target URL: **https://stumbleclub.pages.dev**

## Stack

| Layer | Tech |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind 4, Framer Motion, Lucide, self-hosted Space Grotesk / Inter / IBM Plex Mono |
| API | Cloudflare Pages Functions (`functions/`), one versioned router in `server/api.ts` (`/api/v1/*`) |
| Data | Cloudflare D1 (`migrations/0001_init.sql` schema, `0002_seed.sql` verified seed content) |
| Cache | Cloudflare KV `CACHE` (optional; falls back to in-isolate memory) |
| Media | Cloudflare R2 `MEDIA` (optional; enables image uploads on /create) |
| Abuse | Cloudflare Turnstile (optional), D1-backed rate limits, CSRF header check, moderation queue |

Durable Objects are **not** used: nothing needs real-time coordination yet (live activity is an aggregated count).

## Project layout

```
src/            React app (pages/, components/, lib/)
server/         API: router, sessions, security (SSRF/URL/rate limits), moderation, admin, SEO
functions/      Pages Functions entrypoints (api, /d/:slug, /t/:slug, /c/:slug, /daily/:date, /media, sitemap.xml)
migrations/     D1 schema + seed
public/         _headers (CSP etc), _routes.json, robots.txt, OG images, icons
tools/          seed verification, seed + OG generation, API smoke test
```

## Local development

```bash
npm install
cp .dev.vars.example .dev.vars          # set ADMIN_PASSWORD etc.
npm run db:migrate:local                # creates local D1 with schema + seed
npm run build && npm run dev:api        # full stack on http://127.0.0.1:8788
node tools/smoke-test.mjs               # 130 end-to-end API checks (uses .dev.vars passwords)
```

For UI work with hot reload: run `npm run dev:api` in one terminal and `npm run dev` in another (Vite proxies `/api`).

## Deploy to Cloudflare Pages (stumbleclub.pages.dev)

```bash
npx wrangler login
npx wrangler d1 create stumbleclub-db              # copy database_id into wrangler.toml
npm run db:migrate:remote                          # schema + seed on the real D1
npx wrangler pages project create stumbleclub --production-branch main
npx wrangler pages secret put ADMIN_PASSWORD --project-name stumbleclub      # 12+ chars
npx wrangler pages secret put IP_HASH_SALT --project-name stumbleclub        # random 32+ chars
npm run deploy
```

Optional extras:

```bash
# KV cache
npx wrangler kv namespace create CACHE        # then uncomment [[kv_namespaces]] in wrangler.toml
# R2 uploads
npx wrangler r2 bucket create stumbleclub-media   # then uncomment [[r2_buckets]]
# Turnstile: create a widget for stumbleclub.pages.dev in the dashboard, then
#   set TURNSTILE_SITE_KEY in wrangler.toml [vars] and:
npx wrangler pages secret put TURNSTILE_SECRET --project-name stumbleclub
# Second moderation role, Safe Browsing, extra blocked words
npx wrangler pages secret put MODERATOR_PASSWORD --project-name stumbleclub
npx wrangler pages secret put SAFE_BROWSING_KEY --project-name stumbleclub
```

## Environment

| Name | Kind | Required | Purpose |
|---|---|---|---|
| `DB` | D1 binding | yes | everything |
| `ADMIN_PASSWORD` | secret | yes (for /admin) | admin role login |
| `IP_HASH_SALT` | secret | yes in prod | salt for daily-rotating IP hashes used only for rate limits |
| `SITE_URL` | var | yes | canonical origin for meta tags / sitemap |
| `MODERATOR_PASSWORD` | secret | no | moderator role (moderate, cannot ban/feature/configure) |
| `TURNSTILE_SITE_KEY` / `TURNSTILE_SECRET` | var / secret | recommended | human check on submit, Unsent, Same Thought, admin login |
| `CACHE` | KV binding | no | shared cache for random pools, trending, activity |
| `MEDIA` | R2 binding | no | uploaded preview images (`/api/v1/uploads`, served at `/media/u/*`) |
| `SAFE_BROWSING_KEY` | secret | no | Google Safe Browsing check on submitted links |
| `EXTRA_BLOCKED_TERMS` | secret/var | no | comma-separated extra moderation terms |

## Seed content

`tools/candidates.json` → `tools/verify.mjs` (fetches every URL) → `tools/verified.json` →
`tools/make-seed.mjs` → `migrations/0002_seed.sql`. 76 discoveries were verified on 2026-12-14; sites that
were dead, had invalid TLS, or could not be confirmed were dropped. Seed items are attributed to
`stumble-club-curators`. `tools/make-og.mjs` pre-renders OG images for every seed discovery and trail.
