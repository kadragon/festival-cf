# Runbook

## Quick Start

### Prerequisites

- Node.js 22.19.0 or later in the 22.x line (`node --version`)
- pnpm 11.0.3 (`pnpm --version`), as used in CI
- A Cloudflare account for remote operations. After installation, check CLI access with `pnpm exec cf auth whoami`.
- data.go.kr service key with the subscriptions listed under *Source setup*

### Setup

```bash
pnpm install
cp .dev.vars.example .dev.vars
# Edit .dev.vars — add DATA_GO_KR_APIKEY value (URL-encoded)
```

### Verify

- `pnpm dev` → `http://localhost:3000` — Next.js dev server, hot reload
- `pnpm preview` → `http://localhost:8787` — Cloudflare Workers runtime preview

## Build & Dev

| Command | Purpose |
|---------|---------|
| `pnpm dev` | Next.js dev server (Node runtime, port 3000) |
| `pnpm preview` | Build + Workers runtime preview (port 8787) |
| `pnpm build` | Next.js production build only |
| `pnpm build:worker` | OpenNext → Workers bundle (output: `.open-next/`) |
| `pnpm cf:deployments` | List deployments for `festival` with the pinned Cloudflare CLI. Append `--dry-run` to inspect the request offline. |
| `pnpm cf-typegen` | Regenerate `CloudflareEnv` from the OpenNext Worker config and local environment |
| `pnpm test` | Vitest unit tests (`app/**/*.test.tsx`, `components/**/*.test.tsx`, `lib/**/*.test.ts`) |
| `pnpm run deploy` | Build worker + deploy to Cloudflare |

## Type Check

```bash
npx tsc --noEmit
```

Run `pnpm test`. Verify changes via `pnpm preview` + manual browser check.

## Deploy

### Environments

| Environment | Branch | Method |
|-------------|--------|--------|
| Production | `main` | Cloudflare Workers Builds (auto on push) |
| Manual | any | `pnpm run deploy` |

### Build Settings (Cloudflare Workers Builds)

- **Build command**: `pnpm run build:worker`
- **Deploy command**: `npx wrangler deploy` (Workers Builds runs the project dependency)
- **Node version**: Set `NODE_VERSION=22` in the dashboard. Use Node.js 22.x from 22.19.0 onward.

Use `pnpm exec cf` for account and deployment queries. To inspect the build settings, find the exact `festival` script's ID with `pnpm exec cf workers scripts search --name festival`, then run `pnpm exec cf builds workers get <id>`.

Keep `wrangler.jsonc` as the single Worker configuration. OpenNext uses Wrangler for the dev proxy, build, preview and deployment. `cf migrate` does not support OpenNext, and `cf workers types` requires `cloudflare.config.ts`. Keep using `pnpm cf-typegen` for the adapter's `CloudflareEnv` interface.

### Secrets

Production env vars → Cloudflare dashboard → Settings → Variables and Secrets → **Secret** type:

| Variable | Required | Purpose |
|----------|----------|---------|
| `DATA_GO_KR_APIKEY` | Yes | data.go.kr service key (URL-encoded) for the standard datasets and direct access |
| `KOPIS_API_KEY` | No | KOPIS service key. Performances from KOPIS are off without it |
| `OPEN_DATA_API_PROXY_URL` | Together with key | Proxy origin for KCISA, without a dataset path |
| `OPEN_DATA_X_API_KEY` | Together with URL | Proxy auth header |

`OPEN_DATA_API_PROXY_URL` and `OPEN_DATA_X_API_KEY` must both be set or neither.

KCISA uses the proxy first and direct access after a timeout or HTTP 5xx. TourAPI, the standard datasets and KOPIS are always called directly, with one retry after a timeout or HTTP 5xx.

### Source setup

The site works with any subset. A source that is not ready shows as `error` or `disabled` in `sources` of `/api/festivals`.

1. **TourAPI**: subscribe the key to [15101578](https://www.data.go.kr/data/15101578/openapi.do) with the system type "서버구축", because the Worker stores the responses in KV. The Worker calls it directly, so opendata-proxy needs no route for it.
2. **Standard datasets**: subscribe `DATA_GO_KR_APIKEY` to [15013104](https://www.data.go.kr/data/15013104/standard.do) and [15013106](https://www.data.go.kr/data/15013106/standard.do). Approval is automatic.
3. **KOPIS**: apply for a key at [kopis.or.kr](https://www.kopis.or.kr/por/cs/openapi/openApiInfo.do) and add it as the `KOPIS_API_KEY` secret.
4. **KCISA** needs nothing. Its list ends on 2027-02-12. Have at least TourAPI running before that day, or the list will hold only the remaining sources.

A failed source is retried after 10 minutes, so wait that long after a change.

Smoke test: open `/api/festivals?area=서울`, check that every configured source is `ok` or `empty`, and open one `contentid` of each prefix at `/festivals/<contentid>`. The list returns HTTP 502 and the home page shows a retry link only when no source has data.

## Failure Modes

| Symptom | Likely cause | Fix |
|---------|-------------|-----|
| `DATA_GO_KR_APIKEY not configured` | Missing env var | Check `.dev.vars` or CF dashboard |
| Both proxy vars must be set together | One of the pair missing | Set both or remove both |
| `TourAPI HTTP 403 reason 30`, `… standard data HTTP 403 reason 30` | Key not registered for that dataset | Apply for the dataset on data.go.kr (see *Source setup*). 20 is access denied, 22 the daily limit, 31 an expired key |
| `KOPIS result 02` | KOPIS key unknown or expired | Renew the key. It lapses after 1 year, or 3 months without use |
| `… stopped at the page limit`, and the home page says that events of a source may be missing | More rows than the adapter reads | Raise `MAX_PAGES` within the subrequest limit |
| TypeScript errors in `cloudflare-env.d.ts` | Missing CF type gen | Run `pnpm cf-typegen` |
| Build fails with "not supported in Workers" | Node-only API used | Check CF Workers compat |

## _workspace/ Convention

Intermediate agent artifacts live under `_workspace/` at repo root.
Naming: `{phase:02d}_{agent}_{artifact}.{ext}`

Preserve across sessions — enables partial re-run without full restart.
Remove only on explicit "reset" request.
