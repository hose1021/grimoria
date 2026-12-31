// The Partitura public handoff is a standalone minimal surface mounted outside
// the host PartituraShell and ShellProvider. It renders the PlayerHandoffPort
// projection only: a covered picker, one card at a time, an explicit reveal,
// a conceal step and a confirmed return to the host.
import {
  useCallback,
  useEffect,
  useReducer,
  useRef,
  useState,
  useSyncExternalStore,
  type FormEvent,
  type ReactNode,
} from "react";
import type { Seat, SeatSide } from "../../../application/read-models/player-handoff.ts";
import type { PlayerHandoffPort } from "../../player-handoff-port.ts";
import { buttonClassName } from "../components/classes.ts";
import { Dialog, DialogClose } from "../components/Dialog.tsx";
import {
  handoffFlow,
  handoffStage,
  INITIAL_HANDOFF_FLOW,
  type HandoffStage,
} from "./handoff-stage.ts";

export function PartituraHandoff({ port }: { port: PlayerHandoffPort }) {
  const snapshot = useSyncExternalStore(port.subscribe, port.getSnapshot, port.getSnapshot);
  const t = port.translate;
  const seats = snapshot.seats;

  const [flow, dispatchFlow] = useReducer(handoffFlow, INITIAL_HANDOFF_FLOW);
  const [name, setName] = useState("");
  const [warning, setWarning] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const root = useRef<HTMLDivElement>(null);

  const seat = port.recheck(flow.selection);
  const card = seat?.shownRoleId ? port.cardFor(seat.shownRoleId) : null;
  const activeSeat = seat && card ? seat : null;
  const stage: HandoffStage = activeSeat ? handoffStage(flow) : "picker";
  const hasRoles = snapshot.hasRoles;
  const open = seats.filter((entry) => !entry.claimed && entry.shownRoleId).length;
  const firstOpen = seats.find((entry) => !entry.claimed && entry.shownRoleId);
  const alignment = activeSeat?.shownAlignment ?? null;

  const teamLabel = card
    ? alignment && card.id !== "goon"
      ? `${port.teamText(card.team)} · ${port.teamText(alignment)}`
      : port.teamText(alignment ?? card.team)
    : "";

  const dismiss = useCallback(() => {
    dispatchFlow({ type: "dismiss" });
  }, []);

  useEffect(() => {
    if (flow.selection && !activeSeat) dispatchFlow({ type: "dismiss" });
  }, [flow.selection, activeSeat]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;

      if (warning) {
        setWarning(false);

        return;
      }

      if (stage !== "picker") dismiss();
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [warning, stage, dismiss]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) dismiss();
    };

    document.addEventListener("visibilitychange", onVisibility);
    window.addEventListener("pagehide", dismiss);

    return () => {
      document.removeEventListener("visibilitychange", onVisibility);
      window.removeEventListener("pagehide", dismiss);
    };
  }, [dismiss]);

  const focusKey = activeSeat ? `${stage}:${activeSeat.id}:${activeSeat.shownRoleId ?? ""}` : stage;

  useEffect(() => {
    const target =
      root.current?.querySelector<HTMLElement>('[data-fk="handoff-primary"]') ??
      root.current?.querySelector<HTMLElement>("#handoffName");

    if (target) {
      try {
        target.focus({ preventScroll: true });
      } catch {
        target.focus();
      }
    }

    window.scrollTo(0, 0);
  }, [focusKey]);

  const selectSeat = (target: Seat) => {
    if (target.claimed || !target.shownRoleId) return;
    setName(target.name);
    dispatchFlow({ type: "select", selection: { session: snapshot.session, seat: target } });
  };

  const chooseSide = (side: SeatSide) => {
    const target = port.sideSeat(side);

    if (target) selectSeat(target);
  };

  const claim = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const current = port.recheck(flow.selection);

    if (!current) {
      dismiss();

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
      dismiss();

      return;
    }

    window.alert(result.reason || t("notAvailable"));
  };

  const pickerTitle = hasRoles ? t("playerPick") : t("noRoles");

  const title =
    activeSeat && stage !== "picker"
      ? activeSeat.name.trim() || t("handoffSeat", { seat: activeSeat.seat })
      : pickerTitle;

  const stateText =
    stage === "picker"
      ? t("playerHandoff")
      : stage === "cover"
        ? t("handoffCovered")
        : stage === "revealed"
          ? t("handoffYourRole")
          : t("handoffConcealed");

  const cardLabel =
    stage === "picker"
      ? t("playerPick")
      : stage === "revealed"
        ? t("handoffOpenCard")
        : t("handoffClosedCard");

  const returnControl = (label: string, triggerClass: string, primary = false) => (
    <Dialog
      open={warning}
      onOpenChange={setWarning}
      trigger={
        <button
          className={triggerClass}
          type="button"
          data-act="back"
          data-fk={primary ? "handoff-primary" : undefined}
        >
          {label}
        </button>
      }
      title={t("backToTable")}
      description={t("playerWarning")}
      closeLabel={t("cancel")}
      footer={
        <>
          <button
            className={buttonClassName("primary")}
            type="button"
            data-act="back-confirm"
            onClick={() => port.returnToTable()}
          >
            {t("backToTableConfirm")}
          </button>
          <DialogClose>
            <button className={buttonClassName("secondary")} type="button" data-act="back-cancel">
              {t("cancel")}
            </button>
          </DialogClose>
        </>
      }
    />
  );

  let cardBody: ReactNode;
  let actions: ReactNode;

  if (!activeSeat || !card) {
    cardBody = hasRoles ? (
      <>
        <p className="cover-text">
          {t("discussWarning")} {t("openCovered")}
        </p>
        <div className="handoff-numbers" role="group" aria-label={t("playerPick")}>
          {seats.map((entry) => {
            if (entry.claimed) {
              return (
                <button
                  key={entry.id}
                  className="handoff-num"
                  type="button"
                  disabled
                  aria-label={`${t("seatNumber", { seat: entry.seat })}, ${t("occupied")}${
                    entry.name ? `, ${entry.name}` : ""
                  }`}
                >
                  {entry.seat}
                  <small>{entry.name || t("occupied")}</small>
                </button>
              );
            }

            if (!entry.shownRoleId) {
              return (
                <button
                  key={entry.id}
                  className="handoff-num"
                  type="button"
                  disabled
                  aria-label={`${t("seatNumber", { seat: entry.seat })}, ${t("noRoles")}`}
                >
                  {entry.seat}
                  <small>{t("noRoles")}</small>
                </button>
              );
            }

            return (
              <button
                key={entry.id}
                className="handoff-num"
                type="button"
                data-seat={entry.seat - 1}
                data-fk={firstOpen?.id === entry.id ? "handoff-primary" : undefined}
                aria-label={`${t("seatNumber", { seat: entry.seat })}, ${t("playerReveal")}`}
                onClick={() => selectSeat(entry)}
              >
                {entry.seat}
              </button>
            );
          })}
        </div>
        {snapshot.canChooseSide ? (
          <div className="handoff-side">
            <div className="handoff-side-row" role="group" aria-label={t("ui.sideChoice")}>
              {(["good", "evil"] as const).map((side) => (
                <button
                  key={side}
                  className="handoff-side-btn"
                  type="button"
                  data-side-choice={side}
                  disabled={!port.hasSideSeat(side)}
                  onClick={() => chooseSide(side)}
                >
                  {side === "good" ? t("ui.goodSide") : t("ui.evilSide")}
                </button>
              ))}
            </div>
            <p className="handoff-side-hint">{t("ui.sideChoiceHint")}</p>
          </div>
        ) : null}
        <p className="player-hint">
          {open ? t("availableNumbers", { count: open, total: seats.length }) : t("allClaimed")}
        </p>
        {open === 0 ? (
          <button
            className="handoff-btn primary"
            type="button"
            data-act="to-seat"
            data-fk={firstOpen ? undefined : "handoff-primary"}
            onClick={() => port.goToSeats()}
          >
            {t("goSeats")}
          </button>
        ) : null}
      </>
    ) : (
      <>
        <p className="cover-text">{t("setupIntro")}</p>
        <a className="handoff-btn primary" href={port.setupPath()} data-fk="handoff-primary">
          {t("setup")}
        </a>
      </>
    );
    actions = (
      <>
        <p className="handoff-divider">{t("handoffHostOnly")}</p>
        {returnControl(t("playerBack"), "handoff-btn small")}
      </>
    );
  } else if (stage === "cover") {
    cardBody = (
      <>
        <div className="cover-seal">{activeSeat.seat}</div>
        <h2 className="cover-title">{t("handoffCovered")}</h2>
        <p className="cover-text">{t("handoffCoveredText")}</p>
      </>
    );
    actions = (
      <>
        <button
          className="handoff-btn primary"
          type="button"
          data-act="handoff-reveal"
          data-fk="handoff-primary"
          onClick={() => dispatchFlow({ type: "reveal" })}
        >
          {t("handoffOpen")}
        </button>
        <button
          className="handoff-btn small"
          type="button"
          data-act="handoff-pick"
          onClick={dismiss}
        >
          {t("handoffChangeSeat")}
        </button>
      </>
    );
  } else if (stage === "revealed") {
    cardBody = (
      <>
        <div className="reveal-role">
          <span className="reveal-kicker">{t("handoffYourRole")}</span>
          <h2 className="reveal-name">{card.name}</h2>
        </div>
        {card.image ? <img className="reveal-art" src={card.image} alt="" /> : null}
        <div className={`team-pill team-${card.team}`}>
          <span className="team-dot" aria-hidden="true" />
          {teamLabel}
        </div>
        <p className="reveal-ability">{card.ability}</p>
        <form className="player-nameform" onSubmit={claim}>
          <label htmlFor="player-name">{t("playerName")}</label>
          <input
            ref={input}
            id="player-name"
            name="name"
            maxLength={24}
            autoComplete="off"
            placeholder={t("playerName")}
            value={name}
            onChange={(event) => setName(event.target.value)}
          />
          <button className="handoff-btn primary player-save" type="submit">
            {t("playerSave")}
          </button>
        </form>
      </>
    );
    actions = (
      <button
        className="handoff-btn dark"
        type="button"
        data-act="handoff-conceal"
        data-fk="handoff-primary"
        onClick={() => dispatchFlow({ type: "conceal" })}
      >
        {t("handoffHide")}
      </button>
    );
  } else {
    cardBody = (
      <>
        <div className="cover-seal" aria-hidden="true">
          ✓
        </div>
        <h2 className="cover-title">{t("handoffConcealed")}</h2>
        <p className="cover-text">{t("handoffConcealedText")}</p>
      </>
    );
    actions = (
      <>
        <p className="handoff-divider">{t("handoffHostOnly")}</p>
        {returnControl(t("handoffReturnHost"), "handoff-btn primary", true)}
        <button
          className="handoff-btn small"
          type="button"
          data-act="handoff-reveal-again"
          onClick={() => dispatchFlow({ type: "reveal" })}
        >
          {t("handoffRevealAgain")}
        </button>
        <button
          className="handoff-btn small"
          type="button"
          data-act="handoff-pick"
          onClick={dismiss}
        >
          {t("handoffChangeSeat")}
        </button>
      </>
    );
  }

  return (
    <div
      data-ui="partitura"
      className="pt-public"
      data-partitura-handoff=""
      data-handoff-stage={stage}
      ref={root}
    >
      <main
        className="handoff"
        data-stage={stage}
        aria-labelledby={activeSeat ? "handoffSeat handoffName" : "handoffName"}
      >
        <div className="handoff-shell">
          <header className="handoff-top">
            <span className="handoff-brand">{t("handoffBrand")}</span>
            {activeSeat ? (
              <span className="handoff-seat-pill" id="handoffSeat">
                {t("handoffSeat", { seat: activeSeat.seat })}
              </span>
            ) : null}
          </header>
          <div className="handoff-id">
            <h1 className="handoff-name" id="handoffName" tabIndex={-1}>
              {title}
            </h1>
            <p className="handoff-sub">{stateText}</p>
          </div>
          <section className="handoff-card" aria-label={cardLabel}>
            {cardBody}
          </section>
          <div className="handoff-actions">{actions}</div>
        </div>
      </main>
    </div>
  );
}
