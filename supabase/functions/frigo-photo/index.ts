// Propose des plats à partir d'une photo du contenu d'un frigo ou d'un placard.
// Claude analyse l'image et renvoie des recettes structurées, adaptées aux profils.
// Secret requis : ANTHROPIC_API_KEY (Supabase > Edge Functions > Secrets).
import Anthropic from "@anthropic-ai/sdk";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const MEDIA = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;
type Media = typeof MEDIA[number];
const CATS = ["volaille", "viande", "poisson", "oeuf", "legumes", "vegetal"];
const ALGS = ["gluten", "lactose", "oeuf", "poisson", "crustacé", "arachide", "fruits à coque", "amande", "soja", "sésame", "céleri", "moutarde", "mollusque", "lupin", "sulfites"];
const DIETS: Record<string, string> = {
  omni: "aucun régime particulier", pesc: "pescétarien (ni viande ni volaille)",
  vege: "végétarien (ni viande, ni volaille, ni poisson, ni fruits de mer)",
  vegan: "végétalien (aucun produit animal : ni œuf, ni produit laitier, ni miel)",
  enceinte: "femme enceinte",
};

const SCHEMA = {
  type: "object",
  additionalProperties: false,
  required: ["aliments_reperes", "plats", "remarque"],
  properties: {
    aliments_reperes: { type: "array", items: { type: "string" } },
    remarque: { type: "string" },
    plats: {
      type: "array",
      items: {
        type: "object",
        additionalProperties: false,
        required: ["nom", "categorie", "allergenes", "ingredients", "etapes", "duree_minutes"],
        properties: {
          nom: { type: "string" },
          categorie: { type: "string", enum: CATS },
          allergenes: { type: "array", items: { type: "string", enum: ALGS } },
          duree_minutes: { type: "integer" },
          etapes: { type: "array", items: { type: "string" } },
          ingredients: {
            type: "array",
            items: {
              type: "object",
              additionalProperties: false,
              required: ["nom", "quantite", "unite", "role", "disponible"],
              properties: {
                nom: { type: "string" },
                quantite: { type: "number" },
                unite: { type: "string", enum: ["g", "pce"] },
                role: { type: "string", enum: ["p", "f", "l", "x"] },
                disponible: { type: "boolean" },
              },
            },
          },
        },
      },
    },
  },
};

type Profil = { diet?: string; alg?: string[]; ex?: string; grossesse?: boolean };

function contraintes(profils: Profil[]): string {
  if (!profils.length) return "Aucune contrainte alimentaire particulière.";
  return profils.slice(0, 10).map((p, i) => {
    const bits = [`régime : ${DIETS[p.diet || "omni"] || "aucun régime particulier"}`];
    const alg = (p.alg || []).filter((a) => ALGS.includes(a));
    if (alg.length) bits.push(`allergies ou intolérances : ${alg.join(", ")}`);
    if (p.ex) bits.push(`n'aime pas ou évite : ${String(p.ex).slice(0, 200)}`);
    if (p.grossesse || p.diet === "enceinte") {
      bits.push("grossesse : rien de cru ou peu cuit (viande, poisson, œuf), ni charcuterie crue, poisson fumé, foie, fromage au lait cru ou à pâte molle, graines germées crues, gros poissons prédateurs, alcool");
    }
    return `- Convive ${i + 1} : ${bits.join(" ; ")}`;
  }).join("\n");
}

const SYSTEM = `Tu es un cuisinier et diététicien français. On te montre la photo d'un frigo, d'un placard ou d'un plan de travail.
1. Liste dans "aliments_reperes" les aliments que tu identifies avec une confiance raisonnable. N'invente pas d'aliments que tu ne vois pas.
2. Propose des plats complets et équilibrés (une source de protéines, un féculent, des légumes) qui utilisent en priorité ces aliments. Tu peux ajouter des produits de base courants (huile, sel, poivre, épices, ail, oignon) et, si nécessaire, quelques ingrédients à acheter.
3. Pour chaque ingrédient : quantité pour UNE personne adulte, en grammes ("g") ou en pièces ("pce") ; "role" = p (protéines), f (féculents), l (légumes), x (autres : matières grasses, condiments, sauces) ; "disponible" = true seulement si l'ingrédient est visible sur la photo ou fait partie des produits de base ci-dessus.
4. Chaque plat doit convenir à TOUS les convives listés : respecte strictement leurs régimes, allergies, aliments évités et les précautions de grossesse. Renseigne "allergenes" avec les allergènes réellement présents.
5. "categorie" décrit la protéine principale : volaille, viande, poisson (y compris fruits de mer), oeuf, legumes (légumineuses) ou vegetal (tofu, fromage, autres).
6. "etapes" : 3 à 6 étapes courtes et concrètes. Tout est rédigé en français.
7. Si la photo ne montre pas d'aliments, renvoie une liste "plats" vide et explique pourquoi dans "remarque". Sinon, "remarque" donne en une phrase un conseil utile (ex. aliment à consommer rapidement), ou reste vide.`;

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Méthode non autorisée." }, 405);
  if (!Deno.env.get("ANTHROPIC_API_KEY")) {
    return json({ error: "La clé ANTHROPIC_API_KEY n’est pas configurée dans les secrets Supabase." }, 500);
  }

  let body: { image?: string; media_type?: string; mode?: string; nombre?: number; profils?: Profil[] };
  try { body = await req.json(); } catch { return json({ error: "Requête invalide." }, 400); }
  const image = String(body.image || "");
  const media = MEDIA.includes(body.media_type as Media) ? body.media_type as Media : null;
  if (!image || !media || !/^[A-Za-z0-9+/=]+$/.test(image)) return json({ error: "Photo manquante ou format non pris en charge." }, 400);
  if (image.length > 7_000_000) return json({ error: "Photo trop lourde (5 Mo maximum)." }, 413);

  const menu = body.mode === "menu";
  const nombre = menu ? Math.min(Math.max(Number(body.nombre) || 4, 2), 8) : 3;
  const demande = menu
    ? `Propose ${nombre} plats différents et variés pour composer un menu sur plusieurs repas, en utilisant au mieux ce qui est sur la photo.`
    : "Propose 3 idées de plats différentes à cuisiner maintenant avec ce qui est sur la photo.";

  const client = new Anthropic();
  let response;
  try {
    response = await client.beta.messages.create({
      model: "claude-sonnet-5-5",
      max_tokens: 16000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{
        role: "user",
        content: [
          { type: "image", source: { type: "base64", media_type: media, data: image } },
          { type: "text", text: `${demande}\n\nConvives :\n${contraintes(Array.isArray(body.profils) ? body.profils : [])}` },
        ],
      }],
    });
  } catch (e: unknown) {
    if (e instanceof Anthropic.RateLimitError) return json({ error: "Service très sollicité : réessayez dans une minute." }, 429);
    if (e instanceof Anthropic.AuthenticationError) return json({ error: "La clé ANTHROPIC_API_KEY est invalide." }, 500);
    if (e instanceof Anthropic.BadRequestError) return json({ error: "La photo n’a pas pu être analysée." }, 400);
    if (e instanceof Anthropic.APIError) return json({ error: `Erreur du service d’analyse (${e.status}).` }, 502);
    return json({ error: "Impossible de joindre le service d’analyse." }, 502);
  }

  if (response.stop_reason === "refusal") return json({ error: "Cette photo n’a pas pu être analysée." }, 422);
  if (response.stop_reason === "max_tokens") return json({ error: "Réponse incomplète : réessayez avec moins de plats." }, 502);
  let text = "";
  for (const block of response.content) if (block.type === "text") text += block.text;
  try {
    return json(JSON.parse(text));
  } catch {
    return json({ error: "Réponse illisible du service d’analyse." }, 502);
  }
});
