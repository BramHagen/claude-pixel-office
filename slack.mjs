// Slack: van wie heb je een direct bericht dat je nog niet las? De duif op de vensterbank brengt ze (3d/office.js).
// Instellen in data/slack.json (staat niet in git): { "token": "xoxp-…" }, stappen in README.md.
// Alleen lezen, met twee rechten: im:read (je chats en hoeveel er ongelezen is) en users:read (namen).
// Slack stuurt bij een chat ook de tekst van het laatste bericht mee. Die gooien we meteen weg: we bewaren alleen
// wie, hoeveel en wanneer. Het token blijft in deze server.
import fs from 'node:fs';

const API = 'https://slack.com/api/';
const SEC = 1000, MIN = 60 * SEC;
const EVERY = MIN;             // één ronde per minuut
const LIST_EVERY = 2 * MIN;    // zo vaak kijken we of er een nieuwe chat bij is
const NAME_EVERY = 24 * 60 * MIN;
const PER_ROUND = 40;          // Slack staat 50 vragen per minuut toe, en elke chat is één vraag
const HOT = 25;                // daarvan voor ongelezen en pas nog gebruikte chats; de rest komt om de beurt
const PARALLEL = 4;

const TOKEN_ERRORS = ['invalid_auth', 'not_authed', 'token_revoked', 'token_expired', 'account_inactive'];
class SlackError extends Error {
  constructor(text, { code = '', wait = 0, token = false } = {}) { super(text); Object.assign(this, { code, wait, token }); }
}

export function slackUnread(configFile, { request = (...a) => fetch(...a), now = Date.now } = {}) {
  const fresh = (token) => ({ token, next: 0, loading: null, error: null, me: null, listAt: 0, dms: new Map(), names: new Map() });
  let st = fresh('');

  function config() {
    let c;
    try { c = JSON.parse(fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/, '')); } catch (e) { return { error: e.code === 'ENOENT' ? 'setup' : 'data/slack.json is geen geldige JSON' }; }
    const token = String(c?.token || '').trim();
    if (!token) return { error: 'setup' };
    if (!/^(xoxe\.)?xoxp-[\w-]+$/.test(token)) return { error: 'gebruik het User OAuth Token, dat begint met xoxp-' }; // een bot ziet jouw berichten niet
    return { token };
  }

  async function call(s, method, params = {}) {
    let res, data;
    try {
      res = await request(API + method, { method: 'POST', redirect: 'error', signal: AbortSignal.timeout(15 * SEC),
        headers: { authorization: `Bearer ${s.token}`, 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams(params).toString() });
    } catch { throw new SlackError('Slack is niet bereikbaar'); }
    if (res.status === 429) throw new SlackError('Slack vraagt om even te wachten', { wait: (Number(res.headers.get('retry-after')) || 60) * SEC });
    if (!res.ok) throw new SlackError(`Slack gaf fout ${res.status}`);
    try { data = await res.json(); } catch { throw new SlackError('onverwacht antwoord van Slack'); }
    if (data.ok) return data;
    const code = String(data.error || '');
    if (TOKEN_ERRORS.includes(code)) throw new SlackError('Slack weigert het token', { token: true });
    if (code === 'missing_scope') throw new SlackError('het token mist een recht (nodig: im:read en users:read)');
    throw new SlackError(`Slack gaf een fout (${code || 'onbekend'})`, { code: code || 'onbekend' });
  }

  async function listChats(s) {
    const seen = new Set();
    let cursor = '';
    for (let page = 0; page < 10; page++) {
      const r = await call(s, 'users.conversations', { types: 'im', limit: '200', ...(cursor && { cursor }) });
      for (const c of r.channels || []) {
        if (c.is_user_deleted || !c.user || c.user === s.me.id) continue; // ex-collega's en notities aan jezelf
        seen.add(c.id);
        if (!s.dms.has(c.id)) s.dms.set(c.id, { id: c.id, user: c.user, count: 0, at: 0, checkedAt: 0, known: false });
      }
      cursor = r.response_metadata?.next_cursor || '';
      if (!cursor) break;
    }
    if (!cursor) for (const id of s.dms.keys()) if (!seen.has(id)) s.dms.delete(id);
    s.listAt = now();
  }

  // Wie is er deze ronde aan de beurt? Eerst ongelezen en recente chats, dan wie het langst niet bekeken is.
  function turn(s) {
    const all = [...s.dms.values()], oldest = (a, b) => a.checkedAt - b.checkedAt;
    const recent = new Set(all.filter((d) => d.at).sort((a, b) => b.at - a.at).slice(0, HOT));
    const hot = all.filter((d) => d.count || recent.has(d)).sort((a, b) => !!b.count - !!a.count || oldest(a, b)).slice(0, HOT);
    const taken = new Set(hot);
    return [...hot, ...all.filter((d) => !taken.has(d)).sort(oldest).slice(0, PER_ROUND - hot.length)];
  }

  async function checkChat(s, d) {
    let c;
    try { c = (await call(s, 'conversations.info', { channel: d.id })).channel || {}; } catch (e) {
      if (!e.code) throw e; // token, limiet of verbinding: dan heeft de rest ook geen zin
      d.checkedAt = now(); d.count = 0; return; // alleen deze chat doet het niet
    }
    const n = [c.unread_count_display, c.unread_count].find(Number.isFinite);
    d.known = n !== undefined;
    d.count = Math.max(0, n || 0);
    d.at = Math.round(Number(c.latest?.ts) * SEC) || d.at;
    d.checkedAt = now();
  }

  async function nameOf(s, user) {
    const old = s.names.get(user);
    if (old && now() - old.checkedAt < NAME_EVERY) return;
    try {
      const u = (await call(s, 'users.info', { user })).user || {}, p = u.profile || {};
      s.names.set(user, { name: p.display_name || p.real_name || u.real_name || u.name || '', bot: !!u.is_bot, checkedAt: now() });
    } catch (e) { if (!e.code) throw e; s.names.set(user, { name: '', bot: false, checkedAt: now() }); }
  }

  async function eachOf(list, fn) { // een paar tegelijk; stopt bij de eerste echte fout
    let i = 0, stop = null;
    await Promise.all(Array.from({ length: PARALLEL }, async () => { while (i < list.length && !stop) try { await fn(list[i++]); } catch (e) { stop = e; } }));
    if (stop) throw stop;
  }

  async function round(s) {
    if (!s.me) { const a = await call(s, 'auth.test'); s.me = { id: a.user_id, team: a.team_id }; }
    if (now() - s.listAt >= LIST_EVERY) await listChats(s);
    await eachOf(turn(s), (d) => checkChat(s, d));
    const checked = [...s.dms.values()].filter((d) => d.checkedAt);
    // liever een melding dan een duif die nooit komt
    if (checked.length && !checked.some((d) => d.known)) throw new SlackError('Slack geeft geen aantal ongelezen berichten door');
    await eachOf([...new Set(checked.filter((d) => d.count).map((d) => d.user))], (u) => nameOf(s, u));
  }

  function run(s) {
    s.loading = round(s).then(() => { s.error = null; s.next = now() + EVERY; }, (e) => {
      s.error = e instanceof SlackError ? e.message : 'er ging iets mis bij het lezen van Slack';
      s.next = now() + Math.max(EVERY, e.wait || 0);
      if (e.token) { s.me = null; s.listAt = 0; s.dms.clear(); } // geen oude berichten laten staan die je niet meer kunt nakijken
    }).finally(() => { s.loading = null; });
  }

  // Loopt alleen zolang de pagina erom vraagt.
  function status() {
    const c = config();
    if (c.error) { st = fresh(''); return { ok: false, setup: c.error === 'setup', error: c.error === 'setup' ? null : c.error, unread: [] }; }
    if (c.token !== st.token) st = fresh(c.token);
    if (!st.loading && now() >= st.next) run(st);
    const all = [...st.dms.values()], checked = all.filter((d) => d.checkedAt).length;
    const unread = all.filter((d) => d.count).sort((a, b) => b.at - a.at).map((d) => ({
      id: d.id, name: st.names.get(d.user)?.name || '', bot: !!st.names.get(d.user)?.bot, count: d.count, at: d.at || null,
      url: `https://app.slack.com/client/${encodeURIComponent(st.me?.team || '')}/${encodeURIComponent(d.id)}`,
    }));
    return { ok: checked > 0 || (!!st.listAt && !all.length), error: st.error, unread, checked, total: all.length };
  }
  return Object.assign(status, { idle: () => st.loading }); // idle: voor de tests, wacht tot de ronde klaar is
}
