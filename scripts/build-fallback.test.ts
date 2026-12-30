// verify-gate: run by npm run verify
import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import vm from "node:vm";

const generator = fileURLToPath(new URL("./build-fallback.ts", import.meta.url));

test("the fallback page follows the selected or default language", async (t) => {
  const dir = await mkdtemp(join(tmpdir(), "pg-fallback-"));
  t.after(() => rm(dir, { recursive: true, force: true }));
  await promisify(execFile)(process.execPath, [generator, "--root", dir], {
    env: { ...process.env, BASE_PATH: "/pocket/" },
  });
  const html = await readFile(join(dir, "404.html"), "utf8");
  assert.match(html, /<html lang="ru">/);
  const script = html.match(/<script>([\s\S]+?)<\/script>/)?.[1];
  assert.ok(script, "the fallback page carries its routing script");

  const render = (saved: string | null) => {
    let text = "";
    let lang = "ru";

    const document = {
      documentElement: {
        set lang(value: string) {
          lang = value;
        },
      },
      getElementById: () => ({
        set textContent(value: string) {
          text = value;
        },
      }),
    };

    vm.runInNewContext(script, {
      location: { pathname: "/pocket/" },
      localStorage: { getItem: () => saved },
      document,
    });

    return { text, lang };
  };

  assert.deepEqual(render(null), { lang: "ru", text: "Grimoria недоступна по этому адресу." });
  assert.deepEqual(render("en"), { lang: "en", text: "Grimoria is not available at this path." });
  assert.deepEqual(render("az"), { lang: "az", text: "Grimoria bu ünvanda əlçatan deyil." });
});
