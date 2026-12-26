# Architecture

## Stack

| Layer | Technology |
|-------|-----------|
| Language | TypeScript 5.x |
| Framework | Next.js 16, App Router |
| Runtime target | Cloudflare Workers via `@opennextjs/cloudflare` |
| Styling | Tailwind CSS v4 |
| Package manager | pnpm |
| External APIs | TourAPI, two national standard datasets, KOPIS, and KCISA until 2027-02-11 |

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
  tourApi.ts           # Entry point: merged list, pages, detail by ID
  sources/             # One adapter per source, shared transport and types
  snapshot.ts          # Last good collection per source (KV + memory)
  merge.ts             # Duplicate rules
  festivals.ts         # Schedule filters, calendar counts, posters and groups
  festivalFeed.ts      # Browser side: further pages, list changes, repeated events
  areaCodes.ts         # Area code → label mapping
  date.ts              # Date formatting helpers
  useToday.tsx         # Browser side: the current KST day, one timer for every reader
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

- `lib/sources/` is the **only** place that fetches from an upstream API. Route handlers and components call `lib/tourApi.ts` functions, never raw fetch.
- `app/api/` route handlers handle CORS/proxy concerns; they do not contain business logic.
- `components/` hold pure UI — no direct API calls, no env access.
- `lib/` must never import from `app/` or `components/`.

## Data Access

Entry point: `lib/tourApi.ts`. Pattern:

```
fetchFestivals(area)          → { items: FestivalItem[], sources: SourceStatus[], today, version }
festivalPage(items, page)     → { items, hasMore }   (50 per page)
fetchFestivalDetail(id)       → found (detail, storedAt) | missing | retired
```

`GET /api/festivals` returns one page plus `sources` and the list `version`. `GET /api/festivals/<id>` returns `{ common, storedAt }`, 404 for a missing event and 410 for a KCISA link after the portal closes.

IDs are `tour-…`, `fstvl-…`, `kopis-…`, `event-…` or bare digits for KCISA. The prefix alone selects the source, and an ID is never tried against another one. Dates are YYYYMMDD strings and regions are the labels in `lib/areaCodes.ts`.

[design/multi-source-events.md](design/multi-source-events.md) covers source limits, refresh times, merge rules and source states.

Home defaults to `date=weekend`. The page and feed share `area`, `date` (today, weekend, next, all), `day` (YYYYMMDD within the strip) and `kind` (festival or performance). A day overrides a preset until deselected. Apply these filters before cutting pages. A plain list API request still returns the original all-dates order. With `group` (0, 1 or 2 in display order), page 1 contains up to four rows and subsequent pages contain up to twenty. Grouped responses include the full filtered calendar in `summary`. Requests without a group keep the 50-row page size.

Env reading: `readEnv()` in `lib/sources/transport.ts` tries `getCloudflareContext({ async: true })` first (CF Workers), falls back to `process.env` (Node dev server). The result is cached.

## Key Abstractions

1. **Dual-runtime env** — The same source code runs on both Next.js dev server (Node) and Cloudflare Workers. `readEnv()` handles the difference.
2. **Proxy mode** — Set `OPEN_DATA_API_PROXY_URL` + `OPEN_DATA_X_API_KEY` together to route KCISA calls through a proxy. `DATA_GO_KR_APIKEY` covers TourAPI and the standard datasets, which are always called directly, and the KCISA fallback.
3. **Server components by default** — All `components/*.tsx` are React Server Components unless they carry `"use client"`.
4. **OpenNext adapter** — `open-next.config.ts` + `wrangler.jsonc` translate the Next.js build into a Workers bundle.
