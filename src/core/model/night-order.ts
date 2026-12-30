import type { RoleId } from "./types.js";

// The official first-night and other-night order from
// `docs/official/nightsheet.json`, restricted to the characters this build
// supports and the two system introductions. Characters the build does not
// support are omitted; the relative order of the supported ones is unchanged.
//
// `src/core/model/night-order.test.ts` recomputes both lists from the snapshot
// and proves that each edition's projection still equals its own published
// sequence, so this file cannot drift from either source.

export const NIGHT_FIRST_ORDER: readonly RoleId[] = [
  "philosopher",
  "yaggababble",
  "minioninfo",
  "lunatic",
  "demoninfo",
  "sailor",
  "marionette",
  "lilmonsta",
  "lleech",
  "poisoner",
  "widow",
  "courtier",
  "snakecharmer",
  "godfather",
  "devilsadvocate",
  "eviltwin",
  "witch",
  "cerenovus",
  "harpy",
  "pukka",
  "amnesiac",
  "washerwoman",
  "librarian",
  "investigator",
  "chef",
  "empath",
  "fortuneteller",
  "butler",
  "grandmother",
  "clockmaker",
  "dreamer",
  "seamstress",
  "noble",
  "balloonist",
  "bountyhunter",
  "nightwatchman",
  "spy",
  "highpriestess",
  "general",
  "chambermaid",
  "mathematician",
];

export const NIGHT_OTHER_ORDER: readonly RoleId[] = [
  "philosopher",
  "sailor",
  "poisoner",
  "courtier",
  "innkeeper",
  "gambler",
  "snakecharmer",
  "monk",
  "devilsadvocate",
  "witch",
  "cerenovus",
  "pithag",
  "harpy",
  "scarletwoman",
  "lunatic",
  "exorcist",
  "imp",
  "zombuul",
  "pukka",
  "shabaloth",
  "po",
  "fanggu",
  "nodashii",
  "vortox",
  "vigormortis",
  "alhadikhia",
  "lleech",
  "lilmonsta",
  "yaggababble",
  "assassin",
  "godfather",
  "gossip",
  "barber",
  "sweetheart",
  "plaguedoctor",
  "sage",
  "banshee",
  "professor",
  "amnesiac",
  "tinker",
  "moonchild",
  "grandmother",
  "ravenkeeper",
  "empath",
  "fortuneteller",
  "undertaker",
  "dreamer",
  "flowergirl",
  "towncrier",
  "oracle",
  "seamstress",
  "juggler",
  "balloonist",
  "bountyhunter",
  "nightwatchman",
  "butler",
  "spy",
  "highpriestess",
  "general",
  "chambermaid",
  "mathematician",
];

/** The official order for one night: the first night differs from the rest. */
export function officialNightOrder(night: number): readonly RoleId[] {
  return night === 1 ? NIGHT_FIRST_ORDER : NIGHT_OTHER_ORDER;
}

// Old supported characters keep their pre-carousel rank so saved journals
// keep their step order. New carousel characters use a rank between their
// neighbours, preserving the official printed sequence.
const FIRST_LEGACY_RANK = {
  philosopher: 0,
  minioninfo: 1,
  lunatic: 2,
  demoninfo: 3,
  sailor: 4,
  marionette: 5,
  poisoner: 6,
  courtier: 7,
  snakecharmer: 8,
  godfather: 9,
  devilsadvocate: 10,
  eviltwin: 11,
  witch: 12,
  cerenovus: 13,
  harpy: 14,
  pukka: 15,
  washerwoman: 16,
  librarian: 17,
  investigator: 18,
  chef: 19,
  empath: 20,
  fortuneteller: 21,
  butler: 22,
  grandmother: 23,
  clockmaker: 24,
  dreamer: 25,
  seamstress: 26,
  balloonist: 27,
  bountyhunter: 28,
  spy: 29,
  general: 30,
  chambermaid: 31,
  mathematician: 32,
  yaggababble: 0.5,
  lilmonsta: 5.1,
  lleech: 5.2,
  amnesiac: 15.5,
  noble: 26.5,
  nightwatchman: 28.5,
  highpriestess: 29.5,
  widow: 6.5,
} satisfies Record<string, number>;

const OTHER_LEGACY_RANK = {
  philosopher: 0,
  sailor: 1,
  poisoner: 2,
  courtier: 3,
  innkeeper: 4,
  gambler: 5,
  snakecharmer: 6,
  monk: 7,
  devilsadvocate: 8,
  witch: 9,
  cerenovus: 10,
  pithag: 11,
  harpy: 12,
  scarletwoman: 13,
  lunatic: 14,
  exorcist: 15,
  imp: 16,
  zombuul: 17,
  pukka: 18,
  shabaloth: 19,
  po: 20,
  fanggu: 21,
  nodashii: 22,
  vortox: 23,
  vigormortis: 24,
  alhadikhia: 25,
  assassin: 26,
  godfather: 27,
  gossip: 28,
  barber: 29,
  sweetheart: 30,
  plaguedoctor: 31,
  sage: 32,
  banshee: 33,
  professor: 34,
  tinker: 35,
  moonchild: 36,
  grandmother: 37,
  ravenkeeper: 38,
  empath: 39,
  fortuneteller: 40,
  undertaker: 41,
  dreamer: 42,
  flowergirl: 43,
  towncrier: 44,
  oracle: 45,
  seamstress: 46,
  juggler: 47,
  balloonist: 48,
  bountyhunter: 49,
  butler: 50,
  spy: 51,
  general: 52,
  chambermaid: 53,
  mathematician: 54,
  lleech: 25.1,
  lilmonsta: 25.2,
  yaggababble: 25.3,
  amnesiac: 34.5,
  nightwatchman: 49.5,
  highpriestess: 51.5,
} satisfies Record<string, number>;

const FIRST_LEGACY_RANK_BY_ROLE = new Map(Object.entries(FIRST_LEGACY_RANK));
const OTHER_LEGACY_RANK_BY_ROLE = new Map(Object.entries(OTHER_LEGACY_RANK));

/**
 * The position of a character in the official order, or -1 when the character
 * does not wake that night. A caller keeps its own fallback for -1.
 */
export function nightOrderRank(roleId: RoleId, night: number): number {
  const rank = (night === 1 ? FIRST_LEGACY_RANK_BY_ROLE : OTHER_LEGACY_RANK_BY_ROLE).get(roleId);

  if (rank !== undefined) return rank;

  return officialNightOrder(night).indexOf(roleId);
}

/**
 * The characters of a script in official order, without the system
 * introductions. A role that does not wake that night is absent, exactly as
 * the official nightsheet prints it.
 */
export function orderedScriptRoles(roles: readonly RoleId[], night: number): RoleId[] {
  const pool = new Set(roles);

  return officialNightOrder(night).filter(
    (id) => pool.has(id) && id !== "minioninfo" && id !== "demoninfo",
  );
}
