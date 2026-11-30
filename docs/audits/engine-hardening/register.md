# Phase 5H engine hardening register

Status: plan for owner review. No hardening source edit is applied.

- Baseline: `origin/dev` `e8b2209bd2b75304cd6d04c814b92a0a1e157f3e`.
- Change: `openspec/changes/rust-engine-hardening/`.
- ADR: `docs/adr/0007-engine-hardening.md`.
- Prioritized plan: `docs/audits/engine-hardening/plan.md`.
- Baseline evidence: `docs/audits/engine-hardening/baseline.md`.
- Sources: BENCH, AUDIT, PGAME, ROLE, CONF, WASM Audit and WASM Design handoffs
  dated 2026-11-30.

## Legend

**Severity**: Critical, High, Medium, Low, Info. **Priority**: P1 = required for
5H; P2 = required or explicitly deferred with a test; P3 = owning later phase;
P4 = record only. **Disposition**: `fix-5h`, `verify-5h`, `defer-phase5`,
`defer-phase6`, `defer-phase7-8`, `owner-decision`, `no-action`.

**Evidence class**: A = pinned official-rule expectation; B = TypeScript parity;
C = Rust internal invariant, mutation or benchmark evidence. A and B are never
substituted for each other.

**Owner**: `kernel`, `persistence`, `security`, `performance`, `verification`,
`rules`, `integration`, `owner`.

## Workstream mapping

| Workstream | Register rows |
| --- | --- |
| 1. Shared command kernel | F-02, F-06, F-07, F-08, N-03, N-04, N-05, R1, R2, R5, R6, R7 |
| 2. Persistence and security | F-02, F-04, F-05, F-06, F-07, F-08, F-09, F-12, N-03, N-04, N-05, R1-R10 |
| 3. Performance | F-01, N-01, N-02, BENCH-01-BENCH-07 |
| 4. Verification | All corrected rows; CONF rows; ROLE and WASM Design gates are deferred |

## Security register (WASM Audit)

| ID | Sev | Owner | Pri | Disposition | Regression test | Acceptance criterion |
| --- | --- | --- | --- | --- | --- | --- |
| F-01 | Medium | performance | P1 | fix-5h | `T-REPLAY-01` 1/1k/10k replay and adversarial journal | Replay uses one draft, one canonical hash and no per-entry full-state clone; 1,000 entries meet the ADR row; input state unchanged on failure |
| F-02 | Medium | kernel | P1 | fix-5h | `T-LIMIT-01` applied ledger 99,999/100,000/100,001 | The immediate apply response parses under the same `Limits`; the 100,001 transition rejects before commit and leaves state unchanged |
| F-03 | Medium | security | P2 | fix-5h | `T-LIMIT-02` `u32::MAX` kernel exports | Every `kernel_*` count/length is clamped or returns a structured limit failure; no multi-GB allocation; test-only exports are not in the production `cdylib` |
| F-04 | Medium | persistence | P1 | fix-5h | `T-PROTO-01` wire and save vectors | `__proto__`, `constructor` and `prototype` are rejected or encoded at the boundary; canonical and wire identity agree; no prototype mutation |
| F-05 | Medium | kernel | P1 | fix-5h | `T-PROTO-02` command-id parity | Both engines reject prototype-named ids; no ledger record is created; `Object.prototype` names cannot satisfy idempotency |
| F-06 | Low | persistence | P1 | fix-5h | `T-JOURNAL-01` non-object base | Apply rejects before mutation; replay rejects; no silent repair |
| F-07 | Low | persistence | P1 | fix-5h | `T-JOURNAL-02` missing/empty/non-hex identity | Type-only matching never returns idempotent; a changed payload is a conflict or rejection |
| F-08 | Low | persistence | P1 | fix-5h | `T-JOURNAL-03` `[42, valid]` | The whole journal is rejected; the later command is not applied; state and journal are unchanged |
| F-09 | Low | security | P2 | fix-5h | `T-LIMIT-03` 3 x 16 MiB inputs | One aggregate request budget; unsupported operations reject before parsing; output is bounded |
| F-10 | Low | security | P3 | defer-phase7-8 | `T-SUPPLY-01` CI action pins and advisory scan | Actions are SHA-pinned, Cargo uses `--locked`, and an advisory scan is recorded; no gate is weakened |
| F-11 | Info | security | P3 | defer-phase7-8 | `T-PRIVACY-01` projection negatives | No `roleId`, `notes`, `journal.base`, poison/drunk id, protection id or Butler master in player-facing output; production stays on TypeScript |
| F-12 | Info | security | P2 | verify-5h | `T-PRIVACY-02` diagnostic policy test | Diagnostics carry paths and digests only; identifiers are bounded; `lifecycle_check` and `invariants_check` do not expose notes, roles or names |
| N-01 | Medium | performance | P1 | fix-5h | `T-EFFECT-01` 50/100/200/1,000 effects | One cached adjacency/topological pass; accepted effect count is bounded; p95 is linear or near-linear and meets the recorded budget |
| N-02 | Medium | performance | P1 | fix-5h | `T-CASCADE-01` 1k/10k/100k items | Heap or ordered-set ready queue with precomputed keys; no `remove(0)` or per-comparison `Vec` allocation; items are capped |
| N-03 | Low/Medium | kernel | P1 | owner-decision | `T-CYCLE-01` cyclic Soldier/Mayor/predicate | Owner chooses explicit `CYCLIC_EFFECT_DEPENDENCY` on every predicate or a documented validated precondition; one graph is resolved per call |
| N-04 | Low/Medium | kernel | P1 | fix-5h | `T-SURFACE-01` deferred/Pukka through every export | Every command and query rejects the same unsupported state before effect resolution |
| N-05 | Low | kernel | P1 | fix-5h | `T-SURFACE-02` `roleId: 42`, missing/duplicate effect id | Validators agree; field types are checked; missing/duplicate effect ids reject before graph construction; no `"undefined"` key |

## Persistence register (PGAME)

| ID | Sev | Owner | Pri | Disposition | Regression test | Acceptance criterion |
| --- | --- | --- | --- | --- | --- | --- |
| R1 | High | persistence | P1 | fix-5h | `T-LEDGER-01` fingerprint/identity/neither matrix | Only a matching fingerprint or 32-hex identity is idempotent; no-key and empty/non-hex records reject; released corpus passes |
| R2 | High | persistence | P1 | fix-5h | `T-JOURNAL-04` missing version/timestamp/payload | Journal entries missing `rulesetVersion`, `at` or a non-null payload reject; no current rules or wall clock substitution |
| R3 | Medium | persistence | P2 | fix-5h | `T-LEGACY-01` corrupt v3 plus valid v2 | v3 is tried, v2 is used on failure, the failed key is reported, both keys remain |
| R4 | Medium | persistence | P1 | fix-5h | `T-PROTO-03` save/import prototype keys | Prototype keys are rejected at load/import; unknown ordinary fields stay data; save/export does not drop them silently |
| R5 | Medium | persistence | P1 | fix-5h | `T-RULESET-01` 15-version fixture | Every historical case carries a valid fingerprint or identity; 15/15 prepare and replay; no case is merged into one journal |
| R6 | Medium | persistence | P1 | fix-5h | `T-SURFACE-03` save-surface matrix | One save-surface validator; TS and Rust agree on notes, applied, journal, winner, roleId and deferred effects; deferred effects are a migration gap |
| R7 | Low | persistence | P1 | fix-5h | `T-REPLAY-02` R7 checklist | Journal integrity, ledger identity, fingerprint presence, idempotency and canonical state pass separately; fingerprint-to-identity normalization is documented |
| R8 | Low/Medium | persistence | P2 | fix-5h | `T-IMPORT-01` non-reproducing journal | Import replays or marks the journal non-reproducible; a directly edited notes state cannot import as valid |
| R9 | Low | persistence | P2 | verify-5h | `T-UTF16-01` legacy save and wire vectors | Lone surrogates, NUL, `café`, `😀`, `-0`, `1e21`, `2^53+1` and integer-key order round-trip exactly; duplicate keys/non-finite fail closed |
| R10 | Info | persistence | P2 | verify-5h | `T-STORE-01` atomic persistence suite | One write per allowed command; rejected/choice unchanged; write failure rolls back; cross-tab and backup limits stay documented |

## Performance register (BENCH)

Measured on the merged harness, Windows x64, i7-12700F, Node 26.13.0, Rust
1.98.1. ADR 0006 budgets are unchanged.

| ID | Sev | Owner | Pri | Disposition | Regression test | Acceptance criterion |
| --- | --- | --- | --- | --- | --- | --- |
| BENCH-01 | High | performance | P1 | fix-5h | `T-BENCH-01` ADR apply p95 | Apply p95 <= 1.50 ms on the same host and workload |
| BENCH-02 | Medium | performance | P1 | fix-5h | `T-BENCH-02` ADR preview p95 | Preview p95 <= 0.15 ms |
| BENCH-03 | Medium | performance | P1 | fix-5h | `T-BENCH-03` ADR idempotent reuse | Idempotent reuse p95 <= 0.02 ms |
| BENCH-04 | High | performance | P1 | fix-5h | `T-BENCH-04` 1,000-entry replay | p95 <= 1,200 ms and <= 1.2 ms/entry |
| BENCH-05 | High | persistence | P1 | fix-5h | `T-BENCH-05` committed 18-entry legacy journal | TS p95 8.239 ms fails the 6.0 ms budget; Rust/WASM returns `journal-dependency` and stays `UNVERIFIED`; a synthetic journal never substitutes; the row is not reported as met |
| BENCH-06 | High | performance | P1 | fix-5h | `T-BENCH-06` WASM linear memory | <= 16 MiB after the largest accepted workload, or the row stays failing and cutover stays blocked |
| BENCH-07 | Medium | performance | P1 | fix-5h | `T-BENCH-07` 10,000-entry replay | No ADR budget; report the actual result and do not replace the 1,000-entry budget with it |
| BENCH-08 | Info | performance | P4 | no-action | `T-BENCH-08` bundle and startup | JS bundle 279 KiB brotli and startup p95 98.7 ms are within the ADR rows; re-record, do not relax |

## Gameplay audit register (AUDIT, deferred)

These are confirmed rule-visible defects or documentation gaps. They are not
implemented in 5H. Each owning phase must add the pinned-source test and the
owner decision where recorded. A 5H diff that changes one of these outcomes is a
scope violation.

| ID | Sev | Owner | Pri | Disposition | Regression test | Acceptance criterion |
| --- | --- | --- | --- | --- | --- | --- |
| H1 | High | rules | P3 | defer-phase6 | `T-AUD-H1` Vortox false-information case | Pinned Vortox r3017 outcome; owning phase test; no 5H change |
| H2 | High | rules | P3 | defer-phase6 | `T-AUD-H2` five-player Evil Twin win | No winner while both twins live; pinned Evil Twin r3101 |
| H3 | High | rules | P3 | defer-phase6 | `T-AUD-H3` five-player evil Mayor | Evil Mayor's team wins; mixed-only caveat; pinned Mayor r2995 |
| H4 | High | owner | P3 | owner-decision | `T-AUD-H4` mid-game herring change | Decide defect versus guarded correction; if correction, require reason, journal entry and disclosure |
| H5 | High | rules | P3 | defer-phase6 | `T-AUD-H5` Shabaloth/Goon regurgitation | Refuse regurgitation while Goon-drunk; pinned r1790/r2977 |
| H6 | High | rules | P3 | defer-phase6 | `T-AUD-H6` resurrected Grandmother | Resurrected Grandmother wakes; stale step is removed; pinned r1775/r2978 |
| M1 | Medium | rules | P3 | defer-phase6 | `T-AUD-M1` Spy/Recluse registration | Host registration choice is applied; pinned r3118/r3007 |
| M2 | Medium | rules | P3 | defer-phase6 | `T-AUD-M2` Goon alignment and Monk drunk | Both outcomes match pinned Goon r2977 and `SYS-SCRIPTS-05` |
| M3 | Medium | rules | P3 | defer-phase6 | `T-AUD-M3` Artist second question | New instance has a fresh once-per-game ability; pinned Barber r1757 |
| M4 | Medium | rules | P3 | defer-phase6 | `T-AUD-M4` Savant third visit | One visit per holder per day; pinned Savant r2910 |
| M5 | Medium | rules | P3 | defer-phase6 | `T-AUD-M5` Juggler day-2 guess | Rejected after the first day; pinned Juggler r2401 |
| M6 | Medium | rules | P3 | defer-phase6 | `T-AUD-M6` Chambermaid declined wake | A declined wake counts as 1; pinned r2966 |
| M7 | Medium | rules | P3 | defer-phase6 | `T-AUD-M7` Professor-resurrected Washerwoman | The wake occurs; pinned r1775 |
| M8 | Medium | rules | P3 | defer-phase6 | `T-AUD-M8` Exorcist-chosen Zombuul | The Zombuul wakes; pinned r2973 |
| M9 | Medium | rules | P3 | defer-phase6 | `T-AUD-M9` "remains alive" narration | The narration matches the pinned protection wording |
| M10 | Medium | rules | P3 | defer-phase6 | `T-AUD-M10` Sweetheart Savant choices | Four legal choices and the effect are applied; pinned r2704 |
| M11 | Medium | rules | P3 | defer-phase6 | `T-AUD-M11` Mayor redirect | The host redirect is applied; pinned r2995 |
| M12 | Medium | rules | P3 | defer-phase6 | `T-AUD-M12` Mathematician count | Two occurrences produce 2; pinned r3153 |
| M14 | Medium | rules | P3 | defer-phase6 | `T-AUD-M14` Klutz after post-death change | No trigger after death; pinned r1758 |
| M13 | Medium | owner | P3 | owner-decision | `T-AUD-M13` Vigormortis support-effect release | Pinned "otherwise loses their ability" versus the tested next-step delay; owner ruling required |
| M15 | Medium | owner | P3 | owner-decision | `T-AUD-M15` Assassin versus Zombuul first death | Pinned Assassin r1786 and Zombuul r3022 conflict; owner ruling required |
| L1 | Low | rules | P4 | defer-phase6 | `T-AUD-L1` rule-source citation | Composition table is attributed to a source that contains it, or the citation is corrected |
| L2 | Low | rules | P4 | defer-phase6 | `T-AUD-L2` night-order citation | Night order cites its actual pinned source, not the Trouble Brewing page |
| L3 | Low | rules | P4 | defer-phase6 | `T-AUD-L3` oldid drift | Courtier r2968 and Chambermaid r2966 are used consistently |
| L4 | Low | rules | P4 | defer-phase6 | `T-AUD-L4` jinx status | Matrix and source notes match the seven verified behaviors |
| L5 | Low | rules | P4 | defer-phase6 | `T-AUD-L5` Dreamer/Sage pair storage | The stale "not stored" sentence is corrected |

Coverage drift recorded by the audit (TB-SLAYER-01, TB-VIRGIN-01,
TB-SOLDIER-01, TB-DRUNK-01, TB-SAINT-01, BMR-FOOL-01, BMR-MINSTREL-01,
BMR-PUKKA-07, BMR-GOON-01, BMR-LUNATIC-01, BMR-SHABALOTH-01,
BMR-ASSASSIN-01, BMR-MASTERMIND-01, BMR-GODFATHER-01, SNV-SEAMSTRESS-01,
SNV-JUGGLER-01, SNV-MATHEMATICIAN-01, SNV-ORACLE-01, SNV-SNAKECHARMER-01,
SNV-EVILTWIN-02, SNV-NODASHII-01/02) belongs to the owning phase evidence
register, not to this hardening change.

## Independent conformance register (CONF)

| ID | Sev | Owner | Pri | Disposition | Regression test | Acceptance criterion |
| --- | --- | --- | --- | --- | --- | --- |
| CONF-01 | Medium | verification | P3 | defer-phase6 | `IC-REG-02` (alias M1) | Expected outcome unchanged; case stays a confirmed divergence until M1 is fixed |
| CONF-02 | Medium | verification | P3 | defer-phase6 | `IC-DR-11` (alias M15) | Expected outcome unchanged; owner ruling required |
| CONF-03 | Medium | verification | P3 | defer-phase6 | `IC-DS-06` Mastermind extra day | The extra day continues; corpus expectation stays pinned |
| CONF-04 | Medium | verification | P3 | defer-phase6 | `IC-DS-07` Mastermind extra day | Same as CONF-03; the two cases are not merged |
| CONF-05 | Medium | verification | P3 | defer-phase6 | `IC-CH-BARB-01` Barber swap | The step accepts the two-target swap; expected outcome stays pinned |
| CONF-06 | Medium | verification | P3 | defer-phase6 | `IC-CH-MATH-01` (alias M12) | The seeded abnormal event reports 1; expected outcome stays pinned |
| CONF-CLASS | Info | verification | P2 | verify-5h | `fixtures/independent-conformance/run` | 13 unsupported, 8 ambiguous and 56 blocked cases stay classified; none counts as a pass; no expected outcome is edited |

## Phase 6 architecture risks (ROLE, deferred)

The Phase 4 effect graph, cascade, invariant checker and ruleset registry are
frozen inputs. Phase 6 may add typed fields and arms; it does not rebuild them.

| ID | Sev | Owner | Pri | Disposition | Regression test | Acceptance criterion |
| --- | --- | --- | --- | --- | --- | --- |
| ROLE-R1 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R1` engine-branch roles | Eight BMR/S&V roles move to typed capabilities before the Rust wave |
| ROLE-R2 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R2` effect parity | Poison/drunk, cycles, lifetime and cascade stay equal; deferred kinds are the residual risk |
| ROLE-R3 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R3` historical replay | 15 identities and predicates stay; application is completed by the owning phase |
| ROLE-R4 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R4` host choice | 17 host-choice rows have option/reason and negative tests |
| ROLE-R5 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R5` privacy | Lunatic, Evil Twin, Zombuul and bluffs pass projection tests |
| ROLE-R6 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R6` determinism | Seed, id and event order receive role-level vectors |
| ROLE-R7 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R7` wake requeue | One requeue algorithm; passed-slot tests |
| ROLE-R8 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R8` jinxes | Seven behavior tests, not registry entries only |
| ROLE-R9 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R9` performance | Per-wave measurement; static dispatch |
| ROLE-R10 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R10` state shape | Lossless state; typed views are read-only |
| ROLE-R11 | Medium | verification | P3 | defer-phase6 | `T-ROLE-R11` evidence separation | A and B evidence stay separate; no oracle fallacy |
| ROLE-R12 | Medium | integration | P3 | defer-phase6 | `T-ROLE-R12` interface freeze | Boundaries reconciled against the merged Phase 5 interfaces at `e8b2209`; no shared-file edit before that |
| ROLE-R13 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R13` snapshots | Event-time snapshots are written at the event and read-only afterward |
| ROLE-R14 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R14` once-per-game reset | Keyed ledgers and pinned tests after swap/resurrection |
| ROLE-R15 | Low | integration | P4 | no-action | `T-ROLE-R15` branch policy | Phase 5 is merged; Phase 6 integrates from merged dev, not the unmerged branch |
| ROLE-R16 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R16` team catalog | Lunatic, Tinker and Moonchild are Outsiders; a Rust catalog test asserts the pinned roster |
| ROLE-R17 | Medium | rules | P3 | defer-phase6 | `T-ROLE-R17` Pukka gate | The whole Pukka family is rejected until the resolver lands |
| ROLE-R18 | Medium | verification | P3 | defer-phase6 | `T-ROLE-R18` approved divergence | An approved divergence has an oracle-version record; no silent re-baseline |

## WASM integration gates (WASM Design, deferred)

| ID | Sev | Owner | Pri | Disposition | Regression test | Acceptance criterion |
| --- | --- | --- | --- | --- | --- | --- |
| WD-01 | High | integration | P3 | defer-phase7-8 | `T-WD-01` selection gate | `pg.engine=wasm` is denied while compatibility or any ADR budget fails; no silent fallback |
| WD-02 | High | integration | P3 | defer-phase7-8 | `T-WD-02` compatibility manifest | 47/47 commands, 72/72 roles, 172/172 rules, 15/15 rulesets, saves and projections complete before selection |
| WD-03 | Medium | integration | P3 | defer-phase7-8 | `T-WD-03` TS-only network capture | TS-only mode requests zero engine assets; WASM is fetched and cached only on selection |
| WD-04 | Medium | integration | P3 | defer-phase7-8 | `T-WD-04` loader lifecycle | Timeout, abort, late resolve and double install cannot create a store or install an engine |
| WD-05 | Medium | integration | P3 | defer-phase7-8 | `T-WD-05` full transaction equality | State, journal, applied, log, corrections, result and events compare; canonical state alone is insufficient |
| WD-06 | Medium | integration | P3 | defer-phase7-8 | `T-WD-06` diagnostics reuse | One safe-difference implementation; no state, name, role, note or dynamic key in output |

## Test plan index

| Test ID | Intended location |
| --- | --- |
| T-REPLAY-01, T-REPLAY-02 | `scripts/engine-hardening/replay.test.ts`, `benchmarks/engine-migration/` |
| T-LIMIT-01, T-LIMIT-02, T-LIMIT-03 | `scripts/engine-hardening/limits.test.ts`, `crates/grimoria-domain/src/command.rs` |
| T-PROTO-01, T-PROTO-02, T-PROTO-03 | `scripts/engine-hardening/prototype-keys.test.ts`, `scripts/wire-differential.test.ts` |
| T-JOURNAL-01..04, T-IMPORT-01, T-LEGACY-01 | `scripts/engine-hardening/journal-integrity.test.ts`, `fixtures/persistence/` |
| T-LEDGER-01, T-RULESET-01, T-SURFACE-03 | `scripts/engine-hardening/persistence.test.ts`, `fixtures/persistence/` |
| T-UTF16-01, T-STORE-01 | `scripts/wire-differential.test.ts`, `src/entry/store.test.ts` |
| T-SURFACE-01, T-SURFACE-02, T-CYCLE-01 | `scripts/engine-hardening/validator.test.ts`, `crates/grimoria-wasm/src/lib.rs` |
| T-EFFECT-01, T-CASCADE-01 | `benchmarks/engine-migration/`, `crates/grimoria-domain/src/effects.rs` |
| T-PRIVACY-01, T-PRIVACY-02 | `scripts/engine-hardening/privacy.test.ts`, `scripts/set-notes-diagnostics.test.ts` |
| T-BENCH-01..08 | `benchmarks/engine-migration/run-all.ts`, `docs/audits/engine-hardening/baseline.md` |
| T-WIN-01, T-WIN-02 | `scripts/wire-contract.test.ts`, `scripts/wire-differential.test.ts`, `scripts/archive-index.test.ts` |
| T-WASM-01 | wasm32 release job and the existing parity harnesses |
| T-SUPPLY-01 | `.github/workflows/ci.yml`, `scripts/check-cargo-graph.ts` |
| T-AUD-* | Owning phase tests; the audit probe is the reproduction, not a pass |
| T-ROLE-* | Phase 6 tests |
| T-WD-* | Phase 7/8 tests |

## Verification infrastructure (handoff maintenance items)

| ID | Sev | Owner | Pri | Disposition | Regression test | Acceptance criterion |
| --- | --- | --- | --- | --- | --- | --- |
| PGAME-M1 | Medium | verification | P1 | fix-5h | `T-WIN-01` wire contract and differential on Windows | Paths use `fileURLToPath(new URL("..", import.meta.url))`; `wire-contract` and `wire-differential` pass on this host without a duplicated drive prefix |
| PGAME-M2 | Low | verification | P2 | verify-5h | `T-WIN-02` archive symlink test | The symlink case runs in Linux CI; a Windows run that cannot create a symlink reports not run, never a pass |
| PGAME-M3 | Medium | verification | P1 | fix-5h | `T-WASM-01` release wasm32 parity | All persistence, wire, kernel and effect parity checks run against a `--release` wasm32 build before cutover; debug evidence stays labelled debug |

## Disposition summary

| Disposition | Count | Meaning |
| --- | ---: | --- |
| fix-5h | 30 | Corrected or bounded in this change |
| verify-5h | 5 | Proven by an existing or new gate, no behaviour change |
| owner-decision | 4 | N-03, H4, M13 and M15 |
| defer-phase6 | 46 | AUDIT, CONF and ROLE gameplay/architecture work |
| defer-phase7-8 | 8 | Projection, supply chain and WASM integration gates |
| no-action | 2 | BENCH-08 and ROLE-R15 |
