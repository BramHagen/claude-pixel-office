// node --test coderabbit.test.mjs  (geen GitHub nodig: nagebootste PR's en een eigen klok)
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { codeRabbit, parseRabbit, stateOf, accountOf, waitMs, isAsk } from './coderabbit.mjs';

const MIN = 60000, T0 = Date.parse('2026-12-24T09:00:00Z'), iso = (t) => new Date(t).toISOString();
const BOT = { login: 'coderabbitai', __typename: 'Bot' }, ME = { login: 'ik', __typename: 'User' };
let n = 0;
const comment = (author, at, body, edited) => ({ author, createdAt: iso(at), lastEditedAt: edited ? iso(edited) : null, body, url: `c${++n}` });
const limitBody = (wait, head = 'aaaaaaa1') => `<!-- walkthrough: wait 3 days for the job -->
<!-- This is an auto-generated comment: rate limited by coderabbit.ai -->
> ## Review limit reached
> - [ ] <!-- {"checkboxId":"83ef12ed","headCommitId":"${head}"} --> **Run on-demand review**
> <sub>This review includes 1 billable file and costs up to $0.25.</sub>
> **Or wait ${wait} for your next included review.**
> **Limit details:** You’ve used all 3 included reviews currently available. Your 43 included PR review attempts over the past 7 days set your current allowance at 3 reviews per hour.
<!-- end of auto-generated comment: rate limited by coderabbit.ai -->`;
const leftBody = (k, rate = 2) => `**Included review availability:** This review used your included allowance. ${k} included review${k === 1 ? ' remains' : 's remain'} after this review. Your included PR review attempts over the past 7 days set your current allowance at ${rate} reviews per hour.`;
const replyBody = (ok) => `<!-- CodeRabbit review command invocation: v2:abc -->\n<details>\n<summary>Action ${ok ? 'performed' : 'not completed'}</summary>\n${ok ? 'Review finished.' : 'Review rate limited.'}\n</details>`;
const check = (title, conclusion, at, status = 'COMPLETED') => ({ name: 'CodeRabbit', status, conclusion, title, startedAt: iso(at), completedAt: status === 'COMPLETED' ? iso(at) : null });
const gh = ({ head = 'aaaaaaa1', headAt = T0 - 60 * MIN, comments = [], reviews = [], threads = [], checks = [] }) => ({ viewer: { login: 'ik' }, repository: { pullRequest: {
  headRefOid: head, commits: { nodes: [{ commit: { committedDate: iso(headAt), statusCheckRollup: { contexts: { nodes: checks } } } }] },
  firstComments: { nodes: comments.slice(0, 10) }, comments: { nodes: comments }, reviewThreads: { nodes: threads.map((c) => ({ isResolved: false, comments: { nodes: c } })) },
  reviews: { nodes: reviews.map(([at, oid, body]) => ({ author: BOT, submittedAt: iso(at), body, commit: { oid }, url: `r${++n}` })) } } } });
const facts = (o) => parseRabbit(gh(o));

test('wachttijden in alle vormen', () => {
  assert.equal(waitMs('Or wait 26 minutes for your next included review.'), 26 * MIN);
  assert.equal(waitMs('Please wait **14 minutes and 35 seconds** before'), 14 * MIN + 35000);
  assert.equal(waitMs('wait 1 hour and 2 minutes for'), 62 * MIN);
  assert.equal(waitMs('wait less than a minute for'), MIN);
  assert.equal(waitMs('niets te wachten'), null);
});
test('alleen het echte commando telt als vraag', () => {
  assert.ok(isAsk('@coderabbitai review')); assert.ok(isAsk(' @coderabbitai full review\n'));
  assert.ok(!isAsk('@coderabbitai fixed in abc123')); assert.ok(!isAsk('Kijk eens\n@coderabbitai review is nodig'));
});
test('limiet: tijd uit het bericht, vanaf de laatste bewerking, en niet uit de tekst erboven', () => {
  const f = facts({ comments: [comment(BOT, T0 - 50 * MIN, limitBody('26 minutes'), T0)] });
  assert.equal(stateOf(f, T0), 'limited');
  const a = accountOf([f], T0 + 5 * MIN);
  assert.deepEqual([a.state, a.freeAt, a.rate, a.estimated], ['wait', T0 + 26 * MIN, 3, false]);
  assert.equal(accountOf([f], T0 + 28 * MIN).state, 'free');
});
test('iemand die zich als CodeRabbit voordoet telt niet mee', () => {
  assert.equal(facts({ comments: [comment({ login: 'coderabbitai', __typename: 'User' }, T0, limitBody('1 minute'))] }), null);
  assert.equal(facts({}), null);
});
test('standen van een PR', () => {
  assert.equal(stateOf(facts({ checks: [check('Review rate limited', 'NEUTRAL', T0)] }), T0), 'limited');
  assert.equal(stateOf(facts({ checks: [check('Review completed', 'SUCCESS', T0)] }), T0), 'reviewed');
  assert.equal(stateOf(facts({ checks: [check('', null, T0, 'IN_PROGRESS')] }), T0 + MIN), 'reviewing');
  assert.equal(stateOf(facts({ reviews: [[T0, 'aaaaaaa1', leftBody(1)]] }), T0), 'reviewed');
  assert.equal(stateOf(facts({ reviews: [[T0, 'ouder', leftBody(1)]] }), T0), 'behind');
  assert.equal(stateOf(facts({ comments: [comment(BOT, T0, '<!-- This is an auto-generated comment: skip review by coderabbit.ai -->')] }), T0), 'skipped');
  // een oude weigering op een vorige commit zegt niets over de nieuwe
  assert.equal(stateOf(facts({ head: 'bbbbbbb2', headAt: T0 + 5 * MIN, comments: [comment(BOT, T0, limitBody('26 minutes'))] }), T0 + 6 * MIN), 'behind');
  // net gevraagd, nog geen antwoord; na 10 minuten stilte is hij weer gewoon 'limited'
  const asked = facts({ comments: [comment(BOT, T0, limitBody('5 minutes')), comment(ME, T0 + 7 * MIN, '@coderabbitai review')] });
  assert.equal(stateOf(asked, T0 + 8 * MIN), 'asked'); assert.equal(stateOf(asked, T0 + 18 * MIN), 'limited');
});
test('tegoed: over, op (geschat) en de berichtenlimiet', () => {
  const left = facts({ reviews: [[T0, 'aaaaaaa1', leftBody(1)]] });
  assert.deepEqual([accountOf([left], T0).state, accountOf([left], T0).left], ['free', 1]);
  const op = facts({ reviews: [[T0 - 40 * MIN, 'x', leftBody(1)], [T0, 'aaaaaaa1', leftBody(0)]] });
  const a = accountOf([op], T0 + MIN);
  assert.deepEqual([a.state, a.freeAt, a.estimated], ['wait', T0 + 20 * MIN, true]);
  const chat = facts({ threads: [[comment(BOT, T0, "### Rate Limit Exceeded\n`@ik` have exceeded the limit for the number of chat messages per hour. Please wait **14 minutes and 35 seconds** before sending another message.\nSend it again after **2026-12-24 09:14:35 UTC**.")]], reviews: [[T0, 'z', leftBody(1)]] });
  assert.equal(accountOf([chat], T0).chatUntil, T0 + 14 * MIN + 35000);
});

// ---------- een nagebootst GitHub, met een klok die we zelf vooruitzetten ----------
function world(prs, saved) {
  const file = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'rabbit-')), 's.json');
  if (saved) fs.writeFileSync(file, JSON.stringify(saved));
  const w = { t: T0, posts: [], prs, file, onPost: null, offline: false, cache: null }; // cache: list() loopt achter, zoals op de echte server
  const make = () => codeRabbit({ file, now: () => w.t,
    list: () => Object.entries(w.prs).map(([url, o]) => ({ url, owner: o.owner || 'org', repo: 'repo', number: 1, title: url, draft: !!o.draft, facts: w.cache ? (w.cache[url] ||= parseRabbit(gh(o))) : parseRabbit(gh(o)) })),
    refresh: async (url) => { if (w.offline) throw new Error('weg'); const f = parseRabbit(gh(w.prs[url])); if (w.cache && !w.slow) w.cache[url] = f; return f; },
    post: async (url) => { w.posts.push([url, (w.t - T0) / MIN]); (w.prs[url].comments ||= []).push(comment(ME, w.t, '@coderabbitai review')); if (w.onPost) w.onPost(url); } });
  w.r = make(); w.restart = () => { w.r = make(); };
  w.run = async (minutes) => { for (let i = 0; i < minutes * 4; i++) { w.t += 15000; await w.r.tick(); } };
  w.kinds = () => w.r.status().events.map((e) => e.kind);
  return w;
}
const limited = (wait, at = T0, o = {}) => ({ comments: [comment(BOT, at, limitBody(wait))], ...o });

test('uit: niets plaatsen, wel precies één melding als er iets vrijkomt', async () => {
  const w = world({ a: limited('26 minutes'), b: limited('26 minutes', T0 + 1000) });
  await w.run(26); assert.deepEqual(w.kinds(), []);
  await w.run(60); assert.deepEqual(w.kinds(), ['free']); assert.equal(w.posts.length, 0);
  assert.equal(w.r.status().events[0].url, 'a');
  w.restart(); await w.run(5); assert.deepEqual(w.kinds(), ['free']);
});
test('automatisch: één tegelijk, oudste eerst, en na een weigering wachten op de nieuwe tijd', async () => {
  const w = world({ a: limited('10 minutes'), b: limited('10 minutes', T0 + 1000) });
  w.onPost = (url) => { // a lukt; daarna is het op en krijgt b eerst een nieuwe wachttijd van 20 minuten
    const o = w.prs[url], tries = w.posts.filter((p) => p[0] === url).length;
    if (url === 'a' || tries > 1) o.reviews = [[w.t + 1000, 'aaaaaaa1', leftBody(url === 'a' ? 1 : 0)]];
    else { o.comments[0] = comment(BOT, T0, limitBody('20 minutes'), w.t + 2000); o.comments.push(comment(BOT, w.t + 3000, replyBody(false))); }
  };
  await w.r.act({ action: 'auto', on: true });
  await w.run(60);
  assert.deepEqual(w.posts.map((p) => p[0]), ['a', 'b', 'b']);
  assert.ok(w.posts[0][1] >= 11 && w.posts[0][1] <= 12, String(w.posts[0][1]));
  const gap = w.posts[2][1] - w.posts[1][1]; assert.ok(gap >= 20 && gap <= 23, `opnieuw na ${gap} min`);
  assert.ok(!w.kinds().includes('free'));
});
test('klaarzetten: gaat vanzelf en vóór de rest, ook na een herstart', async () => {
  const w = world({ a: limited('10 minutes'), b: limited('10 minutes', T0 + 1000) });
  const r = await w.r.act({ action: 'start', url: 'b' });
  assert.equal(r.queued, true); assert.equal(r.freeAt, T0 + 10 * MIN + 1000);
  w.restart(); assert.equal(w.r.busy(), true);
  await w.run(13); assert.deepEqual(w.posts.map((p) => p[0]), ['b']);
});
test('vrij: een klik start meteen; dubbel klikken plaatst niet dubbel', async () => {
  const w = world({ a: limited('1 minute', T0 - 10 * MIN) });
  const [x, y] = await Promise.all([w.r.act({ action: 'start', url: 'a' }), w.r.act({ action: 'start', url: 'a' })]);
  assert.equal(x.started, true); assert.equal(y.queued, true);
  await w.run(5); assert.equal(w.posts.length, 1);
});
test('stand van GitHub loopt achter: geen tweede melding of opmerking voor wat net gestart is', async () => {
  const w = world({ a: limited('1 minute', T0 - 10 * MIN), b: limited('1 minute', T0 - 9 * MIN) });
  w.cache = {}; w.r.status(); w.slow = true;
  assert.equal((await w.r.act({ action: 'start', url: 'a' })).started, true);
  await w.run(3); assert.deepEqual(w.kinds(), ['started']);
  const s = w.r.status(); assert.equal(s.prs.a.state, 'asked'); assert.equal(s.prs.b.ready, false); // de ene vrije review is vergeven
  assert.equal(w.posts.length, 1);
});
test('automatisch slaat over: concepten, overgeslagen, oud, al gereviewd, en repo’s zonder CodeRabbit', async () => {
  const w = world({ d: limited('1 minute', T0, { draft: true }), s: limited('1 minute'), old: limited('1 minute', T0 - 5 * 24 * 60 * MIN),
    ok: { reviews: [[T0, 'aaaaaaa1', 'prima']] }, none: {}, behind: { reviews: [[T0, 'ouder', 'x']] } });
  await w.r.act({ action: 'skip', url: 's' }); await w.r.act({ action: 'auto', on: true });
  await w.run(30); assert.equal(w.posts.length, 0);
});
test('geen antwoord: na 4 pogingen op dezelfde commit houdt het op', async () => {
  const w = world({ a: limited('1 minute') });
  await w.r.act({ action: 'auto', on: true });
  await w.run(180); assert.equal(w.posts.length, 4); assert.ok(w.kinds().includes('stuck'));
  assert.equal(w.r.status().prs.a.stuck, true);
});
test('GitHub weg: niets kwijt, en later alsnog', async () => {
  const w = world({ a: limited('1 minute') });
  await w.r.act({ action: 'start', url: 'a' }); w.offline = true;
  await w.run(10); assert.equal(w.posts.length, 0); assert.equal(w.r.status().prs.a.queued, true);
  w.offline = false; await w.run(3); assert.equal(w.posts.length, 1);
});
test('berichtenlimiet: wacht tot die voorbij is', async () => {
  const w = world({ a: { comments: [comment(BOT, T0, limitBody('1 minute')), comment(BOT, T0, 'You have exceeded the limit for the number of chat messages per hour. Send it again after **2026-12-24 09:30:00 UTC**.')] } });
  await w.r.act({ action: 'auto', on: true });
  await w.run(29); assert.equal(w.posts.length, 0); await w.run(3); assert.equal(w.posts.length, 1);
});
test('onbekende link of actie doet niets; uit wist ook de wachtrij', async () => {
  const w = world({ a: limited('10 minutes') });
  assert.equal((await w.r.act({ action: 'start', url: 'https://github.com/iemand/anders/pull/1' })).ok, false);
  assert.equal((await w.r.act({ action: 'iets', url: 'a' })).ok, false);
  await w.r.act({ action: 'start', url: 'a' }); await w.r.act({ action: 'auto', on: true }); await w.r.act({ action: 'off' });
  assert.equal(w.r.busy(), false); await w.run(30); assert.equal(w.posts.length, 0);
});
