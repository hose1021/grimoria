import { useEffect, useState } from "react";
import type { ShellPorts } from "../../../ports.ts";
import { parseReferenceRoute } from "../../../reference-route.ts";
import { parseSheetRoute } from "../../../sheet-route.ts";
import { useGame } from "../../../store/use-game.ts";
import { HelpView } from "./HelpView.tsx";
import { ReferenceView } from "./ReferenceView.tsx";
import { SheetView } from "./SheetView.tsx";
import { referenceRoster } from "./reference-catalog.ts";

export interface PartituraDictionaryScreenProps {
  ports: ShellPorts;
  path: string;
}

type DictionaryTab = "roles" | "order" | "help" | "sheet";

function requestedTab(): string | null {
  if (typeof window === "undefined") return null;

  return new URLSearchParams(window.location.search).get("tab");
}

export function PartituraDictionaryScreen({ ports, path }: PartituraDictionaryScreenProps) {
  const t = ports.strings.t;
  const { state } = useGame(ports.game);
  const clean = path.split(/[?#]/, 1)[0] || "/";
  const reference = parseReferenceRoute(clean);
  const sheet = parseSheetRoute(clean);
  const requested = requestedTab();

  const derived: DictionaryTab = sheet
    ? "sheet"
    : reference
      ? reference.roleId !== null
        ? "roles"
        : requested === "order"
          ? "order"
          : requested === "help"
            ? "help"
            : "roles"
      : "help";

  const [manualTab, setManualTab] = useState<DictionaryTab | null>(null);
  const [query, setQuery] = useState("");
  const [edition, setEdition] = useState("all");
  const [team, setTeam] = useState("all");
  const [support, setSupport] = useState("all");
  const active = manualTab ?? derived;

  useEffect(() => {
    setManualTab(null);
  }, [path]);

  useEffect(() => {
    const clear = () => setManualTab(null);
    window.addEventListener("popstate", clear);

    return () => window.removeEventListener("popstate", clear);
  }, []);

  const scriptName = state.script?.name ?? t("sheetScenarioTb");
  const total = referenceRoster(ports.roles.all()).length;
  const showRoomHead = !sheet && reference?.roleId == null;

  const tabs: ReadonlyArray<readonly [DictionaryTab, string, string]> = [
    ["roles", t("partitura.dictionaryRoles"), ports.router.path("reference")],
    ["order", t("partitura.dictionaryOrder"), ports.router.path("reference") + "?tab=order"],
    ["help", t("help"), ports.router.path("help")],
  ];

  const activateTab = (id: DictionaryTab, href: string) => {
    window.history.pushState(null, "", href);
    ports.router.go(id === "help" ? "help" : "reference");
    setManualTab(id);
  };

  return (
    <div className="pt-dict pt-room" data-partitura-dictionary="">
      {showRoomHead ? (
        <div className="pt-room-head">
          <div className="pt-room-heading">
            <p className="pt-eyebrow">
              {t("partitura.dictionaryEyebrow", {
                section: t("partitura.navDictionary"),
                script: scriptName,
              })}
            </p>
            <h1 className="pt-room-title">{t("partitura.navDictionary")}</h1>
          </div>
          <div className="pt-room-actions">
            <a
              className="pt-btn pt-btn--secondary pt-dict-sheet-link"
              data-dict-tab="sheet"
              href={ports.router.path("sheet")}
            >
              {t("roleSheet")}
            </a>
          </div>
        </div>
      ) : null}
      {showRoomHead ? (
        <p className="pt-room-sub">
          {t("partitura.dictionaryLead", {
            count: total,
            roles: ports.strings.roleCount(total),
          })}
        </p>
      ) : null}
      {sheet ? null : (
        <nav className="pt-dict-tabs" role="tablist" aria-label={t("partitura.dictionaryNav")}>
          {tabs.map(([id, label, href]) => {
            const dataId = id === "roles" ? "reference" : id;
            const on = active === id;

            return (
              <a
                key={id}
                id={"dict-tab-" + id}
                className="pt-dict-tab"
                data-dict-tab={dataId}
                href={href}
                role="tab"
                aria-selected={on}
                aria-controls="refPanel"
                aria-current={on ? "page" : undefined}
                tabIndex={on ? 0 : -1}
                onClick={(event) => {
                  if (
                    event.button !== 0 ||
                    event.metaKey ||
                    event.ctrlKey ||
                    event.shiftKey ||
                    event.altKey
                  )
                    return;
                  event.preventDefault();
                  activateTab(id, href);
                }}
                onKeyDown={(event) => {
                  const current = tabs.findIndex(([candidate]) => candidate === id);
                  let nextIndex: number | null = null;

                  if (event.key === "ArrowRight") nextIndex = (current + 1) % tabs.length;
                  else if (event.key === "ArrowLeft")
                    nextIndex = (current - 1 + tabs.length) % tabs.length;
                  else if (event.key === "Home") nextIndex = 0;
                  else if (event.key === "End") nextIndex = tabs.length - 1;

                  if (nextIndex === null) return;
                  event.preventDefault();
                  const [nextId, , nextHref] = tabs[nextIndex]!;

                  activateTab(nextId, nextHref);
                  requestAnimationFrame(() =>
                    document.getElementById("dict-tab-" + nextId)?.focus(),
                  );
                }}
              >
                {label}
              </a>
            );
          })}
        </nav>
      )}
      {sheet ? (
        <>
          <a className="pt-back" href={ports.router.path("reference")}>
            ← {t("partitura.navDictionary")}
          </a>
          <SheetView ports={ports} lang={sheet.lang} edition={sheet.edition} />
        </>
      ) : (
        <div id="refPanel" role="tabpanel" aria-labelledby={"dict-tab-" + active} tabIndex={-1}>
          {active === "help" ? (
            <HelpView ports={ports} />
          ) : (
            <ReferenceView
              ports={ports}
              roleId={reference?.roleId ?? null}
              tab={active === "order" ? "order" : "roles"}
              query={query}
              onQuery={setQuery}
              edition={edition}
              onEdition={setEdition}
              team={team}
              onTeam={setTeam}
              support={support}
              onSupport={setSupport}
            />
          )}
        </div>
      )}
    </div>
  );
}
