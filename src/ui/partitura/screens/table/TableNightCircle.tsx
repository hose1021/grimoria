// The Partitura table circle: seats placed on a round board with candidate-3
// actor, selected, vote, ghost-vote, dead and impairment states. It renders
// state only; every click goes back to the room's production handlers.
import { useEffect, useState } from "react";
import { orderedPlayers } from "../../../../core/model/state.ts";
import type { GameState } from "../../../../core/model/types.ts";
import {
  seatProjection,
  tableProjection,
  targetSeatBlockReason,
} from "../../../../application/read-models/table.ts";
import type { SeatBlockReason } from "../../../../application/read-models/table.ts";
import type { ShellPorts } from "../../../ports.ts";
import type { TableDrafts } from "../../../screens/table/drafts.ts";
import {
  displayName,
  hasGoodDemonBadge,
  roleNameOf,
  stepTitle,
} from "../../../screens/table/helpers.ts";
import { seatBadges, SEAT_BADGE_KEY } from "../../../screens/table/ring.ts";
import { draftKeyForStep } from "./table-night.ts";

function useRingWidth() {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  useEffect(() => {
    if (!node) return;

    const apply = (next: number) => {
      if (next <= 0) return;
      setWidth((previous) => (previous === next ? previous : next));
    };

    apply(node.getBoundingClientRect().width);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];

      if (entry) apply(entry.contentRect.width);
    });

    observer.observe(node);

    return () => observer.disconnect();
  }, [node]);

  return { ref: setNode, width: width || 390 };
}

interface CirclePlacement {
  x: number;
  y: number;
  z: number;
  side: "above" | "below";
}

function circlePlacement(index: number, count: number): CirclePlacement {
  const angle = ((-90 + index * (360 / Math.max(1, count))) * Math.PI) / 180;

  return {
    x: Number((50 + 40 * Math.cos(angle)).toFixed(2)),
    y: Number((50 + 40 * Math.sin(angle)).toFixed(2)),
    z: count - index,
    side: Math.sin(angle) > 0 ? "below" : "above",
  };
}

function circleLabelMaxWidth(placements: CirclePlacement[], index: number, width: number): number {
  const seat = placements[index];

  if (!seat) return 120;
  const x = (seat.x / 100) * width;
  const y = (seat.y / 100) * width;
  let edge = Math.max(44, 2 * Math.min(x, width - x) - 4);
  let neighbour = 132;

  for (const other of placements) {
    if (other === seat || other.side !== seat.side) continue;
    const otherX = (other.x / 100) * width;
    const otherY = (other.y / 100) * width;
    const dx = Math.abs(x - otherX);
    const dy = Math.abs(y - otherY);

    if (dy < 78 && dx > 20) neighbour = Math.min(neighbour, dx - 6);
  }

  edge = Math.min(edge, neighbour);

  return Math.max(44, Math.floor(edge));
}

const TEAM_TEXT = {
  townsfolk: "pt-team--good",
  outsider: "pt-team--out",
  minion: "pt-team--evil",
  demon: "pt-team--evil",
  traveller: "pt-team--gold",
} as const;

type TeamKey = keyof typeof TEAM_TEXT;

function isTeamKey(team: string): team is TeamKey {
  return Object.hasOwn(TEAM_TEXT, team);
}

function teamClass(team: string): string {
  return isTeamKey(team) ? TEAM_TEXT[team] : "";
}

function blockReasonText(
  reason: SeatBlockReason,
  state: GameState,
  playerId: string,
  ports: ShellPorts,
): string {
  const t = ports.strings.t;
  const player = state.players[playerId];

  if (reason === "self") return t("error.40");

  if (reason === "traveller") return t("error.traveller-dreamer");

  if (reason === "alive-only") return t("error.55");

  if (reason === "holder") return t("partitura.tableSeatReasonHolder");

  if (reason === "registers-alive") return t("partitura.tableSeatReasonRegistersAlive");

  return t("ui.previousTargetBlocked", {
    name: player ? displayName(player, t) : playerId,
  });
}

export interface TableNightCircleProps {
  state: GameState;
  ports: ShellPorts;
  drafts: TableDrafts;
  onSelectSeat(playerId: string): void;
  selectedId?: string | null;
}

export function TableNightCircle({
  state,
  ports,
  drafts,
  onSelectSeat,
  selectedId,
}: TableNightCircleProps) {
  const t = ports.strings.t;
  const players = orderedPlayers(state);
  const { ref: ringRef, width } = useRingWidth();
  const projection = tableProjection(state);
  const step = projection.pendingDemonChange ? null : projection.step;
  const targetStep = state.phase === "night" && step && step.targetMode !== "none" ? step : null;
  const draftKey = targetStep ? draftKeyForStep(state, targetStep) : "";
  const selectedTargets = targetStep ? (drafts.targets.get(draftKey) ?? []) : [];
  const pairMode = targetStep?.targetMode === "two";
  const dayPhase = state.phase === "day" || state.phase === "over";

  const nomination = dayPhase
    ? (state.day.nominations.find((entry) => entry.id === state.day.activeNominationId) ??
      state.day.nominations[state.day.nominations.length - 1])
    : undefined;

  const executedId = dayPhase ? (state.day.execution?.playerId ?? null) : null;
  const daySelectedId = dayPhase ? (selectedId ?? null) : null;
  const placements = players.map((_, index) => circlePlacement(index, players.length));

  const seats = players.map((player, index) => {
    const seat = seatProjection(state, player.id);
    const isDrunkRole = player.roleId === "drunk";
    const roleId = isDrunkRole ? player.shownRoleId : player.roleId;
    const role = roleId && (!isDrunkRole || roleId !== "drunk") ? ports.roles.byId(roleId) : null;
    const name = displayName(player, t);
    const roleName = role ? role.name : t("ui.unknown");
    const selectedIndex = targetStep ? selectedTargets.indexOf(player.id) : -1;
    const selectedTarget = selectedIndex !== -1;
    const dayNominee = Boolean(nomination && nomination.nomineeId === player.id);
    const dayExecution = daySelectedId === player.id || executedId === player.id;
    const selected = selectedTarget || dayNominee || dayExecution;
    const blockReason = targetStep ? targetSeatBlockReason(state, targetStep, player) : null;
    const disabled = blockReason !== null;
    const acting = step?.actorId === player.id;

    const minionIntro =
      step?.system === "minioninfo" &&
      Array.isArray(step.actorIds) &&
      step.actorIds.includes(player.id);

    const isActor = acting || minionIntro;
    const voted = Boolean(nomination?.votes.includes(player.id));
    const ghostVoted = Boolean(nomination?.deadVoters?.includes(player.id));
    const isDead = !player.alive;
    const ghostReady = dayPhase && isDead && player.voteToken && !ghostVoted;
    const ghostSpent = dayPhase && isDead && !player.voteToken && !ghostVoted;
    const isOn = dayPhase && (voted || ghostVoted);
    const isOff = disabled || ghostSpent;
    const voteCount = dayPhase ? state.day.voteCounts?.[player.id] : undefined;

    const reasonText = blockReason ? blockReasonText(blockReason, state, player.id, ports) : "";

    const badges = seatBadges({
      alive: player.alive,
      voteToken: player.voteToken,
      acting: isActor,
      nominated: dayNominee,
      drunkRole: isDrunkRole,
      impaired: seat.impaired && !isDrunkRole,
      drunk: seat.drunk && !isDrunkRole,
      poisoned: seat.poisoned && !isDrunkRole,
      protected: seat.protected,
      scheduledDeath: seat.scheduledDeath,
      registeredDead: seat.registeredDead,
    });

    const badgeSources: Partial<Record<(typeof badges)[number], string | null>> = {
      drunk: seat.drunkSourceRoleId,
      poison: seat.poisonSourceRoleId,
      protection: seat.protectionSourceRoleId,
    };

    const badgeLabels = badges.map((badge) => {
      const sourceRole = badgeSources[badge];
      const sourceName = sourceRole ? roleNameOf(sourceRole, ports.roles.byId) : "";

      return t(SEAT_BADGE_KEY[badge]) + (sourceName ? " · " + sourceName : "");
    });

    const goodDemon = hasGoodDemonBadge(player);

    const badgeText = [goodDemon ? t("ui.goodDemonBadge") : "", ...badgeLabels]
      .filter(Boolean)
      .join(", ");

    let flag = "";

    if (selected) {
      flag = pairMode && selectedIndex !== -1 ? String(selectedIndex + 1) : "✓";
    } else if (isOn) flag = ghostVoted ? "◆" : "✓";
    else if (ghostReady) flag = "◆";
    else if (isDead) flag = "†";

    const stateParts: string[] = [];

    if (isActor) stateParts.push(t("ui.activeSeat"));

    if (minionIntro) stateParts.push(t("minionInfo"));

    if (selected) {
      if (dayNominee) stateParts.push(t("ui.nominatedSeat"));
      else if (dayExecution) stateParts.push(t("ui.executionTargetHint"));
      else if (pairMode && selectedIndex !== -1)
        stateParts.push(t("partitura.tableSeatSelectedPair", { n: selectedIndex + 1 }));
      else stateParts.push(t("partitura.tableSeatSelected"));
    }

    if (voted) stateParts.push(t("partitura.tableSeatVoteCast"));

    if (ghostVoted) stateParts.push(t("ui.ghostVote"));

    if (voteCount !== undefined) stateParts.push(t("ui.seatVoteCount", { n: voteCount }));

    if (reasonText) stateParts.push(reasonText);

    const stateClasses = [
      "pt-seat",
      isActor ? "is-actor" : "",
      selected ? "is-selected" : "",
      isOn ? "is-on" : "",
      isOff ? "is-off" : "",
      ghostReady ? "is-ghost-ready" : "",
      isDead ? "is-dead" : "",
    ]
      .filter(Boolean)
      .join(" ");

    return {
      player,
      index,
      placement: placements[index]!,
      seat,
      role,
      name,
      roleName,
      selected,
      disabled,
      blockReason,
      reasonText,
      isActor,
      isDead,
      isOn,
      isOff,
      ghostReady,
      ghostSpent,
      ghostVoted,
      flag,
      badges,
      badgeLabels,
      goodDemon,
      badgeText,
      stateParts,
      stateClasses,
      voteCount,
      dayNominee,
      dayExecution,
      voteToken: player.voteToken,
    };
  });

  return (
    <>
      <div ref={ringRef} className="pt-ring" data-partitura-table-circle="" data-table-ring="">
        <div className="pt-ring-hub" data-table-hub="" aria-hidden="true" style={{ zIndex: 10 }}>
          <span className="pt-ring-kicker" data-hub-kicker="">
            {state.phase === "night"
              ? `${t("night")} ${state.night.number}`
              : state.phase === "day"
                ? `${t("day")} ${state.day.number}`
                : t("table")}
          </span>
          <b className="pt-ring-step" data-hub-step="">
            {projection.pendingDemonChange
              ? t("pendingHeir")
              : step
                ? stepTitle(step, ports.roles.byId, t)
                : state.phase === "day"
                  ? `${projection.living}/${projection.threshold}`
                  : t("ui.allDone")}
          </b>
          <span className="pt-ring-meta">
            {step
              ? (() => {
                  const actor = step.actorId ? state.players[step.actorId] : null;

                  return actor
                    ? `${displayName(actor, t)} · ${t("seatNumber", { seat: actor.seat })}`
                    : t("ui.activeSeat");
                })()
              : state.phase === "day"
                ? `${t("ui.aliveCount")} ${projection.living} · ${t("threshold")} ${projection.threshold}`
                : `${projection.progress.done} / ${projection.progress.total}`}
          </span>
        </div>
        {seats.map((seatState) => {
          const {
            player,
            placement,
            role,
            name,
            roleName,
            selected,
            disabled,
            reasonText,
            isActor,
            isDead,
            ghostVoted,
            flag,
            badges,
            badgeLabels,
            goodDemon,
            badgeText,
            stateParts,
            stateClasses,
            voteCount,
            blockReason,
            dayNominee,
            dayExecution,
          } = seatState;

          const side = placement.side;

          const label = [
            ...new Set(
              [String(player.seat), name, roleName, badgeText, ...stateParts]
                .join(", ")
                .split(", ")
                .filter(Boolean),
            ),
          ].join(", ");

          return (
            <button
              key={player.id}
              type="button"
              className={stateClasses}
              data-table-seat={player.id}
              data-seat-state={stateClasses.replace("pt-seat ", "")}
              data-selected={selected ? "true" : undefined}
              data-actor={isActor ? "true" : undefined}
              data-dead={isDead ? "true" : undefined}
              data-nominee={dayNominee ? "true" : undefined}
              data-execution-target={dayExecution ? "true" : undefined}
              data-vote={seatState.isOn ? (ghostVoted ? "ghost" : "cast") : undefined}
              data-ghost-vote={
                isDead
                  ? ghostVoted
                    ? "counted"
                    : seatState.voteToken
                      ? "ready"
                      : "spent"
                  : undefined
              }
              data-vote-count={voteCount === undefined ? undefined : String(voteCount)}
              data-disabled-reason={blockReason ?? undefined}
              data-target-step={targetStep ? targetStep.key : undefined}
              aria-pressed={selected ? true : targetStep ? false : undefined}
              aria-label={label}
              title={reasonText || undefined}
              disabled={disabled}
              onClick={() => onSelectSeat(player.id)}
              style={{ left: `${placement.x}%`, top: `${placement.y}%` }}
            >
              <span
                className="pt-seat-medallion"
                data-table-seat-number={player.seat}
                style={{ zIndex: 100 + placement.z }}
              >
                {role ? (
                  <img
                    className="pt-seat-art"
                    data-table-seat-role={role.id}
                    src={ports.roles.image(role)}
                    alt=""
                  />
                ) : (
                  <span className="pt-seat-fallback">{player.seat}</span>
                )}
                {!player.alive ? (
                  <span className="pt-seat-skull" aria-hidden="true">
                    †
                  </span>
                ) : null}
                {flag ? (
                  <span className="pt-seat-flag" data-table-seat-flag="" aria-hidden="true">
                    {flag}
                  </span>
                ) : null}
              </span>
              <span
                className={`pt-seat-label pt-seat-label--${side}`}
                style={{
                  zIndex: placement.z,
                  maxWidth: `${circleLabelMaxWidth(placements, seatState.index, width)}px`,
                }}
              >
                <b className="pt-seat-name" title={name}>
                  {name}
                </b>
                {role ? (
                  <span
                    className={`pt-seat-role ${teamClass(role.team)}`}
                    data-table-seat-role-name={role.id}
                  >
                    {roleName}
                  </span>
                ) : null}
                {goodDemon ? (
                  <span className="pt-seat-good" data-table-seat-good-demon="">
                    {t("ui.goodDemonBadge")}
                  </span>
                ) : null}
                {badges.length ? (
                  <span className="pt-seat-badges">
                    {badges.map((badge, badgeIndex) => (
                      <span
                        key={badge}
                        className="pt-badge"
                        data-table-seat-badge={badge}
                        data-tone={badge}
                      >
                        {badgeLabels[badgeIndex]}
                      </span>
                    ))}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
      <details className="pt-seat-alt-list" data-table-seat-fallback="">
        <summary>{t("partitura.tableSeatList")}</summary>
        <ol className="pt-seat-alt-list__list">
          {seats.map((seatState) => (
            <li key={seatState.player.id}>
              <button
                type="button"
                className={`pt-seat-alt ${seatState.stateClasses.replace("pt-seat", "").trim()}`}
                data-table-seat-list-item={seatState.player.id}
                data-seat-state={seatState.stateClasses.replace("pt-seat ", "")}
                aria-pressed={seatState.selected ? true : targetStep ? false : undefined}
                disabled={seatState.disabled}
                onClick={() => onSelectSeat(seatState.player.id)}
              >
                <b>
                  {seatState.player.seat} · {seatState.name}
                </b>
                <span className="pt-seat-alt__role">
                  {seatState.roleName}
                  {seatState.role ? ` · ${ports.strings.teamText(seatState.role.team)}` : ""}
                </span>
                {seatState.badgeText ? (
                  <span className="pt-seat-alt__badges">{seatState.badgeText}</span>
                ) : null}
                {seatState.reasonText ? (
                  <span className="pt-seat-alt__reason">{seatState.reasonText}</span>
                ) : null}
              </button>
            </li>
          ))}
        </ol>
      </details>
    </>
  );
}
