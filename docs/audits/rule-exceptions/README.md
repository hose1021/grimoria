# Documented rule exceptions

Every official sentence that is not sentence-verified is either a recorded
mechanical gap or a documented non-mechanical exception. The registers are
split by edition and shared group:

- `tb.json`, `bmr.json`, `snv.json`, `carousel.json` — role-scoped rules.
- `shared.json` — `role === null` categories (CORE, SETUP, NIGHT, DAY, VOTE,
  EXEC, DEATH, STATUS, INFO, WIN, ST).

Each entry is:

```json
{
  "id": "ROLE-...",
  "statement": "the pinned sentence",
  "source": { "file": "docs/official/wiki/....wikitext", "page": "....", "revision": 0, "section": "...." },
  "status": "non-mechanical-exception",
  "reason": "why the sentence has no engine-visible consequence, or what evidence is missing",
  "evidence": "src/....test.ts::test name — assertion (covered-but-unmapped only)"
}
```

Statuses:

- `non-mechanical-exception` — physical action, gesture, wording/advice,
  player conduct, or Storyteller presentation with no engine-visible
  consequence. The reason names the kind; the source is the pinned official
  text.
- `mechanical-gap` — a mechanical consequence with no sufficient test. The
  reason names the missing assertion. This is not an exception; it is open
  work.
- `covered-but-unmapped` — an existing test asserts the sentence; the evidence
  names the test and assertion, and the atomic map can be reviewed separately.

Each entry also carries a `review` object (#823): `ruleId` matching the entry,
the named `reviewedBy` and `reviewedAt`, `independentReview`, `ownerApproval`
(`pending` until #825 answers, or `approved` with an owner reference and a
completed independent review), `risk` (`low`/`medium`/`high`), `disposition`
(`non-mechanical`, `out-of-scope`, `evidence-mapped` or `mechanical-gap`),
and the `expiresOn` renewal date, plus top-level `decidedBy`. All current rows
are independently reviewed and owner-approved on 2026-12-16
(`ownerReference: "https://github.com/hose1021/grimoria/issues/825#issuecomment-7778022131"`). The per-row registers and the summary in
`docs/audits/verification-gates/coverage-exception-review.md` are the review
record; automatic/bootstrap reviewers and approved rows without evidence are
rejected.

`node scripts/check-rule-exceptions.ts` proves the union of the registers
covers exactly every official rule whose status is `ROLE_LEVEL_ONLY` or
`ENGINE_PARTIAL`, rejects duplicates and extras, requires a pinned source and
a non-empty reason, requires the review metadata, requires test evidence for
`covered-but-unmapped`, and checks any recorded `counts`/`count` metadata
against the entries. It runs in `npm run verify` and CI.

The register does not claim 535/535 verified sentences. It makes every remaining
sentence either evidenced or explicitly non-mechanical with a pinned source.
