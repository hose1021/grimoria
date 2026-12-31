import { useState } from "react";
import type { GameSnapshot } from "../../../../application/store/create-game-store.ts";
import type { ShellPorts } from "../../../ports.ts";
import { commandRejectionText } from "../../../screens/setup-messages.ts";
import { publicSeats, seatOrderDraft } from "../../../screens/seat-projection.ts";
import { Button } from "../../components/index.ts";
import {
  changedSeatIds,
  moveOrderBy,
  ringPositions,
  seatHighlights,
  swapOrderAt,
} from "./seat-step.ts";
import { setupRoleOf } from "./setup-model.ts";

function orderOf(state: GameSnapshot["state"]): string[] {
  return state.order.filter((id) => state.players[id]);
}

function lockedPhase(phase: GameSnapshot["state"]["phase"]): boolean {
  return phase === "night" || phase === "day" || phase === "over";
}

export interface SeatOrderPanelProps {
  ports: ShellPorts;
  state: GameSnapshot["state"];
}

interface OrderStatus {
  key: string;
  vars?: Record<string, string | number> | undefined;
}

export function SeatOrderPanel({ ports, state }: SeatOrderPanelProps) {
  const t = ports.strings.t;
  const published = orderOf(state);
  const locked = lockedPhase(state.phase);
  const [edited, setEdited] = useState<string[]>([]);
  const [history, setHistory] = useState<string[][]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [moving, setMoving] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const [showRoles, setShowRoles] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<OrderStatus>({ key: "ui.seatEmptyNote" });

  const { order: draft, conflict } = seatOrderDraft(published, edited, history[0]);
  const changed = changedSeatIds(published, draft);
  const points = ringPositions(draft.length);

  const announce = (key: string, vars?: Record<string, string | number>) =>
    setStatus(vars ? { key, vars } : { key });

  const nameOf = (id: string) => publicSeats([id], state.players)[0]?.name ?? "";

  const roleOf = (id: string) => {
    const roleId = state.players[id]?.roleId ?? null;

    return roleId ? setupRoleOf(ports.roles, state.script, roleId) : null;
  };

  const clearPick = () => {
    setSelected(null);
    setMoving(null);
  };

  const swap = (from: number, to: number) => {
    if (from === to) {
      clearPick();
      announce("ui.seatCancelled");

      return;
    }

    const held = draft[from];
    const result = swapOrderAt(draft, from, to);

    if (!result.changed || held === undefined) return;
    setHistory((past) => [...past, draft.slice()]);
    setEdited(result.order);
    setSelected(null);
    setMoving(held);
    const arriving = nameOf(held);

    if (arriving) announce("ui.seatMoved", { name: arriving, seat: to + 1 });
    else announce("ui.seatSwapped", { from: from + 1, to: to + 1 });
  };

  const moveBy = (index: number, delta: -1 | 1) => {
    if (locked) return;
    const moved = draft[index];
    const result = moveOrderBy(draft, index, delta);

    if (!result.changed || result.to === null || moved === undefined) return;
    setHistory((past) => [...past, draft.slice()]);
    setEdited(result.order);
    setSelected(null);
    setMoving(moved);
    const name = nameOf(moved);

    if (name) announce("ui.seatMoved", { name, seat: result.to + 1 });
    else announce("partitura.seatMoved", { seat: result.to + 1 });
  };

  const activate = (index: number) => {
    if (locked) return;
    const current = selected === null ? -1 : draft.indexOf(selected);

    if (current < 0) {
      const id = draft[index] ?? null;

      setSelected(id);
      setMoving(id);
      announce("partitura.seatSelected", { seat: index + 1 });

      return;
    }

    if (current === index) {
      clearPick();
      announce("ui.seatCancelled");

      return;
    }

    swap(current, index);
  };

  const undo = () => {
    const last = history[history.length - 1];

    if (!last) return;
    setHistory((past) => past.slice(0, -1));
    setEdited(last);
    clearPick();
    announce("ui.seatUndone");
  };

  const shuffle = () => {
    if (locked) return;
    const next = draft.slice();

    for (let i = next.length - 1; i > 0; i -= 1) {
      const j = Math.floor(Math.random() * (i + 1));
      const held = next[i];
      const other = next[j];

      if (held === undefined || other === undefined) continue;
      next[i] = other;
      next[j] = held;
    }

    setHistory((past) => [...past, draft.slice()]);
    setEdited(next);
    clearPick();
    announce("ui.seatShuffled");
  };

  const useOrder = () => {
    const current = seatOrderDraft(orderOf(ports.game.getSnapshot().state), edited, history[0]);

    if (current.conflict || locked) return;
    const result = ports.commands.setOrder(current.order.slice());

    if (result.status !== "allowed") {
      setError(commandRejectionText(result) || t("ui.seatReorderFailed"));

      return;
    }

    setError("");
    setEdited([]);
    setHistory([]);
    clearPick();
    announce("partitura.setupOrderSaved");
  };

  const loadSaved = () => {
    setEdited([]);
    setHistory([]);
    clearPick();
    announce("ui.seatEmptyNote");
  };

  const seatLabel = (id: string, index: number) => {
    const name = nameOf(id);
    const role = showRoles ? roleOf(id) : null;

    const base = name
      ? t("ui.seatNamedControl", { seat: index + 1, name })
      : t("ui.seatControl", { seat: index + 1 });

    return role ? `${base} · ${role.name}` : base;
  };

  const handleSeatKey = (index: number, key: string): boolean => {
    if (key === "Escape") {
      clearPick();
      announce("ui.seatCancelled");

      return true;
    }

    if (key === "ArrowLeft" || key === "ArrowUp") {
      moveBy(index, -1);

      return true;
    }

    if (key === "ArrowRight" || key === "ArrowDown") {
      moveBy(index, 1);

      return true;
    }

    return false;
  };

  const moves = (index: number) => (
    <div className="pt-seat-row-tools">
      <button
        type="button"
        className="pt-seat-move"
        data-seat-move="-1"
        data-seat-move-index={index}
        disabled={locked || index === 0}
        aria-label={t("partitura.seatMoveUpSeat", { seat: index + 1 })}
        onClick={() => moveBy(index, -1)}
      >
        ↑ {t("partitura.seatMoveUp")}
      </button>
      <button
        type="button"
        className="pt-seat-move"
        data-seat-move="1"
        data-seat-move-index={index}
        disabled={locked || index === draft.length - 1}
        aria-label={t("partitura.seatMoveDownSeat", { seat: index + 1 })}
        onClick={() => moveBy(index, 1)}
      >
        ↓ {t("partitura.seatMoveDown")}
      </button>
    </div>
  );

  return (
    <section
      className="pt-panel pt-setup-seats"
      data-seat-panel="seats"
      aria-labelledby="pt-setup-seats-title"
    >
      <header className="pt-panel__head">
        <div className="pt-panel__heading">
          <h2 id="pt-setup-seats-title" className="pt-panel__title">
            {t("partitura.setupSeatOrder")}
          </h2>
        </div>
        <span className="pt-tag" data-setup-seat-count="">
          {draft.length} {t("players")}
        </span>
      </header>
      <p className="pt-panel__description">{t("partitura.setupRosterNote")}</p>

      <div className="pt-seat-ring-wrap" data-seat-ring-wrap="">
        <div
          className="pt-seat-ring"
          data-seat-ring=""
          data-seat-ring-count={draft.length}
          role="group"
          aria-label={t("partitura.seatRing")}
        >
          <div className="pt-seat-ring-hub" aria-hidden="true">
            <span className="pt-seat-ring-kicker">{t("seats")}</span>
            <b className="pt-seat-ring-count" data-seat-ring-hub-count="">
              {draft.length}
            </b>
            <span className="pt-seat-ring-meta">{t("players")}</span>
          </div>
          {draft.map((id, index) => {
            const point = points[index];
            const role = roleOf(id);

            const marks = seatHighlights(id, {
              selectedId: selected,
              movingId: moving,
              activeId: active,
              changed,
            });

            if (!point) return null;

            return (
              <button
                key={id}
                type="button"
                className="pt-seat-ring-seat"
                style={{ left: `${point.x.toFixed(2)}%`, top: `${point.y.toFixed(2)}%` }}
                data-seat-ring-seat={index}
                data-seat-ring-player={id}
                data-seat-selected={marks.selected ? "true" : undefined}
                data-seat-moving={marks.moving ? "true" : undefined}
                data-seat-active={marks.active ? "true" : undefined}
                data-seat-changed={marks.changed ? "true" : undefined}
                data-team={role?.team}
                aria-pressed={marks.selected}
                aria-label={seatLabel(id, index)}
                disabled={locked}
                onClick={() => activate(index)}
                onKeyDown={(event) => {
                  if (handleSeatKey(index, event.key)) event.preventDefault();
                }}
                onFocus={() => setActive(id)}
                onBlur={() => setActive((current) => (current === id ? null : current))}
              >
                <span className="pt-seat-ring-num">{index + 1}</span>
                <span className="pt-seat-ring-name">
                  {nameOf(id) || t("seatNumber", { seat: index + 1 })}
                </span>
              </button>
            );
          })}
        </div>
        <p className="pt-seat-ring-hint" data-seat-ring-hint="">
          {t("partitura.seatRingHint")}
        </p>
      </div>

      <ol className="pt-seat-list" data-seat-list="" aria-label={t("partitura.setupSeatOrder")}>
        {draft.map((id, index) => {
          const name = nameOf(id);
          const role = roleOf(id);

          const marks = seatHighlights(id, {
            selectedId: selected,
            movingId: moving,
            activeId: active,
            changed,
          });

          return (
            <li
              key={id}
              className="pt-seat-row"
              data-seat-row={index}
              data-seat-row-player={id}
              data-seat-selected={marks.selected ? "true" : undefined}
              data-seat-moving={marks.moving ? "true" : undefined}
              data-seat-active={marks.active ? "true" : undefined}
              data-seat-changed={marks.changed ? "true" : undefined}
            >
              <button
                type="button"
                className="pt-seat-row-main"
                data-setup-seat={index}
                aria-pressed={marks.selected}
                aria-label={seatLabel(id, index)}
                disabled={locked}
                onClick={() => activate(index)}
                onFocus={() => setActive(id)}
                onBlur={() => setActive((current) => (current === id ? null : current))}
              >
                <span className="pt-seat-badge">{index + 1}</span>
                <span className="pt-seat-row-copy">
                  <b>{name || t("seatNumber", { seat: index + 1 })}</b>
                  {showRoles && role ? (
                    <span className="pt-seat-role-chip" data-team={role.team}>
                      <img src={ports.roles.image(role)} alt="" />
                      {role.name}
                    </span>
                  ) : null}
                </span>
              </button>
              {moves(index)}
            </li>
          );
        })}
      </ol>

      {locked ? (
        <p className="pt-setup-note" data-setup-seat-locked="">
          {t("bag.redealBlocked")}
        </p>
      ) : null}
      {conflict && !locked ? (
        <p className="pt-setup-alert" role="alert" data-setup-seat-conflict="">
          {t("ui.seatOrderChanged")}
        </p>
      ) : null}
      {error ? (
        <p className="pt-setup-alert" role="alert">
          {error}
        </p>
      ) : null}
      <p className="pt-setup-note" data-setup-order-status="">
        {conflict && !locked ? t("ui.seatOrderChanged") : t(status.key, status.vars)}
      </p>
      <div className="pt-setup-actions">
        <Button
          variant="secondary"
          data-setup-act="seat-shuffle"
          disabled={locked}
          onClick={shuffle}
        >
          {t("partitura.setupShuffle")}
        </Button>
        <Button
          variant="ghost"
          data-setup-act="seat-undo"
          disabled={!history.length || locked}
          onClick={undo}
        >
          {t("undo")}
        </Button>
        <Button
          variant="ghost"
          data-setup-act="seat-roles"
          aria-pressed={showRoles}
          onClick={() => setShowRoles((current) => !current)}
        >
          {showRoles ? t("ui.seatHideRoles") : t("ui.seatShowRoles")}
        </Button>
        {conflict && !locked ? (
          <Button variant="secondary" data-setup-act="seat-load" onClick={loadSaved}>
            {t("ui.seatLoadOrder")}
          </Button>
        ) : null}
        <Button
          variant="primary"
          data-setup-act="seat-use"
          disabled={conflict || locked}
          onClick={useOrder}
        >
          {t("partitura.setupUseOrder")}
        </Button>
      </div>
    </section>
  );
}
