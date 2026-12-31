// The Partitura public handoff is a standalone minimal surface. It mounts
// outside the host PartituraShell and ShellProvider, so no host navigation,
// storage chrome or Storyteller ports reach the player.
import type { PlayerHandoffPort } from "../../player-handoff-port.ts";
import { HandoffSurface } from "./HandoffSurface.tsx";

export function PartituraHandoff({ port }: { port: PlayerHandoffPort }) {
  return (
    <div data-ui="partitura" className="pt-public" data-partitura-handoff="">
      <HandoffSurface port={port} variant="partitura" />
    </div>
  );
}
