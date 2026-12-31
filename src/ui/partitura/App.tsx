import { useRoute } from "../router.ts";
import type { RouteStore } from "../router.ts";
import type { ShellPorts } from "../ports.ts";
import { PartituraShell } from "./shell/PartituraShell.tsx";
import { PartituraHomeScreen } from "./screens/home/HomeScreen.tsx";
import { PartituraSetupScreen } from "./screens/setup/PartituraSetupScreen.tsx";

export interface PartituraAppProps {
  ports: ShellPorts;
  route: RouteStore;
}

export function PartituraApp({ ports, route }: PartituraAppProps) {
  const snapshot = useRoute(route);
  const clean = snapshot.path.split(/[?#]/, 1)[0] || "/";
  const path = clean.length > 1 ? clean.replace(/\/+$/, "") : "/";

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

  return null;
}
