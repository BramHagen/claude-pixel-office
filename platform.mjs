// Alles wat per besturingssysteem verschilt: de procestabel, een venster naar voren halen en een
// nieuwe terminal met claude openen. server.mjs roept alleen deze functies aan.
//   Windows: PowerShell, focus.ps1 en Windows Terminal.
//   Linux/macOS: `ps` voor de procestabel. Focussen werkt onder sway. Een nieuwe sessie opent in de
//   eerste bekende terminal op het PATH, of in PIXEL_TERMINAL (bijv. "foot -D {dir} claude").
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFile, spawn } from 'node:child_process';

const IS_WIN = process.platform === 'win32';
const HERE = path.dirname(fileURLToPath(import.meta.url));

// Map pid -> { ppid, created (ms) }.
export function listProcesses(cb) {
  if (IS_WIN) {
    const ps = "Get-CimInstance Win32_Process | ForEach-Object { '{0} {1} {2}' -f $_.ProcessId, $_.ParentProcessId, $_.CreationDate.ToUniversalTime().ToString('o') }";
    return execFile('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], { windowsHide: true, maxBuffer: 8 << 20 }, (err, out) => {
      if (err) return cb(err);
      const table = new Map();
      for (const line of out.split(/\r?\n/)) {
        const [pid, ppid, created] = line.trim().split(' ');
        if (pid) table.set(Number(pid), { ppid: Number(ppid), created: Date.parse(created) });
      }
      cb(null, table);
    });
  }
  // lstart is bijv. "Fri Dec 11 09:03:25 2026", in lokale tijd; LC_ALL=C houdt het Engels.
  execFile('ps', ['-A', '-o', 'pid=,ppid=,lstart='], { env: { ...process.env, LC_ALL: 'C' }, maxBuffer: 8 << 20 }, (err, out) => {
    if (err) return cb(err);
    const table = new Map();
    for (const line of out.split('\n')) {
      const m = line.match(/^\s*(\d+)\s+(\d+)\s+(.+?)\s*$/);
      if (m) table.set(Number(m[1]), { ppid: Number(m[2]), created: Date.parse(m[3]) });
    }
    cb(null, table);
  });
}

// Brengt het venster van de terminal waarin pid draait naar voren.
// cb(err, { ok, host, title, tab }) met dezelfde velden die focus.ps1 teruggeeft.
export function focusWindow({ pid, folder, name }, cb) {
  if (IS_WIN) {
    const args = ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', path.join(HERE, 'focus.ps1'), '-SessionPid', String(pid)];
    if (folder) args.push('-Hint', folder);
    if (name) args.push('-Name', name);
    return execFile('powershell.exe', args, { windowsHide: true, timeout: 15000 }, (err, out) => {
      if (err) return cb(err);
      try { cb(null, JSON.parse(out.trim())); } catch (e) { cb(e); }
    });
  }
  if (process.env.SWAYSOCK) return focusSway({ pid, folder, name }, cb);
  cb(null, { ok: false, error: 'focussen kan (nog) niet op dit systeem' });
}

function focusSway({ pid, folder, name }, cb) {
  listProcesses((err, procs) => {
    if (err) return cb(err);
    execFile('swaymsg', ['-t', 'get_tree'], { maxBuffer: 16 << 20 }, (err2, out) => {
      if (err2) return cb(err2);
      const windows = new Map(); // pid -> [{ id, title, app }]
      (function walk(n) {
        if (n.pid && (n.type === 'con' || n.type === 'floating_con')) {
          if (!windows.has(n.pid)) windows.set(n.pid, []);
          windows.get(n.pid).push({ id: n.id, title: n.name || '', app: n.app_id || n.window_properties?.class || '' });
        }
        for (const c of [...(n.nodes || []), ...(n.floating_nodes || [])]) walk(c);
      })(JSON.parse(out));

      // Vanaf claude omhoog tot een proces met vensters. Een ouder die na het kind gestart is, is een hergebruikt pid.
      let id = pid, prev = null, wins = null;
      for (let i = 0; i < 8 && procs.has(id); i++) {
        if (windows.has(id)) { wins = windows.get(id); break; }
        const parent = procs.get(id).ppid;
        if (!procs.has(parent) || procs.get(parent).created > procs.get(id).created) break;
        prev = id; id = parent;
      }
      if (!wins) return cb(null, { ok: false, error: 'geen venster gevonden' });

      // Eén terminalproces heeft vaak meerdere vensters. Kies op sessienaam; anders op volgorde:
      // heeft elk venster één direct kind, dan horen kinderen (op starttijd) en vensters (op id) bij elkaar.
      const has = (s) => s && wins.find((w) => w.title.toLowerCase().includes(s.toLowerCase()));
      const byOrder = () => {
        if (!prev || wins.length < 2) return null;
        const kids = [...procs].filter(([, p]) => p.ppid === id && p.created >= procs.get(id).created)
          .sort((x, y) => x[1].created - y[1].created || x[0] - y[0]).map(([k]) => k);
        if (kids.length !== wins.length) return null;
        return [...wins].sort((x, y) => x.id - y.id)[kids.indexOf(prev)];
      };
      const pick = has(name) || byOrder() || has(folder) || wins[0];
      execFile('swaymsg', [`[con_id=${pick.id}]`, 'focus'], (err3) => {
        cb(null, { ok: !err3, host: pick.app, title: pick.title, tab: 'tabblad niet te kiezen' });
      });
    });
  });
}

// Terminals die we kennen, met hoe je ze in een map met een commando start.
const TERMINALS = [
  ['foot', (dir) => ['-D', dir, 'claude']],
  ['kitty', (dir) => ['--directory', dir, 'claude']],
  ['alacritty', (dir) => ['--working-directory', dir, '-e', 'claude']],
  ['wezterm', (dir) => ['start', '--cwd', dir, 'claude']],
  ['gnome-terminal', (dir) => ['--working-directory', dir, '--', 'claude']],
  ['konsole', (dir) => ['--workdir', dir, '-e', 'claude']],
  ['xfce4-terminal', (dir) => ['--working-directory', dir, '-x', 'claude']],
  ['xterm', () => ['-e', 'claude']],
];
const onPath = (cmd) => (process.env.PATH || '').split(path.delimiter).some((d) => fs.existsSync(path.join(d, cmd)));

// Opent een nieuwe terminal met claude in dir. cb(err, terminalnaam).
export function openNewSession(dir, cb) {
  if (IS_WIN) {
    return execFile('wt.exe', ['-w', '0', 'new-tab', '-d', dir, 'powershell.exe', '-NoExit', '-Command', 'claude'], { windowsHide: false }, (err) => cb(err, 'Windows Terminal'));
  }
  let cmd, args;
  if (process.env.PIXEL_TERMINAL) {
    [cmd, ...args] = process.env.PIXEL_TERMINAL.split(/\s+/).map((a) => a.replaceAll('{dir}', dir));
  } else {
    const found = TERMINALS.find(([t]) => onPath(t));
    if (!found) return cb(new Error('geen terminal gevonden; zet PIXEL_TERMINAL'));
    cmd = found[0]; args = found[1](dir);
  }
  // Los van de server, zodat de terminal blijft als de server stopt.
  const child = spawn(cmd, args, { cwd: dir, detached: true, stdio: 'ignore' });
  child.on('error', (err) => cb(err));
  child.on('spawn', () => { child.unref(); cb(null, path.basename(cmd)); });
}
