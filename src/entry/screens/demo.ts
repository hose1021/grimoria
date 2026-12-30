// @ts-check
import { isString } from "../../core/model/external.ts";
import { assetUrl } from "../../infrastructure/platform/asset-url.ts";
import { path } from "../../infrastructure/routing/history-router.ts";
import { esc } from "../../ui/dom.ts";
import { appBarMarkup } from "../../ui/components/arcane/app-bar-html.ts";
import { initAppBarMenu } from "../../ui/components/arcane/app-bar-menu.ts";
import { createGame, orderedPlayers, livingPlayers } from "../../core/model/state.ts";
import { roleById } from "../../infrastructure/catalog/role-catalog.ts";
import {
  autoSecrets,
  completeStep,
  dealGame,
  endDay,
  endNight,
  execute as executeGame,
  nominate,
  openNominations,
  recordVotes,
  startNight,
} from "../../core/engine/index.ts";
import { t, teamText } from "../../ui/i18n/strings.ts";
import { localizeLogText } from "../../ui/i18n/log-text.ts";
import { createLocalPreferences } from "../../infrastructure/preferences/local-preferences.ts";
import type { GameState } from "../../core/model/types.ts";

type Scene = { title: string; text: string; run: () => void };

let abort: AbortController | null = null;
const preferences = createLocalPreferences();
let demo: GameState | null = null;
let sceneIndex = 0;
let errorText = "";

const NAME_KEYS = [
  "demoName1",
  "demoName2",
  "demoName3",
  "demoName4",
  "demoName5",
  "demoName6",
  "demoName7",
  "demoName8",
  "demoName9",
  "demoName10",
] as const;

const ASSIGNMENT = {
  1: "washerwoman",
  2: "chef",
  3: "empath",
  4: "fortuneteller",
  5: "undertaker",
  6: "monk",
  7: "slayer",
  8: "poisoner",
  9: "spy",
  10: "imp",
};

const DEMO_BAG = {
  roles: [
    "washerwoman",
    "chef",
    "empath",
    "fortuneteller",
    "undertaker",
    "monk",
    "slayer",
    "poisoner",
    "spy",
    "imp",
  ],
  bluffs: ["soldier", "virgin", "ravenkeeper"],
  drunkShownId: null,
};

function roleName(id: string | null | undefined): string {
  const role = roleById(id || "");

  return role ? role.name : id || "—";
}

function findStep(game: GameState, roleId: string) {
  return game.night.queue.find((step) => step.roleId === roleId && !step.done);
}

function findSystem(game: GameState, system: string) {
  return game.night.queue.find((step) => step.system === system && !step.done);
}

function must<T extends ExternalRecord>(result: T): T {
  if (result.ok === false) {
    throw new Error(isString(result.errorCode) ? t(result.errorCode) : t("demoStepFailed"));
  }

  return result;
}

function complete(
  game: GameState,
  roleId: string,
  options: { given?: ExternalRecord; targetIds?: string[] } = {},
) {
  const step = findStep(game, roleId);

  if (!step) throw new Error(t("demoNoStep", { role: roleName(roleId) }));

  return must(completeStep(game, step.key, options));
}

function completeSystem(game: GameState, system: string) {
  const step = findSystem(game, system);

  if (!step) return null;

  return must(completeStep(game, step.key, {}));
}

function createDemo(): GameState {
  const game = createGame(10);
  Object.entries(ASSIGNMENT).forEach(([id]) => {
    game.players[id].name = t(NAME_KEYS[Number(id) - 1]!);
  });
  game.setup.count = 10;
  game.setup.roles = DEMO_BAG.roles.slice();
  game.setup.bluffs = DEMO_BAG.bluffs.slice();
  game.setup.drunkShownId = DEMO_BAG.drunkShownId;
  must(dealGame(game, { assignment: ASSIGNMENT }));
  autoSecrets(game);
  // Sheet 1: Washerwoman learns Chef, with the Washerwoman herself as the decoy.
  game.setup.info.washerwoman = {
    roleId: "chef",
    pair: ["2", "1"],
    matchIndex: 0,
  };
  must(startNight(game));

  return game;
}

function demoVars() {
  const name = (n: number) => t(NAME_KEYS[n - 1]!);

  return {
    p1: name(1),
    p2: name(2),
    p9: name(9),
    p10: name(10),
    poisoner: roleName("poisoner"),
    empath: roleName("empath"),
    washerwoman: roleName("washerwoman"),
    chef: roleName("chef"),
    fortuneteller: roleName("fortuneteller"),
    spy: roleName("spy"),
    imp: roleName("imp"),
    monk: roleName("monk"),
    undertaker: roleName("undertaker"),
  };
}

function buildScenes(game: GameState): Scene[] {
  const vars = demoVars();

  return [
    {
      title: t("demoScene1Title", vars),
      text: t("demoScene1Text", vars),
      run: () => {
        completeSystem(game, "minioninfo");
        completeSystem(game, "demoninfo");
      },
    },
    {
      title: t("demoScene2Title", vars),
      text: t("demoScene2Text", vars),
      run: () => complete(game, "poisoner", { targetIds: ["3"] }),
    },
    {
      title: t("demoScene3Title", vars),
      text: t("demoScene3Text", vars),
      run: () => complete(game, "washerwoman"),
    },
    {
      title: t("demoScene4Title", vars),
      text: t("demoScene4Text", vars),
      run: () => complete(game, "chef", { given: { kind: "number", value: 2 } }),
    },
    {
      title: t("demoScene5Title", vars),
      text: t("demoScene5Text", vars),
      run: () =>
        complete(game, "empath", {
          given: { kind: "number", value: 1 },
        }),
    },
    {
      title: t("demoScene6Title", vars),
      text: t("demoScene6Text", vars),
      run: () => complete(game, "fortuneteller", { targetIds: ["1", "10"] }),
    },
    {
      title: t("demoScene7Title", vars),
      text: t("demoScene7Text", vars),
      run: () => complete(game, "spy"),
    },
    {
      title: t("demoScene8Title", vars),
      text: t("demoScene8Text", vars),
      run: () => must(endNight(game)),
    },
    {
      title: t("demoScene9Title", vars),
      text: t("demoScene9Text", vars),
      run: () => {
        must(openNominations(game));
        must(nominate(game, "1", "9"));
        must(recordVotes(game, game.day.nominations[0].id, ["1", "2", "3", "4", "5", "6"]));
        must(executeGame(game, game.day.nominations[0].id));
        must(endDay(game));
      },
    },
    {
      title: t("demoScene10Title", vars),
      text: t("demoScene10Text", vars),
      run: () => complete(game, "poisoner", { targetIds: ["3"] }),
    },
    {
      title: t("demoScene11Title", vars),
      text: t("demoScene11Text", vars),
      run: () => complete(game, "monk", { targetIds: ["4"] }),
    },
    {
      title: t("demoScene12Title", vars),
      text: t("demoScene12Text", vars),
      run: () => complete(game, "imp", { targetIds: ["2"] }),
    },
    {
      title: t("demoScene13Title", vars),
      text: t("demoScene13Text", vars),
      run: () =>
        complete(game, "empath", {
          given: { kind: "number", value: 1 },
        }),
    },
    {
      title: t("demoScene14Title", vars),
      text: t("demoScene14Text", vars),
      run: () => complete(game, "fortuneteller", { targetIds: ["1", "10"] }),
    },
    {
      title: t("demoScene15Title", vars),
      text: t("demoScene15Text", vars),
      run: () =>
        complete(game, "undertaker", {
          given: { kind: "character", roleId: "spy", playerId: "9" },
        }),
    },
    {
      title: t("demoScene16Title", vars),
      text: t("demoScene16Text", vars),
      run: () => must(endNight(game)),
    },
    {
      title: t("demoScene17Title", vars),
      text: t("demoScene17Text", vars),
      run: () => {
        must(openNominations(game));
        must(nominate(game, "1", "10"));
        must(recordVotes(game, game.day.nominations[0].id, ["1", "3", "4", "5", "6", "7"]));
        must(executeGame(game, game.day.nominations[0].id));
      },
    },
    {
      title: t("demoScene18Title", vars),
      text: t("demoScene18Text", vars),
      run: () => {},
    },
  ];
}

export function mount(root: HTMLElement): () => void {
  if (abort) abort.abort();
  abort = new AbortController();
  const { signal } = abort;
  initAppBarMenu(root, signal);

  if (!demo) {
    try {
      demo = createDemo();
    } catch (error) {
      demo = createGame(10);
      errorText = error instanceof Error ? error.message : String(error);
    }
  }

  let scenes: Scene[] = [];

  function render(): void {
    // SAFETY: mount and reset always assign a GameState before rendering.
    const game = demo as GameState;
    const living = livingPlayers(game).length;
    const winner = game.winner;
    scenes = buildScenes(game);
    const scene = scenes[Math.min(sceneIndex, scenes.length - 1)];
    const winnerKey = winner ? "winReason." + winner.reason : "";
    const winnerText = winnerKey ? t(winnerKey) : "";

    const winnerDetail =
      winner && winnerText && winnerText !== winnerKey ? winnerText : (winner?.detail ?? "");

    root.innerHTML = `${appBarMarkup({
      active: "demo",
      scriptName: demo?.script?.name ?? "",
      gamePhase: demo?.phase ?? "setup",
      href: path,
      brandUrl: assetUrl("favicon.svg"),
      readPref: (key) => preferences.get(key),
    })}
    <div class="demo mx-auto w-[min(1120px,100%)] px-4 pt-3.5 pb-12 max-[640px]:px-3">
    <header class="demo-head flex flex-wrap items-start justify-between gap-3 border-b border-edge px-0 pt-1 pb-3.5">
      <div class="min-w-0">
        <p class="m-0 text-[9.5px] font-[650] uppercase tracking-[0.18em] text-brass">${esc(t("demo"))}</p>
        <h1 class="my-0.5 font-role text-[24px] font-normal text-text max-[640px]:text-[20px]">${esc(t("demoTitle"))}</h1>
        <p class="m-0 max-w-[720px] text-[12px] leading-[1.5] text-muted">${esc(t("demoIntro"))}</p>
      </div>
      <nav class="demo-nav flex flex-wrap gap-1.5">
        <a class="btn" href="${path("table")}">${esc(t("table"))}</a>
        <button class="btn" type="button" data-act="reset">${esc(t("demoReset"))}</button>
      </nav>
    </header>
    ${errorText ? `<div data-demo-error class="my-3 rounded-md border border-crimson-dim bg-crimson-dim/20 px-3 py-2.5 text-[13px] leading-[1.45] text-danger">${esc(errorText)}</div>` : ""}
    <main class="demo-shell mt-3.5 grid grid-cols-[minmax(0,1.1fr)_minmax(0,.9fr)] items-start gap-3 max-[900px]:grid-cols-1">
      <section class="demo-card min-w-0 rounded-md border border-edge bg-crypt-2 p-3.5">
        <p class="m-0 text-[9.5px] font-[650] uppercase tracking-[0.18em] text-brass">${Math.min(sceneIndex + 1, scenes.length)} / ${scenes.length}</p>
        <h2 class="mt-1 mb-2 font-role text-[18px] font-normal text-text">${esc(scene ? scene.title : t("demoDone"))}</h2>
        <p class="m-0 text-[12px] leading-[1.5] text-muted">${esc(scene ? scene.text : "")}</p>
        <div class="mt-3 flex flex-wrap items-center gap-1.5">
          <button class="btn btn--accent" type="button" data-act="next" ${sceneIndex >= scenes.length ? "disabled" : ""}>
            ${esc(t("demoNext"))}
          </button>
          <button class="btn" type="button" data-act="reset">${esc(t("demoReset"))}</button>
        </div>
        ${
          winner
            ? `<div class="mt-3 rounded-sm border border-edge-2 bg-crypt-3 p-2.5">
            <span class="text-[9.5px] font-[650] uppercase tracking-[0.18em] text-brass">${esc(t("winner"))}</span>
            <b class="my-0.5 block font-role text-[20px] font-normal text-accent-text">${winner.team === "good" ? esc(t("winnerGood")) : esc(t("winnerEvil"))}</b>
            <p class="m-0 text-[12px] leading-[1.5] text-muted">${esc(winnerDetail)}</p>
          </div>`
            : ""
        }
      </section>

      <section class="demo-card min-w-0 rounded-md border border-edge bg-crypt-2 p-3.5">
        <div class="mb-2 flex flex-wrap items-baseline justify-between gap-1.5">
          <h2 class="m-0 font-role text-[18px] font-normal text-text">${esc(t("seats"))}</h2>
          <span class="text-[12px] leading-[1.45] text-muted">${living} ${esc(t("alive"))}</span>
        </div>
        <div class="demo-seats grid grid-cols-2 gap-1.5 max-[640px]:grid-cols-1">
          ${orderedPlayers(game)
            .map(
              (player) => `
              <div class="demo-seat grid grid-cols-[22px_minmax(0,1fr)_auto] items-center gap-1.5 rounded-sm border border-edge p-1.5 ${player.alive ? "" : "border-dashed opacity-55"}">
                <span class="demo-seat-num text-[10px] tabular-nums text-brass">${player.seat}</span>
                <span class="min-w-0">
                  <b class="block text-[11.5px] font-medium text-text">${esc(player.name)}</b>
                  <small class="block leading-[1.4] text-[9.5px] text-muted">${esc(roleName(player.roleId))} · ${esc(teamText(roleById(player.roleId || "")?.team || "townsfolk"))}</small>
                </span>
                ${player.alive ? "" : `<em class="text-[9px] uppercase tracking-[0.1em] not-italic text-danger">${esc(t("dead"))}</em>`}
              </div>`,
            )
            .join("")}
        </div>
      </section>

      <section class="demo-card min-w-0 rounded-md border border-edge bg-crypt-2 p-3.5">
        <h2 class="m-0 mb-2 font-role text-[18px] font-normal text-text">${esc(t("log"))}</h2>
        <ol class="grid list-none gap-1.5 p-0">
          ${(game.log || [])
            .slice(-12)
            .reverse()
            .map((entry) => {
              const text = localizeLogText(entry, game, roleName);

              return `
              <li class="border-l-2 border-edge-2 pl-2"><b class="block text-[13px] font-[550] text-text">${esc(text.title)}</b><span class="block text-[12px] leading-[1.4] text-muted">${esc(text.phase)}${text.detail ? " · " + esc(text.detail) : ""}</span></li>`;
            })
            .join("")}
        </ol>
      </section>
    </main>
  </div>`;
  }

  root.addEventListener(
    "click",
    (event) => {
      const target = event.target;

      if (!(target instanceof Element)) return;
      const act = target.closest<HTMLElement>("[data-act]");

      if (!act) return;

      if (act.dataset.act === "reset") {
        demo = null;
        sceneIndex = 0;
        errorText = "";

        try {
          demo = createDemo();
        } catch (error) {
          demo = createGame(10);
          errorText = error instanceof Error ? error.message : String(error);
        }

        render();

        return;
      }

      if (act.dataset.act === "next") {
        const scene = scenes[sceneIndex];

        if (!scene) return;

        try {
          scene.run();
          sceneIndex += 1;
          errorText = "";
        } catch (error) {
          errorText = error instanceof Error ? error.message : String(error);
        }

        render();
      }
    },
    { signal },
  );

  render();

  return unmount;
}

export function unmount(): void {
  if (abort) abort.abort();
  abort = null;
  demo = null;
  sceneIndex = 0;
  errorText = "";
}
