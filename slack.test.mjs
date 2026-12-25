// node --test slack.test.mjs  (geen Slack nodig: een nagebootste API en een eigen klok)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { slackUnread } from './slack.mjs';

const MIN = 60000, T0 = Date.parse('2026-12-25T09:00:00Z'), GEHEIM = 'dit mag nergens opduiken';
const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'slack-duif-'));
test.after(() => fs.rmSync(dir, { recursive: true, force: true }));
let n = 0;
const configFile = (body) => { const f = path.join(dir, `c${++n}.json`); if (body !== undefined) fs.writeFileSync(f, typeof body === 'string' ? body : JSON.stringify(body)); return f; };

// chats: { D1: { user, count, at, deleted, fail } } — count undefined = Slack stuurt het veld niet mee
function fake(chats, o = {}) {
  const w = { t: T0, calls: [], chats, fail: null, ...o };
  const answer = (method, p) => {
    if (w.fail?.[method]) return w.fail[method];
    if (method === 'auth.test') return { ok: true, user_id: 'UIK', team_id: 'T1' };
    if (method === 'users.conversations') {
      const ids = Object.keys(w.chats), from = Number(p.get('cursor') || 0), size = w.page || 200;
      return { ok: true, channels: ids.slice(from, from + size).map((id) => ({ id, is_im: true, user: w.chats[id].user, is_user_deleted: !!w.chats[id].deleted })),
        response_metadata: { next_cursor: from + size < ids.length ? String(from + size) : '' } };
    }
    if (method === 'conversations.info') {
      const c = w.chats[p.get('channel')];
      if (c.fail) return { ok: false, error: c.fail };
      return { ok: true, channel: { id: p.get('channel'), is_im: true, user: c.user, unread_count: c.count, unread_count_display: c.count, latest: c.at ? { type: 'message', user: c.user, text: GEHEIM, ts: (c.at / 1000).toFixed(6) } : undefined } };
    }
    if (method === 'users.info') return { ok: true, user: { name: 'login', is_bot: p.get('user') === 'UBOT', real_name: 'Echte Naam', profile: { display_name: p.get('user') === 'UKAAL' ? '' : `naam-${p.get('user')}` } } };
    throw new Error('onbekende vraag ' + method);
  };
  w.request = async (url, init) => {
    const method = url.replace('https://slack.com/api/', ''), p = new URLSearchParams(init.body);
    w.calls.push({ method, channel: p.get('channel'), auth: init.headers.authorization });
    const a = answer(method, p);
    if (a === 'offline') throw new TypeError('fetch failed');
    if (a.status) return { ok: false, status: a.status, headers: new Headers(a.headers), json: async () => ({}) };
    return { ok: true, status: 200, headers: new Headers(), json: async () => a };
  };
  w.status = slackUnread(o.file || configFile({ token: 'xoxp-1-abc' }), { request: w.request, now: () => w.t });
  w.round = async (later = MIN) => { w.t += later; w.calls.length = 0; w.status(); await w.status.idle(); return w.status(); };
  w.asked = () => w.calls.filter((c) => c.method === 'conversations.info').map((c) => c.channel);
  return w;
}

test('ongelezen berichten: wie, hoeveel, wanneer en een link; nieuwste eerst', async () => {
  const w = fake({ D1: { user: 'UA', count: 2, at: T0 - 9 * MIN }, D2: { user: 'UB', count: 0, at: T0 }, D3: { user: 'UBOT', count: 1, at: T0 - MIN } });
  const s = await w.round(0);
  assert.equal(s.ok, true); assert.equal(s.error, null);
  assert.deepEqual(s.unread, [
    { id: 'D3', name: 'naam-UBOT', bot: true, count: 1, at: T0 - MIN, url: 'https://app.slack.com/client/T1/D3' },
    { id: 'D1', name: 'naam-UA', bot: false, count: 2, at: T0 - 9 * MIN, url: 'https://app.slack.com/client/T1/D1' }]);
  assert.ok(w.calls.every((c) => c.auth === 'Bearer xoxp-1-abc'));
});

test('de tekst van een bericht en het token komen niet naar buiten', async () => {
  const w = fake({ D1: { user: 'UA', count: 1, at: T0 } });
  const out = JSON.stringify(await w.round(0));
  assert.ok(!out.includes(GEHEIM)); assert.ok(!out.includes('xoxp'));
});

test('gelezen in Slack: na een minuut is het bericht weg', async () => {
  const w = fake({ D1: { user: 'UA', count: 1, at: T0 } });
  assert.equal((await w.round(0)).unread.length, 1);
  w.chats.D1.count = 0;
  assert.equal((await w.round()).unread.length, 0);
});

test('hooguit één ronde per minuut, hoe vaak de pagina ook vraagt', async () => {
  const w = fake({ D1: { user: 'UA', count: 0 } });
  await w.round(0);
  w.calls.length = 0; w.t += 30000;
  for (let i = 0; i < 5; i++) w.status();
  await w.status.idle();
  assert.equal(w.calls.length, 0);
});

test('veel chats: nooit meer dan 40 per ronde, alles komt aan de beurt en ongelezen elke ronde', async () => {
  const chats = Object.fromEntries(Array.from({ length: 130 }, (_, i) => [`D${i}`, { user: `U${i}`, count: 0, at: T0 - i * MIN }]));
  chats.D3.count = 1;
  const w = fake(chats, { page: 50 }), seen = new Set();
  let s;
  for (let i = 0; i < 8; i++) {
    s = await w.round(i ? MIN : 0);
    const ids = w.asked();
    assert.ok(ids.length <= 40, `${ids.length} vragen`); assert.equal(new Set(ids).size, ids.length);
    if (i) assert.ok(ids.includes('D3'));
    ids.forEach((id) => seen.add(id));
  }
  assert.equal(seen.size, 130); assert.equal(s.checked, 130); assert.equal(s.total, 130);
});

test('ex-collega\'s en notities aan jezelf tellen niet mee; een verdwenen chat gaat weg', async () => {
  const w = fake({ D1: { user: 'UWEG', count: 4, deleted: true }, D2: { user: 'UIK', count: 1 }, D3: { user: 'UA', count: 1, at: T0 } });
  assert.deepEqual((await w.round(0)).unread.map((u) => u.id), ['D3']);
  delete w.chats.D3;
  assert.equal((await w.round(2 * MIN)).unread.length, 0);
});

test('een nieuwe chat valt binnen twee minuten op', async () => {
  const w = fake({ D1: { user: 'UA', count: 0 } });
  await w.round(0);
  w.chats.D9 = { user: 'UNIEUW', count: 1, at: T0 + MIN };
  await w.round();
  assert.deepEqual((await w.round()).unread.map((u) => u.id), ['D9']);
});

test('één kapotte chat houdt de rest niet tegen', async () => {
  const w = fake({ D1: { user: 'UA', count: 1, fail: 'channel_not_found' }, D2: { user: 'UB', count: 1, at: T0 } });
  const s = await w.round(0);
  assert.equal(s.error, null); assert.deepEqual(s.unread.map((u) => u.id), ['D2']);
});

test('geen weergavenaam: dan de echte naam', async () => {
  assert.equal((await fake({ D1: { user: 'UKAAL', count: 1, at: T0 } }).round(0)).unread[0].name, 'Echte Naam');
});

test('te vaak gevraagd: wachten zo lang als Slack zegt, en de stand blijft staan', async () => {
  const w = fake({ D1: { user: 'UA', count: 1, at: T0 } });
  await w.round(0);
  w.fail = { 'conversations.info': { status: 429, headers: { 'retry-after': '180' } } };
  const s = await w.round();
  assert.match(s.error, /wachten/); assert.equal(s.unread.length, 1);
  w.fail = null;
  await w.round(2 * MIN); assert.equal(w.calls.length, 0);
  assert.equal((await w.round()).error, null); assert.ok(w.calls.length > 0);
});

test('Slack onbereikbaar: melding, en de stand blijft staan', async () => {
  const w = fake({ D1: { user: 'UA', count: 1, at: T0 } });
  await w.round(0);
  w.fail = { 'conversations.info': 'offline' };
  const s = await w.round();
  assert.equal(s.error, 'Slack is niet bereikbaar'); assert.equal(s.unread.length, 1);
});

test('token ingetrokken: melding, en geen oude berichten laten staan', async () => {
  const w = fake({ D1: { user: 'UA', count: 1, at: T0 } });
  await w.round(0);
  w.fail = { 'conversations.info': { ok: false, error: 'token_revoked' } };
  const s = await w.round();
  assert.equal(s.error, 'Slack weigert het token'); assert.deepEqual(s.unread, []);
});

test('ontbrekend recht en een ontbrekend aantal geven een duidelijke melding', async () => {
  const a = fake({ D1: { user: 'UA', count: 1 } }, { fail: { 'users.conversations': { ok: false, error: 'missing_scope' } } });
  assert.match((await a.round(0)).error, /im:read en users:read/);
  const b = fake({ D1: { user: 'UA', at: T0 } });
  assert.match((await b.round(0)).error, /geen aantal ongelezen/);
});

test('instellingen: geen bestand, kapotte JSON, verkeerd token, en een nieuw token', async () => {
  const quiet = (file) => slackUnread(file, { request: () => assert.fail('mag Slack niet vragen') })();
  assert.deepEqual(quiet(configFile()), { ok: false, setup: true, error: null, unread: [] });
  assert.equal(quiet(configFile({})).setup, true);
  assert.match(quiet(configFile('{ kapot')).error, /geldige JSON/);
  assert.match(quiet(configFile({ token: 'xoxb-1-bot' })).error, /xoxp-/);
  const file = configFile({ token: 'xoxp-1-oud' }), w = fake({ D1: { user: 'UA', count: 1, at: T0 } }, { file });
  await w.round(0);
  fs.writeFileSync(file, '\uFEFF' + JSON.stringify({ token: 'xoxp-1-nieuw' }));
  await w.round(1000);
  assert.ok(w.calls.length > 0 && w.calls.every((c) => c.auth === 'Bearer xoxp-1-nieuw'));
});
