// Partitura's table night room. It reads the published game through one
// subscription, drives production read models and the PR-10 controller, and
// guards private cards with the in-place table handoff latch. No rule is
// computed here, and no private content enters storage.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { tableProjection } from "../../../../application/read-models/table.ts";
import type { GameState } from "../../../../core/model/types.ts";
import type { PrivateReveal } from "../../../../core/model/reveal.ts";
import type { ShellPorts } from "../../../ports.ts";
import { useGame } from "../../../store/use-game.ts";
import { useTableDrafts } from "../../../screens/table/drafts.ts";
import { privateContext } from "../../../screens/table/handoff.ts";
import { rejectionText, type Rejection } from "../../../screens/table/helpers.ts";
import { stepContext, applySeatTarget } from "../../../screens/table/step-context.ts";
import { stepDraftKeyFor } from "../../../screens/table/step-draft.ts";
import { buttonClassName } from "../../components/classes.ts";
import { createTableController, tableControllerPorts } from "./controller.ts";
import type { TableRunResult } from "./controller.ts";
import { TableRevealPicker } from "./TableDayPodium.tsx";
import { TableNightCircle } from "./TableNightCircle.tsx";
import { TableNightPodium } from "./TableNightPodium.tsx";
import { TableCoveredCard, TablePrivateCard } from "./TablePrivateCards.tsx";
import type { PrivateCardKind } from "./TablePrivateCards.tsx";
import {
  TableLogPreview,
  TableNightCue,
  TableRoomHeader,
  type TablePodiumTool,
} from "./TableRoom.tsx";
import { TableUtilitiesBar, TableUtilityDialogs } from "./TableUtilities.tsx";
import type { TableMenuSection, TableUtilityOverlay } from "./table-utilities.ts";
import {
  completeNightStepIntent,
  focusTableHandoff,
  storedDraftForStep,
  watchTableHandoff,
  type NightRunState,
} from "./table-night.ts";

interface OpenHandoff {
  kind: PrivateCardKind;
  key: string | null;
  context: string;
  state: GameState;
}

export function PartituraTableNightScreen({ ports }: { ports: ShellPorts }) {
  const snapshot = useGame(ports.game);
  const state = snapshot.state;
  const t = ports.strings.t;
  const controller = useMemo(() => createTableController(tableControllerPorts(ports)), [ports]);
  const [guided] = useState(() => ports.prefs.read("pg.guided") === "true");
  const [restoredDraft] = useState(() => controller.restoreStepDraft());
  const [initiallyCovered] = useState(() => ports.router.tableHandoffActive());
  const drafts = useTableDrafts(guided, restoredDraft, initiallyCovered);
  const [handoff, setHandoff] = useState<OpenHandoff | null>(null);
  const [rejection, setRejection] = useState<Rejection | null>(null);
  const [runState, setRunState] = useState<NightRunState | null>(null);
  const [menuSection, setMenuSection] = useState<TableMenuSection | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const hadOverlay = useRef(false);
  const gameIdentity = useRef(state.createdAt);

  const overlay = drafts.overlay;

  const isPrivate =
    overlay === "player" ||
    overlay === "info" ||
    overlay === "grimoire" ||
    overlay === "bluffs" ||
    overlay === "reveal";

  const isCovered = overlay === "covered";
  const privacy = isPrivate || isCovered;

  const projection = tableProjection(state);
  const step = state.phase === "night" && !projection.pendingDemonChange ? projection.step : null;
  const context = step ? stepContext(state, drafts, step) : null;
  const stepDraftKey = stepDraftKeyFor(state);
  const payloadKey = context ? JSON.stringify(context.payload) : "";
  const storedDraft = context ? storedDraftForStep(context, drafts) : null;
  const storedDraftText = storedDraft ? JSON.stringify(storedDraft) : "";

  const completePreview = useMemo(
    () => (context ? controller.preview(completeNightStepIntent(context)) : null),
    [controller, payloadKey, snapshot.viewVersion],
  );

  const endPreview = useMemo(
    () =>
      state.phase === "night" && !step && !projection.pendingDemonChange
        ? controller.preview({ type: "endNight", payload: {} })
        : null,
    [controller, state.phase, step?.key, projection.pendingDemonChange?.key, snapshot.viewVersion],
  );

  useEffect(() => {
    if (stepDraftKey) return;
    drafts.resetStepDrafts();
    controller.clearStepDraft();
  }, [stepDraftKey, drafts.resetStepDrafts, controller]);

  useEffect(() => {
    if (gameIdentity.current === state.createdAt) return;
    gameIdentity.current = state.createdAt;
    drafts.resetStepDrafts();
    setHandoff(null);
    setRunState(null);
    setRejection(null);
    controller.clearStepDraft();
  }, [state.createdAt, drafts.resetStepDrafts, controller]);

  useEffect(() => {
    if (state.phase !== "night" || state.winner || !storedDraft) return;
    controller.saveStepDraft(storedDraft);
  }, [controller, state.phase, state.winner, storedDraftText]);

  const coverHandoff = useCallback(() => {
    setHandoff(null);
    drafts.setOverlay("covered");
  }, [drafts.setOverlay]);

  const closeOverlay = useCallback(() => {
    if (overlay === "covered") return;

    if (isPrivate || ports.router.tableHandoffActive()) {
      coverHandoff();

      return;
    }

    setMenuSection(null);
    setHandoff(null);
    drafts.closeOverlay();
  }, [overlay, isPrivate, ports.router, coverHandoff, drafts]);

  useEffect(
    () => watchTableHandoff({ document, window, router: ports.router }, coverHandoff),
    [ports.router, coverHandoff],
  );

  useEffect(() => {
    if (!overlay) return;

    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") closeOverlay();
    };

    document.addEventListener("keydown", onKey);

    return () => document.removeEventListener("keydown", onKey);
  }, [overlay, closeOverlay]);

  useEffect(() => {
    if (overlay) {
      hadOverlay.current = true;

      return;
    }

    if (!hadOverlay.current) return;
    hadOverlay.current = false;
    const target = returnFocus.current;

    const frame = requestAnimationFrame(() => {
      if (target?.isConnected) target.focus();
      else focusTableHandoff(document, "restore");
    });

    return () => cancelAnimationFrame(frame);
  }, [overlay]);

  const handoffContext =
    handoff && isPrivate && handoff.kind === overlay
      ? privateContext(state, overlay, handoff.key)
      : null;

  const handoffLive = Boolean(
    handoff && isPrivate && handoff.kind === overlay && handoff.context === handoffContext,
  );

  useEffect(() => {
    if (isPrivate && !handoffLive) coverHandoff();
  }, [isPrivate, handoffLive, coverHandoff]);

  const openOverlay = (next: TableUtilityOverlay | "revealPick") => {
    if (!drafts.overlay) {
      returnFocus.current =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }

    drafts.setOverlay(next);
  };

  const openUtility = (next: TableUtilityOverlay | "revealPick") => {
    if (next === "menu") setMenuSection(null);
    openOverlay(next);
  };

  const openTool = (tool: TablePodiumTool) => {
    if (tool === "grimoire") {
      openOverlay("roster");

      return;
    }

    setMenuSection(
      tool === "queue" ? "queue" : tool === "log" ? "log" : tool === "timer" ? "timer" : null,
    );
    openOverlay("menu");
  };

  const openHandoff = (kind: PrivateCardKind, key: string | null) => {
    const nextContext = privateContext(state, kind, key);

    if (!nextContext) {
      setRejection({ text: t("tableHandoffUnavailable"), code: null });

      return;
    }

    if (!ports.router.beginTableHandoff()) {
      drafts.setOverlay(null);
      setRejection({ text: t("tableHandoffUnavailable"), code: null });

      return;
    }

    returnFocus.current =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    setHandoff({ kind, key, context: nextContext, state: structuredClone(state) });

    if (kind === "player" && key) drafts.setPlayerCardId(key);

    if (kind === "info" && key) drafts.setInfoKey(key);
    setRunState(null);
    drafts.setOverlay(kind);
  };

  const returnHandoff = () => {
    if (overlay !== "covered") return;

    if (!ports.router.returnTableHandoff()) {
      setRejection({ text: t("tableHandoffUnavailable"), code: null });

      return;
    }

    setHandoff(null);
    drafts.setOverlay(null);
  };

  const record = (result: TableRunResult, entryStepKey: string | null = null) => {
    setRunState(
      result.status === "requires-storyteller-choice" ||
        (result.status === "allowed" && result.followUp)
        ? { outcome: result, stepKey: entryStepKey }
        : null,
    );
    setRejection(result.rejection);

    return result;
  };

  const selectSeat = (playerId: string) => {
    if (!state.players[playerId]) return;

    const targetStep =
      state.phase === "night" && !projection.pendingDemonChange ? projection.step : null;

    if (targetStep && targetStep.targetMode !== "none") {
      applySeatTarget(drafts, state, targetStep, playerId);
      setRunState(null);

      return;
    }

    openHandoff("player", playerId);
  };

  const showReveal = (reveal: PrivateReveal) => {
    drafts.setReveal(reveal);
    openHandoff("reveal", null);
  };

  let privateCard: ReactNode = null;

  if (isPrivate) {
    if (handoffLive && handoff) {
      const frozenStep =
        handoff.kind === "info" && handoff.key
          ? (handoff.state.night.queue.find((candidate) => candidate.key === handoff.key) ?? null)
          : null;

      const frozenContext = frozenStep ? stepContext(handoff.state, drafts, frozenStep) : null;

      privateCard = (
        <TablePrivateCard
          state={handoff.state}
          ports={ports}
          kind={handoff.kind}
          handoffKey={handoff.key}
          context={frozenContext}
          reveal={drafts.reveal}
          onClose={closeOverlay}
        />
      );
    } else {
      privateCard = (
        <TableCoveredCard
          ports={ports}
          message={rejection ? rejectionText(rejection, t) : null}
          onReturn={returnHandoff}
        />
      );
    }
  } else if (isCovered) {
    privateCard = (
      <TableCoveredCard
        ports={ports}
        message={rejection ? rejectionText(rejection, t) : null}
        onReturn={returnHandoff}
      />
    );
  }

  const scriptName = state.script?.name ?? t("sheetScenarioTb");

  return (
    <div className="pt-table-room" data-partitura-table="" data-phase={state.phase}>
      <div hidden={privacy} className="pt-table-console" data-table-console="">
        <TableRoomHeader state={state} ports={ports} phase="night" />

        <TableUtilitiesBar
          ports={ports}
          controller={controller}
          drafts={drafts}
          duplicateSave={snapshot.duplicateSave}
          onRejection={setRejection}
          onOpenOverlay={openUtility}
        />

        {rejection ? (
          <div className="pt-alert" role="alert" data-table-rejection="">
            <b className="pt-alert-title">{t("ui.rejectedTitle")}</b>
            <p>{rejectionText(rejection, t) || t("setupErrors")}</p>
            <button
              className={buttonClassName("secondary")}
              type="button"
              data-act="dismiss-rejection"
              onClick={() => setRejection(null)}
            >
              {t("ui.dismiss")}
            </button>
          </div>
        ) : null}

        {overlay === "revealPick" ? (
          <TableRevealPicker
            state={state}
            ports={ports}
            onShowReveal={showReveal}
            onClose={closeOverlay}
          />
        ) : (
          <>
            <TableNightCue
              state={state}
              ports={ports}
              projection={projection}
              onOpenBluffs={() => openHandoff("bluffs", null)}
            />
            <div className="pt-table-grid" data-table-grid="">
              <div className="pt-board-col" data-table-board-col="">
                <section className="pt-table-circle-panel" aria-labelledby="table-circle-title">
                  <div className="pt-table-section-head">
                    <h2 id="table-circle-title" className="pt-dict-subtitle">
                      {t("partitura.tableCircle")}
                    </h2>
                    <span className="pt-help">{scriptName}</span>
                  </div>
                  <TableNightCircle
                    state={state}
                    ports={ports}
                    drafts={drafts}
                    onSelectSeat={selectSeat}
                  />
                </section>
              </div>
              <div className="pt-podium-col" data-table-podium-col="">
                <TableNightPodium
                  state={state}
                  ports={ports}
                  drafts={drafts}
                  controller={controller}
                  runState={runState}
                  context={context}
                  preview={completePreview}
                  endPreview={endPreview}
                  onResult={record}
                  onOpenInfo={(key) => openHandoff("info", key)}
                  onOpenGrimoire={(key) => openHandoff("grimoire", key)}
                  onShowReveal={showReveal}
                  onResetStep={(draftKey) => {
                    drafts.clearStep(draftKey);
                    setRunState(null);
                    setRejection(null);
                  }}
                  onChoiceApplied={() => {
                    setRunState(null);
                    setRejection(null);
                  }}
                  onOpenTool={openTool}
                />
                <TableLogPreview state={state} ports={ports} onOpenLog={() => openTool("log")} />
              </div>
            </div>
          </>
        )}
      </div>
      {privateCard}
      <TableUtilityDialogs
        state={state}
        ports={ports}
        controller={controller}
        drafts={drafts}
        onResult={record}
        onRejection={setRejection}
        onOpenOverlay={openUtility}
        onCloseOverlay={closeOverlay}
        onOpenReveal={() => openOverlay("revealPick")}
        onOpenBluffs={() => openHandoff("bluffs", null)}
        menuSection={menuSection}
      />
    </div>
  );
}
