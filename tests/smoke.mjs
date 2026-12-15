// Test de fumée : ouvre index.html dans Chromium sans réseau externe
// (supabase-js est remplacé par tests/supabase-stub.js), parcourt les onglets,
// génère un menu, le sauvegarde, l’affiche puis le supprime, et échoue si une erreur JavaScript apparaît.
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

  // Sauvegarde du menu, puis consultation et suppression dans l’onglet dédié.
  const order = tabs.join(",");
  if (!order.startsWith("menu,saved,")) errors.push(`ordre des onglets inattendu : ${order}`);
  await page.fill("#m-name", "Menu de test");
  await page.click('[data-act="msave"]');
  await page.waitForSelector("text=est sauvegardé", { timeout: 5000 });
  await page.click('#tabs [data-v="saved"]');
  const items = await page.locator('[data-act="mopen"]').count();
  console.log(`menus sauvegardés : ${items}`);
  if (items !== 1) errors.push(`1 menu sauvegardé attendu, ${items} trouvé(s)`);
  const listText = await page.textContent("#app");
  for (const t of ["Menu de test", "Créé le", "test@example.com"]) if (!listText.includes(t)) errors.push(`« ${t} » absent de la liste des menus sauvegardés`);
  await page.click('[data-act="mopen"]');
  const savedMeals = await page.locator("#mdetail .meal").count();
  const savedShop = await page.locator("#mdetail .shop li").count();
  console.log(`menu sauvegardé : ${savedMeals} repas, ${savedShop} articles`);
  if (savedMeals !== swaps) errors.push(`le menu sauvegardé affiche ${savedMeals} repas au lieu de ${swaps}`);
  if (savedShop === 0) errors.push("la liste de courses sauvegardée est vide");
  await page.click('[data-act="mreuse"]');
  const reused = await page.locator('[data-act="swap"]').count();
  if (reused !== swaps) errors.push(`« Reprendre ce menu » affiche ${reused} repas au lieu de ${swaps}`);
  await page.click('#tabs [data-v="saved"]');
  await page.click('[data-act="mdel"]');
  await page.click('[data-act="mdel"]');
  if ((await page.locator('[data-act="mopen"]').count()) !== 0) errors.push("le menu sauvegardé n’a pas été supprimé");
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
