// Partitura's day-help forms and Storyteller host actions. The form list and
// host action list come from the production helper; each form dispatches its
// product command through the PR-10 controller. The Amnesiac is a hint only
// and the Mastermind note is engine-owned.
import { useState } from "react";
import type { CommandPayloads } from "../../../../core/commands/contracts.ts";
import { isString } from "../../../../core/model/external.ts";
import { goblinClaimCandidates } from "../../../../core/model/goblin.ts";
import { decodeRevolutionaryRegistration } from "../../../../core/model/revolutionary.ts";
import { encodeRevolutionaryRegistration } from "../../../../core/model/revolutionary.ts";
import { OFFICIAL_SCRIPTS } from "../../../../core/model/scripts.ts";
import {
  hasAbility,
  hasTrueAbility,
  livingPlayers,
  orderedPlayers,
  playerById,
  realTeamOf,
  registersAlive,
} from "../../../../core/model/state.ts";
import type { ArtistAnswer, GameState, Player } from "../../../../core/model/types.ts";
import {
  alsaahirProjection,
  amnesiacProjections,
  artistProjection,
  daySweetheartProjection,
  fishermanOralAdvice,
  fishermanProjection,
  fishermanRevolutionaryChoices,
  jugglerProjections,
  klutzEntryProjection,
  madnessReviewProjection,
  moonchildProjection,
  moonchildSpyRegistrationAllowed,
  nominatorChoices,
  savantProjections,
} from "../../../../application/read-models/table.ts";
import type {
  DaySweetheartProjection,
  JugglerProjection,
  KlutzEntryProjection,
} from "../../../../application/read-models/table.ts";
import type { ShellPorts } from "../../../ports.ts";
import {
  dayHelpForms,
  dayHostActions,
  dayTinker,
  displayName,
  normalizeJugglerGuesses,
  roleNameOf,
} from "../../../screens/table/helpers.ts";
import { buttonClassName } from "../../components/classes.ts";
import type { TableController, TableRunResult } from "./controller.ts";
import { runDaySweetheart } from "./table-day.ts";

export interface DayHelpDrafts {
  slayerTarget: string;
  setSlayerTarget(value: string): void;
  recluseSlayer: boolean;
  setRecluseSlayer(value: boolean): void;
  winnerTeam: "good" | "evil";
  setWinnerTeam(value: "good" | "evil"): void;
  moonchildTarget: string;
  setMoonchildTarget(value: string): void;
  klutzTarget: string;
  setKlutzTarget(value: string): void;
  jugglerGuesses: Map<string, { target: string; role: string }>;
  putJugglerGuess(key: string, value: { target: string; role: string }): void;
}

export interface DayHelpProps {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  drafts: DayHelpDrafts;
  onResult(result: TableRunResult): void;
}

function FormShell({
  form,
  label,
  children,
}: {
  form: string;
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div className="pt-day-form" data-day-form={form}>
      <h3 className="pt-day-form-title">{label}</h3>
      {children}
    </div>
  );
}

function VirginForm({
  state,
  ports,
  controller,
  virginId,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  virginId: string;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const [nominator, setNominator] = useState("");
  const [spy, setSpy] = useState(false);
  const nominators = nominatorChoices(state);

  return (
    <FormShell form="virgin" label={t("virginNomination")}>
      <p className="pt-help">{t("virginHint")}</p>
      <form
        className="pt-day-form-body"
        data-virgin-form=""
        onSubmit={(event) => {
          event.preventDefault();

          const result = controller.run({
            type: "recordVirginNomination",
            payload: {
              nominatorId: nominator,
              virginId,
              options: { spyRegistersTownsfolk: spy },
            },
          });

          onResult(result);

          if (result.status === "allowed") {
            setNominator("");
            setSpy(false);
          }
        }}
      >
        <label className="pt-field">
          <span className="pt-field__label">{t("nominator")}</span>
          <select
            className="pt-field__control"
            data-virgin-nominator=""
            required
            value={nominator}
            onChange={(event) => setNominator(event.target.value)}
          >
            <option value="">{t("chooseTarget")}</option>
            {nominators.map((player) => (
              <option key={player.id} value={player.id}>
                {player.seat} · {displayName(player, t)}
              </option>
            ))}
          </select>
        </label>
        <label className="pt-day-check">
          <input
            type="checkbox"
            data-virgin-spy=""
            checked={spy}
            onChange={(event) => setSpy(event.target.checked)}
          />
          <span>{t("spyTownsfolk")}</span>
        </label>
        <button
          className={buttonClassName("primary")}
          type="submit"
          data-act="record-virgin"
          data-virgin={virginId}
          disabled={!nominator}
        >
          {t("recordNomination")}
        </button>
      </form>
    </FormShell>
  );
}

function SlayerForm({
  state,
  ports,
  controller,
  drafts,
  slayerId,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  drafts: DayHelpDrafts;
  slayerId: string;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const selected = playerById(state, drafts.slayerTarget);
  const slayer = playerById(state, slayerId);
  const recluse = selected?.roleId === "recluse" && hasAbility(slayer, "slayer");

  return (
    <FormShell form="slayer" label={t("slayer")}>
      <p className="pt-help">{t("slayerHint")}</p>
      <div className="pt-day-row">
        <label className="pt-field">
          <span className="pt-field__label">{t("chooseTarget")}</span>
          <select
            className="pt-field__control"
            data-slayer-target=""
            value={drafts.slayerTarget}
            onChange={(event) => drafts.setSlayerTarget(event.target.value)}
          >
            <option value="">{t("chooseTarget")}</option>
            {orderedPlayers(state).map((player) => (
              <option key={player.id} value={player.id}>
                {displayName(player, t)}
                {player.alive ? "" : t("ui.deadSuffix")}
              </option>
            ))}
          </select>
        </label>
        {recluse ? (
          <label className="pt-day-check">
            <input
              type="checkbox"
              data-recluse-slayer=""
              checked={drafts.recluseSlayer}
              onChange={(event) => drafts.setRecluseSlayer(event.target.checked)}
            />
            <span>{t("recluseDemon")}</span>
          </label>
        ) : null}
        <button
          className={buttonClassName("primary")}
          type="button"
          data-act="slayer"
          disabled={!drafts.slayerTarget}
          onClick={() =>
            onResult(
              controller.run({
                type: "useSlayer",
                payload: {
                  slayerId,
                  targetId: drafts.slayerTarget,
                  options: { recluseRegistersDemon: drafts.recluseSlayer },
                },
              }),
            )
          }
        >
          {t("useSlayer")}
        </button>
      </div>
    </FormShell>
  );
}

function ArtistForm({
  ports,
  controller,
  artistId,
  falseAnswer,
  onResult,
}: {
  ports: ShellPorts;
  controller: TableController;
  artistId: string;
  falseAnswer: boolean;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const [question, setQuestion] = useState("");
  const [answer, setAnswer] = useState<ArtistAnswer>("yes");

  return (
    <FormShell form="artist" label={t("artist")}>
      <div data-artist-panel="">
        <p className="pt-help">{t("artistHint")}</p>
        {falseAnswer ? (
          <p className="pt-alert" data-artist-vortox="">
            {t("artistVortox")}
          </p>
        ) : null}
        <label className="pt-field">
          <span className="pt-field__label">{t("artistQuestion")}</span>
          <input
            className="pt-field__control"
            data-artist-question=""
            value={question}
            onChange={(event) => setQuestion(event.target.value)}
          />
        </label>
        <label className="pt-field">
          <span className="pt-field__label">{t("artistAnswer")}</span>
          <select
            className="pt-field__control"
            data-artist-answer=""
            value={answer}
            onChange={(event) => {
              // SAFETY: the artist answer select only offers "yes", "no" and "unknown".
              setAnswer(event.target.value as ArtistAnswer);
            }}
          >
            <option value="yes">{t("answerYes")}</option>
            <option value="no">{t("answerNo")}</option>
            <option value="unknown">{t("answerUnknown")}</option>
          </select>
        </label>
        <button
          className={buttonClassName("primary")}
          type="button"
          data-act="artist-question"
          disabled={!question.trim()}
          onClick={() => {
            const result = controller.run({
              type: "artistQuestion",
              payload: { playerId: artistId, question, answer },
            });

            onResult(result);

            if (result.status === "allowed") setQuestion("");
          }}
        >
          {t("recordArtist")}
        </button>
      </div>
    </FormShell>
  );
}

function FishermanForm({
  state,
  ports,
  controller,
  fishermanId,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  fishermanId: string;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const [advice, setAdvice] = useState("");
  const [registration, setRegistration] = useState("");
  const nativeOral = fishermanOralAdvice(state);

  const official =
    state.script.source === "official" &&
    OFFICIAL_SCRIPTS.some((script) => script.id === state.script.id && script.supported);

  const oral = nativeOral || official;
  const choices = fishermanRevolutionaryChoices(state, fishermanId);
  const selected = choices.find((item) => item.player.id + "|" + item.value === registration);
  const labels: Array<{ key: string; label: string }> = [];

  for (const { player, value } of choices) {
    const rev = decodeRevolutionaryRegistration(value);

    if (!rev) continue;

    const parts: string[] = [];

    if (rev.roleId) parts.push(roleNameOf(rev.roleId, ports.roles.byId));

    if (rev.alignment) parts.push(t(rev.alignment));
    labels.push({
      key: player.id + "|" + value,
      label: `${displayName(player, t)} — ${parts.join(" / ")}`,
    });
  }

  return (
    <FormShell form="fisherman" label={t("fisherman")}>
      <div data-fisherman-panel="">
        <p className="pt-help">{t(oral ? "fishermanOralHint" : "fishermanHint")}</p>
        <label className="pt-field">
          <span className="pt-field__label">
            {oral ? t("fishermanOptionalNote") : t("fishermanAdvice")}
          </span>
          <textarea
            className="pt-field__control pt-day-textarea"
            data-fisherman-advice=""
            value={advice}
            onChange={(event) => setAdvice(event.target.value)}
          />
        </label>
        {choices.length ? (
          <label className="pt-field">
            <span className="pt-field__label">{t("revolutionaryRegistration")}</span>
            <select
              className="pt-field__control"
              data-fisherman-revolutionary=""
              value={selected ? registration : ""}
              onChange={(event) => setRegistration(event.target.value)}
            >
              <option value="">{t("revolutionaryNoRegistration")}</option>
              {labels.map(({ key, label }) => (
                <option key={key} value={key}>
                  {label}
                </option>
              ))}
            </select>
          </label>
        ) : null}
        <button
          className={buttonClassName("primary")}
          type="button"
          data-act="fisherman-advice"
          disabled={!oral && !advice.trim()}
          onClick={() => {
            const payload: CommandPayloads["fishermanAdvice"] = {
              playerId: fishermanId,
              advice: oral && !nativeOral && !advice.trim() ? t("fishermanOralRecorded") : advice,
            };

            if (selected) {
              payload.revolutionaryRegistration = {
                playerId: selected.player.id,
                value: selected.value,
              };
            }

            const result = controller.run({ type: "fishermanAdvice", payload });

            onResult(result);

            if (result.status === "allowed") {
              setAdvice("");
              setRegistration("");
            }
          }}
        >
          {t(oral ? "fishermanAdviceGiven" : "recordFisherman")}
        </button>
      </div>
    </FormShell>
  );
}

function AlsaahirForm({
  state,
  ports,
  controller,
  alsaahirId,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  alsaahirId: string;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const [marks, setMarks] = useState<Record<string, "minion" | "demon">>({});
  const minionIds: string[] = [];
  const demonIds: string[] = [];

  for (const [id, mark] of Object.entries(marks)) {
    if (mark === "minion") minionIds.push(id);
    else demonIds.push(id);
  }

  return (
    <FormShell form="alsaahir" label={t("alsaahir")}>
      <div data-alsaahir-panel="">
        <p className="pt-help">{t("alsaahirHint")}</p>
        {orderedPlayers(state).map((player) => (
          <label key={player.id} className="pt-day-row pt-day-row-between">
            <span>{displayName(player, t)}</span>
            <select
              className="pt-field__control pt-day-narrow"
              value={marks[player.id] || ""}
              data-alsaahir-player={player.id}
              onChange={(event) => {
                const mark = event.target.value;

                setMarks((current) => {
                  const next = { ...current };

                  if (mark === "minion" || mark === "demon") next[player.id] = mark;
                  else delete next[player.id];

                  return next;
                });
              }}
            >
              <option value="">{t("alsaahirNone")}</option>
              <option value="minion">{t("alsaahirMinion")}</option>
              <option value="demon">{t("alsaahirDemon")}</option>
            </select>
          </label>
        ))}
        <button
          className={buttonClassName("primary")}
          type="button"
          data-act="alsaahir-guess"
          disabled={!minionIds.length && !demonIds.length}
          onClick={() => {
            const result = controller.run({
              type: "alsaahirGuess",
              payload: { playerId: alsaahirId, minionIds, demonIds },
            });

            onResult(result);

            if (result.status === "allowed") setMarks({});
          }}
        >
          {t("alsaahirGuess")}
        </button>
      </div>
    </FormShell>
  );
}

function AmnesiacHint({
  state,
  ports,
  playerId,
  showHolder,
}: {
  state: GameState;
  ports: ShellPorts;
  playerId: string;
  showHolder: boolean;
}) {
  const t = ports.strings.t;
  const player = playerById(state, playerId);

  return (
    <div className="pt-day-form" data-day-amnesiac={playerId} data-day-form="amnesiac">
      <h3 className="pt-day-form-title">
        {t("amnesiac")}
        {showHolder && player ? " · " + displayName(player, t) : ""}
      </h3>
      <p className="pt-help">{t("amnesiacHint")}</p>
    </div>
  );
}

function SavantForm({
  state,
  ports,
  controller,
  playerId,
  choices,
  showHolder,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  playerId: string;
  choices: readonly string[];
  showHolder: boolean;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const holder = showHolder ? playerById(state, playerId) : null;
  const impaired = choices.includes("both");
  const vortox = choices.includes("neither");
  const hint = impaired ? "savantImpairedHint" : vortox ? "savantVortoxHint" : "savantHint";

  return (
    <FormShell
      form="savant"
      label={t("savant") + (holder ? ` · ${holder.seat} · ${displayName(holder, t)}` : "")}
    >
      <div data-day-savant={playerId} data-savant-hint={hint}>
        <p className="pt-help">{t(hint)}</p>
        <button
          className={buttonClassName("primary")}
          type="button"
          data-act="savant-visit"
          onClick={() =>
            onResult(
              controller.run({
                type: "savantVisit",
                payload: { playerId, spoken: true },
              }),
            )
          }
        >
          {t("recordSavant")}
        </button>
      </div>
    </FormShell>
  );
}

function GossipForm({
  state,
  ports,
  controller,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const roles = Array.isArray(state.script.roles) ? state.script.roles : [];

  const gossip = roles.includes("gossip")
    ? orderedPlayers(state).find((player) => player.roleId === "gossip" && player.alive)
    : null;

  if (!gossip || state.day.execution || state.day.ended) return null;

  if (state.gossip && state.gossip.day === state.day.number) return null;

  return (
    <FormShell form="gossip" label={t("gossipPanel")}>
      <p className="pt-help">
        {displayName(gossip, t)}: {t("gossipHint")}
      </p>
      <div className="pt-day-row">
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="gossip-true"
          onClick={() =>
            onResult(controller.run({ type: "gossipStatement", payload: { truth: true } }))
          }
        >
          {t("gossipTrue")}
        </button>
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="gossip-false"
          onClick={() =>
            onResult(controller.run({ type: "gossipStatement", payload: { truth: false } }))
          }
        >
          {t("gossipFalse")}
        </button>
      </div>
    </FormShell>
  );
}

function GoblinForm({
  state,
  ports,
  controller,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const goblins = goblinClaimCandidates(state, true);

  return (
    <>
      {goblins.map((goblin) => (
        <FormShell key={goblin.id} form="goblin" label={t("goblinPanel")}>
          <div data-day-goblin={goblin.id}>
            <p className="pt-help">
              {displayName(goblin, t)}: {t("goblinHint")}
            </p>
            <button
              className={buttonClassName("primary")}
              type="button"
              data-act="goblin-claim"
              onClick={() =>
                onResult(
                  controller.run({
                    type: "goblinClaim",
                    payload: {
                      playerId: goblin.id,
                      externalNominationBeforeVoting: !state.day.activeNominationId,
                    },
                  }),
                )
              }
            >
              {t("goblinClaim")}
            </button>
          </div>
        </FormShell>
      ))}
    </>
  );
}

function JugglerForm({
  state,
  ports,
  controller,
  drafts,
  holder,
  guesses,
  showSeat,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  drafts: DayHelpDrafts;
  holder: Player;
  guesses: JugglerProjection["guesses"];
  showSeat: boolean;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const actorId = holder.id;
  const name = displayName(holder, t);
  const holderLabel = showSeat && holder.name ? `${holder.seat} · ${name}` : name;
  const recorded = normalizeJugglerGuesses(guesses);
  const count = recorded.length;
  const key = `${state.createdAt}:${state.day.number}:${actorId}`;
  const draft = drafts.jugglerGuesses.get(key) ?? { target: "", role: "" };
  const full = count >= 5;
  const scriptRoles = state.script.roles ?? [];

  return (
    <FormShell form="juggler" label={t("jugglerPanel")}>
      <div
        className="pt-day-form-body"
        data-day-juggler={actorId}
        role="group"
        aria-label={`${t("jugglerPanel")} · ${holderLabel}`}
      >
        <p className="pt-help">
          {holderLabel}: {t("jugglerHint")}
        </p>
        <p className="pt-help" data-juggler-count="">
          {t("jugglerCount", { count })}
        </p>
        <div className="pt-day-row">
          <select
            className="pt-field__control"
            aria-label={`${t("chooseTarget")} · ${holderLabel}`}
            data-juggler-target=""
            value={draft.target}
            onChange={(event) =>
              drafts.putJugglerGuess(key, { target: event.target.value, role: draft.role })
            }
          >
            <option value="">{t("chooseTarget")}</option>
            {orderedPlayers(state).map((player) => (
              <option key={player.id} value={player.id}>
                {displayName(player, t)}
                {player.alive ? "" : t("ui.deadSuffix")}
              </option>
            ))}
          </select>
          <select
            className="pt-field__control"
            aria-label={`${t("ui.chooseRole")} · ${holderLabel}`}
            data-juggler-role=""
            value={draft.role}
            onChange={(event) =>
              drafts.putJugglerGuess(key, { target: draft.target, role: event.target.value })
            }
          >
            <option value="">{t("ui.chooseRole")}</option>
            {scriptRoles.map((id) => (
              <option key={id} value={id}>
                {roleNameOf(id, ports.roles.byId)}
              </option>
            ))}
          </select>
          <button
            className={buttonClassName("primary")}
            type="button"
            data-act="juggler-guess"
            disabled={!draft.target || !draft.role || full}
            onClick={() => {
              const result = controller.run({
                type: "jugglerGuess",
                payload: { actorId, playerId: draft.target, roleId: draft.role },
              });

              onResult(result);

              if (result.status === "allowed")
                drafts.putJugglerGuess(key, { target: "", role: draft.role });
            }}
          >
            {t("jugglerAdd")}
          </button>
          <button
            className={buttonClassName("secondary")}
            type="button"
            data-act="juggler-none"
            disabled={guesses !== null}
            onClick={() =>
              onResult(controller.run({ type: "jugglerGuess", payload: { actorId, guesses: [] } }))
            }
          >
            {t("jugglerNone")}
          </button>
        </div>
        {count ? (
          <ul className="pt-day-guesses">
            {recorded.map((guess, index) => {
              const player = state.players[guess.playerId];

              return (
                <li key={guess.playerId + "-" + index}>
                  {player ? displayName(player, t) : guess.playerId}:{" "}
                  {roleNameOf(guess.roleId, ports.roles.byId)}
                </li>
              );
            })}
          </ul>
        ) : null}
      </div>
    </FormShell>
  );
}

function MoonchildForm({
  state,
  ports,
  controller,
  drafts,
  moonchild,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  drafts: DayHelpDrafts;
  moonchild: Player;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const [revTarget, setRevTarget] = useState("");
  const [spyTarget, setSpyTarget] = useState("");
  const targetId = drafts.moonchildTarget;
  const spyChoice = moonchildSpyRegistrationAllowed(state, targetId);
  const revolutionary = state.setup.revolutionary;

  const revChoice = Boolean(
    revolutionary && !revolutionary.spent && revolutionary.pair.includes(targetId),
  );

  const targets: Player[] = [];

  for (const player of orderedPlayers(state)) {
    if (registersAlive(player)) targets.push(player);
  }

  return (
    <FormShell form="moonchild" label={t("moonchildPanel")}>
      <div data-day-moonchild="">
        <p className="pt-help">
          {displayName(moonchild, t)}: {t("moonchildHint")}
        </p>
        <div className="pt-day-row">
          <select
            className="pt-field__control"
            data-day-moonchild-target=""
            value={targetId}
            onChange={(event) => drafts.setMoonchildTarget(event.target.value)}
          >
            <option value="">{t("chooseTarget")}</option>
            {targets.map((player) => (
              <option key={player.id} value={player.id}>
                {player.seat} · {displayName(player, t)}
              </option>
            ))}
          </select>
          <button
            className={buttonClassName("primary")}
            type="button"
            data-act="moonchild-choice"
            onClick={() => {
              if (!targetId) return;
              const target = playerById(state, targetId);
              const chosen = revChoice && revTarget === targetId && target;
              const payload: CommandPayloads["moonchildChoice"] = { targetId };

              if (spyChoice && spyTarget === targetId) payload.spyRegistersGood = true;

              if (chosen)
                payload.revolutionaryRegistration = encodeRevolutionaryRegistration(
                  null,
                  realTeamOf(target) === "good" ? "evil" : "good",
                );

              onResult(controller.run({ type: "moonchildChoice", payload }));
            }}
          >
            {t("recordChoice")}
          </button>
        </div>
        {revChoice ? (
          <label className="pt-day-check">
            <input
              type="checkbox"
              data-day-moonchild-rev=""
              checked={revTarget === targetId}
              onChange={(event) => {
                setRevTarget(event.target.checked ? targetId : "");
                setSpyTarget("");
              }}
            />
            <span>{t("revolutionaryRegistration")}</span>
          </label>
        ) : null}
        {spyChoice ? (
          <label className="pt-day-check">
            <input
              type="checkbox"
              data-moonchild-spy=""
              checked={spyTarget === targetId}
              onChange={(event) => {
                setSpyTarget(event.target.checked ? targetId : "");
                setRevTarget("");
              }}
            />
            <span>{t("ui.spyGood")}</span>
          </label>
        ) : null}
      </div>
    </FormShell>
  );
}

function KlutzForm({
  state,
  ports,
  controller,
  drafts,
  entry,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  drafts: DayHelpDrafts;
  entry: KlutzEntryProjection;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const klutz = entry.player;
  const historical = entry.historical;
  const choices: Player[] = [];

  if (historical) {
    for (const player of orderedPlayers(state)) if (player.id !== klutz.id) choices.push(player);
  } else {
    choices.push(...livingPlayers(state));
  }

  return (
    <FormShell form="klutz" label={t("klutzPanel")}>
      <div data-day-klutz="">
        <p className="pt-help">
          {displayName(klutz, t)}: {t(historical ? "klutzHistoryHint" : "klutzHint")}
        </p>
        <div className="pt-day-row">
          <select
            className="pt-field__control"
            data-klutz-target=""
            value={drafts.klutzTarget}
            onChange={(event) => drafts.setKlutzTarget(event.target.value)}
          >
            <option value="">{t("chooseTarget")}</option>
            {choices.map((player) => (
              <option key={player.id} value={player.id}>
                {player.seat} · {displayName(player, t)}
              </option>
            ))}
          </select>
          <button
            className={buttonClassName("primary")}
            type="button"
            data-act={historical ? "klutz-history" : "klutz-choice"}
            disabled={!drafts.klutzTarget}
            onClick={() => {
              const result = controller.run(
                historical
                  ? {
                      type: "recordKlutzHistory",
                      payload: { playerId: klutz.id, targetId: drafts.klutzTarget },
                    }
                  : {
                      type: "recordKlutzChoice",
                      payload: { playerId: klutz.id, targetId: drafts.klutzTarget },
                    },
              );

              onResult(result);

              if (result.status === "allowed") drafts.setKlutzTarget("");
            }}
          >
            {t(historical ? "klutzHistorySave" : "recordChoice")}
          </button>
        </div>
      </div>
    </FormShell>
  );
}

function SweetheartForm({
  ports,
  controller,
  choice,
  onResult,
}: {
  ports: ShellPorts;
  controller: TableController;
  choice: DaySweetheartProjection;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const [target, setTarget] = useState("");

  return (
    <FormShell form="sweetheart" label={t("role.sweetheart")}>
      <div data-day-sweetheart="">
        <p className="pt-help">
          {displayName(choice.actor, t)}: {t("error.sweetheart-before-night")}
        </p>
        <label className="pt-field">
          <span className="pt-field__label">{t("chooseTarget")}</span>
          <select
            className="pt-field__control"
            data-day-sweetheart-target=""
            value={target}
            onChange={(event) => setTarget(event.target.value)}
          >
            <option value="">{t("chooseTarget")}</option>
            {choice.choices.map((player) => (
              <option key={player.id} value={player.id}>
                {player.seat} · {displayName(player, t)}
              </option>
            ))}
          </select>
        </label>
        <button
          className={buttonClassName("primary")}
          type="button"
          data-act="day-sweetheart-choice"
          disabled={!target}
          onClick={() => {
            const result = runDaySweetheart(controller, choice.key, target);

            onResult(result);

            if (result.status === "allowed") setTarget("");
          }}
        >
          {t("recordChoice")}
        </button>
      </div>
    </FormShell>
  );
}

function MastermindNote({ ports }: { ports: ShellPorts }) {
  const t = ports.strings.t;

  return (
    <div className="pt-alert pt-day-mastermind" data-day-mastermind="">
      <b className="pt-alert-title">{t("mastermindActive")}</b>
      <p>{t("mastermindHint")}</p>
    </div>
  );
}

function CerenovusReview({
  state,
  ports,
  controller,
  playerId,
  effectId,
  pending,
  previous,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  playerId: string;
  effectId: string;
  pending: boolean;
  previous: string;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const [failed, setFailed] = useState(false);
  const canExecute = state.phase === "night" || (!state.day.execution && !state.day.ended);

  const decide = (penalty: "execute" | "none", reason: string) => {
    const result = controller.run({
      type: "madnessPenalty",
      payload: { playerId, effectId, penalty, reason },
    });

    onResult(result);

    if (result.status === "allowed") setFailed(false);
  };

  return (
    <>
      {pending ? (
        <div className="pt-day-row">
          <button
            className={buttonClassName("secondary")}
            type="button"
            data-cerenovus-verdict="met"
            onClick={() => decide("none", t("ui.cerenovusMet"))}
          >
            {t("ui.cerenovusMet")}
          </button>
          <button
            className={buttonClassName("secondary")}
            type="button"
            data-cerenovus-verdict="failed"
            aria-pressed={failed}
            onClick={() => setFailed(!failed)}
          >
            {t("ui.cerenovusFailed")}
          </button>
        </div>
      ) : (
        <>
          <p className="pt-help">
            {previous} · {t("ui.madnessReviewedNone")}
          </p>
          {canExecute && !failed ? (
            <button
              className={buttonClassName("secondary")}
              type="button"
              data-cerenovus-verdict="failed"
              onClick={() => setFailed(true)}
            >
              {t("ui.cerenovusLater")}
            </button>
          ) : null}
        </>
      )}
      {failed ? (
        <>
          <p className="pt-help">{t("ui.cerenovusPenalty")}</p>
          <div className="pt-day-row">
            {pending ? (
              <button
                className={buttonClassName("secondary")}
                type="button"
                data-madness-action="none"
                onClick={() => decide("none", t("ui.cerenovusFailed"))}
              >
                {t("ui.madnessNone")}
              </button>
            ) : (
              <button
                className={buttonClassName("secondary")}
                type="button"
                onClick={() => setFailed(false)}
              >
                {t("cancel")}
              </button>
            )}
            <button
              className={buttonClassName("danger")}
              type="button"
              data-madness-action="execute"
              disabled={!canExecute}
              onClick={() => decide("execute", t("ui.cerenovusFailed"))}
            >
              {t("ui.madnessExecute")}
            </button>
          </div>
        </>
      ) : null}
    </>
  );
}

function HostActions({
  state,
  ports,
  controller,
  drafts,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  drafts: DayHelpDrafts;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const hostActions = dayHostActions(state);
  const [madnessReasons, setMadnessReasons] = useState<Record<string, string>>({});
  const [harpyKills, setHarpyKills] = useState<Record<string, string[]>>({});
  const [abnormalPlayer, setAbnormalPlayer] = useState("");
  const [abnormalReason, setAbnormalReason] = useState("");

  if (!hostActions.length) return null;
  const reviews = madnessReviewProjection(state);
  const night = state.phase === "night";
  const abnormalMarks = state.abnormal || [];
  const tinker = hostActions.includes("tinker") ? dayTinker(state) : null;

  return (
    <section
      className="pt-table-podium"
      data-partitura-day-host-actions=""
      aria-label={t("ui.dayHelp")}
    >
      <div className="pt-table-section-head">
        <h2 className="pt-dict-subtitle">{t("ui.dayHelp")}</h2>
      </div>
      {hostActions.includes("abnormal") ? (
        <div className="pt-day-form" data-abnormal-panel="">
          <h3 className="pt-day-form-title">{t("ui.abnormalTitle")}</h3>
          <p className="pt-help">{t("ui.abnormalHint")}</p>
          <select
            className="pt-field__control"
            data-abnormal-player=""
            value={abnormalPlayer}
            onChange={(event) => setAbnormalPlayer(event.target.value)}
          >
            <option value="">{t("chooseTarget")}</option>
            {orderedPlayers(state).map((player) => (
              <option key={player.id} value={player.id}>
                {displayName(player, t)}
              </option>
            ))}
          </select>
          <label className="pt-field">
            <span className="pt-field__label">{t("ui.abnormalReason")}</span>
            <input
              className="pt-field__control"
              data-abnormal-reason=""
              value={abnormalReason}
              onChange={(event) => setAbnormalReason(event.target.value)}
            />
          </label>
          <button
            className={buttonClassName("primary")}
            type="button"
            data-act="record-abnormal"
            disabled={!abnormalPlayer || !abnormalReason.trim()}
            onClick={() => {
              const result = controller.run({
                type: "recordAbnormal",
                payload: { playerId: abnormalPlayer, reason: abnormalReason },
              });

              onResult(result);

              if (result.status === "allowed") {
                setAbnormalPlayer("");
                setAbnormalReason("");
              }
            }}
          >
            {t("ui.recordAbnormal")}
          </button>
          <p className="pt-help">
            {abnormalMarks.length
              ? t("ui.abnormalMarked", { count: abnormalMarks.length })
              : t("ui.abnormalNone")}
          </p>
          {abnormalMarks.map((mark) => (
            <p key={mark.playerId + mark.at.number} className="pt-help">
              {displayName(playerById(state, mark.playerId), t)}: {mark.reason}
            </p>
          ))}
        </div>
      ) : null}
      {hostActions.includes("tinker") && tinker ? (
        <div className="pt-day-form" data-tinker-day="">
          <h3 className="pt-day-form-title">{t("ui.tinkerDay")}</h3>
          <p className="pt-help">{t("ui.tinkerDayHint")}</p>
          <button
            className={buttonClassName("danger")}
            type="button"
            data-act="tinker-day-death"
            onClick={() =>
              onResult(controller.run({ type: "tinkerDeath", payload: { playerId: tinker.id } }))
            }
          >
            {t("ui.tinkerDayDies")}
          </button>
        </div>
      ) : null}
      {hostActions.includes("madness") ? (
        <div className="pt-day-form" data-madness-review="">
          <h3 className="pt-day-form-title">{t("ui.madnessReviewTitle")}</h3>
          {reviews.some(({ effect }) => effect.madness !== "cerenovus") ? (
            <p className="pt-help">{t("ui.madnessReviewHint")}</p>
          ) : null}
          {reviews.map(({ effect, playerId, pending }) => {
            const playerName = displayName(playerById(state, playerId), t);
            const harpy = effect.madness === "harpy";
            const evil = harpy ? playerById(state, String(effect.evilPlayerId || "")) : null;

            const condition = harpy
              ? t("ui.madnessHarpy", {
                  name: playerName,
                  evil: evil ? displayName(evil, t) : "",
                })
              : effect.madness === "mutant"
                ? t("ui.madnessMutant", { name: playerName })
                : t("ui.madnessCerenovus", {
                    name: playerName,
                    role: roleNameOf(String(effect.roleId || ""), ports.roles.byId),
                  });

            const reason = madnessReasons[effect.id] || "";
            const executed = effect.decidedPenalty === "execute";

            if (effect.madness === "cerenovus" && !executed) {
              return (
                <div
                  key={effect.id}
                  className="pt-day-madness"
                  data-madness-player={playerId}
                  data-madness-status={pending ? "pending" : "reviewed"}
                >
                  <b>{condition}</b>
                  <CerenovusReview
                    state={state}
                    ports={ports}
                    controller={controller}
                    playerId={playerId}
                    effectId={effect.id}
                    pending={pending}
                    previous={String(effect.decidedReason || "")}
                    onResult={onResult}
                  />
                </div>
              );
            }

            const killed = harpy && effect.decidedPenalty === "kill";

            const decidedKills = Array.isArray(effect.decidedKillIds)
              ? effect.decidedKillIds.map(String)
              : [];

            const pair: string[] = [];

            if (harpy) {
              if (isString(effect.targetId)) pair.push(effect.targetId);

              if (isString(effect.evilPlayerId)) pair.push(effect.evilPlayerId);
            }

            const livingPair: string[] = [];

            for (const id of pair) {
              const candidate = playerById(state, id);

              if (candidate?.alive) livingPair.push(id);
            }

            const chosenKills = harpyKills[effect.id] || [];

            const toggleKill = (id: string) =>
              setHarpyKills((current) => ({
                ...current,
                [effect.id]: chosenKills.includes(id)
                  ? chosenKills.filter((candidate) => candidate !== id)
                  : [...chosenKills, id],
              }));

            return (
              <div
                key={effect.id}
                className="pt-day-madness"
                data-madness-player={effect.targetId || ""}
                data-madness-status={
                  harpy
                    ? pending
                      ? "pending"
                      : killed
                        ? "killed"
                        : "reviewed"
                    : pending
                      ? "pending"
                      : executed
                        ? "executed"
                        : "reviewed"
                }
              >
                <b>{condition}</b>
                <p className="pt-help">
                  {harpy
                    ? pending
                      ? t("ui.madnessHarpyPending")
                      : killed
                        ? t("ui.madnessReviewedKill", {
                            names:
                              decidedKills
                                .map((id) => displayName(playerById(state, id), t))
                                .join(", ") || "—",
                          })
                        : t("ui.madnessReviewedHarpyNone")
                    : night && !executed
                      ? t("ui.madnessNightActive")
                      : pending
                        ? t("ui.madnessPending")
                        : executed
                          ? t("ui.madnessReviewedExecute")
                          : t("ui.madnessReviewedNone")}
                </p>
                {harpy ? (
                  pending ? (
                    <>
                      <p className="pt-help">{t("ui.madnessHarpyHint")}</p>
                      <div className="pt-day-row">
                        {livingPair.map((id) => {
                          const chosen = chosenKills.includes(id);

                          return (
                            <button
                              key={id}
                              className={buttonClassName(chosen ? "primary" : "secondary")}
                              type="button"
                              aria-pressed={chosen}
                              data-madness-kill={id}
                              onClick={() => toggleKill(id)}
                            >
                              {t("ui.madnessKill", {
                                name: displayName(playerById(state, id), t),
                              })}
                            </button>
                          );
                        })}
                      </div>
                      <label className="pt-field">
                        <span className="pt-field__label">{t("ui.madnessReason")}</span>
                        <input
                          className="pt-field__control"
                          value={reason}
                          aria-label={t("ui.madnessReason") + ": " + playerName}
                          data-madness-reason={effect.targetId || ""}
                          onChange={(event) =>
                            setMadnessReasons((current) => ({
                              ...current,
                              [effect.id]: event.target.value,
                            }))
                          }
                        />
                      </label>
                      <button
                        className={buttonClassName("primary")}
                        type="button"
                        data-madness-action="harpy"
                        disabled={!reason.trim()}
                        onClick={() => {
                          const result = controller.run({
                            type: "madnessPenalty",
                            payload: {
                              playerId: String(effect.targetId || ""),
                              effectId: effect.id,
                              penalty: chosenKills.length ? "kill" : "none",
                              killIds: chosenKills,
                              reason,
                            },
                          });

                          onResult(result);

                          if (result.status === "allowed")
                            setHarpyKills((current) => ({ ...current, [effect.id]: [] }));
                        }}
                      >
                        {chosenKills.length
                          ? t("ui.madnessKillChosen", { count: chosenKills.length })
                          : t("ui.madnessNoneHarpy")}
                      </button>
                    </>
                  ) : null
                ) : (
                  <>
                    {!executed ? (
                      <label className="pt-field">
                        <span className="pt-field__label">{t("ui.madnessReason")}</span>
                        <input
                          className="pt-field__control"
                          value={reason}
                          aria-label={t("ui.madnessReason") + ": " + playerName}
                          data-madness-reason={effect.targetId || ""}
                          onChange={(event) =>
                            setMadnessReasons((current) => ({
                              ...current,
                              [effect.id]: event.target.value,
                            }))
                          }
                        />
                      </label>
                    ) : null}
                    <div className="pt-day-row">
                      {!executed ? (
                        <button
                          className={buttonClassName("danger")}
                          type="button"
                          data-madness-action="execute"
                          disabled={
                            !reason.trim() ||
                            (!night && (Boolean(state.day.execution) || state.day.ended))
                          }
                          onClick={() =>
                            onResult(
                              controller.run({
                                type: "madnessPenalty",
                                payload: {
                                  playerId: String(effect.targetId || ""),
                                  effectId: effect.id,
                                  penalty: "execute",
                                  reason,
                                },
                              }),
                            )
                          }
                        >
                          {t("ui.madnessExecute")}
                        </button>
                      ) : null}
                      {!executed &&
                      !night &&
                      (effect.decidedPenalty !== "none" ||
                        effect.decidedDay !== state.day.number) ? (
                        <button
                          className={buttonClassName("secondary")}
                          type="button"
                          data-madness-action="none"
                          disabled={!reason.trim()}
                          onClick={() =>
                            onResult(
                              controller.run({
                                type: "madnessPenalty",
                                payload: {
                                  playerId: String(effect.targetId || ""),
                                  effectId: effect.id,
                                  penalty: "none",
                                  reason,
                                },
                              }),
                            )
                          }
                        >
                          {t("ui.madnessNone")}
                        </button>
                      ) : null}
                    </div>
                  </>
                )}
              </div>
            );
          })}
        </div>
      ) : null}
      {hostActions.includes("winner") ? (
        <div className="pt-day-form" data-manual-winner="">
          <h3 className="pt-day-form-title">{t("manualWinner")}</h3>
          <div className="pt-day-row">
            <select
              className="pt-field__control"
              data-winner-team=""
              value={drafts.winnerTeam}
              onChange={(event) =>
                drafts.setWinnerTeam(event.target.value === "evil" ? "evil" : "good")
              }
            >
              <option value="good">{t("winnerGood")}</option>
              <option value="evil">{t("winnerEvil")}</option>
            </select>
            <button
              className={buttonClassName("primary")}
              type="button"
              data-act="declare-winner"
              onClick={() =>
                onResult(
                  controller.run({
                    type: "setWinner",
                    payload: { team: drafts.winnerTeam, reason: "manual" },
                  }),
                )
              }
            >
              {t("declareWinner")}
            </button>
          </div>
          <p className="pt-help">{t("manualWinnerHint")}</p>
        </div>
      ) : null}
    </section>
  );
}

export function TableDayHelp({ state, ports, controller, drafts, onResult }: DayHelpProps) {
  const t = ports.strings.t;
  const forms = dayHelpForms(state);
  const players = orderedPlayers(state);

  if (state.phase !== "day") {
    return (
      <HostActions
        state={state}
        ports={ports}
        controller={controller}
        drafts={drafts}
        onResult={onResult}
      />
    );
  }

  const virgin = players.find(
    (player) => hasTrueAbility(player, "virgin") && player.alive && !player.used.virgin,
  );

  const slayer = players.find(
    (player) => hasAbility(player, "slayer") && player.alive && !player.used.slayer,
  );

  const artist = forms.includes("artist") ? artistProjection(state) : null;
  const fisherman = forms.includes("fisherman") ? fishermanProjection(state) : null;
  const alsaahir = forms.includes("alsaahir") ? alsaahirProjection(state) : null;
  const amnesiacs = forms.includes("amnesiac") ? amnesiacProjections(state) : [];
  const savants = forms.includes("savant") ? savantProjections(state) : [];
  const jugglers = forms.includes("juggler") ? jugglerProjections(state) : [];
  const moonchild = forms.includes("moonchild") ? moonchildProjection(state) : null;
  const klutz = forms.includes("klutz") ? klutzEntryProjection(state) : null;
  const sweetheart = forms.includes("sweetheart") ? daySweetheartProjection(state) : null;
  const mastermind = forms.includes("mastermind") && state.mastermind?.active;

  return (
    <>
      {forms.length ? (
        <section
          className="pt-table-podium"
          data-partitura-day-help=""
          aria-label={t("ui.dayHelp")}
        >
          <div className="pt-table-section-head">
            <h2 className="pt-dict-subtitle">{t("ui.dayHelp")}</h2>
          </div>
          {forms.includes("virgin") && virgin ? (
            <VirginForm
              state={state}
              ports={ports}
              controller={controller}
              virginId={virgin.id}
              onResult={onResult}
            />
          ) : null}
          {forms.includes("slayer") && slayer ? (
            <SlayerForm
              state={state}
              ports={ports}
              controller={controller}
              drafts={drafts}
              slayerId={slayer.id}
              onResult={onResult}
            />
          ) : null}
          {forms.includes("artist") && artist ? (
            <ArtistForm
              ports={ports}
              controller={controller}
              artistId={artist.playerId}
              falseAnswer={artist.falseAnswer}
              onResult={onResult}
            />
          ) : null}
          {forms.includes("fisherman") && fisherman ? (
            <FishermanForm
              state={state}
              ports={ports}
              controller={controller}
              fishermanId={fisherman.playerId}
              onResult={onResult}
            />
          ) : null}
          {forms.includes("alsaahir") && alsaahir ? (
            <AlsaahirForm
              state={state}
              ports={ports}
              controller={controller}
              alsaahirId={alsaahir.playerId}
              onResult={onResult}
            />
          ) : null}
          {forms.includes("amnesiac")
            ? amnesiacs.map((holder) =>
                holder.guessedToday ? null : (
                  <AmnesiacHint
                    key={holder.playerId}
                    state={state}
                    ports={ports}
                    playerId={holder.playerId}
                    showHolder={amnesiacs.length > 1}
                  />
                ),
              )
            : null}
          {forms.includes("savant")
            ? savants.map((holder) =>
                holder.visitedToday ? null : (
                  <SavantForm
                    key={holder.playerId}
                    state={state}
                    ports={ports}
                    controller={controller}
                    playerId={holder.playerId}
                    choices={holder.choices}
                    showHolder={savants.length > 1}
                    onResult={onResult}
                  />
                ),
              )
            : null}
          {forms.includes("gossip") ? (
            <GossipForm state={state} ports={ports} controller={controller} onResult={onResult} />
          ) : null}
          {forms.includes("goblin") ? (
            <GoblinForm state={state} ports={ports} controller={controller} onResult={onResult} />
          ) : null}
          {jugglers.map((juggler) => (
            <JugglerForm
              key={juggler.holder.id}
              state={state}
              ports={ports}
              controller={controller}
              drafts={drafts}
              holder={juggler.holder}
              guesses={juggler.guesses}
              showSeat={jugglers.length > 1}
              onResult={onResult}
            />
          ))}
          {forms.includes("moonchild") && moonchild ? (
            <MoonchildForm
              state={state}
              ports={ports}
              controller={controller}
              drafts={drafts}
              moonchild={moonchild}
              onResult={onResult}
            />
          ) : null}
          {forms.includes("klutz") && klutz ? (
            <KlutzForm
              state={state}
              ports={ports}
              controller={controller}
              drafts={drafts}
              entry={klutz}
              onResult={onResult}
            />
          ) : null}
          {forms.includes("sweetheart") && sweetheart ? (
            <SweetheartForm
              ports={ports}
              controller={controller}
              choice={sweetheart}
              onResult={onResult}
            />
          ) : null}
          {mastermind ? <MastermindNote ports={ports} /> : null}
        </section>
      ) : null}
      <HostActions
        state={state}
        ports={ports}
        controller={controller}
        drafts={drafts}
        onResult={onResult}
      />
    </>
  );
}
