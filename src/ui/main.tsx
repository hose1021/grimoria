import { Suspense, lazy, useEffect } from "react";
import { createRoot } from "react-dom/client";
import { ShellProvider } from "./ports.ts";
import type { ShellPorts } from "./ports.ts";
import { useRoute, type RouteStore } from "./router.ts";
import { Shell } from "./shell.tsx";
import type { PlayerHandoffPort } from "./player-handoff-port.ts";
import { isPublicRoute } from "./public-route.ts";
import { resolveUiVariant } from "./ui-variant.ts";

const LazyPlayerScreen = lazy(() =>
  import("./screens/player.tsx").then((module) => ({ default: module.PlayerScreen })),
);

const LazyPartituraHandoff = lazy(() =>
  import("./partitura/handoff/PartituraHandoff.tsx").then((module) => ({
    default: module.PartituraHandoff,
  })),
);

export interface ShellProps {
  ports: ShellPorts;
  route: RouteStore;
  playerHandoff: PlayerHandoffPort;
  uiPreference: string | null;
}

function Root({ ports, route, playerHandoff, uiPreference }: ShellProps) {
  const snapshot = useRoute(route);
  const publicRoute = isPublicRoute(snapshot.path);

  useEffect(() => {
    if (publicRoute) document.body.dataset.route = "player";
  }, [publicRoute, snapshot.version]);

  if (publicRoute) {
    const partitura = resolveUiVariant(uiPreference, snapshot.path) === "partitura";
    const loading = ports.strings.t("screenLoading");

    if (partitura) {
      return (
        <Suspense
          fallback={
            <div data-ui="partitura" className="pt-public">
              <main className="mx-auto max-w-160 p-4">
                <p role="status">{loading}</p>
              </main>
            </div>
          }
        >
          <LazyPartituraHandoff port={playerHandoff} />
        </Suspense>
      );
    }

    return (
      <Suspense
        fallback={
          <main className="mx-auto max-w-160 p-4">
            <p role="status">{loading}</p>
          </main>
        }
      >
        <LazyPlayerScreen port={playerHandoff} />
      </Suspense>
    );
  }

  return (
    <ShellProvider value={ports}>
      <Suspense
        fallback={
          <p role="status" className="p-4">
            {ports.strings.t("screenLoading")}
          </p>
        }
      >
        <Shell ports={ports} route={route} uiPreference={uiPreference} />
      </Suspense>
    </ShellProvider>
  );
}

export function mountShell(
  element: HTMLElement,
  ports: ShellPorts,
  route: RouteStore,
  playerHandoff: PlayerHandoffPort,
  uiPreference: string | null,
): () => void {
  const root = createRoot(element);
  root.render(
    <Root ports={ports} route={route} playerHandoff={playerHandoff} uiPreference={uiPreference} />,
  );

  return () => root.unmount();
}
