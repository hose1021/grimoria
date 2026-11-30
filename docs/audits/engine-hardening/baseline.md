# Phase 5H baseline verification

Baseline: `origin/dev` `e8b2209bd2b75304cd6d04c814b92a0a1e157f3e`
(`feat(engine): add the Trouble Brewing setup and night foundation`).

Worktree: `grimoria-engine-hardening`, branch `feat/engine-hardening`.

Host: Windows x64, 12th Gen Intel Core i7-12700F, 20 logical CPUs, Node
v26.13.0, Rust 1.98.1, Chrome present. The committed ADR baseline was measured
on an Apple M4 Pro; the numbers below are this host only.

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

These are the Windows portability items already recorded by the PGAME handoff
maintenance register. They reproduce on the unmodified baseline; this plan does
not change them. They are recorded as not run, not as passes.

## Benchmark matrix

The merged harness is `benchmarks/engine-migration/run-all.ts`. It measures
tag `v0.14.0`, current `dev`, the native Rust reference and compiled WASM on the
same host. The latest committed run is
`benchmarks/engine-migration/results/latest.json` at `c96ebd0`; the Phase 5
baseline run at `e8b2209` is recorded after it completes.

### Command pipeline (median / p95, ms)

| Operation | v0.14.0 TS | current TS | Rust/WASM | Rust/TS p95 |
| --- | ---: | ---: | ---: | ---: |
| prepare | 0.002 / 0.006 | 0.001 / 0.004 | 0.014 / 0.026 | 6.77x |
| validate | 0.047 / 0.108 | 0.037 / 0.065 | 0.146 / 0.193 | 2.98x |
| preview | 0.058 / 0.121 | 0.047 / 0.077 | 0.149 / 0.195 | 2.53x |
| apply | 0.454 / 1.068 | 0.361 / 0.664 | 1.660 / 2.734 | 4.11x |

### ADR 0006 budget check

| Metric | Budget | Measured | Status |
| --- | ---: | ---: | --- |
| apply p95 | <= 1.50 ms | 2.734 ms | **FAIL** |
| preview p95 | <= 0.15 ms | 0.195 ms | **FAIL** |
| idempotent reuse p95 | <= 0.02 ms | 0.269 ms | **FAIL** |
| 1,000-entry replay p95 | <= 1,200 ms | 2,050 ms | **FAIL** |
| 1,000-entry replay per entry | <= 1.2 ms | 2.010 ms | **FAIL** |
| 18-entry legacy journal | <= 6.0 ms p95 | unsupported by the Rust slice | **UNVERIFIED** |
| WASM linear memory | <= 16 MiB | 49.75 MiB after 10k replay | **FAIL** |
| WASM bundle | <= 250 KiB | 124.1 KiB brotli | pass |
| total bundle | <= 550 KiB | 279.0 KiB JS + 124.1 KiB WASM + 3.0 KiB glue | pass |
| startup ready p95 | <= 250 ms | 98.7 ms | pass |
| first contentful paint | <= 100 ms | 42.9 ms | pass |

The 10,000-entry replay is 302.75 s. It has no ADR budget and does not replace
the 1,000-entry row.

### Replay shape and memory

| Metric | Value |
| --- | ---: |
| input 10k journal | 10,000 entries, 0 applied, 2.72 MiB |
| replayed 10k state | 1 journal entry, 10,000 applied, 1.92 MiB |
| parity, 100-10k entries | true for every size |
| linear memory after replay | 49.75 MiB |
| RSS delta from before load | 78.65 MiB (upper bound) |
| live memory observable | no |

### Evidence classification

- Actual: the command pipeline, serialization, effect graph, replay, memory,
  bundle and startup rows above.
- Unsupported: the committed 18-entry legacy journal is outside the Rust
  `setNotes` slice; its WASM row is `UNVERIFIED`.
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
