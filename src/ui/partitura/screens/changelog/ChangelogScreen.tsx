import { useEffect } from "react";
import type { ShellPorts } from "../../../ports.ts";
import {
  type ChangelogRelease,
  type ChangelogSection,
  parseChangelog,
  splitIssueRefs,
} from "../../../screens/changelog-entries.ts";
import { APP_VERSION } from "../../../version.ts";

interface RawGlob {
  (
    pattern: string | string[],
    options: { query: "?raw"; import: "default"; eager: true },
  ): Record<string, string>;
}

// SAFETY: Vite's eager raw glob returns the CHANGELOG.md text keyed by its path.
const CHANGELOG =
  (import.meta as ImportMeta & { glob: RawGlob }).glob("/CHANGELOG.md", {
    query: "?raw",
    import: "default",
    eager: true,
  })["/CHANGELOG.md"] ?? "";

const SECTION_KEYS = {
  Added: "changelogAdded",
  Changed: "changelogChanged",
  Fixed: "changelogFixed",
  Removed: "changelogRemoved",
} satisfies Record<string, string>;

type SectionKey = keyof typeof SECTION_KEYS;

const isSectionKey = (title: string): title is SectionKey => title in SECTION_KEYS;

const ISSUE_URL = "https://github.com/hose1021/grimoria/issues/";

const RELEASES = parseChangelog(CHANGELOG);

const anchor = (release: ChangelogRelease) =>
  `release-${release.version === "Unreleased" ? "unreleased" : release.version}`;

function Inline({ text }: { text: string }) {
  const parts = text.split(/(`[^`]+`|\*\*[^*]+\*\*|\[[^\]]+\]\([^)]+\))/g);

  return (
    <>
      {parts.map((part, index) => {
        if (part.startsWith("`") && part.endsWith("`") && part.length > 1) {
          return (
            <code key={index} className="pt-changelog-code">
              {part.slice(1, -1)}
            </code>
          );
        }

        if (part.startsWith("**") && part.endsWith("**")) {
          return (
            <strong key={index} className="pt-changelog-strong">
              {part.slice(2, -2)}
            </strong>
          );
        }

        const link = /^\[([^\]]+)\]\(([^)]+)\)$/.exec(part);

        if (link?.[1] && link[2]) {
          return (
            <a key={index} href={link[2]} target="_blank" rel="noreferrer">
              {link[1]}
            </a>
          );
        }

        return <span key={index}>{part}</span>;
      })}
    </>
  );
}

function Section({
  section,
  label,
  issueLabel,
}: {
  section: ChangelogSection;
  label: string;
  issueLabel: (issue: number) => string;
}) {
  return (
    <section className="pt-changelog-section">
      <h3 className="pt-eyebrow">{label}</h3>
      <ul className="pt-changelog-list">
        {section.items.map((item) => {
          const entry = splitIssueRefs(item);

          return (
            <li key={item}>
              <Inline text={entry.text} />
              {entry.issues.length ? (
                <span className="pt-changelog-issues">
                  {entry.issues.map((issue) => (
                    <a
                      key={issue}
                      aria-label={issueLabel(issue)}
                      className="pt-panel-tag"
                      href={`${ISSUE_URL}${issue}`}
                      target="_blank"
                      rel="noreferrer"
                    >
                      #{issue}
                    </a>
                  ))}
                </span>
              ) : null}
            </li>
          );
        })}
      </ul>
    </section>
  );
}

export function PartituraChangelogScreen({ ports }: { ports: ShellPorts }) {
  const t = ports.strings.t;
  const current = RELEASES.find((release) => release.version === APP_VERSION);

  useEffect(() => {
    const id = window.location.hash.slice(1);

    if (id.startsWith("release-")) document.getElementById(id)?.scrollIntoView();
  }, []);

  return (
    <div className="pt-dict pt-room" data-partitura-changelog="">
      <div className="pt-room-head">
        <div className="pt-room-heading">
          <p className="pt-eyebrow">{t("changelog")}</p>
          <h1 className="pt-room-title">{t("changelogTitle")}</h1>
        </div>
        <div className="pt-room-actions">
          <a
            className="pt-btn pt-btn--secondary"
            href="https://github.com/hose1021/grimoria/releases"
            target="_blank"
            rel="noreferrer"
          >
            {t("changelogReleases")}
          </a>
        </div>
      </div>
      <p className="pt-room-sub">{t("changelogLead")}</p>
      <nav className="pt-dict-tabs" aria-label={t("changelogIndex")}>
        {RELEASES.map((release) => (
          <a key={release.version} className="pt-dict-tab" href={`#${anchor(release)}`}>
            {release.version === "Unreleased" ? t("changelogUnreleased") : `v${release.version}`}
          </a>
        ))}
      </nav>
      {RELEASES.map((release) => (
        <article
          key={release.version}
          id={anchor(release)}
          className="pt-dict-card pt-changelog-release"
          data-changelog-release={release.version}
        >
          <header className="pt-changelog-head">
            <h2 className="pt-dict-subtitle">
              {release.version === "Unreleased" ? t("changelogUnreleased") : `v${release.version}`}
            </h2>
            {release.date ? (
              <time className="pt-changelog-date" dateTime={release.date}>
                {release.date}
              </time>
            ) : null}
            {release.version === APP_VERSION ? (
              <span className="pt-panel-tag">{t("changelogCurrent")}</span>
            ) : null}
          </header>
          {release.sections.map((section) => {
            const key = isSectionKey(section.title) ? SECTION_KEYS[section.title] : undefined;

            return (
              <Section
                key={section.title}
                section={section}
                label={key ? t(key) : section.title}
                issueLabel={(issue) => t("changelogIssue", { number: issue })}
              />
            );
          })}
        </article>
      ))}
      <footer className="pt-footer">
        <p>{t("changelogSourceNote")}</p>
        {current?.url ? (
          <a href={current.url} target="_blank" rel="noreferrer">
            {t("changelogReleaseNotes")}
          </a>
        ) : null}
      </footer>
    </div>
  );
}
