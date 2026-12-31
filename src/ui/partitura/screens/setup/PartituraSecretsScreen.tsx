import { useEffect, useRef, useState, type ReactNode } from "react";
import type { Player, Role, RoleId, Team } from "../../../../core/model/types.ts";
import type { BagPatch, InfoRoleId, SetupInfoPatch } from "../../../../core/commands/contracts.ts";
import type { DispatchResult } from "../../../../core/commands/result.ts";
import { isString } from "../../../../core/model/external.ts";
import { setupProjection, secretsProjection } from "../../../../application/read-models/table.ts";
import {
  ROLE_REMINDERS_RU,
  bluffCandidates,
  isBmrScript,
  isManualScript,
  isMixedEdition,
  isSnvScript,
  requiredBluffs,
  roleTeam,
} from "../../../../core/model/rules.ts";
import { roleSupportEntries, scriptSupport } from "../../../../core/model/support.ts";
import type { SupportLevel } from "../../../../core/model/role-ids.ts";
import { scriptCompatibility } from "../../../../core/model/script-definition.ts";
import { scriptCharacterRole } from "../../../../core/model/scripts.ts";
import {
  balloonistShiftOf,
  bagCommandPatch,
  restoreBag,
  seatTeamOf,
  shiftOf,
} from "../../../bag-model.ts";
import type { ShellPorts } from "../../../ports.ts";
import {
  infoRoleChoices,
  librarianZeroLegal,
  obligationDone,
  reminderRows,
  zeroShown,
} from "../../../screens/secrets-options.ts";
import { commandRejectionText } from "../../../screens/setup-messages.ts";
import { useGame } from "../../../store/use-game.ts";
import { Button, buttonClassName } from "../../components/index.ts";
import { reminderTokenKey, setupProblemTextFor, setupRoleOf } from "./setup-model.ts";

const INFO_ROLES: ReadonlyArray<readonly [InfoRoleId, Team]> = [
  ["washerwoman", "townsfolk"],
  ["librarian", "outsider"],
  ["investigator", "minion"],
];

const SUPPORT_LEVEL_KEY: Record<SupportLevel, string> = {
  verified: "scriptLevelVerified",
  "requires-storyteller-choice": "scriptLevelStoryteller",
  unsupported: "scriptLevelUnsupported",
};

interface SecretsEntry {
  id: string;
  title: string;
  meta?: string;
  done: boolean;
}

export function PartituraSecretsScreen({ ports }: { ports: ShellPorts }) {
  const snapshot = useGame(ports.game);
  const state = snapshot.state;
  const t = ports.strings.t;
  const scriptRoles = state.script.roles;
  const teamOf = seatTeamOf(state.script);

  const players = state.order
    .map((id) => state.players[id])
    .filter((player): player is Player => Boolean(player && player.roleId));

  const drunk = players.find((player) => player.roleId === "drunk") ?? null;
  const drunkMask = drunk ? drunk.shownRoleId : null;
  const realHas = (roleId: RoleId) => players.some((player) => player.roleId === roleId);
  const phase = state.phase;
  const preDeal = phase === "setup";
  const dealt = !preDeal;
  const setupErrors = setupProjection(state).errors;
  const secretProblems = secretsProjection(state).errors;
  const displayErrors = preDeal ? setupErrors : secretProblems;
  const manual = isManualScript(state.script);
  const mixed = isMixedEdition(scriptRoles);
  const bmr = isBmrScript(state.script);
  const snv = isSnvScript(state.script);

  const [error, setError] = useState("");
  const normalized = useRef(false);

  const roleOf = (id: RoleId | null | undefined): Role =>
    setupRoleOf(ports.roles, state.script, id);

  const roleLabelOf = (id: string): string => roleOf(id).name;

  const displayName = (player: Player | null | undefined): string =>
    player ? player.name || t("ui.player") + " " + player.seat : t("none");

  const problemText = (problem: { code: string; message: string }): string =>
    setupProblemTextFor(state, problem, teamOf, roleLabelOf);

  const report = (result: DispatchResult): DispatchResult => {
    setError(result.status === "allowed" ? "" : commandRejectionText(result) || t("illegal"));

    return result;
  };

  const send = (patch: BagPatch) => ports.commands.bagUpdate(bagCommandPatch(state, patch));

  const run = (patch: BagPatch) => report(send(patch));

  useEffect(() => {
    const current = ports.game.getSnapshot();

    if (normalized.current || current.duplicateSave || current.incompatibleJournalSave) return;
    const people = Object.values(current.state.players);

    if (!people.some((player) => player.roleId === "librarian")) return;

    if (people.some((player) => roleTeam(player.roleId ?? "") === "outsider")) return;
    const info = current.state.setup.info.librarian;

    if (info && "zero" in info) return;
    normalized.current = true;
    ports.commands.normalizeSecrets();
  }, [state, ports]);

  const startNight = () => {
    const result = report(ports.commands.startNight());

    if (result.status !== "allowed") return;
    ports.router.go("/table");
  };

  const resetDeal = () => {
    if (!window.confirm(t("partitura.backToSetupConfirm"))) return;
    const result = report(ports.commands.bagUpdate(restoreBag(state)));

    if (result.status !== "allowed") return;
    ports.router.go("/bag");
  };

  const startNewGame = () => {
    if (!window.confirm(t("partitura.resetConfirm"))) return;
    const result = report(ports.commands.dispatch({ type: "newGame", payload: { count: 8 } }));

    if (result.status !== "allowed") return;
    ports.router.go("/bag");
  };

  const poolRoles = (): Role[] => {
    const order = new Map(ports.roles.all().map((role, index) => [role.id, index]));

    return scriptRoles
      .map((id) => roleOf(id))
      .sort(
        (a, b) =>
          (order.get(a.id) ?? Number.MAX_SAFE_INTEGER) -
          (order.get(b.id) ?? Number.MAX_SAFE_INTEGER),
      );
  };

  const unusedTownsfolk = (): Role[] =>
    poolRoles().filter((role) => role.team === "townsfolk" && !state.setup.roles.includes(role.id));

  const fabledChoices = (): Role[] => {
    const official = ports.roles.all().filter((role) => role.team === "fabled");
    const seen = new Set(official.map((role) => role.id));
    const extra: Role[] = [];
    const characters = state.script.characters;

    if (characters) {
      for (const id of Object.keys(characters)) {
        if (characters[id]?.team !== "fabled" || seen.has(id)) continue;
        const role = scriptCharacterRole(state.script, id);

        if (role) {
          seen.add(role.id);
          extra.push(role);
        }
      }
    }

    return [...official, ...extra];
  };

  const toggleFabled = (id: RoleId) => {
    if (phase !== "setup") return;

    const selected = state.setup.fabled ?? [];

    const next = selected.includes(id)
      ? selected.filter((entry) => entry !== id)
      : [...selected, id];

    run({ fabled: next });
  };

  const setHerring = (playerId: string) => {
    report(ports.commands.setHerring(playerId || null));
  };

  const updateInfo = (roleId: InfoRoleId, patch: SetupInfoPatch) => {
    const next: SetupInfoPatch = { ...patch };

    if (roleId === drunkMask) next.forDrunk = true;
    report(ports.commands.setSetupInfo(roleId, next));
  };

  const pairOf = (roleId: InfoRoleId): [string, string] => {
    const info = state.setup.info[roleId];

    if (!info || !("pair" in info) || info.pair.length !== 2) return ["", ""];

    return [info.pair[0] ?? "", info.pair[1] ?? ""];
  };

  const roleOfInfo = (roleId: InfoRoleId): string => {
    const info = state.setup.info[roleId];

    return info && "roleId" in info && isString(info.roleId) ? info.roleId : "";
  };

  const facts = (() => {
    const roles: RoleId[] = state.setup.roles;
    const support = scriptSupport(roles);
    const compatibility = scriptCompatibility(state.script);
    const level = compatibility.mixed ? compatibility.level : support.level;

    return { support, compatibility, level };
  })();

  const supportSection = (roles: readonly RoleId[]): ReactNode => {
    if (!roles.length) return null;
    const { support, compatibility, level } = facts;
    const entries = roleSupportEntries(roles).filter((entry) => entry.status !== "verified");
    const has = (roleId: RoleId) => roles.includes(roleId);

    return (
      <div
        className="pt-secret-block pt-secret-block--wide pt-secrets-support"
        data-secret-block="support"
        data-script-support={level}
        data-script-compatibility={compatibility.level}
      >
        <div className="pt-secret-block-head">
          <h3>{t("roleSupport")}</h3>
        </div>
        <p className="pt-setup-note">{t(SUPPORT_LEVEL_KEY[level])}</p>
        <p className="pt-setup-note">
          {t("scriptSupportVerified", { count: support.counts.verified })} ·{" "}
          {t("scriptSupportStoryteller", { count: support.counts["requires-storyteller-choice"] })}{" "}
          · {t("scriptSupportUnsupported", { count: support.counts.unsupported })}
        </p>
        {entries.length ? (
          <ul className="pt-secrets-list">
            {entries.map((entry) => (
              <li key={entry.roleId} data-role={entry.roleId} data-status={entry.status}>
                <b>{roleOf(entry.roleId).name}</b> · {t("roleSupport." + entry.status)}
                <span className="pt-setup-note">{t(entry.detail)}</span>
              </li>
            ))}
          </ul>
        ) : null}
        {compatibility.mixed ? (
          <div data-mixed-mode={compatibility.automatic ? "automatic" : "manual"}>
            <b>{t(compatibility.automatic ? "scriptMixedAutomatic" : "scriptMixedManual")}</b>
            <dl className="pt-secrets-dl">
              {has("godfather") ? (
                <div>
                  <dt>{t("bmrGodfather")}</dt>
                  <dd>{shiftOf(state) === -1 ? t("godfatherMinus") : t("godfatherPlus")}</dd>
                </div>
              ) : null}
              {has("balloonist") || state.setup.marionetteShownId === "balloonist" ? (
                <div>
                  <dt>{t("balloonistSetup")}</dt>
                  <dd>
                    {balloonistShiftOf(state) === 1 ? t("balloonistPlus") : t("balloonistZero")}
                  </dd>
                </div>
              ) : null}
              {has("lunatic") ? (
                <div>
                  <dt>{t("lunaticShown")}</dt>
                  <dd>
                    {state.setup.lunaticShownId
                      ? roleLabelOf(state.setup.lunaticShownId)
                      : t("none")}
                  </dd>
                </div>
              ) : null}
              {has("eviltwin") ? (
                <div>
                  <dt>{t("evilTwinGood")}</dt>
                  <dd>
                    {state.setup.evilTwinGoodId
                      ? roleLabelOf(state.setup.evilTwinGoodId)
                      : t("none")}
                  </dd>
                </div>
              ) : null}
            </dl>
            {compatibility.interactions
              .filter((entry) => entry.status !== "verified")
              .map((entry) => (
                <p
                  className="pt-setup-note"
                  key={entry.id}
                  data-interaction={entry.id}
                  data-interaction-status={entry.status}
                  title={entry.source}
                >
                  {t(
                    entry.status === "requires-storyteller-choice"
                      ? "scriptInteractionChoice"
                      : "scriptInteractionUnsupported",
                    { pair: entry.roles.map((id) => roleLabelOf(id)).join(" + ") },
                  )}
                </p>
              ))}
          </div>
        ) : null}
      </div>
    );
  };

  const reminders = reminderRows(state.setup.roles || [], ROLE_REMINDERS_RU, roleLabelOf);

  const remindersList = (
    <ul className="pt-secrets-reminders" data-reminders="">
      {reminders.map((row) => (
        <li key={row.roleId} className="pt-secrets-reminder">
          <img src={ports.roles.image(ports.roles.byId(row.roleId))} alt="" />
          <span>
            <b>{row.name}</b>
            <small>
              {row.tokens
                .map((token) => {
                  const key = reminderTokenKey(token);

                  return key ? t(key) : token;
                })
                .join(" · ")}
            </small>
          </span>
        </li>
      ))}
    </ul>
  );

  const infoLabel = (roleId: InfoRoleId): string =>
    drunkMask === roleId && !realHas(roleId)
      ? t("ui.drunk") + ": " + roleOf(roleId).name
      : roleOf(roleId).name;

  const obligations: SecretsEntry[] = [];

  if (dealt && realHas("fortuneteller")) {
    obligations.push({
      id: "herring",
      title: t("herring"),
      done: obligationDone("herring", secretProblems),
    });
  }

  if (dealt) {
    for (const [roleId] of INFO_ROLES) {
      if (realHas(roleId) || drunkMask === roleId) {
        obligations.push({
          id: roleId,
          title: infoLabel(roleId),
          done: obligationDone(roleId, secretProblems),
        });
      }
    }
  }

  const doneCount = obligations.filter((entry) => entry.done).length;
  const totalCount = obligations.length;

  const playerSelect = (roleId: InfoRoleId, index: 0 | 1) => {
    const pair = pairOf(roleId);
    const ariaLabel = index === 0 ? t("ui.player1") : t("ui.player2");

    return (
      <select
        className="pt-field__control pt-secrets-select"
        aria-label={ariaLabel}
        data-player={"pair-" + (index === 0 ? "a" : "b") + "-" + roleId}
        value={pair[index]}
        onChange={(event) => {
          const next: [string, string] = [pair[0], pair[1]];

          next[index] = event.target.value;
          updateInfo(roleId, { pair: next });
        }}
      >
        <option value="">{t("ui.choosePlayer")}</option>
        {players.map((player) => (
          <option key={player.id} value={player.id}>
            {displayName(player)} ({player.seat}) · {roleOf(player.roleId).name}
          </option>
        ))}
      </select>
    );
  };

  const infoEditor = (roleId: InfoRoleId, team: Team, forDrunk = false): ReactNode => {
    if (!forDrunk && !realHas(roleId)) return null;

    const held = players.map((player) => player.roleId).filter((id): id is RoleId => Boolean(id));

    const pairPlayers = pairOf(roleId).map((id) => players.find((player) => player.id === id));

    const roleOptions = infoRoleChoices({
      team,
      forDrunk,
      held,
      scriptRoles,
      pairRoles: pairPlayers.map((player) => player && player.roleId),
      revolutionaryCandidate: Boolean(
        state.setup.revolutionary &&
        !state.setup.revolutionary.spent &&
        pairOf(roleId).some((id) => state.setup.revolutionary?.pair.includes(id)),
      ),
    });

    const stored = state.setup.info[roleId];
    const zeroInfo = zeroShown(roleId, stored);

    const zeroAllowed =
      roleId === "librarian" && (forDrunk || zeroInfo || librarianZeroLegal(players));

    return (
      <div className="pt-secrets-info">
        {zeroAllowed ? (
          <label className="pt-setup-check">
            <input
              type="checkbox"
              data-info-zero={roleId}
              checked={zeroInfo}
              onChange={(event) =>
                updateInfo(
                  roleId,
                  event.target.checked ? { zero: true } : { roleId: "", pair: ["", ""] },
                )
              }
            />
            <span>{t("zeroOutsiders")}</span>
          </label>
        ) : null}
        {zeroInfo ? (
          <p className="pt-setup-note">{t("zeroOutsiders")}.</p>
        ) : (
          <div className="pt-secrets-sentence">
            <span>{t("secretsOneOf")}</span>
            {playerSelect(roleId, 0)}
            <span>{t("secretsAnd")}</span>
            {playerSelect(roleId, 1)}
            <span>{t("secretsIs")}</span>
            <select
              className="pt-field__control pt-secrets-select"
              aria-label={t("roleInPlay")}
              data-info-role={roleId}
              value={roleOfInfo(roleId)}
              onChange={(event) =>
                updateInfo(roleId, { roleId: event.target.value, pair: ["", ""] })
              }
            >
              <option value="">{t("ui.chooseRole")}</option>
              {roleOptions.map((id) => (
                <option key={id} value={id}>
                  {roleOf(id).name}
                </option>
              ))}
            </select>
          </div>
        )}
        <p className="pt-setup-note">{forDrunk ? t("secretsDrunkHint") : t("secretsPairHint")}</p>
      </div>
    );
  };

  const herringDone =
    dealt && realHas("fortuneteller") ? obligationDone("herring", secretProblems) : false;

  const herringBlock = (): ReactNode => {
    const good = players.filter((player) => {
      const team = roleTeam(player.roleId ?? "");

      return team !== "minion" && team !== "demon";
    });

    const needed = dealt && realHas("fortuneteller");
    const waiting = !dealt && state.setup.roles.includes("fortuneteller");

    return (
      <div
        className="pt-secret-block"
        data-secret-block="herring"
        data-obligation={needed ? "herring" : undefined}
        data-secret-status={needed ? (herringDone ? "done" : "todo") : undefined}
      >
        <div className="pt-secret-block-head">
          <h3>{t("herring")}</h3>
          <span className="pt-secrets-tag">{t("secretsPermanent")}</span>
          {needed ? (
            <span className={`pt-secret-state${herringDone ? " is-done" : ""}`}>
              {herringDone ? "✓" : "○"} {herringDone ? t("secretsDone") : t("secretsToDo")}
            </span>
          ) : null}
        </div>
        {needed ? (
          <>
            <label className="pt-field">
              <span className="pt-field__label">{t("secretsHerringSentence")}</span>
              <select
                className="pt-field__control"
                aria-label={t("herring")}
                data-herring=""
                value={state.setup.herringId ?? ""}
                onChange={(event) => setHerring(event.target.value)}
              >
                <option value="">{t("ui.choosePlayer")}</option>
                {good.map((player) => (
                  <option key={player.id} value={player.id}>
                    {displayName(player)} · {roleOf(player.roleId).name}
                  </option>
                ))}
              </select>
            </label>
            <p className="pt-setup-note">{t("ui.permanentHerring")}</p>
          </>
        ) : (
          <p
            className="pt-setup-note"
            data-secrets-herring-reason={waiting ? "after-deal" : "none"}
          >
            {waiting ? t("partitura.secretsAfterDeal") : t("partitura.secretsNoFortuneTeller")}
          </p>
        )}
      </div>
    );
  };

  const infoBlock = (roleId: InfoRoleId, team: Team, forDrunk: boolean): ReactNode => {
    const entry = obligations.find((item) => item.id === roleId);

    if (!entry) return null;

    return (
      <div
        key={entry.id}
        className="pt-secret-subblock"
        data-secret-subblock="first-night"
        data-obligation={roleId}
        data-secret-status={entry.done ? "done" : "todo"}
      >
        <div className="pt-secret-block-head">
          <h3>{entry.title}</h3>
          <span className="pt-secrets-tag">{forDrunk ? t("ui.drunk") : t("pair")}</span>
          <span className={`pt-secret-state${entry.done ? " is-done" : ""}`}>
            {entry.done ? "✓" : "○"} {entry.done ? t("secretsDone") : t("secretsToDo")}
          </span>
        </div>
        {infoEditor(roleId, team, forDrunk)}
      </div>
    );
  };

  const firstNightBlock = (): ReactNode => (
    <div className="pt-secret-block pt-secret-block--wide" data-secret-block="first-night">
      <div className="pt-secret-block-head">
        <h3>{t("partitura.secretsFirstNightTitle")}</h3>
        {dealt && totalCount ? (
          <span className="pt-secrets-tag" data-secrets-progress="">
            {t("secretsProgress", { done: doneCount, total: totalCount })}
          </span>
        ) : null}
      </div>
      {!dealt ? (
        <p className="pt-setup-note" data-secrets-first-night="after-deal">
          {t("partitura.secretsNotDealt")}
        </p>
      ) : null}
      {dealt && !obligations.some((entry) => entry.id !== "herring") ? (
        <p className="pt-setup-note" data-secrets-first-night="none">
          {t("partitura.secretsFirstNightNone")}
        </p>
      ) : null}
      {dealt
        ? INFO_ROLES.map(([roleId, team]) => {
            const shownDrunk = drunkMask === roleId && !realHas(roleId);

            return realHas(roleId) || shownDrunk ? infoBlock(roleId, team, shownDrunk) : null;
          })
        : null}
    </div>
  );

  const remindersBlock = (): ReactNode => (
    <div className="pt-secret-block" data-secret-block="reminders">
      <div className="pt-secret-block-head">
        <h3>{t("reminders")}</h3>
        <span className="pt-secrets-tag">
          {reminders.length} {ports.strings.roleCount(reminders.length)}
        </span>
      </div>
      {reminders.length ? remindersList : <p className="pt-setup-note">{t("noReminders")}</p>}
    </div>
  );

  const rosterBlock = (): ReactNode => (
    <div className="pt-secret-block" data-secret-block="roster">
      <div className="pt-secret-block-head">
        <h3>{t("roster")}</h3>
        <span className="pt-secrets-tag">
          {players.length} {t("players")}
        </span>
      </div>
      <p className="pt-setup-note">
        {t("warning")}: {t("discussWarning")}
      </p>
      <div className="pt-secrets-roster">
        {players.map((player) => {
          const role = roleOf(player.roleId);

          const shown =
            player.shownRoleId && player.shownRoleId !== player.roleId
              ? roleOf(player.shownRoleId)
              : null;

          const image = ports.roles.image(ports.roles.byId(player.roleId ?? ""));

          return (
            <div className="pt-secrets-player" key={player.id}>
              <span className="pt-secrets-seat">{player.seat}</span>
              {image ? <img src={image} alt="" /> : null}
              <span className="pt-secrets-player-copy">
                <b>{displayName(player)}</b>
                <small>
                  {role.name} · {ports.strings.teamText(role.team ?? "")}
                </small>
                {shown ? (
                  <small>
                    {t("shownRole")}: {shown.name}
                  </small>
                ) : null}
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );

  const bluffBlock = (recipient: "demon" | "lunatic"): ReactNode => {
    const lunatic = recipient === "lunatic";

    if (lunatic && !state.setup.roles.includes("lunatic")) return null;
    const needed = lunatic ? 3 : requiredBluffs(state.setup.count);
    const selected = lunatic ? (state.setup.lunaticBluffs ?? []) : state.setup.bluffs;
    const label = t(lunatic ? "lunaticBluffs" : "bluffs");
    const editable = phase === "setup" || phase === "deal" || phase === "seat";

    const candidates = bluffCandidates({
      pool: scriptRoles,
      roles: state.setup.roles,
      drunkShownId: state.setup.drunkShownId,
      recipient,
      teamOf,
    });

    const setAt = (index: number, value: string) => {
      const next = selected.slice();

      if (!value) {
        if (index < next.length) next.splice(index, 1);
      } else if (index < next.length) {
        next[index] = value;
      } else if (index === next.length) {
        next.push(value);
      } else {
        return;
      }

      run(lunatic ? { lunaticBluffs: next } : { bluffs: next });
    };

    if (!needed) {
      return (
        <div
          className="pt-secret-block pt-secret-block--wide"
          data-secret-block={lunatic ? "lunatic-bluffs" : "bluffs"}
          data-bluffs-recipient={recipient}
        >
          <div className="pt-secret-block-head">
            <h3>{label}</h3>
            <span className="pt-setup-count" data-bluffs-count={recipient}>
              0/0
            </span>
          </div>
          <p className="pt-setup-note" data-bluffs-none={recipient}>
            {t("noBluffs")}
          </p>
        </div>
      );
    }

    return (
      <div
        className="pt-secret-block pt-secret-block--wide"
        data-secret-block={lunatic ? "lunatic-bluffs" : "bluffs"}
        data-bluffs-recipient={recipient}
      >
        <div className="pt-secret-block-head">
          <h3>{label}</h3>
          <span className="pt-setup-count" data-bluffs-count={recipient}>
            {selected.length}/{needed}
          </span>
          <Button
            variant="secondary"
            data-shuffle-bluffs={recipient}
            disabled={!editable || candidates.length < needed}
            onClick={() => run({ shuffleBluffs: recipient })}
          >
            {t("ui.shuffleBluffs")}
          </Button>
        </div>
        <div className="pt-secret-select-grid" role="group" aria-label={label}>
          {[0, 1, 2].map((index) => {
            const current = selected[index] ?? "";
            const others = selected.filter((_, slot) => slot !== index);
            const ids = candidates.filter((id) => id === current || !others.includes(id));
            const slotLabel = t("partitura.secretsBluffSlot", { n: index + 1 });

            return (
              <label
                key={index}
                className="pt-field pt-secret-field"
                data-bluff-slot={lunatic ? undefined : index}
                data-lunatic-bluff-slot={lunatic ? index : undefined}
              >
                <span className="pt-field__label">{slotLabel}</span>
                <select
                  className="pt-field__control"
                  aria-label={slotLabel}
                  data-bluff-select={lunatic ? undefined : index}
                  data-lunatic-bluff-select={lunatic ? index : undefined}
                  data-index={index}
                  value={current}
                  disabled={!editable || index > selected.length}
                  onChange={(event) => setAt(index, event.target.value)}
                >
                  <option value="">{t("partitura.secretsChooseBluff")}</option>
                  {(["townsfolk", "outsider"] as const).map((team) => {
                    const group = ids.filter((id) => teamOf(id) === team);

                    if (!group.length) return null;

                    return (
                      <optgroup key={team} label={t(team)}>
                        {group.map((id) => (
                          <option key={id} value={id}>
                            {roleOf(id).name}
                          </option>
                        ))}
                      </optgroup>
                    );
                  })}
                </select>
              </label>
            );
          })}
        </div>
        <p className="pt-setup-note" data-bluffs-hint={recipient}>
          {lunatic
            ? t("ui.chooseLunaticBluffs")
            : selected.some((id) => state.setup.roles.includes(id))
              ? t("partitura.secretsBluffsInBag")
              : t("partitura.secretsBluffsHint")}
        </p>
      </div>
    );
  };

  const tokenGrid = (
    roleIds: readonly RoleId[],
    attributes: (role: Role) => { [key: `data-${string}`]: string },
    pressed: (role: Role) => boolean,
    onPick: (role: Role) => void,
  ): ReactNode => (
    <div className="pt-secrets-token-grid">
      {roleIds.map((id) => {
        const role = roleOf(id);
        const on = pressed(role);

        return (
          <button
            key={role.id}
            type="button"
            className={`pt-secrets-token${on ? " is-on" : ""}`}
            aria-pressed={on}
            {...attributes(role)}
            onClick={() => onPick(role)}
          >
            <img src={ports.roles.image(role)} alt="" />
            <span>{role.name}</span>
          </button>
        );
      })}
    </div>
  );

  const drunkBlock = (): ReactNode => {
    const hasDrunk = state.setup.roles.includes("drunk");
    const candidates = hasDrunk ? unusedTownsfolk() : [];
    const editable = phase === "setup" || phase === "deal" || phase === "seat";

    return (
      <div className="pt-secret-block" data-secret-block="drunk">
        <div className="pt-secret-block-head">
          <h3>{t("partitura.secretsDrunkMask")}</h3>
        </div>
        <select
          className="pt-field__control pt-secret-select"
          aria-label={t("partitura.secretsDrunkMask")}
          aria-describedby="pt-drunk-mask-hint"
          data-drunk-mask=""
          value={hasDrunk ? (state.setup.drunkShownId ?? "") : ""}
          disabled={!hasDrunk || !editable}
          onChange={(event) => run({ drunkShownId: event.target.value || null })}
        >
          <option value="">
            {hasDrunk ? t("ui.chooseRole") : t("partitura.secretsNotRequired")}
          </option>
          {candidates.map((role) => (
            <option key={role.id} value={role.id} data-drunk-role={role.id}>
              {role.name}
            </option>
          ))}
        </select>
        <p id="pt-drunk-mask-hint" className="pt-setup-note" data-secrets-drunk-hint="">
          {hasDrunk ? t("partitura.secretsDrunkMaskHint") : t("partitura.secretsDrunkNotInBag")}
        </p>
      </div>
    );
  };

  const marionettePanel = (): ReactNode => {
    if (!state.setup.roles.includes("marionette")) return null;

    const good = scriptRoles.filter(
      (id) =>
        (roleTeam(id) === "townsfolk" || roleTeam(id) === "outsider") &&
        !state.setup.roles.includes(id),
    );

    return (
      <div className="pt-secret-block" data-secret-block="marionette">
        <div className="pt-secret-block-head">
          <h3>{t("marionetteShown")}</h3>
        </div>
        <p className="pt-setup-note">{t("marionetteHint")}</p>
        {tokenGrid(
          good,
          (role) => ({ "data-marionette-role": role.id }),
          (role) => state.setup.marionetteShownId === role.id,
          (role) => run({ marionetteShownId: role.id }),
        )}
      </div>
    );
  };

  const evilTwinPanel = (): ReactNode => {
    if (!state.setup.roles.includes("eviltwin")) return null;

    const good = state.setup.roles.filter(
      (id) => id !== "eviltwin" && (roleTeam(id) === "townsfolk" || roleTeam(id) === "outsider"),
    );

    return (
      <div className="pt-secret-block" data-secret-block="evil-twin">
        <div className="pt-secret-block-head">
          <h3>{t("evilTwinGood")}</h3>
        </div>
        <p className="pt-setup-note">{t("evilTwinHint")}</p>
        {tokenGrid(
          good,
          (role) => ({ "data-evil-twin": role.id }),
          (role) => state.setup.evilTwinGoodId === role.id,
          (role) => run({ evilTwinGoodId: role.id }),
        )}
      </div>
    );
  };

  const bountyHunterPanel = (): ReactNode => {
    if (!state.setup.roles.includes("bountyhunter")) return null;

    const townsfolk = state.setup.roles.filter((id) => roleTeam(id) === "townsfolk");

    return (
      <div className="pt-secret-block" data-secret-block="bounty-hunter">
        <div className="pt-secret-block-head">
          <h3>{t("bountyHunterEvil")}</h3>
        </div>
        <p className="pt-setup-note">{t("bountyHunterHint")}</p>
        {tokenGrid(
          townsfolk,
          (role) => ({ "data-bounty-hunter": role.id }),
          (role) => state.setup.bountyHunterEvilId === role.id,
          (role) => run({ bountyHunterEvilId: role.id }),
        )}
      </div>
    );
  };

  const lunaticPanel = (): ReactNode => {
    if (!state.setup.roles.includes("lunatic")) return null;

    const demons = poolRoles().filter((role) => role.team === "demon");

    return (
      <div className="pt-secret-block" data-secret-block="lunatic">
        <div className="pt-secret-block-head">
          <h3>{t("lunaticShown")}</h3>
        </div>
        <p className="pt-setup-note">{t("lunaticHint")}</p>
        <div className="pt-secrets-fields">
          <Button
            variant={state.setup.lunaticShownExplicit === false ? "primary" : "secondary"}
            data-act="lunatic-follow-demon"
            aria-pressed={state.setup.lunaticShownExplicit === false}
            onClick={() => run({ lunaticShownExplicit: false })}
          >
            {t("ui.lunaticFollowDemon")}
          </Button>
          {tokenGrid(
            demons.map((role) => role.id),
            (role) => ({ "data-lunatic-role": role.id }),
            (role) => state.setup.lunaticShownId === role.id,
            (role) => run({ lunaticShownId: role.id, lunaticShownExplicit: true }),
          )}
        </div>
      </div>
    );
  };

  const modifiersPanel = (): ReactNode => {
    const hasGodfather = state.setup.roles.includes("godfather");

    const hasBalloonist =
      state.setup.roles.includes("balloonist") || state.setup.marionetteShownId === "balloonist";

    if (!hasGodfather && !hasBalloonist) return null;

    return (
      <div className="pt-secret-block pt-secret-block--wide" data-secret-block="modifiers">
        <div className="pt-secret-block-head">
          <h3>{t("partitura.setupModifiers")}</h3>
        </div>
        <div className="pt-secrets-fields">
          {hasGodfather ? (
            <div className="pt-secrets-field" data-setup-modifier="godfather">
              <span className="pt-setup-label">{t("godfatherSetup")}</span>
              <div className="pt-setup-actions">
                {([1, -1] as const).map((value) => (
                  <Button
                    key={value}
                    variant={shiftOf(state) === value ? "primary" : "secondary"}
                    data-godfather={value}
                    aria-pressed={shiftOf(state) === value}
                    onClick={() => run({ godfatherOutsider: value })}
                  >
                    {value === 1 ? t("godfatherPlus") : t("godfatherMinus")}
                  </Button>
                ))}
              </div>
              <p className="pt-setup-note">{t("godfatherHint")}</p>
            </div>
          ) : null}
          {hasBalloonist ? (
            <div className="pt-secrets-field" data-setup-modifier="balloonist">
              <span className="pt-setup-label">{t("balloonistSetup")}</span>
              <div className="pt-setup-actions">
                {([0, 1] as const).map((value) => (
                  <Button
                    key={value}
                    variant={balloonistShiftOf(state) === value ? "primary" : "secondary"}
                    data-balloonist={value}
                    aria-pressed={balloonistShiftOf(state) === value}
                    onClick={() => run({ balloonistOutsider: value })}
                  >
                    {value === 1 ? t("balloonistPlus") : t("balloonistZero")}
                  </Button>
                ))}
              </div>
              <p className="pt-setup-note">{t("balloonistHint")}</p>
            </div>
          ) : null}
        </div>
      </div>
    );
  };

  const fabledPanel = (): ReactNode => {
    const choices = fabledChoices();
    const selected = state.setup.fabled ?? [];

    return (
      <div className="pt-secret-block pt-secret-block--wide" data-secret-block="fabled">
        <div className="pt-secret-block-head">
          <h3>{t("fabled")}</h3>
          <span className="pt-setup-count">{selected.length}</span>
        </div>
        <p className="pt-setup-note">{t("ui.fabledHint")}</p>
        <div className="pt-secrets-token-grid" data-fabled-picker="">
          {choices.map((role) => {
            const active = selected.includes(role.id);
            const support = roleSupportEntries([role.id])[0];
            const status = support ? support.status : "unsupported";
            const supported = status !== "unsupported";
            const image = ports.roles.image(ports.roles.byId(role.id));

            return (
              <button
                key={role.id}
                type="button"
                className={`pt-secrets-token pt-secrets-fabled${active ? " is-on" : ""}`}
                data-fabled={role.id}
                data-fabled-support={status}
                aria-pressed={active}
                disabled={phase !== "setup"}
                title={support ? t(support.detail) : undefined}
                onClick={() => toggleFabled(role.id)}
              >
                {image ? <img src={image} alt="" /> : null}
                <span>{role.name}</span>
                <small>
                  {supported ? t("partitura.fabledSupported") : t("partitura.fabledManual")}
                </small>
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  const statusMarkup = () =>
    displayErrors.length ? (
      <div
        className="pt-setup-illegal pt-secrets-problems"
        role="status"
        data-secrets-status={preDeal ? "setup-errors" : "problems"}
      >
        <b>{t("setupErrors")}</b>
        <ul>
          {displayErrors.map((problem, index) => (
            <li key={problem.code + ":" + index} data-setup-error={problem.code}>
              {problemText(problem)}
            </li>
          ))}
        </ul>
      </div>
    ) : (
      <p
        className="pt-setup-legal"
        role="status"
        data-secrets-status={preDeal ? "setup-legal" : "ok"}
      >
        {preDeal ? t("legal") : t("secretsReady")}
      </p>
    );

  const claimed = players.filter((player) => player.claimed).length;
  const everyoneNamed = players.length > 0 && claimed === players.length;
  const seated = phase === "seat";

  const primaryAction = (): ReactNode => {
    if (preDeal) {
      return (
        <a
          className={buttonClassName("primary")}
          data-partitura-seats=""
          href={ports.router.path("seat")}
        >
          {t("seats")}
        </a>
      );
    }

    if (!everyoneNamed) {
      return (
        <a
          className={buttonClassName("primary")}
          data-partitura-names=""
          href={ports.router.path("player")}
        >
          {t("ui.namesFirst")}
        </a>
      );
    }

    if (!seated) {
      if (phase === "deal") {
        return (
          <a
            className={buttonClassName("primary")}
            data-partitura-seats=""
            href={ports.router.path("seat")}
          >
            {t("ui.seats")}
          </a>
        );
      }

      return (
        <a className={buttonClassName("primary")} href={ports.router.path("table")}>
          {t("partitura.seatBackTable")}
        </a>
      );
    }

    return (
      <Button
        variant="primary"
        data-act="start"
        data-partitura-start=""
        disabled={secretProblems.length > 0}
        onClick={startNight}
      >
        {t("startFirstNight")}
      </Button>
    );
  };

  const specialSummary = (): ReactNode => {
    if (manual || mixed || (!bmr && !snv)) return null;
    const has = (roleId: RoleId) => state.setup.roles.includes(roleId);

    return (
      <div className="pt-secret-block pt-secret-block--wide" data-secret-block="scenario-support">
        <div className="pt-secret-block-head">
          <h3>{t(bmr ? "bmrSecretsTitle" : "svSecretsTitle")}</h3>
        </div>
        <div className="pt-secrets-fields">
          <div className="pt-setup-banner pt-setup-banner--warn" data-partitura-host-warning="">
            <b>{t("bmrHostWarningTitle")}</b>
            <span>{t(bmr ? "bmrHostWarning" : "svHostWarning")}</span>
          </div>
          <dl className="pt-secrets-dl">
            {bmr ? (
              <>
                <div>
                  <dt>{t("bmrGodfather")}</dt>
                  <dd>
                    {has("godfather")
                      ? shiftOf(state) === -1
                        ? t("godfatherMinus")
                        : t("godfatherPlus")
                      : t("none")}
                  </dd>
                </div>
                <div>
                  <dt>{t("lunaticShown")}</dt>
                  <dd>
                    {has("lunatic") && state.setup.lunaticShownId
                      ? roleLabelOf(state.setup.lunaticShownId)
                      : t("none")}
                  </dd>
                </div>
              </>
            ) : (
              <div>
                <dt>{t("evilTwinGood")}</dt>
                <dd>
                  {has("eviltwin") && state.setup.evilTwinGoodId
                    ? roleLabelOf(state.setup.evilTwinGoodId)
                    : t("none")}
                </dd>
              </div>
            )}
          </dl>
        </div>
      </div>
    );
  };

  const scriptLabel = state.script ? state.script.name : t("scriptCustom");
  const edition = state.script?.edition ?? "custom";

  const editionLabel =
    edition === "tb"
      ? t("sheetScenarioTb")
      : edition === "bmr"
        ? t("sheetScenarioBmr")
        : edition === "snv"
          ? t("sheetScenarioSnv")
          : t("scriptCustom");

  return (
    <div className="pt-setup pt-secrets" data-partitura-secrets="">
      <section
        className="pt-panel pt-step-hero"
        data-secrets-panel="hero"
        aria-labelledby="pt-secrets-title"
      >
        <div className="pt-step-hero-copy">
          <p className="pt-kicker">{t("partitura.secretsKicker")}</p>
          <h1 id="pt-secrets-title" className="pt-setup-title">
            {t("partitura.secretsTitle")}
          </h1>
          <p className="pt-step-sub">
            {scriptLabel} · {players.length || state.setup.count} {t("players")}
          </p>
          <p className="pt-setup-lead">{t("partitura.secretsLead")}</p>
          <div className="pt-step-summary">
            <span className="pt-step-tag pt-step-tag--host" data-secrets-host-tag="">
              {t("partitura.secretsHostOnly")}
            </span>
            {totalCount ? (
              <span className="pt-step-tag" data-secrets-progress-tag="">
                {t("secretsProgress", { done: doneCount, total: totalCount })}
              </span>
            ) : null}
          </div>
        </div>
        <div className="pt-step-hero-cta">
          {statusMarkup()}
          <div className="pt-setup-actions">
            {primaryAction()}
            {dealt ? (
              <Button variant="ghost" data-partitura-back-setup="" onClick={resetDeal}>
                {t("partitura.backToSetup")}
              </Button>
            ) : null}
            {dealt ? (
              <Button variant="ghost" data-partitura-new-game="" onClick={startNewGame}>
                {t("newGame")}
              </Button>
            ) : null}
          </div>
          <nav
            className="pt-step-next"
            aria-label={t("partitura.secretsNextTitle")}
            data-secrets-next-nav=""
          >
            <a href={ports.router.path("bag")} data-secrets-back="bag">
              {t("partitura.secretsBackBag")}
            </a>
            <a href={ports.router.path("seat")} data-secrets-next="seat">
              {t("partitura.secretsNextSeat")}
            </a>
          </nav>
        </div>
      </section>

      {error ? (
        <p className="pt-setup-alert" role="alert" data-partitura-error="">
          {error}
        </p>
      ) : null}

      <section
        className="pt-panel pt-secrets-panel"
        data-secrets-panel="secrets"
        aria-labelledby="pt-secrets-panel-title"
      >
        <header className="pt-panel__head">
          <div className="pt-panel__heading">
            <h2 id="pt-secrets-panel-title" className="pt-panel__title">
              {t("partitura.secretsPanelTitle")}
            </h2>
          </div>
          <span className="pt-step-tag pt-step-tag--host">{t("partitura.secretsHostOnly")}</span>
        </header>
        <div
          className="pt-setup-banner pt-setup-banner--warn pt-secrets-host-warning"
          data-secrets-host-warning=""
          role="note"
        >
          <b>{t("partitura.secretsHostWarningTitle")}</b>
          <span>{t("partitura.secretsHostWarning")}</span>
        </div>
        <div className="pt-secret-blocks">
          {bluffBlock("demon")}
          {bluffBlock("lunatic")}
          {herringBlock()}
          {drunkBlock()}
          {firstNightBlock()}
          {marionettePanel()}
          {lunaticPanel()}
          {evilTwinPanel()}
          {bountyHunterPanel()}
          {modifiersPanel()}
          {fabledPanel()}
          {specialSummary()}
          {mixed || manual || bmr || snv ? supportSection(state.setup.roles) : null}
          {remindersBlock()}
          {rosterBlock()}
        </div>
        <p className="pt-secret-script-note" data-secrets-scenario-note="">
          {t("partitura.secretsScenarioNote", {
            name: scriptLabel,
            edition: editionLabel,
            count: state.script.roles.length,
          })}
        </p>
      </section>
    </div>
  );
}
