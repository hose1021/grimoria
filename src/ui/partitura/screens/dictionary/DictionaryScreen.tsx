import { useState } from "react";
import type { ShellPorts } from "../../../ports.ts";
import { parseReferenceRoute } from "../../../reference-route.ts";
import { parseSheetRoute } from "../../../sheet-route.ts";
import { HelpView } from "./HelpView.tsx";
import { ReferenceView } from "./ReferenceView.tsx";
import { SheetView } from "./SheetView.tsx";

export interface PartituraDictionaryScreenProps {
  ports: ShellPorts;
  path: string;
}

type DictionaryTab = "reference" | "sheet" | "help";

export function PartituraDictionaryScreen({ ports, path }: PartituraDictionaryScreenProps) {
  const t = ports.strings.t;
  const clean = path.split(/[?#]/, 1)[0] || "/";
  const reference = parseReferenceRoute(clean);
  const sheet = parseSheetRoute(clean);
  const active: DictionaryTab = reference ? "reference" : sheet ? "sheet" : "help";
  const [query, setQuery] = useState("");
  const [edition, setEdition] = useState("all");

  const tabs: ReadonlyArray<readonly [DictionaryTab, string, string]> = [
    ["reference", t("referenceNav"), ports.router.path("reference")],
    ["sheet", t("roleSheet"), ports.router.path("sheet")],
    ["help", t("help"), ports.router.path("help")],
  ];

  return (
    <div className="pt-dict" data-partitura-dictionary="">
      <nav className="pt-dict-tabs" aria-label={t("partitura.dictionaryNav")}>
        {tabs.map(([id, label, href]) => (
          <a
            key={id}
            className="pt-dict-tab"
            data-dict-tab={id}
            href={href}
            aria-current={id === active ? "page" : undefined}
          >
            {label}
          </a>
        ))}
      </nav>
      {reference ? (
        <ReferenceView
          ports={ports}
          roleId={reference.roleId}
          query={query}
          onQuery={setQuery}
          edition={edition}
          onEdition={setEdition}
        />
      ) : sheet ? (
        <SheetView ports={ports} lang={sheet.lang} edition={sheet.edition} />
      ) : (
        <HelpView ports={ports} />
      )}
    </div>
  );
}
