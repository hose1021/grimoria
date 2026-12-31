// The `/table` Partitura route dispatcher: night, day/over and the pre-night
// setup board over the production store snapshot.
import { useMemo, useState } from "react";
import type { ShellPorts } from "../../../ports.ts";
import { useGame } from "../../../store/use-game.ts";
import { useTableDrafts } from "../../../screens/table/drafts.ts";
import type { Rejection } from "../../../screens/table/helpers.ts";
import { createTableController, tableControllerPorts } from "./controller.ts";
import { PartituraTableDayScreen } from "./TableDayScreen.tsx";
import { PartituraTableNightScreen } from "./TableNightScreen.tsx";
import { TableSetupBoard } from "./TableSetupBoard.tsx";
import { TableUtilitiesBar, TableUtilityDialogs } from "./TableUtilities.tsx";
import type { TableUtilityOverlay } from "./table-utilities.ts";

function PartituraTableSetup({ ports }: { ports: ShellPorts }) {
  const { state, duplicateSave } = useGame(ports.game);
  const [rejection, setRejection] = useState<Rejection | null>(null);
  const controller = useMemo(() => createTableController(tableControllerPorts(ports)), [ports]);
  const drafts = useTableDrafts(false, null, false);

  const openOverlay = (next: TableUtilityOverlay | "revealPick") => {
    drafts.setOverlay(next);
  };

  return (
    <>
      <TableSetupBoard
        state={state}
        ports={ports}
        controller={controller}
        rejection={rejection}
        tools={
          <TableUtilitiesBar
            ports={ports}
            controller={controller}
            drafts={drafts}
            duplicateSave={duplicateSave}
            onRejection={setRejection}
            onOpenOverlay={openOverlay}
          />
        }
        onResult={(result) => setRejection(result.rejection)}
      />
      <TableUtilityDialogs
        state={state}
        ports={ports}
        controller={controller}
        drafts={drafts}
        onResult={(result) => setRejection(result.rejection)}
        onRejection={setRejection}
        onOpenOverlay={openOverlay}
        onCloseOverlay={() => drafts.closeOverlay()}
        onOpenReveal={() => {}}
        onOpenBluffs={() => {}}
      />
    </>
  );
}

export function PartituraTableScreen({ ports }: { ports: ShellPorts }) {
  const { state } = useGame(ports.game);

  if (state.phase === "night") return <PartituraTableNightScreen ports={ports} />;

  if (state.phase === "day" || state.phase === "over" || state.winner)
    return <PartituraTableDayScreen ports={ports} />;

  return <PartituraTableSetup ports={ports} />;
}
