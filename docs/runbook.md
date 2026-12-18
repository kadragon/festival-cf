# Runbook

## Quick Start

### Prerequisites

- Node.js 20+ (`node --version`)
- pnpm (`pnpm --version`)
- Cloudflare account + Wrangler auth (`wrangler whoami`)
- Service key activated for [KCISA dataset 15138937](https://www.data.go.kr/data/15138937/openapi.do)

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
| `pnpm test` | Vitest unit tests (`lib/**/*.test.ts`) |
| `pnpm deploy` | Build worker + deploy to Cloudflare |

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
| Manual | any | `pnpm deploy` |

### Build Settings (Cloudflare Workers Builds)

- **Build command**: `pnpm run build:worker`
- **Node version**: `20` (set `NODE_VERSION=20` env var in dashboard)

### Secrets

Production env vars → Cloudflare dashboard → Settings → Variables and Secrets → **Secret** type:

| Variable | Required | Purpose |
|----------|----------|---------|
| `DATA_GO_KR_APIKEY` | Yes (direct mode) | KCISA service key (URL-encoded) |
| `OPEN_DATA_API_PROXY_URL` | Together with key | Proxy origin without a dataset path |
| `OPEN_DATA_X_API_KEY` | Together with URL | Proxy auth header |

`OPEN_DATA_API_PROXY_URL` and `OPEN_DATA_X_API_KEY` must both be set or neither.
Both transports use `/B553457/cultureinfo/area2` and `/B553457/cultureinfo/detail2`. Each request times out after five seconds. With both modes configured, a proxy timeout or HTTP 5xx triggers one direct attempt. Direct egress may be restricted on Workers. Check both paths separately if the list fails.

Smoke test: open `/api/festivals?area=서울` and use a returned `contentid` in `/festivals/<contentid>`. An empty list is valid. A provider failure returns HTTP 502 from the route and a retry link on the home page.

## Failure Modes

| Symptom | Likely cause | Fix |
|---------|-------------|-----|
| `DATA_GO_KR_APIKEY not configured` | Missing env var | Check `.dev.vars` or CF dashboard |
| Both proxy vars must be set together | One of the pair missing | Set both or remove both |
| Invalid KCISA XML | Gateway error or unsupported JSON option | Omit `_type=json` and check for XML resultCode `00` |
| TypeScript errors in `cloudflare-env.d.ts` | Missing CF type gen | Run `pnpm cf-typegen` |
| Build fails with "not supported in Workers" | Node-only API used | Check CF Workers compat |

## _workspace/ Convention

Intermediate agent artifacts live under `_workspace/` at repo root.
Naming: `{phase:02d}_{agent}_{artifact}.{ext}`

Preserve across sessions — enables partial re-run without full restart.
Remove only on explicit "reset" request.
