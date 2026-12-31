// The public handoff: seat picker, setup Names/claim, side choice and the
// private role card. It renders the PlayerHandoffPort projection only and
// keeps the selected card in memory, never in storage.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { FormEvent } from "react";
import { RoleCard } from "../../components/arcane/role-card.tsx";
import {
  Dialog as LegacyDialog,
  DialogClose as LegacyDialogClose,
} from "../../components/dialog.tsx";
import {
  type HandoffSelection,
  type Seat,
  type SeatSide,
} from "../../../application/read-models/player-handoff.ts";
import type { PlayerHandoffPort } from "../../player-handoff-port.ts";
import {
  Dialog as PartituraDialog,
  DialogClose as PartituraDialogClose,
} from "../components/Dialog.tsx";
import { buttonClassName } from "../components/classes.ts";

// Preflight is on and the legacy stylesheets are gone, so every control is
// Tailwind utilities plus the shared tokens. The `.player-*` class names stay
// as inert hooks for the browser checks.
const SURFACE = "rounded-md border border-edge-2 bg-crypt-2 shadow-deep";

const SEAT =
  "player-num relative flex aspect-square min-h-11 flex-col items-center justify-center gap-0.5 rounded-[2px] border border-edge-2 bg-crypt-3 text-[22px] font-semibold leading-none tabular-nums text-text hover:not-disabled:border-amber hover:not-disabled:bg-crypt-2 disabled:cursor-not-allowed disabled:border-solid disabled:border-edge-2 disabled:bg-crypt-2 disabled:text-disabled disabled:opacity-100";

const ACTION =
  "inline-flex min-h-11 items-center justify-center rounded-sm border px-3 py-2 text-[13px]";

const ACCENT = `${ACTION} border-amber-2 bg-amber font-semibold text-btn-accent-text hover:bg-amber-2`;
const NEUTRAL = `${ACTION} border-edge-2 bg-crypt-3 text-text hover:bg-crypt-2`;

const SIDE_BUTTON: Record<SeatSide, string> = {
  good: "border-side-good bg-side-good/15 text-side-good hover:bg-side-good/25",
  evil: "border-side-evil bg-side-evil/15 text-side-evil hover:bg-side-evil/25",
};

export type HandoffSurfaceVariant = "classic" | "partitura";

export interface HandoffSurfaceProps {
  port: PlayerHandoffPort;
  variant?: HandoffSurfaceVariant;
}

export function HandoffSurface({ port, variant = "classic" }: HandoffSurfaceProps) {
  const partitura = variant === "partitura";
  const Dialog = partitura ? PartituraDialog : LegacyDialog;
  const DialogClose = partitura ? PartituraDialogClose : LegacyDialogClose;
  const accent = partitura ? buttonClassName("primary") : ACCENT;
  const neutral = partitura ? buttonClassName("secondary") : `${NEUTRAL} ml-2`;

  const snapshot = useSyncExternalStore(port.subscribe, port.getSnapshot, port.getSnapshot);
  const t = port.translate;
  const seats = snapshot.seats;

  const [selection, setSelection] = useState<HandoffSelection | null>(null);
  const [name, setName] = useState("");
  const [warning, setWarning] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const hide = useCallback(() => setSelection(null), []);

  const session = snapshot.session;
  const seat = port.recheck(selection);
  const card = seat?.shownRoleId ? port.cardFor(seat.shownRoleId) : null;

  if (selection && !seat) setSelection(null);

  const showing = seat !== null && card !== null;

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;

      if (warning) {
        setWarning(false);

        return;
      }

      if (showing) hide();
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [warning, showing, hide]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) hide();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", hide);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", hide);
    };
  }, [hide]);

  const reveal = (target: Seat) => {
    if (target.claimed || !target.shownRoleId) return;
    setName(target.name);
    setSelection({ session, seat: target });
  };

  const claim = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const current = port.recheck(selection);

    if (!current) {
      hide();

      return;
    }

    const typed = name.trim();

    if (!typed) {
      window.alert(t("enterName"));
      input.current?.focus();

      return;
    }

    const result = port.claim(current.id, typed);

    if (result.status === "allowed") {
      hide();

      return;
    }

    window.alert(result.reason || t("notAvailable"));
  };

  const chooseSide = (side: SeatSide) => {
    const target = port.sideSeat(side);

    if (target) reveal(target);
  };

  const header = (
    <>
      <header className="player-bar mx-auto flex w-[min(430px,100%)] items-center gap-2.5 px-4 pt-3 max-[560px]:flex-wrap max-[560px]:px-3.5">
        <span className="player-tag label-mono px-0 text-[9.5px] text-brass">
          {t("hostHandoff")}
        </span>

        <Dialog
          open={warning}
          onOpenChange={setWarning}
          trigger={
            <button
              className="player-link ml-auto inline-flex min-h-11 items-center whitespace-nowrap border-0 bg-transparent px-0.5 py-0 text-[12px] text-muted no-underline hover:text-accent-text hover:underline hover:underline-offset-2 max-[560px]:ml-0"
              type="button"
              data-act="back"
            >
              {t("playerBack")}
            </button>
          }
          title={t("backToTable")}
          description={t("playerWarning")}
          closeLabel={t("cancel")}
          footer={
            <>
              <button
                className={accent}
                type="button"
                data-act="back-confirm"
                onClick={() => port.returnToTable()}
              >
                {t("backToTableConfirm")}
              </button>
              <DialogClose>
                <button className={neutral} type="button" data-act="back-cancel">
                  {t("cancel")}
                </button>
              </DialogClose>
            </>
          }
        />
      </header>
    </>
  );

  const hasRoles = seats.some((entry) => entry.shownRoleId);

  if (!hasRoles) {
    return (
      <>
        {header}
        <main className="player-view mx-auto flex min-h-[calc(100dvh-56px)] w-[min(430px,100%)] flex-col justify-center gap-4 px-4 pt-2.5 pb-[calc(28px+env(safe-area-inset-bottom))] max-[560px]:px-3.5 short:gap-3 player-view--numbers justify-start pt-4.5">
          <div className={`${SURFACE} player-panel grid gap-3 p-5`}>
            <h1 className="player-title m-0 font-role text-[clamp(26px,7vw,34px)] leading-[1.1] tracking-[-0.02em] text-text">
              {t("noRoles")}
            </h1>
            <p className="player-sub m-0 text-[13.5px] leading-relaxed text-muted">
              {t("setupIntro")}
            </p>
            <a
              className={`player-setup-link ${ACCENT} self-start no-underline`}
              href={port.setupPath()}
            >
              {t("setup")}
            </a>
          </div>
        </main>
      </>
    );
  }

  if (seat && card) {
    return (
      <>
        {header}
        <main className="player-view mx-auto flex min-h-[calc(100dvh-56px)] w-[min(430px,100%)] flex-col justify-center gap-4 px-4.5 pt-2.5 pb-[calc(28px+env(safe-area-inset-bottom))] max-[560px]:px-3.5 short:gap-3 player-view--role">
          <div className="player-card grid gap-2.5">
            <h1 className="player-role-name sr-only">{card.name}</h1>
            <p className="player-card-seat m-0 text-center text-[11px] font-semibold uppercase tracking-[.08em] text-brass">
              {t("seatNumber", { seat: seat.seat })}
            </p>
            <RoleCard
              className="animate-[player-reveal_.22s_ease-out_both] motion-reduce:animate-none"
              role={{
                name: card.name,
                teamLabel:
                  seat.shownAlignment && card.id !== "goon"
                    ? `${port.teamText(card.team)} · ${port.teamText(seat.shownAlignment)}`
                    : port.teamText(seat.shownAlignment ?? card.team),
                ability: card.ability,
              }}
              image={card.image}
            />
            <p className="player-note m-0 text-center text-[10.5px] text-muted">
              {t("playerWarning")}
            </p>
          </div>
          <form className="player-nameform grid gap-1.75" onSubmit={claim}>
            <label
              className="text-[11px] font-semibold uppercase tracking-[.08em] text-brass"
              htmlFor="player-name"
            >
              {t("playerName")}
            </label>
            <input
              ref={input}
              className="min-h-11 w-full rounded-sm border border-edge-2 bg-crypt px-3 py-2 text-[16px] text-text placeholder:text-muted"
              id="player-name"
              name="name"
              maxLength={24}
              autoComplete="off"
              placeholder={t("playerName")}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
            <button className={`player-save ${ACCENT}`} type="submit">
              {t("playerSave")}
            </button>
          </form>
        </main>
      </>
    );
  }

  const open = seats.filter((entry) => !entry.claimed && entry.shownRoleId).length;

  const canChooseSide = snapshot.canChooseSide;

  return (
    <>
      {header}
      <main className="player-view mx-auto flex min-h-[calc(100dvh-56px)] w-[min(560px,100%)] flex-col justify-center gap-4 px-4 pt-2.5 pb-[calc(28px+env(safe-area-inset-bottom))] max-[560px]:px-3.5 short:gap-3 player-view--numbers">
        <div className="player-cover grid w-[min(520px,100%)] gap-0 border border-edge border-t-2 border-t-amber bg-crypt-2 p-6 text-center max-[560px]:p-4">
          <p className="player-kicker m-0 text-[11px] font-semibold uppercase tracking-[.08em] text-brass">
            {t("playerHandoff")}
          </p>
          <h1 className="player-title m-0 mt-2 font-role text-[clamp(26px,3vw,30px)] leading-[1.1] tracking-[-0.02em] text-text">
            {t("playerPick")}
          </h1>
          <p className="player-sub mx-auto mt-2 max-w-[420px] text-[14px] leading-relaxed text-muted">
            {t("discussWarning")} {t("openCovered")}
          </p>
          <div className="player-numbers mt-5 grid grid-cols-4 gap-2">
            {seats.map((entry) => {
              if (entry.claimed) {
                return (
                  <button
                    key={entry.id}
                    className={SEAT}
                    type="button"
                    disabled
                    aria-label={`${t("seatNumber", { seat: entry.seat })}, ${entry.name}`}
                  >
                    {entry.seat}
                    <small className="max-w-full truncate px-0.5 text-[11px] font-normal text-muted">
                      {t("occupied")}
                    </small>
                    <small className="max-w-full truncate px-0.5 text-[10px] font-medium leading-tight text-muted">
                      {entry.name}
                    </small>
                  </button>
                );
              }

              if (!entry.shownRoleId) {
                return (
                  <button
                    key={entry.id}
                    className={SEAT}
                    type="button"
                    disabled
                    aria-label={`${t("seatNumber", { seat: entry.seat })}, ${t("noRoles")}`}
                  >
                    {entry.seat}
                    <small className="max-w-full truncate px-0.5 text-[10px] font-medium leading-tight text-muted">
                      {t("noRoles")}
                    </small>
                  </button>
                );
              }

              return (
                <button
                  key={entry.id}
                  className={SEAT}
                  type="button"
                  data-seat={entry.seat - 1}
                  aria-label={`${t("seatNumber", { seat: entry.seat })}, ${t("playerReveal")}`}
                  onClick={() => reveal(entry)}
                >
                  {entry.seat}
                </button>
              );
            })}
          </div>
          {canChooseSide ? (
            <div className="mt-3 grid gap-2">
              <div className="grid grid-cols-2 gap-2" role="group" aria-label={t("ui.sideChoice")}>
                {(["good", "evil"] as const).map((side) => (
                  <button
                    key={side}
                    className={`min-h-11 rounded-sm border px-3 py-2 text-[13px] font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-40 ${SIDE_BUTTON[side]}`}
                    type="button"
                    data-side-choice={side}
                    disabled={!port.hasSideSeat(side)}
                    onClick={() => chooseSide(side)}
                  >
                    {side === "good" ? t("ui.goodSide") : t("ui.evilSide")}
                  </button>
                ))}
              </div>
              <p className="m-0 text-center text-[11px] leading-relaxed text-muted">
                {t("ui.sideChoiceHint")}
              </p>
            </div>
          ) : null}
          <p className="player-hint m-0 text-center text-[13px] text-muted">
            {open ? t("availableNumbers", { count: open, total: seats.length }) : t("allClaimed")}
          </p>
          {open === 0 ? (
            <button
              className={`${ACCENT} mt-3`}
              type="button"
              data-act="to-seat"
              onClick={() => port.goToSeats()}
            >
              {t("goSeats")}
            </button>
          ) : null}
        </div>
        <p className="player-note m-0 text-center text-[10.5px] text-muted">{t("playerWarning")}</p>
      </main>
    </>
  );
}
