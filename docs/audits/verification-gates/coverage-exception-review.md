# Coverage exception review register (#823)

This record reviews every unresolved coverage exception on `origin/dev`
`4909295f`: the official rules whose trace status is `ROLE_LEVEL_ONLY` (107) or
`ENGINE_PARTIAL` (30), and the UI exceptions in `ui-rule-exceptions.json` (99)
and `ui-contract-exceptions.json` (11). The current tree has 110 UI exceptions,
not 111: #816 removed the stale `UI-072` exception after the AL VS AL `/help`
contract gained its test. No exception in this review is accepted yet.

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
| `disposition` | `non-mechanical`, `out-of-scope`, `evidence-mapped`, `shared-surface`, `missing-screen-test` or `app-internal-surface`. |
| `risk` | `low`, `medium` or `high`, based on the consequence of the remaining evidence gap. |
| `independentReview` | `pending` until the independent PR reviewer signs the register. |
| `ownerApproval` | `pending` until the owner answers #825 question 2. `approved` requires an owner reference and a completed independent review. |
| `expiresOn` | `2027-06-30`; every row is reviewed again at the next release or expiry, whichever comes first. |

## Dispositions and counts (2026-12-16)

| Register | Rows | Disposition | Risk |
| --- | ---: | --- | --- |
| `tb.json` | 14 | 14 non-mechanical | 14 low |
| `bmr.json` | 20 | 16 non-mechanical; 4 covered-but-unmapped | 16 low; 4 medium |
| `snv.json` | 52 | 31 non-mechanical; 21 covered-but-unmapped | 31 low; 21 medium |
| `carousel.json` | 6 | 6 covered-but-unmapped (host-choice rows) | 6 medium |
| `shared.json` | 45 | 36 non-mechanical; 9 covered-but-unmapped | 36 low; 9 medium |
| `ui-rule-exceptions.json` | 99 | 79 shared-surface; 16 missing-screen-test; 4 app-internal-surface | 79 low; 20 medium |
| `ui-contract-exceptions.json` | 11 | 11 missing-screen-test | 11 medium |

The 137 official entries equal the trace count (`ROLE_LEVEL_ONLY` 107 +
`ENGINE_PARTIAL` 30). There are zero `mechanical-gap` rows. The 110 UI entries
are 99 verified engine rules without a dedicated UI contract plus 11 contracts
without behavioral evidence.

## Owner decision and independent review status

All 247 rows are explicitly **pending owner approval** (`ownerApproval:
"pending"`, `decidedBy: "pending-owner-approval (#825)"`). The owner's #825
question 2 decides whether these justified exceptions are accepted for v1.0.0;
this review does not claim that acceptance. The independent PR reviewer must
also confirm the per-row dispositions and risks before the register is signed.
The checker fails an `approved` row without an owner reference and a completed
independent review.

Any confirmed in-scope gameplay, data-loss or privacy defect remains a defect,
not an exception: the `mechanical-gap` disposition exists for those rows, and
none is recorded as justified.

## Verification

```sh
node scripts/check-rule-exceptions.ts
node scripts/check-acceptance.ts
node scripts/verification/gates.ts --scope=all
```
