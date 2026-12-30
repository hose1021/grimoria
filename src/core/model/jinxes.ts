import type { RoleId } from "./types.js";

// Official jinxes that apply to the supported ruleset. The table is a verbatim
// subset of the pinned official resources snapshot in
// `docs/official/jinxes.json`; `src/core/model/support.test.ts` fails when the two drift
// apart. `JINX_RESOURCES_VERSION` is the snapshot date, so a table update must
// name the resource version it was taken from.
export const JINX_RESOURCES_VERSION = "2026-11-11";
export const JINX_SOURCE_PATH = "docs/official/jinxes.json";

export interface JinxPair {
  /** The two role ids, sorted, exactly as the official entry names them. */
  readonly roles: readonly [RoleId, RoleId];
  readonly reason: string;
  /** Snapshot path with the pair anchor, for a traceable citation. */
  readonly source: string;
}

const pair = (a: RoleId, b: RoleId, reason: string): JinxPair => ({
  roles: [a, b],
  reason,
  source: JINX_SOURCE_PATH + "#" + a + "/" + b,
});

export const JINX_PAIRS: readonly JinxPair[] = [
  pair(
    "chambermaid",
    "mathematician",
    "The Chambermaid can detect if the Mathematician will wake tonight.",
  ),
  pair(
    "drunk",
    "mathematician",
    "The Mathematician learns if the Drunk’s ability yielded false info or failed to work properly.",
  ),
  pair(
    "fanggu",
    "scarletwoman",
    "If there would be two Demons, one of which was the Scarlet Woman, the Scarlet Woman remains the Scarlet Woman.",
  ),
  pair(
    "goon",
    "pithag",
    "If the Pit-Hag turns an evil player into the Goon, they can't turn good due to their own ability.",
  ),
  pair(
    "lunatic",
    "mathematician",
    "The Mathematician learns if the Lunatic attacks a different player than the real Demon attacked.",
  ),
  pair(
    "mastermind",
    "vigormortis",
    "A Mastermind that has their ability keeps it if the Vigormortis dies.",
  ),
  pair("recluse", "sage", "The Recluse might register as the Demon to the Sage."),
  pair(
    "alhadikhia",
    "mastermind",
    "If the Al-Hadikhia dies by execution, and the Mastermind is alive, the Al-Hadikhia chooses 3 good players tonight: if all 3 choose to live, evil wins. Otherwise, good wins.",
  ),
  pair(
    "alhadikhia",
    "scarletwoman",
    "If there would be two Demons, one of which was the Scarlet Woman, the Scarlet Woman becomes the Scarlet Woman again.",
  ),
  pair(
    "banshee",
    "vortox",
    "If the Vortox kills the Banshee, all players learn that the Banshee has died.",
  ),
  pair(
    "baron",
    "plaguedoctor",
    "If the Storyteller would gain the Baron ability, up to two players become Outsiders.",
  ),
  pair(
    "balloonist",
    "marionette",
    "If the Marionette thinks that they are the Balloonist, an Outsider might have been added during setup.",
  ),
  pair(
    "bountyhunter",
    "philosopher",
    "If the Philosopher gains the Bounty Hunter ability, a Townsfolk might turn evil.",
  ),
  pair(
    "eviltwin",
    "plaguedoctor",
    "If the Storyteller would gain the Evil Twin ability, a player becomes the Evil Twin.",
  ),
  pair(
    "marionette",
    "mathematician",
    "The Mathematician learns if the Marionette’s ability yielded false info or failed to work properly.",
  ),
  pair(
    "marionette",
    "plaguedoctor",
    "If the Storyteller would gain the Marionette ability, one of the Demon's good neighbors becomes the Marionette.",
  ),
  pair(
    "plaguedoctor",
    "scarletwoman",
    "If the Storyteller would gain the Scarlet Woman ability, a Minion gains it, and learns this.",
  ),
  pair(
    "plaguedoctor",
    "spy",
    "If the Storyteller would gain the Spy ability, a Minion gains it, and learns this.",
  ),
  pair(
    "cerenovus",
    "goblin",
    "The Cerenovus may choose to make a player mad that they are the Goblin.",
  ),
  pair(
    "exorcist",
    "yaggababble",
    "If the Exorcist chooses the Yaggababble, the Yaggababble does not kill tonight.",
  ),
  pair(
    "goblin",
    "plaguedoctor",
    "If the Storyteller would gain the Goblin ability, a Minion gains it, and learns this.",
  ),
  pair(
    "lilmonsta",
    "marionette",
    "If there would be a Marionette in play, they enter play after the Demon & must start as their neighbor.",
  ),
  pair(
    "lilmonsta",
    "scarletwoman",
    "If Lil' Monsta dies with 5 or more players alive, the Scarlet Woman babysits Lil' Monsta for the rest of the game.",
  ),
  pair(
    "lleech",
    "mastermind",
    "If the Mastermind is alive and the Lleech host dies by execution, the Lleech lives but loses their ability.",
  ),
  pair("lleech", "slayer", "If the Slayer slays the Lleech host, the host dies."),
  pair("butler", "cannibal", "If the Cannibal gains the Butler ability, the Cannibal learns this."),
  pair(
    "cannibal",
    "juggler",
    "If the Juggler guesses on their first day and dies by execution, tonight the living Cannibal learns how many guesses the Juggler got correct.",
  ),
];

const PAIRS_BY_KEY = new Map(JINX_PAIRS.map((entry) => [entry.roles.join("+"), entry]));

export function jinxFor(a: RoleId, b: RoleId): JinxPair | null {
  return PAIRS_BY_KEY.get([a, b].sort().join("+")) ?? null;
}

export function scriptJinxes(roles: readonly RoleId[]): readonly JinxPair[] {
  const unique = [...new Set(roles)];

  return JINX_PAIRS.filter((entry) => entry.roles.every((id) => unique.includes(id)));
}
