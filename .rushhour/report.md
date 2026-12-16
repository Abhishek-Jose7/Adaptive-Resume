# rushhour report

Evidence in this report is static or config-only. No runtime or production measurements were collected.

## Resolved
- No findings resolved since the last run.

## Open
### /api/v1/applications/:param/follow-up
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/applications/[id]/follow-up/route.ts:22; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/applications/:param/interviews/:param
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/applications/[id]/interviews/[interviewId]/route.ts:15; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/bank/bullets/:param
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/bank/bullets/[id]/route.ts:22; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/bank/bullets/:param/rewrite
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/bank/bullets/[id]/rewrite/route.ts:17; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/bank/entries
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/bank/entries/route.ts:45; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/bank/entries/:param
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/bank/entries/[id]/route.ts:45; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/bank/entries/:param/bullets
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/bank/entries/[id]/bullets/route.ts:13; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/bank/entries/:param/bullets/reorder
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/bank/entries/[id]/bullets/reorder/route.ts:20; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/bank/entries/[id]/bullets/reorder/route.ts:24; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/bank/entries/bulk
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/bank/entries/bulk/route.ts:14; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/jobs
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/jobs/route.ts:75; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/jobs/:param
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/jobs/[id]/route.ts:54; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/jobs/[id]/route.ts:25; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/jobs/[id]/route.ts:30; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
### /api/v1/jobs/:param/analyze
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/jobs/[id]/analyze/route.ts:90; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/resumes/:param/bullets/tailor
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/resumes/[id]/bullets/tailor/route.ts:22; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/resumes/:param/regenerate
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/resumes/[id]/regenerate/route.ts:18; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/resumes/:param/sync-to-vault
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/resumes/[id]/sync-to-vault/route.ts:26; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/settings
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/settings/route.ts:38; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/career-graph
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/career-graph/route.ts:29; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/export/account.json
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:40; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:72; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:73; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:74; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:75; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:76; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:77; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:78; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:79; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:80; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:81; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:82; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:83; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:84; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:85; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:86; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:87; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:88; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:89; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:90; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:91; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:92; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:107; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
- **over-fetching** — Drizzle query selects every column instead of a narrow projection. (src/app/api/v1/export/account.json/route.ts:108; static; medium confidence; open). Loading full records or deep relations transfers and hydrates fields the route may not need.
### /api/v1/imports
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/imports/route.ts:23; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/imports/:param/commit
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/imports/[id]/commit/route.ts:33; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/imports/:param/parse
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/imports/[id]/parse/route.ts:58; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/imports/:param/reject
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/imports/[id]/reject/route.ts:17; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/imports/parse-resume
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/imports/parse-resume/route.ts:20; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/interview-chat
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/interview-chat/route.ts:85; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/interview-chat/repo-context
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/interview-chat/repo-context/route.ts:14; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/me
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/me/route.ts:112; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/ocr/consent
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/ocr/consent/route.ts:23; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### /api/v1/overview/analyze-role
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/app/api/v1/overview/analyze-role/route.ts:15; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.
### (shared; reachable from 2 routes: /api/v1/jobs, /api/v1/jobs/:param)
- **retry-no-backoff** — Retry loop has no visible delay, jitter, Retry-After handling, or cap. (src/lib/security/ssrfProtection.ts:259; static; medium confidence; open). Immediate retries can synchronize failures and multiply request load during an outage.
### (shared; reachable from 4 routes: /settings, /settings/privacy, /settings/providers, …)
- **overuse-use-client** — Client boundary uses no browser API, React client hook, or event handler and may be server-rendered. (src/components/settings/SettingsNav.tsx:1; static; medium confidence; open). A client boundary can ship server-capable data work and its dependency tree to every browser.
### (shared; reachable from 6 routes: /api/v1/ai-runs/:param, /api/v1/ai-runs/:param/accept, /api/v1/ai-runs/:param/reject, …)
- **retry-no-backoff** — Retry loop has no visible delay, jitter, Retry-After handling, or cap. (src/lib/services/tailoringService.ts:288; static; medium confidence; open). Immediate retries can synchronize failures and multiply request load during an outage.
### (shared)
- **sequential-awaits** — Independent awaited statements are sequenced and can add a request waterfall. (src/lib/db/migrate.ts:63; static; medium confidence; open). Independent awaited work in sequence adds each operation's latency to the request path.

## Needs review

## Not yet
- scale-compute: scale target is unset; no recommendation is made.
- scale-data-architecture: scale target is unset; no recommendation is made.
- scale-deploy: scale target is unset; no recommendation is made.
- scale-integration: scale target is unset; no recommendation is made.
- scale-slo: scale target is unset; no recommendation is made.

## Advisory

## Unverified
- ci-build-cache: planned static detector; no pass is claimed.
- cold-start-weight: planned static detector; no pass is claimed.
- conditional-requests: planned static detector; no pass is claimed.
- cors-preflight-cache: planned static detector; no pass is claimed.
- cron-hygiene: planned static detector; no pass is claimed.
- function-limits: planned static detector; no pass is claimed.
- graceful-shutdown: planned static detector; no pass is claimed.
- http2-tls-config: planned static detector; no pass is claimed.
- invocation-volume: planned static detector; no pass is claimed.
- k8s-resources: planned static detector; no pass is claimed.
- migration-tracking: planned static detector; no pass is claimed.
- no-error-tracking: planned static detector; no pass is claimed.
- no-metrics: planned static detector; no pass is claimed.
- no-rum: planned static detector; no pass is claimed.
- no-tracing: planned static detector; no pass is claimed.
- proxy-config: planned static detector; no pass is claimed.
- redis-config: planned static detector; no pass is claimed.
- response-compression: planned static detector; no pass is claimed.
- cache-control-config: planned static detector; no pass is claimed.
- cache-key-composition: planned static detector; no pass is claimed.
- cache-stampede: planned static detector; no pass is claimed.
- cdn-static-assets: planned static detector; no pass is claimed.
- cost-signals: planned static detector; no pass is claimed.
- css-bloat: planned static detector; no pass is claimed.
- eager-heavy-components: planned static detector; no pass is claimed.
- expensive-joins: planned static detector; no pass is claimed.
- font-loading: planned static detector; no pass is claimed.
- hot-data-uncached: planned static detector; no pass is claimed.
- http-keepalive: planned static detector; no pass is claimed.
- hydration-mismatch: planned static detector; no pass is claimed.
- idempotency-missing: planned static detector; no pass is claimed.
- index-coverage: planned static detector; no pass is claimed.
- instance-local-cache: planned static detector; no pass is claimed.
- large-component-trees: planned static detector; no pass is claimed.
- large-payloads: planned static detector; no pass is claimed.
- layout-shift-risks: planned static detector; no pass is claimed.
- layout-thrashing: planned static detector; no pass is claimed.
- locking-patterns: planned static detector; no pass is claimed.
- logging-hygiene: planned static detector; no pass is claimed.
- memory-leak-patterns: planned static detector; no pass is claimed.
- memory-per-request: planned static detector; no pass is claimed.
- missing-bulk-ops: planned static detector; no pass is claimed.
- missing-code-splitting: planned static detector; no pass is claimed.
- no-optimistic-update: planned static detector; no pass is claimed.
- no-rate-limit: planned static detector; no pass is claimed.
- non-sargable-queries: planned static detector; no pass is claimed.
- prefetch-opportunities: planned static detector; no pass is claimed.
- prepared-statements: planned static detector; no pass is claimed.
- prompt-caching: planned static detector; no pass is claimed.
- queue-patterns: planned static detector; no pass is claimed.
- rag-efficiency: planned static detector; no pass is claimed.
- read-before-write: planned static detector; no pass is claimed.
- read-modify-write-race: planned static detector; no pass is claimed.
- redis-client-reuse: planned static detector; no pass is claimed.
- refetch-unchanged: planned static detector; no pass is claimed.
- render-time-compute: planned static detector; no pass is claimed.
- request-batching: planned static detector; no pass is claimed.
- rerender-hotspots: planned static detector; no pass is claimed.
- resource-cleanup: planned static detector; no pass is claimed.
- slow-work-in-handler: planned static detector; no pass is claimed.
- stream-config: planned static detector; no pass is claimed.
- token-budget: planned static detector; no pass is claimed.
- tool-call-waterfall: planned static detector; no pass is claimed.
- transaction-boundaries: planned static detector; no pass is claimed.
- unnecessary-count: planned static detector; no pass is claimed.
- unnecessary-polling: planned static detector; no pass is claimed.
- unsafe-migration: planned static detector; no pass is claimed.
- unused-dependencies: planned static detector; no pass is claimed.
- upstream-failure-handling: planned static detector; no pass is claimed.
- webhook-handling: planned static detector; no pass is claimed.
- websocket-patterns: planned static detector; no pass is claimed.
- measure-db: requires human or CI measurement; see scripts/measure/README.md.
- measure-latency: requires human or CI measurement; see scripts/measure/README.md.
- measure-prod-telemetry: requires human or CI measurement; see scripts/measure/README.md.
- measure-runtime: requires human or CI measurement; see scripts/measure/README.md.
- measure-web-vitals: requires human or CI measurement; see scripts/measure/README.md.
- manual-checks: MANUAL review required; no automatic pass is claimed.

## Waived

## Coverage
- Catalog: 301/301 items across 122 families.
- D1 implemented: 28 detector families; route budgets are tracked separately.
- Routes inventoried: 89.
- Security pack: 10 catalog entries, not audited.
- Not-a-check items: 6; never scored.
- D2 static detectors: 2 implemented; 71 remain unverified.

## New since last run
- Nothing new.

## Route budgets
- No route metrics increased beyond their saved ratchets.
