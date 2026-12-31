// Partitura's private table cards. They render a frozen handoff state on an
// opaque card, focus the safe control on mount and never read the live game.
import { useEffect, useRef } from "react";
import { roleTeam } from "../../../../core/model/rules.ts";
import type { GameState, NightStep } from "../../../../core/model/types.ts";
import type { PrivateReveal } from "../../../../core/model/reveal.ts";
import { tableProjection } from "../../../../application/read-models/table.ts";
import type { ShellPorts } from "../../../ports.ts";
import {
  cardRoleId,
  displayName,
  grimoireBadges,
  grimoirePairs,
  hostOnlyAcquiredSetup,
  hostOnlyInformation,
  roleNameOf,
  shownCardText,
  stepCardRoleId,
  stepTitle,
} from "../../../screens/table/helpers.ts";
import type { StepContext } from "../../../screens/table/step-context.ts";
import { isString } from "../../../../core/model/external.ts";
import { focusTableHandoff } from "./table-night.ts";

export type PrivateCardKind = "player" | "info" | "grimoire" | "bluffs" | "reveal";

export interface TablePrivateCardProps {
  state: GameState;
  ports: ShellPorts;
  kind: PrivateCardKind;
  handoffKey: string | null;
  context: StepContext | null;
  reveal: PrivateReveal | null;
  onClose(): void;
}

function usePrivateOverlayGuard<T extends HTMLElement>() {
  const ref = useRef<T>(null);

  useEffect(() => {
    const root = ref.current;

    if (!root) return;
    const shell = root.closest("[data-partitura-shell]");
    const main = root.closest("main");
    const container = main?.parentElement ?? shell;

    // SAFETY: the shell container renders only HTMLElement children (rail, topbar, main, dock).
    const outside = container
      ? ([...container.children].filter((child) => child !== main) as HTMLElement[])
      : [];

    const previous = outside.map((element) => element.inert);

    for (const element of outside) element.inert = true;

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== "Tab") return;

      const focusable = [
        ...root.querySelectorAll<HTMLElement>(
          'button:not(:disabled), a[href], input:not(:disabled), select:not(:disabled), textarea:not(:disabled), [tabindex]:not([tabindex="-1"])',
        ),
      ].filter((element) => element.getClientRects().length > 0);

      if (!focusable.length) {
        event.preventDefault();

        return;
      }

      const first = focusable[0]!;
      const last = focusable[focusable.length - 1]!;
      const active = document.activeElement;

      if (event.shiftKey && (active === first || !root.contains(active))) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && (active === last || !root.contains(active))) {
        event.preventDefault();
        first.focus();
      }
    };

    document.addEventListener("keydown", onKeyDown, true);

    return () => {
      document.removeEventListener("keydown", onKeyDown, true);
      outside.forEach((element, index) => {
        element.inert = previous[index] ?? false;
      });
    };
  }, []);

  return ref;
}

function PlayerCardBody({
  state,
  ports,
  playerId,
}: {
  state: GameState;
  ports: ShellPorts;
  playerId: string;
}) {
  const player = state.players[playerId];
  const roleId = cardRoleId(player);
  const role = roleId ? ports.roles.byId(roleId) : null;

  if (!player || !role) return null;
  const t = ports.strings.t;

  return (
    <div className="pt-private__body" data-table-private-player={player.id}>
      <img className="pt-private__art" src={ports.roles.image(role)} alt="" />
      <p className="pt-private__kicker">
        {displayName(player, t)} · {ports.strings.teamText(role.team)}
      </p>
      <h2 className="pt-private__title" data-table-private-role={role.id}>
        {role.name}
      </h2>
      <p className="pt-private__text">{role.ability || ""}</p>
    </div>
  );
}

interface RoleCardText {
  title: string;
  roleId: string | null;
  text: string;
}

function roleCardText(
  state: GameState,
  ports: ShellPorts,
  step: NightStep,
  context: StepContext,
): RoleCardText {
  const t = ports.strings.t;
  const actor = step.actorId ? state.players[step.actorId] : null;
  const roleId = stepCardRoleId(actor, step, state);
  const role = roleId ? ports.roles.byId(roleId) : null;
  const shown = context.given ?? context.info;

  const text = shownCardText(
    state,
    step,
    shown,
    context.given,
    context.derived.actorImpaired || Boolean(step.impaired) || Boolean(context.given?.impaired),
    ports.roles.byId,
    t,
  );

  return {
    title: role ? role.name : stepTitle(step, ports.roles.byId, t),
    roleId,
    text,
  };
}

function GenericInfoBody({
  state,
  ports,
  step,
  context,
}: {
  state: GameState;
  ports: ShellPorts;
  step: NightStep;
  context: StepContext;
}) {
  const t = ports.strings.t;
  const generic = step.system === "minioninfo" || step.system === "demoninfo" ? step.system : null;

  if (!generic) return null;

  const players = state.order
    .map((id) => state.players[id])
    .filter((player): player is NonNullable<typeof player> => Boolean(player));

  const actorIds = Array.isArray(step.actorIds)
    ? step.actorIds.filter((id): id is string => isString(id))
    : [];

  const minions =
    generic === "minioninfo" && actorIds.length
      ? actorIds
          .map((id) => state.players[id])
          .filter((player): player is NonNullable<typeof player> => Boolean(player))
      : players.filter(
          (player) => roleTeam(player.roleId || "") === "minion" && player.roleId !== "marionette",
        );

  const marionetteId = context.info.marionetteId ?? step.marionetteId;

  const marionette =
    generic === "demoninfo" && isString(marionetteId) ? state.players[marionetteId] : null;

  const demon =
    (step.demonId ? state.players[step.demonId] : null) ??
    players.find((player) => roleTeam(player.roleId || "") === "demon");

  const demonRole = demon ? ports.roles.byId(demon.roleId || "") : null;

  const bluffIds =
    generic === "demoninfo"
      ? step.bluffs && step.bluffs.length
        ? step.bluffs
        : state.setup.bluffs || []
      : [];

  const bluffRoles = bluffIds.flatMap((id) => {
    const role = ports.roles.byId(String(id));

    return role ? [role] : [];
  });

  return (
    <div className="pt-private__body" data-table-private-generic={generic}>
      {generic === "demoninfo" && demonRole ? (
        <img className="pt-private__art" src={ports.roles.image(demonRole)} alt="" />
      ) : null}
      <p className="pt-private__kicker">
        {t("night")} {state.night.number}
      </p>
      <h2 className="pt-private__title" data-table-private-role={generic}>
        {t(generic === "demoninfo" ? "demonInfo" : "minionInfo")}
      </h2>
      {generic === "demoninfo" && demon && demonRole ? (
        <p className="pt-private__kicker">
          {displayName(demon, t)} · {demonRole.name}
        </p>
      ) : null}
      {generic === "minioninfo" && demon ? (
        <p className="pt-private__kicker" data-table-private-demon>
          {t("demonInfo")}: {displayName(demon, t)}
        </p>
      ) : null}
      <div className="pt-private__list" data-table-private-minions>
        <span className="pt-private__label">{t("minionInfo")}</span>
        <ul className="pt-private__seats">
          {minions.map((player) => (
            <li key={player.id}>
              <span>{player.seat}</span>
              <b>{displayName(player, t)}</b>
            </li>
          ))}
        </ul>
        {marionette ? (
          <p className="pt-private__text" data-table-private-marionette>
            {t("marionetteReveal", { name: displayName(marionette, t) })}
          </p>
        ) : null}
      </div>
      {generic === "demoninfo" && bluffRoles.length ? (
        <div className="pt-private__list" data-table-private-bluffs>
          <span className="pt-private__label">{t("bluffs")}</span>
          <div className="pt-private__tokens">
            {bluffRoles.map((bluff) => (
              <span key={bluff.id} className="pt-private__token">
                <img src={ports.roles.image(bluff)} alt="" />
                {bluff.name}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function LunaticInfoBody({
  state,
  ports,
  step,
  context,
}: {
  state: GameState;
  ports: ShellPorts;
  step: NightStep;
  context: StepContext;
}) {
  const t = ports.strings.t;
  const actor = step.actorId ? state.players[step.actorId] : null;
  const mask = actor?.shownRoleId ? ports.roles.byId(actor.shownRoleId) : null;

  const bluffIds = (
    state.setup.lunaticBluffs?.length
      ? state.setup.lunaticBluffs
      : state.bluffs?.length
        ? state.bluffs
        : state.setup.bluffs
  ).map(String);

  const bluffRoles = bluffIds.flatMap((id) => {
    const role = ports.roles.byId(id);

    return role ? [role] : [];
  });

  const minions = context.selected.flatMap((id) => {
    const player = state.players[id];

    return player ? [player] : [];
  });

  return (
    <div
      className="pt-private__body"
      data-table-private-generic="lunatic"
      data-table-private-lunatic=""
    >
      {mask ? <img className="pt-private__art" src={ports.roles.image(mask)} alt="" /> : null}
      <p className="pt-private__kicker">
        {t("night")} {state.night.number}
      </p>
      <h2 className="pt-private__title" data-table-private-role={mask?.id ?? "none"}>
        {t("demonInfo")}
      </h2>
      {actor && mask ? (
        <p className="pt-private__kicker" data-table-private-mask>
          {displayName(actor, t)} · {mask.name}
        </p>
      ) : null}
      <div className="pt-private__list" data-table-private-minions>
        <span className="pt-private__label">{t("minionInfo")}</span>
        <ul className="pt-private__seats">
          {minions.map((player) => (
            <li key={player.id}>
              <span>{player.seat}</span>
              <b>{displayName(player, t)}</b>
            </li>
          ))}
        </ul>
      </div>
      {bluffRoles.length ? (
        <div className="pt-private__list" data-table-private-bluffs>
          <span className="pt-private__label">{t("bluffs")}</span>
          <div className="pt-private__tokens">
            {bluffRoles.map((bluff) => (
              <span key={bluff.id} className="pt-private__token">
                <img src={ports.roles.image(bluff)} alt="" />
                {bluff.name}
              </span>
            ))}
          </div>
        </div>
      ) : null}
    </div>
  );
}

function InfoCardBody({
  state,
  ports,
  step,
  context,
}: {
  state: GameState;
  ports: ShellPorts;
  step: NightStep;
  context: StepContext;
}) {
  const t = ports.strings.t;

  if (step.roleId === "lunatic" && state.night.number === 1)
    return <LunaticInfoBody state={state} ports={ports} step={step} context={context} />;

  if (step.system === "minioninfo" || step.system === "demoninfo")
    return <GenericInfoBody state={state} ports={ports} step={step} context={context} />;

  const actor = step.actorId ? state.players[step.actorId] : null;
  const roleId = stepCardRoleId(actor, step, state);
  const role = roleId ? ports.roles.byId(roleId) : null;
  const card = roleCardText(state, ports, step, context);

  return (
    <div className="pt-private__body" data-table-private-info={step.key}>
      {role ? <img className="pt-private__art" src={ports.roles.image(role)} alt="" /> : null}
      <p className="pt-private__kicker">
        {t("night")} {state.night.number}
        {role ? ` · ${role.name}` : ""}
      </p>
      <h2 className="pt-private__title" data-table-private-role={card.roleId ?? step.key}>
        {card.title}
      </h2>
      <p className="pt-private__text" data-table-private-text>
        {card.text}
      </p>
    </div>
  );
}

function GrimoireCardBody({ state, ports }: { state: GameState; ports: ShellPorts }) {
  const t = ports.strings.t;

  const widow = tableProjection(state).step?.roleId === "widow";

  const players = state.order
    .map((id) => state.players[id])
    .filter((player): player is NonNullable<typeof player> => Boolean(player));

  const pairs = grimoirePairs(state, ports.roles.byId, t);

  return (
    <div className="pt-private__body pt-private__body--wide" data-table-private-grimoire="">
      <p className="pt-private__kicker">{widow ? t("ui.grimoire") : t("ui.spy")}</p>
      <p className="pt-private__text">{t(widow ? "ui.privateGrimoire" : "ui.spyOnly")}</p>
      <div className="pt-private__grimoire">
        {players.map((player) => {
          const role = player.roleId ? ports.roles.byId(player.roleId) : null;
          const badges = grimoireBadges(state, player, ports.roles.byId, t);

          return (
            <article
              key={player.id}
              className="pt-private__seat"
              data-table-private-seat={player.id}
            >
              <span className="pt-private__seat-num">{player.seat}</span>
              <div className="pt-private__seat-body">
                <b>{displayName(player, t)}</b>
                {role ? (
                  <span className="pt-private__seat-role" data-table-private-role={role.id}>
                    {role.name}
                  </span>
                ) : null}
                <small>
                  {role ? ports.strings.teamText(role.team) : "—"} ·{" "}
                  {player.alive ? t("ui.alive") : t("ui.dead")}
                </small>
                {badges.length ? (
                  <span className="pt-private__badges">
                    {badges.map((badge, index) => (
                      <span key={index} className="pt-private__badge">
                        {badge}
                      </span>
                    ))}
                  </span>
                ) : null}
              </div>
            </article>
          );
        })}
      </div>
      {pairs.length ? (
        <div className="pt-private__list" data-table-private-pairs>
          <span className="pt-private__label">{t("ui.grimoirePairs")}</span>
          <ul className="pt-private__pairs">
            {pairs.map((row) => (
              <li key={row.roleId}>
                {roleNameOf(row.roleId, ports.roles.byId)} · {row.holder}: {row.character} ·{" "}
                {row.names.join(t("ui.or"))}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </div>
  );
}

function BluffsCardBody({ state, ports }: { state: GameState; ports: ShellPorts }) {
  const t = ports.strings.t;
  const bluffs = state.bluffs && state.bluffs.length ? state.bluffs : state.setup.bluffs || [];

  return (
    <div className="pt-private__body" data-table-private-bluffs={bluffs.length ? "dealt" : "none"}>
      <h2 className="pt-private__title" data-table-private-bluffs-title>
        {t("ui.bluffs")}
      </h2>
      <div className="pt-private__tokens">
        {bluffs.length ? (
          bluffs.map((id) => {
            const role = ports.roles.byId(String(id));

            return role ? (
              <span key={role.id} className="pt-private__token" data-table-private-role={role.id}>
                <img src={ports.roles.image(role)} alt="" />
                {role.name}
              </span>
            ) : null;
          })
        ) : (
          <p className="pt-private__text" data-table-private-empty>
            {t("ui.noBluffs")}
          </p>
        )}
      </div>
    </div>
  );
}

function RevealBody({
  state,
  ports,
  reveal,
}: {
  state: GameState;
  ports: ShellPorts;
  reveal: PrivateReveal | null;
}) {
  const t = ports.strings.t;

  if (!reveal || !reveal.parts.length) return null;
  const recipient = reveal.recipientId ? state.players[reveal.recipientId] : null;

  return (
    <div className="pt-private__body" data-table-private-reveal="">
      {recipient ? (
        <p className="pt-private__kicker">
          {t("reveal.recipient")}: {displayName(recipient, t)}
        </p>
      ) : null}
      {reveal.parts.map((part, index) => {
        if (part.kind === "placard") {
          return (
            <p key={index} className="pt-private__placard" data-reveal-part="placard">
              {t("reveal.placard." + part.placard)}
            </p>
          );
        }

        if (part.kind === "alignment") {
          return (
            <p
              key={index}
              className="pt-private__placard"
              data-reveal-part="alignment"
              data-reveal-alignment={part.alignment}
            >
              {t(part.alignment)}
            </p>
          );
        }

        if (part.kind === "role") {
          const role = ports.roles.byId(part.roleId);

          return role ? (
            <span key={index} className="pt-private__token" data-reveal-part="role">
              <img src={ports.roles.image(role)} alt="" />
              {role.name}
            </span>
          ) : null;
        }

        const player = state.players[part.playerId];

        return player ? (
          <p key={index} className="pt-private__text" data-reveal-part="player">
            {t("seat")} {player.seat} · {displayName(player, t)}
          </p>
        ) : null;
      })}
    </div>
  );
}

export function TablePrivateCard({
  state,
  ports,
  kind,
  handoffKey,
  context,
  reveal,
  onClose,
}: TablePrivateCardProps) {
  const t = ports.strings.t;
  const overlayRef = usePrivateOverlayGuard<HTMLDivElement>();

  const step = handoffKey
    ? (state.night.queue.find((candidate) => candidate.key === handoffKey) ?? null)
    : null;

  useEffect(() => {
    focusTableHandoff(document, "private");
  }, [kind]);

  if (kind === "info") {
    if (!step || !context) return null;

    if (
      hostOnlyAcquiredSetup(step) ||
      hostOnlyInformation(context.info) ||
      hostOnlyInformation(context.given)
    )
      return null;
  }

  if (kind === "player" && (!handoffKey || !state.players[handoffKey])) return null;

  if (kind === "reveal" && (!reveal || !reveal.parts.length)) return null;

  const label =
    kind === "grimoire"
      ? t("ui.grimoire")
      : kind === "player"
        ? t("roleCard")
        : kind === "bluffs"
          ? t("ui.bluffs")
          : kind === "reveal"
            ? t("reveal.title")
            : t("showCard");

  return (
    <div
      ref={overlayRef}
      className="pt-private"
      role="dialog"
      aria-modal="true"
      aria-label={label}
      data-table-private={kind}
    >
      <div className="pt-private__card">
        {kind === "player" && handoffKey ? (
          <PlayerCardBody state={state} ports={ports} playerId={handoffKey} />
        ) : null}
        {kind === "info" && step && context ? (
          <InfoCardBody state={state} ports={ports} step={step} context={context} />
        ) : null}
        {kind === "grimoire" ? <GrimoireCardBody state={state} ports={ports} /> : null}
        {kind === "bluffs" ? <BluffsCardBody state={state} ports={ports} /> : null}
        {kind === "reveal" ? <RevealBody state={state} ports={ports} reveal={reveal} /> : null}
        <button
          className="pt-btn pt-btn--secondary pt-private__close"
          type="button"
          data-table-handoff-close=""
          data-act={kind === "grimoire" ? "hide-grimoire" : "hide-card"}
          onClick={onClose}
        >
          {kind === "grimoire" ? t("ui.hideGrimoire") : t("hideCard")}
        </button>
      </div>
    </div>
  );
}

export function TableCoveredCard({
  ports,
  message,
  onReturn,
}: {
  ports: ShellPorts;
  message: string | null;
  onReturn(): void;
}) {
  const t = ports.strings.t;
  const overlayRef = usePrivateOverlayGuard<HTMLDivElement>();

  useEffect(() => {
    focusTableHandoff(document, "covered");
  }, []);

  return (
    <div
      ref={overlayRef}
      className="pt-private pt-private--cover"
      role="dialog"
      aria-modal="true"
      aria-label={t("playerBack")}
      data-table-covered=""
    >
      <div className="pt-private__card">
        <p className="pt-private__kicker" data-handoff-covered="">
          {t("playerBack")}
        </p>
        <p className="pt-private__text">{t("playerWarning")}</p>
        {message ? (
          <p className="pt-alert" role="alert">
            {message}
          </p>
        ) : null}
        <button
          className="pt-btn pt-btn--primary pt-private__close"
          type="button"
          data-table-handoff-return=""
          data-act="return-host"
          onClick={onReturn}
        >
          {t("tableHandoffReturn")}
        </button>
      </div>
    </div>
  );
}
