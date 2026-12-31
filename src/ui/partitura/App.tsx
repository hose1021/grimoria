import { useRoute } from "../router.ts";
import type { RouteStore } from "../router.ts";
import type { ShellPorts } from "../ports.ts";
import { parseReferenceRoute } from "../reference-route.ts";
import { parseSheetRoute } from "../sheet-route.ts";
import { PartituraShell } from "./shell/PartituraShell.tsx";
import { PartituraHomeScreen } from "./screens/home/HomeScreen.tsx";
import { PartituraDictionaryScreen } from "./screens/dictionary/DictionaryScreen.tsx";
import { PartituraNotesScreen } from "./screens/notes/NotesScreen.tsx";

export interface PartituraAppProps {
  ports: ShellPorts;
  route: RouteStore;
}

export function PartituraApp({ ports, route }: PartituraAppProps) {
  const snapshot = useRoute(route);
  const path = snapshot.path.split(/[?#]/, 1)[0] || "/";

  if (path === "/") {
    return (
      <PartituraShell ports={ports} path={snapshot.path}>
        <PartituraHomeScreen ports={ports} />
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

  if (parseReferenceRoute(path) || parseSheetRoute(path) || path === "/help") {
    return (
      <PartituraShell ports={ports} path={snapshot.path}>
        <PartituraDictionaryScreen ports={ports} path={path} />
      </PartituraShell>
    );
  }

  return null;
}
