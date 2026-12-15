// Test de fumée : ouvre index.html dans Chromium sans réseau externe
// (supabase-js est remplacé par tests/supabase-stub.js), parcourt les onglets,
// génère un menu et échoue si une erreur JavaScript apparaît.
import { chromium } from "playwright";
import { pathToFileURL } from "node:url";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";

const url = pathToFileURL(resolve("index.html")).href;
const stub = await readFile(resolve("tests/supabase-stub.js"), "utf8");
const browser = await chromium.launch(
  process.env.CHROMIUM_PATH ? { executablePath: process.env.CHROMIUM_PATH } : {},
);
const page = await browser.newPage();
const errors = [];
page.on("pageerror", (e) => errors.push(`erreur JS : ${e.message}`));
page.on("console", (m) => {
  if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`console : ${m.text()}`);
});
await page.route(/^https?:/, (r) =>
  /supabase-js/.test(r.request().url())
    ? r.fulfill({ contentType: "application/javascript", body: stub })
    : r.abort(),
);

try {
  await page.goto(url, { waitUntil: "load" });
  await page.waitForSelector("#tabs [role=tab]", { state: "visible", timeout: 10000 });
  const tabs = await page.$$eval("#tabs [role=tab]", (els) => els.map((e) => e.dataset.v));
  for (const v of tabs) {
    await page.click(`#tabs [data-v="${v}"]`);
    const len = (await page.textContent("#app")).trim().length;
    console.log(`onglet ${v} : ${len} caractères`);
    if (len === 0) errors.push(`onglet « ${v} » vide`);
  }
  await page.click('#tabs [data-v="menu"]');
  await page.click('[data-act="gen"]');
  const swaps = await page.locator('[data-act="swap"]').count();
  console.log(`menu généré : ${swaps} repas`);
  if (swaps === 0) errors.push("la génération du menu n’a produit aucun repas");
} catch (e) {
  errors.push(e.message);
} finally {
  await browser.close();
}

if (errors.length) {
  console.error(errors.join("\n"));
  process.exit(1);
}
console.log("Test de fumée OK");
