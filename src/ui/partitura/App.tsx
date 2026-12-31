import { useRoute } from "../router.ts";
import type { RouteStore } from "../router.ts";
import type { ShellPorts } from "../ports.ts";
import { PartituraShell } from "./shell/PartituraShell.tsx";
import { PartituraHomeScreen } from "./screens/home/HomeScreen.tsx";

export interface PartituraAppProps {
  ports: ShellPorts;
  route: RouteStore;
}

export function PartituraApp({ ports, route }: PartituraAppProps) {
  const snapshot = useRoute(route);
  const path = snapshot.path.split(/[?#]/, 1)[0] || "/";

  if (path !== "/") return null;

  return (
    <PartituraShell ports={ports} path={snapshot.path}>
      <PartituraHomeScreen ports={ports} />
    </PartituraShell>
  );
}
