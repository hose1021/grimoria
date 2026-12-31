# Changelog

All notable changes to Grimoria are recorded here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/) and versions follow
[Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

### Changed

- Align the opt-in Partitura interface with the approved arena candidate: desktop rail, mobile dock, status topbar with undo/redo and Game menu; `/bag` keeps playbill setup without secrets or seat editors; `/secrets` and `/seat` are separate setup steps with a circular seat highlight; notes, dictionary, public handoff and table night/day/over rooms follow the same structure and production commands. Add the host-only god-mode debug menu (`?debug=1` or Ctrl+Shift+D, hidden on public `/player`), blue primary buttons and a System/Light/Dark theme stored separately from game state.
- Prepare the opt-in Partitura Storyteller interface for rollout review: add the localized classic/Partitura switch with read-back validation and rollback in classic Help, Partitura Help and the Partitura menu; render `/changelog` in the Partitura frame; keep `/demo` and `/intel` as preserved classic surfaces; keep unknown paths on the active shell's `/table` fallback; and extend the production-build smoke to the full parity routes, EN/AZ catalogs and rollback path. The default remains classic and the classic UI is unchanged and retained (#1070).
- Enable the anti-slop Oxlint rules and clean existing findings across source, tests and scripts; add shared external value guards and pin `@oxlint/plugins` to Oxlint 1.93.0 (#1054)

## [1.5.1] - 2026-12-30

### Changed

- Restore the blue palette: steel surfaces, blue actions and cream role stock, with matching favicon, logo, app icons, theme metadata and table accents; the player side buttons keep blue for Good and red for Evil (#1034).
- Simplify the Storyteller dock and show a compact, clearly labelled Menu in Russian, English and Azerbaijani. Move live/dead counts to the roster, preserving all game controls (#1041).

### Fixed

- Preserve player-known alignment on side selection and private role cards, without exposing the underlying side of a Marionette or Lunatic or a Goon cover. Genuine evil Townsfolk learn their alignment privately without changing their character category; the side buttons remain available (#1039).
- Preserve legal nominations on tables with Travellers beyond 15 seats through import, reload and replay (#1040).
- Limit each Traveller to one exile procedure per day, even after insufficient support or prevented death. The Storyteller chooses the outcome; exile remains distinct from execution (#1042).
- Recompute Vigormortis neighbour poison immediately after a manual role correction (#1044).
- Do not revive Vigormortis's historical kills, retained Minion abilities or neighbour poison after genuine loss and reacquisition of the role. Temporary impairment can still suspend and restore the current ability instance (#1050).
- Include Catfishing in the full seven-scenario acceptance gate and document the required actual main merge commit title before Pages deployment (#1043).

New commands use the cumulative ruleset `tb-bmr-snv-2026-12-30.2`. All 78 accepted ruleset identities remain supported, including `.30` and `.30.1`; earlier recorded journals retain their behavior and save format stays `pg.game.v4`. The separate Vigormortis/Widow borrowed-ability case (#972) and broader mixed-script work (#973) remain outside this release.

## [1.5.0] - 2026-12-28

### Added

- Support a manual-only Traveller and Fabled roster: late Travellers join as extra seats with a Storyteller-chosen alignment, day exile kills them without counting as an execution, and `/bag` records the publicly chosen Fabled outside the seats while their abilities stay Storyteller-resolved (#1031).
- Add Good side and Evil side buttons under the player number list at 9 or more players: the first two players can press one to open a matching free number and its role as if they picked it, while Good may be an Outsider and Evil stays between Minion and Demon (#1031).

## [1.4.1] - 2026-12-26

### Fixed

- In bundled Chatastrophe, the Yaggababble-mask Lunatic learns the secret phrase and first-night Minion tips rather than a victim. A working Lunatic grants the real Demon identity only once; later nights have a host-only reminder and no fabricated choice. Old pending steps and impaired-report suppression remain compatible (#996).

- In Catfishing, newly gained Chef, Investigator, Grandmother and Fortune Teller use their native abilities; each holder gets independent private setup, and historical pending wakes remain compatible (#992, #993).
- Resolve borrowed Ravenkeeper and Sweetheart death abilities in Catfishing without revealing the Cannibal’s borrowed character; Sweetheart choices and Red Herring setup are Storyteller-only (#995).

- Grant a fresh Artist, Seamstress or Juggler ability after a genuine reacquisition in ordinary Sects & Violets, preserving earlier guessing history (#987).
- End the old Pukka poison and delayed death or Sweetheart drunkenness when the source genuinely loses its ability; temporary impairment suspends ongoing effects rather than erasing them (#994).

- Resolve ordinary BMR Po and Shabaloth ordered attacks before applying a later working Goon choice, with the same protection and impairment sequence in host projection (#985).
- Resolve Shabaloth regurgitation before attacks; a returned Grandmother learns a fresh child in a private wake before attacks resume. Refuse late standalone outcomes that could rewrite the attack (#988).
- Resolve Grandmother collateral death at the actual Demon death, not a later scan, and restore fresh knowledge after Professor resurrection; keep the Storyteller’s allowed self-child choice and historical replay (#989).
- Do not report an impaired Lunatic’s simulated choice or identity to the actual Demon; keep the private card and host-only warning separate. Earlier journals retain their outcomes (#1008).

- In Sects & Violets, after the Pit-Hag creates a Demon, the Storyteller controls deaths on both the existing and newly created Demon turns, including no deaths; a shared target has an explicit attack or Pit-Hag source (#991).

- Keep long names and status badges contained on dense table labels, including 15-player mobile tables, without hiding seat controls or changing ordinary table structure (#999).
- Disable redealing once a game starts and explain why in the setup screen and localized command errors; setup-phase redeal remains available (#1002).
- Confirm Fisherman advice orally in supported bundled scenarios without mandatory notes, preserving optional written notes and the existing one-use journal record (#1003).

- Reject incompatible retired draft journals on startup and preserve the original until deliberate backup-safe replacement (#998).
- Keep private cards shown from the table covered after hiding, Escape, browser history or reload; only the Storyteller’s explicit return reveals the console. The tab marker stores no game or card content (#984).
- Reject corrupt nomination tallies and voter records before importing or loading a game; keep existing saves and recovery copies intact, and bound the table display (#983).
- Automatically resolve the Fool’s spent first-death protection and the Zombuul’s first apparent death when a working Bad Moon Rising night attack would kill them, even without an actual-death checkbox (#990). Earlier journals retain their recorded outcomes.

- Preserve computed healthy information answers and discard obsolete night-answer drafts after a correction; valid impaired and registration choices remain available, and earlier journals retain their recorded behavior (#986).

- Reject unverified night madness executions and require an open structured vote to be finished, corrected or cancelled before dawn-to-night transition (#997).

- Refuse a Mayor redirect to the Mayor himself or an unknown seat rather than turning a lethal attack into no death (#1001).

- Scope Pages release verification to exact main-push checks and current rerun attempts; unrelated pull-request checks cannot block or satisfy the release gate (#982).
- Reject invalid simulator arguments and unsupported choices, exercise each bundled scenario with legal initial rosters, measure initial-role coverage and make multiworker journal/negative-control behavior explicit (#1000).
- Require an actual failed assertion to count as a detected mutation; missing imports, loading errors or skipped assertions do not count as proof (#1004).
- Require executable runtime rule citations and production UI command reachability, not declarations or inert strings (#1005).
- Bind artifact version verification to the production entry rather than an unrelated JavaScript string (#1006).

New commands use the cumulative ruleset `tb-bmr-snv-2026-12-26.7`. All 75 accepted ruleset identities remain supported and earlier journals keep recorded behavior. Save format stays `pg.game.v4`; recovery refuses incompatible retired drafts without overwriting their original bytes. Generic custom Fabled and broader mixed-script acquisition/retention remain outside the implemented scope (#972, #973). No new dependencies or general redesign.

## [1.4.0] - 2026-12-26

### Changed

- Recolor the app in the gothic dark-ink palette: Woodcut Ink surfaces, Parchment Bone type, Rusted Iron edges and Affliction Red actions, with matching favicon, app icons and theme metadata (#1007).

## [1.3.0] - 2026-12-26

### Added

- In the bundled Comrade Demon scenario, confirm a consenting adjacent Revolutionary pair before dealing (or explicitly manage the Fabled manually). Choose the one-time false registration during a supported information observation and track its use in the private Storyteller menu. Other scripts keep explicit manual Revolutionary handling (#956).

### Fixed

- In Catfishing, a newly created Widow and a Cannibal who gains a good Widow’s ability receive their first wake, poison choice and good-player notification; the borrowed wake does not repeat each night (#975).
- End the Widow’s old poison when her ability is permanently lost or she dies normally; a resurrection or manual revival cannot restart it, while temporary impairment does not erase an ongoing effect (#969).
- Preserve bundled Fabled metadata and allow the Sentinel to exchange one Townsfolk for one Outsider or vice versa; show consistent effective team counts and valid same-team swaps for Sentinel and Lil' Monsta (#955).
- The Cannibal gains abilities or becomes poisoned according to the executed player’s actual alignment, not their character category (#965).
- The Widow may poison herself without notifying a good player (#957).
- Confirm Goblin public claims only while nominated, before voting; explicit confirmation also supports physical-table play without inventing nominations (#953).
- Require the first Lil' Monsta holder to sit beside the Marionette; later nights remain unrestricted (#954).
- Keep player names and role labels legible on dense mobile tables, including 15 seats with status badges, preserving circle layout and tap selection (#961).
- Keep real in-app player handoff navigation guarded against browser Back, including repeat presses and reloads. Explicitly returning to the Storyteller is still available (#930).

New games use ruleset `tb-bmr-snv-2026-12-25.23`; earlier supported journals retain their recorded behavior. Generic custom Fabled and broader mixed-script acquisition/retention remain outside the implemented scope (#972, #973).

## [1.2.0] - 2026-12-26

### Added

- Show each scenario's first-night and other-night order on the role sheet, with localized role names and system introduction steps

### Fixed

- Fix Lil' Monsta games ending in a false no-Demon good win when the first-night holder choice was skipped: the holder step is mandatory and a missing holder no longer counts as a dead Demon, while earlier journals keep their recorded skip and result

## [1.1.0] - 2026-12-24

### Added

- Bundle the community Teensyville scenarios Chatastrophe and Comrade Demon with engine modules for every role, including High Priestess, Noble, Amnesiac, Nightwatchman, Goblin, Yaggababble, Lleech and Lil' Monsta. Both scenarios run automatically as host-choice scripts, and Fabled Sentinel and Revolutionary stay outside the seat pool.
- Show the Chatastrophe and Comrade Demon rosters as role-sheet tabs with their catalogued names, teams and abilities, including the Fabled Sentinel and Revolutionary rows; each carousel role now has its night step, rule dossier, reference entry and tips.
- Add the eight new characters to the character picker, reference, rule matrix, night order, setup rules and localized catalogs.
- Implement the bundled Catfishing scenario with Amnesiac, Cannibal and Widow, including their night and day choices, the Widow's good-player call, the Cannibal's borrowed ability and Butler jinx, and the Catfishing script with five recommended Travellers.

### Fixed

- Keep every seat name and role readable on the table: labels sit outside the central summary, the summary no longer masks them, and wide desktop tables use the available width instead of crowding labels together.
- Turn the Amnesiac day panel into a reminder: answer cold, warm, hot or bingo without recording the private guess and accuracy.
- Make Lil' Monsta a token instead of a player: setup adds one Minion, Minions choose the holder each night, the holder counts as the Demon and a dead holder gives good the win, and the Storyteller chooses any night death.
- Keep a player holding the device on the handoff screen when the browser or system Back is pressed, so the Storyteller console and roles stay hidden (#930).

## [1.0.2] - 2026-12-18

### Changed

- Reorganize navigation into four primary sections (Home, Play, Preparation, Library) with phase-aware contextual tabs, one right-aligned header language dropdown, a burger icon section menu on phones, remembered last tabs per section, and the application version moved to footers. Seats and Secrets appear only in Preparation, the shared `/player` route follows the game phase, and public handoff or notebook screens keep minimal headers.

## [1.0.1] - 2026-12-17

### Changed

- Show the Storyteller which side a new Demon keeps before confirming the Pit-Hag's choice, and mark real good Demons on the private table (#916).
- Give the Savant information aloud and confirm the visit once, without typing statements or identifying the truth. Review the Cerenovus with two buttons, then decide separately whether a breach warrants execution (#898).

### Fixed

- Restore verifiable v0.22.3 first-night Marionette saves at five and six players. Players who have not acted use the corrected wake order; games with recorded first-night actions keep their exact history without repeating a wake (#904).
- Recover v0.22.3 first-night saves where the Marionette and another Minion shared an introduction. Preserve cards already shown and correct pending private handoffs without rewriting the original backup (#902).
- Ask the Storyteller whether a Pit-Hag-created Demon killed its chosen target or the Pit-Hag did. Only a Demon attack wakes the Sage. Earlier journals retain their recorded outcome (#919).
- A working Vortox now requires every later Balloonist reveal with a known previous type to match that type, even when the Balloonist is impaired. The host chooses Spy and Recluse registrations. Earlier journals keep their original choices (#896).
- Do not wake the Sage for an extra death the Storyteller records on the Pit-Hag-created Demon's optional wake. New games use `tb-bmr-snv-2026-12-17.6`; earlier journals keep the recorded source and wake (#892).
- Wake a character gained during a mixed night in its remaining official slot, using its own ability controls. The Pit-Hag's existing Demon-creation choices stay unchanged, as do published journals (#894).
- Show the Balloonist only the chosen player on their private card, without the Bounty Hunter’s evil-alignment message (#910).
- Block manual role changes and revivals that would leave two living holders of the same character and prevent reloading the game (#909).
- Under a working Vortox, the Bounty Hunter can only be shown a new player who registers as good, even when the Hunter is poisoned. Changing a registration clears an invalid choice before handoff; earlier journals still replay (#889).
- A drunk or poisoned Al-Hadikhia can no longer kill or revive players. New commands inherit the `tb-bmr-snv-2026-12-17` fix; old games replay their original outcomes (#885).
- Restore v0.21.0 games saved after the Al-Hadikhia selected three players, without inventing their individual choices (#886).
- Keep earlier reveals when importing a saved game, so the Balloonist still sees a different character type and the Bounty Hunter still wakes after a known evil player dies. Undo stops at the imported position (#890).
- Show the reason for a rejected save inside the import dialog, so the Storyteller can read or hear it and correct the pasted text without losing the current game (#891).
- Restore older games where the Dreamer was shown a character outside the script, without offering that choice on new turns (#887).
- Offer a private repaired download if the last recorded role correction created a duplicate and the complete save replays exactly. Review both seats and the previous character before downloading; import the copy separately. No automatic rollback or replacement. Ambiguous saves remain untouched (#893).

## [1.0.0] - 2026-12-17

### Fixed

- Allow a Monk-protected Townsfolk to remain a legal Vigormortis poison neighbour beside a Soldier, so the permanent poison is recorded, suppressed while the protection works and active after dawn, under ruleset `tb-bmr-snv-2026-12-16.1`; earlier journal identities keep their recorded behavior (#872).
- Preserve an imported game's explicit Evil Twin pair through the store import and reload, so a reset journal base keeps a modern two-good pair while journal-less legacy saves still repair (#870).
- Suspend a standing Pukka poison while a Monk or Soldier protects its target, resolve it as healthy when the Pukka acts, and resume any unresolved poison at dawn; start new games under ruleset `tb-bmr-snv-2026-12-16.2` while earlier journals keep their recorded behavior (#871).
- Fail the Pages release gate when a push to `main` keeps the previous `VERSION` but changes files other than `RELEASE_STATE.md`, so a changed app is never published under an already-published version (#873).
- Protect the Soldier and Monk from every harmful Demon effect, including Pukka, Vigormortis and No Dashii poisoning and reconciliation, start new games under ruleset `tb-bmr-snv-2026-12-16`, and keep legacy journals on their recorded behavior (#823).
- Review every unresolved coverage exception with explicit rule ID, disposition, risk, renewal date, independent row-by-row review and owner approval; include the carousel roles in acceptance, replace the tautological read-model tests, and add browser/scenario coverage for corrupt-save recovery, legacy v3 migration, bfcache private handoffs with Goon/Lunatic/Marionette masks, reduced motion and 360 px EN/AZ AL VS AL surfaces (#823).
- Clear private import/export JSON and night-step drafts from memory and storage when a dialog closes, a game ends or a game is replaced, restore `/help` and `/demo` after back-forward cache navigation, and keep the undocumented `/prototypes` route out of production builds (#820).
- Give the role sheet's per-role Tips control and every other `/sheet` control a full 44px touch target with a localized role-specific accessible name, and cover those controls in the browser checks (#819).
- Complete Russian, English and Azerbaijani localization across the UI, reference, tips and `/demo`, add the missing Sweetheart panel label, and localize the language labels, noscript and fallback messages; the localization guard fails on unresolved `t()` keys or hardcoded copy (#818).
- Preserve an exported game's explicit Evil Twin pair through import after alignment changes such as a Pit-Hag character change and Snakecharmer swap, so the journal replays the saved state; only journal-less legacy saves with two good stored players are repaired (#861).

## [0.22.4] - 2026-12-15

### Fixed

- List all 82 implemented characters (including the ten carousel roles) in the custom manual picker and pool editor, show script-scoped first-night order on the home screen, and render localized role names and all implemented roles on `/help` for AL VS AL and custom scripts (#816).
- Validate game replacements and legacy mutations before saving or publishing, keep a self-replacement from emptying the game, and create, reset, export and migrate games with the injected clock so persisted timestamps stay deterministic (#815).
- Cache the role art of all 82 implemented characters, including the ten AL VS AL carousel characters, so the offline role sheet and reference show every portrait without a network (#817).
- Stop a drunk or poisoned Alsaahir's correct public guess from winning for good, and count the Banshee's second hand toward a nomination's qualified result, so the threshold is decided from the total vote count (#810).
- Hold an offline update back and show the save error when pending notes or game state cannot be saved in the setup or over phases, so the reload never discards them (#814).
- Stop the Plague Doctor's death trigger when the Plague Doctor was drunk or poisoned at death; an impaired death gives no gained Minion ability even after recovery (#811).
- Implemented the Marionette's first-night behavior: Minion info excludes it, Demon info identifies it privately, and the Marionette wakes as its shown good character with Drunk-equivalent impairment and false information (#809).
- Load legacy v4 saves with a custom script and a non-empty journal base instead of backing them up as corrupt and replacing them with a fresh setup (#812).

## [0.22.3] - 2026-12-14

### Fixed

- Draw the Dreamer's character pair from the script being played instead of every supported character, so an off-script role is never offered; the Spy and Recluse registration choices follow the same script (#219).

## [0.22.2] - 2026-12-14

### Fixed

- Show each player's role badge and team-coloured role name on the setup seat screen by default; the footer "Hide roles" control still switches them off before passing the device (#481).

## [0.22.1] - 2026-12-14

### Fixed

- Show each player's role badge and team-coloured role name on the setup seat screen, behind a Storyteller-only "Show roles" control so the default seat route stays names-only (#481).

## [0.22.0] - 2026-12-14

### Added

- Give every AL VS AL 2.3 character a page in the Storyteller reference, so its carousel characters show their ability, reminders, night order, rules and interactions in every language (#481).
- Add the AL VS AL 2.3 scenario to the role sheet, so the read-only reference lists its 24 characters in every language beside the three core scenarios (#481).
- Offer three recommended starting bags at every player count for the AL VS AL 2.3 scenario, so its Recommended tab opens ready-to-deal rosters instead of an empty list (#481).
- Offer the Balloonist's printed +0 or +1 Outsider choice in the bag, including a Marionette shown as the Balloonist, so a legal AL VS AL or custom setup no longer fails on composition (#481).
- Register the 18 official jinx pairs whose two characters the app implements, each with an explicit status and evidence; the four pairs inside AL VS AL 2.3 stay Storyteller-resolved, so the scenario keeps its automatic queue (#481).
- Resolve the Al-Hadikhia's three secret live or die choices: the engine returns a dead player who chose life, kills a living player who chose death unless protected, and kills all three when all three live; choosing no one stays legal (#481).
- Play the Harpy from the Al vs Al carousel: the step stores the pair and the madness claim, the first player gets the private Harpy card naming the second, and the engine records the Storyteller's choice to kill one, both or neither without spending the day's execution (#481).
- Start new games under ruleset `tb-bmr-snv-2026-12-15`; earlier journal identities keep the Harpy step as the host-choice it recorded (#481).
- Verify the Alsaahir's public guess and the Marionette's shown character: the engine sets the Alsaahir win from the real teams and validates the Marionette setup against the script, the bag and the Demon neighbour, and both rules carry a browser case (#481).
- Verify the Balloonist's different-type sequence: the engine offers only seats whose character type differs from the player shown last night, while a drunk or poisoned Balloonist may be shown any seat (#481).
- Verify the Banshee: after a Demon kill of a sober and healthy Banshee the engine offers her as a nominator twice per day, lets her vote without a token and counts her two hands in a nomination (#481).
- Show the pinned wiki advice for the ten AL VS AL carousel characters in the role sheet, with a reviewed Russian translation and the tips builder's page aliases, so every scenario tab opens advice instead of an empty dialog (#481).

### Fixed

- Reloading a saved AL VS AL game keeps its scenario and roster instead of opening a fresh setup (#481).

## [0.21.0] - 2026-12-14

### Changed

- Fail the release gates on a `RELEASE_STATE.md` that still calls the released version a candidate or says nothing was published, and check its `Published:` line against `VERSION` in the Pages workflow, so the canonical handoff cannot hide a published release (#730).
- Make the UI verification gate behavioral: CONTRACT_TESTED now needs a UI test whose name carries the rule id, every verified engine rule needs a UI contract or a dated exception; the generator fails instead of inventing coverage (#735).

### Added

- Play the Marionette, Balloonist, Banshee, Harpy and Al-Hadikhia from the Al vs Al carousel: the engine records the Marionette's shown character and seat check, the Balloonist's nightly player, the Harpy's two targets, the Al-Hadikhia's three public targets and the Banshee's public Demon-kill announcement, while the Storyteller resolves the remaining table rules (#481).
- Play the rest of the Al vs Al carousel and load its script: the General answers which side is winning each night, the Fisherman records one private piece of advice per game, the Plague Doctor announces once when a Minion ability is gained, the Alsaahir checks a public guess of every Minion and the Demon and awards the good win on a match, and the Bounty Hunter chooses an evil Townsfolk at setup, reveals an evil player on the first night and repeats on death; the Al vs Al 2.3 script is available and the engine runs it, with the Storyteller resolving the host-choice mechanics (#481).
- Import community scripts with characters outside the official 72 as manual sandbox data: the catalog supplies name, team and ability for published characters, unknown ids require a full definition, Travellers stay out of the bag, Fabled characters stay data, and the Storyteller runs the game by hand with working teams, corrections, notes, winner and export/import.
- Show the AL VS AL 2.3 beta scenario in the app: its card opens the setup from the home screen, the scenario appears in the script picker and the bag sidebar with a beta label, a host-choice mixed script says which interactions stay in the Storyteller's hands, and the carousel roles keep their names and images from the full catalog (#481).

### Fixed

- Ask the Storyteller whether a Spy or Recluse registers as the Gambler's guessed character instead of treating every possible registration as a match, and keep an older recorded guess on the printed-character comparison (BMR-GAMBLER-01).
- Read the Loric script-import refusal in the host's language with the refused character named in `ru`, `en` and `az`, instead of the Russian sentence in every locale (#729).
- Label a projected death list as the default until the Storyteller edits it, stop building a UI-invented number range for information answers, and name the home cast counter by its scenario (#738).
- Ask the Storyteller for the false answer at every Trouble Brewing or Bad Moon Rising information step while a living, unimpaired Vortox is in play, including one created mid-game, and make the Storyteller choose a false pair and character for a one-of-two answer instead of the automatic queue showing true information. A journal recorded under an older ruleset keeps its automatic answer, so old saves still replay and undo.
- Refuse a save or import where two living players hold the same character or the roster names one twice, so a duplicate role can no longer reach the game; a dead old holder beside a living one stays valid, as the Fang Gu jump produces it (#574).
- Keep one queue entry per night step key and one effect id per Witch night, so a repeated conditional trigger (the Grandmother death card) or a repeated Witch curse on the same seat does not break the state invariants. A journal recorded under an older ruleset keeps the old Witch effect id, so old saves still replay and undo.

## [0.20.0] - 2026-12-11

### Changed

- Resolve the Artist’s private question through its dedicated day action (#211).
- Compare released changelog sections with their local Git tags in the PR checks (#725).

### Fixed

- Resolve a Minion execution when a native Minstrel makes the Poisoner and a Philosopher with the copied ability drunk, instead of rejecting the execution as a cycle (#574).
- Let the Storyteller pick any living Demon for the Barber's private invitation without exposing other Demons on the passed device (#700).
- Show today's unresolved Klutz choice before any unrecorded historical choice (#663).
- Apply Minstrel drunkenness when a healthy Philosopher holds the ability and a Minion dies by execution in a mixed game (#574).
- Let the Storyteller redirect a Sects & Violets Demon's lethal attack on the Mayor in a mixed script, including to a protected or already dead player (#574).
- Let the Storyteller record guesses separately for the Juggler and a Philosopher with the Juggler ability, including zero guesses for either player. A Philosopher who borrows Juggler later receives their result on the night after their own first guessing day (#211).
- Let the Storyteller record separate private visits for the Savant and a Philosopher with the Savant ability, in either order (#211).
- Prove each `verified` rule in the acceptance check by the TAP entry for its cited test name instead of the cited file's exit status, so an uncited red regression case in `scripts/verification/findings.test.ts` no longer blocks the `SYS-EFFECTS-03` citation; a cited test that fails or did not run still fails (#719).

## [0.19.0] - 2026-12-09

### Changed

- Correct the release-state atomic coverage figures to the committed traceability data, and replace the placeholder `SYS-EFFECTS-04` owner-decision revision with the documented `app contract` marker for an application-owned rule (#704).
- Resolve the verify gate test files from per-file `// verify-gate` markers instead of enumerating them in `package.json` and the CI workflow, so a new test no longer edits a shared line; a `scripts` test file with neither marker fails the gate, and `npm run verify` and CI run the same resolved set (#713).
- Run the findings gate from `npm run verify`, so a red finding fails the local PR gate instead of surfacing only in CI; the base ref defaults to the `origin/dev` merge base, then `origin/main`, and an unresolvable base fails the step (#709).
- Compare each shared rule's pinned revision in `docs/rules-shared.md` with `rules/shared.json` in the acceptance check, and repin the six rules that drifted, plus a real requirement and pin for `SYS-EFFECTS-03` (#704).

### Added

- Offer the acting Demon a private Barber invitation from the table: while the dead Barber's swap is pending, one host action shows the pinned placard and Barber token, lets the Demon decline as a first-class answer or point at two players itself included, never offers a second Demon, and leaves the change cards after a real swap as they are (#662).
- Add a private Trouble Brewing Town Square notebook with dated claims, cross-player clues, daytime abilities and nightly poison comparisons that explain the strongest candidates and show ties (#702).

### Fixed

- Run the two gate test files that no command, workflow or gate executed, and fail the toolchain check when a `scripts/*.test.ts` file has no runner (#692).
- Make the verification gate check that a UI contract's cited `source` files exist, and re-point the public-privacy contract at the projection that implements it, so a contract can no longer cite a deleted screen and still pass (#697).
- Refuse a nominator who registers dead on the Virgin's first nomination after the day's execution, so a secretly alive Zombuul can no longer trigger or spend the ability through a stale page or a forged command; an older journal keeps the nomination it recorded (#706).
- State the mixed-script behavior honestly: a certified pool of supported characters composes one official night order and runs automatically, the manual-only warning now names the uncertified fallback instead of claiming mixed editions have no engine, and a mixed pool applies the shared Demon-dead and two-alive win checks (#574).

### Removed

- Drop the unused `src/ui/components` barrel and the four components nothing imported (#687, #688).

## [0.18.0] - 2026-12-07

### Changed

- Rebuild the welcome page against the approved poster reference: a full-bleed hero with the script emblem behind the display headline, the primary action in the hero column, a status board (living, dead, threshold and night progress, or the bag team counts and setup progress), the three script plates, the first-night order, a short how-it-works block and a footer closed by the wordmark. Tokens, the steel-blue primary and the `ru`, `en` and `az` key sets stay unchanged (#681).
- Raise the home readout labels to the 11px legibility floor (#681).

### Fixed

- Regenerate the role ownership ledger after the late Klutz choice added a seventh `sv.ts` reference, so `npm run verify` passes on `dev` again (#672).
- Raise `/changelog` text to the legibility floor and cap the entry measure: section headings, issue links and the current-version badge at 11px, the source note at 12px, entries held to 64 characters and balanced so no word hangs alone, and the label above the title removed so the heading opens the page (#673).
- Show every madness token a seat carries in the Spy grimoire, so a Cerenovus retarget no longer hides tonight's claim behind an older one (#675).
- Keep the Demon bluff assertion honest: the overlay prints localized names, and the check now asserts those names (#675).

## [0.17.0] - 2026-12-07

### Changed

- Rebuild `/changelog` as a dated release page: the release index wraps instead of clipping, the date sits in a sticky column, and each entry's issue number is a link to its issue.
- Show the Spy the full grimoire: the poison and protection with their source role, a Drunk’s shown role, madness, a pending or registered death, the red herring and the prepared one-of-two pairs (#675).

### Fixed

- Let the Storyteller note a previously declared Klutz choice on a later day without changing the game outcome (#663).
- Let the Storyteller apply the Recluse or Spy’s registered alignment to the Seamstress’s comparison in a supported mixed script (#663).
- If the Pit-Hag turns the last Demon into the Evil Twin, wait for the Storyteller’s choice of partner before awarding a good win (#663).

## [0.16.2] - 2026-12-07

### Fixed

- Let a Godfather brought back by the Shabaloth see a private card with the in-play Outsiders, including dead Outsiders. Keep the revenge wake and older journals unchanged (#597).
- Ask the Storyteller to correct the Librarian’s prepared zero if the only Outsider loses their alternate registration, and hide unavailable night registration choices (#217).

## [0.16.1] - 2026-12-06

### Fixed

- Show the Drunk’s believed character on the storyteller table, with the actual role marked by a separate host-only badge (#659).

## [0.16.0] - 2026-12-06

### Changed

- Move every host action (the madness review, the abnormal ability mark, the Tinker's daytime death and the manual winner) into the day-help sheet; the table menu links to the sheet and the dock counts its entries (#589).

### Added

- Queue a private character-change card when a rule changes a player's character or alignment — a Snake Charmer swap, a Barber swap, a Pit-Hag creation, a Fang Gu jump or a Demon change — so the player sees their new role and, for a change of Demon or alignment, the side they now serve (#594, #595).
- Read every character's tips on the role sheet: a tips control on each row opens the main advice first, then the rest, the wiki's nested bullets and the bluff section, translated into Russian (#654).
- Open a role's rule from the table without losing the current selection (#640).
- Open the demon's three bluff tokens as a private card from the table menu, in either phase and after the first night (#591).
- Show the Exorcist's block to the blocked Demon, the Cerenovus madness to its target, the in-play Outsider tokens to the Godfather, the Twin pair to each twin and the Lunatic's pick to the real Demon, each as the existing private reveal card opened from the step that caused it (#596, #597, #598, #599).
- Freeze a reveal's parts when its source resolves, so a later correction cannot rewrite a card the Storyteller already opened; a card survives journal replay, undo, redo, export and a reloaded save (#596).
- Keep every rule-driven reveal in a certified mixed script, and place it against the official night order instead of dropping the system step (#596).

### Fixed

- Offer the Moonchild’s public choice after a death announcement (including after an execution), and close it when the next night starts; older recorded choices still replay (#629).
- Show the Goon a private alignment-only card after the chooser finishes, only when the Goon changes sides (#629).
- A Mathematician counts another holder's marked failure, including a drunk original when read by a healthy Philosopher; each recipient excludes their own mark (#630).
- Resolve a working Sweetheart's daytime death before the night starts, so a Demon the Storyteller chooses is already drunk on its turn (#630).
- Queue both private introductions after a new Evil Twin pairing at night when its normal wake has already passed; keep the pair out of public views (#599).
- Refuse a draft `tb-bmr-snv-2026-12-06.11` journal that no longer replays, with a message that the number briefly meant two different rulesets, that the file is unchanged and that new games use `tb-bmr-snv-2026-12-06.18`; a `.11` journal that still replays keeps opening, and `.12-06` from #626 keeps its token reveals (#629).
- Keep the Russian reference translations when the generator syncs a changed source pin, so a re-pin updates the revision without replacing translated rule prose with English (#627).
- End a Witch's curse and a Cerenovus's madness when their source no longer holds the character, while a drunk source still only suspends it and a Vigormortis-retained Minion keeps it; older journals read the old predicate so they replay as written (#630).
- Remove the ABNORMAL reminders only after a working Mathematician's wake: a drunk or poisoned holder's completed, skipped or pruned step no longer wipes the ledger the healthy Philosopher copy still reads, and an older journal keeps the unconditional clear (#630).
- Read the Zombuul's registered death in the Snake Charmer's target, the Oracle's count and the Klutz's public choice, so the secretly-alive Zombuul cannot be chosen as an alive player and does count as a dead evil one; an older journal keeps the physical-life reading (#630).
- Hold the Sects & Violets command to the pinned rule: a working Demon cannot close its night with an empty outcome for a living, unprotected target, a Savant visits the Storyteller once per day, a Juggler guesses only on the holder's first day, and the Cerenovus needs a player and a good character (#630).
- Make the healthy Sweetheart's death choice mandatory, and record the Klutz's public choice only after the death is announced; older journals keep the skip and the night choice (#630).
- Refuse the Klutz's public choice from the night step as well, so the host cannot set the winner before the death is announced: the step stays skippable and an older journal keeps its night completion (#630).
- Hold the Barber and the Pit-Hag to their pinned rules: a Barber pair that holds a dead Demon is refused with no character moved, and a Demon the Pit-Hag creates takes its own optional wake, so the host may skip it or decide that no one dies; older journals keep the old pair acceptance and the old suppression (#630).
- The Tea Lady protects only when both of her registered-alive neighbours exist and are good, so a lone good neighbour or a registered-dead Zombuul no longer grants protection (#629).
- Count an optional night role that woke and declined its ability as having woken, so the Chambermaid learns 1 after an Assassin shakes their head no (#629).
- Resolve a Shabaloth's or Po's deaths in the order the host chose the players, so a Tea Lady chosen before her neighbour no longer protects the neighbour after her own death (#629).
- Let the Moonchild choose only a player who registers as alive, so a Zombuul after its first death cannot be picked (#629).
- Require the Gambler's guessed character, so a target without a guess is rejected and changes nothing (#629).
- Describe the Innkeeper's real outcome when they make themself drunk: the step note no longer claims a protection that does not exist (#629).
- Wake a player resurrected by the Professor or regurgitated by the Shabaloth as soon as the reviving step ends when their ability is "you start knowing", and let a returned Godfather learn the Outsiders in play again (#629).
- Give a Godfather regurgitated on a night when an Outsider died that day both the Outsider list and the revenge kill, on distinct step keys (#629).
- A Bad Moon Rising night step whose ability kills (Shabaloth, Po, Zombuul, Gossip, Godfather) is refused while a chosen, living, unprotected target has no recorded death, so a lawful night death can no longer be lost (#629).
- The console prefills a killing step's lawful deaths, so choosing a target and pressing Open step completes the step while a protected target's empty outcome stays clearable (#629).
- Let the Professor choose a registered-dead Zombuul: the dead-only check now reads registration like every other ability, so the choice is legal, the once-per-game is spent and nobody is raised or revealed (#629).
- Correct the Barber hint in RU, EN and AZ: the Demon may choose two players, itself included, and may not choose another Demon; warn the Storyteller on the Artist panel that a living, unimpaired Vortox makes the honest answer illegal (#630).
- Keep a registered-dead player out of the day nomination picker, with a browser case that proves the Zombuul seat never charges and a living seat does (#573).
- Undo and redo the journal that arrived with a save when replaying it rebuilds the loaded state, explain a disabled history button, and show a rejected undo or redo in the console banner (#593).

## [0.15.0] - 2026-12-04

### Changed

- Show the waking role's ability in the dock hint, keep a role-specific check prompt when the role defines one, and cover the hint at the phone layout (#583).
- Highlight the Minion seats at the table during the night-one Minion introduction step (#582).
- Declare the four outsider-count setup modifiers on their character records and derive composition from the declarations instead of named ids (#570).
- Guard every character-keyed lookup map against prototype names, and carry the implemented / known-unsupported / unknown status through script import and command validation (#570).
- Drop edition-presence gates where the owning role or capability already decides the night, death and win rules (#570).
- Distinguish an implemented character from a known official character this build does not implement and from an unknown id, from the pinned official roster (#570).
- Select the night path from the script's characters instead of its edition label, so a definition alone drives setup, night order and available actions (#570).
- Give every character record its support level, and derive the level lists and `ROLE_SUPPORT` from the records (#570).
- Drop the duplicated edition from the role modules; the night sequence and the engine's BMR bookkeeping read the registry edition (#570).
- Derive the six edition night sequences from the official night order and the registry edition, so a new character needs no night-list edit (#570).
- Derive the supported role ids, edition pools and team lookup from one character registry, so a character's identity, team and edition live in one record (#570).
- Retire OpenSpec: GitHub issues and pull requests are the evidence trail, and the risk and evidence check runs in CI (#551).
- Restore the TypeScript engine as the only production rules engine and discontinue the Rust/WASM migration (#535). The released 0.14.0 engine is the recovery baseline; the migration stays in git history on `archive/rust-wasm-migration`.

### Fixed

- Keep the journal base in sync with an imported Evil Twin repair, so released v0.14.0 saves import and replay without losing history (#578).
- Reject an imported journal that does not reproduce its state, and try every pre-v4 storage key in priority order so a corrupt v3 save falls through to a valid v2 save and both originals stay recoverable (#572).
- Keep prototype-named command ids, such as `__proto__`, as own ledger data instead of writing through the object prototype (#535).

### Removed

- Remove the Rust crates, WASM asset loader, session handle, dual-engine selection, Rust build commands and Rust CI jobs (#535).

## [0.14.0] - 2026-11-28

### Changed

- Make the JSON registry the only rule metadata: remove 72 per-role `rule.md` dossiers and the legacy exporter, and check matrix labels against the registry (#519).
- Remove `TEAM.md` and `docs/workflow.md`; the unique delivery rules return to `AGENTS.md`, and durable architecture decisions move to `docs/adr/0005-runtime-boundaries.md` (#519).
- Add a read-only documentation inventory for comparing committed revisions, align OpenSpec worktree guidance with the branch policy, and remove stale live-status counts from the verification guide (#519).
- Prioritise the saved session on the home screen, link whole scenario rows to their character sheets, show setup stages on host screens and filter the Storyteller reference by scenario, translated name or character ID. The seating surface follows the oval and night progress shows the exact completed count (#517).

### Fixed

- Restore the archive gate after a squash integration: record the reviewed origin of the 39 archives merged in #526 and check the immutable anchor without assuming the target tree already equals it (#519).

## [0.13.0] - 2026-11-27

### Changed

- Show the rolled roles on the Setup screen's Random tab, grouped by type, and let the host swap any one of them for another legal role of the same type or reroll it; bluffs and masks the swap puts in play are redrawn (#17).
- Make picked roles in the setup role grid wear their team colour, and show team names in the chosen language (#17).

## [0.12.7] - 2026-11-27

### Fixed

- Exercise an actual unsaved seat swap in the browser regression. Wait for the seat and secrets screens to render before full-game scenarios check player privacy, translations and reminders.
- Exercise the phone layout and responsive language menu after they render, and verify the storefront’s initial and deferred downloads on a cold visit.

## [0.12.6] - 2026-11-27

### Fixed

- Keep the running game available when another window writes a damaged save. Clean windows can adopt a repair, and repeated recovery preserves distinct originals without filling storage with duplicate backups.
- Fall back to the network when offline caches cannot be read, and keep installations on the same origin from deleting each other's offline data during updates.
- Respect the host's choice to defer an update when overlapping checks report the same worker.
- Keep the current language when a replacement catalog fails to load and offer a retry. Translate seat controls and announcements in all three languages and preserve player names literally in localized messages.

## [0.12.5] - 2026-11-27

### Fixed

- Cover private table handoffs when their original context changes and prevent pending corrections from modifying a replacement game.
- Allow a valid backup to restore a damaged setup library while preserving its original bytes. Discard file imports the host has closed or superseded.
- Keep character searches when returning to the reference index and show a retry when reference data is unavailable. Restore reading pages at their original location when returning through browser history.
- Route unrecognized sheet and reference paths through the standard fallback.

## [0.12.4] - 2026-11-27

### Fixed

- Preserve the only copy of a damaged save when recovery storage is full, and refresh Undo and Redo controls as soon as an operation commits.
- Keep an old bag Undo from clearing a newer deal and allow retrying a failed Undo. Editing one role in a dealt bag now preserves the remaining selection in a single save.
- Ignore script imports that finish after the host changes selection or closes the picker.
- Save pending host notes when the browser hides or leaves the page. If copying a backup is blocked, select its JSON for manual copying.
- Restore direct Pages links when session storage is blocked, and show an already downloaded update while the opening network check is still running.

## [0.12.3] - 2026-11-27

### Fixed

- Close a private role card when its seat assignment changes, and protect seating and library changes made in another window.
- Install matching offline HTML and JavaScript after deployment. Open the app on the supported Safari baseline and honor the last language selected, including after a slow catalog download.
- Recover pending notes in game backups, keep read-only screens available when browser storage is blocked, and synchronize the first save across open windows.
- Reapply the contents of imported custom scripts, make library import keyboard-accessible, and restore release links on the changelog.

### Changed

- Omit unused role art from the offline download and avoid repeating command execution when saving an edit.

## [0.12.2] - 2026-11-27

### Fixed

- Recover from a broken legacy save or a failed migration write without blocking subsequent saves.
- Keep active games open during updates until the host confirms and saving succeeds. A failed save can be retried in the same window (#156).
- Open the selected edition from each welcome-page card and let reference pages retry after a temporary loading failure.

### Changed

- Load role catalogs and screens on demand and reduce the offline download by omitting unused role images and fonts.
- Update the countdown display independently so idle tables and open night-step previews avoid timer-driven renders.

## [0.12.1] - 2026-11-27

### Fixed

- Keep saved bags and pools when the library reaches 200 entries of either kind. The setup screen explains the limit and lets the host edit or remove an existing entry (#17).
- Give scheduled and manual verification runs a comparison commit and exclude ignored worktrees from the first-party source check (#332).

## [0.12.0] - 2026-11-26

### Changed

- Redesign the welcome page as a 1-bit dithered pixel composition: a centred pixel headline on a dot-dither field, the first-night order as a framed window, and square print-plate script cards (#503).

### Fixed

- Let the setup bluff picker accept a character when three Demon bluffs are already chosen: the pick replaces the oldest bluff instead of being disabled, and the eligible pool stays the same (#487).

## [0.11.0] - 2026-11-25

### Added

- Show the complete game chronicle in the game-over review, grouped by night, day and result, with night/day/death filters (#489, #493).
- Record the actor and the chosen players on every completed night step, including attacks and suppressed abilities; the Courtier records its chosen character and the players it made drunk (#491).

### Changed

- Keep redo across record-only commands (notes, opening the review, secret normalisation), so the host can step backward and forward through the whole game (#489).

## [0.10.0] - 2026-11-23

### Added

- Compose certified mixed-edition scripts from the existing TB, BMR and S&V role declarations: one official night order, per-pool compatibility verdicts, and an explicit manual-only fallback for uncertified pools (#475, #476).
- Verify all seven official jinx pairs as behavior with pinned sources and asserting tests, including the Mathematician, Sage, Mastermind and Fang Gu interactions (#475, #477).
- Add `TEAM.md` with the five delivery roles and `DECISIONS.md` with the append-only process decision log (#478).

### Changed

- Document the remaining 13 capability adapters and independently verify the Al vs Al roster and sources; the Al vs Al implementation scope is issue #481 (#211, #481).

### Fixed

- Close the verified-jinx residual contracts: the Lunatic/Demon completion order, the Drunk shown a player-pair role, a Demon dying during its own step, and the Sage Recluse registration replay. A pre-change journal keeps its death record and gains no Sage step (#475).
- Apply the shared protection and win rules in mixed scripts: the Monk, Soldier and BMR protections, the Innkeeper and Devil's Advocate, the Vortox and Mastermind wins, and the Fang Gu jump check (#220).

## [0.9.0] - 2026-11-21

### Added

- Replace the welcome page with the steel catalogue: the three official scripts and their team mix, the full first-night order, the live game continuation, and a staggered composition bar.
- Add `/changelog` with the full version history and a version index, and show the running version in the app bar plus the home, help and reference footers.
- Show a downloading state in the update notification while a new service worker installs, and hide the update actions until it is ready.

### Changed

- Recolour the app to steel surfaces with one blue action, cream role stock, a neutral focus ring and a calmer app bar; refresh the favicon, manifest and browser theme colour.

## [0.8.0] - 2026-11-21

### Added

- Expose Redo beside Undo in the Storyteller table; restoring a decision within the active session preserves the existing journal/replay contract (#469).
- Add a production-browser regression that prevents the BMR and S&V BETA badges from returning (#470).

### Changed

- Certify Bad Moon Rising and Sects & Violets independently (25 characters each) and remove their BETA labels; retain explicitly documented Storyteller choices and unsupported manual boundaries (#469, #470).
- Place scenario selection and the composition summary immediately after player count in the mobile bag while preserving desktop layout (#467, #468).

### Fixed

- Correct the Evil Twin two-alive evil victory with both twins alive and no living Demon; suppress Barber swaps when no living Demon exists; and reuse No Dashii poison records instead of duplicating effect IDs (#469).
- Give the Mastermind's no-execution extra day its own truthful RU/EN/AZ win reason; provide deterministic good-character bluffs for the Lunatic at 5–6 players (#469).
- Strengthen behavioral assertions for Po's three kills, Shabaloth's two kills and a Philosopher-borrowed Barber swap (#469).

## [0.7.0] - 2026-11-21

### Fixed

- Make an executed evil-aligned Saint win for good, as Saint r3119 requires, while a good Saint still loses for good (#200)
- Let the Pit-Hag create the Philosopher's chosen absent character, make the new holder drunk, and reconcile the drunk after a Fang Gu jump or a manual role correction (#200)
- Reveal the Goon's new alignment on the player handoff: `shownAlignment` is populated only for the Goon, the role card shows good or evil after the turn, and the Lunatic and every other masked role stay hidden (#200)
- Close the Trouble Brewing, Bad Moon Rising and Sects & Violets mechanical gaps with named regression tests, including the evil-Saint, Philosopher, Goon, Courtier, Gambler, Mastermind, No Dashii, Sweetheart and Witch branches (#200)

### Added

- Add an engine-derived Storyteller reference at `/reference` and `/reference/:roleId`: all 72 supported characters, the engine's rule decisions, the host's decisions, verified scenarios, official interactions and a complete Russian translation (#396)
- Type the Dreamer pair and the Evil Twin introduction as information capabilities; the stored records preserve the legacy journal, replay, undo/redo and privacy gates (#211)
- Add an independent source-derived cross-role oracle with 13 scenarios covering Mayor, Spy/Recluse registration, Pukka order, Zombuul, Mastermind, Pit-Hag, Barber, Snake Charmer and Vortox (#220)
- Record every uncovered official rule in TB/BMR/S&V/shared exception registers, generate the per-script readiness matrix and map the covered rules to their asserting tests (#221, #332)

### Changed

- Accept `release-x.y.z` branches in the Git conventions check, so the release branch no longer needs a `chore/` name (#464)

## [0.6.0] - 2026-11-20

### Fixed

- Make the console step action honest and block it while the step has unresolved blockers, and require confirmation before an execution (#311)
- Clear stale step and day drafts when the target, step or day changes, so a previous answer or execution target cannot leak into the next one (#322)
- Let a character created mid-game start knowing at that point: a Pit-Hag-created Clockmaker or a Barber swap onto a start-knowing character wakes immediately, a dead created character does not, and a living Vortox falsifies the answer (#314)
- Refuse the same seat twice in every multi-target night step: Innkeeper, Shabaloth, Po, Barber, Fortune Teller and Chambermaid (#316)
- Use a borrowed day ability for the Philosopher: the Slayer shoots, the Tinker dies and the Virgin triggers, while a Drunk's shown ability stays inert (#320)
- Give the Klutz death choice a day control, reachable after the execution ended the day (#319)
- Derive the Pacifist survival control from the engine rule and clear it when the target or the day changes (#317)
- Offer shown-role and effect corrections, with the reason in the journal (#325)
- Show a seat that is drunk and poisoned as both, and delete the duplicate public projections and the unreachable hidden card mode (#331)
- Make the `/secrets` tick and role options agree with the engine's secrets errors (#324)
- Commit the host notes after a pause, on blur and on unmount, instead of once per character (#330)
- Match the dead-execution requirement to States r1039: a dead target is executed and the day's execution is spent (#327)
- Treat a Pukka self-target as a host-adjudicated default and record a different reading through the correction dialog (#200)
- Let the Storyteller choose which living Demon makes the Barber swap, while still rejecting a swap between two Demons (#219)
- Judge the Moonchild's impairment at the night resolution, so a choice made while poisoned still kills when the Moonchild is sober and healthy at night, and a Pukka's night poison stops a sober choice (#218)
- Reveal a daytime Scarlet Woman succession before the new Demon's Imp step, so the new Demon acts that night; a night self-kill still wakes the heir after its spent action (#217)
- End a dead source's persistent drunk effect when its ability created it before the death; keep the Sweetheart's on-death drunk and the Goon's permanent drunk (#218)
- Let an impaired Librarian give the zero as false information, and ask for setup when a prepared pair relies on an impaired Spy or Recluse registration (#217)
- Suspend the Cerenovus's madness while its source is drunk or poisoned, end it when the source dies, and resume it when the source is healthy; a Vigormortis-retained Cerenovus keeps it (#219)
- Record a Vortox's mandatory false answer as false information in the Storyteller journal instead of a Spy or Recluse registration ambiguity (#220)

### Added

- Verify every supported role's ability in the ru, en and az catalogs and the audited mechanical terms, and correct the Russian Juggler and Tinker wording (#326, #332)
- Close the verification register: every UI contract has gate-covered evidence, the queue panel and the Klutz control are tested, and the findings gate is green (#332)
- Add the storefront welcome page at `/`: one yellow action, the first night as a shelf of real role tapes with one struck victim, the three scripts as staff picks, the offline and no-account facts, and a membership card; the page never changes the saved game (#384)
- Add a visible close control to the night step sheet and the heir sheet, so the sheet no longer depends on Escape or the backdrop (#384)

### Changed

- Run CI and the documented verification commands on Node.js 26 LTS (#349)
- Replace the Arcane Instrument system with the store system: tube black, bone print, one rental-yellow action, rent red, signal blue, cream labels, hazard strips, self-hosted Oswald, Golos Text and PT Mono, and one shelf entrance (#384)
- Move the app bar's inline navigation breakpoint from 1440 to 1200 CSS pixels and add the Home tab (#384)

### Removed

- Remove the `/public` screen and its navigation link; `/public` now falls back to `/table`, and the `publicGameView` projection and its privacy tests stay (#384)

## [0.5.0] - 2026-11-20

### Fixed

- Fix the seat circle once the game starts: `setOrder` is rejected during a day or night and `/seat` renders a locked state, so a mid-game reorder cannot silently change Empath, Chef, Tea Lady, No Dashii and Clockmaker neighbours and distances; journals recorded before the new ruleset still replay and undo their recorded order (#328)
- Keep the poisoned Washerwoman's role, two players and wording in one draft, so the card previews and the command records the same answer and the journal names the character instead of the player ids (#217)
- Restore the two-neighbour count in the Russian Empath ability, so the card states the pinned rule (#326)
- Refuse a skip of a living actor's mandatory night step, so the Imp's attack, the Exorcist's choice and the Pukka's poison cannot disappear; keep the optional, system and dead-actor skips, hide the console's Skip control where the engine refuses it, and record the Po's "no one" through its normal confirmation so the next night takes three targets (#318)
- Record the apparent Slayer shot of a Drunk shown the Slayer without killing the target (#315)
- Offer only registered-living players in the Virgin nomination picker, so a registered-dead Zombuul cannot be nominated through the UI either (#313)

### Added

- Mark Bad Moon Rising and Sects and Violets as beta beside the script name in the setup picker, because their printed abilities need more Storyteller adjudication than Trouble Brewing (#341)
- Make the verification gate reject evidence that cannot prove itself: skipped or commented-out tests, comment-only UI dispatch sites, a verified rule with no explicit official mapping, a removed test identity, and a duplicate rule identifier (#332)
- Add an independent audit of the gate, its own scanner and coverage-pin tests, explicit evidence rules for atomic and skipped citations, a verification-downgrade guard, and nine mutation probes with a green baseline (#332)
- Add permanent semantic verification gates: a committed Official Rule to Engine Test to UI Contract to UI Test trace, architecture and action-scope checks, selector/model tests, a test-identity manifest, a red known-findings suite and a separate verification workflow (#332)
- Count a registered-dead Zombuul as dead in the day path: it cannot nominate and its first vote spends the vote token (#313)

- Record the Dreamer's and the Sage's shown pair as checked, secret Storyteller choices: the engine offers only the pinned legal pairs, a Vortox forbids the true answer, and the pair survives save, reload, replay and undo without reaching the public view (#216)
- Keep 0.4.1 journals with free-text Dreamer and Sage answers replayable under the new ruleset, and record the attacking Demon on a death so the Sage's pair names the killer, not the current Demon holder (#216)
- Write a secret Pacifist-survival choice line, and render the host-choice journal titles and role pairs in Russian, English and Azerbaijani (#216)

## [0.4.1] - 2026-11-18

### Added

- Add an independent 22-role Trouble Brewing rules audit with 59 rule-derived regression tests and an evidence report (#217)

### Changed

- Pin the Dreamer and Sage host answers as information-only: a legal answer changes no seat, effect, death or winner, stays out of the public view, and survives export and import (#216)
- Correct the rules matrix: Pacifist survival and Tinker death have asserted state models (the execution `survives` flag and a real ability death), so the stale "no state model" claim is gone and the transition table names their tests (#221)
- Document that the export is the host's complete private backup and not a shareable redacted file: it keeps the host and player notes and the journal payloads, and the compact applied-command identities sanitize nothing; a regression test proves the round trip and the public projection (#222)

### Fixed

- Offer the Pit-Hag's arbitrary deaths only after the chosen character creates a Demon, and reject a marked death on a step whose ability allows none; a command recorded under an earlier ruleset keeps the deaths it marked (Pit-Hag r2998, #219)

## [0.4.0] - 2026-11-18

### Changed

- Replace the table setup card with a roster board on the setup stage: a four-step rail derived from the saved state, one chip per seat with its number and claimed or unclaimed name, one primary action per step, and the manual-script warning, the secrets error list and the first-night caution kept with the board (#291)

### Fixed

- Make a replacement persistence failure atomic: `reset`, `replaceState` and `importGame` no longer publish a state they could not save, and every accepted record-only command stays idempotent after journal coalescing, undo, redo and reload (#213)

## [0.3.0] - 2026-11-18

### Changed

- Give the seat screen the table composition — the app bar, a scrollable stage, the measured stadium rail and a fixed action dock — with round medallions that carry the player initial, the seat number from 620 px and the table label-side rule, and share the measured surface between `/table` and `/seat` through `useTableLayout` and `TableFelt` (#282)
- Re-compose `/secrets` as a setup checksheet: an obligations index with one open obligation and a pinned footer, each one-of-two answer read as the spoken sentence, and the Drunk mask and Librarian zero kept, with the strings in `ru`, `en` and `az` (#284)
- Rebuild the setup screen around a commit dock that carries the team counts, the bluff count, the legality list and the deal button; the three suggested bags share one team-row grid, the forced secrets move under the bench, and the bag in play carries a tag, with commands, projections, validators, routes and browser-check selectors unchanged (#289)

### Fixed

- Group the seven app bar destinations into three labelled groups on one row from 1440 px and inside the compact burger panel below it, mark the current destination with a 2 px accent rule instead of a boxed chip, and attach the panel to its trigger (#287)

## [0.2.0] - 2026-11-18

### Added

- Add one lifecycle policy that declares every command's allowed phase and one guard helper for the documented transition owners; a wrong-phase command is rejected atomically, so a stale tab can no longer rebuild the day, re-deal a running game or leave the documented path (#215)
- Reject `manualOnly: true` on a single-edition custom script at import and migrate a legacy saved flag to the automatic engine on load, since manual mode is reserved for a pool that mixes editions (#215)
- Prove the coordinator order for protection, death, execution, transformation and win with a source-backed cross-role acceptance suite, and add an executable ownership check that only the coordinator modules call the shared death, execution, transformation, effect and win writers (#212)

### Changed

- Make the table one measured stadium: two straight sides and two semicircular caps carry the rail, the felt surface and every seat centre; seats sit at equal arc distance for five to fifteen players, labels stay inside the box, and the table reads vertical on a phone and horizontal on a desktop (#266)
- Apply the obsidian and antique gold palette to the shared token layer so every route reads it, restyle the seats as identity blocks and the dock as a fixed action dock, and apply the shared component standard to the setup and secrets screens (#266)
- Move the night steps of the Sailor, Innkeeper, Devil's Advocate, Exorcist, Tinker, Po and Shabaloth from the engine into their role capabilities, with behavior pinned by tests before each move; the night-step contract gains the `endsOnUse` and `givenBy` arm fields, the `drunk`, `safe` and `survives-execution` timed effects, and the `record-choice`, `record-choices`, `record-no-one` and `block-demon` intents (#200)
- Move the night steps of the four Sects & Violets Demons (Fang Gu, No Dashii, Vigormortis and Vortox) from legacy fields to their role capabilities, with behavior pinned by tests before the move; the Sects & Violets step completion now hands a role that owns a resolver to the shared capability coordinator, as the Bad Moon Rising one does (#200)
- Move the Cerenovus's night step to its role capability, with behavior pinned by tests before the move; the night-step contract gains the `madness` intent, which writes the madness token with the id saved games already hold (#200)
- Declare the night steps of the Sects & Violets Clockmaker, Dreamer, Evil Twin, Flowergirl, Mathematician, Oracle and Town Crier on their role capabilities, with behavior pinned by tests before the move; their answers stay in the engine until the information slice (#200)
- Move the Snake Charmer's swap to its transformation capability and declare the Snake Charmer's and the Pit-Hag's night steps on their capabilities, with behavior pinned by tests before the move; the transformation contract gains the `swap` decision (#200)

### Fixed

- Wake a new Demon once, the night it takes the role: a named heir is woken right after the host's choice, and the next night no longer repeats the YOU ARE wake; saved games keep the wakes they recorded (#200)
- Let a Pukka poisoned by its own poison choose a sober Goon: the Pukka is drunk until dusk and the Goon turns evil, where the choice was refused as an effect cycle (#200)
- Ask the host for the Mayor's fate: choosing the Mayor as the Demon's target from a seat leaves the redirect unanswered and the step blocked, where the tap answered "the Mayor dies" (#200)
- Ask for the Demon's heir first: after an Imp self-kill with several Minions alive, the dock and the centre of the table name the heir question and offer the Minions, and no control of the next step is shown until the host names one (#200)
- Label a registration as one: the count of a healthy Chef beside a Spy is labelled a registration, not false information (#200)
- Let only a working Tinker die on the Tinker's night step: the step refuses the death of a drunk or poisoned Tinker, as the day already did, and the death of any other player; saved games keep the deaths they recorded (#200)
- Bring a player back only on the Professor's or the Shabaloth's night step: the outcome of any other Bad Moon Rising night step, a Lunatic shown the Shabaloth included, refuses a resurrection; saved games keep the resurrections they recorded (#200)

## [0.1.1] - 2026-11-17

### Changed

- Move the night steps of the Poisoner, Monk, Butler, Imp, Spy, Gambler and Pukka, and the information answers of the Empath, Fortune Teller, Chef, Undertaker, Ravenkeeper, Washerwoman, Librarian and Investigator, from the engine into their role capabilities, with behavior pinned by tests before each move (#200)
- Let a role module answer its own step: the information decision now returns `answer`, `prepared` or `grimoire` beside the legal alternatives, and the ownership ledger counts five roles on typed capabilities alone, up from one, with fifteen more holding a capability and an engine reference (#200)
- Show a stored "zero are in play" as an answer in the secrets screen only for the Librarian; the Washerwoman and Investigator editors keep the fields the host prepares one with (#200)
- Record the new ownership in ADR 0002, `docs/role-ownership.md`, the per-role `rule.md` dossiers and the eleven OpenSpec changes behind the migration (#200)

### Fixed

- Answer a prepared "zero are in play" only for the Librarian; a zero held for another role no longer answers its step, and commands recorded under earlier ruleset versions replay unchanged (#200)

## [0.1.0] - 2026-11-16

### Added

- Add the release identity: a canonical `VERSION`, the mirrored `package.json` version, `CHANGELOG.md`, and `node scripts/check-version.ts` in `npm run verify` and CI; the build reports the version on the help screen
- Add the host table for Trouble Brewing, Bad Moon Rising and Sects & Violets: seating, first night, other nights, dawn, day, nominations, execution and win resolution through one command journal with undo
- Add the role sheet, player handoff, public view and Storyteller help over the pinned `ru`, `en` and `az` catalogues
- Add the command journal and deterministic replay behind undo/redo and save recovery
- Add save versioning with schema v4 migration, import/export with the secrets warning, and the teaching demo on its own in-memory game
- Add the offline app: a precached service worker, an update prompt that saves every open window before activation, and a 404 fallback for project subpaths
- Add the OpenSpec workflow, the pinned official rule snapshots and the per-role rule documents behind every verified mechanism
- Add the obsidian palette, the stadium table console and the shared setup and secrets component standard

### Changed

- Adopt GitFlow: `dev` integrates work, `hotfix/*` merges into `main` and back, every merge into `main` changes the version, and commit and PR titles end with the issue reference `(#N)`

### Security

- Add the public and player projections that omit secret roles, bluffs and notes from shared views

[Unreleased]: https://github.com/hose1021/grimoria/compare/v1.3.0...HEAD
[1.3.0]: https://github.com/hose1021/grimoria/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/hose1021/grimoria/compare/v1.1.0...v1.2.0
[1.0.2]: https://github.com/hose1021/grimoria/compare/2a517562a3fd0ccc42128d4cc44a2ee05d741c10...v1.0.2
[1.0.1]: https://github.com/hose1021/grimoria/compare/v1.0.0...v1.0.1
[1.0.0]: https://github.com/hose1021/grimoria/releases/tag/v1.0.0
[0.21.0]: https://github.com/hose1021/grimoria/releases/tag/v0.21.0
[0.20.0]: https://github.com/hose1021/grimoria/releases/tag/v0.20.0
[0.15.0]: https://github.com/hose1021/grimoria/releases/tag/v0.15.0
[0.14.0]: https://github.com/hose1021/grimoria/releases/tag/v0.14.0
[0.13.0]: https://github.com/hose1021/grimoria/releases/tag/v0.13.0
[0.12.0]: https://github.com/hose1021/grimoria/releases/tag/v0.12.0
[0.6.0]: https://github.com/hose1021/grimoria/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/hose1021/grimoria/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/hose1021/grimoria/releases/tag/v0.4.1
[0.4.0]: https://github.com/hose1021/grimoria/releases/tag/v0.4.0
[0.3.0]: https://github.com/hose1021/grimoria/releases/tag/v0.3.0
[0.2.0]: https://github.com/hose1021/grimoria/releases/tag/v0.2.0
[0.1.1]: https://github.com/hose1021/grimoria/releases/tag/v0.1.1
[0.1.0]: https://github.com/hose1021/grimoria/releases/tag/v0.1.0
