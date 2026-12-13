# ADR 0008: The UI gate proves screen behavior, not file existence

- Status: Accepted
- Date: 2026-12-12
- Issue: #735

## Context

The UI contract gate proved that a cited source and a cited test file existed.
It did not prove that the test exercised the screen, and a `CONTRACT_TESTED`
contract could cite a core engine test that never rendered anything. A green
gate therefore said nothing about the screen.

The registry has 156 verified engine rules. 92 of them had no UI contract at
all. Of 87 UI contracts, 34 were `CONTRACT_TESTED`, mostly citing core tests.

## Decision

### 1. Evidence levels have observable meanings

- `BROWSER_VERIFIED`: a named case in `scripts/browser-check.ts` drives the
  real route and asserts the behavior. The case must exist in the test manifest.
- `COMPONENT_TESTED`: a test under `src/ui/**/*.test.ts(x)` asserts the
  component or the pure function the component renders from. The file must
  exist in the test manifest.
- `CONTRACT_TESTED`: the weakest level. It needs a UI test whose name carries
  one of the contract's rule ids, so the citation itself names the rule. A core
  engine test is not enough.
- `STATIC_VERIFIED`, `UNREACHABLE` and `OUT_OF_SCOPE` stay findings, not
  coverage.

### 2. Rule ids are checked, not papered over

`scripts/verification/sync-ui-contracts.ts` reads the verified rules from
`rules/roles/*.json` and `rules/shared.json`. It never writes a contract: a
verified rule that appears in no `ruleIds` array and no
`ui-rule-exceptions.json` entry is a failure for the author to justify.
`npm run verify` runs it before `rules:check`.

The tool cannot invent a screen family to make the count green. If a rule has
no distinct screen behavior, the exception names the surface that shows its
state, why no dedicated control exists, and the engine test that proves the
mechanic.

### 3. `rules:check` requires UI coverage or an exception

`npm run rules:check` now fails when a verified engine rule appears in no UI
contract and in no explicit exception. An exception must carry an id, a
specific reason, a `decidedBy` owner and an ISO date. A stale exception, an
exception for a covered rule, a duplicate id or a missing field fails.

### 4. Contract exceptions are explicit

`docs/audits/verification-gates/ui-contract-exceptions.json` lists the twelve
contracts whose surface has no behavioral test yet. The reason names the exact
surface and the existing assertion; a general "no UI" phrase is not accepted.
An excepted contract does not count as coverage for its rule ids.

`docs/audits/verification-gates/ui-rule-exceptions.json` lists the 95 verified
rules without a proving UI contract. Each entry names the surface, why it has no
separate control, and the engine test that proves the mechanic. Both files
record `decidedBy` and an ISO date, and a stale entry fails.

### 5. The gate is a fixture-tested rule

`scripts/verification/gate-rules.test.ts` proves:

- a `CONTRACT_TESTED` contract without a UI test name carrying its rule id
  fails, and passes when the name carries it;
- `COMPONENT_TESTED` without a `src/ui` test fails;
- an exception without a reason fails, and a stale exception fails;
- a verified rule without a contract or exception fails, and a covered rule
  passes.

## Invariants

1. A core test never satisfies `CONTRACT_TESTED`.
2. A verified engine rule is named by a contract `ruleIds` array or an explicit
   exception; `sync-ui-contracts.ts --check` never adds one.
3. An exception is visible, owned, dated and can become stale.
4. A verified engine rule has a UI contract or an explicit exception.
5. Existing browser and component checks keep their strength; no test is
   deleted or weakened.

## Non-goals

- Proving that a test asserts the semantics of the rule it names. Mutation
  probes and review remain that control.
- A dedicated browser case for every one of the 72 roles.
- Replacing engine tests with UI tests.

## Verification

- `node --test scripts/verification/gate-rules.test.ts` - the fixture cases.
- `npm run rules:check` - every verified rule has a contract or exception.
- `node scripts/verification/sync-ui-contracts.ts --check` - the coverage check
  fails on an unmentioned verified rule and passes with an exception.
- `node scripts/verification/gates.ts --scope=verified` - contract evidence and
  rule coverage.
- `npm run verify` - the PR gate.
