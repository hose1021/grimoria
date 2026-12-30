#!/usr/bin/env node
// Build a per-role reference from the pinned wiki revisions and official data.
// No dependencies, no network: reads only docs/official/.
//
// The owner permits committing this digest. `--check` runs in `npm run verify`.
// Rebuild with `node scripts/build-official-roles.ts`.
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { snapshotPath } from "./official-pins.ts";
import { CAROUSEL_ROLE_IDS } from "../src/core/model/role-ids.ts";

type Edition = "bmr" | "snv" | "tb" | "carousel";

type Team = "demon" | "minion" | "outsider" | "townsfolk";

/** One entry of docs/official/roles.json. */
interface OfficialRole {
  ability: string;
  edition: string;
  firstNightReminder?: string;
  id: string;
  name: string;
  otherNightReminder?: string;
  reminders?: string[];
  setup?: boolean;
  team: string;
}

/** One entry of docs/official/manifest.json. */
export interface ManifestEntry {
  localOnly?: boolean;
  path: string;
  revid: number;
  source: string;
  title?: string;
}

interface OfficialJinx {
  id: string;
  jinx: { id: string; reason: string }[];
}

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const SCENARIO_EDITIONS: readonly Edition[] = ["tb", "bmr", "snv"];
const REFERENCE_EDITIONS: readonly Edition[] = [...SCENARIO_EDITIONS, "carousel"];
const CAROUSEL_IDS = new Set<string>(CAROUSEL_ROLE_IDS);

const EDITION_TITLES: Record<Edition, string> = {
  tb: "Trouble Brewing",
  bmr: "Bad Moon Rising",
  snv: "Sects & Violets",
  carousel: "AL VS AL 2.3",
};

const TEAMS: Team[] = ["townsfolk", "outsider", "minion", "demon"];

const TEAM_TITLES: Record<Team, string> = {
  townsfolk: "Townsfolk",
  outsider: "Outsiders",
  minion: "Minions",
  demon: "Demons",
};

const readJson = <T>(path: string): T => JSON.parse(readFileSync(path, "utf8"));

function isEdition(value: string): value is Edition {
  return value === "tb" || value === "bmr" || value === "snv" || value === "carousel";
}

function isTeam(value: string): value is Team {
  return value === "townsfolk" || value === "outsider" || value === "minion" || value === "demon";
}

function section(text: string, name: string): string {
  const header = new RegExp(
    `^==\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*==\\s*$`,
    "m",
  );

  const start = text.search(header);

  if (start === -1) return "";
  const rest = text.slice(start).split("\n").slice(1).join("\n");
  const end = rest.search(/^==[^=]/m);

  return end === -1 ? rest : rest.slice(0, end);
}

function clean(text: string): string {
  const lines = text
    .replace(/<!--[\s\S]*?-->/g, "")
    .replace(/__TOC__/g, "")
    .replace(/\[\[File:[^\]]*\]\]/gi, "")
    .replace(/\[\[(?:[^\]|]*\|)?([^\]]+)\]\]/g, "$1")
    .replace(/\{\{([^{}]*)\}\}/g, (_: string, inner: string) => {
      const parts = inner.split("|");

      return parts.length > 1 ? parts[parts.length - 1].trim() : "";
    })
    .replace(/<[^>]+>/g, "")
    .replace(/'''([^']+)'''/g, "**$1**")
    .replace(/''([^']+)''/g, "*$1*")
    .replace(/&mdash;/g, "—")
    .replace(/&ndash;/g, "–")
    .replace(/&nbsp;/g, " ")
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, "&")
    .replace(/\r\n/g, "\n")
    .split("\n");

  return lines
    .flatMap((line, index) => {
      const value = line.trim();
      const previous = lines[index - 1]?.trim();

      return value !== "" || previous !== "" ? [value] : [];
    })
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

function bullets(text: string): string[] {
  return text.split(/\n\s*[*-]\s+/).flatMap((part) => {
    const trimmed = part.trim();

    if (!trimmed) return [];

    return [trimmed.startsWith("*") ? trimmed.slice(1).trim() : trimmed];
  });
}

function exampleBlocks(text: string): string[] {
  const blocks = [...text.matchAll(/<div class=['"]example['"]>([\s\S]*?)<\/div>/gi)];

  if (!blocks.length) return bullets(clean(text));

  return blocks.flatMap((block) => {
    const value = clean(block[1]);

    return value ? [value] : [];
  });
}

function writeIfChanged(root: string, relativePath: string, content: string): boolean {
  const file = resolve(root, relativePath);
  const next = `${content.trimEnd()}\n`;

  if (existsSync(file) && readFileSync(file, "utf8") === next) return false;
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, next);

  return true;
}

// A section that survives cleaning with wiki markup means the parser missed a
// construct. Fail loudly instead of publishing a half-converted reference.
const MARKUP = /\{\{|\[\[|<\/?(?:div|span|p|table|tbody|tr|td|th)\b|:reminder:|__TOC__/i;

function requireText(value: string, where: string): string {
  if (!value) throw new Error(`${where} is empty; the pinned page changed or the parser missed it`);

  if (MARKUP.test(value)) throw new Error(`${where} still contains wiki markup after cleaning`);

  return value;
}

function emit(
  root: string,
  relativePath: string,
  content: string,
  check: boolean,
  written: string[],
  stale: string[],
): void {
  if (!check) {
    if (writeIfChanged(root, relativePath, content)) written.push(relativePath);

    return;
  }

  const file = resolve(root, relativePath);
  const next = `${content.trimEnd()}\n`;

  if (!existsSync(file) || readFileSync(file, "utf8") !== next) stale.push(relativePath);
}

function reminder(text: string): string {
  return text
    .replace(/:reminder:/g, "")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/\*([^*]+)\*/g, "**$1**");
}

function wakeSummary(role: OfficialRole): string {
  const first = Boolean(role.firstNightReminder);
  const other = Boolean(role.otherNightReminder);

  if (first && other) return "first and other nights";

  if (first) return "first night only";

  if (other) return "other nights only";

  return "does not wake";
}

interface RoleContext {
  entry: ManifestEntry;
  examples: string[];
  howToRun: string;
  jinxes: Map<string, { name: string; reason: string }[]>;
  scenario: string;
  summary: string[];
}

function roleMarkdown(
  role: OfficialRole & { edition: Edition; team: Team },
  context: RoleContext,
): string {
  const { entry, jinxes, scenario } = context;

  const lines = [
    `# ${role.name}`,
    "",
    `- Role id: \`${role.id}\``,
    `- Team: ${TEAM_TITLES[role.team]}`,
    `- Scenario: ${scenario}`,
    `- Setup: ${role.setup ? "changes the number of characters in play" : "none"}`,
    `- Reminder tokens: ${role.reminders?.length ? role.reminders.join(", ") : "none"}`,
    `- Wakes: ${wakeSummary(role)}`,
  ];

  if (role.firstNightReminder)
    lines.push(`- First-night prompt: ${reminder(role.firstNightReminder)}`);

  if (role.otherNightReminder)
    lines.push(`- Other-night prompt: ${reminder(role.otherNightReminder)}`);
  lines.push(
    `- Pinned source: [${role.name} r${entry.revid}](${entry.source})`,
    `- Local snapshot: \`${entry.path}\``,
    "",
    "## Ability",
    "",
    `> ${role.ability}`,
  );

  if (context.summary.length) {
    lines.push("", "## Clarifications", "", ...context.summary.map((item) => `- ${item}`));
  }

  lines.push("", "## How to Run", "", context.howToRun);

  if (context.examples.length) {
    lines.push("", "## Examples", "", ...context.examples.map((item) => `- ${item}`));
  }

  const pairs = jinxes.get(role.id) ?? [];

  if (pairs.length) {
    lines.push("", "## Jinxes", "");

    for (const pair of pairs) {
      lines.push(`- **${role.name} + ${pair.name}**: ${pair.reason}`);
    }
  }

  return lines.join("\n");
}

function scenarioMarkdown(
  edition: Edition,
  roles: OfficialRole[],
  text: string,
  entry: ManifestEntry,
): string {
  const lines = [
    `# ${EDITION_TITLES[edition]}`,
    "",
    `- Pinned source: [${EDITION_TITLES[edition]} r${entry.revid}](${entry.source})`,
    `- Local snapshot: \`${entry.path}\``,
  ];

  const synopsis = requireText(
    clean(section(text, "Synopsis")),
    `${EDITION_TITLES[edition]} Synopsis`,
  );

  if (synopsis) lines.push("", "## Synopsis", "", synopsis);

  const gameplay = requireText(
    clean(section(text, "Gameplay")),
    `${EDITION_TITLES[edition]} Gameplay`,
  );

  if (gameplay) lines.push("", "## Gameplay", "", gameplay);

  for (const team of TEAMS) {
    const teamRoles = roles.filter((role) => role.team === team);

    if (!teamRoles.length) continue;
    lines.push("", `## ${TEAM_TITLES[team]} (${teamRoles.length})`, "");
    lines.push("| Role | Ability |", "| --- | --- |");

    for (const role of teamRoles) {
      lines.push(`| [${role.name}](../roles/${role.id}.md) | ${role.ability} |`);
    }
  }

  return lines.join("\n");
}

function indexMarkdown(roles: OfficialRole[]): string {
  const lines = [
    "# Role reference",
    "",
    "Generated from the pinned wiki revisions; rebuild with",
    "`node scripts/build-official-roles.ts`.",
    "",
  ];

  for (const edition of REFERENCE_EDITIONS) {
    lines.push(
      edition === "carousel"
        ? `## ${EDITION_TITLES[edition]} (carousel)`
        : `## ${EDITION_TITLES[edition]}`,
      "",
    );

    if (edition === "carousel")
      lines.push(
        "The thirteen carousel characters below join the bundled AL VS AL 2.3 (14 core roles) and Catfishing (25 roles and five recommended Travellers) scenarios; each role file carries its pinned wiki revision. The roster and support counts are in [rules-matrix.md](../rules-matrix.md#carousel).",
        "",
      );

    for (const team of TEAMS) {
      const teamRoles = roles
        .filter((role) => role.edition === edition && role.team === team)
        .sort((a, b) => a.name.localeCompare(b.name));

      if (!teamRoles.length) continue;
      lines.push(
        `${TEAM_TITLES[team]}: ${teamRoles.map((role) => `[${role.name}](roles/${role.id}.md)`).join(", ")}`,
        "",
      );
    }

    if (edition !== "carousel") lines.push(`[Scenario reference](scenarios/${edition}.md)`, "");
  }

  return lines.join("\n");
}

export function build({
  root = REPO,
  log = console.log,
  check = false,
}: {
  check?: boolean;
  log?: (message: string) => void;
  root?: string;
} = {}) {
  const official = join(root, "docs", "official");
  const allRoles = readJson<OfficialRole[]>(join(official, "roles.json"));

  const roles = allRoles.filter(
    (role): role is OfficialRole & { edition: Edition; team: Team } =>
      isEdition(role.edition) &&
      isTeam(role.team) &&
      (SCENARIO_EDITIONS.includes(role.edition) ||
        (role.edition === "carousel" && CAROUSEL_IDS.has(role.id))),
  );

  const jinxData = readJson<{ jinxes: OfficialJinx[] }>(join(official, "jinxes.json"));
  const manifest = readJson<{ files: ManifestEntry[] }>(join(official, "manifest.json"));

  const entries = new Map<string, ManifestEntry>();

  for (const entry of manifest.files) if (entry.title) entries.set(entry.title, entry);

  const names = new Map<string, string>(allRoles.map((role) => [role.id, role.name]));
  const supported = new Set(roles.map((role) => role.id));

  const jinxes = new Map<string, { name: string; reason: string }[]>();

  for (const pair of jinxData.jinxes) {
    for (const other of pair.jinx) {
      if (!supported.has(pair.id) || !supported.has(other.id)) continue;

      for (const [roleId, otherId] of [
        [pair.id, other.id],
        [other.id, pair.id],
      ]) {
        if (!jinxes.has(roleId)) jinxes.set(roleId, []);
        jinxes.get(roleId)?.push({ name: names.get(otherId) ?? otherId, reason: other.reason });
      }
    }
  }

  for (const list of jinxes.values()) list.sort((a, b) => a.name.localeCompare(b.name));

  const written: string[] = [];
  const stale: string[] = [];
  const expected = new Set<string>();

  for (const role of roles) {
    const entry = entries.get(role.name);

    if (!entry) throw new Error(`no pinned revision for ${role.name}; run fetch-official.ts`);

    if (!entry.title || entry.path !== snapshotPath(entry.title, entry.revid))
      throw new Error(`${role.name} snapshot path does not match the pin: ${entry.path}`);
    const file = join(root, entry.path);

    if (!existsSync(file)) throw new Error(`${entry.path} is missing; run fetch-official.ts`);
    const text = readFileSync(file, "utf8");
    requireText(clean(section(text, "Summary")), `${role.name} Summary`);

    const summary = bullets(clean(section(text, "Summary"))).flatMap((item) => {
      const value = item.replace(/^["“][^"”]*["”]\s*/, "").trim();

      return value.length > 0 && value !== role.ability ? [value] : [];
    });

    const howToRun = requireText(clean(section(text, "How to Run")), `${role.name} How to Run`);

    const examples = exampleBlocks(section(text, "Examples")).map((example) =>
      requireText(example, `${role.name} Examples`),
    );

    if (!examples.length) throw new Error(`${role.name} has no examples`);

    const content = roleMarkdown(role, {
      entry,
      jinxes,
      summary,
      howToRun,
      examples,
      scenario: EDITION_TITLES[role.edition],
    });

    const path = `docs/reference/roles/${role.id}.md`;
    expected.add(path);
    emit(root, path, content, check, written, stale);
  }

  for (const edition of SCENARIO_EDITIONS) {
    const entry = entries.get(EDITION_TITLES[edition]);

    if (!entry) throw new Error(`no pinned revision for ${EDITION_TITLES[edition]}`);
    const text = readFileSync(join(root, entry.path), "utf8");
    const editionRoles = roles.filter((role) => role.edition === edition);
    const path = `docs/reference/scenarios/${edition}.md`;
    expected.add(path);
    emit(root, path, scenarioMarkdown(edition, editionRoles, text, entry), check, written, stale);
  }

  expected.add("docs/reference/README.md");
  emit(root, "docs/reference/README.md", indexMarkdown(roles), check, written, stale);

  if (check) {
    for (const dir of ["roles", "scenarios"]) {
      const full = join(root, "docs", "reference", dir);

      if (!existsSync(full)) continue;

      for (const name of readdirSync(full))
        if (!expected.has(`docs/reference/${dir}/${name}`))
          stale.push(`docs/reference/${dir}/${name}`);
    }

    return { written, stale, roles: roles.length };
  }

  log(
    `Role reference: ${roles.length} roles, ${SCENARIO_EDITIONS.length} pinned scenario pages, ${written.length} file(s) written.`,
  );

  return { written, stale, roles: roles.length };
}

async function main() {
  const index = process.argv.indexOf("--root");
  const root = resolve(index === -1 ? REPO : (process.argv[index + 1] ?? REPO));
  const check = process.argv.includes("--check");

  try {
    const result = build({ root, check });

    if (check && result.stale.length) {
      console.error(`Role reference is stale or incomplete (${result.stale.length} file(s)):`);

      for (const path of result.stale) console.error(`  - ${path}`);
      process.exit(1);
    }

    if (check)
      console.log(
        `Role reference is up to date: ${result.roles} roles, ${SCENARIO_EDITIONS.length} pinned scenario pages.`,
      );
  } catch (error) {
    console.error(
      `Role reference build failed: ${error instanceof Error ? error.message : String(error)}`,
    );
    process.exit(1);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? "").href) await main();
