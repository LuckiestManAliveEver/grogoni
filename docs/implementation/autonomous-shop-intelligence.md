# Autonomous shop intelligence implementation tracker

Last updated: 2026-12-22. Branch `feat/autonomous-shop-intelligence`; reconciling with Grogoni main `f2526fb6`. Resume by verifying the branch and current main before continuing. Status values: NOT_STARTED, IN_PROGRESS, IMPLEMENTED, TESTED, DEPLOYED, BLOCKED. A phase is not complete until every acceptance criterion has evidence.

| Phase | Status | Evidence and remaining work |
| --- | --- | --- |
| 0 — reconciliation and Grad compatibility | TESTED | Source-level audit and baseline checks recorded below. Deployed Grad isolation, deletion and connectivity remain mandatory phase 6 gates. |
| 1 — persistent foundation | TESTED | Configuration, inert versioned drafts, provenance and metadata storage are implemented and locally tested. Training, task activation, reference verification and deployment behavior belong to later phases and remain disabled. Production migration and rollout are phase 19. |
| 2 — shared teacher | IN_PROGRESS | Local-only opt-in advisory path in development; verified observations, durable recommendation records and full acceptance checks remain outstanding. |
| 3 — task registry | NOT_STARTED | Versioned tasks, validation and safe classification. |
| 4 — verified collection | NOT_STARTED | Async verified, consented, filtered and deduplicated observations. |
| 5 — readiness | NOT_STARTED | Per-task data and authorization readiness, honest UI. |
| 6 — Grad provider | NOT_STARTED | Verify actual API, isolation and deletion, then integrate durable jobs. |
| 7 — orchestration | NOT_STARTED | Policy, budget, idempotency and recovery. |
| 8 — training and benchmarks | NOT_STARTED | Real authorized training and measured benchmarks required. |
| 9 — evaluation and promotion | NOT_STARTED | Independent gates, controlled promotion and rollback. |
| 10 — inference routing | NOT_STARTED | Tenant-scoped task routing and safe fallback. |
| 11 — live context | NOT_STARTED | Authoritative dynamic business data and tool permissions. |
| 12 — agent-first storefront | NOT_STARTED | Real commerce, text and voice with stable identity. |
| 13 — owner dashboard | NOT_STARTED | Persistent real state and enforceable controls. |
| 14 — maintenance | NOT_STARTED | Auditable monitoring and budgeted retraining. |
| 15 — portable execution | NOT_STARTED | Verified artifact conversion and compatible runtime. |
| 16 — security and privacy | NOT_STARTED | Isolation, consent, deletion propagation and artifact integrity. |
| 17 — cost and scalability | NOT_STARTED | Enforced budgets, scheduling and measured costs. |
| 18 — end-to-end verification | NOT_STARTED | Two isolated shops and genuine training lifecycle. |
| 19 — production deployment | NOT_STARTED | Flags, staged rollout, verified operations and PR. |

## Evidence and limits

- `pnpm -r --filter './packages/**' --if-present build`: passed.
- `pnpm exec vitest run tests/model-template-flywheel.test.ts --maxWorkers=1 --minWorkers=1`: 6 passed. Initial execution before workspace package build could not resolve the package entry; after building it passed.
- Expanded baseline: 6 test files, 65 tests passed (model-template flywheel and panels, business-records environment, system shop).
- `pnpm lint` and `pnpm typecheck`: passed. `pnpm build:production` passed with `VITE_API_BASE_URL=http://127.0.0.1:4000`; the first attempt without an API URL failed at the documented build configuration check.
- `/tmp` was full during setup; the isolated checkout and temporary files use `/home/kiariejane/.local/tmp` instead.
- Phase 1 migrations were originally numbered 156–158 during disposable testing. Main subsequently added its own migration 156; the intelligence migrations were renumbered to 157–159 during reconciliation. A fresh disposable PostgreSQL 16 instance applied all combined migrations through 159 successfully. No intelligence migration has been applied to production. A separate test-only Grad CPU run is documented below. No production model benchmark, production deployment or PR has been made. Production costs and readiness are unknown.

## Phase 0 acceptance evidence

| Requirement | Status | Evidence / outstanding verification |
| --- | --- | --- |
| Grad integration method | IMPLEMENTED | Source-level TypeScript SDK and self-hosted/Cloud serving boundaries mapped in the audit. Live configured instance remains unverified and is required in phase 6. |
| Model and artifact formats | IMPLEMENTED | Catalogue and bundle formats mapped at the pinned Grad revision; runtime compatibility must be tested with an actual artifact. |
| Grogoni infrastructure mapping | IMPLEMENTED | Existing flywheel, verification, routing, marketplace and UI entry points mapped in the architecture document. |
| Licensing and privacy requirements | IMPLEMENTED | Grad MIT licence, model-specific licence checks and data-protection requirements identified; legal and provider review remains necessary before production. |
| Existing test baseline | TESTED | 65 targeted tests, workspace builds, lint, typecheck and configured production build passed. |
| Implementation dependencies | IMPLEMENTED | Extension order and external service, authorization, deletion and serving gates documented. |

## Phase 1 progress

- Added an owner-only per-shop budget policy with zero default and an explicit `trainingAvailable: false`; it does not authorize or schedule training. Snapshot integration and deletion hooks reuse CP2. Migration 156 passed a transactional PostgreSQL 16 test in a disposable container, including invalid-scope and missing-budget rejection; it has not been applied to production.
- `tests/shop-intelligence-policy.test.ts`: 1 passed, including cross-shop and same-shop non-owner denial, anonymous denial, input validation and snapshot restoration. A combined policy and flywheel regression run passed 7 tests. API typecheck and targeted ESLint passed. API route coverage passed. Initial test failed because it used the wrong snapshot restore method; corrected and rerun successfully.
- Existing template artifact descriptors now accept optional declared training provenance (provider, run, dataset, base revision, format, owner, task coverage and runtimes). Validation checks scope and consistency with declared tasks. These claims are not provider-verified and do not authorize serving or promotion. Legacy manifests remain valid. Combined manifest and policy regression: 8 tests passed; API typecheck and targeted lint passed.
- New shops and legacy snapshot restores now receive a zero-budget policy. Migration 156 backfills existing database shops without changing model or agent bindings; a disposable PostgreSQL 16 transaction verified the backfill and rejected invalid scope and missing budget. This is configuration only, not training authorization. The policy test and API typecheck passed after this change.
- Fixed the PostgreSQL write-method registration and verified an actual API write and store restart against a disposable PostgreSQL 16 instance with migrations through 156; `tests/shop-intelligence-postgres.test.ts` passed. The write-route persistence regression and policy tests also passed (4 tests). No production migration was applied.
- Owner policy endpoints are gated by `SHOP_INTELLIGENCE_ENABLED=true`, default off. This flag does not enable training. Flag-off behavior and policy/write-route tests passed (5 tests).
- Policy snapshots now use conflict-aware baseline scoping. A disposable PostgreSQL test passed for two stale stores updating different shops, plus restart persistence (2 tests). A policy update was also verified not to alter stored agent profiles, selected models or native bindings. The configured production build passed for the foundation code before the final concurrency change.
- The owner selected a disposable local dataset and no paid service for later training. Grad CLI 0.5.0 was checksum-verified and validated six synthetic examples; its CPU plan produced 5 training and 1 evaluation example. This plan preceded the test-only training run recorded below; no production benchmark has occurred. Grad's tiny test model is not a production model.
- Owner policy can record and revoke standing automatic-learning authorization independently of the budget. Training remains unavailable; the owner's choice does not establish data-subject consent or bypass other policy, security or spending gates. Invalid or unattributed authorization fails closed on snapshot restoration and is rejected by the PostgreSQL constraint. Owner authorization, isolation, pause and restart tests passed, including 2 real PostgreSQL tests and 5 policy/persistence regression tests.
- A separate Grad 0.5.0 CPU infrastructure check trained a randomly initialized `test/tiny-qwen3` for 3 steps on the six synthetic fixture records and exported a test-only PEFT LoRA bundle (SHA-256 `eea1cf4fb1985749b693e46e897db982452ab542778ff03b0fc0551912b7516b`). Reported final train loss 6.255 and evaluation loss 6.2387 are not commerce accuracy. This did not use Grogoni orchestration, verify a production model, or complete phases 6 or 8; no paid service was used.
- An owner-only, feature-gated summary reports the existing agent identity, its profile's configured model, and policy. The profile model does not establish the model selected for a specific turn. Policy changes were tested not to alter the agent, profile model or native bindings; cross-shop access and flag-off requests were denied.
- Added owner-scoped, versioned task drafts with audit events and migration 157. Drafts cannot activate routing or training; their stored schema objects have only basic draft checks, not activation validation. The access, snapshot and write-route tests passed (6 tests), as did three disposable PostgreSQL tests including write and restart. API typecheck and targeted lint passed. The complete task contract, validation and catalogue remain outstanding.
- Multi-instance PostgreSQL tests cover different shops, duplicate-version conflict recovery, and a stale-instance account purge. Conflicting drafts return 409 and the losing instance can accept a later version; audit persistence preserves unseen events and purge removes matching unseen events. Current database membership checks now deny stale hosts' shop-intelligence reads and writes after purge. This does not establish comprehensive application-wide multi-instance deletion safety. Earlier six PostgreSQL tests and 13 persistence/deletion regressions passed locally. No production migration or feature rollout was made.
- Snapshot restoration now rejects malformed drafts and records for missing businesses; this is draft integrity checking, not activation or JSON Schema validation. Seven focused draft, policy and persistence-registration tests passed, along with API typecheck.
- Migration 158 and shared types add append-only, bounded metadata records for readiness, jobs, learning-curve measurements, teacher assignments, deployments, model health and maintenance. PostgreSQL checks current owner membership and scopes records by shop; the owner-only read endpoint is feature-gated. There is no public write endpoint and no lifecycle is activated by a metadata record. Future producers must verify every referenced resource, data eligibility, policy and transition before using this repository. A fresh disposable PostgreSQL migration and seven integration tests passed, including restart, cross-shop denial, stale-instance denial, immutable records and account purge. Targeted policy, draft, flywheel and write-route tests passed. No production database was changed.
- A new shop's profile selects the repository's shared default model; the existing runtime test completed a first turn through a mocked provider (12 tests passed, no paid calls). Policy tests confirm changes leave agent profiles and runtime bindings unchanged. API route coverage, API typecheck, targeted lint and the configured production build passed.

## Phase 2 progress

- Added a disabled-by-default, owner-only advisory endpoint. Each request requires explicit permission to share bounded task-draft metadata with a model served on loopback; descriptions, schemas and customer data are excluded. Results must follow a strict bounded JSON contract, refer only to the current shop's supplied task keys, and require human review. No recommendation changes a model, budget, permission or training state.
- Focused tests verify two-shop isolation, permission and opt-in checks, model and policy preservation, malformed output rejection, local-only transport, concurrency limits and rechecking authorization after inference. Four teacher tests and four persistence-registration tests passed; a separate fresh PostgreSQL run passed eight shop-intelligence integration tests and five existing market tests. Audit metadata and a recommendation digest persisted across a store restart; recommendation text is not stored as a durable review record. API typecheck and targeted lint passed.
- The installed Ollama server lacked its inference runner. A separately downloaded official llama.cpp CPU runner was checked against the release SHA-256 and ran the existing local Qwen 0.5B model successfully on a synthetic READY prompt. This is an infrastructure smoke test only: the advisory endpoint has not yet been demonstrated end-to-end with a real model, and the Ollama integration has not been repaired. No paid service was used.
- Remaining acceptance work includes a verified activity and correction source, durable reviewable recommendations, genuine end-to-end teacher evaluation, and integration with the existing shared-model runtime while preserving owner selections. The current metadata-only suggestions cannot establish actual recurring behavior or verified training examples.

## Outstanding requirement groups

Each entry remains incomplete unless individually evidenced; a tested subcomponent does not complete its phase.

- Phase 1: **TESTED** — zero-default policy, inert task drafts, declared artifact provenance and scoped metadata persistence. Actual learning, task activation, trusted reference verification and deployment operations remain later-phase work. Production rollout remains phase 19.
- Phase 2: **IN_PROGRESS** — local-only advisory teacher using owner-authorized draft metadata; **NOT_STARTED** — verified activity and correction inputs, durable recommendation lifecycle, broader shared-model integration and complete acceptance checks.
- Phase 3: **NOT_STARTED** — versioned task contracts, initial commerce tasks, discovery, validation and fallback compatibility.
- Phase 4: **NOT_STARTED** — asynchronous verified collection, privacy filtering, deduplication, consent, retention and deletion.
- Phase 5: **NOT_STARTED** — independent data and policy readiness, empirical curves, initial/retraining states and owner meters.
- Phase 6: **NOT_STARTED** — Grad provider contract, real service connectivity, dataset lifecycle, planning, cost limits, jobs and reconciliation. Local CLI evidence above is not provider integration.
- Phase 7: **NOT_STARTED** — authorized scheduling, budget enforcement, immutable datasets, idempotency, fairness and recovery.
- Phase 8: **NOT_STARTED** — production-suitable model training and measured multilingual/task/runtime benchmarks. The test-only CPU run is not sufficient.
- Phase 9: **NOT_STARTED** — independent held-out/regression/security evaluation, shadow and canary promotion, atomic rollback.
- Phase 10: **NOT_STARTED** — task-aware tenant-scoped routing, model health, evidence, overrides and fallback across channels.
- Phase 11: **NOT_STARTED** — verified separation of learned capability from live stock, prices, balances and permissions across commerce tools.
- Phase 12: **NOT_STARTED** — agent-first storefront, real commerce, voice/text, performance and existing link preservation.
- Phase 13: **NOT_STARTED** — owner dashboard, real status and metrics, backend-enforced controls and private datasets.
- Phase 14: **NOT_STARTED** — health and drift monitoring, controlled retraining, anti-forgetting, rollback and outage resilience.
- Phase 15: **NOT_STARTED** — runtime compatibility, conversion, integrity, optional downloads and fallback on actual trained artifacts.
- Phase 16: **NOT_STARTED** — end-to-end tenant isolation, privacy, retention, consent, deletion propagation, artifact signing and security tests.
- Phase 17: **NOT_STARTED** — real cost accounting, bounded shared resources, fair queues, spending limits and measured return.
- Phase 18: **NOT_STARTED** — two-shop end-to-end learning lifecycle, genuine training/evaluation, failure injection and measured performance.
- Phase 19: **NOT_STARTED** — production migrations, operational verification, staged flags and rollout, CI, pull request and authorized merge.
