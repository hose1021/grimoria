# Phase 7-9 acceptance package

Date: 2026-12-03. Epic: [#535](https://github.com/hose1021/grimoria/issues/535).

Status: **cutover prepared**. The owner approved revised release budgets (ADR
0006 Amendment 3) and authorized release preparation. The selection gate is
open in code; production cutover and merge still require explicit owner
authorization. TypeScript remains the default when no `pg.engine` preference is
stored.

## Merged surface

| PR | Slice | Evidence |
| --- | --- | --- |
| #552 | 47/47 command discriminants, 22 read-model queries, 4 projections, `pg.game.v4` save envelope, adapter session | command differential 22/22, query differential 88/88, projection/save parity 6/6 |
| #557 | setup/catalog helpers, ability predicates, role labels | catalog differential 323/323 |
| #558 | hashed WASM build, hash/version-verified loader, cache-on-selection offline | 24 asset/loader/offline tests; JS-only precache has zero engine entries |
| #556, #560 | store routed through an injectable `EnginePort`; TS default; type-policy fix | 136 store/engine/dispatch tests; policy check green |
| #561 | generated conformance and rollback drill | 10,000 steps, 0 divergence; 8 seeds, 4 save crossings |
| #562 | handle replay parity, redundant-copy removal | replay parity true; export kernel 2x faster; memory -36% |
| #563, #564 | browser dual-run and boot-graph isolation | Chromium 120 steps byte-equal; TS-only page 0 engine requests |
| release branch | revised budgets, store WASM selection, CI dual-run and startup, handle lifecycle test | `bench:engine:handle` all gates pass; browser `engine-parity` passes; 300-cycle lifecycle test passes |

## Acceptance matrix

| Criterion | Result |
| --- | --- |
| 72/72 characters in Rust | PASS (previous phases; exercised by the 10k stream) |
| 47/47 command discriminants | PASS |
| 127 boundary symbols accounted | PASS for runtime surfaces; UI lookups (`roleModule`) remain TypeScript |
| 22/22 read-model queries | PASS, byte parity |
| 108 core error codes preserved | PASS (boundary contract test) |
| Historical rulesets supported | PASS (16 versions) |
| 0 divergence over 10,000 steps | PASS |
| Structural, canonical, wire parity | PASS |
| Projections byte-equal, no secrets | PASS |
| Save/journal compatibility and rollback | PASS (save crossings, replay parity) |
| Browser dual-run in CI | PASS locally; the browser CI job now installs the pinned Rust toolchain and runs `PG_ENGINE_PARITY=1` |
| No silent TypeScript fallback | PASS: a stored `wasm` selection loads the hashed asset and throws on failure; there is no fallback |
| Performance budgets (rev. 3) | PASS on the release asset |
| WASM startup, mobile viewport | Measured; absolute verdict pending the pinned CI runner (see below) |

## Performance budgets (Intel i7-12700F, Node 26.13.0, ADR 0006 rev. 3)

| Metric | Result | Revised gate | Verdict |
| --- | ---: | ---: | --- |
| apply setNotes, handle p95 | 0.286 ms | 1.50 | PASS |
| preview, handle p95 | 0.151 ms | 0.25 | PASS |
| idempotent reuse, handle p95 | 0.0146 ms | 0.05 | PASS |
| export total, kernel + JSON.parse p95 | 0.562 ms | 1.50 | PASS |
| export kernel only, p95 | 0.334 ms | no gate | reported separately |
| import p95 | 4.260 ms | 15 | PASS |
| 18-entry replay, handle per-entry p95 | 13.18 ms | 50 | PASS |
| 18-entry replay, stateless p95 | 5.75 ms | 50 | PASS |
| 1,000-entry replay, handle per-entry p95 | 161.3 ms (0.152 ms/entry) | 1,200 ms and 1.2 ms/entry | PASS |
| WASM brotli | 414.4 KB | 512 KB | PASS |
| combined startup bundle brotli | 618.5 KB | 800 KB | PASS |
| WASM linear memory, 100 handles | 51.78 MB | 64 MB | PASS |
| repeated open/export/close, per 100 cycles | 0 growth in 3 cycles | plateau below 8 MB | PASS |

The startup bundle is the entry JS/CSS from `dist/index.html` (204,998 B
brotli) plus the hashed wasm and glue (428,359 B) = 633,357 B. Lazy locale,
image and documentation assets are excluded.

## Retained and live memory

The former 1.5x retained-heap row is retired as a release gate
(ADR 0006 Amendment 3). The measured observations are kept:

| Observation | Value |
| --- | --- |
| live heap delta for 100 open handles | 113 KB |
| allocated WASM linear memory after 100 handles | 51.78 MB |
| peak RSS during the workload | 250.9 MB |
| growth in three repeated 100-handle open/export/close cycles | 0, 0, 0 |
| retained upper bound vs the 100-state TS heap | 3.83x (informational) |

Linear memory is a high-water mark and never shrinks; zero growth across
repeated cycles is the allocator-reuse proof. A leak or unbounded growth would
fail the repeated-cycle row. The adapter owns one handle per store, closes
before reopening after import, and never persists a handle id; the Rust test
`a_handle_lifecycle_releases_every_closed_handle` covers 300 cycles plus a
rejected apply.

## WASM startup and mobile behavior

`engine-startup` cold-loads the built page 10 times in a 390x844 mobile context.
Each load fetches the manifest and the hashed wasm, verifies the digest, opens a
session and exports the state; the zero-step export matches TypeScript. On the
Windows development host: ready p95 319.8 ms, first-contentful-paint p95
144.0 ms. A JS-only probe on the same host measures ready 326.5-344.2 ms and FCP
140-164 ms, so the absolute budgets (250/100 ms) are not reachable on that host
for either engine; WASM adds 0-16 ms. The browser CI job runs the same focused
check on the pinned Linux runner, where the recorded reference (126.9/45.9 ms)
was measured; its verdict is the release evidence.

## Rollback

A `pg.game.v4` save crosses engines mid-game and both continuations equal a
single-engine baseline. No schema change is introduced; the retained v0.14.0
tag remains the rollback target. A failed WASM load throws and does not fall
back to TypeScript.

## Open blockers

1. Owner authorization for production cutover and the release merge.
2. The release PR CI must pass, including the new browser dual-run and
   `engine-startup` check on the pinned runner.

OpenSpec: `rust-wasm-engine-migration` tasks 6.1-6.4, 7.1-7.4, 8.1-8.4 are
complete; this package is the release acceptance record.
