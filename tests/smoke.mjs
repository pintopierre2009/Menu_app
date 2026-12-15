// Test de fumée : ouvre index.html dans Chromium sans réseau externe
// (supabase-js est remplacé par tests/supabase-stub.js), parcourt les onglets,
// choisit le nombre de jours et les repas, génère un menu, vérifie le classement
// de la liste de courses par rayon, sauvegarde le menu, coche des articles pendant
// les courses (état enregistré en base), l’affiche puis le supprime, met des
// plats en favori avec l’étoile et les filtre (état enregistré en base), et échoue si
// une erreur JavaScript apparaît.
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
  if ((await page.title()) !== "Création de menus") errors.push(`titre de la page inattendu : ${await page.title()}`);
  if ((await page.textContent("h1")).trim() !== "Création de menus") errors.push("le titre affiché n’est pas « Création de menus »");
  const tabs = await page.$$eval("#tabs [role=tab]", (els) => els.map((e) => e.dataset.v));
  for (const v of tabs) {
    await page.click(`#tabs [data-v="${v}"]`);
    const len = (await page.textContent("#app")).trim().length;
    console.log(`onglet ${v} : ${len} caractères`);
    if (len === 0) errors.push(`onglet « ${v} » vide`);
  }
  await page.click('#tabs [data-v="menu"]');
  await page.click('[data-act="gen"]');
  const def = await page.locator('[data-act="swap"]').count();
  console.log(`menu par défaut : ${def} repas`);
  if (def !== 10) errors.push(`menu par défaut : 10 repas attendus (5 jours × 2), ${def} trouvé(s)`);

  // Choix du nombre de jours et des repas : 7 jours × 4 repas, puis 2 jours × 4 repas.
  for (const k of ["pdj", "col"]) await page.click(`label:has([data-slot="${k}"])`);
  await page.click('[data-act="dinc"]');
  await page.click('[data-act="dinc"]');
  if ((await page.textContent("#m-days")).trim() !== "7") errors.push("le nombre de jours ne monte pas à 7");
  if (!(await page.locator('[data-act="dinc"]').isDisabled())) errors.push("le bouton « + » des jours reste actif à 7 jours");
  await page.click('[data-act="gen"]');
  const big = await page.locator('[data-act="swap"]').count();
  console.log(`menu 7 jours × 4 repas : ${big} repas`);
  if (big !== 28) errors.push(`28 repas attendus pour 7 jours × 4 repas, ${big} trouvé(s)`);
  for (let i = 0; i < 5; i++) await page.click('[data-act="ddec"]');
  await page.click('[data-act="gen"]');
  const swaps = await page.locator('[data-act="swap"]').count();
  console.log(`menu généré : ${swaps} repas`);
  if (swaps !== 8) errors.push(`8 repas attendus pour 2 jours × 4 repas, ${swaps} trouvé(s)`);
  const labels = await page.$$eval(".day:first-child .mh span", (els) => els.map((e) => e.textContent));
  if (labels.join(",") !== "Petit-déjeuner,Déjeuner,Collation,Dîner") errors.push(`repas du jour 1 inattendus : ${labels.join(", ")}`);
  const summary = await page.textContent("#m-summary");
  if (!summary.includes("2 jours · petit-déjeuner, déjeuner, collation, dîner")) errors.push(`résumé du menu inattendu : ${summary}`);
  await page.click('[data-act="swap"][data-k="0"]');
  if ((await page.locator('[data-act="swap"]').count()) !== 8) errors.push("« Changer » a modifié le nombre de repas");
  // Décocher tous les repas est refusé : il en reste toujours au moins un.
  for (const k of ["pdj", "dej", "col"]) await page.click(`label:has([data-slot="${k}"])`);
  await page.click('label:has([data-slot="din"])');
  if (!(await page.isChecked('[data-slot="din"]'))) errors.push("le dernier repas coché a pu être décoché");
  for (const k of ["pdj", "dej", "col"]) await page.click(`label:has([data-slot="${k}"])`);
  await page.click('[data-act="gen"]');

  // Liste de courses classée par rayon, dans l’ordre du magasin, y compris dans la copie vers Keep.
  const aisles = await page.evaluate(() => AISLES.map(([, t]) => t));
  const heads = await page.$$eval(".shop h3", (els) => els.map((e) => e.textContent).filter((t) => t !== "Exporter vers Google Keep"));
  console.log(`rayons de la liste : ${heads.join(", ")}`);
  if (!heads.length || heads.some((h) => !aisles.includes(h))) errors.push(`rayons inattendus dans la liste de courses : ${heads.join(", ")}`);
  if (heads.map((h) => aisles.indexOf(h)).some((v, i, a) => i && v <= a[i - 1])) errors.push("les rayons ne suivent pas l’ordre du magasin");
  const samples = { "Pavé de saumon": "po", "Blanc de poulet": "vi", "Courgettes": "fl", "Riz basmati": "es", "Yaourt nature": "cr", "Pain complet": "bo", "Poêlée de légumes": "sg", "Tomates concassées": "es", "Confiture": "su" };
  for (const [n, k] of Object.entries(samples)) {
    const got = await page.evaluate((x) => aisleOf(x), n);
    if (got !== k) errors.push(`« ${n} » classé au rayon ${got} au lieu de ${k}`);
  }
  const domOrder = await page.$$eval(".shop li label span", (els) => els.map((e) => e.textContent));
  const copyOrder = await page.evaluate(() => shopText().split("\n").map((l) => l.split(" : ")[0]));
  if (copyOrder.join("|") !== domOrder.join("|")) errors.push("la copie vers Keep ne suit pas l’ordre des rayons affiché");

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
  for (const t of ["Menu de test", "Créé le", "test@example.com", "2 jours · petit-déjeuner, déjeuner, collation, dîner · 8 repas"]) if (!listText.includes(t)) errors.push(`« ${t} » absent de la liste des menus sauvegardés`);
  await page.click('[data-act="mopen"]');
  const savedMeals = await page.locator("#mdetail .meal").count();
  const savedShop = await page.locator("#mdetail .shop li").count();
  console.log(`menu sauvegardé : ${savedMeals} repas, ${savedShop} articles`);
  if (savedMeals !== swaps) errors.push(`le menu sauvegardé affiche ${savedMeals} repas au lieu de ${swaps}`);
  if (savedShop === 0) errors.push("la liste de courses sauvegardée est vide");
  const savedLabels = await page.$$eval("#mdetail .day:first-child .mh span", (els) => els.map((e) => e.textContent));
  if (savedLabels.join(",") !== "Petit-déjeuner,Déjeuner,Collation,Dîner") errors.push(`repas du menu sauvegardé inattendus : ${savedLabels.join(", ")}`);
  if (!(await page.textContent("#mdetail .shop")).includes("Pour 2 jours · petit-déjeuner, déjeuner, collation, dîner")) errors.push("la liste de courses sauvegardée n’indique pas les jours et les repas");
  // Suivi des courses : cocher un article le barre et l’enregistre dans la ligne du menu.
  const boxes = page.locator("#mdetail [data-mchk]");
  if ((await boxes.count()) !== savedShop) errors.push(`${savedShop} cases à cocher attendues dans la liste sauvegardée, ${await boxes.count()} trouvée(s)`);
  await boxes.nth(0).check();
  await boxes.nth(1).check();
  await page.waitForFunction(() => (window.__stubTables.menus[0].shop || []).filter((x) => x.got).length === 2, null, { timeout: 5000 }).catch(() => errors.push("les articles cochés ne sont pas enregistrés en base"));
  if ((await page.locator("#mdetail li.got").count()) !== 2) errors.push("les articles cochés ne sont pas barrés");
  const prog = (await page.textContent("#mprog")).trim();
  if (prog !== `2 / ${savedShop} articles dans le panier`) errors.push(`compteur du panier inattendu : ${prog}`);
  const firstName = await page.textContent("#mdetail li.got label span");
  const left = await page.evaluate(() => savedShopText(saved[0]));
  if (left.split("\n").some((l) => l.split(" : ")[0] === firstName)) errors.push("la copie de la liste sauvegardée reprend un article déjà coché");
  // Rechargement depuis la base (comme sur un autre appareil) : les coches sont conservées.
  await page.evaluate(async () => { await loadSaved(); render(); });
  if ((await page.locator("#mdetail [data-mchk]:checked").count()) !== 2) errors.push("les coches ne sont pas retrouvées après rechargement");
  if (!(await page.textContent("#app")).includes("(2 déjà dans le panier)")) errors.push("la liste des menus n’indique pas les articles déjà dans le panier");
  await boxes.nth(1).uncheck();
  await page.waitForFunction(() => window.__stubTables.menus[0].shop.filter((x) => x.got).length === 1, null, { timeout: 5000 }).catch(() => errors.push("décocher un article n’est pas enregistré"));
  await page.click('[data-act="muncheck"]');
  if ((await page.locator("#mdetail li.got").count()) !== 0) errors.push("« Tout décocher » laisse des articles barrés");
  if (await page.evaluate(() => window.__stubTables.menus[0].shop.some((x) => x.got))) errors.push("« Tout décocher » n’est pas enregistré");

  await page.click('[data-act="mreuse"]');
  const reused = await page.locator('[data-act="swap"]').count();
  if (reused !== swaps) errors.push(`« Reprendre ce menu » affiche ${reused} repas au lieu de ${swaps}`);
  if ((await page.textContent("#m-days")).trim() !== "2") errors.push("« Reprendre ce menu » ne remet pas le nombre de jours");
  for (const k of ["pdj", "dej", "col", "din"]) if (!(await page.isChecked(`[data-slot="${k}"]`))) errors.push(`« Reprendre ce menu » ne recoche pas le repas ${k}`);
  await page.click('#tabs [data-v="saved"]');
  await page.click('[data-act="mdel"]');
  await page.click('[data-act="mdel"]');
  if ((await page.locator('[data-act="mopen"]').count()) !== 0) errors.push("le menu sauvegardé n’a pas été supprimé");

  // Favoris : l’étoile d’une carte de plat l’ajoute aux favoris (enregistré en base),
  // le filtre « Favoris » ne montre qu’eux, et on les retrouve après rechargement.
  await page.click('#tabs [data-v="plats"]');
  const cards = await page.locator("#dlist article.dish").count();
  const stars = await page.locator('#dlist article.dish > [data-act="fav"]').count();
  console.log(`plats : ${cards} cartes, ${stars} étoiles`);
  if (!cards || stars !== cards) errors.push(`une étoile par carte attendue : ${stars} étoile(s) pour ${cards} carte(s)`);
  const star = (n) => page.locator(`#dlist article.dish:has(.dn:text-is("${n}")) [data-act="fav"]`);
  for (const n of ["Saumon, riz & brocolis", "Poire pochée"]) {
    await star(n).click();
    if ((await star(n).getAttribute("aria-pressed")) !== "true") errors.push(`l’étoile de « ${n} » ne s’allume pas`);
  }
  await page.waitForFunction(() => window.__stubTables.favoris.length === 2, null, { timeout: 5000 }).catch(() => errors.push("les favoris ne sont pas enregistrés en base"));
  const favRows = await page.evaluate(() => window.__stubTables.favoris.map((r) => r.plat).sort().join("|"));
  if (favRows !== "Saumon, riz & brocolis|dessert:Poire pochée") errors.push(`favoris enregistrés inattendus : ${favRows}`);
  const favBtn = page.locator('[data-act="dcat"][data-v="fav"]');
  if ((await favBtn.textContent()).trim() !== "★ Favoris (2)") errors.push(`libellé du filtre favoris inattendu : ${await favBtn.textContent()}`);
  await favBtn.click();
  const favNames = await page.$$eval("#dlist article.dish .dn", (els) => els.map((e) => e.textContent).sort().join("|"));
  if (favNames !== "Poire pochée|Saumon, riz & brocolis") errors.push(`le filtre « Favoris » affiche : ${favNames}`);
  // Rechargement depuis la base (comme sur un autre appareil).
  await page.evaluate(async () => { await loadFavs(); render(); });
  if ((await page.locator("#dlist article.dish").count()) !== 2) errors.push("les favoris ne sont pas retrouvés après rechargement");
  await star("Saumon, riz & brocolis").click();
  await star("Poire pochée").click();
  await page.waitForFunction(() => window.__stubTables.favoris.length === 0, null, { timeout: 5000 }).catch(() => errors.push("retirer un favori n’est pas enregistré"));
  if (!(await page.textContent("#dlist")).includes("Aucun favori pour l’instant")) errors.push("le filtre « Favoris » vide n’explique pas comment ajouter un favori");
  await page.click('[data-act="dcat"][data-v="all"]');

  // Grossesse : plus de case à cocher dans les profils, seul le régime « Femme enceinte »
  // applique les précautions alimentaires.
  await page.click('#tabs [data-v="prof"]');
  if ((await page.locator("#f-preg").count()) !== 0) errors.push("la case « Grossesse » est encore proposée dans les profils");
  if ((await page.locator('#f-diet option[value="enceinte"]').textContent()) !== "Femme enceinte") errors.push("le régime « Femme enceinte » manque");
  await page.click('#tabs [data-v="menu"]');
  const preg = await page.evaluate(() => profiles.find((p) => p.diet === "enceinte").id);
  await page.selectOption("#pp0", preg);
  if (!(await page.textContent("#app")).includes("Précautions pendant la grossesse")) errors.push("le régime « Femme enceinte » n’affiche pas les précautions de grossesse");
  await page.click('[data-act="gen"]');
  const risky = await page.evaluate(() => meals.filter((m) => PREG_NO.test(m.d.t)).map((m) => m.d.n));
  if (risky.length) errors.push(`plats déconseillés pendant la grossesse proposés : ${risky.join(", ")}`);

  // Entrées et desserts importés : proposés avec les déjeuners et dîners, ingrédients dans la liste de courses,
  // et exclus pour un profil « Femme enceinte » quand ils contiennent un aliment déconseillé.
  await page.evaluate(() => {
    const rows = [
      { id: "re1", name: "Velouté de potimarron", type: "entree", cat: "vegetal", alg: [], ing: [{ n: "Potimarron", q: 250, u: "g", r: "l" }] },
      { id: "re2", name: "Carpaccio de bœuf", type: "entree", cat: "viande", alg: [], ing: [{ n: "Bœuf", q: 100, u: "g", r: "p" }] },
      { id: "rd1", name: "Crumble aux pommes", type: "dessert", cat: "vegetal", alg: ["gluten", "lactose"], ing: [{ n: "Pommes", q: 1, u: "pce", r: "x" }, { n: "Farine", q: 30, u: "g", r: "f" }] },
    ];
    window.__stubTables.recettes.push(...rows.map((r) => ({ ...r, user_id: "u-test", created_at: "2026-01-02T00:00:00.000Z", source_url: null })));
  });
  await page.evaluate(async () => { await loadRecipes(); render(); });
  await page.click('[data-act="gen"]');
  const mainMeals = await page.evaluate(() => meals.filter((m) => slotOf(m.s).main).map((m) => m.en));
  if (!mainMeals.length || mainMeals.some((e) => e !== "Velouté de potimarron")) errors.push(`entrées proposées à un profil « Femme enceinte » : ${[...new Set(mainMeals)].join(", ")}`);
  if (!(await page.textContent("#app")).includes("Entrée : Velouté de potimarron")) errors.push("l’entrée n’est pas affichée dans le menu");
  const shopNames = await page.evaluate(() => getShop().map((x) => x.n));
  if (!shopNames.includes("Potimarron")) errors.push("les ingrédients de l’entrée ne sont pas dans la liste de courses");
  await page.click('#tabs [data-v="plats"]');
  await page.click('[data-act="dcat"][data-v="entree"]');
  const ent = await page.$$eval("#dlist article.dish .dn", (els) => els.map((e) => e.textContent).sort().join("|"));
  if (ent !== "Carpaccio de bœuf|Velouté de potimarron") errors.push(`le filtre « Entrées » affiche : ${ent}`);
  await page.click('[data-act="dcat"][data-v="dessert"]');
  if (!(await page.textContent("#dlist")).includes("Crumble aux pommes")) errors.push("le dessert importé n’apparaît pas avec les desserts");
  await page.click('[data-act="dcat"][data-v="all"]');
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
