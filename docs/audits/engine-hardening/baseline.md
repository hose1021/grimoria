# Phase 5H baseline verification

Baseline: `origin/dev` `e8b2209bd2b75304cd6d04c814b92a0a1e157f3e`
(`feat(engine): add the Trouble Brewing setup and night foundation`).

Worktree: `grimoria-engine-hardening`, branch `feat/engine-hardening`.

Host: Windows x64, 12th Gen Intel Core i7-12700F, 20 logical CPUs, Node
v26.13.0, Rust 1.98.1, Chrome present. The committed ADR baseline was measured
on an Apple M4 Pro; every number below is this host only.

## Repository gates

| Check | Result |
| --- | --- |
| `cargo test --workspace --locked` | 117 passed, 0 failed |
| `cargo clippy --workspace --all-targets -- -D warnings` | clean |
| `cargo fmt --all --check` | clean |
| `openspec validate --changes --strict` | 15/15 active changes pass |
| `node scripts/openspec-check.ts` | pass: 32 specs, 15 active changes |
| `npm run verify` | stopped in the final script-test batch: 189/192 pass, 3 environment failures |

### `npm run verify` failures

The chain reached the final script-test batch, so the earlier stages
(`rules:check`, `rules:matrix`, `archive:index --check`, `graph:cargo`,
`typecheck`, `lint`, `format:check`, `npm test`, `build`, `fallback`, `offline`,
`check-types-policy`) passed. The failing batch reported:

1. `scripts/archive-index.test.ts` — `EPERM: operation not permitted, symlink`
   on Windows. The test requires symlink privilege that this host does not
   grant.
2. `scripts/wire-contract.test.ts` — `ENOENT` on
   `F:\F:\Programming\grimoria\grimoria-engine-hardening\crates\grimoria-wire\src\dto.rs`.
   The harness joins a `new URL(...).pathname` value that already starts with
   `/F:/`, producing a duplicated drive prefix.
3. `scripts/wire-differential.test.ts` — the same duplicated-prefix `ENOENT` on
   `fixtures/conformance/wire-serialization.json`.

These are the PGAME-M1 and PGAME-M2 items in the register. They reproduce on
the unmodified baseline; this plan does not change them. They are recorded as
not run, not as passes.

## Benchmark matrix at `e8b2209`

Command:

```sh
node benchmarks/engine-migration/run-all.ts
node --expose-gc benchmarks/engine-migration/adr.ts \
  --wasm benchmarks/engine-migration/.work/wasm-node/grimoria_wasm.js \
  --native benchmarks/engine-migration/.work/native-target/release/engine-native-bench.exe
```

Generated: `benchmarks/engine-migration/results/latest.json`,
`results/latest.md`, `results/2026-11-30T19-02-42-088Z.json` and
`results/adr.json`.

### Command pipeline (median / p95, ms)

| Operation | v0.14.0 TS | current TS | Rust/WASM | Rust/TS p95 |
| --- | ---: | ---: | ---: | ---: |
| prepare | 0.003 / 0.005 | 0.003 / 0.006 | 0.015 / 0.043 | 6.66x |
| validate | 0.045 / 0.146 | 0.047 / 0.154 | 0.224 / 0.472 | 3.06x |
| preview | 0.059 / 0.142 | 0.057 / 0.152 | 0.238 / 0.478 | 3.15x |
| apply | 0.471 / 0.890 | 0.542 / 1.493 | 2.011 / 3.711 | 2.49x |

### Serialization and effects (median / p95, ms)

| Operation | v0.14.0 TS | current TS | Rust/WASM |
| --- | ---: | ---: | ---: |
| legacy canonical bytes | 0.669 / 1.136 | 0.788 / 1.528 | 1.656 / 2.172 |
| canonical state | 0.022 / 0.049 | 0.017 / 0.077 | 1.040 / 1.469 |
| effect graph (fixture) | 0.006 / 0.011 | 0.009 / 0.021 | 0.352 / 0.650 |
| effect graph (500 chain) | 9.585 / 12.9 | 11.1 / 15.8 | 18.8 / 20.4 |

WASM state roundtrip on the post-apply state (parse + wire serialization, no
operation): 1.637 ms / 2.144 ms.

### ADR 0006 budget check

| Metric | Budget | Measured | Status |
| --- | ---: | ---: | --- |
| apply p95 | <= 1.50 ms | 3.711 ms Rust/WASM | **FAIL** |
| preview p95 | <= 0.15 ms | 0.478 ms Rust/WASM | **FAIL** |
| idempotent reuse p95 | <= 0.02 ms | 0.603 ms Rust/WASM; 0.004 ms TS | **FAIL** |
| 1,000-entry replay p95 | <= 1,200 ms | 2,130 ms Rust/WASM; 1,650 ms TS | **FAIL** |
| 1,000-entry replay per entry | <= 1.2 ms | 2.125 ms Rust/WASM; 1.520 ms TS | **FAIL** |
| 18-entry legacy journal | <= 6.0 ms p95 | 8.239 ms TS; Rust/WASM `journal-dependency` | **FAIL** in TS; **UNVERIFIED** in Rust |
| WASM linear memory | <= 16 MiB | 50.63 MiB after 10k replay | **FAIL** |
| WASM bundle | <= 250 KiB | 214.8 KiB brotli | pass |
| total bundle | <= 550 KiB | 279.2 KiB JS + 214.8 KiB WASM + 3.0 KiB glue = 497.0 KiB | pass |
| startup ready p95 | <= 250 ms | 163.2 ms | pass |
| first contentful paint | <= 100 ms | 66.5 ms | pass |

The 18-entry synthetic `setNotes` journal is 3.984 ms p95 in TS and 9.345 ms p95
in WASM. It is reported separately and never substitutes for the ADR legacy
journal.

The 10,000-entry replay is 245.56 s Rust/WASM and 144.43 s TS. It has no ADR
budget and does not replace the 1,000-entry row.

### Journal replay (median / p95)

| Entries | v0.14.0 TS | current TS | Rust/WASM | Rust/TS p95 | TS per entry | Rust per entry |
| ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 100 | 18.8 / 19.3 | 18.8 / 22.4 | 58.5 / 59.6 | 2.67x | 0.188 | 0.585 |
| 250 | 75.8 / 79.2 | 84.5 / 114.8 | 206.1 / 216.3 | 1.88x | 0.338 | 0.825 |
| 500 | 438.5 / 494.3 | 426.9 / 475.2 | 625.5 / 648.6 | 1.36x | 0.854 | 1.251 |
| 1,000 | 1.55 s / 1.55 s | 1.52 s / 1.65 s | 2.12 s / 2.13 s | 1.29x | 1.520 | 2.125 |
| 2,000 | 6.01 / 6.01 s | 6.54 / 6.54 s | 8.22 / 8.22 s | 1.26x | 3.272 | 4.110 |
| 5,000 | 38.15 / 38.15 s | 37.18 / 37.18 s | 57.10 / 57.10 s | 1.54x | 7.435 | 11.4 |
| 10,000 | 152.45 / 152.45 s | 144.43 / 144.43 s | 245.56 / 245.56 s | 1.70x | 14.4 | 24.6 |

Parity is `true` for every replay size from 100 to 10,000. The journal growth
shape is: input 10,000 entries and 0 applied, 2.72 MiB; replayed 1 journal entry
and 10,000 applied, 1.92 MiB.

### Memory, bundle and startup

| Metric | Value |
| --- | ---: |
| initial linear memory | 1.06 MiB |
| linear memory after apply | 2.31 MiB |
| linear memory after 10k replay | 50.63 MiB |
| process RSS | 176.10 MiB |
| RSS delta from before load | 75.83 MiB (upper bound) |
| fresh 10k journal parse allocated | 23.13 MiB |
| fresh 1k replay allocated | 6.06 MiB |
| live memory observable | no |
| retained memory | `UNVERIFIED` |

### Native Rust reference

Native Rust runs on parsed values. `Native + native parse/serialize` is a
reference measurement, not an exact decomposition of WASM latency. The native
binary and the WASM module use different allocators and runtimes, so the sum can
exceed the measured WASM call.

| Operation | Native Rust (no JSON) | Native + native parse/serialize | WASM end-to-end |
| --- | ---: | ---: | ---: |
| apply | 2.019 / 3.221 | 4.714 | 2.011 / 3.711 |
| effect graph (fixture) | 0.032 / 0.043 | 0.422 | 0.352 / 0.650 |
| canonical state | 0.041 / 0.093 | 1.795 | 1.040 / 1.469 |
| replay 1,000 | 2.97 / 3.39 s | 2.97 s | 2.12 / 2.13 s |
| replay 10,000 | 389.63 / 389.63 s | 389.70 s | 245.56 / 245.56 s |

### Evidence classification

- Actual: the command pipeline, serialization, effect graph, replay, memory,
  bundle and startup rows above.
- Unsupported: the committed 18-entry legacy journal is outside the Rust
  `setNotes` slice; its Rust/WASM row is `UNVERIFIED`. The TS row is measured
  and fails the 6.0 ms p95 budget.
- Unverified: retained/live memory is not observable through WebAssembly; the
  RSS delta is an upper bound, not a retained-memory measurement.

## Reproduction

```sh
cd grimoria-engine-hardening
npm ci
cargo test --workspace --locked
cargo clippy --workspace --all-targets -- -D warnings
cargo fmt --all --check
openspec validate --changes --strict
node scripts/openspec-check.ts
node benchmarks/engine-migration/run-all.ts
```

The benchmark needs `wasm-bindgen` 0.2.130. The harness accepts
`WASM_BINDGEN` or the prebuilt binary under `.work/tool/`. It reads tag
`v0.14.0`, `node_modules` and Chrome; results are host-specific and compare only
with another run on the same host and toolchain.
