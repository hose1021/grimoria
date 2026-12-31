import { useRoute } from "../router.ts";
import type { RouteStore } from "../router.ts";
import type { ShellPorts } from "../ports.ts";
import { parseReferenceRoute } from "../reference-route.ts";
import { parseSheetRoute } from "../sheet-route.ts";
import { PartituraShell } from "./shell/PartituraShell.tsx";
import { PartituraHomeScreen } from "./screens/home/HomeScreen.tsx";
import { PartituraChangelogScreen } from "./screens/changelog/ChangelogScreen.tsx";
import { PartituraSetupScreen } from "./screens/setup/PartituraSetupScreen.tsx";
import { PartituraSecretsScreen } from "./screens/setup/PartituraSecretsScreen.tsx";
import { PartituraSeatScreen } from "./screens/setup/PartituraSeatScreen.tsx";
import { PartituraDictionaryScreen } from "./screens/dictionary/DictionaryScreen.tsx";
import { PartituraNotesScreen } from "./screens/notes/NotesScreen.tsx";
import { PartituraTableScreen } from "./screens/table/PartituraTableScreen.tsx";

export interface PartituraAppProps {
  ports: ShellPorts;
  route: RouteStore;
}

export function PartituraApp({ ports, route }: PartituraAppProps) {
  const snapshot = useRoute(route);
  const clean = snapshot.path.split(/[?#]/, 1)[0] || "/";
  const path = clean.length > 1 ? clean.replace(/\/+$/, "") : "/";

  const shellPath = path.startsWith("/role/")
    ? "/reference/" + path.slice("/role/".length)
    : snapshot.path;

  if (path === "/") {
    return (
      <PartituraShell ports={ports} path={snapshot.path}>
        <PartituraHomeScreen ports={ports} />
      </PartituraShell>
    );
  }

  if (path === "/bag") {
    return (
      <PartituraShell ports={ports} path={snapshot.path}>
        <PartituraSetupScreen ports={ports} />
      </PartituraShell>
    );
  }

  if (path === "/secrets") {
    return (
      <PartituraShell ports={ports} path={snapshot.path}>
        <PartituraSecretsScreen ports={ports} />
      </PartituraShell>
    );
  }

  if (path === "/seat") {
    return (
      <PartituraShell ports={ports} path={snapshot.path}>
        <PartituraSeatScreen ports={ports} />
      </PartituraShell>
    );
  }

  if (path === "/notes") {
    return (
      <PartituraShell ports={ports} path={snapshot.path}>
        <PartituraNotesScreen ports={ports} />
      </PartituraShell>
    );
  }

  if (path === "/table") {
    return (
      <PartituraShell ports={ports} path={snapshot.path}>
        <PartituraTableScreen ports={ports} />
      </PartituraShell>
    );
  }

  if (path === "/changelog") {
    return (
      <PartituraShell ports={ports} path={snapshot.path}>
        <PartituraChangelogScreen ports={ports} />
      </PartituraShell>
    );
  }

  if (parseReferenceRoute(path) || parseSheetRoute(path) || path === "/help") {
    return (
      <PartituraShell ports={ports} path={shellPath}>
        <PartituraDictionaryScreen ports={ports} path={path} />
      </PartituraShell>
    );
  }

  // Unknown and malformed paths keep the production /table fallback in the
  // active Partitura shell instead of blanking or dropping to classic.
  return (
    <PartituraShell ports={ports} path="/table">
      <PartituraTableScreen ports={ports} />
    </PartituraShell>
  );
}
