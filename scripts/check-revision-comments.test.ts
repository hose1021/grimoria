// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import test from "node:test";
import { rolePins, staleCitations } from "./check-revision-comments.ts";

test("a role row pins its revision", () => {
  const matrix =
    "| `monk` [r3257](https://wiki.bloodontheclocktower.com/index.php?title=Monk&oldid=3257) `TB-MONK-01` |\n" +
    "| `chef` [r3193](https://wiki.bloodontheclocktower.com/index.php?title=Chef&oldid=3193) `TB-CHEF-02` |";

  assert.deepEqual(
    [...rolePins(matrix)],
    [
      ["monk", "3257"],
      ["chef", "3193"],
    ],
  );
});

test("only full-line comments are checked", () => {
  const names = new Map([["Monk", "monk"]]);
  const pins = new Map([["monk", "3257"]]);

  const files = [
    {
      path: "src/example.ts",
      text: [
        "// Monk r3124 is stale",
        "// Monk r3257 is current",
        'const text = "Monk r3124 inside a string";',
        "const url = 'https://example.test/Monk r3124';",
        "/*",
        " * Monk r3124 in a block comment",
        " */",
      ].join("\n"),
    },
  ];

  assert.deepEqual(staleCitations(files, pins, names), [
    { file: "src/example.ts", line: 1, name: "Monk", revid: "3124", pin: "3257" },
    { file: "src/example.ts", line: 6, name: "Monk", revid: "3124", pin: "3257" },
  ]);
});

test("a role without a matrix pin is ignored", () => {
  const names = new Map([["Monk", "monk"]]);
  const files = [{ path: "src/example.ts", text: "// Monk r3124" }];
  assert.deepEqual(staleCitations(files, new Map(), names), []);
});
