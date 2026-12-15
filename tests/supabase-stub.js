// Remplace supabase-js pendant le test de fumée : un utilisateur connecté
// et une table « profils » en mémoire (avec les mêmes valeurs par défaut
// que le formulaire de profil), sans aucun appel réseau.
(function () {
  const rows = [];
  let seq = 0;
  function query(table) {
    let op = "select", payload = null, filter = null;
    const q = {
      select() { return q; },
      order() { return q; },
      insert(v) { op = "insert"; payload = v; return q; },
      update(v) { op = "update"; payload = v; return q; },
      delete() { op = "delete"; return q; },
      eq(k, v) { filter = [k, v]; return q; },
      then(resolve, reject) {
        const match = (r) => !filter || r[filter[0]] === filter[1];
        if (table !== "profils") return Promise.resolve({ data: null, error: { message: "table inconnue" } }).then(resolve, reject);
        if (op === "insert") for (const r of [].concat(payload)) rows.push({ id: "p" + ++seq, created_at: seq, diet: "omni", alg: [], ex: "", grossesse: false, ...r });
        if (op === "update") rows.filter(match).forEach((r) => Object.assign(r, payload));
        if (op === "delete") for (let i = rows.length - 1; i >= 0; i--) if (match(rows[i])) rows.splice(i, 1);
        return Promise.resolve({ data: op === "select" ? rows.map((r) => ({ ...r })) : null, error: null }).then(resolve, reject);
      },
    };
    return q;
  }
  const session = { user: { id: "u-test", email: "test@example.com" } };
  window.supabase = {
    createClient() {
      return {
        from: query,
        auth: {
          getSession: async () => ({ data: { session } }),
          onAuthStateChange() { return { data: { subscription: { unsubscribe() {} } } }; },
          signOut: async () => ({ error: null }),
        },
      };
    },
  };
})();
