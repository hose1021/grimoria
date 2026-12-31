// Partitura primitives stay scoped to [data-ui="partitura"], keep text
// contrast and expose accessible field/live/dialog contracts.
import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { fieldA11y, liveRegionAttributes } from "./a11y.ts";
import { buttonClassName } from "./classes.ts";

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const COMPONENTS = join(ROOT, "src", "ui", "partitura", "components");
const CSS = join(ROOT, "css", "app.css");
const css = readFileSync(CSS, "utf8");
const marker = "/* Partitura primitives";
const partituraSection = css.slice(css.indexOf(marker));
const ptBlockMatch = partituraSection.match(/\[data-ui="partitura"\]\s*\{([^}]*)\}/);

assert.ok(ptBlockMatch, "the scoped Partitura token block must exist");

const ptBlock = ptBlockMatch[1]!;

const ptTokens = Object.fromEntries(
  [...ptBlock.matchAll(/(--pt-[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((match) => [
    match[1]!,
    match[2]!.trim(),
  ]),
);

function luminance(hex: string): number {
  const channels = [1, 3, 5].map((index) => parseInt(hex.slice(index, index + 2), 16) / 255);

  return channels
    .map((value) => (value <= 0.03928 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4))
    .reduce((sum, value, index) => sum + value * [0.2126, 0.7152, 0.0722][index]!, 0);
}

function contrast(foreground: string, background: string): number {
  const a = luminance(foreground);
  const b = luminance(background);

  return (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
}

function selectors(source: string): string[] {
  const stripped = source.replace(/\/\*[\s\S]*?\*\//g, "");
  const found: string[] = [];
  let start = 0;

  for (let index = 0; index < stripped.length; index += 1) {
    const char = stripped[index];

    if (char === "{") {
      const head = stripped.slice(start, index).trim();

      if (head) found.push(head);
      start = index + 1;
    } else if (char === "}") {
      start = index + 1;
    }
  }

  return found;
}

test("Partitura tokens are scoped, prefixed and leave classic tokens untouched", () => {
  assert.ok(css.includes(marker), "Partitura CSS section is present");
  assert.equal(/:root\s*\{/.test(css), false, "no second :root token block is added");
  assert.equal(/html\s*\{\s*color-scheme:\s*light/.test(css), false, "html scheme stays dark");
  assert.match(ptBlock, /color-scheme:\s*light/);

  const tokenNames = Object.keys(ptTokens);

  assert.ok(tokenNames.length > 20, "Partitura semantic tokens are declared");

  const classicCss = css.replace(ptBlockMatch[0], "");

  const classicTokens = new Set(
    [...classicCss.matchAll(/(--[A-Za-z0-9-]+)\s*:/g)].map((match) => match[1]!),
  );

  for (const token of tokenNames) {
    assert.match(token, /^--pt-/, `${token} uses the Partitura namespace`);
    assert.equal(classicTokens.has(token), false, `${token} must not collide with a classic token`);
  }

  const themeBlock = css.match(/@theme\s*\{([^}]*)\}/)?.[1] ?? "";

  assert.equal(themeBlock.includes("--pt-"), false, "no Partitura token enters the classic @theme");

  for (const match of partituraSection.matchAll(/var\(\s*(--[A-Za-z0-9-]+)/g)) {
    const name = match[1]!;

    if (name.startsWith("--pt-")) {
      assert.ok(name in ptTokens, `${name} is declared under [data-ui="partitura"]`);
    }
  }

  for (const selector of selectors(partituraSection)) {
    if (selector.startsWith("@") || selector === "from" || selector === "to") continue;

    assert.ok(
      selector.includes('[data-ui="partitura"]'),
      `Partitura selector ${selector} must stay scoped`,
    );
  }
});

test("Partitura primitive color pairs meet text and focus contrast", () => {
  const textPairs = [
    ["--pt-ink", "--pt-surface"],
    ["--pt-ink", "--pt-bg"],
    ["--pt-muted", "--pt-surface"],
    ["--pt-ink-2", "--pt-surface"],
    ["--pt-accent-ink", "--pt-accent"],
    ["--pt-accent-ink", "--pt-accent-hover"],
    ["--pt-good", "--pt-good-bg"],
    ["--pt-evil", "--pt-evil-bg"],
    ["--pt-out", "--pt-out-bg"],
    ["--pt-gold-ink", "--pt-gold-bg"],
    ["--pt-evil", "--pt-surface"],
  ];

  for (const [foreground, background] of textPairs) {
    const fg = ptTokens[foreground!];
    const bg = ptTokens[background!];

    assert.match(fg ?? "", /^#[0-9a-f]{6}$/i, `${foreground} is a hex color`);
    assert.match(bg ?? "", /^#[0-9a-f]{6}$/i, `${background} is a hex color`);
    assert.ok(contrast(fg!, bg!) >= 4.5, `${foreground} on ${background} must reach 4.5:1`);
  }

  assert.ok(
    contrast(ptTokens["--pt-focus"]!, ptTokens["--pt-surface"]!) >= 3,
    "the focus ring must reach 3:1 against the surface",
  );
});

test("Partitura primitives expose accessible fields, live regions and dialog semantics", () => {
  assert.equal(buttonClassName(), "pt-btn pt-btn--secondary");
  assert.equal(
    buttonClassName("primary", true, "custom"),
    "pt-btn pt-btn--primary pt-btn--block custom",
  );

  assert.deepEqual(fieldA11y({ id: "player-name", hint: "A name", error: "Required" }), {
    hintId: "player-name-hint",
    errorId: "player-name-error",
    describedBy: "player-name-hint player-name-error",
    invalid: true,
  });
  assert.deepEqual(fieldA11y({ id: "player-name" }), {
    hintId: null,
    errorId: null,
    describedBy: undefined,
    invalid: false,
  });

  assert.deepEqual(liveRegionAttributes(), {
    role: "status",
    "aria-live": "polite",
    "aria-atomic": true,
  });
  assert.deepEqual(liveRegionAttributes("assertive"), {
    role: "alert",
    "aria-live": "assertive",
    "aria-atomic": true,
  });

  const fieldSource = readFileSync(join(COMPONENTS, "Field.tsx"), "utf8");
  assert.match(fieldSource, /fieldA11y\(/);
  assert.match(fieldSource, /aria-describedby/);
  assert.match(fieldSource, /aria-invalid/);
  assert.match(fieldSource, /htmlFor=\{id\}/);

  const panelSource = readFileSync(join(COMPONENTS, "Panel.tsx"), "utf8");
  assert.match(panelSource, /aria-labelledby/);
  assert.match(panelSource, /headingLevel/);

  const dialogSource = readFileSync(join(COMPONENTS, "Dialog.tsx"), "utf8");
  assert.match(dialogSource, /@radix-ui\/react-dialog/);
  assert.match(dialogSource, /DialogPrimitive\.Title/);
  assert.match(dialogSource, /DialogPrimitive\.Description/);
  assert.match(dialogSource, /aria-modal="true"/);
  assert.doesNotMatch(dialogSource, /<dialog[\s>]/);

  const liveSource = readFileSync(join(COMPONENTS, "LiveRegion.tsx"), "utf8");
  assert.match(liveSource, /liveRegionAttributes\(/);

  const buttonSource = readFileSync(join(COMPONENTS, "Button.tsx"), "utf8");
  assert.match(buttonSource, /buttonClassName\(/);
  assert.match(buttonSource, /type = "button"/);
});

test("Partitura primitive CSS keeps 44px targets, focus and reduced motion", () => {
  assert.match(partituraSection, /min-height:\s*44px/);
  assert.match(partituraSection, /:focus-visible[\s\S]*?outline:\s*3px solid var\(--pt-focus\)/);
  assert.match(
    partituraSection,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\[data-ui="partitura"\] \.pt-btn[\s\S]*?transition:\s*none/,
  );
});
