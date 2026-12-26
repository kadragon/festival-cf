# Festival Korea Agent Rules

Next.js 16 (App Router) + Cloudflare Workers app — Korean festival and performance data from TourAPI, KOPIS, two national standard datasets and, until 2027-02-11, KCISA.

## Docs Index

| File | When to read |
|------|-------------|
| `docs/architecture.md` | Before modifying module structure or API layer |
| `docs/conventions.md` | Before writing components, API routes, or lib functions |
| `docs/runbook.md` | For build, preview, deploy commands and troubleshooting |
| `docs/workflows.md` | When starting any implementation cycle |
| `docs/eval-criteria.md` | Before grading a feature / writing a Sprint Contract |

## Golden Principles

1. **API keys never in source** — `DATA_GO_KR_APIKEY`, `OPEN_DATA_X_API_KEY`, `KOPIS_API_KEY` always from env. Committing any of them is an immediate security incident.
2. **All event data through `lib/tourApi.ts`** — Upstream requests live only in `lib/sources/`. No direct fetch from components, pages, or route handlers.
3. **Status check before parsing** — Every fetch in `lib/sources/` must verify the HTTP status and then the result code. KOPIS and data.go.kr also send errors as HTTP 200, and errors can contain HTML.
4. **Server components by default** — `"use client"` only for browser APIs or event handlers; never for data fetching.
5. **Agent Integrity Principle** — Value not read from a file or command output this session → write `[unknown — read {source} to verify]`. Never guess port numbers, env var names, API paths, field names, or version strings.

## Delegation

| Trigger (objective) | Action | Gate |
|---------------------|--------|------|
| First edit in `lib/tourApi.ts` this session | Read full file before any changes | Mandatory, blocking |
| Change spans `app/` + `lib/` + `components/` (≥3 dirs) | Complete plan step in `docs/workflows.md` first | Mandatory, blocking |
| Same failure ×2 | Call `advisor` tool | Mandatory, blocking |
| Feature complete | Self-review against golden principles before commit | Mandatory |

## Token Economy

1. Don't re-read files already read this session — check diff/region only.
2. Run independent tool calls in parallel (reads, greps, globs).
3. Don't restate what the user just said.

## Working with Existing Code

- `lib/tourApi.ts` merges the sources; `lib/sources/transport.ts` reads env in both runtimes (CF `getCloudflareContext` + `process.env`)
- `components/` are server components by default — check for `"use client"` before assuming browser context
- Tailwind CSS v4: no `tailwind.config.js`; configured via `postcss.config.mjs` + CSS `@import`
- `pnpm preview` builds + runs Workers runtime locally on `http://localhost:8787`
- Proxy mode: `OPEN_DATA_API_PROXY_URL` + `OPEN_DATA_X_API_KEY` must be set together or not at all

## Language Policy

Code, commits, docs: English. User-facing strings: Korean (hardcoded — no i18n library used).

## Maintenance

Update this file **only** when ALL of the following are true:

1. Information is not directly discoverable from code, config, or manifests
2. It is operationally significant — affects build, test, deploy, or runtime safety
3. It would likely cause agent mistakes if undocumented
4. It is stable and not task-specific

Never add architecture summaries, directory overviews, style conventions enforced by tooling, or temporary/task-specific instructions. Prefer modifying or removing outdated entries over appending. When unsure, add an inline `TODO:` comment rather than inventing guidance.

Size budget: target ≤100 lines (hard warn >200). Move long content to `docs/*.md` with a pointer line here.

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->

<!-- BEGIN:nextjs-agent-upgrade -->

## Next.js upgrade reminders

Upgrade reminders emitted by this project's installed Next.js CLI during `next dev` or `next build` are part of the `experimental.agentUpgrade` workflow. Follow these reminders' instructions while respecting user instructions declining upgrades.

<!-- END:nextjs-agent-upgrade -->
