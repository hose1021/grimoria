import * as DialogPrimitive from "@radix-ui/react-dialog";
import { useEffect, useState, type ReactNode } from "react";
import type { DispatchResult } from "../../../core/commands/result.ts";
import { isExternalRecord } from "../../../core/model/external.ts";
import type { Alignment, GameState, Player, RoleId } from "../../../core/model/types.ts";
import { SCRIPT_FACTORIES, SCRIPT_IDS, isScriptKey } from "../../bag-model.ts";
import type { ShellPorts } from "../../ports.ts";
import { commandRejectionText } from "../../screens/setup-messages.ts";
import { Countdown } from "../../screens/table/countdown.tsx";
import { timerText } from "../../screens/table/helpers.ts";
import { useGame } from "../../store/use-game.ts";
import { Button } from "../components/index.ts";
import {
  applyDebugBluffs,
  applyDebugDayNumber,
  applyDebugDayStage,
  applyDebugDrunkMask,
  applyDebugFabled,
  applyDebugHerring,
  applyDebugInfo,
  applyDebugNightJump,
  applyDebugNightNumber,
  applyDebugNightStep,
  applyDebugNominationAdd,
  applyDebugNominationEdit,
  applyDebugNominationRemove,
  applyDebugPhase,
  applyDebugPlayer,
  applyDebugScript,
  applyDebugVoteCount,
  applyDebugWinner,
  applyDebugClearVotes,
  debugSnapshot,
  infoDebugDraft,
  parseAlignment,
  parseDebugPhase,
  playerDebugDraft,
  type DebugEffectKind,
  type DebugPhase,
  type InfoDebugDraft,
  type InfoRole,
  type PlayerDebugDraft,
} from "./debug-model.ts";

const PHASES: readonly DebugPhase[] = ["setup", "deal", "seat", "night", "day", "over"];
const INFO_ROLES = ["washerwoman", "librarian", "investigator"] as const;
const EFFECT_KINDS: readonly DebugEffectKind[] = ["poison", "drunk", "protected"];

const DEFAULT_PLAYER_DRAFT: PlayerDebugDraft = {
  name: "",
  seat: 1,
  roleId: null,
  alive: true,
  claimed: false,
  team: null,
  shownRoleId: null,
  registeredDead: false,
  voteToken: true,
  reminders: "",
  poisoned: false,
  drunk: false,
  protected: false,
};

function DebugField({ id, label, children }: { id: string; label: string; children: ReactNode }) {
  return (
    <label className="pt-field" htmlFor={id}>
      <span className="pt-field__label">{label}</span>
      {children}
    </label>
  );
}

function optionsForRoles(roles: readonly RoleId[], ports: ShellPorts): Array<[string, string]> {
  return roles.map((id) => [id, ports.roles.byId(id)?.name ?? id]);
}

function sortedUnique<T>(values: readonly T[]): T[] {
  return [...new Set(values)];
}

export interface DebugMenuProps {
  ports: ShellPorts;
  onDisable(): void;
}

export function DebugMenu({ ports, onDisable }: DebugMenuProps) {
  const snapshot = useGame(ports.game);
  const state = snapshot.state;
  const t = ports.strings.t;
  const [open, setOpen] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");

  const players = state.order
    .map((id) => state.players[id])
    .filter((player): player is Player => Boolean(player));

  const roleOptions = optionsForRoles(state.script.roles, ports);

  const roleLabel = (id: string | null | undefined): string =>
    id ? (ports.roles.byId(id)?.name ?? id) : t("none");

  const nameOf = (id: string): string => {
    const player = state.players[id];

    return player ? player.name || t("player") + " " + player.seat : "—";
  };

  const [scriptDraft, setScriptDraft] = useState(state.script.id);
  const [phaseDraft, setPhaseDraft] = useState<DebugPhase>(state.phase);
  const [nightDraft, setNightDraft] = useState(state.night.number);
  const [dayDraft, setDayDraft] = useState(state.day.number);
  const [dayOpen, setDayOpen] = useState(state.day.open);
  const [dayEnded, setDayEnded] = useState(state.day.ended);
  const [nomNominator, setNomNominator] = useState(state.order[0] ?? "");
  const [nomNominee, setNomNominee] = useState(state.order[1] ?? state.order[0] ?? "");
  const [nomEditId, setNomEditId] = useState(state.day.nominations[0]?.id ?? "");
  const [nomCount, setNomCount] = useState(state.day.nominations[0]?.count ?? 0);
  const [nomThreshold, setNomThreshold] = useState(state.day.nominations[0]?.threshold ?? 0);
  const [votePlayer, setVotePlayer] = useState(state.order[0] ?? "");
  const [voteCount, setVoteCount] = useState(0);
  const [executePlayer, setExecutePlayer] = useState(state.order[0] ?? "");
  const [selectedPlayerId, setSelectedPlayerId] = useState(state.order[0] ?? "");

  const [playerDraft, setPlayerDraft] = useState<PlayerDebugDraft>(
    () => playerDebugDraft(state, state.order[0] ?? "") ?? DEFAULT_PLAYER_DRAFT,
  );

  const [bluffDraft, setBluffDraft] = useState<string[]>(state.setup.bluffs);
  const [fabledDraft, setFabledDraft] = useState<string[]>(state.setup.fabled ?? []);
  const [herringDraft, setHerringDraft] = useState(state.setup.herringId ?? "");
  const [drunkMaskDraft, setDrunkMaskDraft] = useState(state.setup.drunkShownId ?? "");

  const [infoDrafts, setInfoDrafts] = useState<Record<string, InfoDebugDraft>>(() =>
    Object.fromEntries(INFO_ROLES.map((roleId) => [roleId, infoDebugDraft(state, roleId)])),
  );

  const [winnerTeam, setWinnerTeam] = useState<"" | Alignment>(
    state.winner ? state.winner.team : "",
  );

  const [winnerReason, setWinnerReason] = useState(state.winner?.reason ?? "");
  const [timerSeconds, setTimerSeconds] = useState(300);
  const [timerEnd, setTimerEnd] = useState<number | null>(null);
  const [timerRemaining, setTimerRemaining] = useState(0);
  const [resetCount, setResetCount] = useState(8);
  const [exportText, setExportText] = useState("");
  const [importText, setImportText] = useState("");

  const [snapshotText, setSnapshotText] = useState(() =>
    JSON.stringify(debugSnapshot(state), null, 2),
  );

  useEffect(() => {
    setScriptDraft(isScriptKey(state.script.id) ? state.script.id : "");
    setPhaseDraft(state.phase);
    setNightDraft(state.night.number);
    setDayDraft(state.day.number);
    setDayOpen(state.day.open);
    setDayEnded(state.day.ended);

    if (!state.order.includes(nomNominator)) setNomNominator(state.order[0] ?? "");

    if (!state.order.includes(nomNominee)) setNomNominee(state.order[1] ?? state.order[0] ?? "");

    if (!state.order.includes(votePlayer)) setVotePlayer(state.order[0] ?? "");

    if (!state.order.includes(executePlayer)) setExecutePlayer(state.order[0] ?? "");

    if (!state.order.includes(selectedPlayerId)) setSelectedPlayerId(state.order[0] ?? "");
    const nomination = state.day.nominations.find((entry) => entry.id === nomEditId);

    if (!nomination) {
      const first = state.day.nominations[0];

      setNomEditId(first?.id ?? "");
      setNomCount(first?.count ?? 0);
      setNomThreshold(first?.threshold ?? 0);
    } else {
      setNomCount(nomination.count);
      setNomThreshold(nomination.threshold);
    }

    setBluffDraft(state.setup.bluffs.slice());
    setFabledDraft((state.setup.fabled ?? []).slice());
    setHerringDraft(state.setup.herringId ?? "");
    setDrunkMaskDraft(state.setup.drunkShownId ?? "");
    setInfoDrafts(
      Object.fromEntries(INFO_ROLES.map((roleId) => [roleId, infoDebugDraft(state, roleId)])),
    );
    setWinnerTeam(state.winner ? state.winner.team : "");
    setWinnerReason(state.winner?.reason ?? "");
    setPlayerDraft(playerDebugDraft(state, selectedPlayerId) ?? DEFAULT_PLAYER_DRAFT);
  }, [snapshot.viewVersion, state.createdAt, selectedPlayerId]);

  const report = (result: DispatchResult, successKey = "partitura.debugApplied"): void => {
    if (result.status === "allowed") {
      setError("");
      setStatus(t(successKey));

      return;
    }

    setStatus("");
    setError(commandRejectionText(result) || result.reason || t("illegal"));
  };

  const applyCandidate = (next: GameState): void => {
    report(
      ports.commands.dispatch({ type: "debugState", payload: { state: debugSnapshot(next) } }),
    );
  };

  const applyScriptChoice = () => {
    if (!isScriptKey(scriptDraft)) return;
    const script = SCRIPT_FACTORIES[scriptDraft]();

    applyCandidate(applyDebugScript(state, script));
  };

  const applyPhaseChoice = () => applyCandidate(applyDebugPhase(state, phaseDraft));

  const setNightNumber = () => applyCandidate(applyDebugNightNumber(state, nightDraft));

  const jumpToStep = (index: number) => applyCandidate(applyDebugNightJump(state, index));

  const markStep = (index: number, action: "resolve" | "skip") =>
    applyCandidate(applyDebugNightStep(state, index, action));

  const setDayNumber = () => applyCandidate(applyDebugDayNumber(state, dayDraft));

  const setDayStage = () =>
    applyCandidate(applyDebugDayStage(state, { open: dayOpen, ended: dayEnded }));

  const addNomination = () => {
    if (!nomNominator || !nomNominee) return;
    applyCandidate(applyDebugNominationAdd(state, nomNominator, nomNominee));
  };

  const editNomination = () => {
    if (!nomEditId) return;
    applyCandidate(applyDebugNominationEdit(state, nomEditId, nomCount, nomThreshold));
  };

  const removeNomination = () => {
    if (!nomEditId) return;
    applyCandidate(applyDebugNominationRemove(state, nomEditId));
  };

  const setVote = () => {
    if (!votePlayer) return;
    applyCandidate(applyDebugVoteCount(state, votePlayer, voteCount));
  };

  const clearVotes = () => applyCandidate(applyDebugClearVotes(state));

  const executePlayerChoice = () => {
    if (!executePlayer) return;
    report(
      ports.commands.dispatch({
        type: "executeByDecision",
        payload: { playerId: executePlayer, options: { survives: false } },
      }),
    );
  };

  const applySelectedPlayer = () => {
    if (!selectedPlayerId) return;
    applyCandidate(applyDebugPlayer(state, selectedPlayerId, playerDraft));
  };

  const applyBluffs = () => applyCandidate(applyDebugBluffs(state, bluffDraft));

  const applyHerring = () => applyCandidate(applyDebugHerring(state, herringDraft || null));

  const applyDrunkMask = () => applyCandidate(applyDebugDrunkMask(state, drunkMaskDraft || null));

  const applyFabled = () => applyCandidate(applyDebugFabled(state, fabledDraft));

  const applyInfo = (roleId: InfoRole) =>
    applyCandidate(
      applyDebugInfo(
        state,
        roleId,
        infoDrafts[roleId] ?? { roleId: "", pair: ["", ""], zero: false },
      ),
    );

  const applyWinner = () =>
    applyCandidate(applyDebugWinner(state, winnerTeam === "" ? null : winnerTeam, winnerReason));

  const toggleReview = (checked: boolean) => {
    report(ports.commands.dispatch({ type: "setReviewOpen", payload: { open: checked } }));
  };

  const startTimer = () => {
    const baseMs =
      timerRemaining > 0 ? timerRemaining : Math.max(1, Math.trunc(timerSeconds) || 1) * 1000;

    setTimerRemaining(0);
    setTimerEnd(Date.now() + baseMs);
  };

  const pauseTimer = () => {
    if (timerEnd !== null) setTimerRemaining(Math.max(0, timerEnd - Date.now()));

    setTimerEnd(null);
  };

  const resetTimer = () => {
    setTimerEnd(null);
    setTimerRemaining(0);
  };

  const undo = () => {
    const outcome = ports.history.undo();

    if (outcome.ok) {
      setError("");
      setStatus(t("partitura.debugApplied"));
    } else {
      setStatus("");
      setError(outcome.error);
    }
  };

  const redo = () => {
    const outcome = ports.history.redo();

    if (outcome.ok) {
      setError("");
      setStatus(t("partitura.debugApplied"));
    } else {
      setStatus("");
      setError(outcome.error);
    }
  };

  const resetGame = () => {
    report(ports.commands.dispatch({ type: "newGame", payload: { count: resetCount } }));
  };

  const exportGame = () => {
    setExportText(ports.game.exportGame(ports.notes.read()));
    setError("");
    setStatus(t("partitura.debugApplied"));
  };

  const importGame = () => {
    report(ports.commands.dispatch({ type: "importGame", payload: { text: importText } }));
  };

  const applySnapshot = () => {
    let parsed: ExternalValue;

    try {
      parsed = JSON.parse(snapshotText);
    } catch {
      setStatus("");
      setError(t("partitura.debugSnapshotInvalid"));

      return;
    }

    if (!isExternalRecord(parsed)) {
      setStatus("");
      setError(t("partitura.debugSnapshotInvalid"));

      return;
    }

    report(ports.commands.dispatch({ type: "debugState", payload: { state: parsed } }));
  };

  const refreshSnapshot = () => {
    setSnapshotText(JSON.stringify(debugSnapshot(state), null, 2));
  };

  const fabledCatalog = sortedUnique([
    ...ports.roles
      .all()
      .filter((role) => role.team === "fabled")
      .map((role) => role.id),
    ...(state.setup.fabled ?? []),
  ]);

  const fabledOptions = optionsForRoles(fabledCatalog, ports);

  const activeNomination = state.day.nominations.find(
    (entry) => entry.id === state.day.activeNominationId,
  );

  const livingCount = players.filter((player) => player.alive).length;
  const threshold = Math.ceil(livingCount / 2);
  const currentStep = state.night.queue[state.night.currentIndex];

  const toggleValue = (list: string[], id: string, checked: boolean): string[] =>
    checked ? sortedUnique([...list, id]) : list.filter((entry) => entry !== id);

  return (
    <div className="pt-debug" data-partitura-debug="">
      <DialogPrimitive.Root open={open} onOpenChange={setOpen}>
        <DialogPrimitive.Trigger asChild>
          <button
            type="button"
            className="pt-btn pt-btn--secondary pt-debug-trigger"
            data-partitura-debug-open=""
          >
            {t("partitura.debugOpen")}
          </button>
        </DialogPrimitive.Trigger>
        <DialogPrimitive.Portal>
          <div data-ui="partitura">
            <DialogPrimitive.Overlay className="pt-dialog__overlay" />
            <DialogPrimitive.Content
              className="pt-dialog pt-debug-dialog"
              aria-modal="true"
              data-partitura-debug-dialog=""
            >
              <DialogPrimitive.Title className="pt-dialog__title">
                {t("partitura.debugTitle")}
              </DialogPrimitive.Title>
              <DialogPrimitive.Description className="pt-dialog__description">
                {t("partitura.debugDescription")}
              </DialogPrimitive.Description>

              <div className="pt-debug-body">
                <div className="pt-debug-status" data-debug-status="">
                  <span>
                    {t("partitura.debugPhase")}:{" "}
                    <b data-debug-current-phase={state.phase}>{state.phase}</b>
                  </span>
                  <span>
                    {t("partitura.debugNight")}: <b>{state.night.number}</b>
                  </span>
                  <span>
                    {t("partitura.debugDay")}: <b>{state.day.number}</b>
                  </span>
                  <span>
                    {t("partitura.debugQueue")}:{" "}
                    <b data-debug-current-step={currentStep?.key ?? ""}>
                      {state.night.currentIndex + 1}/{state.night.queue.length}
                    </b>
                  </span>
                  <span>
                    {t("partitura.debugWinner")}:{" "}
                    <b>{state.winner ? state.winner.team : t("none")}</b>
                  </span>
                  <span>
                    {t("partitura.debugStatus")}:{" "}
                    <b>{state.phase === "over" ? "over" : state.phase}</b>
                  </span>
                </div>
                {error ? (
                  <p className="pt-debug-error" role="alert" data-debug-error="">
                    {error}
                  </p>
                ) : null}
                {status && !error ? (
                  <p className="pt-debug-ok" role="status" data-debug-success="">
                    {status}
                  </p>
                ) : null}

                <section className="pt-debug-section" aria-labelledby="debug-script-title">
                  <h3 className="pt-debug-section-title" id="debug-script-title">
                    {t("partitura.debugScript")}
                  </h3>
                  <div className="pt-debug-row">
                    <DebugField id="debug-script" label={t("partitura.debugScript")}>
                      <select
                        id="debug-script"
                        className="pt-field__control"
                        data-debug-script=""
                        value={scriptDraft}
                        onChange={(event) => setScriptDraft(event.target.value)}
                      >
                        {SCRIPT_IDS.map((id) => (
                          <option key={id} value={id}>
                            {id}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <Button
                      variant="primary"
                      data-debug-script-apply=""
                      onClick={applyScriptChoice}
                    >
                      {t("apply")}
                    </Button>
                  </div>
                  <div className="pt-debug-row">
                    <DebugField id="debug-phase" label={t("partitura.debugPhase")}>
                      <select
                        id="debug-phase"
                        className="pt-field__control"
                        data-debug-phase=""
                        value={phaseDraft}
                        onChange={(event) => {
                          const next = parseDebugPhase(event.target.value);

                          if (next) setPhaseDraft(next);
                        }}
                      >
                        {PHASES.map((phase) => (
                          <option key={phase} value={phase}>
                            {phase}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <Button variant="primary" data-debug-phase-apply="" onClick={applyPhaseChoice}>
                      {t("apply")}
                    </Button>
                  </div>
                </section>

                <section className="pt-debug-section" aria-labelledby="debug-night-title">
                  <h3 className="pt-debug-section-title" id="debug-night-title">
                    {t("partitura.debugNight")}
                  </h3>
                  <div className="pt-debug-row">
                    <DebugField id="debug-night-number" label={t("partitura.debugNightNumber")}>
                      <input
                        id="debug-night-number"
                        className="pt-field__control"
                        type="number"
                        min={0}
                        data-debug-night-number=""
                        value={nightDraft}
                        onChange={(event) => setNightDraft(Number(event.target.value))}
                      />
                    </DebugField>
                    <Button
                      variant="secondary"
                      data-debug-night-number-apply=""
                      onClick={setNightNumber}
                    >
                      {t("apply")}
                    </Button>
                  </div>
                  {state.night.queue.length ? (
                    <div className="pt-debug-list">
                      {state.night.queue.map((step, index) => (
                        <div
                          key={step.key}
                          className="pt-debug-item"
                          data-debug-step={index}
                          data-step-key={step.key}
                          data-done={step.done ? "true" : "false"}
                        >
                          <b>
                            {index + 1}. {step.roleId ? roleLabel(step.roleId) : step.kind}
                          </b>
                          <span>{step.key}</span>
                          {index === state.night.currentIndex ? (
                            <span>{t("partitura.debugCurrentStep")}</span>
                          ) : null}
                          <Button
                            variant="secondary"
                            data-debug-step-jump={index}
                            onClick={() => jumpToStep(index)}
                          >
                            {t("partitura.debugJump")}
                          </Button>
                          <Button
                            variant="secondary"
                            data-debug-step-resolve={index}
                            onClick={() => markStep(index, "resolve")}
                          >
                            {t("partitura.debugResolve")}
                          </Button>
                          <Button
                            variant="ghost"
                            data-debug-step-skip={index}
                            onClick={() => markStep(index, "skip")}
                          >
                            {t("partitura.debugSkip")}
                          </Button>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="pt-field__hint">{t("partitura.debugNoSteps")}</p>
                  )}
                </section>

                <section className="pt-debug-section" aria-labelledby="debug-day-title">
                  <h3 className="pt-debug-section-title" id="debug-day-title">
                    {t("partitura.debugDay")}
                  </h3>
                  <div className="pt-debug-row">
                    <DebugField id="debug-day-number" label={t("partitura.debugDayNumber")}>
                      <input
                        id="debug-day-number"
                        className="pt-field__control"
                        type="number"
                        min={0}
                        data-debug-day-number=""
                        value={dayDraft}
                        onChange={(event) => setDayDraft(Number(event.target.value))}
                      />
                    </DebugField>
                    <Button
                      variant="secondary"
                      data-debug-day-number-apply=""
                      onClick={setDayNumber}
                    >
                      {t("apply")}
                    </Button>
                    <label className="pt-debug-check">
                      <input
                        type="checkbox"
                        data-debug-day-open=""
                        checked={dayOpen}
                        onChange={(event) => setDayOpen(event.target.checked)}
                      />
                      {t("partitura.debugDayOpen")}
                    </label>
                    <label className="pt-debug-check">
                      <input
                        type="checkbox"
                        data-debug-day-ended=""
                        checked={dayEnded}
                        onChange={(event) => setDayEnded(event.target.checked)}
                      />
                      {t("partitura.debugDayEnded")}
                    </label>
                    <Button variant="secondary" data-debug-day-stage-apply="" onClick={setDayStage}>
                      {t("apply")}
                    </Button>
                  </div>

                  <h4 className="pt-field__label">{t("partitura.debugNominations")}</h4>
                  <div className="pt-debug-row">
                    <DebugField id="debug-nom-nominator" label={t("partitura.debugNominator")}>
                      <select
                        id="debug-nom-nominator"
                        className="pt-field__control"
                        data-debug-nom-nominator=""
                        value={nomNominator}
                        onChange={(event) => setNomNominator(event.target.value)}
                      >
                        {players.map((player) => (
                          <option key={player.id} value={player.id}>
                            {nameOf(player.id)}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <DebugField id="debug-nom-nominee" label={t("partitura.debugNominee")}>
                      <select
                        id="debug-nom-nominee"
                        className="pt-field__control"
                        data-debug-nom-nominee=""
                        value={nomNominee}
                        onChange={(event) => setNomNominee(event.target.value)}
                      >
                        {players.map((player) => (
                          <option key={player.id} value={player.id}>
                            {nameOf(player.id)}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <Button variant="secondary" data-debug-nom-add="" onClick={addNomination}>
                      {t("partitura.debugAddNomination")}
                    </Button>
                  </div>
                  {state.day.nominations.length ? (
                    <div className="pt-debug-list">
                      {state.day.nominations.map((nomination) => (
                        <div
                          key={nomination.id}
                          className="pt-debug-item"
                          data-debug-nomination={nomination.id}
                        >
                          <b>
                            {nameOf(nomination.nominatorId)} → {nameOf(nomination.nomineeId)}
                          </b>
                          <span>
                            {nomination.id} · {nomination.count}/{nomination.threshold}
                            {nomination.id === state.day.activeNominationId
                              ? " · " + t("partitura.debugCurrentStep")
                              : ""}
                          </span>
                        </div>
                      ))}
                    </div>
                  ) : (
                    <p className="pt-field__hint">{t("partitura.debugNoNominations")}</p>
                  )}
                  <div className="pt-debug-row">
                    <DebugField id="debug-nom-edit" label={t("partitura.debugEditNomination")}>
                      <select
                        id="debug-nom-edit"
                        className="pt-field__control"
                        data-debug-nom-edit=""
                        value={nomEditId}
                        onChange={(event) => {
                          const id = event.target.value;
                          const nomination = state.day.nominations.find((entry) => entry.id === id);

                          setNomEditId(id);
                          setNomCount(nomination?.count ?? 0);
                          setNomThreshold(nomination?.threshold ?? 0);
                        }}
                      >
                        {state.day.nominations.map((nomination) => (
                          <option key={nomination.id} value={nomination.id}>
                            {nameOf(nomination.nominatorId)} → {nameOf(nomination.nomineeId)}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <DebugField id="debug-nom-count" label={t("partitura.debugNominationCount")}>
                      <input
                        id="debug-nom-count"
                        className="pt-field__control"
                        type="number"
                        min={0}
                        data-debug-nom-count=""
                        value={nomCount}
                        onChange={(event) => setNomCount(Number(event.target.value))}
                      />
                    </DebugField>
                    <DebugField
                      id="debug-nom-threshold"
                      label={t("partitura.debugNominationThreshold")}
                    >
                      <input
                        id="debug-nom-threshold"
                        className="pt-field__control"
                        type="number"
                        min={0}
                        data-debug-nom-threshold=""
                        value={nomThreshold}
                        onChange={(event) => setNomThreshold(Number(event.target.value))}
                      />
                    </DebugField>
                    <Button
                      variant="secondary"
                      data-debug-nom-edit-apply=""
                      onClick={editNomination}
                    >
                      {t("apply")}
                    </Button>
                    <Button variant="ghost" data-debug-nom-remove="" onClick={removeNomination}>
                      {t("partitura.debugRemoveNomination")}
                    </Button>
                  </div>

                  <h4 className="pt-field__label">{t("partitura.debugVotes")}</h4>
                  <div className="pt-debug-row">
                    <DebugField id="debug-vote-player" label={t("partitura.debugPlayer")}>
                      <select
                        id="debug-vote-player"
                        className="pt-field__control"
                        data-debug-vote-player=""
                        value={votePlayer}
                        onChange={(event) => setVotePlayer(event.target.value)}
                      >
                        {players.map((player) => (
                          <option key={player.id} value={player.id}>
                            {nameOf(player.id)}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <DebugField id="debug-vote-count" label={t("partitura.debugVoteCount")}>
                      <input
                        id="debug-vote-count"
                        className="pt-field__control"
                        type="number"
                        min={0}
                        max={state.order.length}
                        data-debug-vote-count=""
                        value={voteCount}
                        onChange={(event) => setVoteCount(Number(event.target.value))}
                      />
                    </DebugField>
                    <Button variant="secondary" data-debug-vote-apply="" onClick={setVote}>
                      {t("apply")}
                    </Button>
                    <Button variant="ghost" data-debug-vote-clear="" onClick={clearVotes}>
                      {t("partitura.debugClearVotes")}
                    </Button>
                  </div>
                  <div className="pt-debug-row">
                    <DebugField id="debug-execute-player" label={t("partitura.debugExecute")}>
                      <select
                        id="debug-execute-player"
                        className="pt-field__control"
                        data-debug-execute-player=""
                        value={executePlayer}
                        onChange={(event) => setExecutePlayer(event.target.value)}
                      >
                        {players.map((player) => (
                          <option key={player.id} value={player.id}>
                            {nameOf(player.id)}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <Button variant="danger" data-debug-execute="" onClick={executePlayerChoice}>
                      {t("partitura.debugExecute")}
                    </Button>
                  </div>
                  <p className="pt-field__hint">
                    {t("threshold")}: {threshold}
                    {activeNomination
                      ? " · " + t("partitura.debugCurrentStep") + ": " + activeNomination.id
                      : ""}
                  </p>
                </section>

                <section className="pt-debug-section" aria-labelledby="debug-players-title">
                  <h3 className="pt-debug-section-title" id="debug-players-title">
                    {t("partitura.debugPlayers")}
                  </h3>
                  <div className="pt-debug-row">
                    <DebugField id="debug-player-select" label={t("partitura.debugPlayer")}>
                      <select
                        id="debug-player-select"
                        className="pt-field__control"
                        data-debug-player-select=""
                        value={selectedPlayerId}
                        onChange={(event) => {
                          const id = event.target.value;

                          setSelectedPlayerId(id);
                          setPlayerDraft(playerDebugDraft(state, id) ?? DEFAULT_PLAYER_DRAFT);
                        }}
                      >
                        {players.map((player) => (
                          <option key={player.id} value={player.id}>
                            {player.seat}. {nameOf(player.id)} · {roleLabel(player.roleId)}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                  </div>
                  <div className="pt-debug-grid">
                    <DebugField id="debug-player-name" label={t("partitura.debugName")}>
                      <input
                        id="debug-player-name"
                        className="pt-field__control"
                        data-debug-player-name=""
                        value={playerDraft.name}
                        onChange={(event) =>
                          setPlayerDraft({ ...playerDraft, name: event.target.value })
                        }
                      />
                    </DebugField>
                    <DebugField id="debug-player-seat" label={t("partitura.debugSeat")}>
                      <input
                        id="debug-player-seat"
                        className="pt-field__control"
                        type="number"
                        min={1}
                        max={state.order.length}
                        data-debug-player-seat=""
                        value={playerDraft.seat}
                        onChange={(event) =>
                          setPlayerDraft({ ...playerDraft, seat: Number(event.target.value) })
                        }
                      />
                    </DebugField>
                    <DebugField id="debug-player-role" label={t("partitura.debugRole")}>
                      <select
                        id="debug-player-role"
                        className="pt-field__control"
                        data-debug-player-role=""
                        value={playerDraft.roleId ?? ""}
                        onChange={(event) =>
                          setPlayerDraft({
                            ...playerDraft,
                            roleId: event.target.value || null,
                          })
                        }
                      >
                        <option value="">{t("none")}</option>
                        {roleOptions.map(([id, name]) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <DebugField id="debug-player-team" label={t("partitura.debugTeam")}>
                      <select
                        id="debug-player-team"
                        className="pt-field__control"
                        data-debug-player-team=""
                        value={playerDraft.team ?? ""}
                        onChange={(event) =>
                          setPlayerDraft({
                            ...playerDraft,
                            team: parseAlignment(event.target.value),
                          })
                        }
                      >
                        <option value="">{t("none")}</option>
                        <option value="good">{t("good")}</option>
                        <option value="evil">{t("evil")}</option>
                      </select>
                    </DebugField>
                    <DebugField id="debug-player-shown" label={t("partitura.debugShownRole")}>
                      <select
                        id="debug-player-shown"
                        className="pt-field__control"
                        data-debug-player-shown=""
                        value={playerDraft.shownRoleId ?? ""}
                        onChange={(event) =>
                          setPlayerDraft({
                            ...playerDraft,
                            shownRoleId: event.target.value || null,
                          })
                        }
                      >
                        <option value="">{t("none")}</option>
                        {roleOptions.map(([id, name]) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <DebugField id="debug-player-reminders" label={t("partitura.debugReminders")}>
                      <input
                        id="debug-player-reminders"
                        className="pt-field__control"
                        data-debug-player-reminders=""
                        value={playerDraft.reminders}
                        onChange={(event) =>
                          setPlayerDraft({ ...playerDraft, reminders: event.target.value })
                        }
                      />
                    </DebugField>
                  </div>
                  <div className="pt-debug-row">
                    <label className="pt-debug-check">
                      <input
                        type="checkbox"
                        data-debug-player-alive=""
                        checked={playerDraft.alive}
                        onChange={(event) =>
                          setPlayerDraft({ ...playerDraft, alive: event.target.checked })
                        }
                      />
                      {t("partitura.debugAlive")}
                    </label>
                    <label className="pt-debug-check">
                      <input
                        type="checkbox"
                        data-debug-player-claimed=""
                        checked={playerDraft.claimed}
                        onChange={(event) =>
                          setPlayerDraft({ ...playerDraft, claimed: event.target.checked })
                        }
                      />
                      {t("partitura.debugClaimed")}
                    </label>
                    <label className="pt-debug-check">
                      <input
                        type="checkbox"
                        data-debug-player-registered-dead=""
                        checked={playerDraft.registeredDead}
                        onChange={(event) =>
                          setPlayerDraft({ ...playerDraft, registeredDead: event.target.checked })
                        }
                      />
                      {t("partitura.debugRegisteredDead")}
                    </label>
                    <label className="pt-debug-check">
                      <input
                        type="checkbox"
                        data-debug-player-vote-token=""
                        checked={playerDraft.voteToken}
                        onChange={(event) =>
                          setPlayerDraft({ ...playerDraft, voteToken: event.target.checked })
                        }
                      />
                      {t("partitura.debugVoteToken")}
                    </label>
                  </div>
                  <div className="pt-debug-row">
                    {EFFECT_KINDS.map((kind) => {
                      const checked =
                        kind === "poison"
                          ? playerDraft.poisoned
                          : kind === "drunk"
                            ? playerDraft.drunk
                            : playerDraft.protected;

                      const change = (next: boolean) => {
                        if (kind === "poison") setPlayerDraft({ ...playerDraft, poisoned: next });
                        else if (kind === "drunk") setPlayerDraft({ ...playerDraft, drunk: next });
                        else setPlayerDraft({ ...playerDraft, protected: next });
                      };

                      const labelKey =
                        kind === "poison"
                          ? "partitura.debugPoisoned"
                          : kind === "drunk"
                            ? "partitura.debugDrunk"
                            : "partitura.debugProtected";

                      return (
                        <label key={kind} className="pt-debug-check">
                          <input
                            type="checkbox"
                            data-debug-player-effect={kind}
                            checked={checked}
                            onChange={(event) => change(event.target.checked)}
                          />
                          {t(labelKey)}
                        </label>
                      );
                    })}
                    <Button
                      variant="primary"
                      data-debug-player-apply=""
                      onClick={applySelectedPlayer}
                    >
                      {t("partitura.debugApplyPlayer")}
                    </Button>
                  </div>
                </section>

                <section className="pt-debug-section" aria-labelledby="debug-secrets-title">
                  <h3 className="pt-debug-section-title" id="debug-secrets-title">
                    {t("partitura.debugSecrets")}
                  </h3>
                  <h4 className="pt-field__label">{t("partitura.debugBluffs")}</h4>
                  <div className="pt-debug-token-grid">
                    {roleOptions.map(([id, name]) => (
                      <label key={id} className="pt-debug-check">
                        <input
                          type="checkbox"
                          data-debug-bluff={id}
                          checked={bluffDraft.includes(id)}
                          onChange={(event) =>
                            setBluffDraft(toggleValue(bluffDraft, id, event.target.checked))
                          }
                        />
                        {name}
                      </label>
                    ))}
                  </div>
                  <div className="pt-debug-row">
                    <Button variant="secondary" data-debug-bluffs-apply="" onClick={applyBluffs}>
                      {t("apply")}
                    </Button>
                  </div>
                  <div className="pt-debug-row">
                    <DebugField id="debug-herring" label={t("partitura.debugHerring")}>
                      <select
                        id="debug-herring"
                        className="pt-field__control"
                        data-debug-herring=""
                        value={herringDraft}
                        onChange={(event) => setHerringDraft(event.target.value)}
                      >
                        <option value="">{t("none")}</option>
                        {players.map((player) => (
                          <option key={player.id} value={player.id}>
                            {nameOf(player.id)}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <Button variant="secondary" data-debug-herring-apply="" onClick={applyHerring}>
                      {t("apply")}
                    </Button>
                    <DebugField id="debug-drunk-mask" label={t("partitura.debugDrunkMask")}>
                      <select
                        id="debug-drunk-mask"
                        className="pt-field__control"
                        data-debug-drunk-mask=""
                        value={drunkMaskDraft}
                        onChange={(event) => setDrunkMaskDraft(event.target.value)}
                      >
                        <option value="">{t("none")}</option>
                        {roleOptions.map(([id, name]) => (
                          <option key={id} value={id}>
                            {name}
                          </option>
                        ))}
                      </select>
                    </DebugField>
                    <Button
                      variant="secondary"
                      data-debug-drunk-mask-apply=""
                      onClick={applyDrunkMask}
                    >
                      {t("apply")}
                    </Button>
                  </div>
                  <h4 className="pt-field__label">{t("partitura.debugFabled")}</h4>
                  <div className="pt-debug-token-grid">
                    {fabledOptions.map(([id, name]) => (
                      <label key={id} className="pt-debug-check">
                        <input
                          type="checkbox"
                          data-debug-fabled={id}
                          checked={fabledDraft.includes(id)}
                          onChange={(event) =>
                            setFabledDraft(toggleValue(fabledDraft, id, event.target.checked))
                          }
                        />
                        {name}
                      </label>
                    ))}
                  </div>
                  <div className="pt-debug-row">
                    <Button variant="secondary" data-debug-fabled-apply="" onClick={applyFabled}>
                      {t("apply")}
                    </Button>
                  </div>

                  <h4 className="pt-field__label">{t("partitura.debugInfo")}</h4>
                  {INFO_ROLES.map((roleId) => {
                    const draft = infoDrafts[roleId] ?? infoDebugDraft(state, roleId);

                    return (
                      <div key={roleId} className="pt-debug-grid" data-debug-info={roleId}>
                        <h5 className="pt-field__label" id={`debug-info-${roleId}`}>
                          {roleLabel(roleId)}
                        </h5>
                        <DebugField
                          id={`debug-info-role-${roleId}`}
                          label={t("partitura.debugInfoRole")}
                        >
                          <select
                            id={`debug-info-role-${roleId}`}
                            className="pt-field__control"
                            data-debug-info-role={roleId}
                            value={draft.roleId}
                            onChange={(event) =>
                              setInfoDrafts({
                                ...infoDrafts,
                                [roleId]: { ...draft, roleId: event.target.value },
                              })
                            }
                          >
                            <option value="">{t("none")}</option>
                            {roleOptions.map(([id, name]) => (
                              <option key={id} value={id}>
                                {name}
                              </option>
                            ))}
                          </select>
                        </DebugField>
                        <DebugField
                          id={`debug-info-pair0-${roleId}`}
                          label={t("partitura.debugInfoPair") + " 1"}
                        >
                          <select
                            id={`debug-info-pair0-${roleId}`}
                            className="pt-field__control"
                            data-debug-info-pair0={roleId}
                            value={draft.pair[0]}
                            onChange={(event) =>
                              setInfoDrafts({
                                ...infoDrafts,
                                [roleId]: { ...draft, pair: [event.target.value, draft.pair[1]] },
                              })
                            }
                          >
                            <option value="">{t("none")}</option>
                            {players.map((player) => (
                              <option key={player.id} value={player.id}>
                                {nameOf(player.id)}
                              </option>
                            ))}
                          </select>
                        </DebugField>
                        <DebugField
                          id={`debug-info-pair1-${roleId}`}
                          label={t("partitura.debugInfoPair") + " 2"}
                        >
                          <select
                            id={`debug-info-pair1-${roleId}`}
                            className="pt-field__control"
                            data-debug-info-pair1={roleId}
                            value={draft.pair[1]}
                            onChange={(event) =>
                              setInfoDrafts({
                                ...infoDrafts,
                                [roleId]: { ...draft, pair: [draft.pair[0], event.target.value] },
                              })
                            }
                          >
                            <option value="">{t("none")}</option>
                            {players.map((player) => (
                              <option key={player.id} value={player.id}>
                                {nameOf(player.id)}
                              </option>
                            ))}
                          </select>
                        </DebugField>
                        <label className="pt-debug-check">
                          <input
                            type="checkbox"
                            data-debug-info-zero={roleId}
                            checked={draft.zero}
                            onChange={(event) =>
                              setInfoDrafts({
                                ...infoDrafts,
                                [roleId]: { ...draft, zero: event.target.checked },
                              })
                            }
                          />
                          {t("partitura.debugInfoZero")}
                        </label>
                        <Button
                          variant="secondary"
                          data-debug-info-apply={roleId}
                          onClick={() => applyInfo(roleId)}
                        >
                          {t("apply")}
                        </Button>
                      </div>
                    );
                  })}
                </section>

                <section className="pt-debug-section" aria-labelledby="debug-outcome-title">
                  <h3 className="pt-debug-section-title" id="debug-outcome-title">
                    {t("partitura.debugOutcome")}
                  </h3>
                  <div className="pt-debug-row">
                    <DebugField id="debug-winner-team" label={t("partitura.debugWinnerTeam")}>
                      <select
                        id="debug-winner-team"
                        className="pt-field__control"
                        data-debug-winner-team=""
                        value={winnerTeam}
                        onChange={(event) =>
                          setWinnerTeam(parseAlignment(event.target.value) ?? "")
                        }
                      >
                        <option value="">{t("partitura.debugWinnerNone")}</option>
                        <option value="good">{t("partitura.debugWinnerGood")}</option>
                        <option value="evil">{t("partitura.debugWinnerEvil")}</option>
                      </select>
                    </DebugField>
                    <DebugField id="debug-winner-reason" label={t("partitura.debugReason")}>
                      <input
                        id="debug-winner-reason"
                        className="pt-field__control"
                        data-debug-winner-reason=""
                        value={winnerReason}
                        onChange={(event) => setWinnerReason(event.target.value)}
                      />
                    </DebugField>
                    <Button variant="secondary" data-debug-winner-apply="" onClick={applyWinner}>
                      {t("apply")}
                    </Button>
                    <label className="pt-debug-check">
                      <input
                        type="checkbox"
                        data-debug-review=""
                        checked={state.reviewOpen}
                        onChange={(event) => toggleReview(event.target.checked)}
                      />
                      {t("partitura.debugReviewOpen")}
                    </label>
                  </div>
                </section>

                <section className="pt-debug-section" aria-labelledby="debug-timer-title">
                  <h3 className="pt-debug-section-title" id="debug-timer-title">
                    {t("partitura.debugTimer")}
                  </h3>
                  <div className="pt-debug-row">
                    <DebugField id="debug-timer-seconds" label={t("partitura.debugTimerSeconds")}>
                      <input
                        id="debug-timer-seconds"
                        className="pt-field__control"
                        type="number"
                        min={1}
                        data-debug-timer-seconds=""
                        value={timerSeconds}
                        onChange={(event) => setTimerSeconds(Number(event.target.value))}
                      />
                    </DebugField>
                    <Button variant="secondary" data-debug-timer-start="" onClick={startTimer}>
                      {t("startTimer")}
                    </Button>
                    <Button variant="secondary" data-debug-timer-pause="" onClick={pauseTimer}>
                      {t("pauseTimer")}
                    </Button>
                    <Button variant="ghost" data-debug-timer-reset="" onClick={resetTimer}>
                      {t("resetTimer")}
                    </Button>
                    <span className="pt-debug-timer" data-debug-timer="">
                      {timerEnd !== null ? (
                        <Countdown end={timerEnd} />
                      ) : timerRemaining > 0 ? (
                        timerText(Date.now() + timerRemaining, Date.now())
                      ) : (
                        "—"
                      )}
                    </span>
                  </div>
                </section>

                <section className="pt-debug-section" aria-labelledby="debug-history-title">
                  <h3 className="pt-debug-section-title" id="debug-history-title">
                    {t("partitura.debugHistory")}
                  </h3>
                  <div className="pt-debug-row">
                    <Button variant="secondary" data-debug-undo="" onClick={undo}>
                      {t("undo")}
                    </Button>
                    <Button variant="secondary" data-debug-redo="" onClick={redo}>
                      {t("redo")}
                    </Button>
                    <DebugField id="debug-reset-count" label={t("partitura.debugResetCount")}>
                      <input
                        id="debug-reset-count"
                        className="pt-field__control"
                        type="number"
                        min={5}
                        max={15}
                        data-debug-reset-count=""
                        value={resetCount}
                        onChange={(event) => setResetCount(Number(event.target.value))}
                      />
                    </DebugField>
                    <Button variant="secondary" data-debug-reset="" onClick={resetGame}>
                      {t("newGame")}
                    </Button>
                  </div>
                  <div className="pt-debug-row">
                    <Button variant="secondary" data-debug-export="" onClick={exportGame}>
                      {t("partitura.debugExport")}
                    </Button>
                  </div>
                  <textarea
                    className="pt-field__control pt-debug-json"
                    data-debug-export-text=""
                    readOnly
                    value={exportText}
                    aria-label={t("partitura.debugExport")}
                  />
                  <DebugField id="debug-import-text" label={t("partitura.debugImportText")}>
                    <textarea
                      id="debug-import-text"
                      className="pt-field__control pt-debug-json"
                      data-debug-import-text=""
                      value={importText}
                      onChange={(event) => setImportText(event.target.value)}
                    />
                  </DebugField>
                  <div className="pt-debug-row">
                    <Button variant="secondary" data-debug-import="" onClick={importGame}>
                      {t("partitura.debugImport")}
                    </Button>
                  </div>
                  <DebugField id="debug-snapshot-text" label={t("partitura.debugSnapshot")}>
                    <textarea
                      id="debug-snapshot-text"
                      className="pt-field__control pt-debug-json"
                      data-debug-snapshot-text=""
                      value={snapshotText}
                      onChange={(event) => setSnapshotText(event.target.value)}
                    />
                  </DebugField>
                  <div className="pt-debug-row">
                    <Button variant="primary" data-debug-snapshot-apply="" onClick={applySnapshot}>
                      {t("partitura.debugSnapshotApply")}
                    </Button>
                    <Button
                      variant="secondary"
                      data-debug-snapshot-refresh=""
                      onClick={refreshSnapshot}
                    >
                      {t("partitura.debugSnapshotRefresh")}
                    </Button>
                  </div>
                </section>
              </div>

              <div className="pt-dialog__actions">
                <Button variant="ghost" data-debug-disable="" onClick={onDisable}>
                  {t("partitura.debugDisable")}
                </Button>
                <DialogPrimitive.Close asChild>
                  <Button variant="secondary" data-debug-close="">
                    {t("partitura.debugClose")}
                  </Button>
                </DialogPrimitive.Close>
              </div>
            </DialogPrimitive.Content>
          </div>
        </DialogPrimitive.Portal>
      </DialogPrimitive.Root>
    </div>
  );
}
