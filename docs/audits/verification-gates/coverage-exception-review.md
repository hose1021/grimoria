# Coverage exception review register (#823)

This record reviews the unresolved coverage exceptions: the official rules
whose trace status is `ROLE_LEVEL_ONLY` (105) or `ENGINE_PARTIAL` (32), and the
UI exceptions in `ui-rule-exceptions.json` (99) and
`ui-contract-exceptions.json` (10). The current tree has 109 UI exceptions,
not 111: #816 removed the stale `UI-072` exception after the AL VS AL `/help`
contract gained its test, and the #823 remediation mapped the `UI-018` reset
contract to its existing browser case. The same remediation removed
`ROLE-TINKER-007` because the pinned Tinker.r3282 source has no such sentence
(its atomic mapping is recorded in `removed-verification.json`), and mapped
`ROLE-MONK-005` and `ROLE-SOLDIER-002` after the mixed-script Demon
protection tests were added (Monk and Soldier became engine-verified, Tinker
was unsupported and removed, and UI-018 was mapped). The initial independent
row-by-row review approved 223 rows and rejected 24; after remediation the
re-review passed (final round 3 PASS at `413e8bd9`). The remaining 243 rows
were independently reviewed and owner-approved on 2026-12-16 per #825 comment
7778022131. No waiver was granted for any confirmed in-scope gameplay, data or
privacy defect.

## Per-row registers

Every row carries its own review object beside its id, statement/source and
reason. The JSON registers are the review register; the checker rejects a row
without it.

- Official rule exceptions: `docs/audits/rule-exceptions/{tb,bmr,snv,carousel,shared}.json`.
- UI rule exceptions: `docs/audits/verification-gates/ui-rule-exceptions.json`.
- UI contract exceptions: `docs/audits/verification-gates/ui-contract-exceptions.json`.

Each review object records:

| Field | Meaning |
| --- | --- |
| `ruleId` | The rule or contract id this row reviews; must equal the row id. |
| `reviewedBy` / `reviewedAt` | The implementer review author and date; automatic or bootstrap names are rejected. |
| `disposition` | `non-mechanical`, `out-of-scope`, `evidence-mapped`, `mechanical-gap`, `shared-surface`, `missing-screen-test` or `app-internal-surface`. |
| `risk` | `low`, `medium` or `high`, based on the consequence of the remaining evidence gap. |
| `independentReview` | `approved` after the independent row-by-row review; `pending` before review. |
| `ownerApproval` | `approved` with an `ownerReference` and a completed independent review; `pending` before the owner answers #825 question 2. |
| `expiresOn` | `2027-06-30`; every row is reviewed again at the next release or expiry, whichever comes first. |

## Dispositions and counts (2026-12-16)

Counts below come from each row's `review.disposition` and `review.risk`.

| Register | Rows | Disposition | Risk |
| --- | ---: | --- | --- |
| `tb.json` | 12 | 6 non-mechanical; 6 out-of-scope | 12 low |
| `bmr.json` | 19 | 15 non-mechanical; 3 evidence-mapped; 1 out-of-scope | 16 low; 3 medium |
| `snv.json` | 52 | 25 non-mechanical; 21 evidence-mapped; 6 out-of-scope | 31 low; 21 medium |
| `carousel.json` | 9 | 9 evidence-mapped | 6 medium; 3 low pending owner review |
| `shared.json` | 45 | 31 non-mechanical; 9 evidence-mapped; 5 out-of-scope | 36 low; 9 medium |
| `ui-rule-exceptions.json` | 99 | 82 shared-surface; 13 missing-screen-test; 4 app-internal-surface | 82 low; 17 medium |
| `ui-contract-exceptions.json` | 10 | 10 missing-screen-test | 10 medium |

The 137 official entries equal the trace count (`ROLE_LEVEL_ONLY` 105 +
`ENGINE_PARTIAL` 32): 77 `non-mechanical`, 42 `evidence-mapped` and 18
`out-of-scope`. The three Catfishing host-choice rows await owner review. There
are zero `mechanical-gap` rows. The 109 UI entries are
99 verified engine rules without a dedicated UI contract plus 10 contracts
without behavioral evidence.

## Owner decision and independent review status

The 243 rows reviewed under #825 are **independently reviewed and owner-approved**
(`review.independentReview: "approved"`, `review.ownerApproval: "approved"`,
`review.ownerReference: "https://github.com/hose1021/grimoria/issues/825#issuecomment-7778022131"`,
`decidedBy: "Owner approval 2026-12-16 (#825 comment 7778022131)"`). The
independent row-by-row review initially approved 223 rows and rejected 24; the
remediation re-review passed in rounds 1 and 2 and final round 3 PASS at
`413e8bd9`. Four rows were removed or mapped: `ROLE-MONK-005` and
`ROLE-SOLDIER-002` became engine-verified, `ROLE-TINKER-007` was unsupported
and removed, and `UI-018` was mapped to its existing browser case. The owner
approved the justified remaining 243 exceptions on 2026-12-16 under #825
question 2 (comment 7778022131), with no waivers for confirmed in-scope
gameplay, data or privacy defects. The checker fails an `approved` row without
an owner reference and a completed independent review.

Any confirmed in-scope gameplay, data-loss or privacy defect remains a defect,
not an exception: the `mechanical-gap` disposition exists for those rows, and
none is recorded as justified.

## Verification

```sh
node scripts/check-rule-exceptions.ts
node scripts/check-acceptance.ts
node scripts/verification/gates.ts --scope=all
```
