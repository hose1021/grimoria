## Summary

<!-- What changed and why, in the Storyteller or developer terms. -->

## Issue

Issue: #N

Closes #N

## Changes

- Implemented:
- Removed:
- Preserved behavior:

## Risk

<!-- R0 docs/tooling, R1 UX or refactor, R2 localized gameplay fix, R3 role,
     cross-role, command/state, storage/privacy/offline or policy. The diff
     decides the minimum; a reviewer may elevate it. -->

Risk:

## Rules check

Rules check: not applicable

<!-- Keep exactly one `Rules check:` line: compliant, conflict, unverified or
     not applicable. An R2 gameplay or rule-owned change needs compliant,
     conflict or unverified; compliant cites the pinned wiki oldid and rule ID.
     Only a change that touches no game rule may say not applicable. -->

## Verification

Evidence:

- `<command that passed>`
- Not run: `<command>` (`<reason>`)

For an R2 gameplay fix also add:

- Source: `<pinned wiki URL with oldid>`
- Rule: `<stable rule id>`
- RED: `<command that failed before the change>`
- GREEN: `<command that passed after it>`

For an R3 policy, CI or release change also add:

- Changed files: `<summary or list from git diff>`
- Rules check: `<rule ids or an explicit statement that no game rule is touched>`
- RED: `<required check or gate that failed before the change>`
- GREEN: `<required check or gate that passed after it>`

A release pull request to `main` describes its actual diff and risk, including
any code included on a release branch, not only the version bump.

| Check | Result |
| --- | --- |
| Typecheck | |
| Lint | |
| Unit tests | |
| Integration tests | |
| Browser tests | |
| Production build | |
| Domain-specific checks | |

Report only executed checks. Name the RED and GREEN commands for a behavior
change.

## Review

- Reviewer:
- Reviewed commit:
- Findings:
- Remaining findings:
- Verdict:

## Impact

<!-- Where applicable: files added/deleted, dependencies, documentation size,
     CI duration, performance. Use measured values. -->

## Remaining work

<!-- Actual blockers and explicitly deferred work, or "None". -->

## Status

READY / BLOCKED

Exact HEAD:

Owner approval required before merge.
