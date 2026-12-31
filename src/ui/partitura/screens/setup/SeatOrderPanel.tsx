import { useState } from "react";
import type { GameSnapshot } from "../../../../application/store/create-game-store.ts";
import type { ShellPorts } from "../../../ports.ts";
import { commandRejectionText } from "../../../screens/setup-messages.ts";
import { publicSeats, seatOrderDraft } from "../../../screens/seat-projection.ts";
import { Button } from "../../components/index.ts";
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
  const [showRoles, setShowRoles] = useState(true);
  const [error, setError] = useState("");
  const [status, setStatus] = useState<OrderStatus>({ key: "ui.seatEmptyNote" });

  const { order: draft, conflict } = seatOrderDraft(published, edited, history[0]);

  const announce = (key: string, vars?: Record<string, string | number>) =>
    setStatus(vars ? { key, vars } : { key });

  const nameOf = (id: string) => publicSeats([id], state.players)[0]?.name ?? "";

  const swap = (from: number, to: number) => {
    if (from === to) {
      setSelected(null);
      announce("ui.seatCancelled");

      return;
    }

    const held = draft[from];
    const other = draft[to];

    if (held === undefined || other === undefined) return;
    const next = draft.slice();
    next[from] = other;
    next[to] = held;
    setHistory((past) => [...past, draft.slice()]);
    setEdited(next);
    setSelected(null);
    const arriving = nameOf(held);

    if (arriving) announce("ui.seatMoved", { name: arriving, seat: to + 1 });
    else announce("ui.seatSwapped", { from: from + 1, to: to + 1 });
  };

  const activate = (index: number) => {
    if (locked) return;
    const current = selected === null ? -1 : draft.indexOf(selected);

    if (current < 0) {
      setSelected(draft[index] ?? null);
      announce("ui.seatPicked", { seat: index + 1 });

      return;
    }

    if (current === index) {
      setSelected(null);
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
    setSelected(null);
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
    setSelected(null);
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
    setSelected(null);
    announce("partitura.setupOrderSaved");
  };

  const loadSaved = () => {
    setEdited([]);
    setHistory([]);
    setSelected(null);
    announce("ui.seatEmptyNote");
  };

  return (
    <section className="pt-panel pt-setup-seats" aria-labelledby="pt-setup-seats-title">
      <header className="pt-panel__head">
        <div className="pt-panel__heading">
          <h2 id="pt-setup-seats-title" className="pt-panel__title">
            {t("partitura.setupSeatOrder")}
          </h2>
        </div>
        <span className="pt-setup-count" data-setup-seat-count="">
          {draft.length} {t("players")}
        </span>
      </header>
      <p className="pt-panel__description">{t("partitura.setupRosterNote")}</p>
      <div className="pt-setup-seat-grid" role="group" aria-label={t("partitura.setupSeatOrder")}>
        {draft.map((id, index) => {
          const name = nameOf(id);
          const roleId = state.players[id]?.roleId ?? null;
          const role = roleId ? setupRoleOf(ports.roles, state.script, roleId) : null;
          const isSelected = selected === id;

          return (
            <button
              key={id + ":" + index}
              type="button"
              className="pt-setup-seat"
              data-setup-seat={index}
              aria-pressed={isSelected}
              aria-label={
                name
                  ? t("ui.seatNamedControl", { seat: index + 1, name })
                  : t("ui.seatControl", { seat: index + 1 })
              }
              disabled={locked}
              onClick={() => activate(index)}
            >
              <span className="pt-setup-seat-num">{index + 1}</span>
              <span className="pt-setup-seat-copy">
                <b>{name || t("seatNumber", { seat: index + 1 })}</b>
                {showRoles && role ? (
                  <span className="pt-setup-seat-role">
                    <img src={ports.roles.image(role)} alt="" />
                    {role.name}
                  </span>
                ) : null}
              </span>
            </button>
          );
        })}
      </div>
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
