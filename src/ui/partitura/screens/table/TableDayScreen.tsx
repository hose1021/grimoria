// Partitura's table day and over room. It reads the published game through one
// subscription, drives the shipped production day path through the PR-10
// controller and production helpers, and guards private cards with the
// in-place table handoff latch. No rule or winner is computed here.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { ReactNode } from "react";
import { orderedPlayers } from "../../../../core/model/state.ts";
import type { PrivateReveal } from "../../../../core/model/reveal.ts";
import type { GameState } from "../../../../core/model/types.ts";
import { tableProjection } from "../../../../application/read-models/table.ts";
import type { ShellPorts } from "../../../ports.ts";
import { useGame } from "../../../store/use-game.ts";
import { useTableDrafts } from "../../../screens/table/drafts.ts";
import { privateContext } from "../../../screens/table/handoff.ts";
import { rejectionText, type Rejection } from "../../../screens/table/helpers.ts";
import { buttonClassName } from "../../components/classes.ts";
import { createTableController, tableControllerPorts } from "./controller.ts";
import type { TableRunResult } from "./controller.ts";
import { TableDayHelp } from "./TableDayHelp.tsx";
import {
  TableCorrectionForm,
  TableDayExecution,
  TableDayOver,
  TableDaySeatPanel,
  TableDayVoteNotes,
  TableRevealPicker,
} from "./TableDayPodium.tsx";
import { TableNightCircle } from "./TableNightCircle.tsx";
import { TableCoveredCard, TablePrivateCard } from "./TablePrivateCards.tsx";
import {
  TableDayCue,
  TableLogPreview,
  TableRoomHeader,
  type TablePodiumTool,
} from "./TableRoom.tsx";
import { TableUtilitiesBar, TableUtilityDialogs } from "./TableUtilities.tsx";
import { initialCorrectionDraft } from "./table-day.ts";
import { focusTableHandoff, watchTableHandoff } from "./table-night.ts";
import type { TableMenuSection, TableUtilityOverlay } from "./table-utilities.ts";

interface OpenHandoff {
  kind: "player" | "reveal" | "bluffs";
  key: string | null;
  context: string;
  state: GameState;
}

export function PartituraTableDayScreen({ ports }: { ports: ShellPorts }) {
  const snapshot = useGame(ports.game);
  const state = snapshot.state;
  const t = ports.strings.t;
  const controller = useMemo(() => createTableController(tableControllerPorts(ports)), [ports]);
  const [guided] = useState(() => ports.prefs.read("pg.guided") === "true");
  const [initiallyCovered] = useState(() => ports.router.tableHandoffActive());
  const drafts = useTableDrafts(guided, null, initiallyCovered);
  const [selectedSeat, setSelectedSeat] = useState<string | null>(null);
  const [handoff, setHandoff] = useState<OpenHandoff | null>(null);
  const [rejection, setRejection] = useState<Rejection | null>(null);
  const [newArmed, setNewArmed] = useState(false);
  const [menuSection, setMenuSection] = useState<TableMenuSection | null>(null);
  const returnFocus = useRef<HTMLElement | null>(null);
  const hadOverlay = useRef(false);
  const gameIdentity = useRef(state.createdAt);

  const overlay = drafts.overlay;
  const isPrivate = overlay === "player" || overlay === "reveal" || overlay === "bluffs";
  const isCovered = overlay === "covered";
  const privacy = isPrivate || isCovered;
  const isOver = Boolean(state.winner) || state.phase === "over";

  const projection = tableProjection(state);

  const dayOpen =
    state.phase === "day" && !state.day.execution && !state.day.ended && !state.winner;

  const executePreview = useMemo(
    () =>
      dayOpen && drafts.executeTarget
        ? controller.preview({
            type: "executeByDecision",
            payload: {
              playerId: drafts.executeTarget,
              options: { survives: drafts.executeSurvives },
            },
          })
        : null,
    [controller, dayOpen, drafts.executeTarget, drafts.executeSurvives, snapshot.viewVersion],
  );

  const endPreview = useMemo(
    () => (dayOpen ? controller.preview({ type: "endDay", payload: {} }) : null),
    [controller, dayOpen, snapshot.viewVersion],
  );

  useEffect(() => {
    drafts.setExecuteTarget("");
    drafts.setExecuteSurvives(false);
  }, [
    state.createdAt,
    state.phase,
    state.day.number,
    state.night.number,
    drafts.setExecuteTarget,
    drafts.setExecuteSurvives,
  ]);

  useEffect(() => {
    if (gameIdentity.current === state.createdAt) return;
    gameIdentity.current = state.createdAt;
    drafts.resetStepDrafts();
    setHandoff(null);
    setSelectedSeat(null);
    setRejection(null);
    setNewArmed(false);
    controller.clearStepDraft();
  }, [state.createdAt, drafts.resetStepDrafts, controller]);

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

  const openHandoff = (kind: "player" | "reveal" | "bluffs", key: string | null) => {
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

  const record = (result: TableRunResult) => {
    setRejection(result.rejection);

    return result;
  };

  const openCorrection = (playerId?: string) => {
    drafts.setCorrection(initialCorrectionDraft(state, playerId));
    drafts.setOverlay("correction");
  };

  const showReveal = (reveal: PrivateReveal) => {
    drafts.setReveal(reveal);
    openHandoff("reveal", null);
  };

  const openExport = () => {
    try {
      drafts.setExportText(controller.exportGame());
      openOverlay("export");
    } catch (error) {
      setRejection({
        code: null,
        text: error instanceof Error ? error.message : String(error),
      });
    }
  };

  const startNewGame = () => {
    if (!newArmed) {
      setNewArmed(true);
      window.alert(t("ui.newConfirm"));

      return;
    }

    setNewArmed(false);
    const result = controller.run({ type: "newGame", payload: { count: 8 } });

    if (result.status === "allowed") {
      drafts.resetStepDrafts();
      drafts.setExecuteTarget("");
      drafts.setExecuteSurvives(false);
      setRejection(null);
      ports.router.go("/bag");

      return;
    }

    setRejection(result.rejection);
  };

  let privateCard: ReactNode = null;

  if (isPrivate) {
    if (handoffLive && handoff) {
      privateCard = (
        <TablePrivateCard
          state={handoff.state}
          ports={ports}
          kind={handoff.kind}
          handoffKey={handoff.key}
          context={null}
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
  const firstSeat = orderedPlayers(state)[0]?.id;
  const selectedPlayer = selectedSeat ? state.players[selectedSeat] : null;

  return (
    <div className="pt-table-room pt-day-room" data-partitura-table-day="" data-phase={state.phase}>
      <div hidden={privacy} className="pt-table-console" data-table-console="">
        <TableRoomHeader state={state} ports={ports} phase={isOver ? "over" : "day"} />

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

        {overlay === "correction" && drafts.correction ? (
          <TableCorrectionForm
            state={state}
            ports={ports}
            controller={controller}
            initial={drafts.correction}
            onClose={closeOverlay}
            onResult={record}
          />
        ) : isOver ? (
          <TableDayOver
            state={state}
            ports={ports}
            controller={controller}
            onResult={record}
            onOpenCorrection={() => openCorrection()}
            onExport={openExport}
            onNewGame={startNewGame}
          />
        ) : overlay === "revealPick" ? (
          <TableRevealPicker
            state={state}
            ports={ports}
            onShowReveal={showReveal}
            onClose={closeOverlay}
          />
        ) : (
          <>
            <TableDayCue state={state} ports={ports} projection={projection} />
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
                    selectedId={drafts.executeTarget}
                    onSelectSeat={(playerId) => setSelectedSeat(playerId)}
                  />
                  <div className="pt-actions">
                    <button
                      className={buttonClassName("secondary")}
                      type="button"
                      data-act="reveal-open"
                      onClick={() => openOverlay("revealPick")}
                    >
                      {t("reveal.title")}
                    </button>
                    <button
                      className={buttonClassName("secondary")}
                      type="button"
                      data-act="open-correction"
                      data-player={firstSeat ?? ""}
                      disabled={!firstSeat}
                      onClick={() => openCorrection(firstSeat)}
                    >
                      {t("correction")}
                    </button>
                  </div>
                </section>
              </div>

              <div className="pt-podium-col" data-table-podium-col="">
                {selectedPlayer ? (
                  <TableDaySeatPanel
                    state={state}
                    ports={ports}
                    controller={controller}
                    playerId={selectedPlayer.id}
                    executeTarget={drafts.executeTarget}
                    onExecuteTarget={drafts.setExecuteTarget}
                    onExecuteSurvives={drafts.setExecuteSurvives}
                    onResult={record}
                    onOpenCorrection={openCorrection}
                    onShowCard={(playerId) => openHandoff("player", playerId)}
                    onClose={() => setSelectedSeat(null)}
                  />
                ) : null}
                <TableDayExecution
                  state={state}
                  ports={ports}
                  controller={controller}
                  executeTarget={drafts.executeTarget}
                  onExecuteTarget={drafts.setExecuteTarget}
                  executeSurvives={drafts.executeSurvives}
                  onExecuteSurvives={drafts.setExecuteSurvives}
                  preview={executePreview}
                  endPreview={endPreview}
                  onResult={record}
                  onOpenTool={openTool}
                />
                <TableDayVoteNotes
                  state={state}
                  ports={ports}
                  controller={controller}
                  onResult={record}
                />
                <TableDayHelp
                  state={state}
                  ports={ports}
                  controller={controller}
                  drafts={drafts}
                  onResult={record}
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
