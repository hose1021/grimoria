# Engine migration benchmarks

Independent performance harness for the TypeScript engine at tag `v0.14.0`
and the experimental Rust/WASM kernel on `dev`. It writes only below
`benchmarks/engine-migration/`.

## Scope

- Commands: prepare, validate, preview, apply.
- Canonical serialization: legacy bytes and canonical state.
- Effect graph: one historical fixture and a synthetic 500-effect chain.
- Journal replay: 100, 250, 500, 1,000, 2,000, 5,000 and 10,000 entries.
- Native Rust operation timings on parsed values, separate from the JSON boundary.
- Journal shape: input entries versus final journal and applied-ledger entries.
- WASM: cold load, compile, first call, allocated linear memory, RSS delta and
  fresh-instance allocation.
- Bundle: JS, WASM and binding glue, raw/gzip/brotli.
- JS-only browser startup: app-ready and first contentful paint on the built app
  without the WASM kernel.

The harness never changes production code, Rust crates, CI workflows or
`scripts/engine-benchmark.ts`.

## Requirements

- Node 26.
- Rust 1.98.1 with `wasm32-unknown-unknown`.
- Chrome or Edge for browser startup; otherwise pass `--skip-browser`.
- `wasm-bindgen` 0.2.130. `cargo install wasm-bindgen-cli --version 0.2.130
  --locked` failed on this toolchain in `env_filter 2.0.0`, so the prebuilt
  binary is recommended:

  ```sh
  mkdir -p benchmarks/engine-migration/.work/tool
  curl -L -o /tmp/wasm-bindgen.tar.gz \
    https://github.com/wasm-bindgen/wasm-bindgen/releases/download/0.2.130/wasm-bindgen-0.2.130-x86_64-pc-windows-msvc.tar.gz
  tar -xzf /tmp/wasm-bindgen.tar.gz -C benchmarks/engine-migration/.work/tool
  ```

  On another platform use the matching release archive, or set
  `WASM_BINDGEN` to a 0.2.130 binary.

## Run

```sh
git worktree add ../grimoria-perf-engine-benchmarks -b perf/engine-benchmarks origin/dev
cd ../grimoria-perf-engine-benchmarks
npm ci
node benchmarks/engine-migration/run-all.ts
```

The orchestrator:

1. Builds `grimoria-wasm` in release mode with `CARGO_TARGET_DIR` under
   `.work/`.
2. Generates Node bindings with `wasm-bindgen --target nodejs`.
3. Builds the standalone native benchmark crate under `native/`.
4. Extracts `v0.14.0` with `git archive` into `.work/baseline/`, never a
   second git worktree.
5. Builds the current and baseline Vite bundles into `.work/`.
6. Runs the baseline, current TypeScript and current WASM measurements in
   separate Node processes, so WASM memory and GC cannot contaminate the
   TypeScript timings.
7. Writes `results/latest.json`, `results/<timestamp>.json` and
   `results/latest.md`.

Useful flags:

- `--skip-browser` skips Chrome/Edge.
- `--skip-large` skips the 10,000-entry replay.
- `--skip-native` skips the native Rust measurements.
- `--quick` reduces iteration counts.
- `--skip-build` reuses `.work/` artifacts.

## Method

- Every timing uses explicit warm-up and fixed iterations; the report shows
  median and p95.
- TypeScript and WASM workloads use the same `setNotes` commands, state,
  journal entries, fixture and effect chain.
- Native Rust runs on parsed values, so its timings exclude the JSON boundary.
  The report shows native execution, native plus measured parse/serialize,
  WASM end-to-end and the residual.
- WASM timings include the JSON boundary: the kernel receives strings and
  returns strings. `state_roundtrip` separates parse and wire serialization
  from replay work.
- Replay shape is checked at every size. `setNotes` entries are non-undoable
  and coalesce; the 10,000-entry input grows the applied ledger, not the final
  journal. A separate input-journal state measures clone and roundtrip cost of
  a genuinely large journal.
- Parity is asserted before a WASM number is reported: canonical bytes,
  canonical state, effect graph, effect chain and replay notes and shapes.
- Browser startup reuses one browser process, discards one warm-up page and
  measures five pages through the Chrome DevTools Protocol. No Playwright
  install is required.
- Bundle size is the sum of emitted `.js` assets; WASM and glue sizes are
  measured separately.
- Linear memory is measured as the WASM buffer size. Live bytes are not exposed
  by WebAssembly; the report keeps allocated memory, RSS delta and
  fresh-instance allocation separate.

## Profile

After a run, profile the WASM replay with Node:

```sh
node --cpu-prof --cpu-prof-dir=benchmarks/engine-migration/.work/profile \
  --cpu-prof-name=replay-5000.cpuprofile \
  benchmarks/engine-migration/profile.ts \
  benchmarks/engine-migration/.work/wasm-node/grimoria_wasm.js \
  benchmarks/engine-migration/.work/native-inputs/journal-5000.json
node benchmarks/engine-migration/profile-summary.ts \
  benchmarks/engine-migration/.work/profile/replay-5000.cpuprofile \
  benchmarks/engine-migration/results/profile-5000.json
```

The native crate under `native/` calls the domain directly and is not part of
`npm run verify` or the production workspace.

## Limits

- Startup is JS-only. The current production build does not load the WASM
  kernel, so startup does not include WASM download, instantiation or adapter
  work.
- `WebAssembly.compile` can hit V8's compiled-module cache after the first
  load. Use `freshLoad` and `loadAndFirstCall` for initialization budgets.
- Results are machine-specific. Compare only runs from the same host and
  toolchain.
- This harness is evidence, not a merge gate. ADR budgets remain authoritative;
  `REPORT.md` does not relax them.
