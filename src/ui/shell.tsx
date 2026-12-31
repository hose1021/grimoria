// The home screen is eager. Other routes load their code on navigation.
import {
  Component,
  Suspense,
  lazy,
  useEffect,
  type FunctionComponent,
  type ReactNode,
} from "react";
import { LegacyBridge } from "./legacy-bridge.tsx";
import { type ShellPorts, useShellPorts } from "./ports.ts";
import type { PlayerHandoffPort } from "./player-handoff-port.ts";
import { parseReferenceRoute } from "./reference-route.ts";
import { parseSheetRoute } from "./sheet-route.ts";
import { useRoute } from "./router.ts";
import type { RouteSnapshot, RouteStore } from "./router.ts";
import type { SheetScreenProps } from "./screens/sheet.tsx";
import type { ReferenceScreenProps } from "./screens/reference/index.tsx";
import { HomeScreen } from "./screens/home.tsx";
import { resolveUiVariant } from "./ui-variant.ts";

function UnavailableScreen() {
  const ports = useShellPorts();

  return (
    <main className="mx-auto max-w-160 p-4">
      <h1 role="alert">{ports.strings.t("screenFailed")}</h1>
      <div className="mt-3 flex gap-3">
        <button type="button" className="btn" onClick={() => window.location.reload()}>
          {ports.strings.t("retry")}
        </button>
        <a className="btn" href={ports.router.path("/")}>
          {ports.strings.t("navHome")}
        </a>
      </div>
    </main>
  );
}

function lazyScreen<Props = object>(load: () => Promise<FunctionComponent<Props>>) {
  return lazy<FunctionComponent<Props>>(async () => ({
    default: await load().catch(() => UnavailableScreen),
  }));
}

const IntelScreen = lazyScreen(() =>
  import("./screens/intel/index.tsx").then((module) => module.IntelScreen),
);

const PlayerScreen = lazyScreen(() =>
  import("./screens/player.tsx").then((module) => module.PlayerScreen),
);

const SeatScreen = lazyScreen(() =>
  import("./screens/seat.tsx").then((module) => module.SeatScreen),
);

const SecretsScreen = lazyScreen(() =>
  import("./screens/secrets.tsx").then((module) => module.SecretsScreen),
);

const BagScreen = lazyScreen(() => import("./screens/bag.tsx").then((module) => module.BagScreen));

const ChangelogScreen = lazyScreen(() =>
  import("./screens/changelog.tsx").then((module) => module.ChangelogScreen),
);

const SheetScreen = lazyScreen<SheetScreenProps>(() =>
  import("./screens/sheet.tsx").then((module) => module.SheetScreen),
);

const ReferenceScreen = lazyScreen<ReferenceScreenProps>(() =>
  import("./screens/reference/index.tsx").then((module) => module.ReferenceScreen),
);

const TableScreen = lazyScreen(() =>
  import("./screens/table/index.tsx").then((module) => module.TableScreen),
);

const LazyPartituraApp = lazy(() =>
  import("./partitura/App.tsx").then((module) => ({ default: module.PartituraApp })),
);

class PartituraBoundary extends Component<
  { fallback: ReactNode; children: ReactNode },
  { failed: boolean }
> {
  state = { failed: false };

  static getDerivedStateFromError() {
    return { failed: true };
  }

  render() {
    return this.state.failed ? this.props.fallback : this.props.children;
  }
}

function resolveKey(path: string, ports: ShellPorts): string {
  if (path === "/") return "/";

  if (path === "/intel") return "/intel";

  if (path === "/notes") return "/notes";

  if (path === "/player") return "/player";

  if (path === "/seat") return "/seat";

  if (path === "/secrets") return "/secrets";

  if (path === "/bag") return "/bag";

  if (path === "/changelog") return "/changelog";

  if (Object.hasOwn(ports.legacy.screens, path)) return path;

  return "/table";
}

interface ClassicShellProps {
  ports: ShellPorts;
  playerHandoff: PlayerHandoffPort;
  snapshot: RouteSnapshot;
}

function ClassicShell({ ports, playerHandoff, snapshot }: ClassicShellProps) {
  const sheet = parseSheetRoute(snapshot.path);
  const reference = parseReferenceRoute(snapshot.path);
  const key = sheet ? "/sheet" : reference ? "/reference" : resolveKey(snapshot.path, ports);

  if (sheet) {
    return (
      <SheetScreen key={key} lang={sheet.lang ?? ports.locale.current()} edition={sheet.edition} />
    );
  }

  if (key === "/") return <HomeScreen key={key} />;

  if (key === "/intel") return <IntelScreen key={key} />;

  if (key === "/player") return <PlayerScreen key={key} port={playerHandoff} />;

  if (key === "/seat") return <SeatScreen key={key} />;

  if (key === "/secrets") return <SecretsScreen key={key} />;

  if (key === "/bag") return <BagScreen key={key} />;

  if (key === "/changelog") return <ChangelogScreen key={key} />;

  if (reference) return <ReferenceScreen key={key} roleId={reference.roleId} />;

  if (key === "/table" || key === "/notes") return <TableScreen key={key} />;
  const screen = ports.legacy.screens[key];

  if (!screen) return null;

  return <LegacyBridge key={`${key}:${snapshot.version}`} screen={screen} />;
}

export interface ShellProps {
  ports: ShellPorts;
  route: RouteStore;
  playerHandoff: PlayerHandoffPort;
  uiPreference: string | null;
}

export function Shell({ ports, route, playerHandoff, uiPreference }: ShellProps) {
  const snapshot = useRoute(route);
  const sheet = parseSheetRoute(snapshot.path);
  const reference = parseReferenceRoute(snapshot.path);
  const key = sheet ? "/sheet" : reference ? "/reference" : resolveKey(snapshot.path, ports);

  // The browser harness and the legacy screens read the route from here.
  useEffect(() => {
    document.body.dataset.route = key === "/" ? "home" : key.slice(1);
  }, [key, snapshot.version]);

  if (resolveUiVariant(uiPreference, snapshot.path) === "partitura") {
    return (
      <PartituraBoundary
        fallback={<ClassicShell ports={ports} playerHandoff={playerHandoff} snapshot={snapshot} />}
      >
        <Suspense
          fallback={
            <p role="status" className="p-4">
              {ports.strings.t("screenLoading")}
            </p>
          }
        >
          <LazyPartituraApp ports={ports} route={route} />
        </Suspense>
      </PartituraBoundary>
    );
  }

  return <ClassicShell ports={ports} playerHandoff={playerHandoff} snapshot={snapshot} />;
}
