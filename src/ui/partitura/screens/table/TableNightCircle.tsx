// The Partitura night circle: one stadium ring with the production seat
// geometry, status badges and target legality. It renders state only.
import { useEffect, useState } from "react";
import { orderedPlayers } from "../../../../core/model/state.ts";
import type { GameState } from "../../../../core/model/types.ts";
import {
  seatProjection,
  tableProjection,
  targetSeatDisabled,
} from "../../../../application/read-models/table.ts";
import type { ShellPorts } from "../../../ports.ts";
import type { TableDrafts } from "../../../screens/table/drafts.ts";
import {
  displayName,
  hasGoodDemonBadge,
  roleNameOf,
  stepTitle,
} from "../../../screens/table/helpers.ts";
import {
  seatBadges,
  seatLabelMaxWidth,
  SEAT_BADGE_KEY,
  tableLayout,
} from "../../../screens/table/ring.ts";
import { draftKeyForStep } from "./table-night.ts";

function useRingLayout(count: number) {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [box, setBox] = useState({ width: 0, height: 0 });

  useEffect(() => {
    if (!node) return;

    const apply = (width: number, height: number) => {
      if (width <= 0 || height <= 0) return;
      setBox((previous) =>
        previous.width === width && previous.height === height ? previous : { width, height },
      );
    };

    const rect = node.getBoundingClientRect();

    apply(rect.width, rect.height);

    const observer = new ResizeObserver((entries) => {
      const entry = entries[0];

      if (entry) apply(entry.contentRect.width, entry.contentRect.height);
    });

    observer.observe(node);

    return () => observer.disconnect();
  }, [node]);

  return { ref: setNode, layout: tableLayout(count, box.width || 390, box.height || 494) };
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

export interface TableNightCircleProps {
  state: GameState;
  ports: ShellPorts;
  drafts: TableDrafts;
  onSelectSeat(playerId: string): void;
}

export function TableNightCircle({ state, ports, drafts, onSelectSeat }: TableNightCircleProps) {
  const t = ports.strings.t;
  const players = orderedPlayers(state);
  const { ref: ringRef, layout } = useRingLayout(players.length);
  const projection = tableProjection(state);
  const step = projection.pendingDemonChange ? null : projection.step;
  const targetStep = state.phase === "night" && step && step.targetMode !== "none" ? step : null;
  const draftKey = targetStep ? draftKeyForStep(state, targetStep) : "";
  const selectedTargets = targetStep ? (drafts.targets.get(draftKey) ?? []) : [];
  const pad = Math.max(24, Math.min(46, Math.round(layout.bounds.width * 0.075)));

  return (
    <div
      ref={ringRef}
      className="pt-ring"
      data-partitura-table-circle=""
      data-table-ring=""
      role="group"
      aria-label={t("partitura.tableCircle")}
      style={{
        minHeight: players.length >= 13 ? 820 : players.length >= 10 ? 650 : 420,
      }}
    >
      <div
        className="pt-ring-felt"
        data-table-felt=""
        data-phase={state.phase}
        aria-hidden="true"
        style={{
          left: layout.bounds.left - pad,
          top: layout.bounds.top - pad,
          width: layout.bounds.width + pad * 2,
          height: layout.bounds.height + pad * 2,
        }}
      />
      <div className="pt-ring-hub" data-table-hub="">
        <span className="pt-ring-kicker">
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
            : `${projection.progress.done} / ${projection.progress.total}`}
        </span>
      </div>
      {players.map((player, index) => {
        const placement = layout.seats[index];

        if (!placement) return null;
        const seat = seatProjection(state, player.id);
        const isDrunkRole = player.roleId === "drunk";
        const roleId = isDrunkRole ? player.shownRoleId : player.roleId;

        const role =
          roleId && (!isDrunkRole || roleId !== "drunk") ? ports.roles.byId(roleId) : null;

        const name = displayName(player, t);
        const roleName = role ? role.name : t("ui.unknown");
        const selected = targetStep ? selectedTargets.includes(player.id) : false;
        const disabled = targetStep ? targetSeatDisabled(state, targetStep, player) : false;
        const acting = step?.actorId === player.id;

        const minionIntro =
          step?.system === "minioninfo" &&
          Array.isArray(step.actorIds) &&
          step.actorIds.includes(player.id);

        const badges = seatBadges({
          alive: player.alive,
          voteToken: player.voteToken,
          acting,
          nominated: false,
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

        const side = placement.y > 50 ? "below" : "above";

        return (
          <button
            key={player.id}
            type="button"
            className="pt-seat"
            data-table-seat={player.id}
            data-selected={selected ? "true" : undefined}
            data-actor={acting || minionIntro ? "true" : undefined}
            data-dead={player.alive ? undefined : "true"}
            data-target-step={targetStep ? targetStep.key : undefined}
            aria-pressed={targetStep ? selected : undefined}
            aria-label={`${player.seat}, ${name}, ${roleName}${badgeText ? `, ${badgeText}` : ""}${minionIntro ? `, ${t("minionInfo")}` : ""}`}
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
              {player.alive ? null : (
                <span className="pt-seat-skull" aria-hidden="true">
                  ✕
                </span>
              )}
              {selected ? <span className="pt-seat-mark" aria-hidden="true" /> : null}
            </span>
            <span
              className={`pt-seat-label pt-seat-label--${side}`}
              style={{ zIndex: placement.z, maxWidth: `${seatLabelMaxWidth(layout, placement)}px` }}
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
  );
}
