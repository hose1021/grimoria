import type { ExternalRecord, ExternalValue } from "./external.ts";

export type Phase = "setup" | "deal" | "seat" | "night" | "day" | "over";

export type CommandType =
  | "startNight"
  | "completeStep"
  | "completeNightStep"
  | "endNight"
  | "skipStep"
  | "chooseDemonHeir"
  | "openNominations"
  | "nominate"
  | "recordVirginNomination"
  | "recordVotes"
  | "setVoteCount"
  | "setDeadVoteUsed"
  | "cancelNomination"
  | "resetVotes"
  | "execute"
  | "executeByDecision"
  | "madnessPenalty"
  | "endDay"
  | "useSlayer"
  | "gossipStatement"
  | "goblinClaim"
  | "jugglerGuess"
  | "artistQuestion"
  | "fishermanAdvice"
  | "alsaahirGuess"
  | "amnesiacGuess"
  | "savantVisit"
  | "recordAbnormal"
  | "moonchildChoice"
  | "recordKlutzChoice"
  | "recordKlutzHistory"
  | "tinkerDeath"
  | "recoverClaim"
  | "addTraveller"
  | "exileTraveller"
  | "dealGame"
  | "startGame"
  | "claimSeat"
  | "autoSecrets"
  | "manualCorrection"
  | "recordBmrOutcome"
  | "recordSvOutcome"
  | "resurrectPlayer"
  | "setWinner"
  | "bagUpdate"
  | "setOrder"
  | "setHerring"
  | "setSetupInfo"
  | "setSetupInfoZero"
  | "normalizeSecrets"
  | "setNotes"
  | "setReviewOpen"
  | "newGame"
  | "importGame"
  | "debugState";

export type CommandStatus = "allowed" | "rejected" | "requires-storyteller-choice";

export interface Command {
  id: string;
  type: CommandType | string;
  payload?: ExternalRecord;
  at?: string | number;
  rulesetVersion?: string;
  [key: string]: ExternalValue;
}

export interface DomainEvent {
  id: string;
  type: string;
  commandId: string;
  commandType: string;
  at: string;
  phase: string | null;
  payload: ExternalRecord;
  [key: string]: ExternalValue;
}

export interface AllowedResult {
  status: "allowed";
  id: string;
  type: string;
  result?: ExternalRecord | null;
  followUp?: ExternalRecord | null;
  events?: DomainEvent[];
  changes?: ExternalRecord | null;
  future?: ExternalRecord | null;
  idempotent?: boolean;
  at?: string | null;
  undoable?: boolean;
  persisted?: boolean;
  resetHistory?: boolean;
  [key: string]: ExternalValue;
}

export interface RejectedResult {
  status: "rejected";
  ok?: false;
  id?: string | null;
  type?: string | null;
  reason: string;
  errorCode?: string | null;
  errors?: string[] | null;
  persisted?: boolean;
  [key: string]: ExternalValue;
}

export interface ChoiceResult {
  status: "requires-storyteller-choice";
  choice: { kind: string; options: ExternalValue[]; context: ExternalValue };
  reason: string;
  errorCode?: string | null;
  [key: string]: ExternalValue;
}

export type CommandResult = AllowedResult | RejectedResult | ChoiceResult;

export type Team = "townsfolk" | "outsider" | "minion" | "demon" | "traveller" | "fabled";

export type Alignment = "good" | "evil";

export type ScriptEdition = "tb" | "bmr" | "snv" | "carousel" | "custom";

export type RoleId = string;

/** The teams a sandbox character definition may declare. */
export type ScriptCharacterTeam = "townsfolk" | "outsider" | "minion" | "demon" | "fabled";

/**
 * One character an imported script carries itself. It is data for the host,
 * never an engine role: a script with definitions runs manually only.
 */
export interface ScriptCharacter {
  id: RoleId;
  name: string;
  team: ScriptCharacterTeam;
  ability: string;
  firstNight?: number | null;
  otherNight?: number | null;
  reminders?: string[];
  [key: string]: ExternalValue;
}

export interface Role {
  id: RoleId;
  name: string;
  ability?: string;
  team: Team;
  edition: "tb" | "bmr" | "snv" | "carousel" | "traveller" | "custom";
  image?: string | string[];
  firstNight?: number | null;
  otherNight?: number | null;
  [key: string]: ExternalValue;
}

export interface Script {
  id: string;
  name: string;
  edition: ScriptEdition;
  roles: RoleId[];
  /** Sandbox character definitions, keyed by role id. Official scripts omit it. */
  characters?: Record<RoleId, ScriptCharacter>;
  /** Recommended travellers the script lists; they never enter the bag. */
  travellers?: RoleId[];
  /** Fabled characters printed with the script; they stay outside the seats. */
  fabled?: RoleId[];
  source?: string;
  author?: string;
  manualOnly?: boolean;
  /** The ruleset revision the script was certified against, when recorded. */
  rulesetRevision?: string;
  [key: string]: ExternalValue;
}

export interface DeadAt {
  phase: Phase;
  number: number;
  cause?: string;
  [key: string]: ExternalValue;
}

export interface Used {
  amnesiacDay?: number;
  amnesiacGuess?: string;
  amnesiacAccuracy?: AmnesiacAccuracy;
  artist?: boolean;
  assassin?: boolean;
  cannibalAbility?: RoleId;
  cannibalLastRole?: RoleId;
  courtier?: boolean;
  exorcistTarget?: string | null;
  fanggu?: boolean;
  fool?: boolean;
  juggler?: boolean;
  jugglerGuesses?: string[];
  lunaticTarget?: string;
  moonchildResolved?: boolean;
  moonchildTarget?: string;
  philosopher?: boolean;
  poNoOne?: boolean;
  professor?: boolean;
  seamstress?: boolean;
  shabalothTargets?: string[];
  slayer?: boolean;
  virgin?: boolean;
  zombuul?: boolean;
  [key: string]: boolean | string | string[] | number | null | undefined;
}

export interface Player {
  id: string;
  seat: number;
  name: string;
  roleId: RoleId | null;
  shownRoleId: RoleId | null;
  team: Alignment | null;
  alive: boolean;
  claimed: boolean;
  reminders: string[];
  used: Used;
  voteToken: boolean;
  butlerMasterId: string | null;
  changedFrom: RoleId | null;
  deadAt: DeadAt | null;
  notes: string;
  registeredDead?: boolean;
  [key: string]: ExternalValue;
}

export interface InfoPair {
  roleId: RoleId;
  pair: [string, string];
  matchIndex?: number;
  forDrunk?: boolean;
  [key: string]: ExternalValue;
}

export interface ZeroInfo {
  zero: true;
  pair: [];
  [key: string]: ExternalValue;
}

export type SetupInfo = InfoPair | ZeroInfo | null;

export interface SetupInfoMap {
  washerwoman: SetupInfo;
  librarian: SetupInfo;
  investigator: SetupInfo;
  [key: string]: SetupInfo;
}

export interface RevolutionaryPair {
  pair: [string, string];
  consentConfirmed: true;
  /** Comrade Demon v1.9.0 permits a good player paired with a Spy registering good. */
  spyAsGood?: true;
  /** A successful observation spends the one choice across the entire pair. */
  spent?: { playerId: string; observation: string; value: string };
  [key: string]: ExternalValue;
}

export interface Setup {
  revolutionary?: RevolutionaryPair;
  revolutionaryManual?: true;
  count: number;
  roles: RoleId[];
  bluffs: RoleId[];
  drunkShownId: RoleId | null;
  lunaticShownId: RoleId | null;
  lunaticShownExplicit?: boolean;
  lunaticBluffs?: RoleId[];
  godfatherOutsider: 1 | -1 | null;
  /** Balloonist r3392: the host's +0 or +1 Outsider choice. */
  balloonistOutsider?: 0 | 1;
  grandmotherId: string | null;
  /** Bounty Hunter r3396: the Townsfolk character that starts evil. */
  bountyHunterEvilId?: RoleId | null;
  /** Marionette r3474: the good character the player thinks they are. */
  marionetteShownId?: RoleId | null;
  evilTwinGoodId: RoleId | null;
  evilTwinGoodPlayerId: string | null;
  evilTwinPlayerId: string | null;
  herringId: string | null;
  info: SetupInfoMap;
  /** Fabled characters chosen publicly by the Storyteller; never seated. */
  fabled?: RoleId[];
  ready: boolean;
  [key: string]: ExternalValue;
}

export interface LogEntry {
  id: string;
  at: string;
  phase: string;
  kind: string;
  title: string;
  detail: string;
  playerId: string | null;
  secret: boolean;
  /** Written when the line records a death, a prevention or a resurrection. */
  consequence?: "death" | "prevented" | "revived";
  /** The host-choice case this line records, when the line is a choice. */
  case?: string | null;
  /** The acting player of a night step, when the line records one. */
  actorId?: string | null;
  /** The players a night step chose, in the host's order. */
  targetIds?: string[];
  [key: string]: ExternalValue;
}

export interface PendingStep {
  kind: string;
  options?: ExternalValue[];
  [key: string]: ExternalValue;
}

export type RevealPartType =
  | { readonly kind: "placard"; readonly placard: string }
  | { readonly kind: "role"; readonly roleId: RoleId }
  | { readonly kind: "player"; readonly playerId: string }
  | { readonly kind: "alignment"; readonly alignment: string };

export interface NightStep {
  key: string;
  kind: string;
  roleId?: RoleId | null;
  actorId?: string | null;
  actorName?: string;
  actorAlive?: boolean;
  order?: number;
  targetMode?: string;
  minTargets?: number;
  maxTargets?: number;
  infoKind?: string;
  optional?: boolean;
  canKill?: boolean;
  canResurrect?: boolean;
  /** A Demon the Pit-Hag created: "deaths tonight are arbitrary" (r3326). */
  arbitraryDeaths?: boolean;
  note?: string | null;
  /** Locale-neutral console key; `note` stays the persisted fallback. */
  noteKey?: string | null;
  noteVars?: Record<string, string | number> | null;
  /** The frozen redirect answer for a resolved Sects & Violets attack on the Mayor. */
  redirectId?: string | null;
  targetIds?: string[];
  /** Al-Hadikhia r3492: each chosen player's secret live (true) or die choice. */
  liveChoices?: Record<string, boolean>;
  done?: boolean;
  pending?: PendingStep | null;
  bmr?: boolean;
  sv?: boolean;
  /** First use of the Widow ability gained in a later night, not a new first night. */
  acquiredWidowWake?: boolean;
  legacy?: boolean;
  title?: string;
  instruction?: string;
  system?: string;
  demonId?: string | null;
  /** The Demon step a Lunatic card belongs to; a blocked or pruned wake removes the card. */
  demonKey?: string;
  bluffs?: string[];
  registrations?: Record<string, string>;
  /** Characters the host may name for this step (Courtier, Gambler, Cerenovus, Pit-Hag). */
  roleChoices?: RoleId[];
  previousTarget?: string;
  given?: ExternalRecord | null;
  result?: ExternalRecord | null;
  /**
   * The frozen parts a rule-driven reveal shows. Written once when the
   * originating step resolves, so a later correction cannot rewrite a card the
   * Storyteller already opened.
   */
  revealParts?: RevealPartType[];
  [key: string]: ExternalValue;
}

export interface NightState {
  number: number;
  queue: NightStep[];
  currentIndex: number;
  demonChanged: boolean;
  [key: string]: ExternalValue;
}

export interface Nomination {
  id: string;
  nominatorId: string;
  nomineeId: string;
  at: string;
  votes: string[];
  deadVoters?: string[];
  /** Voters who were Demons when the votes were recorded. */
  demonVoters?: string[];
  /** The nominator's team when the nomination was made. */
  minionNomination?: boolean;
  count: number;
  threshold: number;
  recorded: boolean;
  [key: string]: ExternalValue;
}

export interface Death {
  id: string;
  playerId: string;
  roleId: RoleId | null;
  cause: string;
  phase: Phase;
  number: number;
  at: string;
  impaired?: boolean;
  livingBefore?: number;
  fake?: boolean;
  demon?: boolean;
  /** This bound kill no longer grants retention after genuine loss of its Demon ability. */
  vigormortisRetentionEnded?: true;
  [key: string]: ExternalValue;
}

export interface Execution {
  playerId: string;
  cause: string;
  at: string;
  deathId?: string | null;
  nominationId?: string | null;
  [key: string]: ExternalValue;
}

export interface DayState {
  number: number;
  /** Host totals; presence marks an incomplete external voting ledger. */
  voteCounts?: Record<string, number>;
  morning: Array<{ playerId: string; [key: string]: ExternalValue }>;
  nominations: Nomination[];
  activeNominationId: string | null;
  execution: Execution | null;
  ended: boolean;
  open: boolean;
  [key: string]: ExternalValue;
}

export interface Effect {
  id: string;
  kind: string;
  sourceId: string | null;
  targetId: string | null;
  start: DeadAt;
  expires?: DeadAt | null;
  active: boolean;
  bmr?: string;
  suz?: string;
  suspended?: string;
  resumeOnHealthy?: boolean;
  createdAt?: string;
  resolve?: DeadAt;
  pukka?: boolean;
  day?: number;
  deathIds?: string[];
  demon?: boolean;
  // Created by the source's own death (the Sweetheart's drunk). Unlike an
  // ordinary persistent effect, it outlives its dead source.
  onDeath?: boolean;
  /** An impairment created by a Minstrel when a Minion dies by execution. */
  minstrelExecution?: boolean;
  [key: string]: ExternalValue;
}

export interface Correction {
  id?: string;
  at: string;
  change?: ExternalRecord;
  kind?: string;
  playerId?: string;
  reason?: string;
  [key: string]: ExternalValue;
}

export interface Winner {
  team: Alignment;
  reason: string;
  title?: string;
  detail?: string;
  at?: string;
  [key: string]: ExternalValue;
}

export type EffectGraphResult =
  | { ok: true; activePoison: Set<string>; activeDrunk: Set<string>; impaired: Set<string> }
  | { ok: false; errorCode: string; effectIds: string[] };

export interface AppliedEntry {
  type: string;
  at: string;
  rulesetVersion: string;
  /** Full canonical fingerprint: legacy entries only. */
  fingerprint?: string;
  /** Compact persisted idempotency identity: new entries only. */
  identity?: string;
  followUp: ExternalRecord | null;
  result: ExternalRecord | null;
  undoable?: boolean;
  [key: string]: ExternalValue;
}

/** One replayable command: the boundaries it crossed, not the state it made. */
export interface JournalEntry {
  id: string;
  type: string;
  payload: ExternalRecord | null;
  at: string;
  rulesetVersion: string;
  fingerprint: string;
  undoable: boolean;
  /** Verified v0.22.3 recipient list. Replay metadata only; never a command parameter. */
  legacySharedMarionette?: true;
  /** Verified v0.22.3 starter at 5–6 seats. Replay-only; never a command parameter. */
  legacySmallMarionette?: true;
  [key: string]: ExternalValue;
}

/** The deterministic command history: one base state plus ordered commands. */
export interface GameJournal {
  base: GameState | null;
  entries: JournalEntry[];
  [key: string]: ExternalValue;
}

export interface Gossip {
  truth: boolean;
  day: number;
  [key: string]: ExternalValue;
}

// The Juggler's public first-day guesses. The current shape is a list because
// the same player may be guessed more than once; a saved game may still carry
// the legacy player-id map, which both the engine and the validator read.
export interface JugglerGuess {
  playerId: string;
  roleId: RoleId;
  [key: string]: ExternalValue;
}

export interface Juggler {
  day: number;
  /** The seat whose guesses this record holds. */
  holderId?: string;
  guesses: JugglerGuess[] | Record<string, RoleId>;
  /** Correct guesses at the moment the guesses were recorded. */
  correct?: number;
  [key: string]: ExternalValue;
}

// The day that just ended, kept for the next night's "today" questions.
export interface LastDay {
  number: number;
  /** Preserves external voting even when only a dead-vote token was recorded. */
  voteCounts?: Record<string, number>;
  nominations: Nomination[];
  execution: Execution | null;
  [key: string]: ExternalValue;
}

export interface Mastermind {
  [key: string]: ExternalValue;
}

// The Storyteller's ABNORMAL reminder for the Mathematician. One entry per
// character whose ability worked abnormally because of another ability in the
// current day/night window (Mathematician r3365).
export interface AbnormalMark {
  playerId: string;
  reason: string;
  at: DeadAt;
  [key: string]: ExternalValue;
}

declare global {
  interface Window {
    PG?: { roles?: Role[] };
  }

  interface ImportMeta {
    readonly env?: { readonly BASE_URL?: string };
  }
}

// The Artist's private answer. The Storyteller may answer "I don't know" when
// a yes/no answer would be misleading (Artist r3348).
export type ArtistAnswer = "yes" | "no" | "unknown";

export interface ArtistRecord {
  day: number;
  playerId: string;
  question: string;
  answer: ArtistAnswer;
  [key: string]: ExternalValue;
}

export type AmnesiacAccuracy = "cold" | "warm" | "hot" | "bingo";

// Which of the Savant's two private statements is true. The four values cover
// the printed one-true/one-false case and the impaired case where both may be
// true or both false (Savant r3356).
export type SavantTruth = "first" | "second" | "both" | "neither";

// A spoken visit attests only that information was delivered. Historical
// transcriptions retain their exact payload, including the host's truth choice.
export type SavantDelivery =
  | { spoken: true; statements?: never; truth?: never }
  | { spoken?: never; statements: [string, string]; truth: SavantTruth };

export type SavantRecord = SavantDelivery & {
  day: number;
  playerId: string;
  [key: string]: ExternalValue;
};

export interface GameState {
  v: number;
  scriptId: string;
  script: Script;
  createdAt: string;
  updatedAt: string;
  phase: Phase;
  setup: Setup;
  order: string[];
  players: Record<string, Player>;
  bluffs: RoleId[];
  herringId: string | null;
  gossip: Gossip | null;
  juggler: Juggler | null;
  /** Per-holder guess ledgers; `juggler` is the latest for compatibility. */
  jugglers?: Record<string, Juggler>;
  artist: ArtistRecord | null;
  savant: SavantRecord | null;
  /** Every Savant visit, including a borrowed copy; `savant` is the latest. */
  savantVisits?: SavantRecord[];
  abnormal: AbnormalMark[];
  lastDay: LastDay | null;
  mastermind: Mastermind | null;
  fangguJumped: boolean;
  night: NightState;
  day: DayState;
  deaths: Death[];
  executions: Execution[];
  effects: Effect[];
  corrections: Correction[];
  log: LogEntry[];
  notes: string;
  winner: Winner | null;
  reviewOpen: boolean;
  publicRevealed: boolean;
  applied: Record<string, AppliedEntry>;
  journal: GameJournal;
  storageError: string | null;
  migratedFrom: string | null;
  revision?: number;
  [key: string]: ExternalValue;
}
