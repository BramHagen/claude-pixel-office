// CodeRabbit op het PR-bord: wanneer is er weer een review vrij, en wie is er dan aan de beurt?
// CodeRabbit heeft geen API die zegt wanneer je volgende review vrij is. Het staat wel in zijn eigen berichten
// op je PR's ("wait 26 minutes for your next included review", "1 included review remains"), dus die lezen we.
// Starten doen we met een opmerking '@coderabbitai review'. Nooit met het vinkje 'Run on-demand review' of
// '--use-credits': die kosten geld, de opmerking gebruikt alleen je inbegrepen reviews.
import fs from 'node:fs';

const MIN = 60 * 1000, HOUR = 60 * MIN;
const MARGIN = MIN;                 // CodeRabbit rondt de wachttijd af; iets later vragen scheelt een weigering
const ANSWER = 10 * MIN;            // zo lang mag CodeRabbit over een antwoord doen
const PAUSE = MIN;                  // minstens zoveel tijd tussen twee pogingen
const MAX_ASKS = 4;                 // vaker vragen we het niet vanzelf voor dezelfde commit
const FRESH = 3 * 24 * HOUR;        // een weigering van langer geleden starten we niet meer vanzelf
export const COMMAND = '@coderabbitai review';

// ---------- lezen wat CodeRabbit schreef ----------
const ts = (x) => Date.parse(x) || 0;
const isRabbit = (a) => /^coderabbitai(\[bot\])?$/i.test(a?.login || '') && (a.__typename === 'Bot' || /\[bot\]$/i.test(a.login));
// alleen het commando zelf, op één regel; een antwoord in een draad dat hem noemt telt niet mee
export const isAsk = (body) => /^\s*@coderabbitai\s+(full\s+)?review\b[^\n]*\s*$/i.test(String(body || ''));

const UNIT = { d: 24 * HOUR, h: HOUR, m: MIN, s: 1000 };
export function waitMs(text) { // "wait 26 minutes for …", "wait **14 minutes and 35 seconds** before …"
  for (const [, part] of String(text || '').matchAll(/\b(?:wait|available in)\b([^.\n]{1,90})/gi)) {
    let sum = 0, hit = false;
    for (const [, n, u] of part.matchAll(/\b(\d+|an?)\s*(day|hour|min|sec)/gi)) { hit = true; sum += (/^\d/.test(n) ? Number(n) : 1) * UNIT[u[0].toLowerCase()]; }
    if (hit) return sum;
  }
  return null;
}
const rateOf = (text) => Number((String(text).match(/allowance at (\d+) reviews? per hour/i) || [])[1]) || null;
function limitOf(body) {
  const from = body.search(/auto-generated comment: rate limited by coderabbit|##\s*Review limit reached/i);
  if (from < 0) return null;
  const rest = body.slice(from), end = rest.search(/end of auto-generated comment: rate limited/i);
  const part = end > 0 ? rest.slice(0, end) : rest;
  return { wait: waitMs(part), rate: rateOf(part), head: (part.match(/"headCommitId":"([0-9a-f]{7,40})"/) || [])[1] || null };
}

// Het antwoord van de graphql-vraag (COMMENTS_Q in server.mjs) → losse feiten, of null als CodeRabbit hier niet meedoet.
export function parseRabbit(data) {
  const pr = data.repository.pullRequest, commit = pr.commits.nodes[0]?.commit;
  const urls = new Set(), comments = [...(pr.firstComments?.nodes || []), ...pr.comments.nodes].filter((x) => !urls.has(x.url) && urls.add(x.url));
  const shape = (x) => ({ at: ts(x.lastEditedAt) || ts(x.createdAt), body: String(x.body || '') });
  const own = comments.filter((x) => isRabbit(x.author)).map(shape);
  const inThreads = pr.reviewThreads.nodes.flatMap((t) => t.comments.nodes).filter((x) => isRabbit(x.author)).map(shape);
  const reviews = pr.reviews.nodes.filter((r) => isRabbit(r.author)).map((r) => ({ at: ts(r.submittedAt), body: String(r.body || ''), oid: r.commit?.oid }));
  const ctx = (commit?.statusCheckRollup?.contexts?.nodes || []).find((x) => /^coderabbit/i.test(x.name || x.context || ''));
  if (!own.length && !reviews.length && !ctx) return null;

  const check = ctx && { // de titel zegt genoeg ('Review rate limited'); de samenvatting kan van alles noemen
    running: ctx.context ? /PENDING|EXPECTED/i.test(ctx.state || '') : ctx.status !== 'COMPLETED',
    ok: /SUCCESS/i.test(ctx.conclusion || ctx.state || ''),
    text: ctx.title || ctx.description || ctx.summary || '',
    at: ts(ctx.completedAt) || ts(ctx.startedAt) || ts(ctx.createdAt),
  };
  // wat we weten over je tegoed: 'limit' = op, met een tijd; 'left' = nog zoveel over na deze review
  const signals = [];
  for (const x of own) { const l = limitOf(x.body); if (l) signals.push({ kind: 'limit', at: x.at, freeAt: l.wait == null ? null : x.at + l.wait, rate: l.rate, head: l.head }); }
  for (const x of [...reviews, ...own]) {
    const m = x.body.match(/(\d+) included reviews? remains?\b/i);
    if (m) signals.push({ kind: 'left', at: x.at, n: Number(m[1]), rate: rateOf(x.body) });
  }
  // zijn antwoord op het commando ('Action performed' of 'Action not completed: Review rate limited')
  let done = 0, replyAt = 0;
  for (const x of own) {
    if (!/review command invocation|<summary>[^<]*Action (?:performed|not completed)/i.test(x.body)) continue;
    replyAt = Math.max(replyAt, x.at);
    if (/rate limited/i.test(x.body)) {
      const known = signals.filter((s) => s.kind === 'limit' && s.freeAt > x.at).sort((a, b) => b.at - a.at)[0];
      signals.push({ kind: 'limit', at: x.at, freeAt: known?.freeAt || null, rate: known?.rate || null, head: null });
    } else if (/review (?:finished|completed)/i.test(x.body)) done = Math.max(done, x.at);
  }
  // aparte limiet op berichten aan CodeRabbit (50 per uur, ook je antwoorden in draden tellen mee)
  let chatUntil = 0, chatAt = 0;
  for (const x of [...own, ...inThreads]) {
    if (!/exceeded the limit for the number of chat messages/i.test(x.body)) continue;
    const m = x.body.match(/after \**(\d{4}-\d\d-\d\d)[ T](\d\d:\d\d:\d\d) UTC/i);
    chatUntil = Math.max(chatUntil, m ? ts(`${m[1]}T${m[2]}Z`) : x.at + (waitMs(x.body) || HOUR));
    chatAt = Math.max(chatAt, x.at);
  }
  signals.sort((a, b) => b.at - a.at);
  return {
    head: pr.headRefOid || '', headAt: ts(commit?.committedDate), check, signals, done, replyAt, chatUntil, chatAt,
    askedAt: Math.max(0, ...comments.filter((x) => !isRabbit(x.author) && isAsk(x.body)).map((x) => ts(x.createdAt))),
    reviews: reviews.map(({ at, oid }) => ({ at, oid })),
    skipped: own.some((x) => /auto-generated comment: skip review by coderabbit/i.test(x.body)),
  };
}

const lastLimit = (f) => f.signals.find((s) => s.kind === 'limit');
// reviewing | asked | reviewed | limited | skipped | behind (nieuwe commits zonder review)
export function stateOf(f, now) {
  const c = f.check, lim = lastLimit(f);
  if (c?.running && now - c.at < HOUR) return 'reviewing';
  const answered = Math.max(f.replyAt, f.chatAt, lim?.at || 0, c?.at || 0, ...f.reviews.map((r) => r.at));
  if (f.askedAt > answered && now - f.askedAt < ANSWER) return 'asked';
  if (f.reviews.some((r) => r.oid && r.oid === f.head)) return 'reviewed';
  if (/rate.?limit|limit reached/i.test(c?.text || '')) return 'limited';
  if (c && !c.running && c.ok && !/skip|pause|fail|cancel|disabled/i.test(c.text)) return 'reviewed';
  if (lim && (lim.head ? lim.head === f.head : lim.at >= f.headAt)) return 'limited';
  if (!c && f.done && f.done >= f.headAt) return 'reviewed';
  return f.skipped ? 'skipped' : 'behind';
}

// Het tegoed van één eigenaar (organisatie): de limiet geldt per persoon, over al je PR's daar samen.
export function accountOf(facts, now) {
  const all = facts.flatMap((f) => f.signals).sort((a, b) => b.at - a.at), sig = all[0];
  const base = { rate: all.find((s) => s.rate)?.rate || null, chatUntil: Math.max(0, ...facts.map((f) => f.chatUntil)), signalAt: sig?.at || 0 };
  const inflight = facts.filter((f) => ['reviewing', 'asked'].includes(stateOf(f, now)) && Math.max(f.askedAt, f.check?.running ? f.check.at : 0) > (sig?.at || 0)).length;
  if (!sig) return { ...base, state: inflight ? 'busy' : 'unknown', left: null, freeAt: null, estimated: false };
  const free = (n) => (n - inflight > 0 ? { ...base, state: 'free', left: n - inflight, freeAt: null, estimated: false } : { ...base, state: 'busy', left: 0, freeAt: null, estimated: false });
  const wait = (freeAt, estimated) => (now < freeAt + MARGIN ? { ...base, state: 'wait', left: 0, freeAt, estimated } : free(1));
  if (sig.kind === 'limit' && sig.freeAt) return wait(sig.freeAt, false);
  if (sig.kind === 'left' && sig.n > 0) return free(sig.n);
  // op, zonder tijd erbij: een review komt terug als de oudste van het afgelopen uur een uur oud is
  const window = facts.flatMap((f) => f.reviews.map((r) => r.at)).filter((t) => t > sig.at - HOUR && t <= sig.at).sort((a, b) => a - b);
  return wait(window.length ? window[0] + HOUR : sig.at + (sig.kind === 'limit' ? 15 * MIN : HOUR / (base.rate || 1)), true);
}

// ---------- wachtrij en automatisch starten ----------
// list(): je open PR's [{url, owner, repo, number, title, draft, facts}], facts undefined = nog niet opgehaald
// refresh(url, maxAge): verse feiten (promise, gooit bij een fout) · post(url): plaatst de opmerking (promise)
export function codeRabbit({ file, list: openPrs, refresh, post, now = Date.now }) {
  let st = { auto: false, queue: [], skip: [], asks: {}, told: {}, events: [], seq: 0 };
  try { st = { ...st, ...JSON.parse(fs.readFileSync(file, 'utf8')) }; } catch {}
  const save = () => { try { fs.writeFileSync(file, JSON.stringify(st, null, 1)); } catch {} };
  let firing = null, lastTry = 0;
  // Net gevraagd, maar de stand van GitHub is nog van daarvoor: tel onze eigen vraag alvast mee, anders lijkt
  // dezelfde review nog vrij. (5 s speling: de klok van GitHub en die van jou lopen niet precies gelijk.)
  const own = (p, facts) => { const a = st.asks[p.url]; return a?.pending && facts ? { ...facts, askedAt: Math.max(facts.askedAt, a.at - 5000) } : facts; };
  const list = () => openPrs()?.map((p) => ({ ...p, facts: own(p, p.facts) }));

  function event(kind, pr, text) {
    st.events.push({ id: ++st.seq, at: now(), kind, url: pr.url, repo: pr.repo, number: pr.number, title: pr.title, text });
    st.events = st.events.slice(-12);
  }
  const accounts = (prs, t) => {
    const by = new Map();
    for (const p of prs) if (p.facts) by.set(p.owner, [...(by.get(p.owner) || []), p.facts]);
    return new Map([...by].map(([owner, facts]) => [owner, accountOf(facts, t)]));
  };
  const askable = (a, t) => !!a && (a.state === 'free' || a.state === 'unknown') && t >= a.chatUntil;
  const worn = (p) => { const a = st.asks[p.url]; return !!a && a.head === p.facts?.head && a.n >= MAX_ASKS; };
  const unqueue = (url) => { st.queue = st.queue.filter((u) => u !== url); };
  // geweigerd door de limiet en nog recent: wacht op een vrije review
  const waits = (p, t) => !!p.facts && stateOf(p.facts, t) === 'limited' && t - Math.max(lastLimit(p.facts)?.at || 0, p.facts.check?.at || 0) < FRESH;
  // de volgorde: wat je zelf klaarzette, daarna wie het langst wacht
  function line(prs, t) {
    const byUrl = new Map(prs.map((p) => [p.url, p]));
    const mine = st.queue.map((u) => byUrl.get(u)).filter(Boolean);
    const rest = prs.filter((p) => !st.queue.includes(p.url) && !st.skip.includes(p.url) && !p.draft && waits(p, t))
      .sort((a, b) => (lastLimit(a.facts)?.at || 0) - (lastLimit(b.facts)?.at || 0));
    return { mine, rest };
  }

  async function fire(pr) {
    if (firing) return { ok: false, error: 'er wordt al een review aangevraagd' };
    firing = pr.url; lastTry = now();
    try {
      // eerst de verse stand: misschien liep er al een review, of is de wachttijd opnieuw gaan lopen
      let facts;
      try { facts = await refresh(pr.url, 0); } catch { return { ok: false, error: 'GitHub is nu niet bereikbaar' }; }
      if (!facts) { unqueue(pr.url); return { ok: false, error: 'CodeRabbit doet niet mee op deze PR' }; }
      const s = stateOf(facts, now());
      if (['reviewed', 'reviewing', 'asked'].includes(s)) { unqueue(pr.url); return { ok: true, already: s }; }
      const acc = accounts((list() || []).map((p) => (p.url === pr.url ? { ...p, facts } : p)), now()).get(pr.owner);
      if (!askable(acc, now())) { if (!st.queue.includes(pr.url)) st.queue.push(pr.url); return { ok: true, queued: true, freeAt: Math.max(acc?.freeAt || 0, acc?.chatUntil || 0) || null }; }
      const prev = st.asks[pr.url];
      st.asks[pr.url] = { head: facts.head, n: prev?.head === facts.head ? prev.n + 1 : 1, at: now(), pending: true };
      save(); // vóór het plaatsen: valt de server nu uit, dan vragen we het niet blind nog eens
      try { await post(pr.url); } catch {
        // misschien kwam hij toch aan (time-out); de volgende ronde ziet dat aan de verse stand
        st.asks[pr.url].pending = false;
        if (!st.queue.includes(pr.url)) st.queue.unshift(pr.url);
        return { ok: false, error: 'de opmerking plaatsen lukte niet, ik probeer het zo nog eens' };
      }
      unqueue(pr.url);
      event('started', pr, 'review aangevraagd');
      return { ok: true, started: true };
    } finally { firing = null; lastTry = now(); save(); }
  }

  // hoe liep het af met wat we vroegen?
  function settle(prs, t) {
    for (const p of prs) {
      const a = st.asks[p.url];
      if (!a?.pending) continue;
      refresh(p.url, 30 * 1000).catch(() => {}); // even vaker kijken tot er antwoord is
      if (!p.facts) continue;
      const s = stateOf(p.facts, t), refusedAt = Math.max(lastLimit(p.facts)?.at || 0, p.facts.chatAt);
      if (s === 'reviewing' || (s === 'reviewed' && p.facts.head === a.head)) { a.pending = false; event('running', p, s === 'reviewed' ? 'review klaar' : 'CodeRabbit is begonnen'); }
      else if (refusedAt > a.at - 5000) { a.pending = false; if (!st.queue.includes(p.url)) st.queue.unshift(p.url); event('refused', p, 'nog niet vrij, staat weer klaar'); }
      else if (t - a.at > ANSWER) { a.pending = false; event('stuck', p, 'CodeRabbit gaf geen antwoord'); }
    }
  }

  let ticking = false;
  async function tick() {
    if (ticking) return;
    ticking = true;
    try {
      const prs = list();
      if (!prs) return;
      const t = now(), before = JSON.stringify(st), open = new Set(prs.map((p) => p.url));
      settle(prs, t);
      // opruimen: gemerged, gesloten, of intussen al gereviewd
      const gone = (u) => { const p = prs.find((x) => x.url === u); return !p || p.facts === null || (p.facts && ['reviewed', 'reviewing', 'asked'].includes(stateOf(p.facts, t))); };
      st.queue = st.queue.filter((u) => !gone(u));
      st.skip = st.skip.filter((u) => open.has(u));
      for (const u of Object.keys(st.asks)) if (!open.has(u)) delete st.asks[u];

      const accs = accounts(prs, t), { mine, rest } = line(prs, t);
      for (const p of mine) if (worn(p)) { unqueue(p.url); event('stuck', p, `na ${MAX_ASKS} pogingen gestopt`); }
      const ready = (p) => askable(accs.get(p.owner), t) && !worn(p);
      const next = [...mine, ...(st.auto ? rest : [])].find(ready);
      // melding: er is een review vrij en jij moet nog kiezen (één keer per keer dat hij vrijkomt)
      if (!next && !st.auto) for (const [owner, acc] of accs) {
        const first = rest.find((p) => p.owner === owner);
        if (first && askable(acc, t) && st.told[owner] !== acc.signalAt) { st.told[owner] = acc.signalAt; event('free', first, 'er is een review vrij'); }
      }
      if (JSON.stringify(st) !== before) save();
      if (next && !firing && t - lastTry >= PAUSE) await fire(next);
    } finally { ticking = false; }
  }

  function status() {
    const prs = list(), t = now();
    if (!prs) return null;
    const accs = accounts(prs, t), { mine, rest } = line(prs, t), order = [...mine, ...rest].map((p) => p.url), out = {};
    for (const p of prs) {
      if (!p.facts) continue;
      const a = accs.get(p.owner), s = stateOf(p.facts, t), i = order.indexOf(p.url);
      out[p.url] = { state: s, owner: p.owner, place: i < 0 ? null : i + 1, queued: st.queue.includes(p.url), skipped: st.skip.includes(p.url), waits: waits(p, t),
        ready: askable(a, t), stuck: worn(p), auto: st.auto && rest.some((x) => x.url === p.url) && !worn(p), busy: firing === p.url };
    }
    return { auto: st.auto, accounts: [...accs].map(([owner, a]) => ({ owner, ...a })), prs: out, events: st.events };
  }

  // wat je aanklikt: start (nu, of klaarzetten tot er iets vrij is), unqueue, skip, unskip, auto, off
  async function act({ action, url, on }) {
    if (action === 'auto') { st.auto = !!on; save(); tick().catch(() => {}); return { ok: true }; }
    if (action === 'off') { st.auto = false; st.queue = []; save(); return { ok: true }; }
    const pr = (list() || []).find((p) => p.url === url); // alleen je eigen open PR's, nooit een link van buiten
    if (!pr) return { ok: false, error: 'deze PR staat niet (meer) open' };
    if (action === 'unqueue') { unqueue(url); save(); return { ok: true }; }
    if (action === 'skip') { unqueue(url); if (!st.skip.includes(url)) st.skip.push(url); save(); return { ok: true }; }
    if (action === 'unskip') { st.skip = st.skip.filter((u) => u !== url); save(); return { ok: true }; }
    if (action !== 'start') return { ok: false, error: 'onbekende actie' };
    st.skip = st.skip.filter((u) => u !== url);
    delete st.asks[url]; // je vraagt het zelf: de teller begint opnieuw
    const acc = accounts(list(), now()).get(pr.owner);
    if (askable(acc, now()) && !firing) return fire(pr);
    unqueue(url); st.queue.unshift(url); save(); // vooraan: dit wil je het eerst
    return { ok: true, queued: true, freeAt: Math.max(acc?.freeAt || 0, acc?.chatUntil || 0) || null };
  }

  return { tick, status, act, busy: () => st.auto || st.queue.length > 0 || Object.values(st.asks).some((a) => a.pending) };
}
