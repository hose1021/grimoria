import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import {
  PARTITURA_THEME_KEY,
  applyPartituraTheme,
  bootstrapThemeAttribute,
  parsePartituraTheme,
  readPartituraTheme,
  resolvePartituraTheme,
  writePartituraTheme,
  type ThemePreferenceStore,
} from "./theme.ts";

function memoryPreferences(initial: Record<string, string> = {}): ThemePreferenceStore & {
  values: Map<string, string>;
} {
  const values = new Map(Object.entries(initial));

  return {
    values,
    read: (key) => values.get(key) ?? null,
    write: (key, value) => {
      if (value === null) values.delete(key);
      else values.set(key, value);
    },
  };
}

function tokenBlock(css: string, selector: string): Map<string, string> {
  const start = css.indexOf(selector);

  assert.ok(start >= 0, "missing selector " + selector);
  const open = css.indexOf("{", start);

  assert.ok(open >= 0);
  const close = css.indexOf("}", open);

  assert.ok(close > open);
  const body = css.slice(open + 1, close);
  const tokens = new Map<string, string>();

  for (const match of body.matchAll(/(--[a-z0-9-]+)\s*:\s*([^;]+);/gi)) {
    const name = match[1];
    const value = match[2].trim();

    if (name) tokens.set(name, value);
  }

  return tokens;
}

function luminance(hex: string): number {
  const channels = hex
    .replace("#", "")
    .match(/../g)
    ?.map((part) => parseInt(part, 16) / 255)
    .map((channel) =>
      channel <= 0.03928 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4),
    );

  assert.ok(channels && channels.length === 3, "hex colour " + hex);

  return 0.2126 * channels[0]! + 0.7152 * channels[1]! + 0.0722 * channels[2]!;
}

function contrast(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);

  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

test("theme preference parses, resolves and persists under its own key", () => {
  assert.equal(parsePartituraTheme(null), "system");
  assert.equal(parsePartituraTheme("light"), "light");
  assert.equal(parsePartituraTheme("dark"), "dark");
  assert.equal(parsePartituraTheme("neon"), "system");
  assert.equal(resolvePartituraTheme("system", true), "dark");
  assert.equal(resolvePartituraTheme("system", false), "light");
  assert.equal(resolvePartituraTheme("light", true), "light");
  assert.equal(resolvePartituraTheme("dark", false), "dark");
  assert.equal(bootstrapThemeAttribute("dark", false), "dark");
  assert.equal(bootstrapThemeAttribute(null, true), "dark");

  const prefs = memoryPreferences();
  const root = { dataset: { ptTheme: "" } };

  assert.equal(readPartituraTheme(prefs), "system");
  writePartituraTheme(prefs, "dark");
  assert.equal(prefs.values.get(PARTITURA_THEME_KEY), "dark");
  assert.equal(readPartituraTheme(prefs), "dark");
  applyPartituraTheme(root, resolvePartituraTheme(readPartituraTheme(prefs), false));
  assert.equal(root.dataset.ptTheme, "dark");
  writePartituraTheme(prefs, "system");
  assert.equal(readPartituraTheme(prefs), "system");
});

test("Partitura light and dark themes cover every colour token", () => {
  const css = readFileSync(new URL("../../../css/app.css", import.meta.url), "utf8");
  const light = tokenBlock(css, '[data-ui="partitura"] {');
  const dark = tokenBlock(css, 'html[data-pt-theme="dark"] [data-ui="partitura"] {');
  const structural = /^--pt-(?:radius|font)/;
  const lightColorTokens = [...light.keys()].filter((name) => !structural.test(name)).sort();

  assert.ok(lightColorTokens.length >= 25, "light theme declares the full token set");

  for (const token of lightColorTokens) {
    assert.match(token, /^--pt-/);
    assert.ok(dark.has(token), `dark theme covers ${token}`);
    assert.notEqual(dark.get(token), light.get(token), `${token} changes in dark mode`);
  }

  const darkColorTokens = [...dark.keys()].filter((name) => !structural.test(name)).sort();

  assert.deepEqual(darkColorTokens, lightColorTokens, "dark themes declare no extra colour tokens");

  const used = new Set([...css.matchAll(/var\((--pt-[a-z0-9-]+)/g)].map((match) => match[1]));

  for (const token of used) {
    if (token) assert.ok(light.has(token), `${token} has a light declaration`);
  }
});

test("Partitura primary tokens are accessible blue in both themes", () => {
  const css = readFileSync(new URL("../../../css/app.css", import.meta.url), "utf8");
  const light = tokenBlock(css, '[data-ui="partitura"] {');
  const dark = tokenBlock(css, 'html[data-pt-theme="dark"] [data-ui="partitura"] {');
  const token = (tokens: Map<string, string>, name: string): string => tokens.get(name) ?? "";

  for (const [name, tokens] of [
    ["light", light],
    ["dark", dark],
  ] as const) {
    const accent = token(tokens, "--pt-accent");

    assert.match(accent, /^#[0-9a-f]{6}$/i, `${name} accent is a hex colour`);
    assert.ok(
      contrast(token(tokens, "--pt-accent-ink"), accent) >= 4.5,
      `${name} primary button text contrast`,
    );
    assert.ok(
      contrast(token(tokens, "--pt-accent-ink"), token(tokens, "--pt-accent-hover")) >= 4.5,
      `${name} primary button hover contrast`,
    );
    assert.ok(
      contrast(token(tokens, "--pt-accent-deep"), token(tokens, "--pt-surface")) >= 4.5,
      `${name} deep accent text contrast`,
    );
    assert.ok(
      contrast(token(tokens, "--pt-focus"), token(tokens, "--pt-bg")) >= 3,
      `${name} focus ring contrast`,
    );

    const hex = accent.replace("#", "");
    const red = parseInt(hex.slice(0, 2), 16);
    const green = parseInt(hex.slice(2, 4), 16);
    const blue = parseInt(hex.slice(4, 6), 16);

    assert.ok(blue > red && blue > green, `${name} accent is blue`);
  }

  assert.equal(light.get("--pt-good"), "#1c6a53", "light team/status colours stay semantic");
  assert.equal(light.get("--pt-evil"), "#ad3424");
  assert.equal(dark.get("--pt-good"), "#6dd6a8");
  assert.equal(dark.get("--pt-evil"), "#ff9488");
});

test("the head bootstrap reads the theme before paint", () => {
  const html = readFileSync(new URL("../../../index.html", import.meta.url), "utf8");

  assert.match(html, /localStorage\.getItem\("pg\.partitura\.theme"\)/);
  assert.match(html, /prefers-color-scheme: dark/);
  assert.match(html, /document\.documentElement\.dataset\.ptTheme/);
});
