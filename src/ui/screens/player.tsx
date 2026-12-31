// The classic /player route renders the shared public handoff surface. The
// surface talks to the game only through PlayerHandoffPort.
import type { PlayerHandoffPort } from "../player-handoff-port.ts";
import { HandoffSurface } from "../partitura/handoff/HandoffSurface.tsx";

export function PlayerScreen({ port }: { port: PlayerHandoffPort }) {
  return <HandoffSurface port={port} />;
}
