// Partitura primitives stay scoped to [data-ui="partitura"], keep text
// contrast and expose accessible field/live/dialog contracts.
import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { createElement, type ComponentType, type ReactNode } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import ts from "typescript";
import { fieldA11y, liveRegionAttributes } from "./a11y.ts";
import { buttonClassName } from "./classes.ts";

type PrimitiveProps = Record<string, ReactNode>;

type PrimitiveComponent = ComponentType<PrimitiveProps>;

interface ComponentExports {
  [name: string]: PrimitiveComponent | undefined;
}

const ROOT = fileURLToPath(new URL("../../../../", import.meta.url));
const COMPONENTS = join(ROOT, "src", "ui", "partitura", "components");
const CSS = join(ROOT, "css", "app.css");
const css = readFileSync(CSS, "utf8");
const marker = "/* Partitura primitives";
const partituraSection = css.slice(css.indexOf(marker));
const ptBlockMatch = partituraSection.match(/\[data-ui="partitura"\]\s*\{([^}]*)\}/);

assert.ok(ptBlockMatch, "the scoped Partitura token block must exist");

const darkBlockMatch = partituraSection.match(
  /html\[data-pt-theme="dark"\]\s*\[data-ui="partitura"\]\s*\{([^}]*)\}/,
);

assert.ok(darkBlockMatch, "the scoped Partitura dark token block must exist");

const ptBlock = ptBlockMatch[1]!;

const ptTokens = Object.fromEntries(
  [...ptBlock.matchAll(/(--pt-[a-z0-9-]+)\s*:\s*([^;]+);/gi)].map((match) => [
    match[1]!,
    match[2]!.trim(),
  ]),
);

const requireFromTest = createRequire(import.meta.url);

const componentModules = new Map<string, ComponentExports>();

function loadComponentModule(file: string): ComponentExports {
  const cached = componentModules.get(file);

  if (cached) return cached;

  const output = ts.transpileModule(readFileSync(file, "utf8"), {
    compilerOptions: {
      module: ts.ModuleKind.CommonJS,
      target: ts.ScriptTarget.ES2022,
      jsx: ts.JsxEmit.ReactJSX,
      esModuleInterop: true,
      verbatimModuleSyntax: false,
    },
    fileName: file,
  }).outputText;

  const exportsObject: ComponentExports = {};
  const module = { exports: exportsObject };

  const localRequire = (specifier: string): ComponentExports => {
    if (!specifier.startsWith(".")) {
      // SAFETY: Node resolves React runtime modules that expose the callable component surface.
      return requireFromTest(specifier) as ComponentExports;
    }

    const requested = resolve(dirname(file), specifier);
    const target = existsSync(requested) ? requested : requested.replace(/\.js$/, ".ts");

    return loadComponentModule(target);
  };

  const execute = new Function("require", "module", "exports", output);

  execute(localRequire, module, module.exports);
  componentModules.set(file, module.exports);

  return module.exports;
}

function loadComponent(file: string, name: string): PrimitiveComponent {
  const exported = loadComponentModule(join(COMPONENTS, file))[name];

  assert.ok(exported, `${name} is exported from ${file}`);

  return exported;
}

function render(
  component: PrimitiveComponent,
  props: PrimitiveProps,
  ...children: ReactNode[]
): string {
  return renderToStaticMarkup(createElement(component, props, ...children));
}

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

  const classicCss = css.replace(ptBlockMatch[0], "").replace(darkBlockMatch[0], "");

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

  for (const background of ["--pt-surface", "--pt-bg"]) {
    assert.ok(
      contrast(ptTokens["--pt-line"]!, ptTokens[background]!) >= 3,
      `control borders must reach 3:1 against ${background}`,
    );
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

  const Button = loadComponent("Button.tsx", "Button");
  const buttonHtml = render(Button, { variant: "primary", block: true }, "Save");

  assert.equal(
    buttonHtml,
    '<button type="button" class="pt-btn pt-btn--primary pt-btn--block">Save</button>',
  );

  const Field = loadComponent("Field.tsx", "Field");

  const fieldHtml = render(
    Field,
    {
      id: "player-name",
      label: "Name",
      hint: "Use your name",
      error: "Required",
      required: true,
    },
    createElement("input"),
  );

  assert.match(fieldHtml, /<label class="pt-field__label" for="player-name">/);
  assert.match(fieldHtml, /<input id="player-name" class="pt-field__control" required=""/);
  assert.match(fieldHtml, /aria-describedby="player-name-hint player-name-error"/);
  assert.match(fieldHtml, /aria-invalid="true"/);
  assert.match(fieldHtml, /<p class="pt-field__hint" id="player-name-hint">Use your name<\/p>/);
  assert.match(
    fieldHtml,
    /<p class="pt-field__error" id="player-name-error" role="alert">Required<\/p>/,
  );

  const optionalFieldHtml = render(
    Field,
    { id: "player-note", label: "Note", hint: "Optional" },
    createElement("input", { "aria-describedby": "existing" }),
  );

  assert.match(optionalFieldHtml, /aria-describedby="existing player-note-hint"/);
  assert.doesNotMatch(optionalFieldHtml, /required=/);

  const Panel = loadComponent("Panel.tsx", "Panel");

  const describedPanel = render(
    Panel,
    { description: "Standalone details" },
    createElement("p", null, "Body"),
  );

  assert.match(describedPanel, /Standalone details/);
  assert.doesNotMatch(describedPanel, /aria-labelledby/);

  const titledPanel = render(
    Panel,
    { title: "Partitura", description: "Details" },
    createElement("p", null, "Body"),
  );

  assert.match(titledPanel, /aria-labelledby="[^"]+"/);
  assert.match(titledPanel, /<h2 class="pt-panel__title" id="[^"]+">Partitura<\/h2>/);
  assert.match(titledPanel, /Details/);

  const LiveRegion = loadComponent("LiveRegion.tsx", "LiveRegion");
  const liveHtml = render(LiveRegion, { message: "Saved", politeness: "assertive" });

  assert.match(liveHtml, /role="alert"/);
  assert.match(liveHtml, /aria-live="assertive"/);
  assert.match(liveHtml, /aria-atomic="true"/);
  assert.match(liveHtml, />Saved</);

  const dialogSource = readFileSync(join(COMPONENTS, "Dialog.tsx"), "utf8");

  assert.match(dialogSource, /@radix-ui\/react-dialog/);
  assert.match(dialogSource, /DialogPrimitive\.Title/);
  assert.match(dialogSource, /DialogPrimitive\.Description/);
  assert.match(dialogSource, /aria-modal="true"/);
  assert.doesNotMatch(dialogSource, /<dialog[\s>]/);
});

test("Partitura primitive CSS keeps 44px targets, focus and reduced motion", () => {
  assert.match(partituraSection, /min-height:\s*44px/);
  assert.match(partituraSection, /:focus-visible[\s\S]*?outline:\s*3px solid var\(--pt-focus\)/);
  assert.match(
    partituraSection,
    /@media \(prefers-reduced-motion: reduce\)[\s\S]*?\[data-ui="partitura"\] \.pt-btn[\s\S]*?transition:\s*none/,
  );
});
