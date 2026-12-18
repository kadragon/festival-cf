# Architecture

## Stack

| Layer | Technology |
|-------|-----------|
| Language | TypeScript 5.x |
| Framework | Next.js 16, App Router |
| Runtime target | Cloudflare Workers via `@opennextjs/cloudflare` |
| Styling | Tailwind CSS v4 |
| Package manager | pnpm |
| External API | 한국문화정보원 한눈에보는문화정보조회서비스 (`B553457/cultureinfo`) |

## Source Layout

```
app/
  api/festivals/       # Route handlers (server-side API proxies)
  festivals/[contentId]/ # Detail page
  globals.css          # Tailwind v4 entry + CSS variables
  layout.tsx           # Root layout
  page.tsx             # Home page (festival list)
components/            # Shared React components (all server by default)
lib/
  tourApi.ts           # All KCISA calls; env reading; types
  areaCodes.ts         # Area code → label mapping
  date.ts              # Date formatting helpers
  cn.ts                # clsx + tailwind-merge utility
public/                # Static assets
```

## Layer Rules

### Dependency Direction

```
app/ → components/ → lib/
         (UI)        (logic + data)
```

Upper layers import lower layers, never reverse.

### Boundaries

- `lib/tourApi.ts` is the **only** file that fetches from `apis.data.go.kr`. Route handlers and components call `lib/tourApi.ts` functions, never raw fetch.
- `app/api/` route handlers handle CORS/proxy concerns; they do not contain business logic.
- `components/` hold pure UI — no direct API calls, no env access.
- `lib/` must never import from `app/` or `components/`.

## Data Access

Single module: `lib/tourApi.ts`. Pattern:

```
fetchFestivalList(area, page) → { items: FestivalItem[], hasMore }
fetchFestivalDetail(seq)      → FestivalDetail | null
```

KCISA [dataset 15138937](https://www.data.go.kr/data/15138937/openapi.do) serves XML.
`area2` returns current and future events together (`serviceTp=B`, `sortStdr=1`, optional Korean `sido`). The first 50 records feed the home tiers and weekend filter. Subsequent pages use the same order. The list maps `seq` to `contentid` and keeps dates as YYYYMMDD strings. Old provider IDs are not portable.
`detail2` supplies the hero and event information in one request. The detail route returns `{ common }` and a missing record returns HTTP 404.

Env reading: `readEnv()` tries `getCloudflareContext({ async: true })` first (CF Workers), falls back to `process.env` (Node dev server). Both paths cached.

## Key Abstractions

1. **Dual-runtime env** — Same `lib/tourApi.ts` code runs on both Next.js dev server (Node) and Cloudflare Workers. `readEnv()` handles the difference.
2. **Proxy mode** — Set `OPEN_DATA_API_PROXY_URL` + `OPEN_DATA_X_API_KEY` together to route KCISA calls through a proxy. Use `DATA_GO_KR_APIKEY` for direct access.
3. **Server components by default** — All `components/*.tsx` are React Server Components unless they carry `"use client"`.
4. **OpenNext adapter** — `open-next.config.ts` + `wrangler.jsonc` translate the Next.js build into a Workers bundle.
