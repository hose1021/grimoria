# Secrets and obligations

Before the first night the Storyteller records the secret setup: the Fortune
Teller's red herring and the information some characters must be given. Each
obligation shows a checkmark once its answer is legal for the script in play.
The Demon bluffs live on `/bag`, not here.

## Sub-features

- `secrets-open` reaches `/secrets` from the setup flow.
- `secrets-herring` names the Fortune Teller's red herring; only good players
  are offered.
- `secrets-obligation` records a character's given answer, including the Drunk's
  false answer.
- `secrets-checkmark` marks an obligation done only when the pinned rule allows
  the answer, including Spy and Recluse registration.
- `secrets-zero` supports the Librarian's "no Outsiders in play" answer.
- `secrets-start` starts the first night only when no setup error remains.

## How to get to it (user POV)

- From setup, choose "Секреты" (or open `/secrets` directly).
- Fill each listed obligation; the checkmark updates as the answer becomes
  legal.
- Choose bluffs back on `/bag` (`#bag-bluffs`, `[data-act="edit-bluffs"]`).

## Driving it with the browser harness

Preconditions:

- A dealt game whose script contains the obligations under test. The
  `secrets-checks` case deals `washerwoman, chef, soldier, saint, spy, imp`.

- **Open.** Navigate to `/pocket/secrets`. The obligation list renders.
- **Unanswered.** Read `[data-obligation="washerwoman"]`. It contains `○`, so the
  obligation is not done.
- **Not-in-play without the Spy in the pair.** Record `setSetupInfo` for the
  Washerwoman with an absent role and a pair that holds no Spy. The checkmark
  stays `○`.
- **Real role with a fitting pair.** Record the Chef with a pair that includes
  the Chef. The checkmark becomes `✓`.
- **Spy registration.** Record the absent role with a pair that includes the
  Spy. The checkmark becomes `✓`, because the Spy may register as that role.
- **Proof.** `node .omp/skills/verify-grimoria/verify.ts focused secrets-checks`
  passes and `evidence.json` records `browser-secrets-checks` with exit code 0.
  The check's own assertions are the proof; a pass prints only its name.

## Gotchas

- Bluffs are chosen on `/bag` (`#bag-bluffs`), not on `/secrets`; `/secrets` only
  links back to setup.
- The checkmark is the app's legality check, not a rule verdict; a legal answer
  can still be a false one for a drunk or poisoned character.
- The reply is dispatched as `setSetupInfo`; the screen reads the published
  snapshot, so wait for the label to change rather than for the click.
- The Spy unlocks the not-in-play answer only when the Spy is one of the chosen
  pair players, and the Recluse unlocks a Minion registration the same way; a
  script that merely includes the Spy does not make the answer legal.
- Navigation away from `/secrets` is not blocked. Only "Start first night"
  (`[data-act="start"]`) is disabled while setup errors remain.
- BMR and S&V show a different secrets layout (Godfather/Lunatic/Twin info plus
  reminders); an empty TB obligation list there is expected, not a broken
  screen.
