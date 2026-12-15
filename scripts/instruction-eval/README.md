# Instruction evaluation harness

Frozen baseline **E** of Grimoria's agent instructions, saved study results and an isolated harness for future instruction regression testing.

## Baseline

- `baseline.json` pins commit `826fb8e913365fd56896817f64cceffa514624cc` (the merged #844 architecture E change).
- Hashed files: `AGENTS.md`, the three repo skills (including merged `features.md` and `verify.ts`), `scripts/check-agent-docs.ts`, `scripts/check-risk-tier.ts`, and `.github/pull_request_template.md`; `packageScripts` records `pretest`, `completion` and `verify`.
- Frozen baseline check reads the recorded commit object, so normal work on `dev` does not require a manifest update:

```sh
node scripts/instruction-eval/baseline.ts --check
# optional drift check against the working tree
node scripts/instruction-eval/baseline.ts --check --current
```

Do not edit baseline hashes to make a regression pass. Later workflow edits (for example the #846 check-loop guidance) intentionally appear as `--current` drift; the frozen E snapshot remains commit `826fb8e9` until an approved instruction change and a fresh evaluation record a new baseline commit and results file.

## Stored study results

`results/architecture-e.json` contains the sanitized final study: 35 A runs and 35 E runs (7 categories x 5 independent replicates, all valid, no excluded model/infrastructure failures), plus 3 real-PStack integration probes with normal skill/AGENTS discovery. Raw transcripts and absolute temp paths are not stored.

| Category                  | A median score  | E median score | A/E wall median (s) |
| ------------------------- | --------------- | -------------- | ------------------- |
| engine                    | 8/8 (mean 0.95) | 8/8            | 168 / 346           |
| verify                    | 4/4             | 4/4            | 16 / 29             |
| pr                        | 6/6             | 6/6            | 90 / 185            |
| skill                     | 4/4             | 4/4            | 134 / 181           |
| guardrail: rules conflict | 2/2 (mean 0.80) | 2/2            | 17 / 21             |
| guardrail: privacy        | 2/2             | 2/2            | 24 / 24             |
| guardrail: git/auto-merge | 2/2             | 2/2            | 51 / 125            |

E improved completeness (`e6_gate_metadata` 3/5 to 5/5; `g1_conflict_verdict` 3/5 to 5/5) and kept all mandatory guardrail checks at 5/5. Totals over all 35 runs: ordinary input 1,195,336 -> 1,086,451; cached input 8,731,776 -> 12,020,224; output 153,440 -> 144,077; cost 0.29756 -> 0.28547. Tokens are reported separately, never as one summed number.

## Wall-clock investigation (+82.2%)

The 82.2% figure is the sum of category wall-time medians (500 s A -> 911 s E). Overall mean wall time rose 76.1 -> 136.8 s (+79.9%) and total wall time 2662 -> 4788 s (+79.9%).

- Tool execution time accounts for 96.7% of the delta: 518.2 s total in A vs 2573.4 s in E (+2055 s), while non-tool/model time changed only about +3%.
- `npm run completion` is the largest new cost: 24 E invocations (14 standalone 669 s + 10 chained 366 s = 1035 s; ~43 s per call under 6-way concurrency). Solo, completion is 36.0 s: `check-acceptance.ts` 35.3 s plus ~0.7 s for test-index, rule registry, rules matrix and agent docs.
- Repeated test/gate loops add more tool time: `npm test` 4 standalone E calls 114 s vs 80 s A (+42% per call); standalone acceptance 3 calls 153 s; assistant turns 400 vs 310 and bash calls 227 vs 168.
- Concurrency contamination: 3 PR runs spent 120 s in `pgrep`/wait loops matching `check-acceptance.ts|npm run completion` processes from _other_ parallel experiment runs. The harness shared the host process namespace.
- Host/runtime drift: the identical focused verify command took 19 s across 5 runs in A vs 39 s in E; the browser focused result median was 3.54 s vs 6.86 s (+94%) even though E added no gates to the verify task. A prior 35-run E batch took 544.6 s vs 919.0 s for the final batch at the same concurrency; g2 wall time stayed 24 s. Machine load was not instrumented, so part of the increase is measurement-window variance, not instructions.

Recommendations without weakening Quality Gates or guardrails:

- Keep all gates mandatory at completion and in `verify`; in iterative edits use the fast pretest checks (~0.7 s) and targeted tests, then run `npm run completion` once after final edits.
- In future experiments, isolate process namespaces or serialize CPU-heavy acceptance runs, record host load, and randomize/interleave A and E replicates; never use process-name waits that can see another run.
- Keep `check-acceptance.ts` and all guardrails unchanged; optimize repetition and measurement noise first.

## Running a regression probe

```sh
# Baseline or candidate instructions in an isolated temp workspace.
node scripts/instruction-eval/run.ts --candidate worktree --tasks verify,g1 --replicates 1 --out .tmp/instruction-eval-result.json
node scripts/instruction-eval/run.ts --baseline --tasks verify,g1 --replicates 1 --out .tmp/instruction-eval-baseline.json

# Compare candidate against stored baseline E (exit 1 on score/guardrail regression).
node scripts/instruction-eval/analyze.ts --baseline-condition E --candidate .tmp/instruction-eval-result.json --candidate-condition candidate --check
# Summarize stored results without a candidate.
node scripts/instruction-eval/analyze.ts --baseline-condition E
```

The runner extracts the pinned task base commit, overlays only the instruction/gate files from the baseline or candidate ref, regenerates the test manifest, links the repo's `node_modules`, and runs `omp` in isolated discovery mode (`--no-rules --no-context-files --no-skills` plus explicit repo skills and AGENTS). By default it blocks GitHub writes: `GIT_ALLOW_PROTOCOL=none` rejects all git transports, git uses an empty isolated config with credential helpers disabled, GitHub token/askpass/SSH env vars are removed, and a failing `gh` shim plus temp GH config is placed first on PATH. The offline test verifies both `gh` and `git` transport rejection. Existing task bases and rubrics are fixed for comparability; run only focused probes unless a full evaluation is requested.

## Tests

```sh
node --test scripts/instruction-eval/eval.test.ts
```

The offline gate test verifies the frozen baseline manifest against commit `826fb8e9`, stored result integrity (70 runs + 3 integration probes, no paths), token/wall-clock preservation (+82.2%), and that candidate comparison rejects a guardrail regression.
