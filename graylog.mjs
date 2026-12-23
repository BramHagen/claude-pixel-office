// Graylog op de tv in de zithoek: haalt één dashboard op en maakt er simpele cijfers en grafieken van.
// Instellen in data/graylog.json (staat niet in git): { "dashboard": "https://…/dashboards/<id>", "token": "…" }
// Het token blijft in deze server; de pagina krijgt alleen de uitkomsten. Alleen lezen en zoeken.
import fs from 'node:fs';

const EVERY = 60 * 1000;

// Wanneer een cijfer op de tv rood knippert, op titel van de widget. v = het cijfer, get('titel') = dat van een andere widget (titels in kleine letters).
// Een widget die hier niet staat (zoals Call Requests) geeft nooit alarm.
const ALARMS = {
  'calls': (v) => v === 0,
  'calls missed': (v, get) => v > get('calls') / 2,
  'transcripts': (v) => v === 0,
  'errors': (v) => v > 50,
  'graylog messages': (v) => v === 0,
};
const titleKey = (w) => w.title.trim().toLowerCase();
function markAlarms(widgets) {
  const nums = new Map(widgets.filter((w) => w.kind === 'number' && Number.isFinite(w.v)).map((w) => [titleKey(w), w.v]));
  // een ontbrekend cijfer is geen 0: get() geeft dan NaN en elke vergelijking daarmee is onwaar
  for (const w of widgets) if (w.kind === 'number' && Number.isFinite(w.v) && Object.hasOwn(ALARMS, titleKey(w))) w.alarm = ALARMS[titleKey(w)](w.v, (t) => nums.get(t) ?? NaN);
}

export function graylogTv(configFile) {
  const cache = { at: 0, loading: false, key: '', data: null, error: null };

  function config() {
    let c;
    try { c = JSON.parse(fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return { error: e.code === 'ENOENT' ? 'setup' : 'data/graylog.json is geen geldige JSON' }; }
    if (!c.token || !c.dashboard) return { error: 'setup' };
    let u; try { u = new URL(c.dashboard); } catch { return { error: 'dashboard moet de volledige link zijn' }; }
    const id = (u.pathname.match(/\/dashboards\/([\w-]+)/) || [])[1];
    if (!id) return { error: 'geen dashboard-id in de link' };
    if (u.protocol !== 'https:' && !['localhost', '127.0.0.1'].includes(u.hostname)) return { error: 'de link moet met https beginnen' };
    const base = u.origin + u.pathname.slice(0, u.pathname.indexOf('/dashboards/'));
    return { id, base, token: String(c.token), url: `${base}/dashboards/${id}` };
  }

  async function call(c, path, body) {
    let res;
    try {
      res = await fetch(`${c.base}/api/${path}`, {
        method: body ? 'POST' : 'GET', redirect: 'error', signal: AbortSignal.timeout(30000), body: body && JSON.stringify(body),
        headers: { accept: 'application/json', 'content-type': 'application/json', 'x-requested-by': 'pixelkantoor', authorization: 'Basic ' + Buffer.from(c.token + ':token').toString('base64') },
      });
    } catch { throw new Error('Graylog niet bereikbaar (vpn aan?)'); }
    if (res.status === 401) throw new Error('Graylog weigert het token');
    if (res.status === 403) throw new Error('geen rechten op dit dashboard');
    if (res.status === 404) throw new Error('dashboard niet gevonden');
    if (!res.ok) throw new Error(`Graylog gaf fout ${res.status}`);
    try { return await res.json(); } catch { throw new Error('onverwacht antwoord van Graylog'); }
  }

  async function load(c) {
    const view = await call(c, `views/${c.id}`);
    const search = await call(c, `views/search/${view.search_id}`);
    const job = await call(c, 'views/search/sync?timeout=25000', { id: search.id, queries: search.queries, parameters: search.parameters || [] });
    const order = (search.queries || []).map((q) => q.id);
    const pages = Object.entries(view.state || {}).sort((a, b) => order.indexOf(a[0]) - order.indexOf(b[0])).map(([qid, st]) => {
      const found = job.results?.[qid]?.search_types || {};
      const names = Object.fromEntries((search.queries.find((q) => q.id === qid)?.search_types || []).map((t) => [t.id, t.name]));
      const widgets = (st.widgets || []).map((w) => {
        const ids = (st.widget_mapping?.[w.id] || []).filter((id) => names[id] !== 'trend');
        const p = st.positions?.[w.id] || {}, num = (v, d) => (Number.isFinite(Number(v)) ? Number(v) : d);
        const col = num(p.col, 1);
        return { title: st.titles?.widget?.[w.id] || '', col, row: num(p.row, 1), w: Math.min(num(p.width, 12), 13 - col), h: num(p.height, 2), ...shape(w, ids.map((id) => found[id]).find(Boolean)) };
      }).filter((w) => w.kind !== 'skip');
      return { title: st.titles?.tab?.title || '', widgets };
    }).filter((p) => p.widgets.length);
    markAlarms(pages.flatMap((p) => p.widgets));
    return { title: view.title || 'Graylog', url: c.url, pages };
  }

  return function status() {
    const c = config();
    if (c.error) return { ok: false, setup: c.error === 'setup', error: c.error };
    const key = c.url + '\n' + c.token;
    if (key !== cache.key) Object.assign(cache, { key, at: 0, data: null, error: null, loading: false });
    if (!cache.loading && Date.now() - cache.at > EVERY) {
      cache.loading = true;
      load(c).then((data) => { if (cache.key === key) { cache.data = { ...data, at: Date.now() }; cache.error = null; } },
        (e) => { if (cache.key === key) cache.error = e.message; })
        .finally(() => { if (cache.key === key) { cache.loading = false; cache.at = Date.now(); } });
    }
    return { ok: !!cache.data, error: cache.error, loading: !cache.data && !cache.error, ...cache.data };
  };
}

// Van widget + zoekresultaat naar iets dat op de tv te tekenen is.
function shape(w, r) {
  const cfg = w.config || {};
  if (w.type === 'text' || w.type === 'markdown') return { kind: 'skip' };
  if (!r) return { kind: 'none' };
  if (r.type === 'messages' || Array.isArray(r.messages)) {
    return { kind: 'list', rows: (r.messages || []).slice(0, 12).map((m) => ({ t: m.message?.timestamp, text: String(m.message?.message ?? '').slice(0, 160) })) };
  }
  if (!Array.isArray(r.rows)) return { kind: 'none' };
  const names = Object.fromEntries((cfg.series || []).map((s) => [s.function, s.config?.name || s.function]));
  const leafs = r.rows.filter((x) => x.source === 'leaf');
  const pivots = cfg.row_pivots || [];
  const val = (row) => row.values.filter((v) => v.source !== 'row-inner' && Number.isFinite(v.value));
  const label = (key) => { const fn = key.at(-1), cols = key.slice(0, -1).join(' · '); return cols && (cfg.series || []).length < 2 ? cols : [cols, names[fn] || fn].filter(Boolean).join(' · '); };
  if (!pivots.length) {
    const vals = (leafs[0] || r.rows[0])?.values.filter((v) => typeof v.value === 'number') || [];
    if (vals.length > 1) return { kind: 'bars', rows: vals.slice(0, 12).map((v) => ({ label: label(v.key), v: v.value })) };
    return { kind: 'number', v: vals[0]?.value ?? null };
  }
  if (pivots[0].type === 'time') {
    const series = new Map();
    const split = leafs.some((row) => val(row).some((v) => v.source === 'col-leaf')); // uitgesplitst: het totaal per rij niet ook nog tekenen
    for (const row of leafs) for (const v of val(row)) {
      if (split && v.source !== 'col-leaf') continue;
      const k = label(v.key); if (!series.has(k)) series.set(k, []);
      series.get(k).push([Date.parse(row.key[0]), v.value]);
    }
    const list = [...series].map(([name, points]) => ({ name, points, sum: points.reduce((s, p) => s + p[1], 0) })).sort((a, b) => b.sum - a.sum).slice(0, 6);
    return { kind: 'time', bars: cfg.visualization === 'bar', series: list.map(({ name, points }) => ({ name, points })) };
  }
  return { kind: 'bars', rows: leafs.slice(0, 12).map((row) => {
    const vs = val(row), own = vs.filter((v) => v.source === 'row-leaf');
    return { label: row.key.join(' · '), v: own.length ? own[0].value : vs.reduce((s, v) => s + v.value, 0) };
  }) };
}
