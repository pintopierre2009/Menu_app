// Importe une recette depuis l'URL d'un site de cuisine (Marmiton, 750g, Cuisine AZ…)
// en lisant les données structurées schema.org/Recipe (JSON-LD) publiées par la page.
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MAX_BYTES = 3_000_000;

// Refuse les adresses locales ou internes (protection SSRF).
function safeUrl(raw: string): URL | null {
  let u: URL;
  try { u = new URL(raw); } catch { return null; }
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (u.username || u.password) return null;
  if (u.port && u.port !== "80" && u.port !== "443") return null;
  const h = u.hostname.toLowerCase();
  if (!h.includes(".") || h === "localhost" || /\.(local|internal|localhost|lan|home|corp)$/.test(h)) return null;
  if (/^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return null; // adresses IP littérales
  return u;
}

async function fetchPage(start: URL): Promise<string> {
  let url = start;
  for (let i = 0; i < 4; i++) {
    const r = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(10_000),
      headers: {
        "User-Agent": "Mozilla/5.0 (compatible; MenusEquilibres/1.0; recipe import)",
        "Accept": "text/html,application/xhtml+xml",
        "Accept-Language": "fr-FR,fr;q=0.9",
      },
    });
    if (r.status >= 300 && r.status < 400) {
      const next = r.headers.get("location");
      const u = next ? safeUrl(new URL(next, url).toString()) : null;
      if (!u) throw new Error("Redirection refusée.");
      url = u;
      continue;
    }
    if (!r.ok) throw new Error(`Le site a répondu ${r.status}.`);
    const reader = r.body!.getReader();
    const chunks: Uint8Array[] = [];
    let size = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.length;
      if (size > MAX_BYTES) { await reader.cancel(); break; }
      chunks.push(value);
    }
    const buf = new Uint8Array(size > MAX_BYTES ? MAX_BYTES : size);
    let o = 0;
    for (const c of chunks) { if (o + c.length > buf.length) break; buf.set(c, o); o += c.length; }
    return new TextDecoder().decode(buf.subarray(0, o));
  }
  throw new Error("Trop de redirections.");
}

const decode = (s: string) =>
  s.replace(/<[^>]*>/g, " ")
    .replace(/&#(\d+);/g, (_, n) => String.fromCodePoint(+n))
    .replace(/&#x([0-9a-f]+);/gi, (_, n) => String.fromCodePoint(parseInt(n, 16)))
    .replace(/&nbsp;/g, " ").replace(/&quot;/g, '"').replace(/&apos;|&#39;/g, "'")
    .replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&amp;/g, "&")
    .replace(/\s+/g, " ").trim();

function findRecipe(node: unknown, depth = 0): Record<string, unknown> | null {
  if (!node || typeof node !== "object" || depth > 6) return null;
  if (Array.isArray(node)) {
    for (const n of node) { const r = findRecipe(n, depth + 1); if (r) return r; }
    return null;
  }
  const o = node as Record<string, unknown>;
  const t = o["@type"];
  if (t === "Recipe" || (Array.isArray(t) && t.includes("Recipe"))) return o;
  for (const k of ["@graph", "mainEntity", "itemListElement", "item"]) {
    const r = findRecipe(o[k], depth + 1);
    if (r) return r;
  }
  return null;
}

const str = (v: unknown): string =>
  typeof v === "string" ? decode(v) : typeof v === "number" ? String(v)
  : Array.isArray(v) ? str(v[0]) : v && typeof v === "object" && "url" in (v as object) ? str((v as { url: unknown }).url) : "";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  let body: { url?: string };
  try { body = await req.json(); } catch { return json({ error: "Requête invalide." }, 400); }
  const url = safeUrl(String(body.url || "").trim().slice(0, 500));
  if (!url) return json({ error: "Adresse invalide : collez l’URL complète d’une page de recette (https://…)." }, 400);

  let html: string;
  try { html = await fetchPage(url); }
  catch (e) { return json({ error: "Impossible de lire la page. " + (e instanceof Error ? e.message : "") }, 502); }

  let recipe: Record<string, unknown> | null = null;
  for (const m of html.matchAll(/<script[^>]*type=["']?application\/ld\+json["']?[^>]*>([\s\S]*?)<\/script>/gi)) {
    try { recipe = findRecipe(JSON.parse(m[1].trim())); } catch { /* bloc JSON invalide */ }
    if (recipe) break;
  }
  if (!recipe) return json({ error: "Aucune recette structurée trouvée sur cette page. Saisissez-la à la main." }, 422);

  const ing = (Array.isArray(recipe.recipeIngredient) ? recipe.recipeIngredient : Array.isArray(recipe.ingredients) ? recipe.ingredients : [])
    .map((x: unknown) => str(x)).filter(Boolean).slice(0, 40);
  return json({
    name: str(recipe.name).slice(0, 120),
    yield: str(recipe.recipeYield),
    ingredients: ing,
    category: str(recipe.recipeCategory),
    image: str(recipe.image),
    url: url.toString(),
  });
});
