// Serve the exact built artifact (never rebuild) before Pages upload.
import { readFileSync } from "node:fs";
import { once } from "node:events";
import { pathToFileURL } from "node:url";
import type { AddressInfo } from "node:net";
import { resolve } from "node:path";
import { createDistServer } from "./serve-dist.ts";
import { normalizeBasePath } from "./base-path.ts";
import type { Playwright } from "./playwright.ts";
import { distVersionProblems } from "./check-release-gate.ts";

const version = readFileSync("VERSION", "utf8").trim();
const prefix = normalizeBasePath(process.env.BASE_PATH);
const dist = resolve("dist");
const problems = distVersionProblems(version, dist);

if (problems.length) throw new Error(problems.join("\n"));

if (!process.env.PLAYWRIGHT_MODULE) throw new Error("PLAYWRIGHT_MODULE is required");

// SAFETY: PLAYWRIGHT_MODULE points at the installed Playwright module whose exports match the Playwright interface.
const playwright = (await import(
  pathToFileURL(resolve(process.env.PLAYWRIGHT_MODULE)).href
)) as Playwright;

const server = createDistServer({ root: dist, prefix });

server.listen(0, "127.0.0.1");

await once(server, "listening");

try {
  const browser = await playwright.chromium.launch({ headless: true });

  try {
    const context = await browser.newContext({ viewport: { width: 390, height: 844 } });

    try {
      const page = await context.newPage();
      // SAFETY: the TCP server is listening on port 0, so address() returns an AddressInfo.
      const url = "http://127.0.0.1:" + (server.address() as AddressInfo).port + prefix;
      await page.goto(url);
      const expected = "Grimoria v" + version;
      await page.waitForFunction(
        (text) =>
          Array.from(document.querySelectorAll("body *")).some((node) => {
            if (node.children.length || node.textContent?.trim() !== text) return false;
            const bounds = node.getBoundingClientRect();
            const style = getComputedStyle(node);

            return (
              bounds.width > 0 &&
              bounds.height > 0 &&
              style.visibility === "visible" &&
              style.display !== "none"
            );
          }),
        expected,
        { timeout: 15000 },
      );
      console.log("Displayed artifact VERSION verified: " + version);
    } finally {
      await context.close();
    }
  } finally {
    await browser.close();
  }
} finally {
  server.close();
}
