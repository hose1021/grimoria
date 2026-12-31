// Partitura's night podium: the current step, legal targets and answers, the
// engine preview and the night-step controls. Every value comes from the
// production read models and the PR-10 controller.
import { isExternalRecord, isString } from "../../../../core/model/external.ts";
import { decodeRevolutionaryRegistration } from "../../../../core/model/revolutionary.ts";
import { isManualScript } from "../../../../core/model/rules.ts";
import { stepReveal } from "../../../../core/model/reveal.ts";
import { roleSupportEntries } from "../../../../core/model/support.ts";
import type { PrivateReveal } from "../../../../core/model/reveal.ts";
import type { GameState, NightStep, RoleId } from "../../../../core/model/types.ts";
import {
  resurrectChoices,
  requiresShabalothGrandmotherReturn,
  seatProjection,
  tableProjection,
} from "../../../../application/read-models/table.ts";
import type { PreviewOutcome, ShellPorts } from "../../../ports.ts";
import { phaseLabel } from "../../../navigation.ts";
import type { TableDrafts } from "../../../screens/table/drafts.ts";
import {
  applyGiven,
  blockerActionText,
  blockerText,
  canMarkStepDeaths,
  consequencesOf,
  displayName,
  givenLabelKey,
  hostOnlyAcquiredSetup,
  hostOnlyInformation,
  infoText,
  pitHagDemonAlignment,
  redirectChoiceValue,
  rejectionOf,
  rejectionText,
  roleNameOf,
  stepTitle,
  targetNames,
  guideForStep,
} from "../../../screens/table/helpers.ts";
import type { StepContext } from "../../../screens/table/step-context.ts";
import type { StorytellerChoice } from "../../../../core/commands/result.ts";
import { buttonClassName } from "../../components/classes.ts";
import type { ChoiceField, TableController, TableRunResult } from "./controller.ts";
import { TablePodiumHeader, type TablePodiumTool } from "./TableRoom.tsx";
import {
  applyChoiceOption,
  choiceOptionRaw,
  givenKindFor,
  givenOptionLabel,
  heirOptionsFrom,
  infoAnswerOptions,
  pairOptionText,
  pendingHeirOptions,
  runChooseDemonHeir,
  runCompleteNightStep,
  runEndNight,
  runPoNoOne,
  runShabalothGrandmotherReturn,
  runSkipStep,
  type NightRunState,
} from "./table-night.ts";

export interface NightPodiumProps {
  state: GameState;
  ports: ShellPorts;
  drafts: TableDrafts;
  controller: TableController;
  runState: NightRunState | null;
  context: StepContext | null;
  preview: PreviewOutcome | null;
  endPreview: PreviewOutcome | null;
  onResult(result: TableRunResult, stepKey: string | null): void;
  onOpenInfo(stepKey: string): void;
  onOpenGrimoire(stepKey: string): void;
  onShowReveal(reveal: PrivateReveal): void;
  onResetStep(draftKey: string): void;
  onChoiceApplied(): void;
  onOpenTool?: ((tool: TablePodiumTool) => void) | undefined;
}

export function TableChoicePrompt({
  choice,
  field,
  context,
  drafts,
  ports,
  state,
  onApplied,
}: {
  choice: StorytellerChoice["choice"];
  field: ChoiceField;
  context: StepContext;
  drafts: TableDrafts;
  ports: ShellPorts;
  state: GameState;
  onApplied(): void;
}) {
  const t = ports.strings.t;

  if (!field) return null;

  if (field === "setup") {
    return (
      <div className="pt-alert" data-table-choice-prompt="setup">
        <b className="pt-alert-title">{t("setupErrors")}</b>
        <p>{t("secretsIntro")}</p>
        <a className={buttonClassName("secondary")} href={ports.router.path("secrets")}>
          {t("secrets")}
        </a>
      </div>
    );
  }

  const options = choice.options || [];
  const infoKind = givenKindFor(context.info);

  const label =
    field === "redirectId"
      ? t("forced")
      : field === "targetDeath"
        ? t("ui.needDeathSource")
        : t(givenLabelKey(context.info));

  const choose = (option: Parameters<typeof applyChoiceOption>[3]) => {
    if (applyChoiceOption(drafts, context, field, option)) onApplied();
  };

  return (
    <div className="pt-choice" data-table-choice-prompt={field}>
      <span className="pt-choice-label">{label}</span>
      <div className="pt-target-grid">
        {options.map((option, index) => {
          const raw = choiceOptionRaw(option);

          const key =
            field === "redirectId"
              ? isExternalRecord(option) && isString(option.id)
                ? option.id
                : raw || String(index)
              : raw || String(index);

          let text = raw;

          if (field === "given") {
            if (infoKind === "pair") {
              text = pairOptionText(
                state,
                context.info.kind === "player-pair" ? "player-pair" : "role-pair",
                choiceOptionRaw(option),
                ports.roles.byId,
                t,
              );
            } else {
              text = givenOptionLabel(state, infoKind, option, ports.roles.byId, t);
            }
          } else if (field === "redirectId") {
            const id =
              isExternalRecord(option) && isString(option.id) ? option.id : choiceOptionRaw(option);

            const player = state.players[id];

            text = player ? `${player.seat} · ${displayName(player, t)}` : id;
          } else if (field === "targetDeath") {
            text = t(text === "attack" ? "ui.demonAttack" : "ui.pitHagDecision");
          }

          return (
            <button
              key={key}
              className="pt-target"
              type="button"
              data-table-choice={field}
              data-choice-option={key}
              aria-pressed={false}
              onClick={() => choose(option)}
            >
              {text}
            </button>
          );
        })}
        {field === "redirectId" ? (
          <button
            className="pt-target"
            type="button"
            data-table-choice="redirectId"
            data-choice-option="none"
            aria-pressed={false}
            onClick={() => choose("none")}
          >
            {t("ui.mayorDies")}
          </button>
        ) : null}
      </div>
    </div>
  );
}

function InfoAnswerControl({
  state,
  ports,
  drafts,
  step,
  context,
}: {
  state: GameState;
  ports: ShellPorts;
  drafts: TableDrafts;
  step: NightStep;
  context: StepContext;
}) {
  const t = ports.strings.t;
  const { info, given } = context;
  const draftKey = context.draftKey;

  if (!info.needsChoice) return null;

  if (info.kind === "note") {
    return (
      <label className="pt-field">
        <span className="pt-field__label">{t("falseInfo")}</span>
        <textarea
          className="pt-field__control"
          data-table-given={step.key}
          data-given-kind="note"
          defaultValue={given?.text ?? ""}
          placeholder={info.text || t("computed")}
          onChange={(event) => {
            const text = event.target.value.trim();

            if (!text) {
              drafts.dropGiven(draftKey);

              return;
            }

            drafts.putGiven(draftKey, { ...info, text, needsChoice: false });
          }}
        />
      </label>
    );
  }

  const kind = givenKindFor(info);
  const options = infoAnswerOptions(state, info);

  if (!options.length) return null;

  const rawOption = (value: string): string => value;
  const label = t(givenLabelKey(info));

  const optionLabel = (value: string): string => {
    if (kind === "pair") {
      return pairOptionText(
        state,
        info.kind === "player-pair" ? "player-pair" : "role-pair",
        value,
        ports.roles.byId,
        t,
      );
    }

    return givenOptionLabel(state, kind, rawOption(value), ports.roles.byId, t);
  };

  const select = (value: string, onChange: (raw: string) => void) => (
    <label className="pt-field">
      <span className="pt-field__label">{label}</span>
      <select
        className="pt-field__control"
        data-table-given={step.key}
        data-given-kind={kind}
        value=""
        onChange={(event) => onChange(event.target.value)}
      >
        <option value="">
          {kind === "pair"
            ? t("ui.choosePair")
            : `${t("computed")}: ${infoText(state, step, info, ports.roles.byId, t)}`}
        </option>
        {options.map((option) => {
          const value = choiceOptionRaw(option);

          return (
            <option key={value} value={value}>
              {optionLabel(value)}
            </option>
          );
        })}
      </select>
    </label>
  );

  if (info.kind !== "one-of-two") {
    return select("", (raw) => {
      if (!raw) {
        drafts.dropGiven(draftKey);

        return;
      }

      const next = applyGiven(info, raw, kind);

      if (next) drafts.putGiven(draftKey, next);
    });
  }

  const base = drafts.givens.get(draftKey) || info;

  const pair = Array.isArray(base.pair)
    ? base.pair.map(String)
    : Array.isArray(info.pair)
      ? info.pair.map(String)
      : ["", ""];

  const choosePlayer = (index: 0 | 1, id: string) => {
    const nextPair: [string, string] = [pair[0] ?? "", pair[1] ?? ""];

    nextPair[index] = id;
    drafts.putGiven(draftKey, { ...base, pair: nextPair, needsChoice: false });
  };

  return (
    <div className="pt-pair" data-table-one-of-two="">
      {select("", (raw) => {
        const next = applyGiven(base, raw, "role");

        if (next) drafts.putGiven(draftKey, next);
      })}
      <div className="pt-pair-grid">
        {[0, 1].map((index) => (
          <label key={index} className="pt-field">
            <span className="pt-field__label">{t(index === 0 ? "ui.player1" : "ui.player2")}</span>
            <select
              className="pt-field__control"
              data-player-pair={index}
              value={pair[index] ?? ""}
              onChange={(event) => choosePlayer(index === 0 ? 0 : 1, event.target.value)}
            >
              <option value="">{t("ui.choosePlayer")}</option>
              {state.order.map((id) => {
                const player = state.players[id];

                return player ? (
                  <option key={id} value={id}>
                    {`${displayName(player, t)} (${player.seat})`}
                  </option>
                ) : null;
              })}
            </select>
          </label>
        ))}
      </div>
    </div>
  );
}

function RegistrationControls({
  ports,
  drafts,
  step,
  context,
}: {
  ports: ShellPorts;
  drafts: TableDrafts;
  step: NightStep;
  context: StepContext;
}) {
  const t = ports.strings.t;
  const { draftKey, registrationChoices, registrations } = context;

  if (!registrationChoices.length) return null;

  const setReg = (playerId: string, value: string, checked: boolean) => {
    const next = { ...registrations };

    if (checked) next[playerId] = value;
    else delete next[playerId];
    drafts.putRegistrations(draftKey, next);
  };

  return (
    <div className="pt-registration" data-table-registration="">
      <span className="pt-field__label">{t("registration")}</span>
      {registrationChoices
        .filter(({ value }) => !value.startsWith("rev:"))
        .map(({ player, value }) => (
          <label key={player.id + ":" + value} className="pt-check">
            <input
              type="checkbox"
              data-table-reg={step.key}
              data-reg-player={player.id}
              data-reg-value={value}
              checked={registrations[player.id] === value}
              onChange={(event) => setReg(player.id, value, event.target.checked)}
            />
            <span>
              {step.roleId === "balloonist"
                ? t("ui.registerType", { type: t(value) })
                : t(
                    value === "good"
                      ? "ui.spyGood"
                      : value === "demon"
                        ? "recluseDemon"
                        : "recluseEvil",
                  )}{" "}
              — {displayName(player, t)}
            </span>
          </label>
        ))}
      {[
        ...new Set(
          registrationChoices
            .filter((choice) => choice.value.startsWith("rev:"))
            .map((choice) => choice.player.id),
        ),
      ].map((id) => {
        const items = registrationChoices.filter(
          (choice) => choice.player.id === id && choice.value.startsWith("rev:"),
        );

        const chosen = registrations[id]?.startsWith("rev:") ? registrations[id] : "";

        return (
          <label key={"rev-" + id} className="pt-field">
            <span className="pt-field__label">
              {t("revolutionaryRegistration")} — {displayName(items[0]!.player, t)}
            </span>
            <select
              className="pt-field__control"
              data-revolutionary-registration={id}
              value={chosen}
              onChange={(event) => {
                const next = Object.fromEntries(
                  Object.entries(registrations).filter(([, value]) => !value.startsWith("rev:")),
                );

                if (event.target.value) next[id] = event.target.value;
                drafts.putRegistrations(draftKey, next);
                drafts.dropGiven(draftKey);
              }}
            >
              <option value="">{t("revolutionaryNoRegistration")}</option>
              {items.map(({ value }) => {
                const rev = decodeRevolutionaryRegistration(value);

                return (
                  <option key={value} value={value}>
                    {[
                      rev?.roleId ? roleNameOf(rev.roleId, ports.roles.byId) : null,
                      rev?.alignment ? t(rev.alignment) : null,
                    ]
                      .filter(Boolean)
                      .join(" / ")}
                  </option>
                );
              })}
            </select>
          </label>
        );
      })}
    </div>
  );
}

function StepPreview({
  preview,
  selected,
  state,
  ports,
  deathsAreDefault,
}: {
  preview: PreviewOutcome | null;
  selected: string[];
  state: GameState;
  ports: ShellPorts;
  deathsAreDefault: boolean;
}) {
  const t = ports.strings.t;
  const lines = consequencesOf(preview, selected).slice(0, 4);
  const rejection = rejectionOf(preview);

  return (
    <div className="pt-outcome" data-table-outcome="">
      <span className="pt-field__label">{t("ui.consequences")}</span>
      {rejection ? (
        <p className="pt-alert" data-preview-reason="">
          {rejectionText(rejection, t)}
        </p>
      ) : null}
      {deathsAreDefault ? (
        <p className="pt-help" data-preview-default-deaths="">
          {t("ui.defaultDeaths")}
        </p>
      ) : null}
      {lines.length ? (
        <ul className="pt-outcome-list">
          {lines.map((line) => (
            <li key={line.kind} data-consequence={line.kind}>
              <b>{t("ui.consequence." + line.kind)}</b>
              {line.playerIds.length ? ": " + targetNames(line.playerIds, state, t) : ""}
            </li>
          ))}
        </ul>
      ) : rejection ? null : (
        <p className="pt-help">{t("ui.previewEmpty")}</p>
      )}
    </div>
  );
}

export function TableNightPodium({
  state,
  ports,
  drafts,
  controller,
  runState,
  context,
  preview,
  endPreview,
  onResult,
  onOpenInfo,
  onOpenGrimoire,
  onShowReveal,
  onResetStep,
  onChoiceApplied,
  onOpenTool,
}: NightPodiumProps) {
  const t = ports.strings.t;
  const projection = tableProjection(state);
  const queueStep = projection.pendingDemonChange ? null : projection.step;

  const queueIndex = queueStep
    ? state.night.queue.findIndex((entry) => entry.key === queueStep.key)
    : -1;

  const nodeEyebrow = `${t("night")} ${state.night.number}${
    queueStep ? ` · ${t("ui.step")} ${queueIndex + 1}/${state.night.queue.length}` : ""
  }`;

  const headerRole = queueStep?.roleId ? ports.roles.byId(queueStep.roleId) : null;

  const header = (
    <TablePodiumHeader
      eyebrow={nodeEyebrow}
      ports={ports}
      role={headerRole}
      step={queueStep ?? undefined}
      showQueue
      onOpenTool={onOpenTool}
    />
  );

  if (state.phase !== "night") {
    return (
      <section
        className="pt-table-podium"
        data-partitura-table-podium=""
        aria-label={t("partitura.tablePodium")}
      >
        {header}
        <h2 className="pt-dict-subtitle">{t("currentStep")}</h2>
        <p className="pt-help">{phaseLabel(t, state)}</p>
        <p className="pt-table-lead">{t("partitura.tableLead")}</p>
      </section>
    );
  }

  const heir = projection.pendingDemonChange;

  if (heir) {
    const options = pendingHeirOptions(heir);

    return (
      <section
        className="pt-table-podium"
        data-partitura-table-podium=""
        data-table-pending-heir=""
        aria-label={t("partitura.tablePodium")}
      >
        {header}
        <p className="pt-kicker">{t("pendingHeir")}</p>
        <h2 className="pt-dict-subtitle">{t("pendingHeirText")}</h2>
        <div className="pt-target-grid" data-table-heir={heir.key}>
          {options.map((option) => (
            <button
              key={option.id}
              className="pt-target"
              type="button"
              data-table-heir-option={option.id}
              aria-pressed={false}
              onClick={() =>
                onResult(runChooseDemonHeir(controller, heir.key, option.id), heir.key)
              }
            >
              {option.name}
              <small>{roleNameOf(option.roleId, ports.roles.byId)}</small>
            </button>
          ))}
        </div>
      </section>
    );
  }

  const step = projection.step;

  if (!step || !context) {
    return (
      <section
        className="pt-table-podium"
        data-partitura-table-podium=""
        data-table-all-done=""
        aria-label={t("partitura.tablePodium")}
      >
        {header}
        <p className="pt-kicker">
          {t("night")} {state.night.number}
        </p>
        <h2 className="pt-dict-subtitle">
          {state.night.queue.length ? t("ui.allDone") : t("noWake")}
        </h2>
        <p className="pt-help">
          {t("check")}: {projection.progress.done} / {projection.progress.total}.
        </p>
        <div className="pt-podium-actions">
          <button
            className={buttonClassName("primary")}
            type="button"
            data-act="end-night"
            onClick={() => onResult(runEndNight(controller, endPreview), null)}
          >
            {t("partitura.tableStartDay", { n: state.night.number })}
          </button>
        </div>
        {runState?.outcome.status === "allowed" && runState.outcome.followUp ? (
          <FollowUpButtons
            state={state}
            ports={ports}
            controller={controller}
            runState={runState}
            onResult={onResult}
          />
        ) : null}
      </section>
    );
  }

  const t0 = ports.strings.t;
  const role = step.roleId ? ports.roles.byId(step.roleId) : null;
  const roleSupport = step.roleId ? roleSupportEntries([step.roleId])[0] : undefined;
  const actor = step.actorId ? state.players[step.actorId] : null;
  const reveal = stepReveal(state, step);
  const guide = guideForStep(t0, ports.guidance.for, state, step);
  const falseBounty = step.roleId === "bountyhunter" && Boolean(context.info.falsifiedSuffix);
  const falsePlayer = falseBounty || Boolean(context.info.sameBalloonistType);
  const needsSetup = Boolean(context.info.missing);
  const info = context.info;
  const given = context.given;
  const selected = context.selected;
  const draftKey = context.draftKey;
  const blockers = context.blockers;
  const firstBlocker = blockers[0] ?? null;
  const poNoOne = step.targetMode === "po" && context.minTargets === 0;

  const alive = state.order.flatMap((id) => {
    const player = state.players[id];

    return player ? [player] : [];
  });

  const dead = alive.filter((player) => !player.alive);
  const resurrectId = context.payload.resurrectId ?? "";
  const needsGrandmotherReturn = requiresShabalothGrandmotherReturn(state, step, resurrectId);
  const chosenDeath = drafts.bmrResurrect.get(draftKey) || "";
  const deaths = context.payload.deathIds ?? [];
  const deathChoices = context.derived.deathChoices;
  const minDeaths = context.derived.minDeaths;
  const maxDeaths = context.derived.maxDeaths;

  const deathSeats = alive.filter(
    (player) => deathChoices === null || deathChoices.includes(player.id),
  );

  const canMarkDeaths = canMarkStepDeaths(
    state,
    step.roleId,
    drafts.bmrRoles.get(draftKey) || null,
    Boolean(step.canKill),
  );

  const pitHagTarget = context.selectedPlayer;
  const pitHagRole = context.payload.roleId;

  const pitHagPreview =
    step.roleId === "pithag" && pitHagTarget && pitHagRole
      ? (() => {
          const alignment = pitHagDemonAlignment(step.roleId, pitHagTarget, pitHagRole, () =>
            controller.preview({ type: "completeNightStep", payload: context.payload }),
          );

          return alignment
            ? t(alignment === "good" ? "ui.pitHagDemonGood" : "ui.pitHagDemonEvil", {
                name: displayName(pitHagTarget, t),
                role: roleNameOf(pitHagRole, ports.roles.byId),
              })
            : null;
        })()
      : null;

  const hasNextPending = state.night.queue.some(
    (entry) => !entry.done && !entry.skipped && entry.key !== step.key,
  );

  const actorProtected = Boolean(actor && seatProjection(state, actor.id).protected);

  return (
    <section
      className="pt-table-podium"
      data-partitura-table-podium=""
      data-table-step={step.key}
      data-table-target-bounds={`${context.minTargets}-${context.maxTargets}`}
      aria-label={t("partitura.tablePodium")}
    >
      {header}
      <div className="pt-podium-title-row">
        {role ? <img className="pt-podium-art" src={ports.roles.image(role)} alt="" /> : null}
        <div className="pt-podium-copy">
          <h2 className="pt-podium-title" tabIndex={-1} data-table-step-title="">
            {stepTitle(step, ports.roles.byId, t)}
          </h2>
          <p className="pt-help">
            {role ? ports.strings.teamText(role.team) : ""}
            {step.targetMode !== "none" ? ` · ${t("chooseTarget")}` : ""}
          </p>
        </div>
      </div>
      <div className="pt-podium-actor" data-table-actor-line="">
        {role ? (
          <span className={`pt-team-pill pt-team-pill--${role.team}`}>
            <span className="pt-team-dot" aria-hidden="true" />
            {roleNameOf(step.roleId ?? "", ports.roles.byId)}
          </span>
        ) : null}
        <span>
          {actor
            ? `${displayName(actor, t)} · ${t("seatNumber", { seat: actor.seat })}`
            : t("ui.activeRole")}
        </span>
        {roleSupport ? (
          <span className="pt-podium-support" data-role-support={roleSupport.roleId}>
            {t("roleSupport")}: {t("roleSupport." + roleSupport.status)}
          </span>
        ) : null}
        {context.derived.actorImpaired ? (
          <span className="pt-podium-warn">
            {actor?.roleId === "drunk" ? t("ui.drunk") : t("ui.poisoned")}
          </span>
        ) : null}
        {actorProtected ? <span className="pt-podium-good">{t("ui.protected")}</span> : null}
      </div>
      {info.sameBalloonistType ? (
        <p className="pt-alert" data-step-note="">
          {t("note.carousel.balloonistFalse")}
        </p>
      ) : (
        <p className="pt-podium-text" data-table-guidance="">
          {role?.ability || guide.host || t("partitura.tableLead")}
        </p>
      )}
      {info.textKey === "note.bmr.lunaticReportSuppressed" ? (
        <p className="pt-alert" data-lunatic-report-suppressed="">
          {t("note.bmr.lunaticReportSuppressed")}
        </p>
      ) : null}
      {step.deadTonight ? <p className="pt-alert">{t("ui.deadWake")}</p> : null}
      {context.derived.actorImpaired ? <p className="pt-alert">{t("ui.impaired")}</p> : null}
      {isManualScript(state.script) ? (
        <p className="pt-alert" data-manual-warning="">
          <b className="pt-alert-title">{t("manualOnlyTitle")}</b> {t("manualOnlyWarning")}
        </p>
      ) : null}
      {reveal ? (
        <div className="pt-podium-inline">
          <button
            className={buttonClassName("secondary")}
            type="button"
            data-act="show-step-reveal"
            onClick={() => onShowReveal(reveal)}
          >
            {t("reveal.show")}
          </button>
          <span className="pt-help">
            {displayName(reveal.recipientId ? state.players[reveal.recipientId] : null, t)}
          </span>
        </div>
      ) : null}

      <details
        className="pt-guide"
        open={drafts.guided}
        data-guide=""
        onToggle={(event) => {
          const open = event.currentTarget.open;

          drafts.setGuided(open);
          ports.prefs.write("pg.guided", String(open));
        }}
      >
        <summary>{t("guidedInstructions")}</summary>
        {roleSupport ? (
          <p className="pt-help" data-role-support={roleSupport.roleId}>
            <b>{t("roleSupport")}:</b> {t("roleSupport." + roleSupport.status)} —{" "}
            {t(roleSupport.detail)}
          </p>
        ) : null}
        <dl className="pt-guide-list">
          {(
            [
              [t("hostAction"), guide.host],
              [t("playerAction"), guide.player],
              [t("grimoireNote"), guide.grimoire],
              [t("publicLine"), guide.publicLine],
              [t("check"), guide.check],
            ] as const
          ).map(([label, text]) => (
            <div key={label}>
              <dt>{label}</dt>
              <dd>{text || "—"}</dd>
            </div>
          ))}
        </dl>
      </details>

      {step.targetMode !== "none" ? (
        <div className="pt-target-summary" data-table-chosen-target="">
          <div className="pt-target-head">
            <span className="pt-field__label">{t("ui.target")}</span>
            <span className="pt-target-count">
              {t("ui.targetChosen", { count: selected.length })}
            </span>
          </div>
          <p className="pt-target-names">{targetNames(selected, state, t) || "—"}</p>
          {context.deadImpTarget ? <p className="pt-help">{t("ui.deadTarget")}</p> : null}
        </div>
      ) : null}

      {context.targetsMayor ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("forced")}</span>
          <select
            className="pt-field__control"
            data-table-redirect={step.key}
            value={redirectChoiceValue(context.redirect)}
            onChange={(event) => {
              drafts.putRedirect(draftKey, event.target.value || null);
              drafts.putBmrPoison(draftKey, null);
            }}
          >
            <option value="" disabled>
              {t("ui.chooseRedirect")}
            </option>
            <option value="none">{t("ui.mayorDies")}</option>
            {state.order
              .filter((id) => id !== selected[0])
              .map((id) => state.players[id])
              .filter((player): player is NonNullable<typeof player> => Boolean(player))
              .map((player) => (
                <option key={player.id} value={player.id}>
                  {!player.alive
                    ? t("mayorRedirectDead", { name: displayName(player, t) })
                    : seatProjection(state, player.id).safeFromAttack
                      ? t("mayorRedirectProtected", { name: displayName(player, t) })
                      : t("mayorRedirectResult", { name: displayName(player, t) })}
                </option>
              ))}
          </select>
        </label>
      ) : null}

      <RegistrationControls ports={ports} drafts={drafts} step={step} context={context} />

      {step.roleId === "widow" &&
      selected.length &&
      !selected.includes(step.actorId ?? "") &&
      !context.derived.actorImpaired ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("widowKnow")}</span>
          <select
            className="pt-field__control"
            data-table-widow-know={step.key}
            value={drafts.widowKnow.get(draftKey) || ""}
            onChange={(event) => drafts.putWidowKnow(draftKey, event.target.value || null)}
          >
            <option value="" disabled>
              {t("ui.choosePlayer")}
            </option>
            {context.knowChoices.map((id) => {
              const player = state.players[id];

              return (
                <option key={id} value={id}>
                  {player ? displayName(player, t) : id}
                </option>
              );
            })}
          </select>
        </label>
      ) : null}

      {step.infoKind !== "none" || info.needsChoice ? (
        <div className="pt-info-panel">
          <span className="pt-field__label">{t("computed")}</span>
          <p className="pt-info-preview">
            {needsSetup
              ? t("ui.needsSecrets")
              : context.targetsIncomplete
                ? t("ui.targetFirst")
                : infoText(state, step, given || info, ports.roles.byId, t)}
          </p>
          {!context.targetsIncomplete ? (
            <InfoAnswerControl
              state={state}
              ports={ports}
              drafts={drafts}
              step={step}
              context={context}
            />
          ) : null}
          {given ? (
            <p className="pt-help">
              {t("given")}: {infoText(state, step, given, ports.roles.byId, t)}
            </p>
          ) : null}
          {!needsSetup &&
          !context.targetsIncomplete &&
          !hostOnlyInformation(info) &&
          !hostOnlyAcquiredSetup(step) ? (
            step.roleId === "spy" || step.roleId === "widow" ? (
              <div className="pt-podium-stack">
                <button
                  className={buttonClassName("secondary")}
                  type="button"
                  data-act="show-grimoire"
                  onClick={() => onOpenGrimoire(step.key)}
                >
                  {t("ui.showGrimoire")}
                </button>
                {context.derived.actorImpaired ? (
                  <p className="pt-alert" data-warning="spyFalseGrimoire">
                    {t(
                      step.roleId === "widow" ? "note.carousel.widowFailed" : "ui.spyFalseGrimoire",
                    )}
                  </p>
                ) : null}
              </div>
            ) : context.derived.actorImpaired && !falsePlayer ? (
              info.kind === "note" ? null : (
                <div className="pt-podium-stack" data-template="">
                  <label className="pt-field">
                    <span className="pt-field__label">{t("ui.template")}</span>
                    <textarea
                      className="pt-field__control"
                      data-table-info-template=""
                      value={given?.answerText ?? ""}
                      onChange={(event) => {
                        const text = event.target.value;
                        const base = drafts.givens.get(draftKey) || info;
                        const next = { ...base, needsChoice: false };

                        if (text.trim()) next.answerText = text;
                        else delete next.answerText;
                        drafts.putGiven(draftKey, next);
                      }}
                    />
                  </label>
                  <p className="pt-help">{t("ui.templateHint")}</p>
                  <button
                    className={buttonClassName("secondary")}
                    type="button"
                    data-act="show-template"
                    disabled={!given}
                    onClick={() => onOpenInfo(step.key)}
                  >
                    {t(given?.answerText?.trim() ? "ui.showTemplate" : "showCard")}
                  </button>
                </div>
              )
            ) : (
              <button
                className={buttonClassName("secondary")}
                type="button"
                data-act="show-info"
                disabled={Boolean((falsePlayer || info.needsChoice) && !given)}
                data-key={step.key}
                onClick={() => onOpenInfo(step.key)}
              >
                {t("showCard")}
              </button>
            )
          ) : null}
        </div>
      ) : null}

      {needsSetup ? (
        <div className="pt-alert">
          <b className="pt-alert-title">{t("setupErrors")}</b>
          <p>{t("secretsIntro")}</p>
          <a className={buttonClassName("secondary")} href={ports.router.path("secrets")}>
            {t("secrets")}
          </a>
        </div>
      ) : null}

      {step.bmr || step.sv ? (
        <div className="pt-podium-stack" data-bmr-outcome="">
          <span className="pt-field__label">{t("bmrOutcome")}</span>
          <p className="pt-help">{t(step.roleId === "pukka" ? "bmrPukkaAuto" : "bmrHostRuns")}</p>
          {context.derived.firstDeathReplacements.map(({ playerId, kind }) => (
            <p key={playerId} className="pt-alert" data-first-death-replacement={kind}>
              {targetNames([playerId], state, t)}:{" "}
              {t(kind === "fool" ? "ui.foolFirstDeath" : "ui.zombuulFirstDeath")}
            </p>
          ))}
        </div>
      ) : null}

      {Array.isArray(step.roleChoices) && step.roleChoices.length ? (
        <div className="pt-podium-stack" data-bmr-decision="role">
          <label className="pt-field">
            <span className="pt-field__label">{t("bmrRoleChoice")}</span>
            <select
              className="pt-field__control"
              data-table-bmr-role={step.key}
              data-bmr-role={step.key}
              value={drafts.bmrRoles.get(draftKey) || ""}
              onChange={(event) => drafts.putBmrRole(draftKey, event.target.value || null)}
            >
              <option value="">{t("ui.chooseRole")}</option>
              {step.roleChoices.map((id: RoleId) => (
                <option key={String(id)} value={String(id)}>
                  {roleNameOf(String(id), ports.roles.byId)}
                </option>
              ))}
            </select>
          </label>
          {pitHagPreview ? (
            <p className="pt-help" data-pithag-alignment-preview="" role="note">
              {pitHagPreview}
            </p>
          ) : null}
        </div>
      ) : null}

      {step.roleId === "tinker" ? (
        <div className="pt-podium-stack" data-bmr-decision="tinker">
          <span className="pt-field__label">{t("ui.tinkerDecision")}</span>
          <p className="pt-help">{t("ui.tinkerHint")}</p>
          <div className="pt-actions">
            <button
              className="pt-target"
              type="button"
              data-tinker-decision="die"
              aria-pressed={deaths.includes(String(step.actorId))}
              onClick={() =>
                drafts.putBmrDeaths(draftKey, step.actorId ? [String(step.actorId)] : [])
              }
            >
              {t("ui.tinkerDies")}
            </button>
            <button
              className="pt-target"
              type="button"
              data-tinker-decision="live"
              aria-pressed={deaths.length === 0}
              onClick={() => drafts.putBmrDeaths(draftKey, [])}
            >
              {t("ui.tinkerLives")}
            </button>
          </div>
        </div>
      ) : null}

      {canMarkDeaths &&
      step.roleId !== "tinker" &&
      (deathChoices === null || deathChoices.length > 0) ? (
        <div className="pt-podium-stack" data-bmr-decision="marking">
          <div className="pt-target-grid">
            {deathSeats.map((player) => (
              <button
                key={player.id}
                className="pt-target"
                type="button"
                aria-pressed={deaths.includes(player.id)}
                data-bmr-death={step.key}
                data-id={player.id}
                onClick={() => {
                  const list = deaths.slice();
                  const at = list.indexOf(player.id);

                  if (at === -1) {
                    if (list.length >= maxDeaths) return;
                    list.push(player.id);
                  } else {
                    if (list.length <= minDeaths) return;
                    list.splice(at, 1);
                  }

                  if (context.sourceTarget === player.id) {
                    drafts.dropTargetDeath(draftKey);
                    drafts.putBmrPoison(draftKey, null);
                  }

                  drafts.putBmrDeaths(draftKey, list);
                }}
              >
                <span>
                  {player.seat} · {displayName(player, t)}
                </span>
                <small>{roleNameOf(player.roleId, ports.roles.byId)}</small>
              </button>
            ))}
          </div>
          <p className="pt-help" data-bmr-deaths="">
            {t("bmrDeaths")}: {targetNames(deaths, state, t) || "—"}
            {context.deathsAreDefault ? (
              <span data-bmr-deaths-default=""> {t("ui.defaultDeaths")}</span>
            ) : null}
          </p>
        </div>
      ) : null}

      {step.canResurrect && dead.length ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("bmrResurrect")}</span>
          <select
            className="pt-field__control"
            data-table-resurrect={step.key}
            data-bmr-resurrect={step.key}
            value={chosenDeath}
            onChange={(event) => {
              drafts.putBmrResurrect(draftKey, event.target.value || null);

              if (step.roleId === "shabaloth") drafts.dropBmrDeaths(draftKey);
            }}
          >
            <option value="">{t("none")}</option>
            {resurrectChoices(state, step, selected).map((id) => {
              const player = state.players[id];

              return (
                <option key={id} value={id}>
                  {player ? displayName(player, t) : id} ·{" "}
                  {roleNameOf(player ? player.roleId : "", ports.roles.byId)}
                </option>
              );
            })}
          </select>
        </label>
      ) : null}

      {context.sourceTarget ? (
        <fieldset className="pt-fieldset" data-death-source-target={context.sourceTarget}>
          <legend>
            {t("ui.needDeathSource")}: {targetNames([context.sourceTarget], state, t)}
          </legend>
          <div className="pt-target-grid">
            {(["attack", "discretion"] as const).map((source) => {
              const active =
                drafts.targetDeaths.get(draftKey)?.playerId === context.sourceTarget &&
                drafts.targetDeaths.get(draftKey)?.source === source;

              return (
                <button
                  key={source}
                  className="pt-target"
                  type="button"
                  data-table-death-source={source}
                  aria-pressed={active}
                  onClick={() => {
                    if (active) return;
                    drafts.putTargetDeath(draftKey, {
                      playerId: context.sourceTarget ?? "",
                      source,
                    });
                    drafts.putBmrPoison(draftKey, null);
                  }}
                >
                  {t(source === "attack" ? "ui.demonAttack" : "ui.pitHagDecision")}
                </button>
              );
            })}
          </div>
        </fieldset>
      ) : null}

      {context.poisonChoices.length ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("bmrPoisonChoice")}</span>
          <select
            className="pt-field__control"
            data-table-bmr-poison={step.key}
            data-bmr-poison={step.key}
            value={context.payload.poisonId ?? ""}
            onChange={(event) => drafts.putBmrPoison(draftKey, event.target.value || null)}
          >
            <option value="" disabled>
              {t("ui.choosePlayer")}
            </option>
            {context.poisonChoices.map((id) => {
              const player = state.players[id];

              return (
                <option key={id} value={id}>
                  {player ? displayName(player, t) : id}
                </option>
              );
            })}
          </select>
        </label>
      ) : null}

      {(step.roleId === "sailor" || step.roleId === "innkeeper") && selected.length ? (
        <label className="pt-field">
          <span className="pt-field__label">{t("bmrDrunkChoice")}</span>
          <select
            className="pt-field__control"
            data-table-bmr-drunk={step.key}
            data-bmr-drunk={step.key}
            value={drafts.bmrDrunk.get(draftKey) || ""}
            onChange={(event) => drafts.putBmrDrunk(draftKey, event.target.value || null)}
          >
            <option value="" disabled>
              {t("ui.choosePlayer")}
            </option>
            {(step.roleId === "sailor" ? [step.actorId, ...selected] : selected)
              .filter((id): id is string => Boolean(id))
              .map((id) => {
                const player = state.players[id];

                return (
                  <option key={id} value={id}>
                    {player ? displayName(player, t) : id}
                  </option>
                );
              })}
          </select>
        </label>
      ) : null}

      {needsGrandmotherReturn ? (
        <button
          className={buttonClassName("secondary")}
          type="button"
          data-act="shabaloth-return-grandmother"
          onClick={() =>
            onResult(
              runShabalothGrandmotherReturn(
                controller,
                drafts,
                draftKey,
                step.key,
                chosenDeath || resurrectId,
              ),
              step.key,
            )
          }
        >
          {t("ui.returnGrandmother")}
        </button>
      ) : null}

      {step.roleId === "alhadikhia" && selected.length ? (
        <div className="pt-podium-stack" data-alhadikhia-choices="">
          <span className="pt-field__label">{t("alhadikhiaChoices")}</span>
          {selected.map((id) => {
            const player = state.players[id];
            const choice = context.liveChoices[id];

            const set = (live: boolean) =>
              drafts.putAlhadikhiaChoices(draftKey, { ...context.liveChoices, [id]: live });

            return (
              <div key={id} className="pt-choice-row">
                <span>{player ? displayName(player, t) : id}</span>
                <button
                  className="pt-target"
                  type="button"
                  data-alhadikhia-live={id}
                  aria-pressed={choice === true}
                  onClick={() => set(true)}
                >
                  {t("alhadikhiaLive")}
                </button>
                <button
                  className="pt-target"
                  type="button"
                  data-alhadikhia-die={id}
                  aria-pressed={choice === false}
                  onClick={() => set(false)}
                >
                  {t("alhadikhiaDie")}
                </button>
              </div>
            );
          })}
        </div>
      ) : null}

      {blockers.length ? (
        <ul className="pt-blockers" data-step-blockers="">
          {blockers.map((blocker) => (
            <li key={blocker} data-blocker-reason={blocker}>
              {blockerText(blocker, context.minTargets, t)}
            </li>
          ))}
        </ul>
      ) : null}

      <StepPreview
        preview={preview}
        selected={selected}
        state={state}
        ports={ports}
        deathsAreDefault={context.deathsAreDefault}
      />

      <div className="pt-podium-actions">
        {poNoOne ? (
          <button
            className={buttonClassName("secondary")}
            type="button"
            data-act="no-one"
            onClick={() => onResult(runPoNoOne(controller, drafts, context), step.key)}
          >
            {t("noOne")}
          </button>
        ) : null}
        <button
          className={buttonClassName("primary")}
          type="button"
          data-act="complete"
          disabled={blockers.length > 0}
          title={firstBlocker ? blockerText(firstBlocker, context.minTargets, t) : undefined}
          onClick={() =>
            onResult(runCompleteNightStep(controller, drafts, context, preview), step.key)
          }
        >
          {firstBlocker
            ? blockerActionText(firstBlocker, t)
            : hasNextPending
              ? t("partitura.tableNextStep")
              : t("partitura.tableRecordStep")}
        </button>
        {projection.skippable ? (
          <button
            className={buttonClassName("secondary")}
            type="button"
            data-act="skip"
            onClick={() => onResult(runSkipStep(controller, drafts, state, step), step.key)}
          >
            {t("skipWake")}
          </button>
        ) : null}
        <button
          className={buttonClassName("ghost")}
          type="button"
          data-act="reset-step"
          disabled={!selected.length && !context.redirect && !given}
          onClick={() => onResetStep(draftKey)}
        >
          {t("ui.resetStep")}
        </button>
      </div>

      {runState?.outcome.status === "requires-storyteller-choice" ? (
        <TableChoicePrompt
          choice={runState.outcome.choice}
          field={runState.outcome.field}
          context={context}
          drafts={drafts}
          ports={ports}
          state={state}
          onApplied={onChoiceApplied}
        />
      ) : null}

      {runState?.outcome.status === "allowed" && runState.outcome.followUp ? (
        <FollowUpButtons
          state={state}
          ports={ports}
          controller={controller}
          runState={runState}
          onResult={onResult}
        />
      ) : null}
    </section>
  );
}

function FollowUpButtons({
  state,
  ports,
  controller,
  runState,
  onResult,
}: {
  state: GameState;
  ports: ShellPorts;
  controller: TableController;
  runState: NightRunState;
  onResult(result: TableRunResult, stepKey: string | null): void;
}) {
  if (runState.outcome.status !== "allowed" || !runState.outcome.followUp) return null;
  const options = heirOptionsFrom(runState.outcome.followUp.options);
  const t = ports.strings.t;
  const stepKey = runState.stepKey ?? tableProjection(state).pendingDemonChange?.key ?? "";

  if (!options.length || !stepKey) return null;

  return (
    <div className="pt-choice" data-table-follow-up="">
      <span className="pt-choice-label">{t("pendingHeir")}</span>
      <div className="pt-target-grid">
        {options.map((option) => (
          <button
            key={option.id}
            className="pt-target"
            type="button"
            data-table-heir-option={option.id}
            aria-pressed={false}
            onClick={() => onResult(runChooseDemonHeir(controller, stepKey, option.id), stepKey)}
          >
            {option.name}
            <small>{roleNameOf(option.roleId, ports.roles.byId)}</small>
          </button>
        ))}
      </div>
    </div>
  );
}
