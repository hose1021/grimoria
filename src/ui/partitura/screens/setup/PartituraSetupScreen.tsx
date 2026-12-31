import { useEffect, useRef, useState } from "react";
import type { BagPatch } from "../../../../core/commands/contracts.ts";
import type { DispatchResult } from "../../../../core/commands/result.ts";
import { setupProjection } from "../../../../application/read-models/table.ts";
import {
  bagCompositionFor,
  bagCounts,
  isBmrScript,
  isMixedEdition,
  isSnvScript,
  isSupportedRole,
} from "../../../../core/model/rules.ts";
import { automaticRevolutionary, hasRevolutionary } from "../../../../core/model/revolutionary.ts";
import {
  OFFICIAL_SCRIPTS,
  scriptCharacterRole,
  scriptHasCharacters,
} from "../../../../core/model/scripts.ts";
import type { Role, RoleId, Script } from "../../../../core/model/types.ts";
import { isString } from "../../../../core/model/external.ts";
import {
  MAX,
  MIN,
  SCRIPT_FACTORIES,
  SCRIPT_IDS,
  SCENARIO_TABS,
  applyBagPatch,
  bagCommandPatch,
  balloonistShiftOf,
  buildScriptPatch,
  buildSwapPatch,
  customDraftPatch,
  isScriptKey,
  repairPatch,
  resizedRoles,
  restoreBag,
  rollBagForState,
  rollBagForScript,
  seatTeamOf,
  setManualOnlyPatch,
  shiftOf,
  swapOptionsFor,
  toggleBagRole,
  togglePoolRole as togglePoolRolePatch,
  type AnyBag,
} from "../../../bag-model.ts";
import type { ShellPorts } from "../../../ports.ts";
import { commandRejectionText } from "../../../screens/setup-messages.ts";
import { useGame } from "../../../store/use-game.ts";
import { Button, Field } from "../../components/index.ts";
import { LibraryDialog } from "./LibraryDialog.tsx";
import { PreviewDialog } from "./PreviewDialog.tsx";
import { ScriptDialog } from "./ScriptDialog.tsx";
import { ScriptSupport } from "./ScriptSupport.tsx";
import {
  filterRoles,
  groupRolesByTeam,
  previewNote,
  recommendedEntries,
  setupProblemTextFor,
  setupRoleOf,
  TEAMS as SETUP_TEAMS,
  type SetupEntry,
} from "./setup-model.ts";

type SetupTab = "recommended" | "manual" | "random";

export function PartituraSetupScreen({ ports }: { ports: ShellPorts }) {
  const snapshot = useGame(ports.game);
  const state = snapshot.state;
  const t = ports.strings.t;
  const scriptRoles = state.script?.roles ?? [];
  const isOfficial = SCRIPT_IDS.includes(state.script.id);
  const isCustom = !isOfficial;
  const hasGame = state.phase !== "setup" && Object.values(state.players).some((p) => p.roleId);
  const redealBlocked = !["setup", "deal", "seat"].includes(state.phase);
  const teamOf = seatTeamOf(state.script);
  const count = state.setup.count;

  const roleOf = (id: RoleId | null | undefined) => setupRoleOf(ports.roles, state.script, id);
  const countsOf = (ids: RoleId[]) => bagCounts(ids, teamOf);
  const inPool = (id: RoleId) => scriptRoles.includes(id);

  const catalog = (): Role[] =>
    ports.roles.all().filter((role) => isSupportedRole(role.id) && role.team !== "traveller");

  const characterRoles = (): Role[] =>
    Object.keys(state.script?.characters ?? {})
      .map((id) => scriptCharacterRole(state.script, id))
      .filter((role): role is Role => role !== null);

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

  const [tab, setTab] = useState<SetupTab>("recommended");
  const [search, setSearch] = useState("");
  const [poolMode, setPoolMode] = useState(false);
  const [bagError, setBagError] = useState("");
  const [dealError, setDealError] = useState("");
  const [swapFrom, setSwapFrom] = useState<RoleId | null>(null);
  const [preview, setPreview] = useState<SetupEntry | null>(null);

  const [undoHistory, setUndoHistory] = useState<{ head: string; entries: BagPatch[] } | null>(
    null,
  );

  const [revolutionaryStart, setRevolutionaryStart] = useState("");
  const [revolutionarySpy, setRevolutionarySpy] = useState(false);
  const [revolutionaryConsentKey, setRevolutionaryConsentKey] = useState<string | null>(null);
  const started = useRef(false);

  const savedHead = () => {
    const { state: current, gameRevision } = ports.game.getSnapshot();

    return JSON.stringify([current.createdAt, gameRevision, current.journal.entries.at(-1)?.id]);
  };

  const send = (patch: BagPatch) => ports.commands.bagUpdate(bagCommandPatch(state, patch));

  const run = (patch: BagPatch): DispatchResult => {
    const result = send(patch);

    setBagError(result.status === "allowed" ? "" : commandRejectionText(result) || t("illegal"));

    return result;
  };

  const sendUndoable = (patch: BagPatch): DispatchResult => {
    const previousHead = savedHead();
    const before = restoreBag(state);
    const result = send(patch);

    if (result.status === "allowed") {
      const head = savedHead();
      setUndoHistory((past) => ({
        head,
        entries: [...(past?.head === previousHead ? past.entries.slice(-29) : []), before],
      }));
    }

    return result;
  };

  const confirmSetupEdit = () => state.phase === "setup" || window.confirm(t("ui.changeBag"));

  const tryRandomBag = (target: number): AnyBag | null => {
    try {
      const bag = rollBagForState(state, target);

      setBagError("");

      return bag;
    } catch (error) {
      setBagError(error instanceof Error ? error.message : String(error));

      return null;
    }
  };

  const applyBag = (bag: AnyBag | null, initialSeed = false) => {
    if (!bag || bag.valid === false) {
      setBagError(t("illegal"));

      return;
    }

    if (!confirmSetupEdit()) return;
    const result = send(applyBagPatch(bag));

    if (result.status !== "allowed") {
      if (initialSeed && result.errorCode === "persist-failed") {
        const published = ports.game.getSnapshot();

        if (published.save.status === "saved" && !setupProjection(published.state).errors.length) {
          setBagError("");

          return;
        }
      }

      setBagError(commandRejectionText(result) || t("illegal"));

      return;
    }

    setSwapFrom(null);
    setBagError("");
  };

  useEffect(() => {
    if (started.current) return;
    started.current = true;
    const current = ports.game.getSnapshot();

    // Merely opening the bag must not seed over a rejected primary (#893).
    if (current.duplicateSave || current.incompatibleJournalSave) return;

    if (!current.state.setup.roles.length && scriptRoles.length >= 5) {
      const bag = tryRandomBag(current.state.setup.count);

      if (bag) applyBag(bag, true);
    }
  }, []);

  const undoApplies = () =>
    undoHistory !== null &&
    ports.game.getSnapshot().state.phase === "setup" &&
    undoHistory.head === savedHead();

  const undoBag = () => {
    const last = undoHistory?.entries.at(-1);

    if (!last || !undoHistory || !undoApplies()) return;
    const result = send(last);

    if (result.status !== "allowed") {
      setBagError(commandRejectionText(result) || t("illegal"));

      return;
    }

    const entries = undoHistory.entries.slice(0, -1);
    setUndoHistory(entries.length ? { head: savedHead(), entries } : null);
    setSwapFrom(null);
    setBagError("");
  };

  const setCount = (next: number) => {
    if (next < MIN || next > MAX || next === state.setup.count) return;

    if (hasGame && !window.confirm(t("ui.changeCount"))) return;

    const kept = resizedRoles(state, next, ports.presets.resize);
    const result = sendUndoable({ count: next, roles: kept });

    if (result.status !== "allowed") {
      setBagError(commandRejectionText(result) || t("illegal"));

      return;
    }

    setSwapFrom(null);
    setBagError("");
  };

  const toggleRole = (id: RoleId) => {
    if (!confirmSetupEdit()) return;
    const next = toggleBagRole(state, id, isCustom);

    if (next.outside) {
      setBagError(t("bag.roleOutside"));

      return;
    }

    const result = sendUndoable(next.patch);
    setSwapFrom(null);
    setBagError(result.status === "allowed" ? "" : commandRejectionText(result) || t("illegal"));
  };

  const togglePoolRole = (id: RoleId) => {
    if (!isCustom || !confirmSetupEdit()) return;
    const result = sendUndoable(togglePoolRolePatch(state, id));
    setSwapFrom(null);
    setBagError(result.status === "allowed" ? "" : commandRejectionText(result) || t("illegal"));
  };

  const applyScript = (script: Script | null): boolean => {
    if (!script || !Array.isArray(script.roles) || !script.roles.length) return false;

    if (
      state.script &&
      script.id === state.script.id &&
      (SCRIPT_IDS.includes(script.id) ||
        (script.author === state.script.author &&
          script.name === state.script.name &&
          script.roles.length === state.script.roles.length &&
          script.roles.every((id, index) => state.script?.roles[index] === id)))
    ) {
      return true;
    }

    if (hasGame && !window.confirm(t("ui.changeScript"))) return false;
    setSwapFrom(null);
    setPoolMode(false);
    let bag: AnyBag | null = null;

    // A sandbox script starts empty: its characters are data, so the host
    // builds the bag by hand instead of trusting a generated composition.
    if (!scriptHasCharacters(script)) {
      try {
        bag = rollBagForScript(script, state, state.setup.count);
        setBagError("");
      } catch (error) {
        setBagError(error instanceof Error ? error.message : String(error));
      }
    } else {
      setBagError("");
    }

    const result = send(buildScriptPatch(state, script, bag));

    if (result.status !== "allowed") setBagError(commandRejectionText(result) || t("illegal"));

    return true;
  };

  const selectScenario = (key: string) => {
    if (key === "custom") {
      if (isCustom && scriptRoles.length) {
        setTab("manual");
        setPoolMode(false);

        return;
      }

      if (hasGame && !window.confirm(t("ui.changeScript"))) return;
      setSwapFrom(null);
      run(customDraftPatch(state, t("scriptCustom")));
      setTab("manual");
      setPoolMode(true);

      return;
    }

    const factory = isScriptKey(key) ? SCRIPT_FACTORIES[key] : undefined;

    if (!factory) return;

    if (isOfficial && state.script.id === key) return;
    applyScript(factory());
  };

  const applyRepair = () => {
    if (!confirmSetupEdit()) return;

    const bag = ports.presets.repair({
      count: state.setup.count,
      roles: state.setup.roles,
      pool: scriptRoles,
      godfatherOutsider: shiftOf(state),
      balloonistOutsider: balloonistShiftOf(state),
    });

    if (!bag) {
      setBagError(t("bag.noRepair"));

      return;
    }

    const result = sendUndoable(repairPatch(bag));
    setSwapFrom(null);
    setBagError(result.status === "allowed" ? "" : commandRejectionText(result) || t("illegal"));
  };

  const swapRole = (from: RoleId, to: RoleId) => {
    const next = buildSwapPatch(state, from, to);

    if (!next) {
      setBagError(t("random.noSwap"));

      return;
    }

    if (!confirmSetupEdit()) return;
    const result = sendUndoable(next);

    if (result.status !== "allowed") {
      setBagError(commandRejectionText(result) || t("illegal"));

      return;
    }

    setSwapFrom(null);
    setBagError("");
  };

  const rerollRole = (id: RoleId) => {
    const options = swapOptionsFor(state, id);

    if (!options.length) {
      setBagError(t("random.noSwap"));

      return;
    }

    swapRole(id, options[Math.floor(Math.random() * options.length)]!);
  };

  const errors = setupProjection(state).errors;
  const legal = errors.length === 0;

  const composition = bagCompositionFor({
    count,
    roles: state.setup.roles,
    pool: scriptRoles,
    godfatherOutsider: shiftOf(state),
    balloonistOutsider: balloonistShiftOf(state),
    sentinel: Boolean(state.script.fabled?.includes("sentinel")),
    teamOf,
  });

  const gotCounts = countsOf(state.setup.roles);
  const mixed = isMixedEdition(scriptRoles);
  const manualOnly = Boolean(state.script?.manualOnly);

  const showModifiers =
    state.setup.roles.includes("godfather") ||
    state.setup.roles.includes("balloonist") ||
    state.setup.marionetteShownId === "balloonist";

  const consentKey = JSON.stringify([
    state.createdAt,
    state.script.id,
    state.order,
    state.order.map((id) => state.players[id]?.name || ""),
    state.journal?.entries.at(-1)?.id || "",
    revolutionaryStart,
    revolutionarySpy,
  ]);

  const revolutionaryConsent = revolutionaryConsentKey === consentKey;
  const allRoles = isOfficial ? poolRoles() : [...catalog(), ...characterRoles()];
  const availableRoles = [...new Map(allRoles.map((role) => [role.id, role])).values()];
  const searchedRoles = groupRolesByTeam(filterRoles(availableRoles, search));

  const rolled = SETUP_TEAMS.map((team) => ({
    team,
    roles: state.setup.roles.filter((id) => teamOf(id) === team).map((id) => roleOf(id)),
  })).filter((group) => group.roles.length);

  const recommended =
    tab === "recommended" ? recommendedEntries(state, ports.presets, scriptRoles) : null;

  const selectedComposition = composition ?? { townsfolk: 0, outsider: 0, minion: 0, demon: 0 };
  const targetComposition = composition;

  const compositionMatches =
    targetComposition !== null &&
    SETUP_TEAMS.every((team) => gotCounts[team] === targetComposition[team]);

  const teamSummary = (values: Record<string, number>) =>
    SETUP_TEAMS.map((team) => `${t(team)} ${values[team] ?? 0}`).join(" · ");

  const deal = () => {
    if (state.phase !== "setup" || !legal) return;
    const result = ports.commands.dealGame();

    if (result.status !== "allowed") {
      setDealError(commandRejectionText(result) || t("illegal"));

      return;
    }

    setDealError("");
    ports.router.go("/player");
  };

  const statusMarkup = () =>
    legal ? (
      <p className="pt-setup-legal" data-setup-status="legal">
        {t("legal")}
      </p>
    ) : (
      <div
        className="pt-setup-illegal"
        data-setup-status="illegal"
        data-setup-error-count={errors.length}
      >
        <b>{t("illegal")}</b>
        <ul>
          {errors.map((error, index) => (
            <li key={error.code + ":" + index} data-setup-error={error.code}>
              {setupProblemTextFor(state, error, teamOf, (id) => roleOf(id).name)}
            </li>
          ))}
        </ul>
      </div>
    );

  const applyButton = (entry: AnyBag) => {
    setPreview(null);
    applyBag(entry);
  };

  const presetCard = (entry: SetupEntry) => {
    const applied =
      entry.roles.length === state.setup.roles.length &&
      entry.roles.every((id) => state.setup.roles.includes(id)) &&
      (entry.bluffs ?? []).length === state.setup.bluffs.length &&
      (entry.bluffs ?? []).every((id) => state.setup.bluffs.includes(id));

    const facts = ports.presets.mechanics(entry.roles);

    return (
      <article
        className="pt-setup-preset"
        data-setup-preset={entry.key}
        data-roles={entry.roles.join(" ")}
        data-applied={applied ? "true" : "false"}
        key={entry.key}
      >
        <header>
          <h3>{t(entry.labelKey)}</h3>
          {applied ? (
            <b className="pt-setup-badge" data-setup-applied="">
              {t("bag.applied")}
            </b>
          ) : (
            <span className="pt-setup-meta">
              {entry.roles.length} {ports.strings.roleCount(entry.roles.length)}
            </span>
          )}
          {entry.valid === false ? <b className="pt-setup-bad">{t("illegal")}</b> : null}
        </header>
        <div className="pt-setup-preset-teams">
          {SETUP_TEAMS.map((team) => {
            const ids = entry.roles.filter((id) => roleOf(id).team === team);

            if (!ids.length) return null;

            return (
              <div className="pt-setup-preset-team" key={team} data-team-row={team}>
                <span className="pt-setup-team-label">{t(team)}</span>
                <div className="pt-setup-token-row">
                  {ids.map((id) => {
                    const role = roleOf(id);

                    return (
                      <span className="pt-setup-token" key={id} data-team={role.team}>
                        <img src={ports.roles.image(role)} alt="" />
                        <b>{role.name}</b>
                      </span>
                    );
                  })}
                </div>
              </div>
            );
          })}
        </div>
        {entry.bluffs && entry.bluffs.length ? (
          <p className="pt-setup-preset-bluffs">
            <span>{t("bluffs")}: </span>
            {entry.bluffs.map((id) => roleOf(id).name).join(", ")}
          </p>
        ) : null}
        <p className="pt-setup-note">{previewNote(entry, ports.presets, t, entry.noteKey)}</p>
        {facts.drunk && entry.drunkShownId ? (
          <p className="pt-setup-note">
            {t("drunkShown")}: {roleOf(entry.drunkShownId).name}
          </p>
        ) : null}
        {facts.lunatic && entry.lunaticShownId ? (
          <p className="pt-setup-note">
            {t("lunaticShown")}: {roleOf(entry.lunaticShownId).name}
          </p>
        ) : null}
        <footer className="pt-setup-actions">
          <Button
            variant="secondary"
            data-setup-preview={entry.key}
            onClick={() => setPreview(entry)}
          >
            {t("preview")}
          </Button>
          <Button
            variant="primary"
            data-setup-apply={entry.key}
            disabled={entry.valid === false}
            onClick={() => applyButton(entry)}
          >
            {t("bag.take")}
          </Button>
        </footer>
      </article>
    );
  };

  const recommendedMarkup = () => {
    if (!recommended) return null;

    if (scriptHasCharacters(state.script)) {
      return (
        <div className="pt-setup-empty">
          <p className="pt-setup-note">{t("sandboxManualHint")}</p>
          <Button
            variant="primary"
            data-setup-act="manual-tab"
            onClick={() => {
              setTab("manual");
              setPoolMode(false);
            }}
          >
            {t("tab.manual")}
          </Button>
        </div>
      );
    }

    if (isCustom && scriptRoles.length < 5) {
      return (
        <div className="pt-setup-empty">
          <p className="pt-setup-note">{t("bag.poolEmpty")}</p>
          <Button
            variant="primary"
            data-setup-act="edit-pool"
            onClick={() => {
              setPoolMode(true);
              setTab("manual");
            }}
          >
            {t("bag.editPool")}
          </Button>
        </div>
      );
    }

    return (
      <div className="pt-setup-recommended" data-setup-recommended="">
        <div className="pt-setup-preset-grid">{recommended.entries.map(presetCard)}</div>
        {recommended.problems.length ? (
          <div className="pt-setup-illegal">
            <b>{t("illegal")}</b>
            <ul>
              {recommended.problems.map((problem, index) => (
                <li key={index}>
                  {t("custom.problem." + (isString(problem) ? problem : problem.code))}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </div>
    );
  };

  const roleCard = (role: Role) => {
    const selected = state.setup.roles.includes(role.id);
    const allowed = inPool(role.id) || isCustom || poolMode;
    const pressed = poolMode ? inPool(role.id) : selected;

    return (
      <button
        key={role.id}
        type="button"
        className={[
          "pt-setup-role",
          pressed ? "is-on" : "is-off",
          allowed ? "" : "is-locked",
          isCustom && inPool(role.id) && !pressed ? "is-pool" : "",
        ]
          .filter(Boolean)
          .join(" ")}
        data-setup-role={role.id}
        data-team={role.team}
        aria-pressed={pressed}
        disabled={!allowed}
        title={allowed ? "" : t("bag.roleOutside")}
        onClick={() => (poolMode ? togglePoolRole(role.id) : toggleRole(role.id))}
      >
        <img src={ports.roles.image(role)} alt="" />
        <span>
          <b>{role.name}</b>
          <small>{role.ability || ""}</small>
          <em>
            {t(role.team)} · {role.edition}
          </em>
        </span>
      </button>
    );
  };

  const manualMarkup = () => {
    const left = count - state.setup.roles.length;

    return (
      <div className="pt-setup-manual" data-setup-manual="">
        <div className="pt-setup-toolbar">
          <p className="pt-setup-meta">
            <b>{t("bag.remaining", { n: left })}</b> ·{" "}
            {t("bag.selected", { n: state.setup.roles.length })}
          </p>
          <div className="pt-setup-actions">
            <Button
              variant="secondary"
              data-setup-act="clear"
              onClick={() => {
                if (!confirmSetupEdit()) return;

                const result = sendUndoable({
                  roles: [],
                  bluffs: [],
                  drunkShownId: null,
                  lunaticShownId: null,
                  evilTwinGoodId: null,
                });

                setSwapFrom(null);
                setBagError(
                  result.status === "allowed" ? "" : commandRejectionText(result) || t("illegal"),
                );
              }}
            >
              {t("clearBag")}
            </Button>
            <Button
              variant="ghost"
              data-setup-act="undo"
              disabled={!undoApplies()}
              onClick={undoBag}
            >
              {t("undo")}
            </Button>
            <Button variant="secondary" data-setup-act="repair" onClick={applyRepair}>
              {t("bag.fix")}
            </Button>
            {isCustom ? (
              <Button
                variant={poolMode ? "primary" : "secondary"}
                data-setup-act="edit-pool"
                aria-pressed={poolMode}
                onClick={() => {
                  setPoolMode((value) => !value);
                  setTab("manual");
                }}
              >
                {poolMode ? t("bag.poolDone") : t("bag.editPool")}
              </Button>
            ) : null}
          </div>
        </div>
        <Field id="pt-setup-search" label={t("bag.search")}>
          <input
            type="search"
            data-setup-search=""
            placeholder={t("bag.search")}
            value={search}
            onChange={(event) => setSearch(event.target.value)}
          />
        </Field>
        <div
          className="pt-setup-selected"
          aria-label={t("bag.selected", { n: state.setup.roles.length })}
        >
          {state.setup.roles.length ? (
            state.setup.roles.map((id) => {
              const role = roleOf(id);

              return (
                <button
                  key={id}
                  type="button"
                  className="pt-setup-chip"
                  data-setup-selected-role={id}
                  data-team={role.team}
                  title={t("bag.remove")}
                  onClick={() => (poolMode ? togglePoolRole(id) : toggleRole(id))}
                >
                  <img src={ports.roles.image(role)} alt="" />
                  <span>{role.name}</span>
                  <span aria-hidden="true">×</span>
                </button>
              );
            })
          ) : (
            <p className="pt-setup-note">{t("bag.noneSelected")}</p>
          )}
        </div>
        {poolMode ? <p className="pt-setup-pool-hint">{t("bag.poolHint")}</p> : null}
        {searchedRoles.length ? (
          <div className="pt-setup-role-groups">
            {searchedRoles.map((group) => {
              const got = gotCounts[group.team];
              const want = selectedComposition[group.team];
              const delta = got - want;

              return (
                <section
                  key={group.team}
                  className="pt-setup-role-group"
                  data-team-group={group.team}
                >
                  <header>
                    <h3>{t(group.team)}</h3>
                    <span className={delta === 0 ? "pt-setup-ok" : "pt-setup-bad"}>
                      {got}/{want}
                      {delta === 0 ? "" : delta > 0 ? ` +${delta}` : ` ${delta}`}
                    </span>
                  </header>
                  <div className="pt-setup-role-grid">{group.roles.map(roleCard)}</div>
                </section>
              );
            })}
          </div>
        ) : (
          <p className="pt-setup-note" data-setup-search-empty="">
            {t("partitura.setupSearchEmpty")}
          </p>
        )}
      </div>
    );
  };

  const randomMarkup = () => (
    <div className="pt-setup-random" data-setup-random="">
      <div className="pt-setup-toolbar">
        <div>
          <h3>{t("random.rolled")}</h3>
          <p className="pt-setup-note">
            {t("legalRandom")} {rolled.length ? t("random.hint") : t("random.empty")}
          </p>
        </div>
        <Button
          variant="primary"
          data-setup-act="random-bag"
          onClick={() => {
            setSwapFrom(null);
            const bag = tryRandomBag(count);

            if (bag) applyBag(bag);
          }}
        >
          {rolled.length ? t("random.rerollAll") : t("randomBag")}
        </Button>
      </div>
      {rolled.map((group) => {
        const target = group.roles.find((role) => role.id === swapFrom) ?? null;
        const options = target ? swapOptionsFor(state, target.id) : [];

        return (
          <section key={group.team} data-rolled-team={group.team}>
            <header className="pt-setup-role-group-head">
              <h4>{t(group.team)}</h4>
              <span>{group.roles.length}</span>
            </header>
            <div className="pt-setup-role-grid">
              {group.roles.map((role) => {
                const open = swapFrom === role.id;

                return (
                  <button
                    key={role.id}
                    type="button"
                    className={`pt-setup-role${open ? " is-open" : ""}`}
                    data-setup-rolled={role.id}
                    aria-expanded={open}
                    onClick={() => setSwapFrom(open ? null : role.id)}
                  >
                    <img src={ports.roles.image(role)} alt="" />
                    <span>
                      <b>{role.name}</b>
                      <small>{role.ability}</small>
                    </span>
                  </button>
                );
              })}
            </div>
            {target ? (
              <div className="pt-setup-swap" data-setup-swap-from={target.id}>
                <div className="pt-setup-toolbar">
                  <b>{t("random.swapFor", { role: target.name })}</b>
                  <div className="pt-setup-actions">
                    <Button
                      variant="secondary"
                      data-setup-act="reroll-role"
                      disabled={!options.length}
                      onClick={() => rerollRole(target.id)}
                    >
                      {t("random.reroll")}
                    </Button>
                    <Button variant="ghost" onClick={() => setSwapFrom(null)}>
                      {t("cancel")}
                    </Button>
                  </div>
                </div>
                {options.length ? (
                  <div className="pt-setup-role-grid">
                    {options.map((id) => {
                      const role = roleOf(id);

                      return (
                        <button
                          key={id}
                          type="button"
                          className="pt-setup-role"
                          data-setup-swap-to={id}
                          onClick={() => swapRole(target.id, id)}
                        >
                          <img src={ports.roles.image(role)} alt="" />
                          <span>
                            <b>{role.name}</b>
                            <small>{role.ability}</small>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                ) : (
                  <p className="pt-setup-note">{t("random.noSwap")}</p>
                )}
              </div>
            ) : null}
          </section>
        );
      })}
    </div>
  );

  const revolutionaryMarkup = () => {
    if (!hasRevolutionary(state.script)) return null;

    return (
      <section className="pt-setup-revolutionary" aria-labelledby="pt-revolutionary-title">
        <h2 id="pt-revolutionary-title">{t("revolutionarySetup")}</h2>
        <p>{t("revolutionarySetupHint")}</p>
        {state.setup.revolutionaryManual ? (
          <>
            <span data-setup-revolutionary-manual="">{t("revolutionaryManualSelected")}</span>
            <Button
              variant="secondary"
              data-setup-revolutionary-remove=""
              disabled={state.phase !== "setup"}
              onClick={() => run({ revolutionaryManual: false })}
            >
              {t("revolutionaryRemove")}
            </Button>
          </>
        ) : state.setup.revolutionary ? (
          <>
            <span data-setup-revolutionary-pair="">
              {state.setup.revolutionary.pair
                .map((id) => state.players[id]?.name || String(state.players[id]?.seat ?? id))
                .join(" + ")}{" "}
              —{" "}
              {t(
                state.setup.revolutionary.spyAsGood
                  ? "revolutionarySpyOption"
                  : "revolutionaryConsent",
              )}
            </span>
            <Button
              variant="secondary"
              data-setup-revolutionary-remove=""
              disabled={state.phase !== "setup"}
              onClick={() => {
                run({ revolutionary: null });
                setRevolutionaryConsentKey(null);
              }}
            >
              {t("revolutionaryRemove")}
            </Button>
          </>
        ) : (
          <>
            {automaticRevolutionary(state.script) ? (
              <>
                <Field id="pt-revolutionary-start" label={t("revolutionaryPair")}>
                  <select
                    data-setup-revolutionary-start=""
                    disabled={state.phase !== "setup"}
                    value={revolutionaryStart}
                    onChange={(event) => {
                      setRevolutionaryStart(event.target.value);
                      setRevolutionaryConsentKey(null);
                    }}
                  >
                    <option value="">{t("ui.choosePlayer")}</option>
                    {state.order.map((id, index) => {
                      const next = state.order[(index + 1) % state.order.length]!;

                      return (
                        <option value={id} key={id}>
                          {state.players[id]?.name || index + 1} +{" "}
                          {state.players[next]?.name || ((index + 1) % state.order.length) + 1}
                        </option>
                      );
                    })}
                  </select>
                </Field>
                {state.script.id === "comradedemon" ? (
                  <label className="pt-setup-check">
                    <input
                      type="checkbox"
                      data-setup-revolutionary-spy=""
                      checked={revolutionarySpy}
                      disabled={state.phase !== "setup"}
                      onChange={(event) => {
                        setRevolutionarySpy(event.target.checked);
                        setRevolutionaryConsentKey(null);
                      }}
                    />{" "}
                    {t("revolutionarySpyOption")}
                  </label>
                ) : null}
                <label className="pt-setup-check">
                  <input
                    type="checkbox"
                    data-setup-revolutionary-consent=""
                    checked={revolutionaryConsent}
                    disabled={state.phase !== "setup"}
                    onChange={(event) =>
                      setRevolutionaryConsentKey(event.target.checked ? consentKey : null)
                    }
                  />{" "}
                  {t("revolutionaryConsent")}
                </label>
                <Button
                  variant="primary"
                  data-setup-revolutionary-confirm=""
                  disabled={
                    state.phase !== "setup" ||
                    !revolutionaryStart ||
                    !revolutionaryConsent ||
                    !state.order.includes(revolutionaryStart)
                  }
                  onClick={() => {
                    const index = state.order.indexOf(revolutionaryStart);

                    if (index < 0 || !revolutionaryConsent) return;

                    const revolutionary: NonNullable<BagPatch["revolutionary"]> = {
                      pair: [revolutionaryStart, state.order[(index + 1) % state.order.length]!],
                      consentConfirmed: true,
                    };

                    if (state.script.id === "comradedemon" && revolutionarySpy)
                      revolutionary.spyAsGood = true;
                    run({ revolutionary });
                  }}
                >
                  {t("revolutionaryConfirm")}
                </Button>
              </>
            ) : null}
            <Button
              variant="secondary"
              data-setup-revolutionary-manual-choice=""
              disabled={state.phase !== "setup"}
              onClick={() => run({ revolutionaryManual: true, revolutionary: null })}
            >
              {t("revolutionaryManualChoice")}
            </Button>
          </>
        )}
        <span>{t("revolutionaryManualRemaining")}</span>
      </section>
    );
  };

  const modifiersMarkup = () => {
    if (!showModifiers) return null;

    return (
      <div className="pt-setup-modifiers" data-setup-modifiers="">
        {state.setup.roles.includes("godfather") ? (
          <div className="pt-setup-modifier" data-setup-modifier="godfather">
            <span className="pt-setup-label">{t("godfatherSetup")}</span>
            <div className="pt-setup-actions">
              {([1, -1] as const).map((value) => (
                <Button
                  key={value}
                  variant={shiftOf(state) === value ? "primary" : "secondary"}
                  data-setup-godfather={value}
                  aria-pressed={shiftOf(state) === value}
                  onClick={() => {
                    if (!confirmSetupEdit()) return;
                    run({ godfatherOutsider: value });
                  }}
                >
                  {value === 1 ? t("godfatherPlus") : t("godfatherMinus")}
                </Button>
              ))}
            </div>
            <p className="pt-setup-note">{t("godfatherHint")}</p>
          </div>
        ) : null}
        {state.setup.roles.includes("balloonist") ||
        state.setup.marionetteShownId === "balloonist" ? (
          <div className="pt-setup-modifier" data-setup-modifier="balloonist">
            <span className="pt-setup-label">{t("balloonistSetup")}</span>
            <div className="pt-setup-actions">
              {([0, 1] as const).map((value) => (
                <Button
                  key={value}
                  variant={balloonistShiftOf(state) === value ? "primary" : "secondary"}
                  data-setup-balloonist={value}
                  aria-pressed={balloonistShiftOf(state) === value}
                  onClick={() => {
                    if (!confirmSetupEdit()) return;
                    run({ balloonistOutsider: value });
                  }}
                >
                  {value === 1 ? t("balloonistPlus") : t("balloonistZero")}
                </Button>
              ))}
            </div>
            <p className="pt-setup-note">{t("balloonistHint")}</p>
          </div>
        ) : null}
      </div>
    );
  };

  return (
    <div className="pt-setup" data-partitura-setup="">
      <section
        className="pt-panel pt-setup-hero"
        data-setup-panel="hero"
        aria-labelledby="pt-setup-title"
      >
        <div className="pt-setup-hero-copy">
          <p className="pt-kicker">{t("partitura.setupKicker")}</p>
          <h1 id="pt-setup-title" className="pt-setup-title">
            {state.script ? state.script.name : t("scriptCustom")}
          </h1>
          <p className="pt-hero-sub">
            {isOfficial ? t("scriptOfficial") : t("scriptCustom")} · {count} {t("players")}
          </p>
          <div className="pt-hero-summary" data-setup-hero-summary="">
            <span className="pt-tag">{t("partitura.setupScreenChip")}</span>
            {SETUP_TEAMS.map((team) => (
              <span
                key={team}
                className={`pt-tag pt-team-pill pt-team-pill--${team}`}
                data-setup-chip={team}
              >
                <span className="pt-team-dot" aria-hidden="true" />
                {t(team)} {gotCounts[team]}
              </span>
            ))}
          </div>
        </div>
        <div className="pt-setup-hero-cta">
          {state.phase === "setup" ? (
            <Button
              variant="primary"
              block
              data-setup-act="deal"
              disabled={!legal}
              aria-describedby={legal ? undefined : "pt-setup-reasons"}
              onClick={deal}
            >
              {t("deal")}
            </Button>
          ) : (
            <a
              className="pt-btn pt-btn--primary pt-btn--block"
              data-setup-go="seat"
              href={ports.router.path("seat")}
            >
              {t("partitura.seatTitle")}
            </a>
          )}
          {state.phase === "setup" && errors.length ? (
            <ul className="pt-reason-list" id="pt-setup-reasons" role="alert">
              {errors.slice(0, 6).map((error, index) => (
                <li key={error.code + ":" + index} data-setup-error={error.code}>
                  {setupProblemTextFor(state, error, teamOf, (id) => roleOf(id).name)}
                </li>
              ))}
              {errors.length > 6 ? (
                <li>{t("partitura.moreReasons", { count: errors.length - 6 })}</li>
              ) : null}
            </ul>
          ) : (
            <p className="pt-setup-note">{t("partitura.setupCtaHint")}</p>
          )}
          <nav
            className="pt-setup-next"
            aria-label={t("partitura.setupNextTitle")}
            data-setup-next-nav=""
          >
            <a href={ports.router.path("secrets")} data-setup-next="secrets">
              {t("secrets")} →
            </a>
            <a href={ports.router.path("seat")} data-setup-next="seat">
              {t("partitura.seatTitle")} →
            </a>
          </nav>
        </div>
      </section>

      {hasGame ? (
        <div className="pt-setup-banner pt-setup-banner--warn" data-setup-banner="redeal">
          <b>{t("warning")}:</b>{" "}
          {redealBlocked ? t("bag.redealBlocked") : `${t("dealAgain")}. ${t("newGame")}.`}
        </div>
      ) : null}

      {mixed || scriptHasCharacters(state.script) ? (
        <div
          className={`pt-setup-banner ${manualOnly ? "pt-setup-banner--warn" : "pt-setup-banner--info"}`}
          data-setup-banner="mixed"
        >
          <b>{t("warning")}:</b>{" "}
          {mixed && !scriptHasCharacters(state.script)
            ? manualOnly
              ? t("manualOnlyWarning")
              : t("bag.mixWarning")
            : t("manualOnlyWarning")}
          <label className="pt-setup-check">
            <input
              type="checkbox"
              data-setup-manual-only=""
              checked={manualOnly}
              disabled={scriptHasCharacters(state.script)}
              onChange={(event) => {
                if (!confirmSetupEdit()) return;
                run(setManualOnlyPatch(state, event.target.checked));
              }}
            />{" "}
            {t("manualOnlyToggle")}
          </label>
        </div>
      ) : null}

      {revolutionaryMarkup()}

      {bagError ? (
        <p className="pt-setup-alert" role="alert" data-setup-bag-error="">
          {bagError}
        </p>
      ) : null}
      {dealError ? (
        <p className="pt-setup-alert" role="alert" data-setup-deal-error="">
          {dealError}
        </p>
      ) : null}
      {state.storageError ? (
        <p className="pt-setup-alert" role="alert">
          {t("storageError")}: {state.storageError}
        </p>
      ) : null}

      <div className="pt-setup-grid" data-setup-grid="">
        <div className="pt-setup-stack">
          <section
            className="pt-panel"
            data-setup-panel="script"
            aria-labelledby="pt-setup-script-title"
          >
            <header className="pt-panel__head">
              <div className="pt-panel__heading">
                <h2 id="pt-setup-script-title" className="pt-panel__title">
                  {t("script")}
                </h2>
              </div>
              <div className="pt-panel__actions">
                <span className="pt-tag">
                  {t("partitura.setupScriptCount", { count: OFFICIAL_SCRIPTS.length })}
                </span>
                <ScriptDialog
                  ports={ports}
                  state={state}
                  onApply={(script) => {
                    const changed = applyScript(script);

                    if (changed) setSwapFrom(null);

                    return changed;
                  }}
                />
              </div>
            </header>
            <div className="pt-setup-scenarios" role="group" aria-label={t("script")}>
              {SCENARIO_TABS.map((key) => {
                const official = OFFICIAL_SCRIPTS.find((entry) => entry.id === key);
                const current = isOfficial ? state.script.id : "custom";

                return (
                  <button
                    key={key}
                    type="button"
                    className="pt-setup-scenario"
                    data-setup-scenario={key}
                    aria-pressed={current === key}
                    onClick={() => selectScenario(key)}
                  >
                    <span>{key === "custom" ? t("scriptCustom") : official?.name || ""}</span>
                    {official?.status ? (
                      <small>{t(official.status === "beta" ? "statusBeta" : "statusAlpha")}</small>
                    ) : null}
                    {official ? <kbd>{official.roleCount}</kbd> : null}
                  </button>
                );
              })}
            </div>
            {scriptHasCharacters(state.script) ? null : (
              <ScriptSupport ports={ports} script={state.script} />
            )}
          </section>

          <section
            className="pt-panel"
            data-setup-panel="composition"
            aria-labelledby="pt-setup-composition-title"
          >
            <header className="pt-panel__head">
              <div className="pt-panel__heading">
                <h2 id="pt-setup-composition-title" className="pt-panel__title">
                  {t("composition")}
                </h2>
              </div>
              <div className="pt-panel__actions">
                <span className="pt-tag">
                  {MIN}–{MAX} {t("players")}
                </span>
              </div>
            </header>
            <div className="pt-setup-count-row">
              <div className="pt-setup-count-control">
                <button
                  type="button"
                  className="pt-step-btn"
                  data-setup-act="count-minus"
                  aria-label={t("ui.fewer")}
                  disabled={count <= MIN}
                  onClick={() => setCount(count - 1)}
                >
                  −
                </button>
                <b className="pt-setup-count-val" data-setup-count="" aria-live="off">
                  {count}
                </b>
                <button
                  type="button"
                  className="pt-step-btn"
                  data-setup-act="count-plus"
                  aria-label={t("ui.more")}
                  disabled={count >= MAX}
                  onClick={() => setCount(count + 1)}
                >
                  +
                </button>
              </div>
              <div className="pt-setup-comp-lines">
                <p className="pt-setup-comp-line">
                  {t("partitura.compCurrent", { composition: teamSummary(gotCounts) })}
                </p>
                <p className={`pt-setup-comp-line${compositionMatches ? "" : " is-off"}`}>
                  {t("partitura.compRecommended", {
                    count,
                    composition: teamSummary(selectedComposition),
                  })}
                  {compositionMatches ? t("partitura.compMatches") : t("partitura.compCustom")}
                </p>
              </div>
            </div>
            <div className="pt-setup-composition">
              {SETUP_TEAMS.map((team) => {
                const got = gotCounts[team];
                const need = selectedComposition[team];

                return (
                  <div
                    key={team}
                    className="pt-setup-composition-cell"
                    data-setup-composition={team}
                  >
                    <span>{t(team)}</span>
                    <b className={got === need ? "" : "pt-setup-bad"}>
                      {got}/{need}
                    </b>
                  </div>
                );
              })}
            </div>
            {modifiersMarkup()}
            <div className="pt-setup-status" data-setup-status-block="">
              {statusMarkup()}
            </div>
            <p className="pt-setup-note">{t("partitura.setupCountHint")}</p>
          </section>
        </div>

        <div className="pt-setup-stack">
          <section
            className="pt-panel pt-setup-bag"
            data-setup-panel="bag"
            aria-labelledby="pt-setup-bag-title"
          >
            <header className="pt-panel__head">
              <div className="pt-panel__heading">
                <h2 id="pt-setup-bag-title" className="pt-panel__title">
                  {t("partitura.setupBagTitle")}
                </h2>
              </div>
              <div className="pt-panel__actions">
                <span className="pt-setup-count" data-setup-total="">
                  {state.setup.roles.length}/{count}
                </span>
                <LibraryDialog
                  ports={ports}
                  state={state}
                  send={send}
                  onLoaded={(kind) => {
                    setSwapFrom(null);
                    setTab("manual");
                    setPoolMode(kind === "pool");
                    setBagError("");
                  }}
                />
              </div>
            </header>
            <div className="pt-setup-tabs" role="tablist" aria-label={t("partitura.setupBagTitle")}>
              {(["recommended", "manual", "random"] as const).map((key) => (
                <button
                  key={key}
                  type="button"
                  role="tab"
                  aria-selected={tab === key}
                  data-setup-tab={key}
                  className={`pt-setup-tab${tab === key ? " is-active" : ""}`}
                  onClick={() => {
                    setTab(key);
                    setPoolMode(false);
                  }}
                >
                  {t("tab." + key)}
                </button>
              ))}
            </div>
            {tab === "recommended" ? recommendedMarkup() : null}
            {tab === "manual" ? manualMarkup() : null}
            {tab === "random" ? randomMarkup() : null}
          </section>
        </div>
      </div>

      <PreviewDialog
        ports={ports}
        state={state}
        entry={preview}
        onClose={() => setPreview(null)}
        onApply={(entry) => {
          setPreview(null);
          applyBag(entry);
        }}
      />
      {isBmrScript(state.script) || isSnvScript(state.script) ? (
        <p className="pt-setup-note">
          {t(isBmrScript(state.script) ? "bmrHostWarning" : "svHostWarning")}
        </p>
      ) : null}
    </div>
  );
}
