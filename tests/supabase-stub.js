// Remplace supabase-js pendant le test de fumée : un utilisateur connecté
// et des tables « profils », « recettes », « menus » et « favoris » en mémoire (avec les
// mêmes valeurs par défaut que la base), sans aucun appel réseau.
(function () {
  const session = { user: { id: "u-test", email: "test@example.com" } };
  const tables = { profils: [], recettes: [], menus: [], favoris: [] };
  const defaults = {
    profils: () => ({ diet: "omni", alg: [], ex: "", grossesse: false }),
    recettes: () => ({ alg: [], ing: [], source_url: null }),
    menus: () => ({ created_by: session.user.email, people: [], shop: [] }),
    favoris: () => ({}),
  };
  // Exposées au test de fumée pour vérifier ce qui est enregistré.
  window.__stubTables = tables;
  let seq = 0;
  function query(table) {
    let op = "select", payload = null, filter = null, single = false, desc = false;
    const q = {
      select() { return q; },
      order(_col, opts) { desc = !!(opts && opts.ascending === false); return q; },
      single() { single = true; return q; },
      insert(v) { op = "insert"; payload = v; return q; },
      update(v) { op = "update"; payload = v; return q; },
      delete() { op = "delete"; return q; },
      eq(k, v) { filter = [k, v]; return q; },
      then(resolve, reject) {
        const rows = tables[table];
        if (!rows) return Promise.resolve({ data: null, error: { message: "table inconnue" } }).then(resolve, reject);
        const match = (r) => !filter || r[filter[0]] === filter[1];
        let touched = [];
        // Clé primaire (user_id, plat) des favoris : pas de doublon.
        if (op === "insert" && table === "favoris" && [].concat(payload).some((r) => rows.some((x) => x.plat === r.plat)))
          return Promise.resolve({ data: null, error: { message: "duplicate key value violates unique constraint", code: "23505" } }).then(resolve, reject);
        // Mêmes limites que la base pour les menus (1 à 7 jours, 28 repas au plus).
        if (op === "insert" && table === "menus" && [].concat(payload).some((r) => r.days < 1 || r.days > 7 || r.meals.length > 28))
          return Promise.resolve({ data: null, error: { message: "violates check constraint" } }).then(resolve, reject);
        if (op === "insert") {
          for (const r of [].concat(payload)) {
            seq++;
            const row = { id: table[0] + seq, user_id: session.user.id, created_at: new Date(Date.UTC(2026, 0, 1, 0, 0, seq)).toISOString(), ...defaults[table](), ...r };
            rows.push(row);
            touched.push(row);
          }
        }
        if (op === "update") { touched = rows.filter(match); touched.forEach((r) => Object.assign(r, payload)); }
        if (op === "delete") for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i])) rows.splice(i, 1);
        let data = op === "select" ? rows.filter(match) : op === "delete" ? null : touched;
        if (data) {
          data = data.map((r) => structuredClone(r));
          if (op === "select") data.sort((a, b) => (a.created_at < b.created_at ? -1 : 1) * (desc ? -1 : 1));
          if (single) data = data[0] || null;
        }
        return Promise.resolve({ data, error: null }).then(resolve, reject);
      },
    };
    return q;
  }
  window.supabase = {
    createClient() {
      return {
        from: query,
        auth: {
          getSession: async () => ({ data: { session } }),
          onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
          signOut: async () => ({ error: null }),
        },
        functions: { invoke: async () => ({ data: null, error: { message: "indisponible pendant le test" } }) },
      };
    },
  };
})();
