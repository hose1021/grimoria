# Engine migration performance report

Date: 2026-11-30
Branch: `perf/engine-benchmarks`
Baseline: tag `v0.14.0`, commit `de6a17a8997f1dfa22ebbc50a36b4bd57640ad7c`
Current: `origin/dev`, commit `3aba5e8f30208a39e6e344087da0030de0e304a8`
Host: Windows x64, Intel Core i7-12700F, Node v26.13.0, Rust 1.98.1
Fixture: `src/core/engine/fixtures/legacy-setup-zero-game.json`, SHA-256
`4dd66c2a31b95f92b495e0a4220e71faa9483ce5c51d781c8914da1419a20fb4`

No production code, Rust crate, CI workflow or existing benchmark file changed.
Phase 5 is untouched. All writes are under `benchmarks/engine-migration/`.

## Verdict

The Rust/WASM kernel is not ready for cutover.

- The ADR cutover budgets are unchanged. The current kernel fails apply (2.734 ms
  vs 1.50), preview (0.195 vs 0.15), idempotent reuse (0.318 vs 0.02), 1,000-entry
  replay (2.05 s vs 1.20 s; 2.010 vs 1.2 ms/entry), and WASM 18-entry replay p95
  is at the limit (4.859 vs 6.0 ms). TypeScript also fails the 1,000-entry replay
  budget on this host (1.28 s; 1.258 ms/entry).
- Journal replay is the primary blocker. It is quadratic: 10,000 entries take
  302.75 s in WASM and 118.86 s in TypeScript.
- Native Rust is not a faster execution path on this host. At 10,000 entries
  native replay is 301.11 s, effectively equal to WASM's 302.75 s. The cost is
  the algorithm and allocation, not the WASM runtime.
- The 10,000-entry workload executes 10,000 commands and grows the applied
  ledger. It does not grow the final journal; `setNotes` coalesces. The final
  shape is 1 journal entry and 10,000 applied entries in both engines.
- WASM allocated linear memory after 10,000 entries is 49.75 MiB. Live memory is
  not observable through WebAssembly. A fresh 10,000-journal parse allocates
  23.13 MiB; a fresh 1,000-entry replay allocates 6.00 MiB; RSS delta is 78.65
  MiB. The 49.75 MiB is high-water, not proven live or retained.
- Bundle and JS-only startup pass. Startup is JS-only and does not measure WASM
  initialization.

## Command pipeline

Median / p95 in milliseconds. Rust timings include the JSON boundary.

| Operation | v0.14.0 TS | current TS | Rust/WASM | Rust / TS p95 |
| --- | ---: | ---: | ---: | ---: |
| prepare | 0.001 / 0.004 | 0.001 / 0.004 | 0.014 / 0.026 | 6.77× |
| validate | 0.037 / 0.065 | 0.037 / 0.065 | 0.146 / 0.193 | 2.98× |
| preview | 0.047 / 0.077 | 0.047 / 0.077 | 0.149 / 0.195 | 2.53× |
| apply | 0.361 / 0.664 | 0.361 / 0.664 | 1.660 / 2.734 | 4.11× |

The apply workload mutates one state through 500 distinct `setNotes` commands.
The post-apply state is 112,492 bytes. The WASM `state_roundtrip` on that state
(parse plus wire serialization, no operation) is 1.390 / 1.637 ms.

## Native Rust, JSON boundary and WASM

Native Rust runs on parsed values and excludes JSON parsing. `Native + JSON`
adds the measured native parse/serialize cost. `Residual` is the median WASM
end-to-end minus native and boundary; zero means the additive model overestimates
the measured WASM call.

| Operation | Native Rust (no JSON) | Native + JSON | WASM end-to-end | Residual (median) |
| --- | ---: | ---: | ---: | ---: |
| prepare | 0.005 / 0.005 | 0.005 / 0.005 | 0.014 / 0.026 | — |
| apply | 1.600 / 1.853 | 3.782 | 1.660 / 2.734 | 0.000 |
| effect graph (fixture) | 0.034 / 0.034 | 0.375 | 0.292 / 0.351 | 0.000 |
| canonical state | 0.038 / 0.040 | 1.435 | 0.920 / 1.063 | 0.000 |
| replay 100 | 34.9 / 40.0 | 35.6 | 26.6 / 35.8 | 0.000 |
| replay 250 | 127.7 / 130.0 | 129.1 | 179.4 / 184.6 | 50.3 |
| replay 500 | 1.06 s / 1.13 s | 1.06 s | 565.5 / 571.7 ms | 0.000 |
| replay 1,000 | 3.37 / 3.52 s | 3.38 s | 2.01 / 2.05 s | 0.000 |
| replay 2,000 | 14.22 s | 14.23 s | 7.27 s | 0.000 |
| replay 5,000 | 75.17 s | 75.20 s | 48.61 s | 0.000 |
| replay 10,000 | 301.11 s | 301.16 s | 302.75 s | 1.60 s |

Native apply is 1.600 ms while WASM end-to-end is 1.660 ms, so the JSON boundary
cannot be added to native as a lower bound for this operation. Native and WASM
use different allocators; the measured WASM call is not slower than native.
The same holds for replay at 10,000 entries: native 301.11 s, WASM 302.75 s.
For small effect and canonical calls, the boundary is a large fraction of the
absolute time, but it is not the replay bottleneck.

## Canonical serialization and effects

| Operation | v0.14.0 TS | current TS | Rust/WASM | Rust / TS p95 |
| --- | ---: | ---: | ---: | ---: |
| legacy canonical bytes | 0.539 / 0.888 | 0.539 / 0.888 | 1.453 / 1.756 | 1.98× |
| canonical state | 0.015 / 0.022 | 0.015 / 0.022 | 0.920 / 1.063 | 49.42× |
| effect graph, legacy fixture | 0.005 / 0.009 | 0.005 / 0.009 | 0.292 / 0.351 | 39.86× |
| effect graph, 500-effect chain | 7.951 / 10.1 | 7.951 / 10.1 | 8.228 / 8.812 | 0.87× |

`canonical state` is not equal work: TypeScript removes volatile fields and
stringifies the remaining object, while Rust parses the full state first. The
500-effect chain is the one case where WASM beats TypeScript on p95 (0.87×); the
small fixture is boundary-dominated.

## Journal replay and shape

| Entries | v0.14.0 TS | current TS | Rust/WASM | Rust / TS p95 | TS per entry | Rust per entry | Rust roundtrip |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 21.3 / 24.7 ms | 13.2 / 13.6 ms | 26.6 / 35.8 ms | 2.63× | 0.132 ms | 0.266 ms | 0.412 ms |
| 250 | 77.1 / 89.0 ms | 52.0 / 54.4 ms | 179.4 / 184.6 ms | 3.39× | 0.208 ms | 0.718 ms | 1.581 ms |
| 500 | 468.3 / 621.1 ms | 338.2 / 353.8 ms | 565.5 / 571.7 ms | 1.62× | 0.676 ms | 1.131 ms | 3.034 ms |
| 1,000 | 1.69 / 1.72 s | 1.26 / 1.28 s | 2.01 / 2.05 s | 1.60× | 1.258 ms | 2.010 ms | 5.850 ms |
| 2,000 | 6.10 s | 4.72 s | 7.27 s | 1.54× | 2.358 ms | 3.635 ms | 11.5 ms |
| 5,000 | 38.00 s | 29.27 s | 48.61 s | 1.66× | 5.854 ms | 9.722 ms | 33.6 ms |
| 10,000 | 149.61 s | 118.86 s | 302.75 s | 2.55× | 11.9 ms | 30.3 ms | 59.0 ms |

Per-entry cost grows with entry count in both engines, so total replay is
quadratic. TypeScript per-entry cost is 0.132 → 1.258 → 11.9 ms at 100 / 1,000 /
10,000; Rust is 0.266 → 2.010 → 30.3 ms. The 1,000-entry ADR budget is
1,200 ms and ≤ 1.2 ms/entry; both engines fail on this host.

Journal shape at 10,000 entries:

- Input: 10,000 journal entries, 0 applied entries, 2.72 MiB.
- Replayed TypeScript: 1 journal entry, 10,000 applied entries.
- Replayed Rust/WASM: 1 journal entry, 10,000 applied entries.
- Native clone: input 14.2 ms vs replayed 11.9 ms.
- Native roundtrip: input 48.2 ms vs replayed 70.7 ms.

The workload executes 10,000 real commands, but it does not represent a growing
journal. `setNotes` is non-undoable and coalesces to one journal entry. The
growth is the applied ledger and the per-command full-state clone. A 10,000-entry
journal state does allocate 23.13 MiB in a fresh WASM instance, but replay is
301 s, so a single 2.72 MiB journal clone is not the cause.

## WASM initialization and memory

| Metric | Value |
| --- | ---: |
| initial load | 1.507 ms |
| fresh load median / p95 | 0.453 / 0.620 ms |
| compile median / p95 | 0.065 / 0.073 ms |
| load + first call median / p95 | 0.466 / 0.634 ms |
| initial linear memory | 1.06 MiB |
| allocated linear memory after apply | 2.31 MiB |
| allocated linear memory after replay | 49.75 MiB |
| fresh 10,000-journal parse allocated | 23.13 MiB |
| fresh 1,000-entry replay allocated | 6.00 MiB |
| RSS delta from before load (upper bound) | 78.65 MiB |
| process RSS after all workloads | 170.00 MiB |
| live memory observable | no |

WebAssembly does not expose live bytes. `memory.buffer.byteLength` is allocated
memory and never shrinks; RSS delta is an upper bound that includes JS, glue and
JIT; a fresh instance's buffer is the minimum allocation for that operation.
The 49.75 MiB is not evidence of 49.75 MiB live state, and it is not the ADR's
retained-memory measurement.

## Bundle and JS-only startup

Startup scope is `js-only`: the production build does not load the WASM kernel.
This measures the same JS application for both checkouts and does not measure
WASM download, instantiation or initialization.

| Metric | v0.14.0 TS | current TS | Rust/WASM |
| --- | ---: | ---: | ---: |
| JS bundle, brotli | 278.7 KiB | 279.0 KiB | — |
| WASM binary, brotli | — | — | 124.1 KiB |
| wasm-bindgen glue, brotli | — | — | 3.0 KiB |
| total JS + WASM + glue, brotli | 278.7 KiB | 279.0 KiB | 406.1 KiB |
| startup ready, median / p95 | 101.1 / 126.9 ms | 59.2 / 98.7 ms | — |
| first contentful paint | 45.9 ms | 42.9 ms | — |

## ADR 0006 budgets (unchanged)

The original ADR budgets are authoritative. They are not re-pinned or relaxed
for this host. The ADR baseline was measured on an Apple M4 Pro with Node
26.8.2; this run uses an Intel i7-12700F with Node 26.13.0. Absolute
cross-host comparison is invalid; the status below is this host only.

| ADR metric | ADR budget | v0.14.0 TS | Rust/WASM | Status |
| --- | ---: | ---: | ---: | --- |
| apply setNotes p95 | ≤ 1.50 ms | 0.664 ms | 2.734 ms | TS PASS; WASM FAIL |
| preview setNotes p95 | ≤ 0.15 ms | 0.077 ms | 0.195 ms | TS PASS; WASM FAIL |
| idempotent reuse p95 | ≤ 0.02 ms | 0.0032 ms | 0.318 ms | TS PASS; WASM FAIL |
| JSON.stringify state p95 | ≤ 0.30 ms | 0.172 ms | n/a | PASS |
| exportGame p95 | ≤ 0.70 ms | 0.509 ms | n/a | PASS |
| importGame p95 | ≤ 1.50 ms | 0.750 ms | n/a | PASS |
| 18-entry replay p95 | ≤ 6.0 ms | 3.156 ms | 4.859 ms WASM; 6.654 ms native | TS PASS; WASM PASS; native FAIL |
| 1,000-entry replay p95 | ≤ 1,200 ms; ≤ 1.2 ms/entry | 1.28 s; 1.258 ms/entry | 2.05 s; 2.010 ms/entry | TS FAIL; WASM FAIL |
| startup ready p95 | ≤ 250 ms | 98.7 ms (JS-only) | JS-only only | PASS for JS-only |
| first contentful paint | ≤ 100 ms | 42.9 ms (JS-only) | JS-only only | PASS for JS-only |
| JS bundle | ≤ 285 KB brotli | 279.0 KiB | — | PASS |
| WASM binary | ≤ 250 KB | — | 124.1 KiB | PASS |
| total bundle | ≤ 550 KB | 279.0 KiB | 406.1 KiB | PASS |
| retained memory | ≤ 1.5× baseline; WASM ≤ 16 MB | 13.76 MB / 100 states | retained not observable; allocated high-water 49.75 MiB | TS PASS; WASM UNVERIFIED / RISK |

The 10,000-entry replay has no ADR budget. It is a scalability finding, not a
replacement for the 1,200 ms / 1.2 ms-per-entry 1,000-entry requirement. Do not
use 10,000-entry numbers to relax the 1,000-entry gate.

## Profiling evidence

A Node CPU profile of the WASM 5,000-entry replay (42.2 s of sampled self time)
shows:

| Self time | Function |
| ---: | --- |
| 19.7% | `grimoria_wire::wtf16::Wtf16::to_utf8` |
| 15.1% | `(Wtf16, Value)` vector conversion |
| 12.3% | `dlmalloc::free` |
| 10.9% | drop glue for `(Wtf16, Value)` |
| 10.5% | `dlmalloc::malloc` |
| 7.9% | `Value::clone` |
| 6.2% | `grimoria_domain::command::unsupported_state` |
| 4.5% | `RawVec::reserve` |
| 6.5% | dlmalloc large-chunk insert/unlink |

Allocation, cloning and drop account for roughly half of self time. UTF-16 to
UTF-8 conversion is the largest single entry. This is consistent with the
native/WASM replay equality: the bottleneck is the shared algorithm and its
allocations, not the WASM host boundary.

Native decomposition adds:

- Native replay 10,000 = 301.11 s; WASM = 302.75 s; TypeScript = 118.86 s.
- Native clone of the replayed 1.92 MiB state = 11.9 ms; input 2.72 MiB journal
  state = 14.2 ms.
- Native roundtrip of the replayed state = 70.7 ms; input journal = 48.2 ms.
- Allocated WASM memory after 10,000 = 49.75 MiB; fresh 10,000-journal parse =
  23.13 MiB; fresh 1,000 replay = 6.00 MiB.

## Prioritized optimization plan

### P0 — remove full-state cloning from replay

Evidence: quadratic per-entry growth in both engines; native 10,000 replay
301.11 s; WASM 302.75 s; clone and allocation dominate the CPU profile; the
applied ledger grows to 10,000 entries while the journal stays at one.

Change: replay against one mutable state with an undo log or copy-on-write only
for touched fields. Do not call `state.clone()` per command.

Acceptance: 1,000 entries ≤ 1,200 ms and ≤ 1.2 ms/entry (ADR); 10,000 entries
within an owner-approved budget. The 1,000-entry number is not relaxed.

### P0 — compact the applied ledger and bound replay memory

Evidence: replayed state is 1.92 MiB with 10,000 applied entries; allocated WASM
memory is 49.75 MiB; fresh 1,000 replay is 6.00 MiB; fresh 10,000 journal parse
is 23.13 MiB.

Change: store a compact applied identity per command or rebuild the ledger
incrementally, and avoid retaining intermediate drafts. Measure live memory via
RSS/fresh-instance diffs; do not call the 49.75 MiB allocation live.

Acceptance: allocate ≤ 16 MiB for the 10,000-entry workload, or establish a
live-memory measurement and an owner-approved budget. The ADR 16 MB retained
budget remains unchanged.

### P1 — remove full-state JSON from per-command operations

Evidence: WASM apply 2.734 ms vs ADR 1.50; preview 0.195 vs 0.15; idempotent
0.318 vs 0.02; `state_roundtrip` 1.390 / 1.637 ms on the post-apply state. Native
apply 1.600 ms vs WASM 1.660 ms shows the boundary is not the replay blocker,
but it is material for small commands.

Change: keep a parsed state handle in the adapter for validate/preview/apply, or
return events/deltas instead of the full state after every command. Serialize at
persistence boundaries.

Acceptance: ADR apply, preview and idempotent budgets. Do not use a bridge
budget.

### P1 — reduce UTF-16 to UTF-8 conversions

Evidence: `Wtf16::to_utf8` is 19.7% of sampled WASM replay self time;
`unsupported_state` is 6.2%. Field lookup repeats conversions.

Change: compare UTF-16 code units for ASCII keys, cache UTF-8 for keys, and
avoid converting the full state in `unsupported_state` on every apply.

Acceptance: profile again and show the top function share falls; keep parity.

### P2 — re-measure on the ADR host and keep the gate

The ADR budgets were pinned on an Apple M4 Pro. Re-run this harness on the
cutover host. Do not re-pin the ADR numbers to make this host pass.

## Reproducibility

```sh
git worktree add ../grimoria-perf-engine-benchmarks -b perf/engine-benchmarks origin/dev
cd ../grimoria-perf-engine-benchmarks
npm ci
node benchmarks/engine-migration/run-all.ts
node --expose-gc benchmarks/engine-migration/adr.ts \
  --wasm benchmarks/engine-migration/.work/wasm-node/grimoria_wasm.js \
  --native benchmarks/engine-migration/.work/native-target/release/engine-native-bench.exe
```

The full matrix took 1,515 s because the 10,000-entry replay runs once per engine
and native Rust also replays it. Detailed flags, wasm-bindgen acquisition and
profiling commands are in `README.md`.

Raw output:

- `results/latest.json` and the timestamped result file.
- `results/adr.json` for the ADR-specific metrics.
- `results/profile-5000.json` for the CPU profile summary.

## Limits

- Results are specific to this host and toolchain. Re-run on the cutover host.
- The 10,000-entry replay is a single iteration; 100 and 1,000 have p95.
- Startup is JS-only and excludes WASM initialization.
- `WebAssembly.compile` can hit V8's compiled-module cache.
- Live WASM memory is not observable; allocated memory, RSS delta and fresh
  instance allocation are reported separately.
- No threshold assertion is part of the harness; this report is evidence, not a
  CI gate. The ADR remains the gate.

## Parity

All reported WASM numbers passed parity before measurement:

- canonical legacy bytes: true
- canonical state: true
- effect graph fixture: true
- effect graph 500 chain: true
- replay 100, 250, 500, 1,000, 2,000, 5,000 and 10,000: true
- replay shapes at 10,000: TypeScript 1 journal / 10,000 applied; Rust/WASM
  1 journal / 10,000 applied
