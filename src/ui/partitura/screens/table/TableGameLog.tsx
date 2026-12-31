// The scoped Partitura game log. Entry text comes from the shared production
// log projection so both consoles show the same record.
import { useState } from "react";
import type { EventEntry } from "../../../components/arcane/event-log.tsx";
import type { ShellPorts } from "../../../ports.ts";
import { gameLogEntries } from "../../../screens/table/log.tsx";
import type { GameState } from "../../../../core/model/types.ts";

function sectionsOf(entries: EventEntry[]) {
  const sections: Array<{ label: string; lines: Array<{ entry: EventEntry; index: number }> }> = [];

  for (const [index, entry] of entries.entries()) {
    const label = entry.group ?? "";
    const last = sections.at(-1);

    if (!last || last.label !== label) sections.push({ label, lines: [{ entry, index }] });
    else last.lines.push({ entry, index });
  }

  return sections;
}

export interface TableGameLogProps {
  state: GameState;
  ports: ShellPorts;
  grouped?: boolean;
  previewCount?: number;
  className?: string;
}

export function TableGameLog({
  state,
  ports,
  grouped = false,
  previewCount,
  className,
}: TableGameLogProps) {
  const t = ports.strings.t;
  const [active, setActive] = useState("all");
  const [expanded, setExpanded] = useState(false);
  const entries = gameLogEntries({ state, ports }, grouped);

  const filters = [
    { id: "night", label: t("night") },
    { id: "day", label: t("day") },
    { id: "death", label: t("deaths") },
  ];

  const shown = active === "all" ? entries : entries.filter((entry) => entry.scope === active);
  const visible = previewCount && !expanded ? shown.slice(0, previewCount) : shown;
  const groupedView = visible.some((entry) => entry.group);
  const sections = groupedView ? sectionsOf(visible) : [];

  const line = (entry: EventEntry, index: number) => (
    <li
      key={`${entry.title}-${index}`}
      className="pt-log__line"
      data-entry-case={entry.case}
      data-tone={entry.tone}
    >
      <time className="pt-log__time">{entry.time ?? ""}</time>
      <span className="pt-log__copy">
        <b>{entry.title}</b>
        {entry.detail ? <small>{entry.detail}</small> : null}
        {entry.tag ? <em>{entry.tag}</em> : null}
      </span>
    </li>
  );

  return (
    <section data-log="" className={`pt-log${className ? " " + className : ""}`}>
      <h2 className="pt-log__head">
        {t("log")}
        <b>{shown.length}</b>
      </h2>
      <div className="pt-log__filters">
        {[{ id: "all", label: t("all") }, ...filters].map((filter) => (
          <button
            key={filter.id}
            className="pt-log__filter"
            type="button"
            data-log-filter={filter.id}
            aria-pressed={active === filter.id}
            onClick={() => setActive(filter.id)}
          >
            {filter.label}
          </button>
        ))}
      </div>
      {visible.length ? (
        groupedView ? (
          <div className="pt-log__groups">
            {sections.map((section) => (
              <section
                key={`${section.label}-${section.lines[0]?.index ?? 0}`}
                data-log-group={section.label}
              >
                {section.label ? <h3>{section.label}</h3> : null}
                <ol className="pt-log__list">
                  {section.lines.map(({ entry, index }) => line(entry, index))}
                </ol>
              </section>
            ))}
          </div>
        ) : (
          <ol className="pt-log__list">{visible.map((entry, index) => line(entry, index))}</ol>
        )
      ) : (
        <p className="pt-log__empty">{t("none")}</p>
      )}
      {previewCount && shown.length > previewCount ? (
        <button
          className="pt-log__toggle"
          type="button"
          data-log-toggle=""
          aria-expanded={expanded}
          onClick={() => setExpanded((value) => !value)}
        >
          {expanded ? t("ui.collapseJournal") : t("ui.showFullJournal")}
        </button>
      ) : null}
    </section>
  );
}
