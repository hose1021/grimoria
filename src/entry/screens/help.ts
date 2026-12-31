// @ts-check
import { esc } from "../../ui/dom.ts";
import { assetUrl } from "../../infrastructure/platform/asset-url.ts";
import { appBarMarkup } from "../../ui/components/arcane/app-bar-html.ts";
import { initAppBarMenu } from "../../ui/components/arcane/app-bar-menu.ts";
import { allRoles, imageFor, roleById } from "../../infrastructure/catalog/role-catalog.ts";
import { isBmrScript } from "../../core/model/rules.ts";
import { scriptNightOrder } from "../../ui/script-night.ts";
import { t, teamText } from "../../ui/i18n/strings.ts";
import { createLocalPreferences } from "../../infrastructure/preferences/local-preferences.ts";
import { current, path } from "../../infrastructure/routing/history-router.ts";
import { switchUiVariant } from "../../ui/ui-preference.ts";
import { state } from "../store.ts";
import {
  HELP_STAGES,
  helpNightRoles,
  helpRoleList,
  helpRoleName,
} from "../../ui/screens/help-content.ts";

let abort: AbortController | null = null;
const preferences = createLocalPreferences();

function nightList(sequence: string[]): string {
  let order = 0;

  return helpNightRoles(sequence)
    .map((id) => {
      order += 1;

      return `<li class="flex items-baseline gap-1.5 text-[11.5px] max-[640px]:text-[12.5px]"><span class="min-w-4 text-[9px] tabular-nums text-brass max-[640px]:text-[10px]">${order}</span><b class="font-[550] text-text">${esc(helpRoleName(id, state.script, roleById, t))}</b></li>`;
    })
    .join("");
}

export function mount(root: HTMLElement): () => void {
  unmount();
  abort = new AbortController();
  const bmr = isBmrScript(state.script);
  const first = scriptNightOrder(state.script, 1);
  const other = scriptNightOrder(state.script, 2);
  const listed = helpRoleList(allRoles(), state.script, roleById);

  root.innerHTML = `${appBarMarkup({
    active: "help",
    scriptName: state.script?.name ?? "",
    gamePhase: state.phase,
    href: path,
    brandUrl: assetUrl("favicon.svg"),
    readPref: (key) => preferences.get(key),
  })}
    <div class="help mx-auto w-[min(1120px,100%)] px-4 pt-3.5 pb-12 max-[640px]:px-3">
      <header class="help-head flex flex-wrap items-start justify-between gap-3 border-b border-edge px-0 pt-1 pb-3.5"><div class="min-w-0">
      <p class="mt-2 mb-0 text-[9.5px] font-[650] uppercase tracking-[0.18em] text-brass">${esc(t("help"))}</p>
      <h1 class="my-0.5 font-role text-[24px] font-normal text-text max-[640px]:text-[20px]">${esc(state.script ? state.script.name : "Trouble Brewing")} · ${esc(t("rulesFull"))}</h1>
      <p class="m-0 text-[12px] text-muted max-[640px]:text-[13px]">${esc(t("publicHint"))}</p>${bmr ? `<p class="m-0 text-[13px] leading-[1.45] text-muted">${esc(t("bmrHelpNote"))}</p>` : ""}</div>
    </header>
    <main class="help-shell mt-3.5 grid grid-cols-1 gap-3">
      <section class="help-section min-w-0 rounded-md border border-edge bg-crypt-2 p-4"><h2 class="m-0 mb-2.5 font-role text-[17px] font-normal text-brass">${esc(t("stepHelp"))}</h2><div class="help-walk grid grid-cols-1 gap-2">
        ${HELP_STAGES.map(([key, label]) => `<article class="help-walk-row rounded-sm border border-edge bg-crypt-3 p-2.5"><h3 class="m-0 mb-1.5 font-role text-[13px] font-normal text-accent-text max-[640px]:text-[14px]">${esc(t(label))}</h3><p class="m-0 text-[12px] leading-[1.55] text-muted max-[640px]:text-[13px]">${esc(t("help." + key))}</p></article>`).join("")}
      </div></section>
      <section class="help-section min-w-0 rounded-md border border-edge bg-crypt-2 p-4"><h2 class="m-0 mb-2.5 font-role text-[17px] font-normal text-brass">${esc(t("firstNightList"))}</h2><ol class="help-order m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-1 p-0">${nightList(first)}</ol><p class="m-0 mt-2 text-[12px] leading-[1.5] text-muted">${esc(t("noBluffs"))}</p></section>
      <section class="help-section min-w-0 rounded-md border border-edge bg-crypt-2 p-4"><h2 class="m-0 mb-2.5 font-role text-[17px] font-normal text-brass">${esc(t("otherNightList"))}</h2><ol class="help-order m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(180px,1fr))] gap-1 p-0">${nightList(other)}</ol><p class="m-0 mt-2 text-[12px] leading-[1.5] text-muted">${esc(t("help.nightExceptions"))}</p></section>
      <section class="help-section min-w-0 rounded-md border border-edge bg-crypt-2 p-4"><h2 class="m-0 mb-2.5 font-role text-[17px] font-normal text-brass">${esc(t("votingHelp"))}</h2><ul class="help-list m-0 pl-[18px] text-[12px] leading-[1.55] text-muted max-[640px]:text-[13px]">
        ${["help.nominationRules", "voteRule", "help.deadVotes"].map((key) => `<li class="my-[3px]">${esc(t(key))}</li>`).join("")}
      </ul></section>
      <section class="help-section min-w-0 rounded-md border border-edge bg-crypt-2 p-4"><h2 class="m-0 mb-2.5 font-role text-[17px] font-normal text-brass">${esc(t("roleList"))}</h2><div class="help-roles grid grid-cols-[repeat(auto-fill,minmax(240px,1fr))] gap-1.5 max-[640px]:grid-cols-1">
        ${listed
          .map(
            (
              role,
            ) => `<details class="help-role min-w-0 rounded-sm border border-edge-2 bg-crypt-3 p-[7px]"><summary class="flex min-h-11 cursor-pointer list-none items-center gap-[7px] [&::-webkit-details-marker]:hidden">
          <img class="h-[26px] w-[26px] object-contain" src="${esc(imageFor(role))}" alt=""><b class="font-role text-[12px] font-normal leading-tight text-player-role-text max-[640px]:text-[13px]">${esc(role.name)}</b><span class="ml-auto text-[9px] uppercase tracking-[0.14em] text-brass max-[640px]:text-[10px]">${esc(teamText(role.team))}</span>
        </summary><p class="mt-1.5 mb-0 text-[11px] leading-[1.45] text-muted max-[640px]:text-[12.5px]">${esc(role.ability)}</p></details>`,
          )
          .join("")}
      </div></section>
      <section class="help-section min-w-0 rounded-md border border-edge bg-crypt-2 p-4" data-ui-variant-section>
        <h2 class="m-0 mb-2.5 font-role text-[17px] font-normal text-brass">${esc(t("partitura.switchUiLabel"))}</h2>
        <p class="m-0 mb-3 text-[12px] leading-[1.55] text-muted max-[640px]:text-[13px]">${esc(t("partitura.switchUiHint"))}</p>
        <div class="flex flex-wrap gap-2" role="group" aria-label="${esc(t("partitura.switchUiLabel"))}">
          <button class="btn" type="button" data-ui-variant="classic" aria-pressed="true" disabled>${esc(t("partitura.switchClassic"))}</button>
          <button class="btn btn--accent" type="button" data-ui-variant="partitura" aria-pressed="false">${esc(t("partitura.switchPartitura"))}</button>
        </div>
        <p class="m-0 mt-2 text-[13px] text-danger" role="alert" data-ui-variant-error hidden></p>
      </section>
    </main>
    <p class="m-0 mt-4 text-center text-[10px] font-[650] uppercase tracking-[0.18em] text-muted">Grimoria v${esc(__APP_VERSION__)} · <a class="underline underline-offset-2 hover:text-text" href="${esc(path("changelog"))}">${esc(t("changelog"))}</a></p>
  </div>`;
  initAppBarMenu(root, abort.signal);
  root.addEventListener(
    "click",
    (event) => {
      const target = event.target;

      if (!(target instanceof Element)) return;
      const button = target.closest<HTMLButtonElement>("[data-ui-variant]");

      if (!button || button.disabled) return;
      const variant = button.dataset.uiVariant === "partitura" ? "partitura" : "classic";
      const outcome = switchUiVariant(preferences, variant, current());
      const error = root.querySelector<HTMLElement>("[data-ui-variant-error]");

      if (!outcome.ok) {
        if (error) {
          error.textContent = t("partitura.switchFailed");
          error.hidden = false;
        }

        return;
      }

      window.location.reload();
    },
    { signal: abort.signal },
  );

  return unmount;
}

export function unmount(): void {
  abort?.abort();
  abort = null;
}
