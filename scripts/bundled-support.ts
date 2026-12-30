import {
  OFFICIAL_SCRIPTS,
  alVsAlScript,
  badMoonRisingScript,
  catfishingScript,
  chatastropheScript,
  comradeDemonScript,
  sectsAndVioletsScript,
  troubleBrewingScript,
} from "../src/core/model/scripts.ts";
import type { Script } from "../src/core/model/types.ts";

interface ScriptFactories {
  [scenarioId: string]: () => Script;
}

const factories: ScriptFactories = {
  tb: troubleBrewingScript,
  bmr: badMoonRisingScript,
  snv: sectsAndVioletsScript,
  alvsal: alVsAlScript,
  chatastrophe: chatastropheScript,
  comradedemon: comradeDemonScript,
  catfishing: catfishingScript,
};

// Drive acceptance from the picker roster: adding a bundled scenario must
// either supply its factory here or fail, never silently omit its evidence.
export function bundledSupportRows() {
  return OFFICIAL_SCRIPTS.filter((entry) => entry.supported).map((entry) => {
    const factory = factories[entry.id];

    if (!factory) throw new Error(`Missing acceptance factory for bundled scenario ${entry.id}`);
    const script = factory();

    if (script.id !== entry.id || script.roles.length !== entry.roleCount) {
      throw new Error(`Acceptance roster disagrees with bundled scenario ${entry.id}`);
    }

    return {
      label: entry.id === "snv" ? "Sects & Violets" : entry.name,
      script,
    };
  });
}
