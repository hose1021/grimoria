#!/usr/bin/env node
// Build the shipped per-role reference from the engine's rule matrix and the
// official catalog. No wiki prose: the matrix records only what the engine
// decides and what the host decides. Run:
//   npm run reference
import { readFileSync, writeFileSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createHash } from "node:crypto";
import { AL_VS_AL_ROLES, CATFISHING_ROLES } from "../src/core/model/scripts.ts";

interface OfficialRole {
  id: string;
  name: string;
  edition: "tb" | "bmr" | "snv" | "traveller";
  team: string;
}

interface OfficialJinx {
  id: string;
  jinx: Array<{ id: string; reason: string }>;
}

export interface Rule {
  id: string;
  status: string;
  when: string;
  behavior: string;
  decision: string;
  examples: string[];
  /** Fingerprint of the English rule this translation was made from. */
  sourceHash?: string;
}

/** Fingerprint of the English source fields a translated rule must follow. */
export function ruleSourceHash(
  rule: Pick<Rule, "status" | "when" | "behavior" | "decision" | "examples">,
): string {
  return createHash("sha256")
    .update(JSON.stringify([rule.status, rule.when, rule.behavior, rule.decision, rule.examples]))
    .digest("hex")
    .slice(0, 16);
}

export interface Interaction {
  roleId: string;
  name: string;
  reason: string;
}

export interface RoleReference {
  name: string;
  ability: string;
  oldid: number;
  url: string;
  rules: Rule[];
  interactions: Interaction[];
}

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const MATRIX = join(ROOT, "docs/rules-matrix.md");
const ROLES = join(ROOT, "docs/official/roles.json");
const JINXES = join(ROOT, "docs/official/jinxes.json");
const OUT = join(ROOT, "public/assets/data/reference.json");
const RU_OUT = join(ROOT, "public/assets/data/reference.ru.json");
const AZ_OUT = join(ROOT, "public/assets/data/reference.az.json");

interface SupportedEditions {
  [edition: string]: true | undefined;
}

const SUPPORTED_EDITIONS: SupportedEditions = { tb: true, bmr: true, snv: true };

/** Carousel characters named by the bundled AL VS AL and Catfishing scripts. */
const BUNDLED_CAROUSEL = new Set<string>([...AL_VS_AL_ROLES, ...CATFISHING_ROLES]);
const RULE_ID = /\b(?:TB|BMR|SNV|ROLE|CAR)-[A-Z0-9]+-\d+\b/;
const ANY_RULE_ID = /\b(?:(?:TB|BMR|SNV|ROLE|CAR|SYS|INFO)-[A-Z0-9]+-\d+|(?:INFO|SYS)-\d+)\b/g;

function cleanText(value: string): string {
  return value
    .replace(ANY_RULE_ID, "")
    .replace(/\(\s*[,;`\s]*\)/g, "")
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.;])/g, "$1")
    .trim();
}

const SOURCE = /\[([^\]]+)\]\((https?:\/\/[^)]*oldid=(\d+)[^)]*)\)/;

// Test titles that describe a concrete game situation, not the plumbing that
// carries it. The matrix keeps both; the reference shows the first kind.
const TECHNICAL =
  /\b(?:step|steps|command|commands|journal|record|records|recording|preview|previews|replay|replays|persist|persists|store|stores|shape|shapes|rejects|reject|duplicate|idempotent|projection|invariant|writes|write|builds|declares|log line|panel|surface|draft|state)\b/i;

function examples(tests: string): string[] {
  const seen = new Set<string>();
  const result: string[] = [];

  for (const match of tests.matchAll(/"([^"]+)"/g)) {
    const title = match[1]!
      .replace(ANY_RULE_ID, "")
      .replace(/\(\s*[,;`\s]*\)/g, "")
      .replace(/\s{2,}/g, " ")
      .replace(/\s+([,.;])/g, "$1")
      .trim();

    if (
      !title ||
      title.includes(".test.ts") ||
      title.startsWith("src/") ||
      TECHNICAL.test(title) ||
      seen.has(title)
    )
      continue;
    seen.add(title);
    result.push(title.charAt(0).toUpperCase() + title.slice(1));

    if (result.length === 6) break;
  }

  return result;
}

function parseRules(matrix: string) {
  const rules = new Map<string, Rule[]>();
  const abilities = new Map<string, string>();

  for (const line of matrix.split("\n")) {
    if (!line.startsWith("|")) continue;

    const cells = line
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.trim());

    if (cells.length < 7) continue;
    const role = /`([a-z]+)`/.exec(cells[0]!)?.[1];
    const id = RULE_ID.exec(cells[0]!)?.[0];

    if (!role || !id) continue;

    if (!abilities.has(role)) abilities.set(role, cells[1]!);
    const list = rules.get(role) ?? [];
    list.push({
      id,
      status: cells[6]!,
      when: cells[2]!,
      behavior: cleanText(cells[3]!.replace(/\s+r\d{3,5}\b/g, "")),
      decision: cleanText(cells[4]!.replace(/\s+r\d{3,5}\b/g, "")),
      examples: examples(cells[5]!),
    });
    rules.set(role, list);
  }

  return { rules, abilities };
}

function sourceOf(matrix: string): Map<string, { oldid: number; url: string }> {
  const sources = new Map<string, { oldid: number; url: string }>();

  for (const line of matrix.split("\n")) {
    if (!line.startsWith("|")) continue;

    const cells = line
      .split(/(?<!\\)\|/)
      .slice(1, -1)
      .map((cell) => cell.trim());

    if (cells.length < 7) continue;
    const role = /`([a-z]+)`/.exec(cells[0]!)?.[1];
    const source = SOURCE.exec(cells[0]!);

    if (role && source && !sources.has(role))
      sources.set(role, { oldid: Number(source[3]), url: source[2]! });
  }

  return sources;
}

function interactionsByRole(
  supported: Map<string, OfficialRole>,
  official: OfficialRole[],
  jinxesPath: string,
): Map<string, Interaction[]> {
  const byId = new Map(official.map((role) => [role.id, role]));
  const result = new Map<string, Interaction[]>();

  const add = (from: string, to: string, reason: string) => {
    if (!supported.has(from) || !supported.has(to)) return;
    const list = result.get(from) ?? [];

    if (list.some((entry) => entry.roleId === to)) return;
    list.push({ roleId: to, name: byId.get(to)?.name ?? to, reason });
    result.set(from, list);
  };

  // SAFETY: docs/official/jinxes.json is generated with a jinxes array of official jinx entries.
  const { jinxes } = JSON.parse(readFileSync(jinxesPath, "utf8")) as { jinxes: OfficialJinx[] };

  for (const entry of jinxes)
    for (const jinx of entry.jinx) {
      add(entry.id, jinx.id, jinx.reason);
      add(jinx.id, entry.id, jinx.reason);
    }

  return result;
}

/** The paths a build reads; tests override them to prove a matrix change lands. */
export interface ReferenceSources {
  jinxes?: string;
  matrix?: string;
  roles?: string;
}

/** The runtime dataset for the shipped reference page, from the rule matrix. */
export function buildReference(sources: ReferenceSources = {}) {
  const matrix = readFileSync(sources.matrix ?? MATRIX, "utf8");

  // SAFETY: docs/official/roles.json is generated with the OfficialRole fields for every role.
  const official = JSON.parse(readFileSync(sources.roles ?? ROLES, "utf8")) as OfficialRole[];

  const core = new Map(
    official
      .filter((role) => SUPPORTED_EDITIONS[role.edition] === true && role.team !== "traveller")
      .map((role) => [role.id, role] as const),
  );

  // Carousel characters are not an edition, so the bundled scripts name them.
  // Every other carousel character stays out of the page.
  const carousel = new Map(
    official
      .filter(
        (role) => BUNDLED_CAROUSEL.has(role.id) && !core.has(role.id) && role.team !== "traveller",
      )
      .map((role) => [role.id, role] as const),
  );

  const parsed = parseRules(matrix);
  const rowSources = sourceOf(matrix);
  const jinxes = sources.jinxes ?? JINXES;
  // Core entries keep their own interaction set, so adding the script leaves
  // the three core scenarios unchanged.
  const coreInteractions = interactionsByRole(core, official, jinxes);

  const carouselInteractions = interactionsByRole(
    new Map([...core, ...carousel]),
    official,
    jinxes,
  );

  const roles: Record<string, RoleReference> = {};

  const add = (id: string, role: OfficialRole, interactions: Map<string, Interaction[]>): void => {
    const source = rowSources.get(id);
    const entry = parsed.rules.get(id);
    const ability = parsed.abilities.get(id);

    if (!source || !entry || !ability) throw new Error(`The matrix has no rows for ${id}`);
    roles[id] = {
      name: role.name,
      ability,
      oldid: source.oldid,
      url: source.url,
      rules: entry,
      interactions: interactions.get(id) ?? [],
    };
  };

  for (const [id, role] of core) add(id, role, coreInteractions);

  for (const [id, role] of carousel) add(id, role, carouselInteractions);

  return roles;
}

export function syncTranslated(
  path: string,
  label: string,
  roles: Record<string, RoleReference>,
): { generatedFrom: string; roles: Record<string, RoleReference> } {
  // SAFETY: translated reference files are generated with the generatedFrom and roles fields.
  const translated = JSON.parse(readFileSync(path, "utf8")) as {
    generatedFrom: string;
    roles: Record<string, RoleReference>;
  };

  // Source identity is shared; never replace translated prose with the English build.
  for (const [id, entry] of Object.entries(translated.roles)) {
    if (!Object.hasOwn(roles, id)) throw new Error(`Unknown ${label} reference role: ${id}`);
    entry.oldid = roles[id].oldid;
    entry.url = roles[id].url;

    if (entry.rules.length !== roles[id].rules.length)
      throw new Error(`${label} reference rules differ from the registry: ${id}`);

    for (const [index, rule] of roles[id].rules.entries()) {
      const local = entry.rules[index];

      if (!local || local.id !== rule.id)
        throw new Error(
          `${label} reference rule order differs from the registry: ${id} ${rule.id}`,
        );
      const expected = ruleSourceHash(rule);

      if (local.sourceHash !== expected)
        throw new Error(
          `Stale ${label} reference translation: ${id} ${rule.id} (sourceHash ${expected})`,
        );
      local.status = rule.status;
    }
  }

  for (const id of Object.keys(roles)) {
    if (!Object.hasOwn(translated.roles, id))
      throw new Error(`Missing ${label} reference role: ${id}`);
  }

  return translated;
}

function main(): void {
  const roles = buildReference();
  let files: Array<{ path: string; text: string }>;

  try {
    files = [
      {
        path: OUT,
        text: JSON.stringify({ generatedFrom: "docs/rules-matrix.md", roles }) + "\n",
      },
      {
        path: RU_OUT,
        text: JSON.stringify(syncTranslated(RU_OUT, "Russian", roles)) + "\n",
      },
      {
        path: AZ_OUT,
        text: JSON.stringify(syncTranslated(AZ_OUT, "Azerbaijani", roles)) + "\n",
      },
    ];
  } catch (error) {
    console.error(error instanceof Error ? error.message : String(error));
    process.exitCode = 1;

    return;
  }

  const check = process.argv.includes("--check");

  if (check) {
    const stale = files.filter(({ path, text }) => {
      try {
        return readFileSync(path, "utf8") !== text;
      } catch {
        return true;
      }
    });

    if (stale.length) {
      for (const { path } of stale) console.error(`Stale reference dataset: ${path}`);
      console.error("Run npm run reference to regenerate the reference datasets.");
      process.exitCode = 1;

      return;
    }
  } else {
    for (const { path, text } of files) writeFileSync(path, text);
  }

  const total = Object.values(roles).reduce((sum, role) => sum + role.rules.length, 0);
  console.log(`Reference roles: ${Object.keys(roles).length}, rules: ${total}`);
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) main();
