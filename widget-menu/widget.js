// Menu du jour et liste de courses du dernier menu sauvegardé dans l'appli de menus.
// data.json vient d'une tâche planifiée qui lit chaque matin ce menu (lecture seule).
const APP = "https://pintopierre2009.github.io/Menu_app/";
const M = Modifier, P = ColorProvider;
const K = { ground: P("#0A6376", "#083B45"), ink: P("#FFFFFF", "#FFFFFF"), soft: P("#C4DADE", "#B5C4C7"), muted: P("#C2D8DD", "#8BA3A8"), box: P("#084D5C", "#062E36"), line: P("#679EAA", "#66858C"), accent: P("#A6EEF5", "#9FEAF2"), onAccent: P("#083B45", "#083B45"), track: P("#347E8D", "#325C65") };
const SLOT = { pdj: ["Matin", 10], dej: ["Midi", 14], col: ["Goûter", 17], din: ["Soir", 24] };
const DAY = 86400000;
const PLATE = "M4 3L4 7C4 8.4 5.1 9.4 6.5 9.4C7.9 9.4 9 8.4 9 7L9 3M6.5 3L6.5 17M15.6 17L15.6 3C13.2 4.4 12 7.4 12 12L15.6 12";   // a fork and a knife
const dayAt = (year, month, day) => Date.UTC(year, month - 1, day) / DAY;
const FORMATS = new Map(), formatOf = (locale, options) => { const key = locale + JSON.stringify(options); if (!FORMATS.has(key)) FORMATS.set(key, new Intl.DateTimeFormat(locale, options)); return FORMATS.get(key); };
const dayOf = (when, zone) => {
  if (typeof when === "string" && /^\d{4}-\d{2}-\d{2}([T ][\d:.]+)?$/.test(when)) return dayAt(+when.slice(0, 4), +when.slice(5, 7), +when.slice(8, 10));
  if (typeof when === "number" && Math.abs(when) < 1e7) return when;
  const date = new Date(typeof when === "number" && when >= 1e9 && when < 4e9 ? when * 1000 : when ?? NaN), p = {};
  if (isNaN(date)) return NaN;
  for (const { type, value } of formatOf("en-US", { timeZone: zone, year: "numeric", month: "numeric", day: "numeric" }).formatToParts(date)) p[type] = +value;
  return dayAt(p.year, p.month, p.day);
};
const partsOf = day => { const d = new Date(day * DAY); return { year: d.getUTCFullYear(), month: d.getUTCMonth() + 1, n: d.getUTCDate(), weekday: d.getUTCDay() }; };
const sayDay = (day, locale, options = { weekday: "short", month: "short", day: "numeric" }) => formatOf(locale, { ...options, timeZone: "UTC" }).format(new Date(day * DAY));
const daysFrom = (first, n) => Array.from({ length: n }, (_, i) => first + i);
const weekOf = (day, firstWeekday = 0) => daysFrom(day - (partsOf(day).weekday - firstWeekday + 7) % 7, 7);
const hourOf = (now, zone) => +formatOf("en-GB", { timeZone: zone, hour: "numeric", hourCycle: "h23" }).format(new Date(now));
const edge = ctx => (ctx.width < 150 || ctx.height < 130 ? 16 : 20);
const say = (text, size, weight, color, m = M, more) => Text(String(text), m, { fontSize: size, fontWeight: weight, color, letterSpacing: 0, maxLines: 1, overflow: TextOverflow.Ellipsis, ...(more?.maxLines > 1 && size < 20 ? { lineHeight: size * 1.3 } : {}), ...more });
const label = (K, text, icon, m = M) => Row(m, { verticalAlignment: Alignment.CenterVertically, horizontalArrangement: Arrangement.spacedBy(6) }, icon ? Icon(icon, M.size(20), { tint: K.ink }) : null, say(text, 15, FontWeight.Normal, K.soft, M.weight(1, false)));
const disc = (icon, says, onClick, fill, ink, m = M, size = 40, enabled = true) => FilledIconButton(m.size(size), { onClick, enabled, colors: IconButtonDefaults.filledIconButtonColors({ containerColor: fill, contentColor: ink }) }, Icon(icon, M.size(20), { bold: true, contentDescription: says }));
const tick = (done, ring, fill, mark, says) => Box((done ? M.size(22).background(fill, CircleShape) : M.size(22).border(2, ring, CircleShape)).semantics({ contentDescription: says }), { contentAlignment: Alignment.Center }, done ? Icon("check", M.size(14), { tint: mark, bold: true }) : null);
const tag = (K, text, width, lit = true, size = 15) => Box(M.width(width).heightIn({ min: size > 13 ? 36 : 30 }).background(lit ? K.accent : K.box, RoundedCornerShape(10)).padding({ horizontal: 4 }), { contentAlignment: Alignment.Center }, say(text, size, FontWeight.Bold, lit ? K.onAccent : K.ink));
const fits = (room, pitch, ctx) => Math.max(1, Math.floor(room / (pitch * Math.min(ctx.fontScale, 1.2)) + (ctx.fontScale > 1 ? 0.15 : 0)));
const str = (v, n) => (typeof v === "string" ? v.trim().slice(0, n) : "");

// The data of the feed, checked at each level.
const clean = d => {
  if (!d || typeof d !== "object") return null;
  const meal = r => (r && typeof r === "object" && str(r.p, 120) ? { k: SLOT[r.k] ? r.k : "din", p: str(r.p, 120), x: str(r.x, 120) } : null);
  const jours = (Array.isArray(d.jours) ? d.jours : []).slice(0, 14).map(j => (Array.isArray(j) ? j.map(meal).filter(Boolean).slice(0, 4) : []));
  const seen = new Set(), courses = [];
  for (const c of Array.isArray(d.courses) ? d.courses : []) {
    const n = c && typeof c === "object" ? str(c.n, 80) : "";
    if (n && !seen.has(n.toLowerCase()) && courses.length < 90) { seen.add(n.toLowerCase()); courses.push({ n, q: str(c.q, 30) }); }
  }
  return { m: str(d.m, 60), debut: str(d.debut, 10), jours, courses, at: str(d.at, 30) };
};

widget = {
  initialState: { d: null, m: "", got: {} },
  refreshMinutes: 360,
  async load(ctx) {
    const d = clean(storage.get("data", null));
    if (!d) return;
    if (d.m !== ctx.state.m) { ctx.state.m = d.m; ctx.state.got = {}; }
    const names = new Set(d.courses.map(c => c.n));
    ctx.state.got = Object.fromEntries(Object.keys(ctx.state.got).filter(n => names.has(n)).map(n => [n, 1]));
    ctx.state.d = d;
  },
  actions: {
    toggle(ctx, a) { const g = { ...ctx.state.got }; if (g[a.n]) delete g[a.n]; else g[a.n] = 1; ctx.state.got = g; },
    reset(ctx) { ctx.state.got = {}; },
  },
  timeline(ctx) {
    const out = [], d = new Date(ctx.now);
    for (let i = 0; i < 3; i++) for (const h of [0, 10, 14, 17]) {
      const at = new Date(d.getFullYear(), d.getMonth(), d.getDate() + i, h).getTime() + 1000;
      if (at > ctx.now) out.push({ at, state: {} });
    }
    return out;
  },
  render(ctx) {
    const W = ctx.width, H = ctx.height, E = edge(ctx), d = ctx.state.d, got = ctx.state.got || {};
    const flat = H < 160, small = ctx.size === "small" && !flat, tall = ctx.size === "tall", large = ctx.size === "large" && !flat;
    const today = dayOf(ctx.now, ctx.timeZone), start = d ? dayOf(d.debut, "UTC") : NaN, idx = today - start;
    const jours = d ? d.jours : [], meals = idx >= 0 && idx < jours.length ? jours[idx] : [];
    const hour = hourOf(ctx.now, ctx.timeZone), next = meals.find(r => SLOT[r.k][1] > hour) ?? null;
    const courses = d ? d.courses : [], left = courses.filter(c => !got[c.n]).length, ticked = courses.length - left;
    const age = d && d.at ? Math.floor((ctx.now - Date.parse(d.at)) / DAY) : 0, old = age >= 2;
    // Head: the day of the menu, and the photo button.
    const when = !jours.length ? "Menus" : idx < 0 ? "Bientôt" : idx >= jours.length ? "Fini" : "Jour " + (idx + 1) + "/" + jours.length;
    const head = Row(M.fillMaxWidth().height(40), { verticalAlignment: Alignment.CenterVertically, horizontalArrangement: Arrangement.spacedBy(8) },
      W >= 160 ? label(K, when, W >= 200 && !flat ? "concierge" : null, M.weight(1)) : say(when, 13, FontWeight.Normal, K.soft, M.weight(1)),
      disc("camera", "Cuisiner avec ce que j’ai", openUrl(APP + "#photo"), K.accent, K.onAccent, M, 40));
    // Hero: the next meal of today.
    const slotWord = next ? ({ Soir: "Ce soir", Midi: "Ce midi" })[SLOT[next.k][0]] ?? SLOT[next.k][0] : "Aujourd’hui";
    const ageWord = "Il y a " + age + " j";
    const heroText = next ? next.p : !jours.length ? "Aucun menu" : meals.length ? "Bon appétit" : idx < 0 ? "Menu " + sayDay(start, ctx.locale, { weekday: "long" }) : "Menu fini";
    const hs = small || flat ? 17 : 20, heroLines = small && H < 180 ? 1 : 2, heroTop = !(small && H < 190);
    const hero = Column(M.fillMaxWidth().heightIn({ min: 36 }).clickable(openUrl(APP)), { verticalArrangement: Arrangement.spacedBy(4, Alignment.CenterVertically) },
      heroTop ? say(old ? ageWord : slotWord, 13, FontWeight.Normal, K.soft) : null,
      say(heroText, hs, FontWeight.Bold, K.ink, M, { maxLines: heroLines }));
    const heroH = (heroTop ? 21 : 0) + heroLines * Math.ceil(hs * 1.3);
    // With no menu for today: what to do, and the way to the app.
    const invite = !meals.length && !(idx < 0 && jours.length);
    const pill = (text, onClick, fill, ink, m = M, high = 40) => Button(m.height(high), { onClick, shape: CircleShape, colors: ButtonDefaults.buttonColors({ containerColor: fill, contentColor: ink }), contentPadding: PaddingValues({ horizontal: 14 }) }, say(text, 15, FontWeight.SemiBold));
    const inviteBlock = room => invite && room >= 150 ? Column(M.fillMaxWidth(), { verticalArrangement: Arrangement.spacedBy(12) },
      say("Sauvegardez un menu dans l’appli : il s’affiche ici.", 13, FontWeight.Normal, K.soft, M, { maxLines: 6 }),
      pill(W >= 300 ? "Ouvrir l’appli" : "Ouvrir", openUrl(APP), K.accent, K.onAccent, M.fillMaxWidth())) : null;
    // The other meals of the day.
    const others = meals.filter(r => r !== next);
    const mealRow = r => Row(M.fillMaxWidth().height(28).clickable(openUrl(APP)), { verticalAlignment: Alignment.CenterVertically, horizontalArrangement: Arrangement.spacedBy(8) },
      say(SLOT[r.k][0], 13, FontWeight.Normal, K.soft, M.width(52)), say(r.p, 13, FontWeight.SemiBold, K.ink, M.weight(1)));
    // The shopping list: a tag holds the quantity.
    const listW = ctx.size === "wide" || large ? W * 0.52 - 40 : W - 2 * E, narrow = listW < 170, tw = Math.round(64 * Math.min(ctx.fontScale, 1.3));
    const row = (c, k) => { const on = !!got[c.n]; return Row(M.fillMaxWidth().fillParentMaxHeight(1 / k).toggleable(on, action("toggle", { n: c.n })), { verticalAlignment: Alignment.CenterVertically, horizontalArrangement: Arrangement.spacedBy(narrow ? 8 : 10) },
      tick(on, K.soft, K.accent, K.onAccent, (on ? "Pris, " : "À prendre, ") + c.n),
      narrow ? null : tag(K, c.q || "–", tw, !on, 13),
      say(c.n, 13, FontWeight.Medium, on ? K.soft : K.ink, M.weight(1), { textDecoration: on ? TextDecoration.LineThrough : TextDecoration.None }),
      narrow && c.q && listW >= 130 ? say(c.q, 13, FontWeight.Normal, K.soft, M.widthIn({ max: 56 })) : null); };
    const resetRow = k => Row(M.fillMaxWidth().fillParentMaxHeight(1 / k).clickable(action("reset")), { verticalAlignment: Alignment.CenterVertically, horizontalArrangement: Arrangement.spacedBy(8) },
      Icon("arrowCounterClockwise", M.size(20), { tint: K.ink }), say("Tout décocher", 13, FontWeight.SemiBold, K.ink, M.weight(1)));
    const list = (m, room, boxed) => {
      if (!courses.length) return Column(boxed ? m.padding({ vertical: 4 }) : m.background(K.box, RoundedCornerShape(16)).padding(12), { verticalArrangement: Arrangement.Center, horizontalAlignment: Alignment.CenterHorizontally },
        room >= 90 ? Canvas(M.weight(1).fillMaxWidth(), { viewport: [20, 20] }, g => g.drawPath({ path: Path(PLATE), color: K.accent, style: Stroke({ width: 3, cap: StrokeCap.Round }) })) : null, room >= 90 ? Spacer(M.height(8)) : null,
        say(d && jours.length ? "Rien à acheter" : "Liste à venir", 13, FontWeight.Normal, K.soft, M, { textAlign: TextAlign.Center, maxLines: 3 }));
      const k = Math.min(courses.length + (ticked ? 1 : 0), fits(room, narrow ? 36 : 44, ctx));
      return LazyColumn(m, items(courses, { key: c => c.n }, c => row(c, k)), ticked ? item({ key: "reset" }, resetRow(k)) : null);
    };
    const shopHead = say(courses.length ? (left ? left + " à acheter" : "Tout est pris") : "Courses", 15, FontWeight.SemiBold, K.ink);
    const root = kids => Surface({ color: K.ground, contentColor: K.ink }, kids);
    if (flat) {
      return root(Row(M.fillMaxSize().padding({ horizontal: E, vertical: 12 }), { horizontalArrangement: Arrangement.spacedBy(12) },
        Column(M.weight(1).fillMaxHeight(), head, say(heroText, 15, FontWeight.Bold, K.ink, M.clickable(openUrl(APP)), { maxLines: 1 })),
        list(M.weight(1).fillMaxHeight(), H - 24)));
    }
    if (small) {
      return root(Column(M.fillMaxSize().padding({ horizontal: E, top: E - 4, bottom: 16 }), head, Spacer(M.height(4)), hero, Spacer(M.height(8)),
        list(M.weight(1).fillMaxWidth(), H - E - 40 - 4 - heroH - 8 - E + 8)));
    }
    if (tall) {
      const shown = others.slice(0, H >= 380 ? 3 : 1), inv = invite && H >= 480, invH = inv ? 12 + 4 * 17 + 12 + 40 : 0;
      return root(Column(M.fillMaxSize().padding({ horizontal: E, top: E - 4, bottom: 16 }), head, Spacer(M.height(4)), hero, Spacer(M.height(4)), shown.map(mealRow),
        inv ? [Spacer(M.height(12)), inviteBlock(200)] : null,
        Spacer(M.height(12)), shopHead, Spacer(M.height(4)),
        list(M.weight(1).fillMaxWidth(), H - E - 40 - 4 - heroH - 4 - shown.length * 28 - invH - 12 - 22 - 16)));
    }
    // wide and large: the day on the left, the list in a box on the right. Large adds the week on top.
    const week = large ? weekOf(today, 1) : [];
    const strip = Row(M.fillMaxWidth().height(48), { horizontalArrangement: Arrangement.spacedBy(6) }, week.map(day => {
      const i = day - start, has = i >= 0 && i < jours.length, now = day === today;
      return Column(M.weight(1).fillMaxHeight().background(now ? K.accent : has ? K.box : K.track, RoundedCornerShape(10)).semantics({ contentDescription: sayDay(day, ctx.locale, { weekday: "long" }) + (has ? ", menu prévu" : "") }), { verticalArrangement: Arrangement.spacedBy(4, Alignment.CenterVertically), horizontalAlignment: Alignment.CenterHorizontally },
        say(sayDay(day, ctx.locale, { weekday: "narrow" }), 13, FontWeight.Normal, now ? K.onAccent : K.ink),
        say(partsOf(day).n, 13, FontWeight.Bold, now ? K.onAccent : K.ink));
    }));
    const top = large ? 40 + 8 + 48 + 12 : 40 + 8;
    const leftW = Math.round(W * 0.48), roomMeals = H - 2 * E - top - heroH - 8;
    const shown = others.slice(0, Math.max(0, Math.floor(roomMeals / 28)));
    const body = Row(M.weight(1).fillMaxWidth(), { horizontalArrangement: Arrangement.spacedBy(12) },
      Column(M.width(leftW - E - 6).fillMaxHeight(), hero, Spacer(M.height(invite && roomMeals >= 150 ? 12 : 4)), invite ? inviteBlock(roomMeals) : shown.map(mealRow),
        large && invite && roomMeals >= 300 ? [Spacer(M.height(16)), Canvas(M.weight(1).fillMaxWidth(), { viewport: [20, 20] }, g => g.drawPath({ path: Path(PLATE), color: K.track, style: Stroke({ width: 6, cap: StrokeCap.Round }) }))] : null),
      Column(M.weight(1).fillMaxHeight().background(K.box, RoundedCornerShape(16)).padding({ start: 14, end: 10, top: 10, bottom: 4 }),
        shopHead, Spacer(M.height(4)), list(M.weight(1).fillMaxWidth(), H - top - 2 * E - 40, true)));
    return root(Column(M.fillMaxSize().padding({ start: E, end: 16, top: E - 4, bottom: 16 }),
      head, Spacer(M.height(8)), large ? [strip, Spacer(M.height(12))] : null, body));
  },
};
