// Partitura's table day controls: the shipped execution decision, vote notes,
// the seat panel, the over review, corrections and the generic reveal picker.
// Every value comes from production read models and the PR-10 controller.
import { useState } from "react";
import { PLACARDS, type PlacardId, type PrivateReveal } from "../../../../core/model/reveal.ts";
import { orderedPlayers, playerById } from "../../../../core/model/state.ts";
import { isTravellerRole } from "../../../../core/model/travellers.ts";
import type { Alignment, GameState, Player } from "../../../../core/model/types.ts";
import {
  daySweetheartProjection,
  survivalProjection,
} from "../../../../application/read-models/table.ts";
import type { PreviewOutcome, ShellPorts } from "../../../ports.ts";
import type { CorrectionDraft } from "../../../screens/table/helpers.ts";
import {
  causeText,
  consequencesOf,
  defaultCorrectionValue,
  displayName,
  rejectionOf,
  rejectionText,
  roleNameOf,
  winReasonKey,
} from "../../../screens/table/helpers.ts";
import { correctionContext } from "../../../screens/table/handoff.ts";
import { buttonClassName } from "../../components/classes.ts";
import type { TableController, TableRunResult } from "./controller.ts";
import { TableGameLog } from "./TableGameLog.tsx";
import { TablePodiumHeader, type TablePodiumTool } from "./TableRoom.tsx";
import { TableRoleCardDialog } from "./TableRoleDialog.tsx";
import { TableRuleButton } from "./TableRuleSheet.tsx";
import {
  correctionChangeFromDraft,
  correctionKinds,
  parseVoteCount,
  revealFromPicker,
  runEndDay,
  runExecuteByDecision,
  runSetDeadVoteUsed,
  runSetVoteCount,
  twinCandidates,
  voteCountToSave,
} from "./table-day.ts";
import { exileOutcomeOf, exileTravellerPayload, type ExileOutcome } from "./table-utilities.ts";

export interface DayExecutionProps {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  executeTarget: string;
  onExecuteTarget(value: string): void;
  executeSurvives: boolean;
  onExecuteSurvives(value: boolean): void;
  preview: PreviewOutcome | null;
  endPreview: PreviewOutcome | null;
  onResult(result: TableRunResult): void;
  onOpenTool?: ((tool: TablePodiumTool) => void) | undefined;
}

export function TableDayExecution({
  state,
  ports,
  controller,
  executeTarget,
  onExecuteTarget,
  executeSurvives,
  onExecuteSurvives,
  preview,
  endPreview,
  onResult,
  onOpenTool,
}: DayExecutionProps) {
  const t = ports.strings.t;

  if (state.phase !== "day") return null;
  const day = state.day;
  const executed = day.execution ? playerById(state, day.execution.playerId) : null;
  const candidates: Player[] = [];

  for (const player of orderedPlayers(state)) {
    if (!isTravellerRole(state.script, player.roleId)) candidates.push(player);
  }

  const canExecute =
    Boolean(executeTarget) &&
    Boolean(playerById(state, executeTarget)) &&
    !day.execution &&
    !day.ended &&
    !state.winner;

  const sweetheartPending = daySweetheartProjection(state) !== null;
  const previewLines = executeTarget ? consequencesOf(preview, [executeTarget]) : [];
  const previewRejection = rejectionOf(preview);

  const drafts = {
    setExecuteTarget: onExecuteTarget,
    setExecuteSurvives: onExecuteSurvives,
  };

  return (
    <section
      className="pt-table-podium"
      data-partitura-table-day-podium=""
      data-day-execution=""
      aria-label={t("ui.dayResult")}
    >
      <TablePodiumHeader
        eyebrow={`${t("day")} ${day.number}`}
        ports={ports}
        onOpenTool={onOpenTool}
      />
      <div className="pt-podium-title-row">
        <div className="pt-podium-copy">
          <h2 className="pt-podium-title" tabIndex={-1}>
            {t("ui.dayResult")}
          </h2>
          <p className="pt-help">{t("ui.tableVotes")}</p>
        </div>
      </div>
      {executed ? (
        <p className="pt-podium-text pt-day-summary" data-day-executed={executed.id}>
          {t("execution")}: {displayName(executed, t)} ·{" "}
          {day.execution?.deathId ? t("ui.executedDied") : t("ui.executedNoDeath")}
        </p>
      ) : (
        <p className="pt-podium-text">{t("noExecutionShort")}</p>
      )}
      {!day.execution && !day.ended && !state.winner ? (
        <div className="pt-day-block">
          <label className="pt-field">
            <span className="pt-field__label">{t("ui.executedWho")}</span>
            <select
              className="pt-field__control"
              data-table-execute-target=""
              value={executeTarget}
              onChange={(event) => {
                onExecuteTarget(event.target.value);
                onExecuteSurvives(false);
              }}
            >
              <option value="">{t("ui.noExecution")}</option>
              {candidates.map((player) => (
                <option key={player.id} value={player.id}>
                  {displayName(player, t)}
                  {player.alive ? "" : t("ui.alreadyDead")}
                </option>
              ))}
            </select>
          </label>
          {survivalProjection(state, executeTarget) ? (
            <label className="pt-day-check">
              <input
                type="checkbox"
                data-table-exec-survives=""
                checked={executeSurvives}
                onChange={(event) => onExecuteSurvives(event.target.checked)}
              />
              <span>{t("ui.pacifistSurvives")}</span>
            </label>
          ) : null}
          {executeTarget ? (
            <div className="pt-outcome" data-day-outcome="">
              <span className="pt-field__label">{t("ui.consequences")}</span>
              {previewRejection ? (
                <p className="pt-alert">{rejectionText(previewRejection, t)}</p>
              ) : previewLines.length ? (
                <ul className="pt-outcome-list">
                  {previewLines.map((line) => (
                    <li key={line.kind} data-consequence={line.kind}>
                      <b>{t("ui.consequence." + line.kind)}</b>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="pt-help">{t("ui.previewEmpty")}</p>
              )}
            </div>
          ) : null}
        </div>
      ) : null}
      {!state.winner ? (
        <div className="pt-podium-actions" data-day-actions="">
          {!day.execution && !day.ended ? (
            <button
              className={buttonClassName("primary")}
              type="button"
              data-act="execute"
              disabled={!canExecute}
              onClick={() =>
                onResult(
                  runExecuteByDecision(controller, drafts, executeTarget, executeSurvives, preview),
                )
              }
            >
              {t("execute")}
            </button>
          ) : null}
          <button
            className={buttonClassName(
              executed || day.ended || day.execution ? "primary" : "secondary",
            )}
            type="button"
            data-act="end-day"
            disabled={sweetheartPending}
            title={sweetheartPending ? t("ui.sweetheartChoice") : undefined}
            onClick={() => onResult(runEndDay(controller, endPreview))}
          >
            {sweetheartPending
              ? t("ui.sweetheartChoice")
              : executed || day.ended || day.execution
                ? t("endDay")
                : t("noExecution")}
          </button>
        </div>
      ) : null}
    </section>
  );
}

export interface VoteNotesProps {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  onResult(result: TableRunResult): void;
}

function VoteNoteRow({
  state,
  ports,
  controller,
  player,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  player: Player;
  onResult(result: TableRunResult): void;
}) {
  const t = ports.strings.t;
  const seats = state.order.length;
  const saved = state.day.voteCounts?.[player.id];
  const [count, setCount] = useState(String(saved ?? 0));
  const valid = parseVoteCount(count, seats) !== null;
  const dirty = voteCountToSave(count, saved, seats) !== null;
  const dead = !player.alive || Boolean(player.registeredDead);

  const commit = () => {
    const value = voteCountToSave(count, saved, seats);

    if (value === null) return;

    const result = runSetVoteCount(controller, player.id, value);

    onResult(result);
  };

  return (
    <div className="pt-day-vote" data-table-vote-row={player.id}>
      <div className="pt-day-vote-head">
        <b>
          {player.seat} · {displayName(player, t)}
        </b>
        <span className="pt-help">
          {player.voteToken ? t("ui.ghostVote") : t("ui.noGhostVote")}
        </span>
      </div>
      <form
        className="pt-day-vote-form"
        data-table-vote-form={player.id}
        onSubmit={(event) => {
          event.preventDefault();
          commit();
        }}
      >
        <label className="pt-field">
          <span className="pt-field__label">{t("ui.playerVoteCount")}</span>
          <input
            className="pt-field__control"
            type="number"
            inputMode="numeric"
            min={0}
            max={seats}
            step={1}
            data-table-vote-count={player.id}
            aria-invalid={valid ? undefined : true}
            value={count}
            onChange={(event) => setCount(event.target.value)}
          />
        </label>
        <button
          className={buttonClassName("secondary")}
          type="submit"
          data-act="save-vote-count"
          data-table-vote-save={player.id}
          disabled={!dirty}
        >
          {t("ui.saveVoteCount")}
        </button>
      </form>
      {saved !== undefined ? (
        <p className="pt-help" data-table-vote-saved={player.id}>
          {t("ui.savedVoteCount", { n: saved })}
        </p>
      ) : null}
      {dead ? (
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-table-dead-vote={player.id}
          aria-pressed={!player.voteToken}
          onClick={() => onResult(runSetDeadVoteUsed(controller, player.id, player.voteToken))}
        >
          {t(player.voteToken ? "ui.spendDeadVote" : "ui.restoreDeadVote")}
        </button>
      ) : null}
    </div>
  );
}

export function TableDayVoteNotes({ state, ports, controller, onResult }: VoteNotesProps) {
  const t = ports.strings.t;

  if (state.phase !== "day" || state.day.ended || state.winner) return null;

  return (
    <section
      className="pt-table-podium"
      data-partitura-table-votes=""
      aria-label={t("partitura.tableDayVotes")}
    >
      <div className="pt-table-section-head">
        <h2 className="pt-dict-subtitle">{t("partitura.tableDayVotes")}</h2>
      </div>
      <p className="pt-help">{t("ui.tableVotes")}</p>
      <div className="pt-day-votes">
        {orderedPlayers(state).map((player) => (
          <VoteNoteRow
            key={`${player.id}:${state.day.number}`}
            state={state}
            ports={ports}
            controller={controller}
            player={player}
            onResult={onResult}
          />
        ))}
      </div>
    </section>
  );
}

export interface SeatPanelProps {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  playerId: string;
  executeTarget: string;
  onExecuteTarget(value: string): void;
  onExecuteSurvives(value: boolean): void;
  onResult(result: TableRunResult): void;
  onOpenCorrection(playerId: string): void;
  onShowCard(playerId: string): void;
  onClose(): void;
}

function TravellerExileControls({
  state,
  ports,
  controller,
  playerId,
  onResult,
  onClose,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  playerId: string;
  onResult(result: TableRunResult): void;
  onClose(): void;
}) {
  const t = ports.strings.t;
  const [outcome, setOutcome] = useState<ExileOutcome>("death");
  const [failure, setFailure] = useState("");
  const player = playerById(state, playerId);

  if (!player) return null;

  const submit = () => {
    if (!window.confirm(t("ui.exileConfirm"))) return;

    const result = controller.run({
      type: "exileTraveller",
      payload: exileTravellerPayload(playerId, outcome),
    });

    if (result.status === "allowed") {
      setFailure("");
      onResult(result);
      onClose();

      return;
    }

    setFailure(rejectionText(rejectionOf(result), t));
  };

  return (
    <div className="pt-day-form" data-traveller-exile="">
      <label className="pt-field">
        <span className="pt-field__label">{t("ui.exileOutcome")}</span>
        <select
          className="pt-field__control"
          data-exile-outcome=""
          value={outcome}
          onChange={(event) => setOutcome(exileOutcomeOf(event.target.value))}
        >
          <option value="death">{t("ui.exileDeath")}</option>
          <option value="survives">{t("ui.exileSurvives")}</option>
          <option value="failed">{t("ui.exileFailed")}</option>
        </select>
      </label>
      <button
        className={buttonClassName("danger")}
        type="button"
        data-act="exile-traveller"
        onClick={submit}
      >
        {t("ui.exileTraveller")}
      </button>
      {failure ? (
        <p className="pt-alert" role="alert">
          {failure}
        </p>
      ) : null}
    </div>
  );
}

export function TableDaySeatPanel({
  state,
  ports,
  controller,
  playerId,
  executeTarget,
  onExecuteTarget,
  onExecuteSurvives,
  onResult,
  onOpenCorrection,
  onShowCard,
  onClose,
}: SeatPanelProps) {
  const t = ports.strings.t;
  const player = playerById(state, playerId);

  if (!player) return null;
  const role = player.roleId ? ports.roles.byId(player.roleId) : null;

  const dayOpen =
    state.phase === "day" && !state.day.execution && !state.day.ended && !state.winner;

  const traveller = isTravellerRole(state.script, player.roleId);
  const selected = executeTarget === player.id;

  const canExile =
    state.phase === "day" && !state.day.ended && player.alive && !state.winner && traveller;

  return (
    <section
      className="pt-table-podium pt-day-seat"
      data-table-seat-panel={player.id}
      data-player-sheet=""
      aria-label={displayName(player, t)}
    >
      <div className="pt-table-section-head">
        <h2 className="pt-dict-subtitle">
          {player.seat} · {displayName(player, t)}
        </h2>
        <button
          className={buttonClassName("ghost")}
          type="button"
          data-act="close-seat"
          onClick={onClose}
        >
          {t("close")}
        </button>
      </div>
      <p className="pt-help">
        {role ? `${role.name} · ${ports.strings.teamText(role.team)}` : t("ui.unknown")} ·{" "}
        {player.alive ? t("ui.alive") : t("ui.dead")}
      </p>
      {role?.ability ? <p className="pt-day-ability">{role.ability}</p> : null}
      <div className="pt-actions">
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="show-card"
          onClick={() => onShowCard(player.id)}
        >
          {t("showCard")}
        </button>
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="open-correction"
          data-player={player.id}
          onClick={() => onOpenCorrection(player.id)}
        >
          {t("correction")}
        </button>
        {dayOpen && !traveller ? (
          <button
            className={buttonClassName(selected ? "primary" : "secondary")}
            type="button"
            data-act="select-for-execution"
            aria-pressed={selected}
            onClick={() => {
              onExecuteTarget(selected ? "" : player.id);
              onExecuteSurvives(false);
            }}
          >
            {selected ? t("ui.clearExecution") : t("ui.selectForExecution")}
          </button>
        ) : null}
        {role ? <TableRuleButton ports={ports} role={role} /> : null}
        <TableRoleCardDialog ports={ports} role={role} act="player-role" />
      </div>
      {canExile ? (
        <TravellerExileControls
          state={state}
          ports={ports}
          controller={controller}
          playerId={player.id}
          onResult={onResult}
          onClose={onClose}
        />
      ) : null}
    </section>
  );
}

export interface CorrectionFormProps {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  initial: CorrectionDraft;
  onClose(): void;
  onResult(result: TableRunResult): void;
}

export function TableCorrectionForm({
  state,
  ports,
  controller,
  initial,
  onClose,
  onResult,
}: CorrectionFormProps) {
  const t = ports.strings.t;
  const players = orderedPlayers(state);
  const [current, setCurrent] = useState(initial);
  const [failure, setFailure] = useState("");
  const selected = playerById(state, current.playerId);
  const kinds = correctionKinds(selected);

  const update = (patch: Partial<CorrectionDraft>) => {
    setFailure("");
    setCurrent({ ...current, ...patch });
  };

  const stillCurrent = () => {
    if (current.context === correctionContext(ports.game.getSnapshot().state)) return true;
    onClose();

    return false;
  };

  const apply = () => {
    if (!stillCurrent()) return;
    const change = correctionChangeFromDraft(current);

    if (!change) {
      setFailure(t("correctionReason"));

      return;
    }

    const result = controller.run({ type: "manualCorrection", payload: { change } });

    onResult(result);

    if (result.status === "allowed") onClose();
    else setFailure(rejectionText(rejectionOf(result), t));
  };

  const recover = () => {
    if (!stillCurrent()) return;

    const result = controller.run({
      type: "recoverClaim",
      payload: { playerId: current.playerId, reason: current.reason },
    });

    onResult(result);

    if (result.status === "allowed") onClose();
    else setFailure(rejectionText(rejectionOf(result), t));
  };

  const effects: NonNullable<GameState["effects"]> = [];

  for (const effect of state.effects || []) {
    if (effect.active === false) continue;

    if (
      effect.targetId === current.playerId ||
      (current.playerId === "" && effect.targetId == null)
    )
      effects.push(effect);
  }

  const scriptRoles = state.script?.roles ?? [];
  const twins = current.kind === "twin" ? twinCandidates(state, current.playerId) : [];

  return (
    <section
      className="pt-table-podium pt-day-dialog"
      role="dialog"
      aria-modal="true"
      aria-label={t("correction")}
      data-table-correction=""
    >
      <div className="pt-table-section-head">
        <h2 className="pt-dict-subtitle">{t("correction")}</h2>
        <button
          className={buttonClassName("ghost")}
          type="button"
          data-act="close-correction"
          onClick={onClose}
        >
          {t("close")}
        </button>
      </div>
      <p className="pt-help">{t("correctionHint")}</p>
      <label className="pt-field">
        <span className="pt-field__label">{t("ui.correctPlayer")}</span>
        <select
          className="pt-field__control"
          data-correct="player"
          value={current.playerId}
          onChange={(event) => {
            const nextId = event.target.value;
            const nextPlayer = playerById(state, nextId);

            const kind =
              current.kind === "twin" && nextPlayer?.roleId !== "eviltwin" ? "alive" : current.kind;

            update({
              playerId: nextId,
              kind,
              value: defaultCorrectionValue(kind, nextPlayer),
            });
          }}
        >
          {players.map((player) => (
            <option key={player.id} value={player.id}>
              {player.seat} · {displayName(player, t)}
            </option>
          ))}
        </select>
      </label>
      <label className="pt-field">
        <span className="pt-field__label">{t("ui.correctAction")}</span>
        <select
          className="pt-field__control"
          data-correct="kind"
          value={current.kind}
          onChange={(event) => {
            const kind = event.target.value;

            update({ kind, value: defaultCorrectionValue(kind, selected) });
          }}
        >
          {kinds.map((kind) => (
            <option key={kind} value={kind}>
              {kind === "alive"
                ? `${t("markDead")} / ${t("revive")}`
                : kind === "role"
                  ? t("role")
                  : kind === "twin"
                    ? t("twinPartner")
                    : kind === "reminder"
                      ? t("addReminder")
                      : kind === "shown"
                        ? t("correctShownRole")
                        : kind === "effect"
                          ? t("correctEffect")
                          : t("rollback")}
            </option>
          ))}
        </select>
      </label>
      {current.kind === "alive" ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("ui.correctStatus")}</span>
          <select
            className="pt-field__control"
            data-correct="alive-value"
            value={current.value}
            onChange={(event) => update({ value: event.target.value })}
          >
            <option value="dead">{t("markDead")}</option>
            <option value="alive">{t("revive")}</option>
          </select>
        </label>
      ) : null}
      {current.kind === "role" ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("role")}</span>
          <select
            className="pt-field__control"
            data-correct="role-value"
            value={current.value}
            onChange={(event) => update({ value: event.target.value })}
          >
            {scriptRoles.map((id) => (
              <option key={id} value={id}>
                {roleNameOf(id, ports.roles.byId)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {current.kind === "twin" ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("twinPartner")}</span>
          <select
            className="pt-field__control"
            data-correct="twin-value"
            value={current.value}
            onChange={(event) => update({ value: event.target.value })}
          >
            <option value="">—</option>
            {twins.map((player) => (
              <option key={player.id} value={player.id}>
                {player.seat} · {displayName(player, t)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {current.kind === "shown" ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("correctShownRole")}</span>
          <select
            className="pt-field__control"
            data-correct="shown"
            value={current.value}
            onChange={(event) => update({ value: event.target.value })}
          >
            <option value="">—</option>
            {scriptRoles.map((id) => (
              <option key={id} value={id}>
                {roleNameOf(id, ports.roles.byId)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {current.kind === "effect" ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("correctEffect")}</span>
          <select
            className="pt-field__control"
            data-correct="effect"
            value={current.value}
            onChange={(event) => update({ value: event.target.value })}
          >
            <option value="">—</option>
            {effects.map((effect) => (
              <option key={effect.id} value={effect.id}>
                {effect.sourceId ? displayName(playerById(state, effect.sourceId), t) + " → " : ""}
                {effect.targetId ? displayName(playerById(state, effect.targetId), t) : "—"}
                {": "}
                {effect.kind}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {current.kind === "reminder" ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("addReminder")}</span>
          <input
            className="pt-field__control"
            data-correct="reminder-value"
            maxLength={28}
            value={current.value}
            onChange={(event) => update({ value: event.target.value })}
          />
        </label>
      ) : null}
      <label className="pt-field">
        <span className="pt-field__label">{t("correctionReason")}</span>
        <input
          className="pt-field__control"
          data-correct="reason"
          maxLength={120}
          placeholder={t("correctionReason")}
          value={current.reason}
          onChange={(event) => update({ reason: event.target.value })}
        />
      </label>
      {current.kind === "clear-winner" ? <p className="pt-alert">{t("reviewHidden")}</p> : null}
      {failure ? (
        <p className="pt-alert" role="alert" data-correction-failure="">
          {failure}
        </p>
      ) : null}
      <div className="pt-podium-actions">
        <button
          className={buttonClassName("primary")}
          type="button"
          data-act="apply-correction"
          onClick={apply}
        >
          {t("apply")}
        </button>
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="recover-claim"
          disabled={!current.reason.trim()}
          onClick={recover}
        >
          {t("recoverClaim")}
        </button>
      </div>
      <p className="pt-help">{t("recoverClaimHint")}</p>
    </section>
  );
}

export interface RevealPickerProps {
  state: GameState;
  ports: ShellPorts;
  onShowReveal(reveal: PrivateReveal): void;
  onClose(): void;
}

export function TableRevealPicker({ state, ports, onShowReveal, onClose }: RevealPickerProps) {
  const t = ports.strings.t;
  const [placard, setPlacard] = useState<PlacardId | "">("");
  const [alignment, setAlignment] = useState<Alignment | "">("");
  const [roleIds, setRoleIds] = useState<string[]>([]);
  const [playerIds, setPlayerIds] = useState<string[]>([]);
  const [rolePick, setRolePick] = useState("");
  const [playerPick, setPlayerPick] = useState("");
  const [recipientId, setRecipientId] = useState("");

  const players = orderedPlayers(state);
  const roles = [...ports.roles.all()].sort((left, right) => left.name.localeCompare(right.name));
  const reveal = revealFromPicker({ placard, alignment, roleIds, playerIds, recipientId });

  return (
    <section
      className="pt-table-podium pt-day-dialog"
      role="dialog"
      aria-modal="true"
      aria-label={t("reveal.title")}
      data-reveal-picker=""
    >
      <div className="pt-table-section-head">
        <h2 className="pt-dict-subtitle">{t("reveal.title")}</h2>
        <button
          className={buttonClassName("ghost")}
          type="button"
          data-act="close-reveal-picker"
          onClick={onClose}
        >
          {t("close")}
        </button>
      </div>
      <label className="pt-field">
        <span className="pt-field__label">{t("reveal.placard")}</span>
        <select
          className="pt-field__control"
          data-reveal-placard=""
          value={placard}
          onChange={(event) => {
            // SAFETY: the placard select only renders PLACARDS options plus the empty value.
            setPlacard(event.target.value as PlacardId | "");
          }}
        >
          <option value="">—</option>
          {PLACARDS.map((id) => (
            <option key={id} value={id}>
              {t("reveal.placard." + id)}
            </option>
          ))}
        </select>
      </label>
      <label className="pt-field">
        <span className="pt-field__label">{t("reveal.alignment")}</span>
        <select
          className="pt-field__control"
          data-reveal-alignment=""
          value={alignment}
          onChange={(event) => {
            // SAFETY: the alignment select only offers "", "good" and "evil".
            setAlignment(event.target.value as Alignment | "");
          }}
        >
          <option value="">—</option>
          <option value="good">{t("good")}</option>
          <option value="evil">{t("evil")}</option>
        </select>
      </label>
      <div className="pt-day-add">
        <label className="pt-field">
          <span className="pt-field__label">{t("reveal.role")}</span>
          <select
            className="pt-field__control"
            data-reveal-role=""
            value={rolePick}
            onChange={(event) => setRolePick(event.target.value)}
          >
            <option value="">—</option>
            {roles.map((role) => (
              <option key={role.id} value={role.id}>
                {role.name}
              </option>
            ))}
          </select>
        </label>
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="reveal-add-role"
          disabled={!rolePick}
          onClick={() => {
            setRoleIds((previous) => [...previous, rolePick]);
            setRolePick("");
          }}
        >
          +
        </button>
      </div>
      {roleIds.length ? (
        <ul className="pt-day-parts">
          {roleIds.map((id, index) => (
            <li key={`${id}:${index}`} data-reveal-pick-role={id}>
              <span>{ports.roles.byId(id)?.name ?? id}</span>
              <button
                className={buttonClassName("ghost")}
                type="button"
                data-act="reveal-remove-role"
                aria-label={t("close")}
                onClick={() =>
                  setRoleIds((previous) => previous.filter((_, position) => position !== index))
                }
              >
                ×
              </button>
            </li>
          ))}
        </ul>
      ) : null}
      <div className="pt-day-add">
        <label className="pt-field">
          <span className="pt-field__label">{t("reveal.player")}</span>
          <select
            className="pt-field__control"
            data-reveal-player=""
            value={playerPick}
            onChange={(event) => setPlayerPick(event.target.value)}
          >
            <option value="">—</option>
            {players.map((player) => (
              <option key={player.id} value={player.id}>
                {player.seat} · {displayName(player, t)}
              </option>
            ))}
          </select>
        </label>
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="reveal-add-player"
          disabled={!playerPick}
          onClick={() => {
            setPlayerIds((previous) => [...previous, playerPick]);
            setPlayerPick("");
          }}
        >
          +
        </button>
      </div>
      {playerIds.length ? (
        <ul className="pt-day-parts">
          {playerIds.map((id, index) => {
            const player = playerById(state, id);

            return (
              <li key={`${id}:${index}`} data-reveal-pick-player={id}>
                <span>{player ? `${player.seat} · ${displayName(player, t)}` : id}</span>
                <button
                  className={buttonClassName("ghost")}
                  type="button"
                  data-act="reveal-remove-player"
                  aria-label={t("close")}
                  onClick={() =>
                    setPlayerIds((previous) => previous.filter((_, position) => position !== index))
                  }
                >
                  ×
                </button>
              </li>
            );
          })}
        </ul>
      ) : null}
      <label className="pt-field">
        <span className="pt-field__label">{t("reveal.recipient")}</span>
        <select
          className="pt-field__control"
          data-reveal-recipient=""
          value={recipientId}
          onChange={(event) => setRecipientId(event.target.value)}
        >
          <option value="">—</option>
          {players.map((player) => (
            <option key={player.id} value={player.id}>
              {player.seat} · {displayName(player, t)}
            </option>
          ))}
        </select>
      </label>
      <div className="pt-podium-actions">
        <button
          className={buttonClassName("primary")}
          type="button"
          data-act="reveal-show"
          disabled={!reveal}
          onClick={() => {
            if (reveal) onShowReveal(reveal);
          }}
        >
          {t("reveal.show")}
        </button>
        {reveal ? null : <span className="pt-help">{t("reveal.empty")}</span>}
      </div>
    </section>
  );
}

export interface DayOverProps {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  onResult(result: TableRunResult): void;
  onOpenCorrection(): void;
  onExport(): void;
  onNewGame(): void;
}

export function TableDayOver({
  state,
  ports,
  controller,
  onResult,
  onOpenCorrection,
  onExport,
  onNewGame,
}: DayOverProps) {
  const t = ports.strings.t;
  const winner = state.winner;

  return (
    <section
      className="pt-table-podium pt-podium pt-day-over"
      data-partitura-table-over=""
      data-day-over=""
    >
      <header className="pt-podium-head" data-table-podium-head="">
        <span className="pt-podium-eyebrow pt-kicker">{t("partitura.tableOverKicker")}</span>
      </header>
      <div className="pt-podium-title-row">
        <div className="pt-podium-copy">
          <h2 className="pt-podium-title" tabIndex={-1}>
            {winner ? t(winner.team === "good" ? "winnerGood" : "winnerEvil") : t("gameOver")}
          </h2>
        </div>
      </div>
      <div className="pt-outcome" data-table-over-outcome="">
        <b className="pt-outcome-title">
          {winner ? t(winner.team === "good" ? "winnerGood" : "winnerEvil") : t("gameOver")}
        </b>
        <p className="pt-outcome-text" data-win-reason={winner?.reason ?? ""}>
          {winner ? t(winReasonKey(state, winner)) : ""}
        </p>
      </div>
      <div className="pt-podium-actions">
        {!state.reviewOpen ? (
          <button
            className={buttonClassName("primary")}
            type="button"
            data-act="review"
            onClick={() =>
              onResult(controller.run({ type: "setReviewOpen", payload: { open: true } }))
            }
          >
            {t("review")}
          </button>
        ) : (
          <button
            className={buttonClassName("secondary")}
            type="button"
            data-act="hide-review"
            onClick={() =>
              onResult(controller.run({ type: "setReviewOpen", payload: { open: false } }))
            }
          >
            {t("partitura.tableHideReview")}
          </button>
        )}
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="open-correction"
          onClick={onOpenCorrection}
        >
          {t("correction")}
        </button>
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="new-game"
          onClick={onNewGame}
        >
          {t("newGame")}
        </button>
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="export"
          onClick={onExport}
        >
          {t("export")}
        </button>
      </div>
      {!state.reviewOpen ? (
        <p className="pt-help">{t("reviewHidden")}</p>
      ) : (
        <div className="pt-over-review" data-table-over-review="">
          <h3 className="pt-podium-section-title">{t("partitura.tableReviewTitle")}</h3>
          <TableReviewTable state={state} ports={ports} />
          {state.corrections?.length ? (
            <section className="pt-over-corrections" data-table-corrections="">
              <h4 className="pt-podium-section-title">{t("partitura.tableCorrections")}</h4>
              <ul className="pt-outcome-list">
                {state.corrections
                  .slice()
                  .reverse()
                  .map((correction, index) => {
                    const player = correction.playerId
                      ? playerById(state, correction.playerId)
                      : null;

                    return (
                      <li key={correction.id ?? `${correction.at}-${index}`}>
                        <b>{player ? displayName(player, t) : "—"}</b>
                        {correction.reason ? ` · ${correction.reason}` : ""}
                      </li>
                    );
                  })}
              </ul>
            </section>
          ) : null}
          <TableGameLog state={state} ports={ports} grouped />
        </div>
      )}
    </section>
  );
}

export function TableReviewTable({ state, ports }: { state: GameState; ports: ShellPorts }) {
  const t = ports.strings.t;

  return (
    <div className="pt-table-wrap" data-table-review="">
      <table className="pt-table">
        <thead>
          <tr>
            {["#", t("player"), t("role"), t("shownRole"), t("team"), t("dead"), t("notes")].map(
              (head) => (
                <th key={head}>{head}</th>
              ),
            )}
          </tr>
        </thead>
        <tbody>
          {orderedPlayers(state).map((player) => {
            const role = player.roleId ? ports.roles.byId(player.roleId) : null;
            const shown = player.shownRoleId ? ports.roles.byId(player.shownRoleId) : null;

            return (
              <tr key={player.id} data-table-review-player={player.id}>
                <td>{player.seat}</td>
                <td>{displayName(player, t)}</td>
                <td>{role ? role.name : "—"}</td>
                <td>{shown ? shown.name : "—"}</td>
                <td>{role ? ports.strings.teamText(role.team) : "—"}</td>
                <td>
                  {player.alive
                    ? "—"
                    : player.deadAt
                      ? causeText(player.deadAt.cause || "", t)
                      : "—"}
                </td>
                <td>{(player.reminders || []).join(", ")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
