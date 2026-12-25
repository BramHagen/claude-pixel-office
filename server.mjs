// Pixelkantoor: toont je lopende Claude Code-sessies als poppetjes aan een bureau.
// Leest alleen ~/.claude/sessions/*.json, de transcripts, .git/HEAD, `gh pr view` en (bij een lang
// openstaande Bash/PowerShell) de procestabel. Schrijft alleen in zijn eigen map data/ (dagboek).
// Eén uitzondering, alleen als jij erom vraagt: '@coderabbitai review' als opmerking op je eigen PR (coderabbit.mjs).
// Een klik op een bureau brengt het terminalvenster van die sessie naar voren (zie platform.mjs).
// Start: node server.mjs  →  http://localhost:4777
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile } from 'node:child_process';
import { graylogTv } from './graylog.mjs';
import { slackUnread } from './slack.mjs';
import { codeRabbit, parseRabbit, isAsk, COMMAND } from './coderabbit.mjs';
import { listProcesses, focusWindow, openNewSession } from './platform.mjs';

// Schone omgeving: is de server gestart vanuit een Claude Code-sessie, dan erft hij o.a. NO_COLOR=1
// en CLAUDE_CODE_*-variabelen. Die zouden doorlekken naar nieuwe sessies (geen kleur, en de nieuwe
// sessie zou denken dat hij bij de oude hoort). Daarom halen we ze hier weg, voor alles wat de server start.
for (const k of Object.keys(process.env)) {
  if (/^(NO_COLOR|FORCE_COLOR|CLAUDECODE|CLAUDE_CODE_.*|TERM)$/i.test(k)) delete process.env[k];
}

const PORT = Number(process.env.PORT) || 4777;
const CLAUDE = path.join(os.homedir(), '.claude');
const SESSIONS = path.join(CLAUDE, 'sessions');
const PROJECTS = path.join(CLAUDE, 'projects');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const TAIL_BYTES = 512 * 1024;
// Tools die vanzelf lang kunnen duren zonder dat er iemand op jou wacht.
const LONG_TOOLS = new Set(['Agent', 'Task', 'Workflow', 'Monitor', 'WebFetch', 'WebSearch']);
const ASK_TOOLS = { AskUserQuestion: 'stelt je een vraag', ExitPlanMode: 'wil een plan goedkeuren' };
const QUIET_SECONDS = 30;
// Tools die een shellproces starten: draait dat proces, dan werkt de sessie gewoon.
const SHELL_TOOLS = new Set(['Bash', 'PowerShell']);

// Procestabel (pid → ouder, starttijd), alleen opgehaald als er een shelltool lang openstaat.
let procs = null, procsAt = 0, procsLoading = false;
function refreshProcs() {
  if (procsLoading || Date.now() - procsAt < 4000) return;
  procsLoading = true;
  listProcesses((err, table) => {
    procsLoading = false;
    if (err) return;
    procs = table; procsAt = Date.now();
  });
}
// true/false, of null als de procestabel er nog niet is.
function hasChildSince(rootPid, since) {
  refreshProcs();
  // Een tabel van vóór (of vlak na) de aanroep kan het shellproces nog niet bevatten.
  if (!procs || procsAt < since + 2000) return null;
  const children = new Map();
  for (const [pid, p] of procs) {
    if (!children.has(p.ppid)) children.set(p.ppid, []);
    children.get(p.ppid).push(pid);
  }
  const stack = [rootPid], seen = new Set();
  while (stack.length) {
    const id = stack.pop();
    for (const c of children.get(id) || []) {
      if (seen.has(c)) continue;
      seen.add(c);
      const p = procs.get(c);
      if (p && p.created >= since - 3000 && p.created > (procs.get(rootPid)?.created ?? 0)) return true;
      stack.push(c);
    }
  }
  return false;
}

const alive = (pid) => {
  try { process.kill(pid, 0); return true; } catch (e) { return e.code === 'EPERM'; }
};

function readJson(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; }
}

function findTranscript(sessionId) {
  let dirs = [];
  try { dirs = fs.readdirSync(PROJECTS); } catch { return null; }
  for (const d of dirs) {
    const f = path.join(PROJECTS, d, sessionId + '.jsonl');
    if (fs.existsSync(f)) return f;
  }
  return null;
}

function readTail(file, bytes = TAIL_BYTES) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const len = Math.min(size, bytes);
    const buf = Buffer.alloc(len);
    fs.readSync(fd, buf, 0, len, size - len);
    const lines = buf.toString('utf8').split('\n');
    if (len < size) lines.shift(); // eerste regel is afgekapt
    return lines;
  } finally { fs.closeSync(fd); }
}

// Laatste wijziging van het transcript en van subagent-bestanden ernaast.
function lastActivity(file) {
  let t = fs.statSync(file).mtimeMs;
  const dir = file.replace(/\.jsonl$/, '');
  const walk = (p, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(p, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const q = path.join(p, e.name);
      if (e.isDirectory()) { if (depth < 2) walk(q, depth + 1); }
      else { try { t = Math.max(t, fs.statSync(q).mtimeMs); } catch {} }
    }
  };
  walk(dir, 0);
  return t;
}

// ---------- git-branch (rechtstreeks uit .git/HEAD gelezen) en PR-status (gh pr view, gecachet) ----------
const branchCache = new Map();
function gitBranch(cwd) {
  if (!cwd) return null;
  const hit = branchCache.get(cwd);
  if (hit && Date.now() - hit.at < 5000) return hit.branch;
  let branch = null, dir = cwd;
  for (let i = 0; i < 8; i++) {
    const g = path.join(dir, '.git');
    try {
      let gitdir = g;
      if (fs.statSync(g).isFile()) { // worktree: .git is een bestand met 'gitdir: ...'
        const m = fs.readFileSync(g, 'utf8').match(/gitdir:\s*(.+)/);
        gitdir = m ? path.resolve(dir, m[1].trim()) : null;
      }
      if (gitdir) {
        const head = fs.readFileSync(path.join(gitdir, 'HEAD'), 'utf8').trim();
        const m = head.match(/^ref: refs\/heads\/(.+)$/);
        branch = m ? m[1] : head.slice(0, 7);
      }
      break;
    } catch {}
    const up = path.dirname(dir);
    if (up === dir) break;
    dir = up;
  }
  branchCache.set(cwd, { at: Date.now(), branch });
  return branch;
}
const prCache = new Map();
function prStatus(cwd, branch) {
  if (!cwd || !branch || ['main', 'master', 'develop'].includes(branch) || /^[0-9a-f]{7}$/.test(branch)) return null;
  return fetchPr(`${cwd}|${branch}`, branch, cwd);
}
// Een PR die de sessie zelf aanmaakte of noemde (link uit het transcript); werkt los van de map.
const prByUrl = (url) => fetchPr(url, url, HERE);
// gh is soms traag (20+ s per aanroep): hooguit 3 tegelijk, de rest wacht in een rij
const ghQueue = []; let ghRunning = 0;
function ghRun(args, cwd, cb) {
  ghQueue.push({ args, cwd, cb });
  (function next() {
    while (ghRunning < 3 && ghQueue.length) {
      const job = ghQueue.shift(); ghRunning++;
      execFile('gh', job.args, { cwd: job.cwd, windowsHide: true, timeout: 60000, maxBuffer: 4 << 20 }, (err, out) => { ghRunning--; job.cb(err, out); next(); });
    }
  })();
}
// checks van gh pr view (statusCheckRollup) of graphql (CheckRun/StatusContext): zelfde velden
function checkSummary(list) {
  const checks = list || [], states = checks.map((x) => x.conclusion || x.state || x.status || '');
  return {
    total: checks.length,
    passed: states.filter((s) => /SUCCESS|NEUTRAL|SKIPPED/i.test(s)).length,
    failed: states.filter((s) => /FAIL|ERROR|CANCEL|TIMED_OUT|ACTION_REQUIRED/i.test(s)).length,
    pending: states.filter((s) => /PENDING|IN_PROGRESS|QUEUED|EXPECTED|WAITING|REQUESTED/i.test(s)).length,
    failedNames: checks.filter((x, i) => /FAIL|ERROR|CANCEL|TIMED_OUT|ACTION_REQUIRED/i.test(states[i])).map((x) => x.name || x.context || '?'),
  };
}
function fetchPr(key, target, cwd) {
  let c = prCache.get(key);
  if (!c) { c = { at: 0, data: null, loading: false }; prCache.set(key, c); }
  const maxAge = c.data && c.data.state !== 'OPEN' ? 10 * 60000 : 60000;
  if (!c.loading && Date.now() - c.at > maxAge) {
    c.loading = true;
    ghRun(['pr', 'view', target, '--json', 'number,state,title,url,isDraft,statusCheckRollup,reviewDecision,labels,latestReviews,headRefName'],
      cwd, (err, out) => {
        c.loading = false; c.at = Date.now();
        if (err) { c.data = null; return; }
        try {
          const j = JSON.parse(out);
          const reviews = j.latestReviews || [];
          const who = (st) => reviews.filter((r) => r.state === st).map((r) => r.author?.login || '?');
          c.data = {
            number: j.number, state: j.state, title: j.title, url: j.url, draft: !!j.isDraft, review: j.reviewDecision || null,
            repo: (String(j.url).match(/github\.com\/[^/]+\/([^/]+)\/pull/) || [])[1] || '', branch: j.headRefName || '',
            labels: (j.labels || []).map((l) => ({ name: l.name, color: l.color })),
            approvals: who('APPROVED'), changesRequested: who('CHANGES_REQUESTED'), commented: who('COMMENTED'),
            checks: checkSummary(j.statusCheckRollup),
          };
        } catch { c.data = null; }
      });
  }
  return c.data;
}

// Niet-gecommitte wijzigingen en de laatste commit (git status/log, alleen lezen, 30 s gecachet).
const gitCache = new Map();
function gitWork(cwd) {
  if (!cwd) return null;
  let c = gitCache.get(cwd);
  if (!c) { c = { at: 0, data: null, loading: false }; gitCache.set(cwd, c); }
  if (!c.loading && Date.now() - c.at > 30000) {
    c.loading = true;
    execFile('git', ['-C', cwd, 'status', '--porcelain'], { windowsHide: true, timeout: 15000, maxBuffer: 8 << 20 }, (err, out) => {
      if (err) { c.loading = false; c.at = Date.now(); c.data = null; return; }
      const changed = out.split('\n').filter((l) => l.trim()).length;
      execFile('git', ['-C', cwd, 'log', '-1', '--format=%ct'], { windowsHide: true, timeout: 15000 }, (err2, out2) => {
        c.loading = false; c.at = Date.now();
        c.data = { changed, lastCommit: err2 ? null : Number(out2.trim()) * 1000 || null };
      });
    });
  }
  return c.data;
}

// ---------- onbeantwoorde opmerkingen op een open PR (gh api graphql, gecachet) ----------
// Onbeantwoord = niet van jou, er kwam geen commit na, jij reageerde er niet na, en (bij een draad op een
// coderegel) de draad is niet opgelost. Algemene opmerkingen en reviewsamenvattingen van bots tellen niet mee
// (CodeRabbit-samenvattingen); hun opmerkingen op coderegels wel, want daar moet meestal iets mee.
const COMMENTS_Q = `query($o:String!,$r:String!,$n:Int!){viewer{login} repository(owner:$o,name:$r){pullRequest(number:$n){
  headRefOid commits(last:1){nodes{commit{committedDate statusCheckRollup{contexts(first:100){nodes{
    ... on CheckRun{name status conclusion title summary startedAt completedAt} ... on StatusContext{context state description createdAt}}}}}}}
  reviewThreads(first:100){nodes{isResolved path comments(last:20){nodes{author{login __typename} createdAt body url}}}}
  firstComments:comments(first:10){nodes{author{login __typename} createdAt lastEditedAt body url}}
  comments(last:60){nodes{author{login __typename} createdAt lastEditedAt body url}}
  reviews(last:60){nodes{author{login __typename} state body submittedAt url commit{oid} comments(first:1){totalCount}}}}}}`;
const commentCache = new Map();
function prComments(url, maxAge = 60000) { // het PR-bord vraagt alle open PR's: die mogen wat ouder zijn
  if (!PR_URL.test(url)) return null;
  const c = commentCache.get(url);
  if (!c?.loading && Date.now() - (c?.at || 0) > maxAge) loadComments(url).catch(() => {}); // mislukt: vorige stand houden
  return commentCache.get(url).data;
}
const PR_URL = /^https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/;
function loadComments(url) { // promise met de verse stand: { data: onbeantwoorde opmerkingen, rabbit: wat CodeRabbit schreef }
  let c = commentCache.get(url);
  if (!c) { c = { at: 0, data: null, rabbit: undefined, loading: null }; commentCache.set(url, c); }
  if (c.loading) return c.loading;
  const [, o, r, n] = url.match(PR_URL);
  c.loading = new Promise((resolve, reject) => {
    ghRun(['api', 'graphql', '-F', `o=${o}`, '-F', `r=${r}`, '-F', `n=${n}`, '-f', `query=${COMMENTS_Q}`], HERE, (err, out) => {
      c.loading = null; c.at = Date.now();
      if (err) return reject(err);
      try { const { data } = JSON.parse(out); c.data = unhandledOf(data); c.rabbit = parseRabbit(data); resolve(c); } catch (e) { reject(e); }
    });
  });
  return c.loading;
}
// korte, leesbare samenvatting van een opmerking; bij CodeRabbit de vetgedrukte titel met de ernst ervoor
function snippet(body) {
  const lines = String(body || '').replace(/<!--[\s\S]*?-->/g, '').replace(/<[^>]+>/g, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  // markdown eruit, maar een _ midden in een woord (DATABASE_URL) blijft staan
  const plain = (l) => l.replace(/[*`#>]/g, '').replace(/(?<![A-Za-z0-9])_+|_+(?![A-Za-z0-9])/g, '').replace(/\s+/g, ' ').trim();
  const sevLine = lines.find((l) => / · /.test(l) && /\*\*/.test(l));
  const sev = sevLine && (plain(sevLine).match(/\b(Critical|Major|Minor|Nitpick|Trivial)\b/i) || [])[1];
  const title = lines.find((l) => l !== sevLine && /^\*\*.+\*\*$/.test(l)) || lines.find((l) => l !== sevLine) || '';
  return ((sev ? `[${sev}] ` : '') + plain(title)).slice(0, 140);
}
function unhandledOf(data) {
  const me = data.viewer.login, pr = data.repository.pullRequest;
  const lastCommit = Date.parse(pr.commits.nodes[0]?.commit.committedDate) || 0;
  const bot = (a) => !a || a.__typename === 'Bot' || /\[bot\]$/.test(a.login || '');
  const threadComments = pr.reviewThreads.nodes.flatMap((t) => t.comments.nodes);
  // wanneer reageerde jij (opmerking, review of reactie in een draad); om een nieuwe review vragen is geen reactie
  const mine = [...pr.comments.nodes, ...threadComments].filter((x) => x.author?.login === me && !isAsk(x.body)).map((x) => Date.parse(x.createdAt))
    .concat(pr.reviews.nodes.filter((r) => r.author?.login === me).map((r) => Date.parse(r.submittedAt)));
  const handled = (at) => at <= lastCommit || mine.some((t) => t > at);
  const items = [];
  const add = (x, at, path) => items.push({ who: x.author?.login || '?', at, path: path || '', text: snippet(x.body), url: x.url });
  for (const t of pr.reviewThreads.nodes) {
    if (t.isResolved) continue;
    const last = t.comments.nodes.at(-1);
    if (!last || last.author?.login === me) continue;
    const at = Date.parse(last.createdAt);
    if (!handled(at)) add(last, at, t.path);
  }
  for (const x of pr.comments.nodes) {
    if (bot(x.author) || x.author?.login === me) continue;
    const at = Date.parse(x.createdAt);
    if (!handled(at)) add(x, at);
  }
  for (const r of pr.reviews.nodes) { // een review met eigen tekst (de opmerkingen op regels staan al in de draden)
    if (bot(r.author) || r.author?.login === me || !String(r.body || '').trim()) continue;
    const at = Date.parse(r.submittedAt);
    if (!handled(at)) add(r, at);
  }
  items.sort((a, b) => a.at - b.at);
  return { count: items.length, items: items.slice(0, 5) };
}

// ---------- in welke repo werkt een sessie echt? ----------
// Een sessie die in Documents start, werkt vaak in een submap (cd dashboard, git -C api, bestanden in crm/...).
// Uit het transcript halen we de laatst gebruikte map die in een git-repo ligt, en de laatste PR-link.
const rootCache = new Map();
function repoRoot(dir) { // map met .git (map of worktree-bestand) erboven, of null
  if (!dir) return null;
  const hit = rootCache.get(dir);
  if (hit && Date.now() - hit.at < 60000) return hit.root;
  let root = null, d = dir;
  for (let i = 0; i < 12; i++) {
    if (fs.existsSync(path.join(d, '.git'))) { root = d; break; }
    const up = path.dirname(d);
    if (up === d) break;
    d = up;
  }
  rootCache.set(dir, { at: Date.now(), root });
  return root;
}
// naam van de repo uit de origin-remote, zodat een losse clone of worktree (bijv. 'infra43' in een scratchpad)
// het hoofddeksel van zijn echte repo krijgt; zonder remote de mapnaam
function repoName(dir) {
  if (!dir) return '';
  try {
    let gitDir = path.join(dir, '.git');
    if (fs.statSync(gitDir).isFile()) { // worktree: .git verwijst naar <repo>/.git/worktrees/<naam>
      const m = fs.readFileSync(gitDir, 'utf8').match(/gitdir:\s*(.+)/);
      if (m) { const wt = path.resolve(dir, m[1].trim()); gitDir = (wt.replace(/\\/g, '/').match(/^(.*\/\.git)\/worktrees\//) || [])[1] || wt; }
    }
    const cfg = fs.readFileSync(path.join(gitDir, 'config'), 'utf8');
    const url = (cfg.match(/\[remote "origin"\][^[]*?url\s*=\s*(\S+)/) || [])[1];
    if (url) return url.replace(/\.git$/, '').split(/[/:\\]/).filter(Boolean).pop();
  } catch {}
  return path.basename(dir);
}
function normPath(p, base) {
  p = String(p).trim().replace(/^["']|["']$/g, '');
  if (!p || p === '-' || /^[$%]/.test(p)) return null;
  if (/^~([\\/]|$)/.test(p)) p = path.join(os.homedir(), p.slice(1));
  const m = p.match(/^\/([a-z])(\/.*)?$/i); // Git Bash: /c/Users/... -> C:/Users/...
  if (m) p = `${m[1].toUpperCase()}:${m[2] || '/'}`;
  return path.resolve(base || os.homedir(), p);
}
// mappen uit een shellcommando: cd, pushd, Set-Location, git -C
const DIR_RE = /(?:^|[;&|(\n{]\s*|\s)(?:cd|pushd|Set-Location|sl|git\s+-C)\s+(?:-(?:Literal)?Path\s+)?("[^"]+"|'[^']+'|[^\s;&|)]+)/gi;
const PR_RE = /https:\/\/github\.com\/[\w.-]+\/[\w.-]+\/pull\/\d+/g;
const textOf = (c) => (typeof c === 'string' ? c : Array.isArray(c) ? c.map((x) => x.text || '').join('\n') : '');

function inspect(file, cwd) {
  const pending = new Map();
  let workDir = null, here = cwd;
  const workDirs = new Set();
  const seeDir = (dir) => { const r = repoRoot(dir); if (r) { workDir = r; workDirs.add(r); } };
  let lastText = '', lastStop = null, lastType = null, context = 0;
  let errorStreak = 0, lastError = '';
  const files = [];
  for (const line of readTail(file)) {
    if (!line.trim()) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.isSidechain) continue;
    // elke regel heeft de huidige map van de sessie (na een cd); relatieve paden horen daarbij
    if (o.cwd) { const d = normPath(o.cwd, cwd); if (d) { here = d; seeDir(d); } }
    if (o.type !== 'user' && o.type !== 'assistant') continue;
    const content = o.message?.content;
    lastType = o.type;
    if (o.type === 'assistant') {
      lastStop = o.message?.stop_reason ?? lastStop;
      const u = o.message?.usage; // contextgrootte = alles wat het model bij dit antwoord las
      if (u) context = (u.input_tokens || 0) + (u.cache_read_input_tokens || 0) + (u.cache_creation_input_tokens || 0);
      if (Array.isArray(content)) for (const c of content) {
        if (c.type === 'tool_use') {
          pending.set(c.id, { name: c.name, at: Date.parse(o.timestamp) || 0 });
          const inp = c.input || {};
          const fp = inp.file_path || inp.notebook_path;
          if (fp) { const b = path.basename(String(fp)); const i = files.indexOf(b); if (i >= 0) files.splice(i, 1); files.push(b); }
          // waar werkt hij: de map van een bestand, een zoekpad, of cd / git -C in een shellcommando
          if (fp) { const abs = normPath(fp, here); if (abs) seeDir(path.dirname(abs)); }
          if (inp.path && (c.name === 'Glob' || c.name === 'Grep')) seeDir(normPath(inp.path, here));
          if (typeof inp.command === 'string') {
            for (const m of inp.command.matchAll(DIR_RE)) seeDir(normPath(m[1], here));
          }
        }
        if (c.type === 'text' && c.text.trim()) lastText = c.text.trim();
      }
    } else if (Array.isArray(content)) {
      for (const c of content) if (c.type === 'tool_result') {
        pending.delete(c.tool_use_id);
        // fouten op rij: een geslaagde tool zet de teller weer op nul
        if (c.is_error) {
          errorStreak++;
          const t = typeof c.content === 'string' ? c.content : Array.isArray(c.content) ? c.content.map((x) => x.text || '').join(' ') : '';
          lastError = t.replace(/<[^>]+>/g, '').replace(/\s+/g, ' ').trim().slice(0, 140);
        } else errorStreak = 0;
      }
    } else if (typeof content === 'string') {
      pending.clear(); // nieuwe prompt van jou
      lastText = ''; errorStreak = 0;
    }
  }
  const last = [...pending.values()].at(-1);
  const subagents = [...pending.values()].filter((p) => p.name === 'Agent' || p.name === 'Task').length;
  return { pendingTool: last?.name ?? null, pendingAt: last?.at ?? 0, lastText, lastStop, lastType, context, subagents,
    errorStreak, lastError, recentFiles: files.slice(-3).reverse(), workDir, workDirs: [...workDirs] };
}

const sessionWork = new Map(); // sessie-id -> { dir }
const MAX_PRS = 10;

// Alle PR's waar een sessie bij betrokken is: links in zijn antwoorden, in gh pr-commando's en in hun uitvoer.
// Het hele transcript telt (een lange sessie is tientallen MB); we lezen het één keer en daarna alleen wat erbij kwam.
const GH_PR_CMD = /\bgh\s+pr\s+(create|view|edit|ready|merge|checks|comment|reopen|review)\b/;
const prScan = new Map(); // transcript -> { offset, rest, urls, cmds }
function scanPrs(file) {
  let st = prScan.get(file);
  if (!st) { st = { offset: 0, rest: '', urls: [], cmds: new Set() }; prScan.set(file, st); }
  let size = 0;
  try { size = fs.statSync(file).size; } catch { return st.urls; }
  if (size < st.offset) Object.assign(st, { offset: 0, rest: '', urls: [], cmds: new Set() });
  if (size === st.offset) return st.urls;
  const see = (list) => { for (const u of list || []) { const i = st.urls.indexOf(u); if (i >= 0) st.urls.splice(i, 1); st.urls.push(u); } };
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(4 << 20);
    while (st.offset < size) {
      const n = fs.readSync(fd, buf, 0, Math.min(buf.length, size - st.offset), st.offset);
      if (!n) break;
      st.offset += n;
      const lines = (st.rest + buf.toString('utf8', 0, n)).split('\n');
      st.rest = lines.pop();
      for (const line of lines) {
        if (!line.includes('/pull/') && !line.includes('gh pr')) continue; // snel overslaan
        let o; try { o = JSON.parse(line); } catch { continue; }
        if (o.isSidechain || !Array.isArray(o.message?.content)) continue;
        for (const c of o.message.content) {
          if (o.type === 'assistant' && c.type === 'text') see(c.text.match(PR_RE));
          else if (o.type === 'assistant' && c.type === 'tool_use' && typeof c.input?.command === 'string' && GH_PR_CMD.test(c.input.command)) { st.cmds.add(c.id); see(c.input.command.match(PR_RE)); }
          else if (c.type === 'tool_result' && st.cmds.has(c.tool_use_id)) see(textOf(c.content).match(PR_RE));
        }
      }
      if (st.urls.length > 60) st.urls.splice(0, st.urls.length - 60);
    }
  } finally { fs.closeSync(fd); }
  return st.urls;
}
function sessionState(meta) {
  const now = Date.now();
  const file = findTranscript(meta.sessionId);
  const t = file ? inspect(file, meta.cwd) : { pendingTool: null, lastText: '', lastStop: null };
  // de echte werkmap en PR; onthouden, ook als ze later uit de staart van het transcript vallen
  const mem = sessionWork.get(meta.sessionId) || {};
  if (t.workDir) mem.dir = t.workDir;
  sessionWork.set(meta.sessionId, mem);
  const work = mem.dir || meta.cwd;
  for (const d of t.workDirs || []) noteRepo(d); // telt mee voor de commitboom en het aquarium
  const branch = gitBranch(work);
  // de PR van de branch (of anders de laatst genoemde) is het lampje; de lijst heeft alle PR's van de sessie
  const prUrls = file ? scanPrs(file).slice(-MAX_PRS) : [];
  const lastUrl = prUrls.at(-1);
  const mainPr = prStatus(work, branch) || (lastUrl ? prByUrl(lastUrl) : null);
  const prs = [], seenPr = new Set();
  for (const p of [mainPr, ...[...prUrls].reverse().map(prByUrl)]) if (p && !seenPr.has(p.url)) {
    seenPr.add(p.url);
    prs.push(p.state === 'OPEN' ? { ...p, unhandled: prComments(p.url) } : p);
  }
  const prUnhandled = prs.reduce((n, p) => n + (p.unhandled?.count || 0), 0);
  const quiet = file ? (now - lastActivity(file)) / 1000 : 0;
  // 'shell': de beurt is klaar, maar er draait nog een achtergrondshell.
  const status = meta.status === 'shell' ? 'idle' : (meta.status || '');
  let state, detail;
  if (status && status !== 'idle' && status !== 'busy') {
    state = 'waiting'; detail = `status: ${status}`;
  } else if (t.pendingTool && ASK_TOOLS[t.pendingTool]) {
    state = 'waiting'; detail = ASK_TOOLS[t.pendingTool];
  } else if (status === 'busy' || (!status && t.lastStop !== 'end_turn')) {
    const tool = t.pendingTool;
    const mayAsk = tool && !LONG_TOOLS.has(tool) && !tool.startsWith('mcp__') && quiet >= QUIET_SECONDS;
    // Een shelltool met een draaiend shellproces van na de aanroep is gewoon bezig;
    // zolang de procestabel er nog niet is (null) geven we het voordeel van de twijfel.
    const running = mayAsk && SHELL_TOOLS.has(tool) ? hasChildSince(meta.pid, t.pendingAt) : false;
    if (mayAsk && running === false) {
      state = 'waiting'; detail = `toestemming voor ${tool}?`;
    } else {
      state = 'working'; detail = t.pendingTool ? `bezig met ${t.pendingTool}` : 'denkt na';
    }
  } else {
    // Een afgeronde beurt is altijd koffie, ook als het antwoord met een vraag eindigt.
    state = 'coffee';
    detail = /\?\s*$/.test(t.lastText) ? 'klaar · stelde een vraag'
      : meta.status === 'shell' ? 'klaar · achtergrondtaak loopt' : 'klaar';
  }
  return {
    id: meta.sessionId,
    pid: meta.pid,
    name: meta.name || meta.sessionId.slice(0, 8),
    folder: path.basename(meta.cwd || ''),
    kind: meta.kind,
    startedAt: meta.startedAt,
    since: meta.statusUpdatedAt || meta.updatedAt || meta.startedAt,
    state, detail,
    rawStatus: meta.status || '',
    nameSource: meta.nameSource || '',
    lastText: t.lastText.slice(0, 280),
    repo: repoName(work),
    branch,
    pr: mainPr,
    prs,
    prUnhandled, // onbeantwoorde opmerkingen over al zijn open PR's samen
    git: gitWork(work),
    recentFiles: t.recentFiles || [],
    // vastgelopen: drie of meer fouten op rij, of een tool die al een half uur loopt
    stuck: state !== 'working' ? null
      : (t.errorStreak || 0) >= 3 ? { reason: `${t.errorStreak} fouten op rij`, detail: t.lastError || '' }
      : t.pendingTool && t.pendingAt && now - t.pendingAt > 30 * 60 * 1000 ? { reason: `hangt al ${Math.round((now - t.pendingAt) / 60000)} min aan ${t.pendingTool}`, detail: '' }
      : null,
    subagents: t.subagents || 0,
    context: t.context || 0,
    background: meta.status === 'shell',
  };
}

function snapshot() {
  let files = [];
  try { files = fs.readdirSync(SESSIONS).filter((f) => /^\d+\.json$/.test(f)); } catch {}
  const out = [];
  for (const f of files) {
    const meta = readJson(path.join(SESSIONS, f));
    if (!meta?.sessionId || !meta.pid || !alive(meta.pid)) continue;
    noteRepo(meta.cwd);
    try { out.push(sessionState(meta)); } catch (e) { out.push({ id: meta.sessionId, name: meta.name, state: 'coffee', detail: 'onleesbaar', since: meta.startedAt, startedAt: meta.startedAt }); }
  }
  out.sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0));
  recordDay(out);
  for (const s of out) {
    const key = `${s.rawStatus}|${s.state}|${s.detail}`;
    if (lastLogged.get(s.id) !== key) {
      lastLogged.set(s.id, key);
      console.log(new Date().toISOString(), `status=${s.rawStatus}`, s.state, `(${s.detail})`, s.name);
    }
  }
  return { now: Date.now(), sessions: out };
}
const lastLogged = new Map();

// ---------- dagboek: elke statuswissel, in de eigen map data/ (de sessiebestanden blijven onaangeroerd) ----------
const DATA = path.join(HERE, 'data');
const graylogStatus = graylogTv(process.env.GRAYLOG_CONFIG || path.join(DATA, 'graylog.json')); // de tv in de zithoek
const slackStatus = slackUnread(process.env.SLACK_CONFIG || path.join(DATA, 'slack.json')); // de postduif op de vensterbank
fs.mkdirSync(DATA, { recursive: true });
const dayKey = (t = Date.now()) => new Date(t).toLocaleDateString('sv-SE'); // JJJJ-MM-DD, lokale tijd
function loadDay(k) {
  try { return fs.readFileSync(path.join(DATA, k + '.jsonl'), 'utf8').split('\n').filter(Boolean).map((l) => JSON.parse(l)); } catch { return []; }
}
let currentDay = dayKey(), dayEvents = loadDay(currentDay);
const dayState = new Map(); // id -> { state, name } zoals laatst in het dagboek
const prSeen = new Map(); // id -> laatst geziene PR-status (om overgangen te loggen)
for (const e of dayEvents) {
  if (e.pr) { prSeen.set(e.id, e.pr.state); continue; }
  if (e.state === 'gone') dayState.delete(e.id); else dayState.set(e.id, { state: e.state, name: e.name });
}
function logEvent(ev) {
  const k = dayKey(ev.t);
  if (k !== currentDay) { currentDay = k; dayEvents = []; }
  dayEvents.push(ev);
  fs.appendFile(path.join(DATA, k + '.jsonl'), JSON.stringify(ev) + '\n', () => {});
}
function recordDay(list) {
  const now = Date.now(), live = new Set();
  for (const s of list) {
    live.add(s.id);
    const prev = dayState.get(s.id);
    if (!prev || prev.state !== s.state) logEvent({ t: now, id: s.id, name: s.name, state: s.state });
    dayState.set(s.id, { state: s.state, name: s.name });
    // PR-overgangen (bijv. OPEN -> MERGED) komen ook in het dagboek
    if (s.pr) {
      const was = prSeen.get(s.id);
      if (was && was !== s.pr.state) logEvent({ t: now, id: s.id, name: s.name, pr: { number: s.pr.number, state: s.pr.state, title: s.pr.title, url: s.pr.url } });
      prSeen.set(s.id, s.pr.state);
    }
  }
  for (const [id, prev] of dayState) if (!live.has(id)) { logEvent({ t: now, id, name: prev.name, state: 'gone' }); dayState.delete(id); }
}
function dayReport() {
  const now = Date.now(), byId = new Map();
  for (const e of dayEvents) {
    let s = byId.get(e.id);
    if (!s) byId.set(e.id, (s = { id: e.id, name: e.name, segments: [], prs: [], live: dayState.has(e.id), lastSeen: e.t }));
    if (e.name) s.name = e.name;
    s.lastSeen = e.t;
    if (e.pr) { s.prs.push({ ...e.pr, t: e.t }); continue; }
    const last = s.segments.at(-1);
    if (last && last.to == null) last.to = e.t;
    if (e.state !== 'gone') {
      if (last && last.state === e.state && last.to === e.t) last.to = null; // zelfde status loopt door
      else s.segments.push({ state: e.state, from: e.t, to: null });
    }
  }
  const totals = { working: 0, coffee: 0, waiting: 0 };
  for (const s of byId.values()) for (const g of s.segments) totals[g.state] = (totals[g.state] || 0) + ((g.to ?? now) - g.from);
  for (const s of byId.values()) s.tokens = sessionTokens(s.id);
  const commits = commitsToday();
  return { day: currentDay, now, sessions: [...byId.values()], totals, tokens: tokenTotals(), window: tokenWindow(), limits: planLimits(),
    fish: weekFish(), commits: { count: commits.length, last: commits.slice(-5) }, openPrs: myOpenPrs(), rabbit: rabbit.status() };
}
// Je echte plan-limieten: de statusregel (statusline.mjs) schrijft ze naar data/limits.json.
function planLimits() {
  const l = readJson(path.join(DATA, 'limits.json'));
  if (!l) return null;
  const now = Date.now() / 1000;
  const keep = (w) => (w && (!w.resets_at || w.resets_at > now) ? w : null); // verlopen venster = weer 0%
  return { at: l.at, five_hour: keep(l.five_hour), seven_day: keep(l.seven_day) };
}

// ---------- aquarium en commitboom: gemergde PR's van deze week en je commits van vandaag (alleen lezen) ----------
// Elke repo waar een sessie in werkt wordt onthouden (data/repos.json), zodat ook repo's van gesloten sessies meetellen.
const REPOS_FILE = path.join(DATA, 'repos.json');
const repos = new Map(Object.entries(readJson(REPOS_FILE) || {})); // gedeelde .git-map -> een werkmap
const repoNoted = new Set();
function noteRepo(cwd) {
  if (!cwd || repoNoted.has(cwd)) return;
  repoNoted.add(cwd);
  execFile('git', ['-C', cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'], { windowsHide: true, timeout: 10000 }, (err, out) => {
    if (err) return;
    // Windows-paden zijn hoofdletterongevoelig, die van Linux niet.
    let key = out.trim().replace(/\\/g, '/');
    if (process.platform === 'win32') key = key.toLowerCase();
    if (!key || (repos.has(key) && fs.existsSync(repos.get(key)))) return;
    repos.set(key, cwd);
    fs.writeFile(REPOS_FILE, JSON.stringify(Object.fromEntries(repos), null, 1), () => {});
  });
}
const repoDirs = () => [...repos].filter(([, dir]) => fs.existsSync(dir)).map(([key, dir]) => ({ dir, name: path.basename(path.dirname(key)) }));
const weekStart = () => { const d = new Date(); d.setHours(0, 0, 0, 0); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return d; };
let fishCache = { at: 0, loading: false, list: [], n: 0 };
function weekFish() { // gemergde PR's van jou sinds maandag, via gh (zoals de PR-lampjes)
  if (!fishCache.loading && (Date.now() - fishCache.at > 5 * 60 * 1000 || fishCache.n !== repos.size)) { // nieuwe repo: meteen opnieuw
    fishCache.loading = true;
    const since = weekStart().toLocaleDateString('sv-SE'), dirs = repoDirs(), found = new Map(), n = repos.size;
    let left = dirs.length;
    const done = () => { fishCache = { at: Date.now(), loading: false, n, list: [...found.values()].sort((a, b) => String(a.mergedAt).localeCompare(String(b.mergedAt))) }; };
    if (!left) done();
    for (const { dir, name } of dirs) {
      execFile('gh', ['pr', 'list', '--author', '@me', '--state', 'merged', '--search', `merged:>=${since}`, '--limit', '60', '--json', 'number,title,url,additions,deletions,mergedAt'],
        { cwd: dir, windowsHide: true, timeout: 30000, maxBuffer: 4 << 20 }, (err, out) => {
          if (!err) try { for (const p of JSON.parse(out)) found.set(p.url, { number: p.number, title: p.title, url: p.url, repo: name, size: (p.additions || 0) + (p.deletions || 0), mergedAt: p.mergedAt }); } catch {}
          if (--left === 0) done();
        });
    }
  }
  return fishCache.list;
}
// ---------- PR-bord: al je open PR's, in alle repo's, ook zonder sessie (één graphql-zoekopdracht, 2 min gecachet) ----------
const OPEN_PRS_Q = `query{search(query:"is:pr is:open author:@me archived:false", type:ISSUE, first:60){nodes{... on PullRequest{
  number title url isDraft createdAt updatedAt headRefName baseRefName reviewDecision mergeable mergeStateStatus repository{name}
  labels(first:8){nodes{name color}} latestReviews(first:20){nodes{state author{login}}}
  commits(last:1){nodes{commit{statusCheckRollup{contexts(first:60){nodes{__typename ... on CheckRun{name conclusion status} ... on StatusContext{context state}}}}}}}}}}}`;
let openPrCache = { at: 0, loading: false, list: null, gone: [] };
function openPrOf(n) {
  const reviews = n.latestReviews?.nodes || [];
  const who = (st) => reviews.filter((r) => r.state === st).map((r) => r.author?.login || '?');
  return {
    number: n.number, state: 'OPEN', title: n.title, url: n.url, draft: !!n.isDraft, review: n.reviewDecision || null,
    repo: n.repository?.name || '', branch: n.headRefName || '', base: n.baseRefName || '', createdAt: n.createdAt, updatedAt: n.updatedAt,
    conflict: n.mergeable === 'CONFLICTING', mergeState: n.mergeStateStatus || null,
    labels: (n.labels?.nodes || []).map((l) => ({ name: l.name, color: l.color })),
    approvals: who('APPROVED'), changesRequested: who('CHANGES_REQUESTED'), commented: who('COMMENTED'),
    checks: checkSummary(n.commits?.nodes?.[0]?.commit?.statusCheckRollup?.contexts?.nodes),
  };
}
function myOpenPrs() {
  if (!openPrCache.loading && Date.now() - openPrCache.at > 2 * 60 * 1000) {
    openPrCache.loading = true;
    ghRun(['api', 'graphql', '-f', `query=${OPEN_PRS_Q}`], HERE, (err, out) => {
      openPrCache.loading = false; openPrCache.at = Date.now();
      if (err) return; // vorige stand houden
      let list;
      try { list = JSON.parse(out).data.search.nodes.filter((n) => n?.url).map(openPrOf); } catch { return; }
      const open = new Set(list.map((p) => p.url));
      // verdwenen van het bord: gemerged (dan meteen een visje) of gesloten?
      for (const p of openPrCache.list || []) {
        if (open.has(p.url)) continue;
        const g = { url: p.url, state: null, at: Date.now() };
        openPrCache.gone.push(g);
        fishCache.at = 0;
        ghRun(['pr', 'view', p.url, '--json', 'state'], HERE, (e, o) => { try { g.state = JSON.parse(o).state; } catch { g.state = 'UNKNOWN'; } });
      }
      openPrCache.gone = openPrCache.gone.filter((g) => Date.now() - g.at < 15 * 60 * 1000 && !open.has(g.url));
      openPrCache.list = list;
    });
  }
  if (!openPrCache.list) return null;
  return { at: openPrCache.at, list: openPrCache.list.map((p) => ({ ...p, unhandled: prComments(p.url, 3 * 60 * 1000) })), gone: openPrCache.gone };
}
// ---------- CodeRabbit: wanneer is er weer een review vrij, en die dan starten (zie coderabbit.mjs) ----------
const RABBIT_DRY = process.env.RABBIT_DRY === '1'; // testen: niets op GitHub plaatsen, alleen melden in de console
const rabbit = codeRabbit({
  file: path.join(DATA, 'coderabbit.json'),
  list: () => myOpenPrs()?.list.map((p) => ({ url: p.url, owner: p.url.match(PR_URL)?.[1] || '', repo: p.repo, number: p.number, title: p.title, draft: p.draft, facts: commentCache.get(p.url)?.rabbit })),
  refresh: async (url, maxAge) => {
    const c = commentCache.get(url);
    if (c && Date.now() - c.at < maxAge) return c.rabbit;
    if (c?.loading) await c.loading.catch(() => {}); // die vraag was al onderweg en kan net te oud zijn
    return (await loadComments(url)).rabbit;
  },
  post: (url) => new Promise((resolve, reject) => {
    const [, o, r, n] = url.match(PR_URL);
    if (RABBIT_DRY) { console.log(`[droog] zou '${COMMAND}' plaatsen op ${o}/${r}#${n}`); return resolve(); }
    ghRun(['api', '--method', 'POST', `repos/${o}/${r}/issues/${n}/comments`, '-f', `body=${COMMAND}`], HERE, (err) => (err ? reject(err) : resolve()));
  }),
});
// Automatisch starten en de wachtrij lopen door als de pagina dicht is; anders alleen zolang er iemand kijkt.
let daySeenAt = 0;
setInterval(() => { if (rabbit.busy() || Date.now() - daySeenAt < 3 * 60 * 1000) rabbit.tick().catch(() => {}); }, 15 * 1000);
function rabbitAction(req, res) {
  const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
  if (req.headers['x-pixelkantoor'] !== '1') return reply(403, { ok: false, error: 'geweigerd' });
  let body = '';
  req.on('data', (c) => { if (body.length < 4000) body += c; });
  req.on('end', async () => {
    let cmd; try { cmd = JSON.parse(body); } catch { return reply(400, { ok: false, error: 'ongeldige vraag' }); }
    try { reply(200, { ...(await rabbit.act(cmd || {})), rabbit: rabbit.status() }); } catch { reply(500, { ok: false, error: 'dat lukte niet' }); }
  });
}
let commitCache = { at: 0, loading: false, list: [], n: 0 };
function commitsToday() { // jouw commits van vandaag (op auteursdatum, dus een rebase telt niet opnieuw)
  if (!commitCache.loading && (Date.now() - commitCache.at > 60 * 1000 || commitCache.n !== repos.size)) {
    commitCache.loading = true;
    const from = startOfToday(), since = new Date(from).toISOString(), dirs = repoDirs(), found = new Map(), n = repos.size;
    let left = dirs.length;
    const done = () => { commitCache = { at: Date.now(), loading: false, n, list: [...found.values()].sort((a, b) => a.t - b.t) }; };
    if (!left) done();
    const opts = { windowsHide: true, timeout: 20000, maxBuffer: 16 << 20 };
    for (const { dir, name } of dirs) {
      execFile('git', ['-C', dir, 'config', 'user.email'], opts, (e1, email) => {
        const author = (email || '').trim();
        if (e1 || !author) { if (--left === 0) done(); return; }
        execFile('git', ['-C', dir, 'log', '--all', `--since=${since}`, `--author=${author}`, '--format=%H%x09%at%x09%s'], opts, (e2, out) => {
          if (!e2) for (const line of out.split('\n')) {
            const [h, at, ...rest] = line.split('\t'), t = Number(at) * 1000;
            if (h && t >= from) found.set(h, { t, subject: rest.join('\t').slice(0, 120), repo: name });
          }
          if (--left === 0) done();
        });
      });
    }
  }
  return commitCache.list;
}

// ---------- dagrapport: één pagina per dag, per sessie wat er gebeurde ----------
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
function promptsToday(id) {
  const file = findTranscript(id);
  if (!file) return [];
  const since = startOfToday(), out = [];
  for (const line of readTail(file, 40 * 1024 * 1024)) {
    if (!line.includes('"user"')) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.type !== 'user' || o.isSidechain || o.isMeta || typeof o.message?.content !== 'string') continue;
    const t = Date.parse(o.timestamp);
    if (!(t >= since)) continue;
    const text = cleanText(o.message.content);
    if (text) out.push({ t, text: text.slice(0, 300) });
  }
  return out;
}
function reportHtml() {
  const r = dayReport(), hm = (t) => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const dur = (ms) => { const m = Math.round(ms / 60000); return m < 60 ? `${m} min` : `${Math.floor(m / 60)}u ${m % 60}m`; };
  const fmt = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} mln` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n));
  const label = { working: 'typen', coffee: 'pauze', waiting: 'wachten op jou' };
  const color = { working: '#5fd35f', coffee: '#f0b03c', waiting: '#ff4d4d' };
  const start = Math.min(r.now - 3600e3, ...r.sessions.flatMap((s) => s.segments.map((g) => g.from)));
  const span = Math.max(1, r.now - start);
  const sessions = r.sessions.filter((s) => s.segments.length).sort((a, b) => a.segments[0].from - b.segments[0].from);
  const cards = sessions.map((s) => {
    const tot = { working: 0, coffee: 0, waiting: 0 };
    for (const g of s.segments) tot[g.state] += (g.to ?? r.now) - g.from;
    const bar = s.segments.map((g) => `<i style="left:${((g.from - start) / span) * 100}%;width:${Math.max(0.3, (((g.to ?? r.now) - g.from) / span) * 100)}%;background:${color[g.state]}" title="${label[g.state]} ${hm(g.from)}–${g.to ? hm(g.to) : 'nu'}"></i>`).join('');
    const prompts = promptsToday(s.id);
    const merged = s.prs.filter((p) => p.state === 'MERGED');
    return `<section><h2>${esc(s.name)}</h2>
      <p class="meta">${s.live ? 'nog op kantoor' : `naar huis om ${hm(s.lastSeen)}`} · eerste keer gezien ${hm(s.segments[0].from)}</p>
      <div class="bar">${bar}</div>
      <ul class="stats"><li><b>${dur(tot.working)}</b> getypt</li><li><b>${dur(tot.waiting)}</b> op jou gewacht</li><li><b>${dur(tot.coffee)}</b> pauze</li>
      <li><b>${fmt(s.tokens.output)}</b> tokens geschreven, ${fmt(s.tokens.input + s.tokens.cacheRead + s.tokens.cacheWrite)} gelezen</li></ul>
      ${merged.length ? `<p class="prs">Gemerged: ${merged.map((p) => `<a href="${esc(p.url)}">#${p.number}</a> ${esc(p.title)}`).join(', ')}</p>` : ''}
      ${prompts.length ? `<h3>Jouw vragen vandaag (${prompts.length})</h3><ol>${prompts.slice(-15).map((p) => `<li><time>${hm(p.t)}</time> ${esc(p.text)}</li>`).join('')}</ol>` : ''}
    </section>`;
  }).join('');
  const t = r.tokens;
  return `<!DOCTYPE html><html lang="nl"><head><meta charset="utf-8"><title>Dagrapport ${r.day}</title><meta name="viewport" content="width=device-width, initial-scale=1">
<style>
body{margin:0;background:#17132b;color:#f4ecd8;font:14px/1.5 Consolas,"Lucida Console",monospace}
main{max-width:860px;margin:0 auto;padding:32px 20px 60px}
h1{font-size:26px;margin:0 0 4px;text-shadow:3px 3px 0 #0d0b1a}
.sub{color:#c9bfa8;margin:0 0 24px}
.sum{display:flex;gap:10px;flex-wrap:wrap;margin-bottom:28px}
.sum div{background:#2a2546;padding:10px 14px;box-shadow:0 0 0 3px #000}
.sum b{display:block;font-size:20px}
section{background:#2a2546;padding:16px 18px;margin-bottom:18px;box-shadow:0 0 0 3px #000,5px 5px 0 3px #0008}
h2{margin:0;font-size:17px}h3{font-size:13px;margin:14px 0 6px;color:#e8c25a}
.meta{margin:2px 0 10px;color:#c9bfa8;font-size:12px}
.bar{position:relative;height:12px;background:#0d0b1a;box-shadow:0 0 0 1px #000}.bar i{position:absolute;top:0;bottom:0}
.stats{list-style:none;padding:0;margin:10px 0 0;display:flex;gap:16px;flex-wrap:wrap;font-size:12px;color:#c9bfa8}.stats b{color:#f4ecd8}
.prs{font-size:12px}a{color:#7fc8ff}
ol{margin:0;padding-left:22px;font-size:12px;color:#e8e2d0}li{margin:3px 0}time{color:#8f8670;margin-right:6px}
</style></head><body><main>
<h1>Dagrapport ${new Date(r.now).toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' })}</h1>
<p class="sub">Uit het dagboek van het pixelkantoor, bijgewerkt om ${hm(r.now)}.</p>
<div class="sum"><div><b>${sessions.length}</b>sessies</div><div><b>${dur(r.totals.working)}</b>samen getypt</div><div><b>${dur(r.totals.waiting)}</b>op jou gewacht</div>
<div><b>${fmt(t.output)}</b>tokens geschreven</div><div><b>${fmt(t.input + t.cacheRead + t.cacheWrite)}</b>tokens gelezen</div></div>
${cards || '<p>Nog niets gebeurd vandaag.</p>'}
</main></body></html>`;
}

// ---------- tokens: elk antwoord (tijd, sessie, soorten tokens) uit alle transcripts van de laatste 24 uur ----------
const WINDOW_MS = 5 * 3600e3;
const tok = { files: new Map(), seen: new Set(), events: [], scanning: false };
const sessionOfFile = (file) => (path.relative(PROJECTS, file).split(path.sep)[1] || '').replace(/\.jsonl$/, '');
function sumEvents(list) {
  const s = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, answers: 0 };
  for (const e of list) { s.input += e.in; s.output += e.out; s.cacheRead += e.cr; s.cacheWrite += e.cw; s.answers++; }
  return s;
}
const startOfToday = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d.getTime(); };
function tokenTotals() { return { ...sumEvents(tok.events.filter((e) => e.t >= startOfToday())), scanning: tok.scanning }; }
function sessionTokens(id) { return sumEvents(tok.events.filter((e) => e.t >= startOfToday() && e.session === id)); }
// Een venster begint bij het eerste antwoord na het vorige venster en duurt 5 uur (zoals de gebruikslimiet).
function tokenWindow() {
  const now = Date.now(), ev = [...tok.events].sort((a, b) => a.t - b.t);
  const windows = [];
  for (const e of ev) {
    if (!windows.length || e.t >= windows.at(-1).start + WINDOW_MS) windows.push({ start: e.t, events: [] });
    windows.at(-1).events.push(e);
  }
  const weigh = (s) => s.input + s.cacheWrite + s.output; // nieuw gelezen + geschreven (cache-lezen telt niet mee)
  const all = windows.map((w) => ({ start: w.start, ...sumEvents(w.events) }));
  const cur = all.at(-1);
  const active = cur && now < cur.start + WINDOW_MS;
  const peak = Math.max(0, ...(active ? all.slice(0, -1) : all).map(weigh)); // alleen afgeronde vensters
  if (!cur || now >= cur.start + WINDOW_MS) return { start: null, resetAt: null, ...sumEvents([]), weighted: 0, peak, scanning: tok.scanning };
  return { ...cur, resetAt: cur.start + WINDOW_MS, weighted: weigh(cur), peak, scanning: tok.scanning };
}
function scanTokens() {
  const start = { getTime: () => Date.now() - 24 * 3600e3 };
  tok.events = tok.events.filter((e) => e.t >= start.getTime());
  const files = [];
  const walk = (dir, depth) => {
    let entries = [];
    try { entries = fs.readdirSync(dir, { withFileTypes: true }); } catch { return; }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isDirectory()) { if (depth < 4) walk(p, depth + 1); }
      else if (e.name.endsWith('.jsonl')) { try { const st = fs.statSync(p); if (st.mtimeMs >= start.getTime()) files.push([p, st.size]); } catch {} }
    }
  };
  walk(PROJECTS, 0);
  let budget = 24 * 1024 * 1024; // per ronde, zodat de server niet blijft hangen
  tok.scanning = false;
  for (const [file, size] of files) {
    let st = tok.files.get(file);
    if (!st || size < st.offset) { st = { offset: 0, rest: Buffer.alloc(0) }; tok.files.set(file, st); }
    if (st.offset >= size) continue;
    if (budget <= 0) { tok.scanning = true; break; }
    const len = Math.min(size - st.offset, budget);
    const buf = Buffer.alloc(len);
    const fd = fs.openSync(file, 'r');
    try { fs.readSync(fd, buf, 0, len, st.offset); } finally { fs.closeSync(fd); }
    st.offset += len; budget -= len;
    const all = Buffer.concat([st.rest, buf]);
    const cut = all.lastIndexOf(10); // laatste '\n'
    st.rest = cut >= 0 ? all.subarray(cut + 1) : all;
    if (cut < 0) continue;
    for (const line of all.subarray(0, cut).toString('utf8').split('\n')) {
      if (!line.includes('"usage"')) continue;
      let o; try { o = JSON.parse(line); } catch { continue; }
      const u = o.message?.usage;
      if (o.type !== 'assistant' || !u || !(Date.parse(o.timestamp) >= start.getTime())) continue;
      const id = o.message.id || o.requestId || o.uuid;
      if (tok.seen.has(id)) continue; // één antwoord staat over meerdere regels verspreid
      tok.seen.add(id);
      tok.events.push({ t: Date.parse(o.timestamp), session: sessionOfFile(file), in: u.input_tokens || 0, out: u.output_tokens || 0, cr: u.cache_read_input_tokens || 0, cw: u.cache_creation_input_tokens || 0 });
    }
  }
}
setInterval(() => { try { scanTokens(); } catch {} }, 5000);
setTimeout(() => { try { scanTokens(); } catch {} }, 500);

// Ook zonder open pagina elke 2 seconden kijken, zodat het logboek korte statussen vangt.
setInterval(() => { try { snapshot(); } catch {} }, 2000);

// Meekijken op het scherm (3D): de laatste regels van de chat, alleen gelezen uit het transcript.
function cleanText(s) {
  return String(s || '')
    .replace(/<(system-reminder|command-[a-z-]+|local-command-[a-z-]+|task-notification|user-prompt-submit-hook)[^>]*>[\s\S]*?<\/\1>/g, '')
    .replace(/<pasted_content[^>]*>[\s\S]*?(<\/pasted_content>|$)/g, '[geplakte tekst] ')
    .replace(/\r/g, '').trim();
}
function toolSummary(name, input = {}) {
  const v = input.command ?? input.description ?? input.file_path ?? input.pattern ?? input.url ?? input.query ?? input.prompt ?? input.skill ?? '';
  return String(v).replace(/\s+/g, ' ').slice(0, 160);
}
function resultText(content) {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) return content.map((c) => (c.type === 'text' ? c.text : c.type === 'image' ? '[afbeelding]' : '')).join('\n');
  return '';
}
function transcriptItems(file, max = 60) {
  const items = [];
  for (const line of readTail(file, 4 * 1024 * 1024)) {
    if (!line.trim()) continue;
    let o; try { o = JSON.parse(line); } catch { continue; }
    if (o.isSidechain || (o.type !== 'user' && o.type !== 'assistant')) continue;
    const content = o.message?.content;
    const at = Date.parse(o.timestamp) || 0;
    if (o.type === 'user') {
      if (typeof content === 'string') { const t = cleanText(content); if (t && !o.isMeta) items.push({ role: 'user', text: t.slice(0, 1500), at }); continue; }
      if (!Array.isArray(content)) continue;
      for (const c of content) {
        if (c.type === 'text' && !o.isMeta) { const t = cleanText(c.text); if (t) items.push({ role: 'user', text: t.slice(0, 1500), at }); }
        if (c.type === 'tool_result') items.push({ role: 'result', text: cleanText(resultText(c.content)).slice(0, 400), error: !!c.is_error, at });
      }
    } else if (Array.isArray(content)) {
      for (const c of content) {
        if (c.type === 'text' && c.text.trim()) items.push({ role: 'assistant', text: c.text.trim().slice(0, 2500), at });
        if (c.type === 'tool_use') items.push({ role: 'tool', name: c.name, text: toolSummary(c.name, c.input), at });
      }
    }
  }
  return items.slice(-max);
}
function sendTranscript(req, res) {
  const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' }); res.end(JSON.stringify(body)); };
  if (req.headers['x-pixelkantoor'] !== '1') return reply(403, { ok: false, error: 'geweigerd' });
  const q = new URL(req.url, 'http://x').searchParams;
  // live sessie op pid, of een sessie die vandaag in het dagboek staat (de kapstok) op id
  let id = null;
  if (q.get('pid')) id = snapshot().sessions.find((s) => s.pid === Number(q.get('pid')))?.id;
  else if (q.get('id') && dayEvents.some((e) => e.id === q.get('id'))) id = q.get('id');
  if (!id) return reply(404, { ok: false, error: 'sessie niet gevonden' });
  const file = findTranscript(id);
  reply(200, { ok: true, items: file ? transcriptItems(file) : [] });
}

// Klik op een bureau: breng het terminalvenster van die sessie naar voren.
// Alleen met de eigen header (een andere website kan die niet meesturen zonder CORS-toestemming)
// en alleen voor pids van sessies die nu live zijn.
function focusSession(req, res) {
  const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
  if (req.headers['x-pixelkantoor'] !== '1') return reply(403, { ok: false, error: 'geweigerd' });
  const pid = Number(new URL(req.url, 'http://x').searchParams.get('pid'));
  const session = snapshot().sessions.find((s) => s.pid === pid);
  if (!session) return reply(404, { ok: false, error: 'sessie niet gevonden' });
  // Een naam die alleen uit de map is afgeleid (documents-49) staat nergens op een tabblad.
  const name = session.nameSource !== 'derived' ? session.name : '';
  focusWindow({ pid, folder: session.folder, name }, (err, result) => {
    if (err) return reply(500, { ok: false, error: 'focus mislukt' });
    reply(200, result);
  });
}

// Versie 2 (3D): bestanden uit de map 3d/, niets daarbuiten.
const STATIC_ROOT = path.join(HERE, '3d');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.png': 'image/png', '.txt': 'text/plain; charset=utf-8' };
function serveStatic(req, res) {
  let rel = decodeURIComponent(new URL(req.url, 'http://x').pathname.slice('/3d/'.length)) || 'index.html';
  const file = path.resolve(STATIC_ROOT, rel);
  if (!file.startsWith(STATIC_ROOT + path.sep) || !fs.existsSync(file) || !fs.statSync(file).isFile()) {
    res.writeHead(404); return res.end();
  }
  res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
  fs.createReadStream(file).pipe(res);
}

// Klik op de lege plek: nieuwe terminal met claude in Documenten (of de thuismap als die er niet is).
const DOCUMENTS = fs.existsSync(path.join(os.homedir(), 'Documents')) ? path.join(os.homedir(), 'Documents') : os.homedir();
let lastNew = 0;
function newSession(req, res) {
  const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json; charset=utf-8' }); res.end(JSON.stringify(body)); };
  if (req.headers['x-pixelkantoor'] !== '1') return reply(403, { ok: false, error: 'geweigerd' });
  if (Date.now() - lastNew < 3000) return reply(429, { ok: false, error: 'even geduld' });
  lastNew = Date.now();
  openNewSession(DOCUMENTS, (err, terminal) => {
    if (err) return reply(500, { ok: false, error: `terminal starten mislukt (${err.message})` });
    reply(200, { ok: true, terminal });
  });
}

http.createServer((req, res) => {
  if (req.method === 'POST' && req.url.startsWith('/api/new')) {
    newSession(req, res);
  } else if (req.url.startsWith('/api/transcript')) {
    sendTranscript(req, res);
  } else if (req.method === 'POST' && req.url === '/api/clientlog') { // fouten uit de 3D-pagina, voor het debuggen
    if (req.headers['x-pixelkantoor'] !== '1') { res.writeHead(403); return res.end(); }
    let body = '';
    req.on('data', (c) => { if (body.length < 8000) body += c; });
    req.on('end', () => {
      fs.appendFile(path.join(DATA, 'client-errors.log'), `${new Date().toISOString()} ${req.headers['user-agent'] || ''}\n${body.slice(0, 4000)}\n\n`, () => {});
      res.writeHead(204); res.end();
    });
  } else if (req.method === 'POST' && req.url.startsWith('/api/focus')) {
    focusSession(req, res);
  } else if (req.url === '/report' || req.url.startsWith('/report?')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(reportHtml());
  } else if (req.method === 'POST' && req.url === '/api/coderabbit') {
    rabbitAction(req, res);
  } else if (req.url.startsWith('/api/day')) {
    daySeenAt = Date.now();
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(dayReport()));
  } else if (req.url.startsWith('/api/graylog')) {
    if (req.headers['x-pixelkantoor'] !== '1') { res.writeHead(403); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(graylogStatus()));
  } else if (req.url === '/api/slack') {
    if (req.headers['x-pixelkantoor'] !== '1') { res.writeHead(403); return res.end(); }
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(slackStatus()));
  } else if (req.url.startsWith('/api/sessions')) {
    res.writeHead(200, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(snapshot()));
  } else if (req.url === '/3d' || req.url.startsWith('/3d?')) {
    res.writeHead(302, { location: '/3d/' + req.url.slice(3) }); res.end();
  } else if (req.url.startsWith('/3d/')) {
    serveStatic(req, res);
  } else if (req.url === '/favicon.ico') {
    res.writeHead(200, { 'content-type': 'image/x-icon', 'cache-control': 'max-age=86400' });
    fs.createReadStream(path.join(HERE, 'pixelkantoor.ico')).pipe(res);
  } else if (req.url === '/' || req.url.startsWith('/?')) {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    res.end(fs.readFileSync(path.join(HERE, 'index.html')));
  } else {
    res.writeHead(404); res.end();
  }
}).listen(PORT, '127.0.0.1', () => console.log(`Pixelkantoor: http://localhost:${PORT}`));
