import { parseReferenceRoute } from "../ui/reference-route.ts";
import { parseSheetRoute } from "../ui/sheet-route.ts";

export function needsRestoredHandoff(persisted: boolean, path: string): boolean {
  return (
    persisted &&
    path !== "/intel" &&
    path !== "/notes" &&
    path !== "/changelog" &&
    path !== "/help" &&
    path !== "/demo" &&
    !parseSheetRoute(path) &&
    !parseReferenceRoute(path)
  );
}
