// Pixelkantoor 3D — dezelfde gegevens als de 2D-versie, nu als een opengewerkt kantoor.
// Werkt een sessie: zit hij te typen. Wacht hij op jou: staat hij te zwaaien aan zijn bureau.
// Is hij klaar: dan loopt hij rond (koffie, water, eten, kletsen, bank, raam).
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

const REFRESH = 5;
const DEMO = new URLSearchParams(location.search).has('demo');
const COLS = 3; // bureaus in een blok van 3 bij 3
const FW = 17.9;              // breedte van de vloer (rechts tegen de koelkast)
const OFFICE_W = 8.6;         // tot hier staan de bureaus (daarna keuken, zithoek en spelletjes)
const KITCHEN_X = 11.6;       // keukentegels vanaf hier (net links van de waterkoeler)
const DIVX = 8.45;            // de boekenkast als scheiding
const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

const C = {
  void: '#17132b', wall: '#2a2546', wallDeep: '#1d1934', stripe: '#312b52', ink: '#0d0b1a', paper: '#f4ecd8',
  oak: '#c58b4f', oakLight: '#d9a066', oakDark: '#8b5a2b', oakFront: '#a0693a', brass: '#e8c25a',
  green: '#5fd35f', amber: '#f0b03c', red: '#ff4d4d', steel: '#9aa3b5', steelLight: '#c8d0e0',
  plant: '#4caf50', plantDark: '#3d8f40', pot: '#b5563a', base: '#3b2c22',
};
const STATE_COLOR = { working: C.green, coffee: C.amber, waiting: C.red };
const STATE_TEXT = { working: 'typt', coffee: 'pauze', waiting: 'wacht op jou' };

// ---------- kleine hulpjes ----------
const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
function weighted(list) {
  const total = list.reduce((s, [, w]) => s + w, 0);
  let r = Math.random() * total;
  for (const [v, w] of list) if ((r -= w) <= 0) return v;
  return list[list.length - 1][0];
}
function lerpAngle(a, b, t) {
  let d = ((b - a + Math.PI) % (Math.PI * 2)) - Math.PI;
  if (d < -Math.PI) d += Math.PI * 2;
  return a + d * t;
}
const faceTo = (from, to) => Math.atan2(to.x - from.x, to.z - from.z);

// Zelfde uiterlijk per sessie als in de 2D-versie.
const SKIN = ['#f5d0a9', '#e8b48a', '#c98e62', '#a86f45', '#7a4b2c', '#ffe0c0'];
const HAIR = ['#2b1d14', '#5a3a22', '#c9a14a', '#8b2f1f', '#1c1c2c', '#d9d9d9', '#6b4a8b'];
const SHIRT = ['#3f7fd8', '#d84f6a', '#3fae7a', '#e09a2f', '#8a5cd8', '#2fb5c2', '#d8d04f', '#e06f3a'];
const PANTS = ['#2d3a5a', '#3a3a44', '#4a3b2a', '#26324a'];
function hash(s) { let h = 2166136261; for (const c of s) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }
function lookFor(id) {
  const h = hash(id);
  return { skin: SKIN[h % SKIN.length], hair: HAIR[(h >>> 4) % HAIR.length], shirt: SHIRT[(h >>> 8) % SHIRT.length], pants: PANTS[(h >>> 12) % PANTS.length], seed: h % 97 };
}
function shade(hex, f) {
  const n = parseInt(hex.slice(1), 16);
  return '#' + [n >> 16, (n >> 8) & 255, n & 255].map((v) => clamp(Math.round(v * f), 0, 255).toString(16).padStart(2, '0')).join('');
}
const FILLER = new Set(['for', 'the', 'and', 'of', 'a', 'an', 'to', 'in', 'on', 'with', 'voor', 'de', 'het', 'een', 'en', 'van', 'met', 'op']);
function shortName(name) {
  const words = String(name || '').split(/\s+/).filter((w) => w && !FILLER.has(w.toLowerCase()));
  let out = '';
  for (const w of words) { const next = out ? `${out} ${w}` : w; if (out && next.length > 14) break; out = next; }
  return out || '?';
}
function ago(ms) {
  const s = Math.max(0, Math.round(ms / 1000));
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  return `${Math.floor(m / 60)}u ${m % 60}m`;
}

// ---------- instellingen (menu linksonder), bewaard in deze browser ----------
// Alles staat standaard aan. 'repos' bewaart per projectmap het hoofddeksel en de kleuren.
const SETTINGS_KEY = 'pk3d-settings';
const SETTING_DEFAULTS = {
  labels: true, talk: true, xmas: 'auto', xmasHats: true, holidays: true, snacks: true,
  lamp: true, ring: true, holo: true, prLight: true, prComments: true, papers: true, tray: true, trayWarn: true, phone: true, rack: true, deskMug: true, sparks: true,
  hats: true, badges: true, interns: true, waitRank: true, stuck: true, urgent: true, celebrate: true, doze: true,
  help: true, pong: true, pool: true, darts: true, pizza: true, planes: true, dice: true, aquarium: true, commitTree: true, prBoard: true, prBoardNotify: true, rabbit: true, rabbitNotify: true, slack: true, slackNotify: false, graylogTv: true, graylogAlarm: true, graylogPanic: true, drill: true, plants: true, spills: true, cat: true, roomba: true,
};
let settings = (() => {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY) || 'null'); } catch {}
  if (!s) { // eerste keer: neem de oude kerstknop over
    s = {};
    try { const x = JSON.parse(localStorage.getItem('pk3d-xmas') || 'null'); if (x && Date.now() - x.at < 40 * 864e5) s.xmas = x.on ? 'on' : 'off'; } catch {}
  }
  return { ...SETTING_DEFAULTS, ...s, repos: { ...(s.repos || {}) }, seenRepos: [...(s.seenRepos || [])] };
})();
const on = (k) => settings[k] !== false;
function saveSettings() { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch {} }
const repoSetting = (folder) => settings.repos[folder || '?'] || {};
// de repo waarin een sessie echt werkt (de server leest dat uit het transcript); anders de map waarin hij startte
const repoOf = (s) => s?.repo || s?.folder || '';

// ---------- materialen en blokjes ----------
const matCache = new Map();
function mat(color) {
  let m = matCache.get(color);
  if (!m) { m = new THREE.MeshLambertMaterial({ color }); matCache.set(color, m); }
  return m;
}
const geoCache = new Map();
function geo(w, h, d) {
  const k = `${w}|${h}|${d}`;
  let g = geoCache.get(k);
  if (!g) { g = new THREE.BoxGeometry(w, h, d); geoCache.set(k, g); }
  return g;
}
function box(parent, w, h, d, color, x, y, z, o = {}) {
  const m = new THREE.Mesh(geo(w, h, d), o.material || mat(color));
  m.position.set(x, y, z);
  m.castShadow = o.cast !== false;
  m.receiveShadow = o.receive !== false;
  parent.add(m);
  return m;
}
function cyl(parent, r, h, color, x, y, z, seg = 10, material) {
  const m = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, seg), material || mat(color));
  m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true;
  parent.add(m);
  return m;
}
const glow = (color, intensity = 1) => new THREE.MeshLambertMaterial({ color: '#111', emissive: new THREE.Color(color), emissiveIntensity: intensity });
function canvasTexture(w, h, draw, smooth = false) {
  const cv = document.createElement('canvas'); cv.width = w; cv.height = h;
  const ctx = cv.getContext('2d');
  draw(ctx, w, h);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  if (smooth) { tex.magFilter = THREE.LinearFilter; tex.minFilter = THREE.LinearMipmapLinearFilter; tex.generateMipmaps = true; tex.anisotropy = 4; }
  else { tex.magFilter = THREE.NearestFilter; tex.minFilter = THREE.NearestFilter; tex.generateMipmaps = false; }
  return { tex, ctx, cv };
}
function plane(parent, w, h, material, x, y, z, rotX = 0, rotY = 0) {
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), material);
  m.position.set(x, y, z); m.rotation.set(rotX, rotY, 0); m.receiveShadow = true;
  parent.add(m);
  return m;
}

// ---------- renderer, camera, licht ----------
const canvas = document.getElementById('c');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance',
  preserveDrawingBuffer: new URLSearchParams(location.search).has('tick') });
renderer.shadowMap.enabled = true;
renderer.shadowMap.type = THREE.PCFShadowMap;
const scene = new THREE.Scene();
scene.background = new THREE.Color(C.void);

const camera = new THREE.OrthographicCamera(-10, 10, 10, -10, 0.1, 400);
const fpCam = new THREE.PerspectiveCamera(72, innerWidth / innerHeight, 0.05, 80); // meelopen
const controls = new OrbitControls(camera, canvas);
controls.enableDamping = !reduceMotion;
controls.dampingFactor = 0.12;
controls.minPolarAngle = 0.35; controls.maxPolarAngle = 1.2;
controls.minAzimuthAngle = 0.05; controls.maxAzimuthAngle = Math.PI / 2 - 0.05;
controls.minZoom = 0.6; controls.maxZoom = 3.5;
controls.screenSpacePanning = true;

let pixels = localStorage.getItem('pk3d-pixels') !== 'off';
let viewSize = 15;
function resize() {
  const w = innerWidth, h = innerHeight, a = w / h;
  // ingezoomd altijd scherp, anders is de tekst op het bord niet te lezen
  renderer.setPixelRatio(pixels && (!focus || focus.kind === 'fp') ? 0.5 : Math.min(devicePixelRatio, 2));
  renderer.setSize(w, h, false);
  fpCam.aspect = a; fpCam.updateProjectionMatrix();
  // met de lijst open schuift het kantoor iets naar links, zodat de keuken vrij blijft
  const rosterOpen = !focus && !document.getElementById('roster')?.classList.contains('closed') && w > 760;
  const shift = rosterOpen ? (160 / w) * viewSize * a : 0;
  camera.left = -viewSize * a / 2 + shift; camera.right = viewSize * a / 2 + shift;
  camera.top = viewSize / 2; camera.bottom = -viewSize / 2;
  camera.updateProjectionMatrix();
  if (focus && focus.kind !== 'fp' && !focus.anim) applyView(focusView(focus.kind));
}
addEventListener('resize', resize);

const hemi = new THREE.HemisphereLight('#cfc8ff', '#4a3324', 1.4);
scene.add(hemi);
const sun = new THREE.DirectionalLight('#ffe6c4', 2.0);
sun.castShadow = true;
sun.shadow.mapSize.set(2048, 2048);
sun.shadow.bias = -0.0008;
scene.add(sun, sun.target);
const lampLight = new THREE.PointLight('#ffb35c', 0, 7, 1.6);
scene.add(lampLight);

// ---------- het kantoor bouwen ----------
let env = null, FD = 11, rows = 0;
let nav = null;
const desks = [];
const obstacles = [];
const machines = {};
const SPOT = {};
const CHAT_PAIRS = [];
const SOFA_Z = 10.225; // de bank tegenover de tv, twee vloerplanken (2 x 0.3125) achter het kleed
let windowTex = null, clockTex = null, boardTex = null, wallPickables = [];
// Plekken aan de muur om op in te zoomen (midden van het vlak en welke kant het op kijkt).
const WALL_ITEMS = {
  // de z van alles op de linkermuur zet layoutLeftWall() bij het bouwen
  board: { center: new THREE.Vector3(0.065, 1.8, 5.1), normal: new THREE.Vector3(1, 0, 0), w: 2.0, h: 1.25, title: 'Whiteboard' },
  prBoard: { center: new THREE.Vector3(0.06, 1.8, 8.75), normal: new THREE.Vector3(1, 0, 0), w: 1.9, h: 1.15, title: 'PR-bord' }, // kurk; met de lijst 2.0 x 1.25
  clock: { center: new THREE.Vector3(5.2, 1.78, 0.04), normal: new THREE.Vector3(0, 0, 1), w: 0.62, h: 0.62, title: 'Klok' },
  neon: { center: new THREE.Vector3(0.075, 1.8, 2.28), normal: new THREE.Vector3(1, 0, 0), w: 2.0, h: 1.25, title: 'AdCalls' },
  awards: { center: new THREE.Vector3(9.45, 1.75, 0.052), normal: new THREE.Vector3(0, 0, 1), w: 1.0, h: 0.8, title: 'Kantoorprijzen' },
  tokens: { center: new THREE.Vector3(5.2, 2.5, 0.058), normal: new THREE.Vector3(0, 0, 1), w: 1.3, h: 0.3, title: '5-uursvenster' }, // tussen de ramen, boven de klok
  coats: { center: new THREE.Vector3(0.24, 1.2, 0.3), normal: new THREE.Vector3(1, 0, 1).normalize(), w: 0.7, h: 1.9, title: 'Kapstok' },
  legend: { center: new THREE.Vector3(11.6, 2.0, 0.052), normal: new THREE.Vector3(0, 0, 1), w: 0.95, h: 0.65, title: 'Legenda' },
  // de dev-posters op de linkermuur
  posterDeploy: { center: new THREE.Vector3(0.052, 1.8, 6.78), normal: new THREE.Vector3(1, 0, 0), w: 0.62, h: 0.9, title: 'Niet deployen op vrijdag', poster: true },
  posterMachine: { center: new THREE.Vector3(0.052, 1.8, 3.7), normal: new THREE.Vector3(1, 0, 0), w: 0.62, h: 0.9, title: 'Werkt op mijn machine', poster: true },
  posterFeature: { center: new THREE.Vector3(0.052, 1.8, 0.85), normal: new THREE.Vector3(1, 0, 0), w: 0.62, h: 0.9, title: 'Geen bug, maar een feature', poster: true },
  posterHard: { center: new THREE.Vector3(0.052, 1.8, 10.7), normal: new THREE.Vector3(1, 0, 0), w: 0.62, h: 0.9, title: 'Er zijn 2 moeilijke dingen', poster: true },
  aquarium: { center: new THREE.Vector3(17.25, 1.07, 8.35), normal: new THREE.Vector3(-1, 0, 0), w: 1.3, h: 0.6, title: 'Aquarium', poster: true },
  commitTree: { center: new THREE.Vector3(8.45, 0.7, 11), normal: new THREE.Vector3(1, 0, 1).normalize(), w: 0.55, h: 0.95, title: 'Commitboom', poster: true },
  graylog: { center: new THREE.Vector3(14.2, 1.13, 6.05), normal: new THREE.Vector3(0, 0, 1), w: 1.9, h: 1.07, title: 'Graylog', poster: true },
  dartboard: { center: new THREE.Vector3(10.52, 1.72, 0.06), normal: new THREE.Vector3(0, 0, 1), w: 0.6, h: 0.6, title: 'Dartbord', poster: true },
};
// Linkermuur: vier posters en drie even grote borden (neon, whiteboard, PR-bord), overal dezelfde ruimte ertussen.
const WALL_BOARD = { w: 2.0, h: 1.25, y: 1.8 };
const LEFT_WALL = [['posterFeature', 0.62], ['neon', WALL_BOARD.w], ['posterMachine', 0.62], ['board', WALL_BOARD.w], ['posterDeploy', 0.62], ['prBoard', WALL_BOARD.w], ['posterHard', 0.62]];
function layoutLeftWall() { // van na de kapstok tot voor de plant in de hoek; de muur groeit mee met het aantal rijen
  const from = 0.62, to = FD - 0.7, used = LEFT_WALL.reduce((sum, [, w]) => sum + w, 0), gap = (to - from - used) / (LEFT_WALL.length + 1);
  let z = from + gap;
  for (const [kind, w] of LEFT_WALL) { WALL_ITEMS[kind].center.z = z + w / 2; z += w + gap; }
  NEON.z = WALL_ITEMS.neon.center.z;
}
let focus = null; // ingezoomd: whiteboard, klok, scherm van een agent, of meelopen (fp)
// Eén gedeeld beeldscherm-plaatje: de chat van de agent waar je naar kijkt.
const screenTex = canvasTexture(1024, 652, () => {}, true);
const screenViewMat = new THREE.MeshBasicMaterial({ map: screenTex.tex });

function planks(w, d, light) {
  const { tex } = canvasTexture(64, 64, (ctx) => {
    const a = light ? '#8a6a4f' : '#6b5140', b = light ? '#7a5c43' : '#5b4636', seam = light ? '#5b4636' : '#45342a';
    for (let r = 0; r < 8; r++) {
      ctx.fillStyle = r % 2 ? a : b; ctx.fillRect(0, r * 8, 64, 8);
      ctx.fillStyle = seam; ctx.fillRect(0, r * 8 + 7, 64, 1);
      const off = (r * 23) % 64; ctx.fillRect(off, r * 8, 1, 7); ctx.fillRect((off + 32) % 64, r * 8, 1, 7);
    }
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(w / 2.5, d / 2.5);
  return new THREE.MeshLambertMaterial({ map: tex });
}
function tiles(w, d) {
  const { tex } = canvasTexture(16, 16, (ctx) => {
    ctx.fillStyle = '#d9d4c7'; ctx.fillRect(0, 0, 16, 16);
    ctx.fillStyle = '#b9b2a2'; ctx.fillRect(0, 0, 8, 8); ctx.fillRect(8, 8, 8, 8);
  });
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(w / 1.2, d / 1.2);
  return new THREE.MeshLambertMaterial({ map: tex });
}

function drawWindow(ctx, w, h) {
  const now = new Date(), hr = now.getHours() + now.getMinutes() / 60;
  const day = Math.min(smooth(8, 9.5, hr), 1 - smooth(16, 17.5, hr));
  const dusk = Math.max(0, 1 - Math.abs(hr - 16.8) / 1.2) + Math.max(0, 1 - Math.abs(hr - 8.6) / 1.0);
  const sky = new THREE.Color('#141a3a').lerp(new THREE.Color('#8fcfff'), day).lerp(new THREE.Color('#f39a5b'), clamp(dusk * 0.55, 0, 0.55));
  const g = ctx.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, '#' + sky.clone().multiplyScalar(0.8).getHexString());
  g.addColorStop(1, '#' + sky.getHexString());
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  // zon of maan
  ctx.fillStyle = day > 0.3 ? '#fff4c8' : '#e8ecff';
  ctx.fillRect(Math.round(w * 0.78), 6, 6, 6);
  // skyline met vaste vormen
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  const bld = new THREE.Color('#232a52').lerp(new THREE.Color('#6f84ad'), day);
  for (let x = 0; x < w;) {
    const bw = 6 + Math.floor(rnd() * 10), bh = 10 + Math.floor(rnd() * 22);
    ctx.fillStyle = '#' + bld.getHexString(); ctx.fillRect(x, h - bh, bw, bh);
    for (let wy = h - bh + 3; wy < h - 2; wy += 4) for (let wx = x + 2; wx < x + bw - 2; wx += 3) {
      if (rnd() < (day > 0.5 ? 0.08 : 0.45)) { ctx.fillStyle = day > 0.5 ? '#9fb3d6' : '#ffd27a'; ctx.fillRect(wx, wy, 1, 2); }
    }
    x += bw + 1;
  }
  drawSnow(ctx, w, h);
  drawFireworks(ctx, w, h);
  return day;
}
function drawClock(ctx, w, seconds = false) {
  const now = new Date(), u = w / 32;
  ctx.clearRect(0, 0, w, w);
  ctx.fillStyle = '#0d0b1a'; ctx.fillRect(2 * u, 2 * u, w - 4 * u, w - 4 * u);
  ctx.fillStyle = '#f4ecd8'; ctx.fillRect(4 * u, 4 * u, w - 8 * u, w - 8 * u);
  const c = w / 2;
  const hand = (ang, len, color, wd) => {
    ctx.strokeStyle = color; ctx.lineWidth = wd; ctx.lineCap = 'square'; ctx.beginPath(); ctx.moveTo(c, c);
    ctx.lineTo(c + Math.sin(ang) * len, c - Math.cos(ang) * len); ctx.stroke();
  };
  for (let i = 0; i < 12; i++) {
    const s = i % 3 === 0 ? 3 * u : 2 * u;
    ctx.fillStyle = '#0d0b1a';
    ctx.fillRect(Math.round(c + Math.sin(i / 6 * Math.PI) * (c - 7 * u) - s / 2), Math.round(c - Math.cos(i / 6 * Math.PI) * (c - 7 * u) - s / 2), s, s);
  }
  hand((now.getHours() % 12 + now.getMinutes() / 60) / 6 * Math.PI, c * 0.45, '#0d0b1a', 3 * u);
  hand((now.getMinutes() + now.getSeconds() / 60) / 30 * Math.PI, c * 0.7, '#0d0b1a', 2 * u);
  if (seconds) hand(now.getSeconds() / 30 * Math.PI, c * 0.76, '#ff4d4d', 1 * u);
  ctx.fillStyle = '#0d0b1a'; ctx.fillRect(c - 2 * u, c - 2 * u, 4 * u, 4 * u);
}
// Het whiteboard: tellers links, alle sessies rechts (wie op je wacht bovenaan), in stiftletters.
const MARKER = '"Segoe Print", "Comic Sans MS", cursive';
const STATE_ORDER = { waiting: 0, working: 1, coffee: 2 };
function drawBoard() {
  if (!boardTex) return;
  const { ctx, cv, tex } = boardTex, W = cv.width, H = cv.height;
  const sessions = lastData ? [...lastData.sessions].sort((a, b) => STATE_ORDER[a.state] - STATE_ORDER[b.state]) : [];
  const counts = { working: 0, coffee: 0, waiting: 0 };
  for (const s of sessions) counts[s.state]++;
  const fit = (text, max) => { let t = text; while (ctx.measureText(t).width > max && t.length > 2) t = t.slice(0, -2) + '…'; return t; };

  ctx.fillStyle = '#f7f7f2'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ebebe4'; // oude, half uitgeveegde strepen
  ctx.fillRect(520, 60, 300, 10); ctx.fillRect(610, 420, 260, 8); ctx.fillRect(80, 440, 180, 9);
  ctx.textBaseline = 'alphabetic';

  ctx.fillStyle = '#2f3a8f'; ctx.font = `bold 44px ${MARKER}`;
  ctx.fillText('Vandaag op kantoor', 34, 66);
  const now = new Date();
  ctx.font = `24px ${MARKER}`; ctx.fillStyle = '#5a6190'; ctx.textAlign = 'right';
  ctx.fillText(now.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long' }) + ' · ' + now.toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }), W - 34, 60);
  ctx.textAlign = 'left';
  ctx.fillStyle = '#2f3a8f'; ctx.fillRect(34, 82, W - 68, 4);

  // tellers met magneten
  [['wacht op jou', counts.waiting, C.red], ['typt', counts.working, C.green], ['pauze', counts.coffee, C.amber]].forEach(([label, n, col], i) => {
    const y = 160 + i * 100;
    ctx.fillStyle = '#0003'; ctx.beginPath(); ctx.arc(64, y - 14, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = col; ctx.beginPath(); ctx.arc(60, y - 18, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#ffffff88'; ctx.beginPath(); ctx.arc(53, y - 25, 7, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#22223a'; ctx.font = `bold 64px ${MARKER}`; ctx.fillText(String(n), 100, y + 6);
    ctx.font = `28px ${MARKER}`; ctx.fillText(label, 160, y - 6);
  });
  ctx.fillStyle = '#c9c9d6'; ctx.fillRect(345, 110, 3, H - 150);
  // tokens van vandaag, over alle sessies
  const tk = dayData?.tokens;
  if (tk) {
    ctx.fillStyle = '#5a6190'; ctx.font = `20px ${MARKER}`; ctx.fillText('tokens vandaag', 40, 418);
    ctx.fillStyle = '#22223a'; ctx.font = `bold 26px ${MARKER}`;
    ctx.fillText(`${fmtTokens(tk.input + tk.cacheRead + tk.cacheWrite)} gelezen`, 40, 452);
    ctx.fillText(`${fmtTokens(tk.output)} geschreven`, 40, 484);
  }
  const snack = snackTime();
  if (snack) { ctx.fillStyle = '#c0282d'; ctx.font = `bold 22px ${MARKER}`; ctx.fillText(snack === 'lunch' ? 'lunch: broodje kroket!' : 'borrel: patat & frikandel!', 34, 110); }

  // lijst met sessies
  const x0 = 375, rowH = 60, maxRows = Math.floor((H - 180) / rowH);
  if (!sessions.length) { ctx.fillStyle = '#5a6190'; ctx.font = `30px ${MARKER}`; ctx.fillText('Niemand op kantoor.', x0, 170); }
  sessions.slice(0, maxRows).forEach((s, i) => {
    const y = 140 + i * rowH;
    ctx.fillStyle = STATE_COLOR[s.state]; ctx.beginPath(); ctx.arc(x0 + 10, y - 9, 10, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#22223a'; ctx.font = `bold 26px ${MARKER}`;
    ctx.fillText(fit(s.name, 470), x0 + 32, y);
    ctx.textAlign = 'right'; ctx.font = `22px ${MARKER}`; ctx.fillStyle = '#5a6190';
    ctx.fillText(ago(Date.now() - s.since), W - 34, y);
    ctx.textAlign = 'left';
    const a = agents.get(s.id);
    const line = s.state === 'coffee' ? `pauze: ${a?.activity || s.detail}` : `${STATE_TEXT[s.state]}: ${s.detail}`;
    ctx.fillStyle = s.state === 'waiting' ? '#c0282d' : '#4a5070'; ctx.font = `20px ${MARKER}`;
    ctx.fillText(fit(line, 600), x0 + 32, y + 24);
  });
  if (sessions.length > maxRows) { ctx.fillStyle = '#5a6190'; ctx.font = `22px ${MARKER}`; ctx.fillText(`en nog ${sessions.length - maxRows}…`, x0 + 32, 140 + maxRows * rowH); }
  tex.needsUpdate = true;
}

// ---------- AdCalls-neonbord (rechts van het whiteboard, tussen twee posters) ----------
// Vormen letterlijk uit het AdCalls-logo (viewBox 204 x 45).
const LOGO = {
  mark: [
    { t: [48.966657, 0], d: 'M22.7550935,22.3269231 L0.403254822,22.3269231 C0.403254822,9.98076923 10.4270175,0 22.7550935,0 L22.7550935,22.3269231 Z', c: 'beige' },
    { t: [48.966657, 0], d: 'M22.7550935,22.3269231 L22.7550935,44.6538462 C10.4270175,44.6538462 0.460862653,34.6730769 0.460862653,22.3269231 L22.7550935,22.3269231 Z', c: 'sky' },
    { t: [48.966657, 0], d: 'M22.7550935,22.3269231 L45.0493244,22.3269231 C45.0493244,34.6730769 35.0831695,44.6538462 22.7550935,44.6538462 L22.7550935,22.3269231 Z', c: 'blue' },
    { t: [0, 0], d: 'M25.4626616,0.230769231 L0,44.8846154 L25.4626616,44.8846154 L38.2516002,22.5576923 Z', c: 'blue' },
    { t: [0, 0], d: 'M38.2516002,22.5576923 L25.4626616,44.8846154 L50.982931,44.8846154 Z', c: 'beige' },
  ],
  word: [
    'M9.74424861,0.167182663 L18.9633581,20.5077399 L15.2290353,20.5077399 L13.0701299,15.6594427 L5.60148423,15.6594427 L3.50092764,20.5077399 L0,20.5077399 L9.04406308,0.167182663 L9.74424861,0.167182663 Z M9.39415584,6.85448916 L6.8851577,12.7616099 L11.903154,12.7616099 L9.39415584,6.85448916 Z',
    'M30.9832096,8.41486068 L30.9832096,0.111455108 L34.4257885,0.111455108 L34.4257885,20.5077399 L31.9167904,20.5077399 L30.9832096,18.9473684 C30.2246753,20.006192 28.4158627,20.7863777 26.6653989,20.7863777 C22.0558442,20.7863777 19.3134508,17.498452 19.3134508,13.6532508 C19.3134508,9.80804954 22.0558442,6.46439628 26.6653989,6.46439628 C28.4742115,6.52012384 30.1079777,7.13312693 30.9832096,8.41486068 Z M22.8143785,13.7089783 C22.8143785,15.8823529 24.5064935,17.7770898 26.9571429,17.7770898 C29.5828386,17.7770898 31.2166048,16.1609907 31.2166048,13.6532508 C31.2166048,11.1455108 29.5244898,9.52941176 26.9571429,9.52941176 C24.4481447,9.52941176 22.8143785,11.4241486 22.8143785,13.7089783 Z',
    'M47.6709647,3.23219814 C43.7615955,3.23219814 40.4357143,6.46439628 40.4357143,10.4767802 C40.4357143,14.2105263 43.5865492,17.6656347 47.6709647,17.6656347 C49.9465677,17.6656347 52.5139147,16.3839009 53.8559369,13.876161 L53.8559369,18.9473684 C51.9887755,20.1176471 49.8298701,20.7863777 47.6709647,20.7863777 C41.7193878,20.7863777 36.8764378,16.4396285 36.8764378,10.4767802 C36.8764378,4.73684211 41.369295,0.111455108 47.6709647,0.111455108 C49.8882189,0.111455108 51.9887755,0.780185759 53.8559369,1.89473684 L53.8559369,6.96594427 C52.5722635,4.625387 50.0049165,3.23219814 47.6709647,3.23219814 Z',
    'M67.2761596,8.41486068 L68.1513915,6.85448916 L70.6603896,6.85448916 L70.6603896,20.5077399 L68.1513915,20.5077399 L67.2761596,18.8916409 C66.6343228,19.8947368 65.0589054,20.7863777 63.0166976,20.7863777 C58.5238404,20.7863777 55.7814471,17.498452 55.7814471,13.6532508 C55.7814471,9.80804954 58.5238404,6.46439628 63.0166976,6.46439628 C64.7088126,6.52012384 66.6343228,7.3003096 67.2761596,8.41486068 Z M59.1656772,13.7089783 C59.1656772,15.8823529 60.7994434,17.7770898 63.2500928,17.7770898 C65.8174397,17.7770898 67.4512059,16.1609907 67.4512059,13.6532508 C67.4512059,11.1455108 65.8174397,9.52941176 63.2500928,9.52941176 C60.7994434,9.52941176 59.1656772,11.4241486 59.1656772,13.7089783 Z',
    'M77.4288497,0.111455108 L77.4288497,20.5077399 L73.9862709,20.5077399 L73.9862709,0.111455108 Z',
    'M84.2556586,0.111455108 L84.2556586,20.5077399 L80.8130798,20.5077399 L80.8130798,0.111455108 Z',
    'M86.5896104,18 L89.3320037,15.9380805 C89.6237477,17.6656347 91.0824675,18.1114551 92.074397,18.1114551 C93.3580705,18.1114551 94.2333024,17.5541796 94.2333024,16.7182663 C94.2333024,15.5479876 92.8912801,15.2136223 91.0241187,14.6563467 C89.0986085,14.0990712 87.1730983,12.9287926 87.1730983,10.5325077 C87.1730983,8.13622291 89.0986085,6.46439628 91.9576994,6.46439628 C94.2333024,6.46439628 95.5169759,7.35603715 96.5672542,8.52631579 L94.35,10.755418 C94.058256,9.64086687 93.2997217,9.02786378 92.0160482,9.02786378 C90.9074212,9.02786378 90.3239332,9.64086687 90.3239332,10.3095975 C90.3239332,11.1455108 91.0824675,11.5913313 93.1246753,12.2043344 C95.6920223,12.9287926 97.5008349,14.3219814 97.5008349,16.5510836 C97.5008349,18.7801858 95.4002783,20.7306502 92.3077922,20.7306502 C88.9235622,20.7863777 87.5815399,19.4489164 86.5896104,18 Z',
  ],
  wordAt: [105.974026, 11.911765],
};
// buis-kleur (gloed) en de witte kern van de buis
const NEON_COLORS = { blue: ['#2f6bff', '#cfe0ff'], beige: ['#ffc98a', '#fff3e0'], sky: ['#7fc0ff', '#eef7ff'], word: ['#8fbfff', '#ffffff'] };
const NEON = { z: 2.28, y: WALL_BOARD.y, w: 1.8 }; // het logo; de achterplaat is zo groot als de borden, z volgt uit layoutLeftWall()
let neonTex = null, neonMat = null;
const neonLight = new THREE.PointLight('#3d7bff', 0, 5, 1.4);
scene.add(neonLight);
function drawNeon(ctx, W, H) {
  ctx.clearRect(0, 0, W, H);
  const S = 4.3, ox = (W - 204 * S) / 2, oy = (H - 45 * S) / 2;
  const tube = (d, t, [glowCol, core], fillAlpha) => {
    const p = new Path2D(d);
    ctx.setTransform(S, 0, 0, S, ox + t[0] * S, oy + t[1] * S);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    if (fillAlpha) { ctx.globalAlpha = fillAlpha; ctx.fillStyle = glowCol; ctx.shadowBlur = 0; ctx.fill(p); ctx.globalAlpha = 1; }
    // drie lagen: brede gloed, de buis zelf, en de hete witte kern
    ctx.shadowColor = glowCol;
    ctx.shadowBlur = 34; ctx.strokeStyle = glowCol; ctx.globalAlpha = 0.55; ctx.lineWidth = 2.4; ctx.stroke(p);
    ctx.shadowBlur = 16; ctx.globalAlpha = 1; ctx.lineWidth = 1.25; ctx.stroke(p);
    ctx.shadowBlur = 4; ctx.strokeStyle = core; ctx.lineWidth = 0.45; ctx.stroke(p);
  };
  for (const m of LOGO.mark) tube(m.d, m.t, NEON_COLORS[m.c], 0.16);
  for (const d of LOGO.word) tube(d, LOGO.wordAt, NEON_COLORS.word, 0);
  ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.shadowBlur = 0; ctx.globalAlpha = 1;
}
function buildNeon(parent) {
  const h = NEON.w * 256 / 1024;
  // donker acrylpaneel met vier afstandhouders
  const panel = box(parent, 0.03, WALL_BOARD.h, WALL_BOARD.w, '#120e24', 0.035, NEON.y, NEON.z, { cast: false });
  panel.userData.pick = { kind: 'neon' }; wallPickables.push(panel);
  for (const dz of [-1, 1]) for (const dy of [-1, 1]) box(parent, 0.06, 0.04, 0.04, '#b8c0cc', 0.07, NEON.y + dy * (WALL_BOARD.h / 2 - 0.07), NEON.z + dz * (WALL_BOARD.w / 2 - 0.07), { cast: false });
  if (!neonTex) neonTex = canvasTexture(1024, 256, drawNeon, true);
  neonMat = new THREE.MeshBasicMaterial({ map: neonTex.tex, transparent: true, depthWrite: false });
  const sign = plane(parent, NEON.w, h, neonMat, 0.075, NEON.y, NEON.z, 0, Math.PI / 2);
  sign.userData.pick = { kind: 'neon' };
  wallPickables.push(sign);
  neonLight.position.set(0.7, NEON.y, NEON.z);
  neonLight.intensity = 2.4;
}
// af en toe kort haperen, zoals echt neon
let neonNext = rand(8, 20), neonBurst = 0;
function updateNeon(dt) {
  if (!neonMat) return;
  neonNext -= dt;
  if (neonNext <= 0 && neonBurst <= 0) { neonBurst = rand(0.25, 0.7); neonNext = rand(10, 28); }
  let on = 1;
  if (neonBurst > 0) { neonBurst -= dt; on = Math.random() < 0.5 ? 0.25 : 1; }
  neonMat.color.setScalar(on);
  neonLight.intensity = 2.4 * on;
}

// ---------- versiering: schilderijen, prikbord, lichtjes, de kantoorkat ----------
// Elk schilderij is een klein pixelplaatje (grove pixels, net als de rest).
const PAINT = {
  canal(ctx, w, h) { // grachtenpanden
    ctx.fillStyle = '#a9d8ff'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(4, 5, 7, 2); ctx.fillRect(6, 4, 4, 1); ctx.fillRect(21, 8, 6, 2);
    const houses = [['#9b3b2e', 9, 'step'], ['#2f5a3a', 12, 'bell'], ['#e8dcc0', 8, 'neck'], ['#6b4423', 11, 'step']];
    let x = 1; const base = h - 11;
    for (const [col, hw, gable] of houses) {
      const top = 10 + (hw % 3) * 2;
      ctx.fillStyle = col; ctx.fillRect(x, top, hw, base - top);
      if (gable === 'step') { ctx.fillRect(x + 1, top - 2, hw - 2, 2); ctx.fillRect(x + 3, top - 4, hw - 6, 2); }
      if (gable === 'bell') { ctx.fillRect(x + 2, top - 3, hw - 4, 3); ctx.fillRect(x + 4, top - 5, hw - 8, 2); }
      if (gable === 'neck') { ctx.fillRect(x + 2, top - 4, hw - 4, 4); }
      ctx.fillStyle = '#f4ecd8';
      for (let wy = top + 2; wy < base - 4; wy += 5) for (let wx = x + 2; wx < x + hw - 2; wx += 3) ctx.fillRect(wx, wy, 2, 3);
      ctx.fillStyle = '#3a2a1a'; ctx.fillRect(x + Math.floor(hw / 2) - 1, base - 4, 2, 4);
      x += hw + 1;
    }
    ctx.fillStyle = '#5a4a3a'; ctx.fillRect(0, base, w, 2);
    ctx.fillStyle = '#2f5f9a'; ctx.fillRect(0, base + 2, w, h - base - 2);
    ctx.fillStyle = '#6fa8dc'; for (let i = 0; i < 7; i++) ctx.fillRect((i * 7 + 3) % w, base + 4 + (i % 3) * 2, 3, 1);
  },
  dunes(ctx, w, h) { // duinen bij zonsondergang
    const sky = ['#4a2f7a', '#7a3f8a', '#c0507a', '#f07a5a', '#ffb066'];
    sky.forEach((c, i) => { ctx.fillStyle = c; ctx.fillRect(0, Math.floor(i * h * 0.12), w, Math.ceil(h * 0.12) + 1); });
    ctx.fillStyle = '#ffe08a'; ctx.beginPath(); ctx.arc(w * 0.68, h * 0.52, 5, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#2f5f9a'; ctx.fillRect(0, Math.floor(h * 0.58), w, Math.ceil(h * 0.12));
    ctx.fillStyle = '#ffd27a'; for (let i = 0; i < 5; i++) ctx.fillRect(Math.floor(w * 0.6) + i * 2 - 4, Math.floor(h * 0.6) + i, 6 - i, 1);
    for (const [col, off, amp] of [['#d9a066', 0.7, 3], ['#b97f45', 0.8, 4]]) {
      ctx.fillStyle = col;
      for (let x = 0; x < w; x++) { const y = Math.floor(h * off + Math.sin(x / 7 + off * 9) * amp); ctx.fillRect(x, y, 1, h - y); }
    }
    ctx.fillStyle = '#5f8a3a'; for (let i = 0; i < 9; i++) ctx.fillRect(3 + i * 5, Math.floor(h * 0.8) + (i % 2), 1, 3);
  },
  tulips(ctx, w, h) { // tulpenveld met molen
    ctx.fillStyle = '#9fd4ff'; ctx.fillRect(0, 0, w, h * 0.4);
    ctx.fillStyle = '#ffffff'; ctx.fillRect(3, 3, 5, 2);
    const mx = w - 8, top = Math.floor(h * 0.4);
    ctx.fillStyle = '#5a3a22'; ctx.fillRect(mx - 2, 7, 4, top - 7); ctx.fillRect(mx - 3, top - 3, 6, 3);
    ctx.strokeStyle = '#e8e2d0'; ctx.lineWidth = 1.2; ctx.beginPath();
    ctx.moveTo(mx - 6, 3); ctx.lineTo(mx + 6, 13); ctx.moveTo(mx + 6, 3); ctx.lineTo(mx - 6, 13); ctx.stroke();
    const rows = ['#e0353b', '#f5c542', '#ff7aa8', '#8a5cd8', '#e0353b', '#f5c542'];
    const rh = Math.ceil((h - top) / rows.length);
    rows.forEach((c, i) => {
      const y = top + i * rh;
      ctx.fillStyle = '#3d8f40'; ctx.fillRect(0, y, w, rh);
      ctx.fillStyle = c; for (let x = (i % 2) * 2; x < w; x += 3) ctx.fillRect(x, y, 2, Math.max(1, Math.floor(rh * 0.6)));
    });
  },
  space(ctx, w, h) { // ruimte met geringde planeet
    ctx.fillStyle = '#0d0b2a'; ctx.fillRect(0, 0, w, h);
    let seed = 3; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 40; i++) { ctx.fillStyle = r() < 0.2 ? '#ffd27a' : '#e8ecff'; ctx.fillRect(Math.floor(r() * w), Math.floor(r() * h), 1, 1); }
    ctx.fillStyle = '#e07a3a'; ctx.beginPath(); ctx.arc(w * 0.4, h * 0.55, 8, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f0a05a'; ctx.fillRect(Math.floor(w * 0.4) - 7, Math.floor(h * 0.55) - 3, 14, 2);
    ctx.strokeStyle = '#f4ecd8'; ctx.lineWidth = 1; ctx.beginPath(); ctx.ellipse(w * 0.4, h * 0.55, 14, 3, -0.3, 0, Math.PI * 2); ctx.stroke();
    ctx.fillStyle = '#c8d0e0'; ctx.fillRect(w - 10, 5, 3, 6); ctx.fillStyle = '#ff4d4d'; ctx.fillRect(w - 10, 4, 3, 1); ctx.fillRect(w - 11, 10, 1, 2); ctx.fillRect(w - 7, 10, 1, 2);
    ctx.fillStyle = '#ffb347'; ctx.fillRect(w - 9, 11, 1, 2);
  },
  destijl(ctx, w, h) { // De Stijl
    ctx.fillStyle = '#f4f1e8'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#d42a2a'; ctx.fillRect(0, 0, Math.floor(w * 0.55), Math.floor(h * 0.6));
    ctx.fillStyle = '#1f4fbf'; ctx.fillRect(0, Math.floor(h * 0.75), Math.floor(w * 0.25), h);
    ctx.fillStyle = '#f5c542'; ctx.fillRect(Math.floor(w * 0.85), Math.floor(h * 0.8), w, h);
    ctx.fillStyle = '#111111';
    for (const x of [0.25, 0.55, 0.85]) ctx.fillRect(Math.floor(w * x), 0, 2, h);
    for (const y of [0.6, 0.8]) ctx.fillRect(0, Math.floor(h * y), w, 2);
    ctx.fillRect(Math.floor(w * 0.55), Math.floor(h * 0.3), Math.floor(w * 0.45), 2);
  },
  poster(ctx, w, h) { // "Niet deployen op vrijdag"
    ctx.fillStyle = '#1f2a6b'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f4ecd8'; ctx.font = 'bold 10px Consolas, monospace'; ctx.textAlign = 'center';
    ctx.fillText('NIET', w / 2, 14); ctx.fillText('DEPLOYEN', w / 2, 27);
    const cx = Math.floor(w / 2), cy = Math.floor(h * 0.55);
    ctx.save(); ctx.translate(cx, cy); ctx.scale(1.5, 1.5); ctx.translate(-cx, -cy); // bordje groter
    ctx.fillStyle = '#c8d0e0'; ctx.fillRect(cx - 2, cy - 7, 5, 12); ctx.fillStyle = '#ff4d4d'; ctx.fillRect(cx - 2, cy - 9, 5, 2); ctx.fillRect(cx - 4, cy + 2, 2, 4); ctx.fillRect(cx + 3, cy + 2, 2, 4);
    ctx.fillStyle = '#ffb347'; ctx.fillRect(cx - 1, cy + 5, 3, 3);
    ctx.strokeStyle = '#ff4d4d'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(cx, cy, 11, 0, Math.PI * 2); ctx.moveTo(cx - 8, cy - 8); ctx.lineTo(cx + 8, cy + 8); ctx.stroke();
    ctx.restore();
    ctx.fillStyle = '#f5c542'; ctx.font = 'bold 9px Consolas, monospace'; ctx.fillText('op vrijdag', w / 2, h - 10);
  },
  feature(ctx, w, h) { // "Geen bug, maar een feature"
    ctx.fillStyle = '#1f4a3a'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f4ecd8'; ctx.font = 'bold 10px Consolas, monospace'; ctx.textAlign = 'center';
    ctx.fillText('GEEN BUG,', w / 2, 14); ctx.fillText('MAAR EEN', w / 2, 27);
    ctx.fillStyle = '#f5c542'; ctx.font = 'bold 13px Consolas, monospace'; ctx.fillText('FEATURE', w / 2, 44);
    // pixelkevertje met een feesthoedje
    const cx = Math.floor(w / 2), cy = 66;
    ctx.fillStyle = '#2a1414';
    for (const dy of [-3, 1, 5]) { ctx.fillRect(cx - 13, cy + dy, 5, 1); ctx.fillRect(cx + 8, cy + dy, 5, 1); }
    ctx.fillRect(cx - 5, cy - 13, 1, 4); ctx.fillRect(cx + 4, cy - 13, 1, 4);
    ctx.fillStyle = '#c0504a'; ctx.fillRect(cx - 8, cy - 5, 16, 13);
    ctx.fillStyle = '#2a1414'; ctx.fillRect(cx - 4, cy - 10, 8, 5); ctx.fillRect(cx, cy - 5, 1, 13);
    ctx.fillRect(cx - 6, cy - 2, 3, 3); ctx.fillRect(cx + 3, cy + 2, 3, 3); ctx.fillRect(cx - 5, cy + 4, 2, 2);
    ctx.fillStyle = '#7fc8ff'; ctx.beginPath(); ctx.moveTo(cx - 3, cy - 10); ctx.lineTo(cx + 3, cy - 10); ctx.lineTo(cx, cy - 18); ctx.fill();
    ctx.fillStyle = '#f5c542'; ctx.fillRect(cx - 1, cy - 20, 2, 2);
    ctx.fillStyle = '#f5c542'; ctx.font = 'bold 9px Consolas, monospace'; ctx.fillText('(echt waar)', w / 2, h - 10);
  },
  hard(ctx, w, h) { // "Er zijn 2 moeilijke dingen" (en dan een lijstje van 3)
    ctx.fillStyle = '#1f3a5a'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f4ecd8'; ctx.font = 'bold 9px Consolas, monospace'; ctx.textAlign = 'center';
    ctx.fillText('ER ZIJN 2', w / 2, 14); ctx.fillText('MOEILIJKE', w / 2, 26); ctx.fillText('DINGEN:', w / 2, 38);
    ctx.fillStyle = '#7fc8ff'; ctx.fillRect(12, 45, w - 24, 1);
    ctx.textAlign = 'left'; ctx.font = 'bold 9px Consolas, monospace';
    ctx.fillStyle = '#f4ecd8'; ctx.fillText('1. caches', 9, 60); ctx.fillText('2. namen', 9, 74);
    ctx.fillStyle = '#f5c542'; ctx.fillText('3. off-by-', 9, 88); ctx.fillText('   one', 9, 98);
  },
  machine(ctx, w, h) { // "Werkt op mijn machine"
    ctx.fillStyle = '#3a1f5c'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#f4ecd8'; ctx.font = 'bold 10px Consolas, monospace'; ctx.textAlign = 'center';
    ctx.fillText('WERKT OP', w / 2, 14); ctx.fillText('MIJN', w / 2, 27); ctx.fillText('MACHINE', w / 2, 40);
    const cx = Math.floor(w / 2);
    ctx.fillStyle = '#c8d0e0'; ctx.fillRect(cx - 14, 48, 28, 18);
    ctx.fillStyle = '#1c1c24'; ctx.fillRect(cx - 12, 50, 24, 14);
    ctx.fillStyle = '#9aa3b5'; ctx.fillRect(cx - 18, 66, 36, 3);
    ctx.strokeStyle = '#5fd35f'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(cx - 6, 57); ctx.lineTo(cx - 2, 61); ctx.lineTo(cx + 6, 53); ctx.stroke();
    ctx.fillStyle = '#f5c542'; ctx.font = 'bold 9px Consolas, monospace'; ctx.fillText('dus prima.', w / 2, h - 10);
  },
  cork(ctx, w, h) { // prikbord met briefjes
    ctx.fillStyle = '#b98a55'; ctx.fillRect(0, 0, w, h);
    let seed = 11; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 260; i++) { ctx.fillStyle = r() < 0.5 ? '#a67a48' : '#c99a62'; ctx.fillRect(Math.floor(r() * w), Math.floor(r() * h), 2, 2); }
    const notes = [['#fff176', 'standup', '9:30', 6, 6, -0.06], ['#ff9fc4', 'TODO', 'tests!', 44, 8, 0.05], ['#9fe3a8', 'lunch?', '12:30', 82, 5, -0.03], ['#9fd0ff', 'deploy', 'NIET vrijdag', 22, 46, 0.04], ['#ff8a65', 'LEGENDA', 'klik mij!', 70, 48, -0.05]];
    for (const [col, t1, t2, x, y, rot] of notes) {
      ctx.save(); ctx.translate(x + 17, y + 15); ctx.rotate(rot);
      ctx.fillStyle = '#0003'; ctx.fillRect(-15, -13, 34, 30);
      ctx.fillStyle = col; ctx.fillRect(-17, -15, 34, 30);
      ctx.fillStyle = '#2a2a3a'; ctx.font = 'bold 8px Consolas, monospace'; ctx.textAlign = 'center';
      ctx.fillText(t1, 0, -3); ctx.font = '7px Consolas, monospace'; ctx.fillText(t2, 0, 7);
      ctx.fillStyle = '#d42a2a'; ctx.fillRect(-2, -17, 4, 4);
      ctx.restore();
    }
  },
  exit(ctx, w, h) { // UITGANG-bordje
    ctx.fillStyle = '#1f9a4a'; ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = '#e8ffe8'; ctx.font = 'bold 15px Consolas, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('UITGANG', w / 2 + 7, h / 2 + 1);
    ctx.fillRect(6, h / 2 - 7, 4, 4); ctx.fillRect(5, h / 2 - 2, 6, 7); ctx.fillRect(11, h / 2 - 1, 4, 2);
  },
};
function painting(parent, wall, u, y, w, h, kind, res, frame = '#6b4423') {
  const { tex } = canvasTexture(res[0], res[1], PAINT[kind]);
  const material = kind === 'exit' ? new THREE.MeshBasicMaterial({ map: tex }) : new THREE.MeshLambertMaterial({ map: tex });
  if (wall === 'back') {
    if (frame) box(parent, w + 0.1, h + 0.1, 0.04, frame, u, y, 0.03, { cast: false });
    return plane(parent, w, h, material, u, y, 0.052);
  }
  if (frame) box(parent, 0.04, h + 0.1, w + 0.1, frame, 0.03, y, u, { cast: false });
  return plane(parent, w, h, material, 0.052, y, u, 0, Math.PI / 2);
}

// lichtsnoer langs de bovenrand van de muren
const fairy = [];
function stringLights(parent, from, to, y) {
  const len = Math.hypot(to.x - from.x, to.z - from.z), n = Math.floor(len / 0.32);
  const colors = xmasOn ? XMAS_LIGHTS : NORMAL_LIGHTS;
  for (let i = 0; i <= n; i++) {
    const f = i / n, sag = Math.abs(Math.sin((f * len / 1.2) * Math.PI)) * 0.12;
    const x = from.x + (to.x - from.x) * f, z = from.z + (to.z - from.z) * f;
    const m = new THREE.MeshBasicMaterial({ color: colors[i % colors.length] });
    const bulb = new THREE.Mesh(geo(0.05, 0.07, 0.05), m);
    bulb.position.set(x, y - sag - 0.03, z); parent.add(bulb);
    box(parent, 0.012, 0.03, 0.012, '#2a2a2a', x, y - sag + 0.02, z, { cast: false, receive: false });
    fairy.push({ m, base: new THREE.Color(colors[i % colors.length]), phase: Math.random() * 10, speed: rand(0.6, 1.6) });
  }
}

// de kantoorkat (bouwen en rondlopen staat bij de extra's onderaan)
let cat = null;
let catMeow = 0;
const catBubble = Object.assign(document.createElement('div'), { className: 'bubble cat', hidden: true });
document.getElementById('bubbles').appendChild(catBubble);
const catPos = new THREE.Vector3();
function drawCatBubble(cam, dt) {
  if (!cat) return;
  if (!on('cat')) { catBubble.hidden = true; return; }
  catMeow = Math.max(0, catMeow - dt);
  const phase = (performance.now() / 1000) % 7;
  const text = catMeow > 0 ? 'miauw!' : (cat.petT || 0) > 0 ? 'prrr…' : cat.mode === 'sleep' && phase < 3 ? 'z'.repeat(1 + Math.floor(phase)) : null;
  const visible = !!text && (!focus || focus.kind === 'fp');
  catBubble.hidden = !visible;
  if (!visible) return;
  if (catBubble.textContent !== text) catBubble.textContent = text;
  cat.head.getWorldPosition(catPos); catPos.y += 0.25; catPos.project(cam);
  if (catPos.z > 1) { catBubble.hidden = true; return; }
  catBubble.style.transform = `translate(${((catPos.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-catPos.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px) translate(-50%, -100%)`;
}

function buildDecor(parent) {
  fairy.length = 0;
  // achterwand: tussen de ramen, naast de klok, prikbord, bordje boven de deur, naast de koelkast
  const hard = painting(parent, 'left', WALL_ITEMS.posterHard.center.z, 1.8, 0.62, 0.9, 'hard', [72, 104], null); // linkermuur, links van het PR-bord
  hard.userData.pick = { kind: 'posterHard' }; wallPickables.push(hard);
  const cork = painting(parent, 'back', 11.6, 2.0, 0.95, 0.65, 'cork', [128, 88], '#8b5a2b');
  cork.userData.pick = { kind: 'legend' }; wallPickables.push(cork); // prikbord = de legenda
  painting(parent, 'back', 0.95, 2.52, 0.66, 0.2, 'exit', [104, 32], '#e8e8e8');
  // linkerwand: duinen bij de deur, poster tussen bord en neon, De Stijl boven de plant
  // dev-grappen rechts van het whiteboard, met het neonbord ertussen (waar de DNS-poster hing)
  for (const [kind, res, pickKind] of [['feature', [72, 104], 'posterFeature'], ['machine', [72, 104], 'posterMachine'], ['poster', [72, 104], 'posterDeploy']]) {
    const m = painting(parent, 'left', WALL_ITEMS[pickKind].center.z, 1.8, 0.62, 0.9, kind, res, null);
    m.userData.pick = { kind: pickKind }; wallPickables.push(m); // klik = inzoomen
  }
  // lichtjes langs de bovenrand
  stringLights(parent, { x: 0.15, z: 0.07 }, { x: FW - 0.2, z: 0.07 }, 2.92);
  stringLights(parent, { x: 0.07, z: 0.15 }, { x: 0.07, z: FD - 0.2 }, 2.92);
  buildCat(parent);
}
function updateDecor(t) {
  for (const f of fairy) f.m.color.copy(f.base).multiplyScalar(0.5 + 0.5 * Math.max(0, Math.sin(t * f.speed + f.phase)));
}

function plant(parent, x, z, big = true, y = 0) {
  const s = big ? 1 : 0.5;
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  box(g, 0.5 * s, 0.5 * s, 0.5 * s, C.pot, 0, 0.25 * s, 0);
  box(g, 0.52 * s, 0.06 * s, 0.52 * s, shade(C.pot, 1.15), 0, 0.5 * s, 0);
  const leaves = [[0, 0.95, 0, 0.5, 0.7, 0.5, C.plant], [0.18, 0.75, 0.1, 0.3, 0.4, 0.3, C.plantDark], [-0.17, 0.8, -0.08, 0.3, 0.5, 0.3, C.plantDark], [0.05, 1.35, -0.05, 0.3, 0.35, 0.3, C.plant]];
  const own = big && y === 0; // grote vloerplanten kunnen slap worden: die krijgen eigen materialen
  const ms = [];
  for (const [dx, ly, dz, w, h, d, col] of leaves) ms.push(box(g, w * s, h * s, d * s, col, dx * s, ly * s, dz * s, own ? { material: new THREE.MeshLambertMaterial({ color: col }) } : {}));
  if (own) {
    obstacles.push([x - 0.28, z - 0.28, x + 0.28, z + 0.28]);
    plants.push({ i: plants.length, x, z, leaves: ms, base: ms.map((m) => m.material.color.clone()) });
    updatePlants();
  }
}

function buildDesk(parent, i) {
  const col = i % COLS, row = Math.floor(i / COLS);
  const x = 1.9 + col * 2.45, z = 2.7 + row * 3.2;
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  const pickables = [];
  const add = (m) => { pickables.push(m); return m; };
  add(box(g, 1.6, 0.06, 0.8, C.oak, 0, 0.75, 0));
  box(g, 1.6, 0.015, 0.8, C.oakLight, 0, 0.785, 0, { cast: false });
  add(box(g, 0.06, 0.72, 0.76, C.oakDark, -0.77, 0.36, 0));
  add(box(g, 0.06, 0.72, 0.76, C.oakDark, 0.77, 0.36, 0));
  add(box(g, 1.48, 0.5, 0.04, C.oakFront, 0, 0.47, 0.36));
  box(g, 0.42, 0.02, 0.01, C.oakDark, 0.45, 0.58, 0.385, { cast: false });
  box(g, 0.42, 0.02, 0.01, C.oakDark, 0.45, 0.4, 0.385, { cast: false });
  box(g, 0.08, 0.03, 0.02, C.brass, 0.45, 0.49, 0.39, { cast: false });
  // naambordje op de voorkant
  const plate = canvasTexture(128, 32, () => {});
  const plateMesh = plane(g, 0.66, 0.165, new THREE.MeshBasicMaterial({ map: plate.tex }), -0.32, 0.52, 0.384);
  // laptop met scharnier aan de verre kant
  const lapMat = mat(C.steel);
  box(g, 0.5, 0.025, 0.34, C.steel, 0, 0.795, -0.05, { material: lapMat });
  const hinge = new THREE.Group(); hinge.position.set(0, 0.81, 0.12); g.add(hinge);
  box(hinge, 0.5, 0.34, 0.02, C.steel, 0, 0.17, 0, { material: lapMat });
  box(hinge, 0.5, 0.02, 0.022, C.steelLight, 0, 0.33, 0, { cast: false });
  const logoMat = glow('#000000', 1);
  box(hinge, 0.07, 0.07, 0.01, '#000', 0, 0.17, 0.012, { material: logoMat, cast: false });
  const screenMat = glow('#000000', 1);
  box(hinge, 0.44, 0.28, 0.005, '#000', 0, 0.18, -0.012, { material: screenMat, cast: false });
  const screenView = new THREE.Mesh(new THREE.PlaneGeometry(0.44, 0.28), screenViewMat);
  screenView.position.set(0, 0.18, -0.024); screenView.rotation.y = Math.PI; screenView.visible = false;
  hinge.add(screenView);
  hinge.rotation.x = -Math.PI / 2;
  // statuslampje
  box(g, 0.14, 0.03, 0.14, '#333', -0.66, 0.795, -0.24);
  box(g, 0.03, 0.14, 0.03, '#333', -0.66, 0.86, -0.24);
  const lampMat = glow('#000000', 1.4);
  box(g, 0.12, 0.08, 0.12, '#000', -0.66, 0.95, -0.24, { material: lampMat });
  // plantje en mok
  box(g, 0.16, 0.14, 0.16, C.pot, 0.64, 0.86, -0.24);
  box(g, 0.06, 0.2, 0.06, C.plant, 0.6, 1.02, -0.24); box(g, 0.06, 0.28, 0.06, C.plantDark, 0.67, 1.06, -0.22); box(g, 0.05, 0.16, 0.05, C.plant, 0.7, 1.0, -0.28);
  const mug = new THREE.Group(); mug.position.set(0.38, 0.79, 0.08); g.add(mug);
  box(mug, 0.1, 0.12, 0.1, '#f2f2f2', 0, 0.06, 0); box(mug, 0.08, 0.01, 0.08, '#5b3a1e', 0, 0.121, 0, { cast: false }); box(mug, 0.03, 0.06, 0.03, '#f2f2f2', 0.065, 0.06, 0);
  // stoel
  const chair = new THREE.Group(); chair.position.set(0, 0, -0.78); g.add(chair);
  add(box(chair, 0.5, 0.08, 0.5, '#5e4a34', 0, 0.45, 0));
  add(box(chair, 0.5, 0.6, 0.08, '#4a3b2a', 0, 0.8, -0.24));
  box(chair, 0.06, 0.4, 0.06, '#2a2a2a', 0, 0.22, 0);
  box(chair, 0.44, 0.04, 0.08, '#2a2a2a', 0, 0.03, 0); box(chair, 0.08, 0.04, 0.44, '#2a2a2a', 0, 0.03, 0);
  // groene plus boven de eerste vrije plek
  const holo = new THREE.Group(); holo.position.set(0, 1.35, -0.45); g.add(holo);
  const holoMat = new THREE.MeshBasicMaterial({ color: C.green, transparent: true, opacity: 0.9 });
  box(holo, 0.1, 0.42, 0.1, '#000', 0, 0, 0, { material: holoMat, cast: false, receive: false });
  box(holo, 0.42, 0.1, 0.1, '#000', 0, 0, 0, { material: holoMat, cast: false, receive: false });
  holo.visible = false;
  // rode ring als iemand op je wacht
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.7, 28), new THREE.MeshBasicMaterial({ color: C.red, transparent: true, opacity: 0.8, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(0.3, 0.02, -0.8); ring.visible = false; g.add(ring);

  for (const m of pickables) m.userData.pick = { kind: 'desk', index: i };
  // plek naast de stoel om mee te kijken op het scherm
  const kib = { x: x - 0.7, z: z - 0.74 };
  SPOT['kibitz' + i] = { ...kib, face: faceTo(kib, { x: x - 0.05, z: z + 0.05 }) };
  obstacles.push([x - 0.82, z - 0.42, x + 0.82, z + 0.42]);
  const desk = {
    index: i, x, z, group: g, hinge, logoMat, screenMat, screenView, lampMat, mug, holo, ring, plate, plateMesh,
    seat: { x, z: z - 0.78 }, standSpot: { x: x + 0.62, z: z - 0.7 },
    occupant: null, plateText: null, lid: -Math.PI / 2,
  };
  buildDeskExtras(g, desk); // telefoon, papierstapel, PR-lampje, serverkastje
  return desk;
}
function drawPlate(desk, text) {
  if (desk.plateText === text) return;
  desk.plateText = text;
  const { ctx, cv, tex } = desk.plate;
  ctx.fillStyle = '#7a5a18'; ctx.fillRect(0, 0, cv.width, cv.height);
  ctx.fillStyle = '#e8c25a'; ctx.fillRect(3, 3, cv.width - 6, cv.height - 6);
  ctx.fillStyle = '#c49a35'; ctx.fillRect(3, cv.height - 7, cv.width - 6, 4);
  ctx.fillStyle = '#2b1d0e'; ctx.font = 'bold 15px Consolas, monospace'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  let t = text; while (ctx.measureText(t).width > cv.width - 14 && t.length > 2) t = t.slice(0, -2) + '…';
  ctx.fillText(t, cv.width / 2, cv.height / 2);
  tex.needsUpdate = true;
}

function buildOffice(nRows) {
  const keep = desks.map((d) => d.occupant);
  if (env) scene.remove(env);
  env = new THREE.Group(); scene.add(env);
  desks.length = 0; obstacles.length = 0;
  rows = nRows;
  FD = Math.max(11, 2.7 + (rows - 1) * 3.2 + 2.6);
  layoutLeftWall();

  // sokkel en vloeren
  box(env, FW + 0.25, 0.5, FD + 0.25, C.base, FW / 2 - 0.125, -0.25, FD / 2 - 0.125, { cast: false });
  plane(env, OFFICE_W, FD, planks(OFFICE_W, FD, false), OFFICE_W / 2, 0.001, FD / 2, -Math.PI / 2);
  plane(env, FW - OFFICE_W, FD, planks(FW - OFFICE_W, FD, true), (FW + OFFICE_W) / 2, 0.001, FD / 2, -Math.PI / 2); // lichte planken: zithoek en spelletjes
  plane(env, FW - KITCHEN_X, 5, tiles(FW - KITCHEN_X, 5), (FW + KITCHEN_X) / 2, 0.004, 2.5, -Math.PI / 2); // keukentegels tot aan de waterkoeler
  box(env, 3.4, 0.02, 2.4, '#4a3d78', 14.2, 0.012, 8.0, { cast: false });
  box(env, 3.0, 0.022, 2.0, '#5d4f92', 14.2, 0.013, 8.0, { cast: false });

  // muren met strepen, plint en rand
  box(env, FW + 0.25, 3, 0.25, C.wall, FW / 2 - 0.125, 1.5, -0.125, { cast: false });
  box(env, 0.25, 3, FD, C.wall, -0.125, 1.5, FD / 2, { cast: false });
  box(env, FW + 0.29, 0.1, 0.29, C.wallDeep, FW / 2 - 0.125, 3.0, -0.125, { cast: false });
  box(env, 0.29, 0.1, FD + 0.04, C.wallDeep, -0.125, 3.0, FD / 2 - 0.02, { cast: false });
  for (let x = 0.6; x < FW; x += 1.2) box(env, 0.08, 2.75, 0.02, C.stripe, x, 1.5, 0.01, { cast: false });
  for (let z = 0.6; z < FD; z += 1.2) box(env, 0.02, 2.75, 0.08, C.stripe, 0.01, 1.5, z, { cast: false });
  box(env, FW, 0.14, 0.04, C.oakDark, FW / 2, 0.07, 0.02, { cast: false });
  box(env, 0.04, 0.14, FD, C.oakDark, 0.02, 0.07, FD / 2, { cast: false });

  // ramen met de stad erachter (kleur volgt de echte tijd)
  windowTex = canvasTexture(96, 48, drawWindow);
  for (const wx of [3.05, 7.35]) {
    box(env, 2.8, 1.62, 0.06, C.oakDark, wx, 1.85, 0.03, { cast: false });
    for (let k = 0; k < 3; k++) {
      const t = windowTex.tex.clone(); t.repeat.set(1 / 3, 1); t.offset.set(k / 3, 0); t.needsUpdate = true;
      windowTex.clones = windowTex.clones || []; windowTex.clones.push(t);
      plane(env, 0.84, 1.42, new THREE.MeshBasicMaterial({ map: t }), wx + (k - 1) * 0.89, 1.85, 0.065);
    }
    box(env, 2.95, 0.06, 0.2, C.oak, wx, 1.02, 0.1);
  }
  // deur
  box(env, 1.18, 2.24, 0.04, '#4a3020', 0.95, 1.12, 0.02, { cast: false });
  box(env, 1.0, 2.12, 0.06, '#6b4423', 0.95, 1.06, 0.04, { cast: false });
  box(env, 0.08, 0.05, 0.08, C.brass, 1.32, 1.0, 0.09, { cast: false });
  box(env, 1.0, 0.02, 0.6, '#4a3d2f', 0.95, 0.011, 0.5, { cast: false });
  // klok en whiteboard
  clockTex = canvasTexture(64, 64, (ctx, w) => drawClock(ctx, w));
  const clockMesh = plane(env, 0.62, 0.62, new THREE.MeshBasicMaterial({ map: clockTex.tex, transparent: true }), 5.2, WALL_ITEMS.clock.center.y, 0.04); // tussen de ramen, onder de sessiemeter
  const wbZ = WALL_ITEMS.board.center.z;
  const boardFrame = box(env, 0.06, WALL_BOARD.h, WALL_BOARD.w, '#d8d8de', 0.03, WALL_BOARD.y, wbZ, { cast: false });
  boardTex = canvasTexture(1024, 616, () => {}, true);
  const boardMesh = plane(env, WALL_BOARD.w - 0.12, WALL_BOARD.h - 0.12, new THREE.MeshBasicMaterial({ map: boardTex.tex }), 0.065, WALL_BOARD.y, wbZ, 0, Math.PI / 2);
  boardMesh.userData.pick = boardFrame.userData.pick = { kind: 'board' };
  clockMesh.userData.pick = { kind: 'clock' };
  wallPickables = [boardMesh, boardFrame, clockMesh];
  buildNeon(env);
  buildDecor(env);
  buildExtrasEnv(env); // pingpongtafel, kerstboom, snacks, kantoorprijzen
  box(env, 0.12, 0.04, 1.0, '#9a9aa6', 0.08, WALL_BOARD.y - WALL_BOARD.h / 2 - 0.03, WALL_ITEMS.board.center.z, { cast: false }); // stiftenbakje onder het whiteboard

  // keuken
  const K = { white: '#e7e1d3', top: '#3a3a44' };
  box(env, 4.35, 0.9, 0.75, K.white, 14.575, 0.45, 0.375);
  box(env, 4.4, 0.06, 0.8, K.top, 14.575, 0.93, 0.4);
  for (let x = 12.75; x < 16.7; x += 0.72) box(env, 0.02, 0.8, 0.01, '#bdb6a6', x, 0.45, 0.755, { cast: false });
  box(env, 4.35, 0.7, 0.4, K.white, 14.575, 2.2, 0.2);
  box(env, 4.2, 0.03, 0.05, '#000', 14.575, 1.84, 0.36, { material: glow('#ffd9a0', 0.9), cast: false });
  // koffiemachine
  box(env, 0.45, 0.55, 0.4, '#2b2b33', 13.0, 1.235, 0.3);
  box(env, 0.47, 0.06, 0.42, '#3d3d48', 13.0, 1.53, 0.3);
  box(env, 0.08, 0.12, 0.08, '#555', 13.0, 1.13, 0.5);
  box(env, 0.3, 0.03, 0.2, '#555', 13.0, 0.975, 0.5);
  machines.coffee = { mat: glow('#000', 1.5), pos: { x: 13.0, y: 1.1, z: 0.5 }, busy: 0 };
  box(env, 0.07, 0.07, 0.02, '#000', 13.14, 1.4, 0.505, { material: machines.coffee.mat, cast: false });
  // spoelbak
  box(env, 0.7, 0.02, 0.45, '#8d97a6', 14.4, 0.965, 0.42, { cast: false });
  box(env, 0.05, 0.32, 0.05, '#b8c0cc', 14.4, 1.12, 0.2); box(env, 0.05, 0.05, 0.22, '#b8c0cc', 14.4, 1.27, 0.3);
  // magnetron
  box(env, 0.7, 0.42, 0.45, '#d9d9de', 15.8, 1.17, 0.3);
  machines.microwave = { mat: glow('#000', 1.3), busy: 0 };
  box(env, 0.42, 0.28, 0.02, '#000', 15.7, 1.17, 0.53, { material: machines.microwave.mat, cast: false });
  box(env, 0.14, 0.3, 0.02, '#555', 16.04, 1.17, 0.53, { cast: false });
  // koelkast
  box(env, 0.95, 2.0, 0.8, '#cfd8dc', 17.4, 1.0, 0.4);
  box(env, 0.96, 0.02, 0.02, '#9aa5aa', 17.4, 1.3, 0.81, { cast: false });
  box(env, 0.04, 0.4, 0.04, '#55606a', 17.0, 1.6, 0.83); box(env, 0.04, 0.4, 0.04, '#55606a', 17.0, 0.9, 0.83);
  box(env, 0.08, 0.08, 0.02, C.red, 17.6, 1.7, 0.81, { cast: false }); box(env, 0.08, 0.08, 0.02, C.green, 17.75, 1.55, 0.81, { cast: false });
  plant(env, 17.4, 0.4, false, 2.0); // plantje op de koelkast
  // waterkoeler
  box(env, 0.4, 0.9, 0.4, '#e8e8ee', 12.0, 0.45, 0.45);
  box(env, 0.32, 0.45, 0.32, '#8fd3ff', 12.0, 1.13, 0.45, { material: new THREE.MeshLambertMaterial({ color: '#8fd3ff', transparent: true, opacity: 0.75 }) });
  box(env, 0.06, 0.06, 0.06, '#3f7fd8', 12.0, 0.78, 0.67);
  // eettafel met krukken
  cyl(env, 0.62, 0.06, C.oak, 15.0, 0.75, 3.2, 14);
  cyl(env, 0.06, 0.72, '#2a2a2a', 15.0, 0.37, 3.2, 6);
  cyl(env, 0.3, 0.03, '#2a2a2a', 15.0, 0.02, 3.2, 10);
  box(env, 0.3, 0.08, 0.3, '#f2f2f2', 15.0, 0.82, 3.2); box(env, 0.08, 0.08, 0.08, C.red, 14.95, 0.89, 3.18); box(env, 0.08, 0.08, 0.08, C.amber, 15.06, 0.89, 3.24); box(env, 0.07, 0.07, 0.07, C.green, 15.0, 0.9, 3.12);
  const stools = [{ x: 14.15, z: 3.2 }, { x: 15.85, z: 3.2 }, { x: 15.0, z: 4.05 }];
  stools.forEach((s, i) => {
    cyl(env, 0.2, 0.06, '#e07a3a', s.x, 0.47, s.z, 8);
    cyl(env, 0.04, 0.44, '#2a2a2a', s.x, 0.22, s.z, 6);
    SPOT['stool' + i] = { x: s.x, z: s.z, face: faceTo(s, { x: 15.0, z: 3.2 }), seat: true };
  });

  // boekenkast als scheiding
  box(env, 0.4, 1.1, 2.6, C.oakDark, DIVX, 0.55, 5.6);
  for (const y of [0.3, 0.72]) for (let z = 4.45; z < 6.8; z += 0.13) {
    if (Math.random() < 0.18) continue;
    box(env, 0.04, 0.26 + Math.random() * 0.1, 0.1, pick(['#d84f6a', '#3f7fd8', '#3fae7a', '#e8c25a', '#8a5cd8', '#f4ecd8']), DIVX + 0.22, y + 0.14, z, { cast: false });
  }
  obstacles.push([DIVX - 0.2, 4.3, DIVX + 0.2, 6.9]);

  // lounge: bank, salontafel, statafel, lamp
  const sofa = '#3f7f8a';
  const sofaZ = SOFA_Z; // kijkt naar de tv
  box(env, 2.0, 0.42, 0.8, sofa, 14.2, 0.21, sofaZ);
  box(env, 2.0, 0.6, 0.22, shade(sofa, 0.8), 14.2, 0.62, sofaZ + 0.35);
  box(env, 0.2, 0.62, 0.8, shade(sofa, 0.85), 13.1, 0.31, sofaZ); box(env, 0.2, 0.62, 0.8, shade(sofa, 0.85), 15.3, 0.31, sofaZ);
  box(env, 0.9, 0.08, 0.62, shade(sofa, 1.15), 13.73, 0.46, sofaZ - 0.06); box(env, 0.9, 0.08, 0.62, shade(sofa, 1.15), 14.67, 0.46, sofaZ - 0.06);
  buildGraylogTv(env);
  box(env, 1.0, 0.06, 0.56, C.oak, 14.2, 0.4, 7.5); box(env, 0.9, 0.36, 0.46, C.oakDark, 14.2, 0.19, 7.5);
  box(env, 0.3, 0.03, 0.22, '#d84f6a', 14, 0.445, 7.45, { cast: false }); box(env, 0.26, 0.03, 0.2, '#3f7fd8', 14.4, 0.445, 7.55, { cast: false });
  cyl(env, 0.34, 0.05, C.oak, 12.0, 1.08, 9.0, 12); cyl(env, 0.05, 1.05, '#2a2a2a', 12.0, 0.53, 9.0, 6); cyl(env, 0.28, 0.03, '#2a2a2a', 12.0, 0.02, 9.0, 10); // statafel, naast de bank
  box(env, 0.05, 1.5, 0.05, '#2a2a2a', 15.95, 0.75, 5.9);
  box(env, 0.36, 0.3, 0.36, '#000', 15.95, 1.6, 5.9, { material: glow('#ffcf8a', 0.8) });
  lampLight.position.set(15.95, 1.4, 6.1);
  { // hoekbank: rug naar rechts, kijkt naar de salontafel
    const sx = 16.55, sz = 8.35;
    box(env, 0.8, 0.42, 2.0, sofa, sx, 0.21, sz);
    box(env, 0.22, 0.6, 2.0, shade(sofa, 0.8), sx + 0.35, 0.62, sz);
    box(env, 0.8, 0.62, 0.2, shade(sofa, 0.85), sx, 0.31, sz - 1.1); box(env, 0.8, 0.62, 0.2, shade(sofa, 0.85), sx, 0.31, sz + 1.1);
    box(env, 0.62, 0.08, 0.9, shade(sofa, 1.15), sx - 0.06, 0.46, sz - 0.47); box(env, 0.62, 0.08, 0.9, shade(sofa, 1.15), sx - 0.06, 0.46, sz + 0.47);
    box(env, 0.12, 0.3, 0.34, '#e8c25a', sx + 0.16, 0.62, sz + 0.75, { cast: false }); // kussentje
    obstacles.push([sx - 0.45, sz - 1.2, sx + 0.46, sz + 1.2]);
  }
  obstacles.push([13, sofaZ - 0.42, 15.4, sofaZ + 0.46], [13.1, 5.7, 15.3, 6.3], [13.65, 7.2, 14.75, 7.8], [11.66, 8.66, 12.34, 9.34], [15.8, 5.75, 16.1, 6.05]);
  obstacles.push([12.4, 0, 16.75, 0.8], [16.92, 0, 17.9, 0.82], [11.78, 0.22, 12.22, 0.68], [14.35, 2.55, 15.65, 3.85]);

  // grote planten
  plant(env, 0.55, FD - 0.55); plant(env, FW - 0.55, 4.6); plant(env, FW - 0.55, FD - 0.55); plant(env, DIVX, 3.75);

  // vaste plekken voor de pauze
  Object.assign(SPOT, {
    coffee: { x: 13.0, z: 1.25, face: Math.PI },
    fridge: { x: 17.25, z: 1.35, face: Math.PI },
    microwave: { x: 15.8, z: 1.25, face: Math.PI },
    water: { x: 12.0, z: 1.2, face: Math.PI },
    waterHang: { x: 12.85, z: 1.85, face: -2.2 },
    window0: { x: 2.4, z: 0.8, face: Math.PI }, window1: { x: 7.9, z: 0.8, face: Math.PI },
    sofa0: { x: 13.75, z: sofaZ - 0.2, face: Math.PI, seat: true }, sofa1: { x: 14.65, z: sofaZ - 0.2, face: Math.PI, seat: true },
    sofa2: { x: 16.35, z: 7.9, face: -Math.PI / 2, seat: true }, sofa3: { x: 16.35, z: 8.8, face: -Math.PI / 2, seat: true },
  });
  CHAT_PAIRS.length = 0;
  CHAT_PAIRS.push([{ x: 11.35, z: 9.0 }, { x: 12.65, z: 9.0 }], [{ x: 11.95, z: 7.5 }, { x: 12.75, z: 7.8 }], [{ x: 12.6, z: 2.4 }, { x: 13.4, z: 2.75 }]);

  // bureaus
  for (let i = 0; i < rows * COLS; i++) {
    const d = buildDesk(env, i);
    d.occupant = keep[i] ?? null;
    desks.push(d);
  }

  nav = new Nav(FW, FD, obstacles);
  drawBoard();

  // zon en schaduw over de hele vloer
  const cx = FW / 2, cz = FD / 2;
  sun.position.set(cx + 9, 20, cz + 13); sun.target.position.set(cx, 0, cz);
  const sc = sun.shadow.camera; const ext = Math.max(FW, FD) * 0.8;
  sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.near = 1; sc.far = 80; sc.updateProjectionMatrix();
  updateDaylight();
}

function resetView() {
  const target = new THREE.Vector3(FW / 2 + 0.4, 0.6, FD / 2);
  const sph = new THREE.Spherical(80, 0.92, 0.72);
  camera.position.copy(target).add(new THREE.Vector3().setFromSpherical(sph));
  controls.target.copy(target);
  camera.zoom = 1;
  viewSize = Math.max(11, (FW + FD) * 0.47);
  resize();
  controls.update();
}

function updateDaylight() {
  if (!windowTex) return;
  const day = drawWindow(windowTex.ctx, windowTex.cv.width, windowTex.cv.height);
  windowTex.tex.needsUpdate = true;
  for (const t of windowTex.clones || []) t.needsUpdate = true;
  sun.intensity = 0.7 + 1.6 * day;
  sun.color.set(day > 0.5 ? '#ffe6c4' : '#b9c4ff');
  hemi.intensity = 1.05 + 0.5 * day;
  lampLight.intensity = 3 * (1 - day);
  if (clockTex) { drawClock(clockTex.ctx, clockTex.cv.width, focus?.kind === 'clock'); clockTex.tex.needsUpdate = true; }
}
setInterval(updateDaylight, 30000);

// ---------- looproutes (A* over een raster) ----------
class Heap {
  constructor() { this.k = []; this.p = []; }
  get size() { return this.k.length; }
  push(k, p) {
    const a = this.k, b = this.p; a.push(k); b.push(p);
    let i = a.length - 1;
    while (i > 0) { const j = (i - 1) >> 1; if (b[j] <= b[i]) break; [a[i], a[j]] = [a[j], a[i]]; [b[i], b[j]] = [b[j], b[i]]; i = j; }
  }
  pop() {
    const a = this.k, b = this.p, top = a[0], lk = a.pop(), lp = b.pop();
    if (a.length) {
      a[0] = lk; b[0] = lp; let i = 0;
      for (;;) {
        const l = 2 * i + 1, r = l + 1; let m = i;
        if (l < a.length && b[l] < b[m]) m = l;
        if (r < a.length && b[r] < b[m]) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]]; [b[i], b[m]] = [b[m], b[i]]; i = m;
      }
    }
    return top;
  }
}
const DIRS = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
class Nav {
  constructor(width, depth, rects, cell = 0.2, r = 0.25) {
    this.cell = cell; this.nx = Math.ceil(width / cell); this.nz = Math.ceil(depth / cell);
    this.blocked = new Uint8Array(this.nx * this.nz);
    for (let iz = 0; iz < this.nz; iz++) for (let ix = 0; ix < this.nx; ix++) {
      const x = (ix + 0.5) * cell, z = (iz + 0.5) * cell;
      let b = x < 0.3 || z < 0.3 || x > width - 0.3 || z > depth - 0.3;
      if (!b) for (const q of rects) if (x > q[0] - r && x < q[2] + r && z > q[1] - r && z < q[3] + r) { b = true; break; }
      this.blocked[iz * this.nx + ix] = b ? 1 : 0;
    }
  }
  cellOf(x, z) { return [clamp(Math.floor(x / this.cell), 0, this.nx - 1), clamp(Math.floor(z / this.cell), 0, this.nz - 1)]; }
  free(ix, iz) { return ix >= 0 && iz >= 0 && ix < this.nx && iz < this.nz && !this.blocked[iz * this.nx + ix]; }
  nearest([ix, iz]) {
    if (this.free(ix, iz)) return [ix, iz];
    for (let r = 1; r < 30; r++) for (let dz = -r; dz <= r; dz++) for (let dx = -r; dx <= r; dx++) {
      if (Math.max(Math.abs(dx), Math.abs(dz)) === r && this.free(ix + dx, iz + dz)) return [ix + dx, iz + dz];
    }
    return [ix, iz];
  }
  center(i) { return { x: ((i % this.nx) + 0.5) * this.cell, z: (Math.floor(i / this.nx) + 0.5) * this.cell }; }
  clear(a, b) {
    const n = Math.ceil(Math.hypot(b.x - a.x, b.z - a.z) / (this.cell * 0.5));
    for (let i = 0; i <= n; i++) {
      const t = n ? i / n : 0;
      const [ix, iz] = this.cellOf(a.x + (b.x - a.x) * t, a.z + (b.z - a.z) * t);
      if (!this.free(ix, iz)) return false;
    }
    return true;
  }
  path(from, to) {
    const [sx, sz] = this.nearest(this.cellOf(from.x, from.z));
    const [gx, gz] = this.nearest(this.cellOf(to.x, to.z));
    const nx = this.nx, s = sz * nx + sx, goal = gz * nx + gx;
    const g = new Float32Array(nx * this.nz).fill(Infinity), came = new Int32Array(nx * this.nz).fill(-1), done = new Uint8Array(nx * this.nz);
    const h = (i) => { const dx = Math.abs((i % nx) - gx), dz = Math.abs(Math.floor(i / nx) - gz); return Math.max(dx, dz) + (Math.SQRT2 - 1) * Math.min(dx, dz); };
    const open = new Heap(); g[s] = 0; open.push(s, h(s));
    while (open.size) {
      const cur = open.pop();
      if (cur === goal) break;
      if (done[cur]) continue;
      done[cur] = 1;
      const cx = cur % nx, cz = Math.floor(cur / nx);
      for (const [dx, dz, cost] of DIRS) {
        const ax = cx + dx, az = cz + dz;
        if (!this.free(ax, az)) continue;
        if (dx && dz && (!this.free(cx + dx, cz) || !this.free(cx, cz + dz))) continue;
        const ni = az * nx + ax, ng = g[cur] + cost;
        if (ng < g[ni]) { g[ni] = ng; came[ni] = cur; open.push(ni, ng + h(ni)); }
      }
    }
    const pts = [];
    if (goal === s || came[goal] !== -1) {
      for (let c = goal; c !== -1; c = came[c]) { pts.push(this.center(c)); if (c === s) break; }
      pts.reverse();
    }
    pts.unshift({ x: from.x, z: from.z });
    pts.push({ x: to.x, z: to.z });
    const out = [pts[0]];
    for (let i = 0; i < pts.length - 1;) {
      let j = pts.length - 1;
      while (j > i + 1 && !this.clear(pts[i], pts[j])) j--;
      out.push(pts[j]); i = j;
    }
    return out.slice(1);
  }
}

// ---------- deeltjes: stoom en code ----------
const particles = [];
const pGeo = new THREE.BoxGeometry(0.06, 0.06, 0.06);
function spawn(x, y, z, color, o = {}) {
  if (reduceMotion) return;
  let p = particles.find((q) => !q.alive);
  if (!p) {
    if (particles.length > 160) return;
    p = { mesh: new THREE.Mesh(pGeo, new THREE.MeshBasicMaterial({ color, transparent: true })) };
    scene.add(p.mesh); particles.push(p);
  }
  p.alive = true; p.mesh.visible = true; p.mesh.material.color.set(color);
  p.mesh.position.set(x, y, z); p.mesh.scale.setScalar(o.size || 1);
  p.v = { x: o.vx || 0, y: o.vy ?? 0.4, z: o.vz || 0 }; p.life = p.max = o.life || 1.2; p.g = o.g || 0;
}
function updateParticles(dt) {
  for (const p of particles) {
    if (!p.alive) continue;
    p.life -= dt;
    if (p.life <= 0) { p.alive = false; p.mesh.visible = false; continue; }
    p.v.y += p.g * dt; // zwaartekracht (confetti, wegvliegende papiertjes)
    p.mesh.position.x += p.v.x * dt; p.mesh.position.y += p.v.y * dt; p.mesh.position.z += p.v.z * dt;
    // geland: blijft als confetti of papiertje op de vloer liggen (tot de schoonmaakrobot komt)
    if (p.g && p.mesh.position.y < 0.03) { dropLitter(p.mesh.position.x, p.mesh.position.z, '#' + p.mesh.material.color.getHexString()); p.alive = false; p.mesh.visible = false; }
    p.mesh.material.opacity = p.life / p.max;
  }
}

// ---------- poppetjes ----------
const ITEMS = {
  mug(parent) { const g = new THREE.Group(); box(g, 0.1, 0.12, 0.1, '#f2f2f2', 0, 0, 0); box(g, 0.08, 0.01, 0.08, '#5b3a1e', 0, 0.061, 0, { cast: false }); box(g, 0.03, 0.06, 0.03, '#f2f2f2', 0.065, 0, 0); parent.add(g); return g; },
  cup(parent) { const g = new THREE.Group(); box(g, 0.08, 0.12, 0.08, '#000', 0, 0, 0, { material: new THREE.MeshLambertMaterial({ color: '#bfe8ff', transparent: true, opacity: 0.8 }) }); box(g, 0.06, 0.01, 0.06, '#5fb8f0', 0, 0.04, 0, { cast: false }); parent.add(g); return g; },
  plate(parent) { const g = new THREE.Group(); box(g, 0.3, 0.025, 0.3, '#f2f2f2', 0, 0, 0); box(g, 0.12, 0.05, 0.1, '#e09a2f', -0.04, 0.035, 0); box(g, 0.08, 0.04, 0.08, '#3fae7a', 0.07, 0.03, 0.04); box(g, 0.07, 0.05, 0.07, '#d84f6a', 0.05, 0.035, -0.07); parent.add(g); return g; },
};
const CHAT_LINES = ['haha', 'koffie?', 'echt?', 'PR al gezien?', 'LGTM', 'lunch?', 'deploy vandaag?', 'nice!', 'die test…', 'jaaa', 'mwah', 'top', 'bug gevonden', 'ff pauze', 'weekend!', '…'];

const agents = new Map();
const reserved = new Map(); // plek -> agent-id
const chats = new Set();
let hoverId = null;

class Agent {
  constructor(session, deskIndex, placeAtDesk) {
    this.id = session.id;
    this.session = session;
    this.state = session.state;
    this.deskIndex = deskIndex;
    this.look = lookFor(session.id);
    this.baseShirt = this.look.shirt;
    if (repoSetting(repoOf(session)).shirt) this.look = { ...this.look, shirt: repoSetting(repoOf(session)).shirt };
    this.build();
    this.mode = 'idle'; this.sub = null; this.pose = 'stand';
    this.path = []; this.speed = 1.4; this.onArrive = null; this.heading = 0; this.walkPhase = 0;
    this.steps = null; this.step = null; this.actTimer = 0; this.restTimer = 0;
    this.item = null; this.itemKind = null; this.itemAge = 0;
    this.chat = null; this.activity = ''; this.lastActivity = null; this.lastAte = -1e9;
    this.say = null; this.sayTimer = 0; this.leaving = false; this.scaleT = 1; this.puff = 0;
    this.makeLabel();
    const desk = desks[deskIndex];
    if (placeAtDesk) {
      this.root.position.set(desk.seat.x, 0, desk.seat.z);
      if (this.state === 'waiting') { this.root.position.set(desk.standSpot.x, 0, desk.standSpot.z); this.sitDesk('wait'); }
      else if (this.state === 'working') this.sitDesk('work');
      else { this.sitDesk('rest'); this.restTimer = rand(1, 10); }
    } else {
      this.root.position.set(0.95, 0, 0.45);
      this.scaleT = 0; this.root.scale.setScalar(0.01);
      this.followState(true);
    }
    this.root.rotation.y = this.heading;
    this.updateBadge();
  }
  get desk() { return desks[this.deskIndex]; }

  build() {
    const L = this.look, root = new THREE.Group(), body = new THREE.Group();
    root.add(body); scene.add(root);
    const pickables = [];
    const b = (p, w, h, d, c, x, y, z) => { const m = box(p, w, h, d, c, x, y, z); pickables.push(m); return m; };
    const limb = (x, y) => { const g = new THREE.Group(); g.position.set(x, y, 0); body.add(g); return g; };
    this.legL = limb(-0.11, 0.5); this.legR = limb(0.11, 0.5);
    for (const leg of [this.legL, this.legR]) { b(leg, 0.17, 0.46, 0.2, L.pants, 0, -0.23, 0); b(leg, 0.18, 0.07, 0.25, '#2a2a2a', 0, -0.47, 0.025); }
    this.shirtParts = [[b(body, 0.5, 0.56, 0.28, L.shirt, 0, 0.78, 0), 1], [b(body, 0.2, 0.05, 0.02, shade(L.shirt, 0.8), 0, 1.0, 0.141), 0.8]];
    this.armL = limb(-0.33, 1.02); this.armR = limb(0.33, 1.02);
    for (const arm of [this.armL, this.armR]) { this.shirtParts.push([b(arm, 0.15, 0.32, 0.18, shade(L.shirt, 0.85), 0, -0.14, 0), 0.85]); b(arm, 0.13, 0.2, 0.15, L.skin, 0, -0.39, 0); }
    this.hand = new THREE.Group(); this.hand.position.set(0, -0.5, 0.06); this.armR.add(this.hand);
    this.head = new THREE.Group(); this.head.position.set(0, 1.06, 0); body.add(this.head);
    b(this.head, 0.42, 0.42, 0.4, L.skin, 0, 0.21, 0);
    b(this.head, 0.46, 0.11, 0.44, L.hair, 0, 0.44, 0);
    b(this.head, 0.46, 0.32, 0.08, L.hair, 0, 0.3, -0.19);
    b(this.head, 0.06, 0.2, 0.36, L.hair, -0.22, 0.32, -0.02); b(this.head, 0.06, 0.2, 0.36, L.hair, 0.22, 0.32, -0.02);
    this.eyes = [b(this.head, 0.07, 0.08, 0.02, '#1b1b2b', -0.09, 0.23, 0.205), b(this.head, 0.07, 0.08, 0.02, '#1b1b2b', 0.09, 0.23, 0.205)];
    this.mouth = b(this.head, 0.1, 0.03, 0.02, '#8a3b3b', 0, 0.12, 0.205);
    for (const m of pickables) m.userData.pick = { kind: 'agent', id: this.id };
    this.root = root; this.body = body;
    if (this.session && this.buildHat) this.buildHat();
    this.root = root; this.body = body;
  }
  // shirtkleur opnieuw zetten (per repo in te stellen)
  applyShirt() {
    const col = (this.session && repoSetting(repoOf(this.session)).shirt) || this.baseShirt || this.look.shirt;
    if (this.shirtCol === col) return;
    this.shirtCol = col; this.look = { ...this.look, shirt: col };
    for (const [m, f] of this.shirtParts) m.material = mat(f === 1 ? col : shade(col, f));
  }
  makeLabel() {
    const el = document.createElement('div');
    el.className = 'label';
    el.innerHTML = '<div class="tag"><i></i><span></span></div>';
    document.getElementById('labels').appendChild(el);
    const bubble = document.createElement('div');
    bubble.className = 'bubble'; bubble.hidden = true;
    document.getElementById('bubbles').appendChild(bubble);
    this.label = el; this.bubbleEl = bubble; this.tagDot = el.querySelector('i'); this.tagText = el.querySelector('span');
  }
  setSession(s) {
    const prevRepo = repoOf(this.session);
    this.session = s;
    if (repoOf(s) !== prevRepo) { this.applyShirt(); this.buildHat(); } // ander project: ander hoofddeksel
    const prev = this.state;
    this.state = s.state;
    if (prev !== s.state) this.followState(false);
  }

  // Reageer op een nieuwe status van de server.
  followState(entering) {
    if (this.leaving) return;
    if (drill) return this.goDrill();
    if (this.state === 'working') this.goDesk('work', !entering);
    else if (this.state === 'waiting') this.goDesk('wait', true);
    else if (entering) this.goDesk('rest', false);
    else if (this.mode === 'desk' || this.sub === 'work' || this.sub === 'wait' || this.mode === 'walk') {
      // net klaar: even blijven zitten, dan opstaan
      if (this.mode === 'desk') {
        if (this.sub === 'wait') { this.sitDesk('rest'); } // van staan naar zitten
        else { this.sub = 'rest'; this.pose = 'sit-rest'; this.activity = 'rust uit aan het bureau'; }
        this.restTimer = rand(3, 8);
      }
      else this.goDesk('rest', false);
    }
  }

  walkTo(target, speed, onArrive) {
    this.target = { x: target.x, z: target.z };
    this.path = nav.path({ x: this.root.position.x, z: this.root.position.z }, target);
    this.speed = speed; this.onArrive = onArrive; this.mode = 'walk'; this.pose = 'walk';
  }
  repath() { if (this.mode === 'walk' && this.target) this.path = nav.path({ x: this.root.position.x, z: this.root.position.z }, this.target); }

  dropItem() { if (this.item) { this.hand.remove(this.item); this.item = null; this.itemKind = null; } }
  holdItem(kind) {
    this.dropItem();
    this.item = ITEMS[kind](this.hand); this.itemKind = kind; this.itemAge = 0;
    this.item.position.set(0, 0, 0.04);
  }

  cancelActivity() {
    if (this.step?.spot) release(this.step.spot, this);
    if (this.step?.started && this.step.onCancel) this.step.onCancel(this);
    this.steps = null; this.step = null; this.actTimer = 0;
    if (this.chat) { const c = this.chat; this.chat = null; endChat(c); }
  }

  goDesk(sub, fast) {
    if (drill) return this.goDrill();
    this.cancelActivity();
    if (sub !== 'rest') this.dropItem();
    const d = this.desk;
    const spot = sub === 'wait' ? d.standSpot : d.seat;
    const arrive = () => this.sitDesk(sub);
    this.activity = sub === 'rest' ? 'loopt terug naar het bureau' : sub === 'work' ? 'gaat aan het werk' : sub === 'sleep' ? 'zoekt zijn bureau op voor een dutje' : 'komt eraan';
    if (Math.hypot(this.root.position.x - spot.x, this.root.position.z - spot.z) < 0.08) arrive();
    else this.walkTo(spot, fast ? 2.9 : 1.5, arrive);
  }
  sitDesk(sub) {
    this.mode = 'desk'; this.sub = sub; this.heading = 0; this.path = [];
    const d = this.desk;
    if (sub === 'wait') { this.root.position.set(d.standSpot.x, 0, d.standSpot.z); this.pose = 'wave'; this.activity = 'steekt zijn hand op'; }
    else if (sub === 'sleep') { this.root.position.set(d.seat.x, 0, d.seat.z); this.pose = 'sleep'; this.activity = 'doet een dutje'; this.toSleep = false; this.dropItem(); }
    else { this.root.position.set(d.seat.x, 0, d.seat.z); this.pose = sub === 'work' ? 'sit-type' : 'sit-rest'; this.activity = sub === 'work' ? 'typt' : 'rust uit aan het bureau'; }
    if (sub === 'rest') this.restTimer = rand(12, 26);
  }

  runSteps(steps, label) {
    this.cancelActivity();
    this.sub = null;
    this.steps = steps.slice(); this.activity = label;
    this.nextStep();
  }
  nextStep() {
    if (this.step?.spot) release(this.step.spot, this);
    const st = this.steps?.shift();
    this.step = st || null;
    if (!st) { this.steps = null; if (this.state === 'coffee' && !this.leaving) this.chooseActivity(); return; }
    if (st.spot) reserve(st.spot, this);
    if (st.label) this.activity = st.label;
    const target = st.spot ? SPOT[st.spot] : st.pos;
    this.walkTo(target, st.speed || 1.35, () => {
      this.mode = 'act';
      this.heading = st.face ?? target.face ?? this.heading;
      this.root.position.set(target.x, 0, target.z);
      this.pose = st.pose; this.actTimer = st.dur;
      if (st.label) this.activity = st.label;
      st.started = true;
      st.onStart?.(this);
    });
  }

  chooseActivity() {
    if (this.leaving || this.state !== 'coffee') return;
    if (drill) return this.goDrill();
    const opts = [];
    if (isFree('coffee')) opts.push(['coffee', 3]);
    if (isFree('water')) opts.push(['water', 2]);
    if (isFree('fridge') && isFree('microwave') && freeStool() && performance.now() - this.lastAte > 120000) opts.push(['food', 2]);
    if (findPartner(this) && freePair() >= 0) opts.push(['chat', 3.5]);
    if (freeOf(['sofa0', 'sofa1', 'sofa2', 'sofa3'])) opts.push(['sofa', 1.5]);
    if (freeOf(['window0', 'window1'])) opts.push(['window', 1]);
    if (on('help') && workersToHelp(this).length) opts.push(['help', 2.6]);
    if (on('pong') && !pongGame && isFree('pong') && findPartner(this)) opts.push(['pingpong', 2.2]);
    if (on('pool') && !poolGame && isFree('pool') && findPartner(this)) opts.push(['pool', 2.2]);
    if (on('darts') && !dartGame && isFree('darts') && findPartner(this)) opts.push(['darts', 2.0]);
    if (on('planes') && planeTarget(this)) opts.push(['plane', 0.7]);
    if (pizzaBoxes && performance.now() - (this.lastPizza || 0) > 60000) opts.push(['pizza', 5]);
    if (snackTime() && freeStool()) opts.push(['snack', snackTime() === 'borrel' ? 5 : 3.5]);
    if (on('plants') && plants.some((p) => plantHealth(p.i) < 0.7)) opts.push(['plant', 2.5]);
    if (on('cat') && catIdle()) opts.push(['cat', 1.6]);
    opts.push(['desk', 1.2]);
    const choices = opts.filter(([k]) => k !== this.lastActivity);
    const act = weighted(choices.length ? choices : opts);
    this.lastActivity = act;
    if (act !== 'chat' && act !== 'sofa' && act !== 'window' && act !== 'desk') this.dropItem();
    ACTIVITIES[act](this);
  }

  leave() {
    if (this.leaving) return;
    this.leaving = true;
    this.cancelActivity();
    this.desk.occupant = null;
    this.activity = 'gaat naar huis';
    this.walkTo({ x: 0.95, z: 0.45 }, 1.8, () => { this.mode = 'gone'; this.scaleT = 0; });
  }

  sayLine(text, dur = 1.8) { this.say = text; this.sayTimer = dur; }

  update(dt, t) {
    // lopen
    if (this.mode === 'walk') {
      const p = this.path[0];
      if (!p) { this.mode = 'idle'; this.pose = 'stand'; const cb = this.onArrive; this.onArrive = null; cb && cb(); }
      else {
        const pos = this.root.position, dx = p.x - pos.x, dz = p.z - pos.z, dist = Math.hypot(dx, dz), stepLen = this.speed * dt;
        if (dist <= stepLen) { pos.x = p.x; pos.z = p.z; this.path.shift(); }
        else { pos.x += (dx / dist) * stepLen; pos.z += (dz / dist) * stepLen; this.heading = Math.atan2(dx, dz); }
      }
    }
    this.root.rotation.y = lerpAngle(this.root.rotation.y, this.heading, 1 - Math.exp(-dt * 12));

    // bezig met een activiteit
    if (this.mode === 'act') {
      this.step?.tick?.(this, dt, t);
      this.actTimer -= dt;
      if (this.actTimer <= 0) { this.step?.onEnd?.(this); this.nextStep(); }
    }
    // pauze aan het bureau
    if (this.mode === 'desk' && this.sub === 'rest' && this.state === 'coffee' && !this.leaving) {
      this.restTimer -= dt;
      if (this.restTimer <= 0) this.chooseActivity();
    }
    // een mok of beker raak je na een tijdje kwijt
    if (this.item) { this.itemAge += dt; if (this.itemAge > 50 && this.mode !== 'act') this.dropItem(); }

    // binnenkomen en weggaan
    const targetScale = this.mode === 'gone' ? 0 : 1;
    this.scaleT += (targetScale - this.scaleT) * (1 - Math.exp(-dt * 6));
    this.root.scale.setScalar(Math.max(0.01, this.scaleT));

    // deeltjes
    this.puff -= dt;
    if (this.puff <= 0) {
      this.puff = 0.35;
      const d = this.desk;
      if (on('sparks') && this.mode === 'desk' && this.sub === 'work') spawn(d.x + rand(-0.2, 0.2), 1.05, d.z + 0.05, pick([C.green, '#7fc8ff', C.amber]), { vy: 0.55, life: 1.1 });
      if (this.itemKind === 'mug' && Math.random() < 0.5) { const w = this.hand.getWorldPosition(new THREE.Vector3()); spawn(w.x, w.y + 0.12, w.z, '#e8e8f0', { vy: 0.35, vx: rand(-0.05, 0.05), life: 1.0, size: 0.7 }); }
    }
    if (this.sayTimer > 0) { this.sayTimer -= dt; if (this.sayTimer <= 0) this.say = null; }
    this.extraUpdate(dt);
    this.applyPose(dt, t);
  }

  applyPose(dt, t) {
    const s = this.look.seed;
    let legL = 0, legR = 0, armL = 0, armR = 0, armLz = 0, armRz = 0, headX = 0, headY = 0, bodyY = 0;
    const sip = (period, len) => ((t + s * 0.37) % period) < len;
    switch (this.pose) {
      case 'pet': { // aaien: hand naar de kat, heen en weer
        const h = this.catH ?? 0.8;
        armR = h > 0.95 ? -2.1 : h > 0.5 ? -1.45 : -0.75; armRz = Math.sin(t * 5) * 0.25; armL = -0.15;
        headX = h < 0.3 ? 0.5 : h > 0.95 ? -0.15 : 0.2; bodyY = h < 0.3 ? -0.05 : 0;
        break;
      }
      case 'cue': // pool: voorover gebogen, linkerhand als brug, rechterarm stoot
        armL = -1.35; armLz = 0.25; armR = -0.75 + (this.cue ? Math.max(0, Math.sin(t * 5)) * 0.25 : 0);
        headX = 0.4; bodyY = -0.04;
        break;
      case 'dart': // darts: pijltje naast het hoofd, dan uitgooien
        armR = this.throwT > 0 ? -1.35 : -2.15; armRz = -0.15; armL = -0.35; headX = -0.05;
        break;
      case 'throw': // bolletje wol gooien
        armR = this.swingT > 0 ? -2.3 : -0.5; armRz = this.swingT > 0 ? 0.3 : 0; armL = -0.2; headX = 0.2;
        break;
      case 'pour': // gieter schuin boven de plant
        armR = -1.5; armRz = 0.2; armL = -0.3; headX = 0.35;
        break;
      case 'walk': {
        this.walkPhase += dt * this.speed * 4.6;
        const w = Math.sin(this.walkPhase);
        legL = w * 0.75; legR = -w * 0.75; armL = -w * 0.6; armR = this.item ? -0.95 : w * 0.6;
        bodyY = Math.abs(Math.cos(this.walkPhase)) * 0.05;
        break;
      }
      case 'sit-type':
        legL = legR = -Math.PI / 2;
        armL = -1.22 + Math.sin(t * 23 + s) * 0.09; armR = -1.22 + Math.sin(t * 23 + s + 2) * 0.09;
        headX = 0.18 + Math.sin(t * 2) * 0.03;
        break;
      case 'sit-rest':
        legL = legR = -Math.PI / 2;
        armL = -0.9;
        armR = this.item ? (sip(5, 1.3) ? -2.35 : -0.95) : -0.9;
        headX = this.item && sip(5, 1.3) ? -0.25 : -0.05; headY = Math.sin(t * 0.5 + s) * 0.25;
        break;
      case 'sit-relax':
        legL = legR = -1.35;
        armL = -0.35; armR = this.item ? (sip(6, 1.3) ? -2.35 : -0.8) : -0.35;
        headX = -0.1; headY = Math.sin(t * 0.4 + s) * 0.35;
        break;
      case 'eat':
        legL = legR = -Math.PI / 2;
        armL = -0.95; armR = sip(1.8, 0.7) ? -2.15 : -1.1; headX = 0.2;
        break;
      case 'wave': {
        // wacht hij al 5 minuten, dan springt hij op en neer en zwaait hij wild
        const urgent = on('urgent') && this.session && Date.now() - (this.session.since || 0) > URGENT_MS;
        armR = -Math.PI + 0.15; armRz = Math.sin(t * (urgent ? 16 : 9)) * (urgent ? 0.6 : 0.4); armL = urgent ? -Math.PI + 0.3 : 0.15; armLz = urgent ? -Math.sin(t * 16) * 0.5 : -0.35;
        bodyY = Math.abs(Math.sin(t * (urgent ? 7 : 4.5))) * (urgent ? 0.22 : 0.04); headX = -0.08;
        break;
      }
      case 'sleep': // hoofd op de armen op het bureau
        legL = legR = -Math.PI / 2; armL = armR = -1.5; armLz = 0.45; armRz = -0.45; headX = 0.95; bodyY = -0.02 + Math.sin(t * 1.2 + s) * 0.008;
        break;
      case 'pong': { // klaar om te slaan; bij een slag zwaait de arm door
        const swing = this.swingT > 0;
        armR = swing ? -1.9 : -1.1; armRz = swing ? 0.6 : Math.sin(t * 3 + s) * 0.1; armL = -0.4; armLz = -0.2;
        bodyY = Math.abs(Math.sin(t * 5 + s)) * 0.03; headX = 0.05;
        break;
      }
      case 'operate':
        armL = -1.3 + Math.sin(t * 5 + s) * 0.08; armR = -1.3 + Math.cos(t * 4 + s) * 0.08; headX = 0.2;
        break;
      case 'drink':
        armR = this.item ? (sip(4.5, 1.2) ? -2.35 : -0.95) : 0; headX = this.item && sip(4.5, 1.2) ? -0.25 : 0;
        break;
      case 'chat': {
        const talking = !!this.say;
        armL = talking ? -0.5 + Math.sin(t * 6 + s) * 0.35 : -0.1;
        armR = this.item ? (sip(6, 1.1) && !talking ? -2.35 : -0.95) : (talking ? -0.4 + Math.cos(t * 5 + s) * 0.3 : -0.1);
        headX = Math.sin(t * (talking ? 8 : 2) + s) * 0.06; headY = Math.sin(t * 0.7 + s) * 0.12;
        break;
      }
      case 'watch': {
        // licht voorover, hand aan de kin; wijst af en toe naar het scherm
        const pointing = !!this.say && sip(3, 1.4);
        armL = 0.3; armLz = -0.12;
        armR = this.item ? -0.95 : pointing ? -1.55 : -2.05; armRz = pointing ? 0 : -0.45;
        headX = 0.32 + Math.sin(t * 1.3 + s) * 0.05; headY = Math.sin(t * 0.6 + s) * 0.08; bodyY = -0.02;
        break;
      }
      case 'gaze':
        armL = 0.35; armR = this.item ? -0.95 : 0.35; armLz = -0.15; armRz = this.item ? 0 : 0.15; headX = -0.18; headY = Math.sin(t * 0.3 + s) * 0.3;
        break;
      default:
        armR = this.item ? -0.95 : 0;
    }
    if (this.session && isStuck(this)) { // vastgelopen: krabt op zijn hoofd
      armR = -2.75; armRz = -0.55 + Math.sin(t * 14) * 0.12; headX = -0.05; headY = Math.sin(t * 0.8) * 0.2;
    }
    if (this.carry) { armL = armR = -1.35; armLz = 0.1; armRz = -0.1; } // pizzadozen dragen
    if (this.panic) { // de tv is rood: rennen met de handen in de lucht
      armL = armR = -Math.PI + 0.25; armLz = -0.3 + Math.sin(t * 17 + s) * 0.4; armRz = 0.3 + Math.sin(t * 17 + s + 1.3) * 0.4; headX = -0.15; headY = Math.sin(t * 7) * 0.35;
    }
    if (this.cheerT > 0) { // feest: armen omhoog en springen
      armL = armR = -Math.PI + 0.3; armLz = Math.sin(t * 10) * 0.35; armRz = -Math.sin(t * 10) * 0.35;
      bodyY = Math.abs(Math.sin(t * 8)) * 0.16; headX = -0.2;
    }
    const k = 1 - Math.exp(-dt * (this.pose === 'walk' ? 30 : 12));
    const L = (o, prop, v) => { o.rotation[prop] += (v - o.rotation[prop]) * k; };
    L(this.legL, 'x', legL); L(this.legR, 'x', legR);
    L(this.armL, 'x', armL); L(this.armR, 'x', armR); L(this.armL, 'z', armLz); L(this.armR, 'z', armRz);
    L(this.head, 'x', headX); L(this.head, 'y', headY);
    this.body.position.y += (bodyY - this.body.position.y) * k;
    // knipperen
    const blink = ((t * 1000 + s * 131) % 4200) < 120;
    for (const e of this.eyes) e.scale.y = blink ? 0.15 : 1;
    const open = this.say || this.pose === 'wave' || this.panic;
    this.mouth.scale.set(open ? 0.7 : 1, open ? 2.6 : 1, 1);
  }

  dispose() {
    scene.remove(this.root);
    this.label.remove();
    this.bubbleEl.remove();
    this.dropItem();
  }
}

// ---------- plekken en pauze-activiteiten ----------
function reserve(spot, a) { reserved.set(spot, a.id); }
function release(spot, a) { if (reserved.get(spot) === a.id) reserved.delete(spot); }
const isFree = (spot) => !reserved.has(spot);
const freeOf = (list) => list.filter(isFree);
function freeStool() { return freeOf(['stool0', 'stool1', 'stool2'])[0]; }
function freePair() { for (let i = 0; i < CHAT_PAIRS.length; i++) if (isFree('pair' + i)) return i; return -1; }
function findPartner(a) {
  const options = [...agents.values()].filter((b) => b !== a && b.state === 'coffee' && !b.leaving && !b.chat && b.mode !== 'gone'
    && !(b.step && (b.step.busy)) && !(b.mode === 'walk' && b.steps === null && b.sub !== 'rest')
    && b.sub !== 'sleep' && !b.toSleep && !b.pong && !b.dice && !b.pool && !b.darts);
  return options.length ? pick(options) : null;
}

const ACTIVITIES = {
  coffee(a) {
    a.runSteps([
      { spot: 'coffee', pose: 'operate', dur: rand(3.5, 5), busy: true, label: 'zet koffie',
        onStart: () => { machines.coffee.busy++; }, onEnd: (ag) => { machines.coffee.busy--; ag.holdItem('mug'); bump('coffee', ag); },
        onCancel: () => { machines.coffee.busy--; } },
      Math.random() < 0.5 && isFree('waterHang')
        ? { spot: 'waterHang', pose: 'drink', dur: rand(6, 10), label: 'drinkt koffie' }
        : { pos: randomLoungePoint(), pose: 'drink', dur: rand(6, 10), label: 'drinkt koffie' },
    ], 'haalt koffie');
  },
  water(a) {
    a.runSteps([
      { spot: 'water', pose: 'operate', dur: rand(2.5, 3.5), busy: true, label: 'tapt water', onEnd: (ag) => ag.holdItem('cup') },
      { spot: isFree('waterHang') ? 'waterHang' : null, pos: randomLoungePoint(), pose: 'drink', dur: rand(5, 9), label: 'drinkt water' },
    ].map((s) => (s.spot === null ? { ...s, spot: undefined } : s)), 'pakt water');
  },
  food(a) {
    const stool = freeStool();
    let plate = null;
    a.runSteps([
      { spot: 'fridge', pose: 'operate', dur: rand(2, 3), busy: true, label: 'zoekt iets in de koelkast' },
      { spot: 'microwave', pose: 'operate', dur: rand(4.5, 6), busy: true, label: 'warmt eten op',
        onStart: () => { machines.microwave.busy++; }, onEnd: (ag) => { machines.microwave.busy--; ag.holdItem('plate'); },
        onCancel: () => { machines.microwave.busy--; } },
      { spot: stool, pose: 'eat', dur: rand(9, 14), busy: true, label: 'eet wat',
        onStart: (ag) => {
          ag.dropItem();
          plate = ITEMS.plate(scene);
          const sp = SPOT[stool];
          plate.position.set(sp.x + (15.0 - sp.x) * 0.45, 0.79, sp.z + (3.2 - sp.z) * 0.45);
          ag.lastAte = performance.now();
        },
        onEnd: () => { if (plate) scene.remove(plate); }, onCancel: () => { if (plate) scene.remove(plate); } },
    ], 'maakt eten');
  },
  chat(a) {
    const b = findPartner(a), i = freePair();
    if (!b || i < 0) return ACTIVITIES.desk(a);
    startChat(a, b, i);
  },
  sofa(a) {
    const seat = pick(freeOf(['sofa0', 'sofa1', 'sofa2', 'sofa3']));
    a.runSteps([{ spot: seat, pose: 'sit-relax', dur: rand(10, 18), label: 'zit op de bank' }], 'loopt naar de bank');
  },
  window(a) {
    const spot = pick(freeOf(['window0', 'window1']));
    a.runSteps([{ spot, pose: 'gaze', dur: rand(6, 11), label: 'kijkt naar buiten' }], 'loopt naar het raam');
  },
  desk(a) { a.goDesk('rest', false); },
  // naast een werkende collega gaan staan, meekijken en (ongevraagd) advies geven
  help(a) {
    const b = pick(workersToHelp(a));
    if (!b) return ACTIVITIES.desk(a);
    const name = shortName(b.session.name);
    a.runSteps([{
      spot: 'kibitz' + b.deskIndex, pose: 'watch', dur: rand(12, 20), kind: 'help', busy: true, helpId: b.id, label: `kijkt mee met ${name}`,
      next: rand(1.5, 3),
      onStart: (ag) => { bump('help', ag); addXp(ag, 5); },
      tick(ag, dt) {
        if (b.leaving || b.state !== 'working' || b.mode !== 'desk' || !agents.has(b.id)) { ag.actTimer = 0; return; }
        this.next -= dt;
        if (this.next > 0) return;
        if (!ag.say && !b.say) {
          if (Math.random() < 0.3 && this.spoke) b.sayLine(pick(HELP_REPLIES), 2.2);
          else { ag.sayLine(helpLine(b), 2.6); this.spoke = true; }
        }
        this.next = rand(3.2, 5.5);
      },
    }], `loopt naar ${name}`);
  },
};
function workersToHelp(a) {
  return [...agents.values()].filter((b) => b !== a && !b.leaving && b.state === 'working' && b.mode === 'desk' && b.sub === 'work' && isFree('kibitz' + b.deskIndex));
}
// Advies dat past bij wat de collega op dat moment doet.
const HELP_BY_TOOL = {
  Bash: ['draai je de tests ook?', 'check de exit code', 'klopt die flag?', 'misschien eerst een dry-run?'],
  PowerShell: ['let op de quotes', 'check de exit code', 'werkt dat ook in Bash?'],
  Edit: ['nette edit', 'die regel mag weg', 'let op de types', 'vergeet de test niet'],
  Write: ['nieuw bestand? spannend', 'klopt de naam?'],
  Read: ['lees ook de tests', 'kijk ook naar de imports', 'regel 42 is interessant'],
  Grep: ['zoek ook in api/', 'probeer een ruimere regex', 'hoofdletters?'],
  Glob: ['ook *.tsx?'],
  WebFetch: ['staat het in de docs?'], WebSearch: ['staat het in de docs?'],
  Agent: ['laat die maar zoeken', 'goed idee, uitbesteden'],
};
const HELP_GENERAL = ['ah, slim!', 'typo daar?', 'LGTM', 'misschien een cache?', 'check de logs', 'mooi zo', 'al gecommit?', 'hmm…', 'die ken ik!', 'en de edge cases?', 'ziet er goed uit'];
const HELP_REPLIES = ['dank je', 'goed punt', 'ssst, ik typ', 'bijna klaar', 'zie ik', 'klopt!', 'haha ja', 'doe ik zo'];
function helpLine(b) {
  const tool = (String(b.session.detail || '').match(/met (\w+)/) || [])[1];
  return pick([...(HELP_BY_TOOL[tool] || []), ...(HELP_BY_TOOL[tool] ? [] : ['wat doe je nu?']), ...HELP_GENERAL]);
}
function randomLoungePoint() {
  for (let i = 0; i < 20; i++) {
    const p = { x: rand(11.5, FW - 0.6), z: rand(7.2, Math.min(10.3, FD - 0.8)) };
    const [ix, iz] = nav.cellOf(p.x, p.z);
    if (nav.free(ix, iz)) return { ...p, face: rand(-Math.PI, Math.PI) };
  }
  return { x: 13.0, z: 7.5, face: 0 };
}

function startChat(a, b, i) {
  const pair = CHAT_PAIRS[i];
  const chat = { a, b, i, timer: rand(9, 16), wait: 16, started: false, next: 0.6, turn: 0 };
  chats.add(chat);
  reserved.set('pair' + i, a.id);
  for (const [me, other, k] of [[a, b, 0], [b, a, 1]]) {
    me.runSteps([{ kind: 'chat', pos: { ...pair[k] }, face: faceTo(pair[k], pair[1 - k]), pose: 'stand', dur: 1e9, label: `kletst met ${shortName(other.session.name)}` }],
      `loopt naar ${shortName(other.session.name)}`);
    me.chat = chat;
  }
}
function endChat(chat) {
  if (!chats.has(chat)) return;
  chats.delete(chat);
  reserved.delete('pair' + chat.i);
  for (const x of [chat.a, chat.b]) {
    if (x.chat === chat) {
      x.chat = null; x.say = null;
      // ook als hij nog onderweg was: stoppen en iets anders gaan doen
      if (x.step?.kind === 'chat') { x.steps = []; x.nextStep(); }
    }
  }
}
function updateChats(dt) {
  for (const c of [...chats]) {
    const { a, b } = c;
    if (a.chat !== c || b.chat !== c || a.leaving || b.leaving) { endChat(c); continue; }
    const there = a.mode === 'act' && b.mode === 'act';
    if (!c.started) {
      c.wait -= dt;
      if (c.wait <= 0) { endChat(c); continue; }
      if (there) { c.started = true; a.pose = b.pose = 'chat'; }
      continue;
    }
    c.timer -= dt; c.next -= dt;
    if (c.next <= 0) { const sp = c.turn++ % 2 ? b : a; sp.sayLine(chatLineFor(sp), 2.6); c.next = rand(2.7, 3.4); }
    if (c.timer <= 0) endChat(c);
  }
}

// ---------- bureaus bijwerken ----------
function updateDesks(dt, t) {
  const firstFree = desks.find((d) => !d.occupant);
  for (const d of desks) {
    const ag = d.occupant ? agents.get(d.occupant) : null;
    const atDesk = ag && ag.mode === 'desk';
    const watching = viewedDesk() === d.index;
    // kijk je mee op dit scherm, dan blijft de laptop open
    const open = (atDesk && (ag.sub === 'work' || ag.sub === 'wait')) || (watching && focus?.kind === 'screen');
    d.screenView.visible = watching && d.lid > -0.4;
    const target = open ? 0.22 : -Math.PI / 2;
    d.lid += (target - d.lid) * (1 - Math.exp(-dt * 6));
    d.hinge.rotation.x = d.lid;
    const working = open && ag?.state === 'working';
    d.logoMat.emissive.set(working ? ((t * 3) % 2 < 1 ? '#ffd27a' : '#fff4c8') : open ? '#9aa3b5' : '#000000');
    d.screenMat.emissive.set(open ? (working ? '#6fb8ff' : '#2f4f7f') : '#000000');
    const st = ag ? ag.state : null;
    const blinkOn = st === 'coffee' || (t * 2.2) % 2 < 1.3;
    d.lampMat.emissive.set(on('lamp') && st && blinkOn ? STATE_COLOR[st] : '#000000');
    d.mug.visible = on('deskMug') && !!ag && !(ag.itemKind === 'mug');
    d.holo.visible = on('holo') && d === firstFree;
    if (d.holo.visible) { d.holo.rotation.y = t * 1.6; d.holo.position.y = 1.35 + Math.sin(t * 2.4) * 0.06; }
    d.ring.visible = on('ring') && !!ag && ag.state === 'waiting' && !ag.leaving;
    if (d.ring.visible) { const p = (t * 1.4) % 1; d.ring.scale.setScalar(0.8 + p * 0.5); d.ring.material.opacity = 0.9 * (1 - p); }
    drawPlate(d, ag ? shortName(ag.session.name) : 'Vrij');
    updateDeskExtras(d, ag, dt, t);
    if (ag && atDesk && ag.sub === 'rest' && !ag.item && Math.random() < dt * 1.2) spawn(d.x + 0.38, 0.95, d.z + 0.08, '#e8e8f0', { vy: 0.3, life: 0.9, size: 0.6 });
  }
  // keukenapparaten
  machines.coffee.mat.emissive.set(machines.coffee.busy > 0 ? ((t * 4) % 2 < 1 ? C.green : '#1a4a1a') : '#3a1010');
  machines.microwave.mat.emissive.set(machines.microwave.busy > 0 ? '#ffb347' : '#000000');
  if (machines.coffee.busy > 0 && Math.random() < dt * 6) spawn(13.0 + rand(-0.04, 0.04), 1.05, 0.52, '#ffffff', { vy: 0.4, life: 0.8, size: 0.7 });
}

// ---------- gegevens ophalen ----------
let first = true, lastData = null;
function syncSessions(data) {
  const list = data.sessions;
  lastData = data;
  const ids = new Set(list.map((s) => s.id));
  for (const a of agents.values()) if (!ids.has(a.id) && !a.leaving) a.leave();

  const occupiedMax = Math.max(-1, ...desks.filter((d) => d.occupant).map((d) => d.index));
  const needed = Math.max(3, Math.ceil((list.length + 1) / COLS), Math.ceil((occupiedMax + 1) / COLS));
  if (needed !== rows) {
    buildOffice(needed);
    for (const a of agents.values()) a.repath();
    if (first) resetView();
  }
  for (const s of list) {
    let a = agents.get(s.id);
    if (!a) {
      const desk = desks.find((d) => !d.occupant);
      desk.occupant = s.id;
      a = new Agent(s, desk.index, first);
      agents.set(s.id, a);
    } else a.setSession(s);
  }
  onSessionsSynced(list, first); // meldingen en feestjes
  noteRepos(list); // projectmappen voor de instellingen per repo
  first = false;
  const n = { working: 0, coffee: 0, waiting: 0 };
  for (const s of list) n[s.state]++;
  for (const k in n) document.getElementById('n-' + k).textContent = n[k];
  document.querySelector('.count.waiting').classList.toggle('on', n.waiting > 0);
  document.title = (n.waiting ? `(${n.waiting} ✋) ` : '') + 'Pixelkantoor 3D';
  drawBoard();
  renderRoster();
  if (prPanelFor) renderPrPanel(); // open PR-lijst live bijwerken
}

// Voorbeelddata voor ?demo
const DEMO_NAMES = ['Bezoekersteller loopt achter', 'Inloggen met 2FA-code', 'Plan voor de nieuwe app', 'Fout 403 bij export', 'Factuurmodule #12', 'Oude branches opruimen', 'Formulieren koppelen'];
const demoSessions = DEMO ? DEMO_NAMES.map((name, i) => ({
  id: 'demo-' + i, pid: 1000 + i, name, nameSource: 'auto', folder: 'dashboard',
  state: i === 0 ? 'working' : i === 1 ? 'waiting' : 'coffee', detail: i === 0 ? 'bezig met Bash' : i === 1 ? 'stelt je een vraag' : 'klaar',
  since: i === 5 ? Date.now() - 75 * 60e3 : i === 1 ? Date.now() - 6 * 60e3 : Date.now() - rand(10e3, 9e5), startedAt: Date.now() - rand(9e5, 2e7), lastText: 'Dit is een voorbeeldsessie. In het echte kantoor staat hier het laatste bericht van Claude.',
  stuck: i === 0 && new URLSearchParams(location.search).has('stuck') ? { reason: '4 fouten op rij', detail: 'Error: Cannot find module ./sessions' } : null,
  git: { changed: [3, 0, 12, 1, 0, 7, 0][i], lastCommit: Date.now() - [1, 0, 3, 0.5, 0, 5, 0][i] * 3600e3 }, recentFiles: [['sessions.ts', 'useSessions.ts'], ['TwoStepAuthForm.tsx'], ['PLAN.md'], [], ['Invoice.php'], [], []][i],
  branch: i < 3 ? `fix/voorbeeld-${i}` : 'main', subagents: i === 0 ? 3 : 0, context: [520e3, 180e3, 90e3, 260e3, 40e3, 700e3, 120e3][i], background: i === 4,
  pr: i === 0 ? { number: 1092, state: 'OPEN', checks: { total: 3, failed: 0, pending: 2 } } : i === 2 ? { number: 1088, state: 'OPEN', checks: { total: 2, failed: 1, pending: 0 } } : null,
})) : [];
function demoTick() {
  if (Math.random() < 0.35) {
    // ?pin: de eerste voorbeeldagent blijft altijd aan het werk (om meekijkers te testen)
    const pool = new URLSearchParams(location.search).has('pin') ? demoSessions.slice(1) : demoSessions;
    const s = pick(pool);
    s.state = weighted([['coffee', 5], ['working', 3], ['waiting', 1.2]]);
    s.detail = { coffee: 'klaar', working: 'bezig met Edit', waiting: 'toestemming voor Bash?' }[s.state];
    s.since = Date.now();
  }
  return { now: Date.now(), sessions: demoSessions.map((s) => ({ ...s })) };
}

async function refresh() {
  let data;
  try {
    data = DEMO ? demoTick() : await (await fetch('/api/sessions', { cache: 'no-store' })).json();
  } catch {
    document.getElementById('banner').hidden = false; // alleen als de server echt niet antwoordt
    return;
  }
  document.getElementById('banner').hidden = true;
  lastRefreshAt = Date.now();
  document.getElementById('stamp').textContent = 'ververst ' + new Date(data.now).toLocaleTimeString('nl-NL');
  try { syncSessions(data); } catch (e) { console.error('Fout bij het bijwerken van het kantoor:', e); }
}

// ---------- lijst, kaart, berichten ----------
// Rijen blijven bestaan en worden alleen bijgewerkt, zodat een klik nooit verloren gaat.
const listEl = document.getElementById('list');
const rowEls = new Map();
const addRow = document.createElement('button');
addRow.className = 'row new';
addRow.innerHTML = '<i style="background:var(--green)"></i><span class="n">Nieuwe sessie</span><span class="s"></span><span class="t">Opent Claude Code in Documents</span>';
addRow.addEventListener('click', () => newSession());
function renderRoster() {
  if (!lastData) return;
  const live = lastData.sessions;
  const seen = new Set();
  for (const s of live) {
    seen.add(s.id);
    let row = rowEls.get(s.id);
    if (!row) {
      row = document.createElement('button');
      row.className = 'row';
      row.innerHTML = '<i></i><span class="n"></span><span class="s"></span><span class="t"></span>';
      row.addEventListener('click', () => { const a = agents.get(s.id); focusSession(a ? a.session : s); });
      row.addEventListener('mouseenter', () => setHover({ kind: 'agent', id: s.id }, null));
      row.addEventListener('mouseleave', () => setHover(null, null));
      rowEls.set(s.id, row);
    }
    const a = agents.get(s.id);
    row.classList.toggle('hot', hoverId === s.id);
    row.querySelector('i').style.background = STATE_COLOR[s.state];
    row.querySelector('.n').textContent = s.name;
    row.querySelector('.s').textContent = ago(Date.now() - s.since);
    row.querySelector('.t').textContent = s.state === 'coffee' && a ? a.activity : `${STATE_TEXT[s.state]}: ${s.detail}`;
    listEl.appendChild(row); // houdt de volgorde gelijk aan de server
  }
  for (const [id, row] of rowEls) if (!seen.has(id)) { row.remove(); rowEls.delete(id); }
  listEl.appendChild(addRow);
  document.getElementById('roster-title').textContent = `Op kantoor (${live.length})`;
}
setInterval(renderRoster, 1000);

const toastEl = document.getElementById('toast');
let toastTimer;
function toast(text, bad) {
  toastEl.textContent = text; toastEl.classList.toggle('bad', !!bad); toastEl.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => toastEl.classList.remove('show'), 3200);
}
async function focusSession(s) {
  if (DEMO) return toast(`In de demo opent er niets. Echt zou nu de terminal van ${shortName(s.name)} naar voren komen.`);
  try {
    const res = await (await fetch(`/api/focus?pid=${s.pid}`, { method: 'POST', headers: { 'x-pixelkantoor': '1' } })).json();
    if (res.ok) toast(res.tab && res.tab.startsWith('tabblad gekozen') ? `Naar voren: ${res.title} (${res.tab}).` : `Naar voren: ${res.title}. Het terminaltabblad kies je daar zelf.`);
    else toast(`Kon het venster niet naar voren halen${res.error ? ': ' + res.error : ''}.`, true);
  } catch { toast('De server reageert niet.', true); }
}
let starting = false;
async function newSession() {
  if (DEMO) return toast('In de demo opent er niets. Echt start hier een nieuwe Claude Code-sessie in Documents.');
  if (starting) return;
  starting = true;
  try {
    const res = await (await fetch('/api/new', { method: 'POST', headers: { 'x-pixelkantoor': '1' } })).json();
    if (res.ok) toast(`Nieuwe sessie start in ${res.terminal || 'een terminal'}. Het poppetje loopt zo binnen.`);
    else toast(`Kon geen sessie starten${res.error ? ': ' + res.error : ''}.`, true);
  } catch { toast('De server reageert niet.', true); }
  setTimeout(() => { starting = false; refresh(); }, 4000);
}

const cardEl = document.getElementById('card');
function showCard(target, mx, my) {
  if (!target) { cardEl.hidden = true; return; }
  let html;
  if (target.kind === 'cat') {
    cardEl.innerHTML = '<div class="n">De kantoorkat</div><div class="m">Slaapt op de boekenkast, zoals altijd</div><div class="hint">Klik om te aaien</div>';
    cardEl.hidden = false;
    cardEl.style.left = Math.min(innerWidth - 312, mx + 16) + 'px';
    cardEl.style.top = Math.min(innerHeight - cardEl.offsetHeight - 12, my + 16) + 'px';
    return;
  }
  const simple = {
    tokens: ['5-uursvenster', 'Hoeveel tokens je de afgelopen uren gebruikte, en wanneer het venster reset', 'Klik om in te zoomen'],
    legend: ['Prikbord', 'Hier staat wat alle lampjes, briefjes en tekens betekenen', 'Klik voor de legenda'],
    posterDeploy: ['Poster', 'Niet deployen op vrijdag', 'Klik om in te zoomen'],
    posterMachine: ['Poster', 'Werkt op mijn machine', 'Klik om in te zoomen'],
    posterFeature: ['Poster', 'Geen bug, maar een feature', 'Klik om in te zoomen'],
    posterHard: ['Poster', 'Er zijn 2 moeilijke dingen', 'Klik om in te zoomen'],
    aquarium: ['Aquarium', `${fishList().length} PR${fishList().length === 1 ? '' : "'s"} gemerged deze week, één visje per PR (grote PR = grote vis)`, fishList().length ? `Nieuwste: #${fishList().at(-1).number} ${fishList().at(-1).title}`.slice(0, 80) : 'Klik om in te zoomen'],
    commitTree: ['Commitboom', `${commitCount()} commit${commitCount() === 1 ? '' : 's'} vandaag, één blaadje per commit`, commitLast().length ? `Laatste: ${commitLast().at(-1).subject}`.slice(0, 80) : 'Klik om in te zoomen'],
    dartboard: ['Dartbord', dartGame ? `${shortName(dartGame.a.session.name)} ${dartGame.score.get(dartGame.a)} – ${dartGame.score.get(dartGame.b)} ${shortName(dartGame.b.session.name)} (ronde ${Math.min(3, dartGame.round)} van 3)` : (lastDarts || 'Nog niet gespeeld vandaag'), 'Klik om in te zoomen'],
    graylog: ['Graylog op tv', (tvAlarms().length ? `Alarm: ${tvAlarms().map((w) => w.title).join(', ')}` : graylogData?.title) || (graylogData?.setup ? 'Nog niet ingesteld' : graylogData?.error || 'Dashboard laden…'), 'Klik om in te zoomen'],
    coats: ['De kapstok', `${closedToday().length} sessie${closedToday().length === 1 ? '' : 's'} vandaag naar huis`, 'Klik om terug te lezen wat ze deden'],
  };
  if (target.kind === 'prBoard') {
    const n = prNoteAt(target.uv), list = openPrList();
    if (n) { const a = prAgent(n.pr.url); simple.prBoard = [`${n.pr.repo} #${n.pr.number}`, `${n.pr.title} · ${prReason(n.pr)}`, `${a ? `Sessie: ${shortName(a.session.name)}` : 'Geen sessie bezig'} · klik om in te zoomen`]; }
    else { const c = list && prColumns(list); simple.prBoard = ['PR-bord', list ? `${list.length} open PR${list.length === 1 ? '' : "'s"} · ${c.act.length} actie nodig · ${c.ready.length} klaar` : "PR's ophalen…", 'Klik om in te zoomen']; }
  }
  if (target.kind === 'slack') simple.slack = ['Slack', slackLine(), 'Klik voor de lijst'];
  if (target.kind === 'rabbit') {
    const m = rabbitMain();
    simple.rabbit = ['CodeRabbit', m ? `${rabbitAccText(m.acc)}${m.waiting ? ` · ${m.waiting} PR${m.waiting === 1 ? ' wacht' : "'s wachten"}` : ''}${m.auto ? ' · start automatisch' : ''}` : '', 'Klik voor de wachtrij'];
  }
  if (target.kind === 'pr') {
    const id = desks[target.index]?.occupant, s = id && agents.get(id)?.session;
    const n = s?.prs?.length || (s?.pr ? 1 : 0), open = on('prComments') ? s?.prUnhandled || 0 : 0;
    const unh = open ? ` · ! ${open} onbeantwoorde opmerking${open === 1 ? '' : 'en'}` : '';
    simple.pr = s?.pr ? [n > 1 ? `${n} pull requests · lampje: #${s.pr.number}` : `PR #${s.pr.number}`, `${s.pr.title || ''} · ${prText(s.pr)}${s.pr.checks?.failedNames?.length ? ` (${s.pr.checks.failedNames.slice(0, 3).join(', ')})` : ''}${unh}`, n > 1 ? 'Klik voor de lijst met CI, labels en reviews' : 'Klik voor CI, labels en reviews']
      : n ? [`${n} pull requests`, `Van deze sessie${unh}`, 'Klik voor de lijst met CI, labels en reviews'] : ['Geen pull request', 'Deze sessie heeft (nog) geen PR', ''];
  }
  if (simple[target.kind]) {
    const [n, m, h] = simple[target.kind];
    cardEl.innerHTML = '<div class="n"></div><div class="m"></div><div class="hint"></div>';
    cardEl.querySelector('.n').textContent = n; cardEl.querySelector('.m').textContent = m; cardEl.querySelector('.hint').textContent = h;
    cardEl.hidden = false;
    cardEl.style.left = Math.min(innerWidth - 312, mx + 16) + 'px';
    cardEl.style.top = Math.min(innerHeight - cardEl.offsetHeight - 12, my + 16) + 'px';
    return;
  }
  if (target.kind === 'awards') {
    cardEl.innerHTML = '<div class="n">Kantoorprijzen</div><div class="m">Koffieleut, beste meekijker, pingpong-, pool- en dartskampioen, kattenvriend en meer</div><div class="hint">Klik om in te zoomen</div>';
    cardEl.hidden = false;
    cardEl.style.left = Math.min(innerWidth - 312, mx + 16) + 'px';
    cardEl.style.top = Math.min(innerHeight - cardEl.offsetHeight - 12, my + 16) + 'px';
    return;
  }
  if (target.kind === 'neon') {
    cardEl.innerHTML = '<div class="n">AdCalls</div><div class="m">Het neonbord aan de muur</div><div class="hint">Klik om in te zoomen</div>';
    cardEl.hidden = false;
    cardEl.style.left = Math.min(innerWidth - 312, mx + 16) + 'px';
    cardEl.style.top = Math.min(innerHeight - cardEl.offsetHeight - 12, my + 16) + 'px';
    return;
  }
  if (target.kind === 'board' || target.kind === 'clock') {
    cardEl.innerHTML = target.kind === 'board'
      ? '<div class="n">Whiteboard</div><div class="m">Wie typt, wie pauze heeft en wie op je wacht</div><div class="hint">Klik om in te zoomen</div>'
      : '<div class="n">Klok</div><div class="m">Hoe laat het is en wie sinds wanneer op kantoor is</div><div class="hint">Klik om in te zoomen</div>';
    cardEl.hidden = false;
    cardEl.style.left = Math.min(innerWidth - 312, mx + 16) + 'px';
    cardEl.style.top = Math.min(innerHeight - cardEl.offsetHeight - 12, my + 16) + 'px';
    return;
  }
  if (target.kind === 'agent' || (target.kind === 'desk' && desks[target.index]?.occupant)) {
    const id = target.kind === 'agent' ? target.id : desks[target.index].occupant;
    const a = agents.get(id); if (!a) { cardEl.hidden = true; return; }
    const s = a.session;
    const now = lastData ? lastData.now : Date.now();
    html = `<div class="n"></div><div class="m"></div><div class="st"><i></i><span></span></div><div class="act"></div>${s.lastText ? '<div class="q"></div>' : ''}<div class="hint"></div>`;
    cardEl.innerHTML = html;
    cardEl.querySelector('.n').textContent = s.name;
    cardEl.querySelector('.hint').textContent = target.kind === 'desk' ? 'Klik om de terminal te openen'
      : s.state === 'coffee' ? 'Klik om mee te lopen' : 'Klik om mee te kijken op het scherm';
    cardEl.querySelector('.m').textContent = `${repoOf(s) || '?'} · pid ${s.pid} · ${ago(now - s.since)}`;
    cardEl.querySelector('.st i').style.background = STATE_COLOR[s.state];
    cardEl.querySelector('.st span').textContent = `${STATE_TEXT[s.state]}: ${s.detail}`;
    cardEl.querySelector('.act').textContent = a.activity ? `Nu: ${a.activity}` : '';
    // branch, PR, context, subagents en achtergrondtaken
    const extra = [];
    if (s.branch) extra.push(`Branch: ${s.branch}`);
    if (s.stuck) extra.push(`⚠ Loopt vast: ${s.stuck.reason}${s.stuck.detail ? ` (${s.stuck.detail.slice(0, 80)})` : ''}`);
    if (s.pr) extra.push(`PR #${s.pr.number}: ${prText(s.pr)}${s.pr.checks?.failedNames?.length ? `: ${s.pr.checks.failedNames.slice(0, 3).join(', ')}` : ''} (klik op het lampje aan het bureau)`);
    if (s.git?.changed) extra.push(`${s.git.changed} gewijzigde bestand${s.git.changed === 1 ? '' : 'en'} niet gecommit${s.git.lastCommit ? `, laatste commit ${ago(Date.now() - s.git.lastCommit)} geleden` : ''}`);
    const x0 = xp[a.id]?.xp || 0;
    extra.push(`Level ${levelOf(x0)} (${x0} XP)`);
    if (s.context) extra.push(`Context: ${fmtTokens(s.context)} tokens`);
    if (s.subagents) extra.push(`${s.subagents} subagent${s.subagents > 1 ? 's' : ''} aan het werk`);
    if (s.background) extra.push('Er draait een achtergrondtaak');
    if (extra.length) {
      const x = document.createElement('div'); x.className = 'x';
      for (const line of extra) { const l = document.createElement('div'); l.textContent = line; x.appendChild(l); }
      cardEl.querySelector('.act').after(x);
    }
    if (s.lastText) cardEl.querySelector('.q').textContent = s.lastText;
  } else {
    cardEl.innerHTML = '<div class="n">Vrije plek</div><div class="m">Documents</div><div class="hint">Klik om hier een nieuwe Claude Code-sessie te starten</div>';
  }
  cardEl.hidden = false;
  const w = 300, h = cardEl.offsetHeight;
  cardEl.style.left = Math.min(innerWidth - w - 12, mx + 16) + 'px';
  cardEl.style.top = Math.min(innerHeight - h - 12, my + 16) + 'px';
}

// ---------- aanwijzen en klikken ----------
const ray = new THREE.Raycaster();
const ndc = new THREE.Vector2();
const hoverRing = new THREE.Mesh(new THREE.RingGeometry(0.42, 0.52, 24), new THREE.MeshBasicMaterial({ color: C.paper, transparent: true, opacity: 0.9, side: THREE.DoubleSide }));
hoverRing.rotation.x = -Math.PI / 2; hoverRing.visible = false; scene.add(hoverRing);
let hoverTarget = null, downAt = null, lastMouse = { x: 0, y: 0 };

const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; };
function pickAt(x, y) {
  ndc.set((x / innerWidth) * 2 - 1, -(y / innerHeight) * 2 + 1);
  ray.setFromCamera(ndc, camera);
  const objs = focus ? wallPickables : [...[...agents.values()].filter((a) => !a.leaving).map((a) => a.root), ...desks.map((d) => d.group), ...wallPickables];
  const hit = ray.intersectObjects(objs, true).find((h) => h.object.userData.pick && shown(h.object));
  if (hit?.object.userData.pickUv && hit.uv) return { ...hit.object.userData.pick, uv: hit.uv.clone() }; // welk briefje
  return hit ? hit.object.userData.pick : null;
}
function setHover(target, mouse) {
  hoverTarget = target;
  const id = target?.kind === 'agent' ? target.id : target?.kind === 'desk' ? desks[target.index]?.occupant : null;
  hoverId = id || null;
  document.body.classList.toggle('hovering', !!target);
  if (mouse) showCard(target, mouse.x, mouse.y); else cardEl.hidden = true;
}
canvas.addEventListener('pointermove', (e) => {
  lastMouse = { x: e.clientX, y: e.clientY };
  if (e.buttons || focus) { cardEl.hidden = true; return; }
  setHover(pickAt(e.clientX, e.clientY), lastMouse);
});
canvas.addEventListener('pointerleave', () => setHover(null, null));
canvas.addEventListener('pointerdown', (e) => { downAt = { x: e.clientX, y: e.clientY }; });
canvas.addEventListener('pointerup', (e) => {
  if (!downAt || Math.hypot(e.clientX - downAt.x, e.clientY - downAt.y) > 5 || e.button !== 0) return;
  const target = pickAt(e.clientX, e.clientY);
  if (target?.kind !== 'pr' && focus?.kind !== 'prBoard') closePrPanel();
  if (target?.kind !== 'slack') closeSlackPanel();
  if (focus) {
    if (focus.kind === 'graylog' && target?.kind === 'graylog' && !focus.anim) { if (/^https?:/.test(graylogData?.url || '')) window.open(graylogData.url, '_blank', 'noopener'); return; }
    if (focus.kind === 'prBoard' && target?.kind === 'rabbit') return;
    if (focus.kind === 'prBoard' && target?.kind === 'prBoard' && !focus.anim) { const n = prNoteAt(target.uv); if (n) window.open(n.pr.url, '_blank', 'noopener'); return; }
    // meelopen en meekijken: klikken doet niets (slepen kijkt rond); bord en klok: klik ernaast = terug
    if (focus.kind !== 'fp' && focus.kind !== 'screen' && !focus.anim && target?.kind !== focus.kind) exitFocus();
    return;
  }
  if (!target) return;
  if (WALL_ITEMS[target.kind]) return enterFocus(target.kind);
  if (target.kind === 'cat') { catMeow = 2.2; return; }
  if (target.kind === 'rabbit') return enterFocus('prBoard');
  if (target.kind === 'slack') return openSlackPanel();
  if (target.kind === 'pr') { const id = desks[target.index]?.occupant; return openPr(id && agents.get(id)); }
  if (target.kind === 'agent') {
    // pauze: meelopen; aan het werk of wachtend: meekijken op het scherm
    const a = agents.get(target.id);
    if (!a || a.leaving) return;
    if (a.state === 'coffee') return enterFP(a);
    return enterFocus('screen', { deskIndex: a.deskIndex, agentId: a.id });
  }
  // bureau: de terminal (de chat) van die agent, of een nieuwe sessie op een vrije plek
  const id = desks[target.index]?.occupant;
  if (id && agents.get(id)) focusSession(agents.get(id).session);
  else newSession();
});

// ---------- inzoomen op whiteboard en klok ----------
const easeInOut = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const FOCUS_DIST = 30;
// Midden en kijkrichting van het laptopscherm (deksel open op 0.22 rad), richting de agent.
function screenGeom(d) {
  const th = 0.22, hinge = new THREE.Vector3(d.x, 0.81, d.z + 0.12);
  const center = hinge.add(new THREE.Vector3(0, 0.18 * Math.cos(th) + 0.012 * Math.sin(th), 0.18 * Math.sin(th) - 0.012 * Math.cos(th)));
  return { center, normal: new THREE.Vector3(0, Math.sin(th), -Math.cos(th)) };
}
function focusView(kind) {
  if (kind === 'screen') {
    const { center, normal } = screenGeom(desks[focus.deskIndex]), a = innerWidth / innerHeight;
    const zoom = Math.min(viewSize / (0.28 * 1.16), (viewSize * a) / (0.44 * 1.1));
    // over de schouder: alles tussen camera en scherm (ook het hoofd van de agent) knippen we weg
    return { pos: center.clone().addScaledVector(normal, FOCUS_DIST), target: center, zoom, near: FOCUS_DIST - 0.3 };
  }
  const item = WALL_ITEMS[kind], a = innerWidth / innerHeight, wide = innerWidth > 760;
  const target = item.center.clone();
  let zoom;
  if (kind === 'prBoard') { // bord links, de lijst rechts
    zoom = wide ? Math.min(viewSize / (item.h * 1.2), (viewSize * a) / (item.w * 1.75)) : Math.min(viewSize / (item.h * 1.3), (viewSize * a) / (item.w * 1.12));
    if (wide) target.z -= ((viewSize * a) / zoom) * 0.17;
  } else if (kind === 'tokens' || kind === 'coats') {
    // links het voorwerp, rechts een paneel (zoals bij de klok); op de linkerwand is 'rechts' de -z-kant
    zoom = kind === 'tokens' ? Math.min(viewSize / (item.h * 5), (viewSize * a) / (item.w * 2.4)) : viewSize / (item.h * 2.1);
    if (wide) { const d = ((viewSize * a) / zoom) * 0.2; target.x += item.normal.z * d; target.z -= item.normal.x * d; } // opzij langs het beeld, ook in de hoek
  } else if (kind === 'board' || kind === 'neon' || kind === 'awards' || item.poster) {
    const m = kind === 'graylog' ? [1.42, 1.15] : kind === 'neon' ? [2.2, 1.5] : kind === 'awards' ? [1.25, 1.2] : item.poster ? [1.2, 1.3] : [1.35, 1.12];
    zoom = Math.min(viewSize / (item.h * m[0]), (viewSize * a) / (item.w * m[1]));
    if (kind === 'graylog') target.y -= (viewSize / zoom) * 0.06; // iets omhoog, vrij van het bord linksonder
  } else {
    zoom = viewSize / (item.h / (wide ? 0.5 : 0.38));
    if (wide) target.x += ((viewSize * a) / zoom) * 0.2; // klok links, paneel rechts
    else target.y -= (viewSize / zoom) * 0.22;           // klok boven, paneel onder
  }
  // een klein beetje van opzij, zodat het nog als ruimte voelt
  const corner = kind === 'coats'; // staat in de hoek: van schuin boven kijken en de muren aan weerszijden heel laten
  const side = corner ? new THREE.Vector3(0, 1, 0) : item.normal.x ? new THREE.Vector3(0, 0.08, 0.12) : new THREE.Vector3(0.12, 0.08, 0);
  const pos = target.clone().add(item.normal.clone().add(side).normalize().multiplyScalar(FOCUS_DIST));
  return { pos, target, zoom, near: FOCUS_DIST - (corner ? 12 : 0.7) };
}
function applyView(v) {
  camera.position.copy(v.pos); focus.target = v.target.clone();
  camera.zoom = v.zoom; camera.near = v.near; camera.far = v.near + 60; // klein dieptebereik = geen geflikker
  camera.lookAt(v.target); camera.updateProjectionMatrix();
}
function enterFocus(kind, extra = {}) {
  if (focus) return;
  focus = { kind, ...extra, target: controls.target.clone(), saved: { pos: camera.position.clone(), target: controls.target.clone(), zoom: camera.zoom } };
  focus.anim = { t: 0, dur: 0.9, dir: 'in', from: { pos: camera.position.clone(), target: controls.target.clone(), zoom: camera.zoom }, to: null };
  controls.enabled = false;
  setHover(null, null);
  document.body.classList.add('focused');
  resize();
  focus.anim.to = focusView(kind);
  const who = focus.agentId && agents.get(focus.agentId) ? shortName(agents.get(focus.agentId).session.name) : '';
  document.getElementById('focus-title').textContent =
    kind === 'board' ? 'Whiteboard: wie doet wat' : kind === 'clock' ? 'Klok: sinds wanneer' : kind === 'neon' ? 'AdCalls' : kind === 'awards' ? 'Kantoorprijzen van vandaag' : kind === 'tokens' ? 'Je 5-uursvenster' : kind === 'coats' ? 'Wie is er vandaag naar huis' : kind === 'legend' ? 'Legenda: wat betekent alles' : kind === 'dartboard' ? 'Dartbord' : kind === 'graylog' ? 'Graylog · klik op de tv om het dashboard te openen' : kind === 'aquarium' ? `Aquarium: ${fishList().length} PR's gemerged deze week` : kind === 'prBoard' ? 'PR-bord: al je open pull requests' : kind === 'commitTree' ? `Commitboom: ${commitCount()} commits vandaag` : WALL_ITEMS[kind]?.poster ? `Poster: ${WALL_ITEMS[kind].title}` : `Scherm van ${who}`;
  showFocusbar(kind === 'screen');
  if (kind === 'screen') { screenOf = null; loadScreen(); }
  updateFocusInfo();
}
function showFocusbar(withTerminal) {
  document.getElementById('focusbar').hidden = false;
  document.getElementById('btn-terminal').hidden = !withTerminal;
  const a = focus?.agentId && agents.get(focus.agentId);
  const nPr = prsOf(a).length;
  document.getElementById('btn-pr').hidden = !(withTerminal && nPr);
  document.getElementById('btn-pr').textContent = nPr > 1 ? `PR's (${nPr})` : 'Open PR';
  document.getElementById('btn-back').focus({ preventScroll: true });
}
function exitFocus() {
  if (focus?.kind === 'fp') return exitFP();
  if (!focus || focus.anim?.dir === 'out') return;
  document.getElementById('clock-panel').hidden = true;
  document.getElementById('token-panel').hidden = true;
  document.getElementById('coat-panel').hidden = true;
  document.getElementById('legend-panel').hidden = true;
  if (prPanelFor === 'board') closePrPanel();
  document.getElementById('focusbar').hidden = true;
  camera.near = 0.1; camera.far = 400; camera.updateProjectionMatrix();
  const s = focus.saved;
  focus.anim = { t: 0, dur: 0.8, dir: 'out', from: { pos: camera.position.clone(), target: focus.target.clone(), zoom: camera.zoom }, to: { pos: s.pos, target: s.target, zoom: s.zoom } };
}
function stepFocus(dt) {
  const an = focus?.anim;
  if (!an || !an.to) return;
  an.t = Math.min(1, an.t + dt / an.dur);
  const e = reduceMotion ? 1 : easeInOut(an.t);
  // in een boog om het doel heen vliegen, niet dwars door het kantoor
  if (!an.arc) {
    const f = an.from.pos.clone().sub(an.from.target), t = an.to.pos.clone().sub(an.to.target);
    an.arc = { fLen: f.length(), tLen: t.length(), fDir: f.normalize(), q: new THREE.Quaternion().setFromUnitVectors(f.clone().normalize(), t.normalize()) };
  }
  focus.target = new THREE.Vector3().lerpVectors(an.from.target, an.to.target, e);
  const dir = an.arc.fDir.clone().applyQuaternion(new THREE.Quaternion().slerp(an.arc.q, e));
  camera.position.copy(focus.target).addScaledVector(dir, THREE.MathUtils.lerp(an.arc.fLen, an.arc.tLen, e));
  camera.zoom = Math.exp(THREE.MathUtils.lerp(Math.log(an.from.zoom), Math.log(an.to.zoom), e));
  // pas aan het eind alles tussen camera en muur wegknippen
  camera.near = an.dir === 'in' && an.t > 0.7 ? THREE.MathUtils.lerp(0.1, an.to.near, easeInOut((an.t - 0.7) / 0.3)) : 0.1;
  camera.far = an.dir === 'in' && an.t >= 1 ? an.to.near + 60 : 400;
  camera.lookAt(focus.target);
  camera.updateProjectionMatrix();
  if (an.t < 1 && !reduceMotion) return;
  focus.anim = null;
  if (an.dir === 'in') {
    if (focus.kind === 'clock') document.getElementById('clock-panel').hidden = false;
    if (focus.kind === 'tokens') { updateTokenPanel(); document.getElementById('token-panel').hidden = false; }
    if (focus.kind === 'coats') showCoatPanel();
    if (focus.kind === 'legend') { const p = document.getElementById('legend-panel'); p.hidden = false; p.scrollTop = 0; }
    if (focus.kind === 'prBoard') openBoardPanel();
    updateFocusInfo();
  } else {
    controls.target.copy(an.to.target);
    controls.enabled = true;
    focus = null;
    document.body.classList.remove('focused');
    resize(); controls.update(); updateDaylight();
  }
}

let lastRefreshAt = 0;
function updateFocusInfo() {
  if (!focus) return;
  if (focus.kind === 'board') { drawBoard(); return; }
  if (focus.kind === 'awards') { drawAwards(); return; }
  if (focus.kind === 'prBoard') { drawPrBoard(); return; }
  if (focus.kind === 'neon' || focus.kind === 'coats' || focus.kind === 'legend' || WALL_ITEMS[focus.kind]?.poster) return;
  if (focus.kind === 'tokens') { updateTokenPanel(); return; }
  if (focus.kind === 'screen') { const a = agents.get(focus.agentId); if (a) drawScreen(a); return; }
  if (focus.kind === 'fp') { updateFPInfo(); return; }
  drawClock(clockTex.ctx, clockTex.cv.width, true); clockTex.tex.needsUpdate = true;
  const now = new Date();
  const hm = (ms) => new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  document.getElementById('cp-time').textContent = now.toLocaleTimeString('nl-NL');
  document.getElementById('cp-date').textContent = now.toLocaleDateString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' });
  const next = Math.max(0, Math.ceil((lastRefreshAt + REFRESH * 1000 - Date.now()) / 1000));
  document.getElementById('cp-refresh').textContent = lastRefreshAt
    ? `Laatst ververst om ${new Date(lastRefreshAt).toLocaleTimeString('nl-NL')}, de volgende keer over ${next} s.`
    : 'Nog niet ververst.';
  const list = document.getElementById('cp-list');
  const sessions = lastData ? [...lastData.sessions].sort((a, b) => (a.startedAt || 0) - (b.startedAt || 0)) : [];
  list.replaceChildren(...sessions.map((s) => {
    const row = document.createElement('div');
    row.className = 'cp-row';
    row.innerHTML = '<i></i><b></b><span class="l1"></span><span class="l2"></span>';
    row.querySelector('i').style.background = STATE_COLOR[s.state];
    row.querySelector('b').textContent = s.name;
    row.querySelector('.l1').textContent = s.startedAt ? `Op kantoor sinds ${hm(s.startedAt)}, dat is ${ago(Date.now() - s.startedAt)}.` : 'Starttijd onbekend.';
    row.querySelector('.l2').textContent = `${STATE_TEXT[s.state][0].toUpperCase() + STATE_TEXT[s.state].slice(1)} sinds ${hm(s.since)} (${ago(Date.now() - s.since)}).`;
    return row;
  }));
  if (!sessions.length) list.textContent = 'Niemand op kantoor.';
  renderDayTimeline();
}
// De werkdag: per sessie een balk met typen (groen), pauze (amber) en wachten op jou (rood).
function renderDayTimeline() {
  const box = document.getElementById('cp-day'), sum = document.getElementById('cp-wait');
  if (!box || !dayData) return;
  const now = dayData.now || Date.now();
  const list = dayData.sessions.filter((s) => s.segments.length);
  const start = Math.min(...list.map((s) => s.segments[0].from), now - 3600e3);
  const span = Math.max(1, now - start);
  const hm = (ms) => new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  box.replaceChildren(...list.map((s) => {
    const row = document.createElement('div'); row.className = 'tl-row';
    const name = document.createElement('span'); name.className = 'tl-name'; name.textContent = shortName(s.name);
    const bar = document.createElement('span'); bar.className = 'tl-bar';
    for (const g of s.segments) {
      const seg = document.createElement('i');
      seg.style.left = `${((g.from - start) / span) * 100}%`;
      seg.style.width = `${Math.max(0.4, (((g.to ?? now) - g.from) / span) * 100)}%`;
      seg.style.background = STATE_COLOR[g.state] || '#666';
      seg.title = `${STATE_TEXT[g.state] || g.state}: ${hm(g.from)}–${g.to ? hm(g.to) : 'nu'}`;
      bar.appendChild(seg);
    }
    row.append(name, bar);
    return row;
  }));
  const axis = document.createElement('div'); axis.className = 'tl-axis';
  axis.innerHTML = `<span>${hm(start)}</span><span>nu</span>`;
  box.appendChild(axis);
  const waited = dayData.totals?.waiting || 0;
  sum.textContent = waited > 60000 ? `Agents wachtten vandaag samen ${ago(waited)} op je.` : 'Vandaag heeft nog niemand lang op je gewacht.';
}
setInterval(updateFocusInfo, 1000);
addEventListener('keydown', (e) => { if (e.key === 'Escape') { if (closeSlackPanel() || (prPanelFor !== 'board' && closePrPanel()) || closeSettings()) return; exitFocus(); } });
document.getElementById('btn-back').addEventListener('click', exitFocus);
document.getElementById('btn-pr').addEventListener('click', () => openPr(focus?.agentId && agents.get(focus.agentId)));
document.getElementById('btn-terminal').addEventListener('click', () => {
  const a = focus?.agentId && agents.get(focus.agentId);
  if (a) focusSession(a.session);
});

// ---------- meekijken op het scherm ----------
let screenItems = [];
// Welk scherm je ziet: bij meekijken dat van de agent; bij meelopen dat van je eigen agent aan zijn
// bureau, of dat van de collega bij wie hij meekijkt.
function screenAgent() {
  if (focus?.kind === 'screen') return agents.get(focus.agentId) || null;
  if (focus?.kind !== 'fp') return null;
  const a = agents.get(focus.agentId);
  if (!a) return null;
  if (a.mode === 'desk') return a;
  if (a.mode === 'act' && a.step?.kind === 'help') return agents.get(a.step.helpId) || null;
  return null;
}
function viewedDesk() {
  if (focus?.kind === 'screen') return focus.deskIndex;
  return screenAgent()?.deskIndex ?? -1;
}
let screenOf = null;
async function loadScreen() {
  const a = screenAgent();
  if (!a) return;
  if (screenOf !== a.id) { screenOf = a.id; screenItems = []; }
  if (DEMO) screenItems = demoTranscript(a);
  else {
    try {
      const res = await (await fetch(`/api/transcript?pid=${a.session.pid}`, { headers: { 'x-pixelkantoor': '1' }, cache: 'no-store' })).json();
      if (res.ok && screenOf === a.id) screenItems = res.items;
    } catch { /* volgende keer opnieuw */ }
  }
  if (screenOf === a.id) drawScreen(a);
}
setInterval(loadScreen, 2000);

function demoTranscript(a) {
  const s = a.session;
  return [
    { role: 'user', text: 'Kun je kijken waarom de bezoekersteller achterloopt op de homepage?' },
    { role: 'assistant', text: 'Ik kijk eerst waar de teller wordt bijgewerkt.' },
    { role: 'tool', name: 'Grep', text: 'visitor_count' },
    { role: 'result', text: 'src/hooks/useVisitors.ts:42\nsrc/api/visitors.ts:17\nsrc/api/visitors.test.ts:8' },
    { role: 'tool', name: 'Read', text: 'src/api/visitors.ts' },
    { role: 'result', text: 'Read 88 lines' },
    { role: 'assistant', text: 'De teller telt alleen bezoekers met een cookie. Ik pas de query aan, zodat bezoekers zonder cookie ook meetellen.' },
    { role: 'tool', name: 'Edit', text: 'src/api/visitors.ts' },
    { role: 'result', text: 'The file src/api/visitors.ts has been updated successfully.' },
    ...(s.state === 'waiting' ? [{ role: 'assistant', text: 'Zal ik de tests draaien en een pull request openen?' }] : [{ role: 'tool', name: 'Bash', text: 'pnpm test visitors' }]),
  ];
}

const SPINNER = ['·', '✢', '✳', '✶', '✻', '✽'];
function drawScreen(a) {
  if (!a) return;
  const { ctx, cv, tex } = screenTex, W = cv.width, H = cv.height, s = a.session;
  const F = 19, LH = 25, pad = 24, top = 46, bottom = 46;
  ctx.fillStyle = '#12101f'; ctx.fillRect(0, 0, W, H);
  // titelbalk
  ctx.fillStyle = '#2a2546'; ctx.fillRect(0, 0, W, top - 6);
  [['#ff5f57', 20], ['#febc2e', 42], ['#28c840', 64]].forEach(([c, x]) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(x, 20, 7, 0, Math.PI * 2); ctx.fill(); });
  ctx.font = `bold 18px Consolas, monospace`; ctx.fillStyle = '#f4ecd8'; ctx.textBaseline = 'middle';
  ctx.fillText(`${s.name}  —  ${repoOf(s) || ''}`.slice(0, 80), 88, 21);
  ctx.textBaseline = 'alphabetic';

  ctx.font = `${F}px Consolas, monospace`;
  const cw = ctx.measureText('M').width, cols = Math.max(20, Math.floor((W - pad * 2) / cw));
  const lines = [];
  const wrap = (text, first, rest, color, bg) => {
    const plain = String(text).replace(/\*\*/g, '').replace(/`/g, '').replace(/\t/g, '  ');
    plain.split('\n').forEach((para, pi) => {
      let p = para, lead = pi === 0 ? first : rest;
      if (!p) { lines.push({ t: '', c: color, bg }); return; }
      while (p.length) {
        const take = Math.max(1, cols - lead.length);
        lines.push({ t: lead + p.slice(0, take), c: color, bg });
        p = p.slice(take); lead = rest;
      }
    });
  };
  for (const it of screenItems) {
    if (it.role === 'user') { lines.push({ t: '' }); wrap(it.text, '> ', '  ', '#f4ecd8', '#2a2546'); }
    else if (it.role === 'assistant') { lines.push({ t: '' }); wrap(it.text, '● ', '  ', '#e8e2d0'); }
    else if (it.role === 'tool') wrap(`${it.name}(${it.text})`, '● ', '  ', '#5fd35f');
    else if (it.role === 'result') {
      const all = it.text.split('\n').filter((l) => l.trim());
      const shown = all.slice(0, 3).join('\n') + (all.length > 3 ? `\n… +${all.length - 3} regels` : '');
      wrap(shown || '(geen uitvoer)', '  ⎿ ', '    ', it.error ? '#ff7b7b' : '#8f8aa8');
    }
  }
  if (!screenItems.length) lines.push({ t: 'Nog niets te zien.', c: '#8f8aa8' });
  const maxLines = Math.floor((H - top - bottom - pad) / LH);
  let y = top + pad;
  for (const l of lines.slice(-maxLines)) {
    if (l.bg) { ctx.fillStyle = l.bg; ctx.fillRect(pad - 8, y - F, W - pad * 2 + 16, LH); }
    ctx.fillStyle = l.c || '#e8e2d0'; ctx.fillText(l.t, pad, y);
    y += LH;
  }
  // statusregel onderaan, zoals in de terminal
  const t = performance.now() / 1000;
  ctx.fillStyle = '#1c1930'; ctx.fillRect(0, H - bottom, W, bottom);
  let status, color;
  if (s.state === 'working') { status = `${SPINNER[Math.floor(t * 6) % SPINNER.length]} ${s.detail}…`; color = '#f0b03c'; }
  else if (s.state === 'waiting') { status = `! wacht op jou: ${s.detail}`; color = '#ff4d4d'; }
  else { status = `> ${Math.floor(t * 2) % 2 ? '▌' : ' '}`; color = '#f4ecd8'; }
  ctx.fillStyle = color; ctx.fillText(status.slice(0, cols), pad, H - 16);
  tex.needsUpdate = true;
}
// de spinner en de cursor bewegen ook tussen het ophalen door
setInterval(() => {
  const a = screenAgent();
  if (!a) return;
  if (screenOf !== a.id) loadScreen(); else drawScreen(a);
}, 250);

// ---------- meelopen in de eerste persoon ----------
const fpLook = { yaw: 0, pitch: 0, dragging: false, x: 0, y: 0 };
let fpYaw = 0, fpPitch = 0;
const fadeEl = document.getElementById('fade'), subtitleEl = document.getElementById('subtitle');
function fade(mid) {
  fadeEl.classList.add('on');
  setTimeout(() => { mid(); requestAnimationFrame(() => fadeEl.classList.remove('on')); }, reduceMotion ? 0 : 260);
}
function enterFP(a) {
  if (focus) return;
  setHover(null, null);
  fade(() => {
    focus = { kind: 'fp', agentId: a.id };
    controls.enabled = false;
    document.body.classList.add('fp');
    a.head.visible = false;
    fpYaw = a.root.rotation.y; fpPitch = -0.08; fpLook.yaw = fpLook.pitch = 0;
    placeFP(a, 1);
    scene.fog = new THREE.Fog(C.void, 10, 28);
    showFocusbar(true);
    updateFPInfo();
    screenOf = null; loadScreen();
    resize();
  });
}
function exitFP() {
  if (focus?.kind !== 'fp' || focus.leavingFP) return;
  focus.leavingFP = true;
  const a = agents.get(focus.agentId);
  fade(() => {
    if (a) a.head.visible = true;
    scene.fog = null;
    focus = null;
    document.body.classList.remove('fp');
    document.getElementById('focusbar').hidden = true;
    subtitleEl.hidden = true;
    controls.enabled = true;
    resize();
  });
}
function placeFP(a, k) {
  // ogen op 1,3 m; iets voor het gezicht, zodat je je eigen hoofd niet ziet
  fpYaw = lerpAngle(fpYaw, a.root.rotation.y, k);
  const basePitch = a.pose === 'sit-type' ? -0.42 : a.pose === 'eat' ? -0.5 : a.pose === 'operate' ? -0.3 : a.pose === 'sit-rest' ? -0.2 : a.pose === 'watch' ? -0.5 : -0.06;
  fpPitch += (basePitch - fpPitch) * k;
  const yaw = fpYaw + fpLook.yaw, pitch = clamp(fpPitch + fpLook.pitch, -1.25, 0.9);
  const ahead = new THREE.Vector3(Math.sin(fpYaw), 0, Math.cos(fpYaw));
  const want = new THREE.Vector3(a.root.position.x, 1.3 + a.body.position.y, a.root.position.z).addScaledVector(ahead, 0.12);
  if (k >= 1) fpCam.position.copy(want); else fpCam.position.lerp(want, Math.min(1, k * 2));
  fpCam.lookAt(fpCam.position.clone().add(new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch))));
}
function updateFPInfo() {
  const a = focus?.kind === 'fp' && agents.get(focus.agentId);
  if (!a) return;
  document.getElementById('focus-title').textContent = `Je loopt mee met ${shortName(a.session.name)}: ${a.activity}`;
}
function stepFP(dt) {
  const a = agents.get(focus.agentId);
  if (!a || a.leaving) { exitFP(); return; }
  if (!fpLook.dragging) { const k = Math.exp(-dt * 0.9); fpLook.yaw *= k; fpLook.pitch *= k; }
  placeFP(a, 1 - Math.exp(-dt * 8));
  // wat jouw agent zegt, als ondertitel
  subtitleEl.hidden = !a.say;
  if (a.say) subtitleEl.textContent = `${shortName(a.session.name)}: ${a.say}`;
}
canvas.addEventListener('pointerdown', (e) => { if (focus?.kind === 'fp') { fpLook.dragging = true; fpLook.x = e.clientX; fpLook.y = e.clientY; canvas.setPointerCapture(e.pointerId); } });
canvas.addEventListener('pointermove', (e) => {
  if (focus?.kind !== 'fp' || !fpLook.dragging) return;
  fpLook.yaw = clamp(fpLook.yaw - (e.clientX - fpLook.x) * 0.005, -2.6, 2.6);
  fpLook.pitch = clamp(fpLook.pitch - (e.clientY - fpLook.y) * 0.004, -0.9, 0.9);
  fpLook.x = e.clientX; fpLook.y = e.clientY;
});
addEventListener('pointerup', () => { fpLook.dragging = false; });

// ---------- knoppen ----------
function applyPixels() {
  document.body.classList.toggle('pixels', pixels);
  localStorage.setItem('pk3d-pixels', pixels ? 'on' : 'off');
  resize();
}
document.getElementById('btn-view').addEventListener('click', resetView);
const rosterEl = document.getElementById('roster'), rosterBtn = document.getElementById('btn-roster');
rosterBtn.addEventListener('click', () => {
  const closed = rosterEl.classList.toggle('closed');
  rosterBtn.textContent = closed ? 'Uitklappen' : 'Inklappen';
  rosterBtn.setAttribute('aria-expanded', String(!closed));
  resize();
});

// ---------- de lus ----------
const tmp = new THREE.Vector3();
const clock = new THREE.Clock();
// ?debug toont tellers; ?speed=N laat de tijd N keer zo snel lopen (om te testen)
const DEBUG = new URLSearchParams(location.search).has('debug');
const SPEED = Number(new URLSearchParams(location.search).get('speed')) || 1;
let frames = 0, simTime = 0;
const debugEl = DEBUG ? Object.assign(document.createElement('pre'), { style: 'position:fixed;left:18px;bottom:10px;margin:0;font-size:11px;background:#000c;padding:6px;z-index:20' }) : null;
if (debugEl) document.body.appendChild(debugEl);
const TICK = new URLSearchParams(location.search).has('tick'); // voor tests in een headless browser
function frame() {
  requestAnimationFrame(frame);
  if (!TICK) simulate();
  draw();
}
function simulate() {
  const raw = Math.min(clock.getDelta(), 0.1), dt = raw * SPEED;
  if (TICK && focus) stepFocus(raw);
  simTime += dt; frames++;
  const t = simTime;
  if (debugEl && frames % 10 === 0) debugEl.textContent = `frames ${frames}  tijd ${simTime.toFixed(1)}s\n` + [...agents.values()].map((a) => `${shortName(a.session.name).padEnd(16)} ${a.state.padEnd(8)} ${a.mode.padEnd(5)} ${String(a.sub).padEnd(5)} ${a.pose.padEnd(9)} rest ${a.restTimer.toFixed(1)} ${a.activity}`).join('\n');
  for (const a of agents.values()) a.update(dt, t);
  for (const a of [...agents.values()]) if (a.mode === 'gone' && a.scaleT < 0.03) { a.dispose(); agents.delete(a.id); }
  updateChats(dt);
  updateDesks(dt, t);
  updateParticles(dt);
  updateExtras(dt, t);
  if (!reduceMotion) { updateNeon(dt); updateDecor(t); }
}
const viewClock = new THREE.Clock();
function draw() {
  const vdt = Math.min(viewClock.getDelta(), 0.1);
  if (focus?.kind === 'fp') stepFP(vdt);
  else if (focus) { if (!TICK) stepFocus(vdt); } else if (tv) { controls.enabled = false; stepTv(vdt); } else controls.update();
  const cam = focus?.kind === 'fp' ? fpCam : camera;
  const followed = focus?.kind === 'fp' ? focus.agentId : null;

  // ring onder wat je aanwijst
  let ringAt = null;
  if (hoverTarget?.kind === 'agent' && agents.get(hoverTarget.id)) ringAt = agents.get(hoverTarget.id).root.position;
  else if (hoverTarget?.kind === 'desk' && desks[hoverTarget.index]) { const d = desks[hoverTarget.index]; ringAt = d.occupant && agents.get(d.occupant) ? agents.get(d.occupant).root.position : { x: d.seat.x, z: d.seat.z }; }
  hoverRing.visible = !!ringAt && !focus;
  if (ringAt) hoverRing.position.set(ringAt.x, 0.025, ringAt.z);

  // naamkaartjes boven de hoofden
  for (const a of agents.values()) {
    tmp.set(a.root.position.x, 1.95 * a.scaleT + (a.pose.startsWith('sit') || a.pose === 'eat' ? -0.3 : 0) + (a.pose === 'wave' || a.panic ? 0.35 : 0), a.root.position.z).project(cam);
    const x = (tmp.x * 0.5 + 0.5) * innerWidth, y = (-tmp.y * 0.5 + 0.5) * innerHeight;
    // in de eerste persoon: niet je eigen kaartje, en niets wat achter je staat
    const off = a.id === followed || tmp.z > 1 || tmp.z < -1;
    a.label.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%)`;
    a.label.classList.toggle('gone', a.leaving || off || !on('labels'));
    a.label.classList.toggle('hot', hoverId === a.id);
    a.tagDot.style.background = STATE_COLOR[a.state];
    const name = shortName(a.session.name);
    if (a.tagText.textContent !== name) a.tagText.textContent = name;
    const dozing = a.sub === 'sleep' && a.mode === 'desk';
    const zzz = dozing ? 'z'.repeat(1 + Math.floor((performance.now() / 700 + a.look.seed) % 3)) : null;
    // wacht hij op jou: '!' plus zijn plek in de rij (1e = wacht het langst); vastgelopen: een rood '?'
    const rank = on('waitRank') ? waitRank.get(a.id) : null;
    const bubble = a.leaving || off ? null : a.state === 'waiting' ? (rank ? `! ${rank}e` : '!') : isStuck(a) && !(on('talk') && a.say) ? '?' : (on('talk') ? a.say : null) || zzz;
    a.bubbleEl.hidden = !bubble;
    if (bubble) {
      a.bubbleEl.classList.toggle('alert', bubble.startsWith('!') || bubble === '?');
      a.bubbleEl.classList.toggle('cat', bubble === zzz);
      if (a.bubbleEl.textContent !== bubble) a.bubbleEl.textContent = bubble;
      // boven het eigen naamkaartje, binnen het scherm
      const bw = a.bubbleEl.offsetWidth;
      const bx = clamp(x, bw / 2 + 8, innerWidth - bw / 2 - 8), by = Math.max(a.bubbleEl.offsetHeight + 8, y - 30);
      a.bubbleEl.style.transform = `translate(${bx.toFixed(1)}px, ${by.toFixed(1)}px) translate(-50%, -100%)`;
    }
  }
  drawCatBubble(cam, vdt);
  drawPigeonBubble(cam);
  // de bureautelefoon rinkelt als iemand al 5 minuten op je wacht
  for (const d of desks) {
    let el = ringBubbles.get(d.index);
    const show = d.ringing && (!focus || focus.kind === 'fp');
    if (!show) { if (el) el.hidden = true; continue; }
    if (!el) { el = Object.assign(document.createElement('div'), { className: 'bubble ring', textContent: 'rrring!' }); document.getElementById('bubbles').appendChild(el); ringBubbles.set(d.index, el); }
    tmp.set(d.x + 0.6, 1.0, d.z + 0.16).project(cam);
    el.hidden = tmp.z > 1;
    el.style.transform = `translate(${((tmp.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-tmp.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px) translate(-50%, -100%)`;
  }
  renderer.render(scene, cam);
}

// =====================================================================
// Extra's: meldingen, branch/PR, subagents als stagiairs, papierstapel (context), dagboek,
// achtergrondtaken, urgent wachten, kerst, feestjes, pingpong, rondlopende kat, petten,
// kantoorprijzen, Hollandse snacks en dutjes.
// =====================================================================
const qs = new URLSearchParams(location.search);
const URGENT_MS = 5 * 60 * 1000, DOZE_MS = 60 * 60 * 1000;
const fmtTokens = (n) => (n >= 1e6 ? `${(n / 1e6).toFixed(1).replace('.', ',')} mln` : n >= 1e3 ? `${Math.round(n / 1e3)}k` : String(n || 0));
function prText(pr) {
  if (!pr) return '';
  if (pr.state === 'MERGED') return 'gemerged';
  if (pr.state === 'CLOSED') return 'gesloten';
  if (pr.draft) return 'concept';
  if (pr.checks?.failed) return `${pr.checks.failed} check${pr.checks.failed > 1 ? 's' : ''} rood`;
  if (pr.checks?.pending) return 'checks lopen nog';
  return pr.checks?.total ? 'checks groen' : 'open';
}
function prColor(pr, t) {
  if (!pr) return null;
  if (pr.state === 'MERGED') return '#a970ff';
  if (pr.state === 'CLOSED') return '#555566';
  if (pr.checks?.failed) return '#ff4d4d';
  if (pr.checks?.pending) return (t * 2) % 2 < 1 ? '#f0b03c' : '#5a3a10';
  if (pr.draft) return '#9aa3b5';
  return '#5fd35f';
}

// ---------- kerst (1 december t/m 6 januari, of met de knop) ----------
// kerst pas na Sinterklaas: 6 december t/m 6 januari
const xmasSeason = (d = new Date()) => (d.getMonth() === 11 && d.getDate() >= 6) || (d.getMonth() === 0 && d.getDate() <= 6);
// ?xmas=1|0 gaat voor; anders de instelling: automatisch (het seizoen), altijd aan of uit
const xmasWanted = () => (qs.has('xmas') ? qs.get('xmas') !== '0' : settings.xmas === 'on' ? true : settings.xmas === 'off' ? false : xmasSeason());
let xmasOn = xmasWanted();
const XMAS_LIGHTS = ['#ff4d4d', '#5fd35f', '#ffd27a'];
const NORMAL_LIGHTS = ['#ffcf6a', '#ff7a7a', '#7fd0ff', '#9fe39f', '#ffb0e0'];
let xmasGroup = null;
function drawSnow(ctx, w, h) {
  if (!xmasOn) return;
  const t = performance.now() / 1000;
  ctx.fillStyle = '#ffffff';
  for (let i = 0; i < 46; i++) {
    const sp = 4 + (i % 4) * 2.5;
    const x = Math.floor((i * 37.3 + Math.sin(t * 0.7 + i) * 3 + t * 1.5) % w);
    const y = Math.floor((i * 53.7 + t * sp) % h);
    ctx.fillRect((x + w) % w, y, 1, 1);
  }
  ctx.fillRect(0, h - 2, w, 2); // sneeuw op de daken beneden
}
function applyXmas() {
  if (xmasGroup) xmasGroup.visible = xmasOn;
  fairy.forEach((f, i) => f.base.set((xmasOn ? XMAS_LIGHTS : NORMAL_LIGHTS)[i % (xmasOn ? 3 : 5)]));
  for (const a of agents.values()) a.buildHat();
  updateDaylight();
}
function buildTree(parent) {
  const g = new THREE.Group(); g.position.set(16.75, 0, 6.6); parent.add(g);
  cyl(g, 0.09, 0.3, '#6b4423', 0, 0.15, 0, 6);
  const tiers = [[0.62, 0.75, 0.62, '#2f7a3a'], [0.5, 0.62, 1.02, '#3a8f45'], [0.36, 0.52, 1.38, '#4caf50']];
  for (const [r, h, y, c] of tiers) {
    const m = new THREE.Mesh(new THREE.ConeGeometry(r, h, 8), new THREE.MeshLambertMaterial({ color: c, flatShading: true }));
    m.position.y = y; m.castShadow = true; g.add(m);
  }
  const star = box(g, 0.13, 0.13, 0.04, '#000', 0, 1.72, 0, { material: glow('#ffd27a', 1.6), cast: false });
  star.rotation.z = Math.PI / 4;
  const balls = [];
  for (let i = 0; i < 18; i++) {
    const tier = i % 3, [r, h, y] = tiers[tier], a = i * 2.4, f = 0.35 + (i % 4) * 0.15;
    const m = new THREE.Mesh(geo(0.06, 0.06, 0.06), new THREE.MeshBasicMaterial({ color: XMAS_LIGHTS[i % 3] }));
    m.position.set(Math.sin(a) * r * (1 - f) * 0.95, y - h / 2 + h * f, Math.cos(a) * r * (1 - f) * 0.95);
    g.add(m); balls.push({ m, base: new THREE.Color(XMAS_LIGHTS[i % 3]), ph: Math.random() * 6 });
  }
  // cadeautjes
  [[0.38, 0.16, 0.26, '#d84f6a', 0.45, 0.25], [0.22, 0.22, 0.22, '#3f7fd8', -0.42, 0.3], [0.26, 0.14, 0.2, '#5fd35f', 0.05, 0.52]].forEach(([w, h, d, c, x, z]) => {
    box(g, w, h, d, c, x, h / 2, z); box(g, w + 0.005, h + 0.005, 0.04, '#ffd27a', x, h / 2, z, { cast: false }); box(g, 0.04, h + 0.006, d + 0.005, '#ffd27a', x, h / 2, z, { cast: false });
  });
  obstacles.push([16.25, 6.1, 17.25, 7.1]);
  return { g, balls };
}
let tree = null;

// ---------- petten per project (met kerst: kerstmutsen) ----------
const HAT_BY_FOLDER = { Documents: 'beanie' }; // andere mappen: vast hoofddeksel op basis van de naam, of zelf kiezen in Instellingen
const HAT_STYLES = ['cap', 'beanie', 'headphones', 'tophat', 'bandana', 'visor'];
const hatFor = (folder) => HAT_BY_FOLDER[folder] || HAT_STYLES[hash(folder || '?') % HAT_STYLES.length];
const hatColorFor = (folder) => SHIRT[(hash(folder || '?') >>> 3) % SHIRT.length];
Agent.prototype.buildHat = function () {
  if (this.hat) { this.head.remove(this.hat); this.hat = null; }
  if (!this.session) return;
  // instellingen: hoofddeksels uit, of 'geen' voor deze repo
  const rs = repoSetting(repoOf(this.session));
  if (!on('hats') || rs.hat === 'none') return;
  const g = new THREE.Group(); this.head.add(g); this.hat = g;
  const style = xmasOn && on('xmasHats') ? 'santa' : holiday === 'koning' ? 'crown' : HAT_STYLES.includes(rs.hat) ? rs.hat : hatFor(repoOf(this.session));
  const col = rs.hatColor || hatColorFor(repoOf(this.session));
  const b = (w, h, d, c, x, y, z) => { const m = box(g, w, h, d, c, x, y, z); m.userData.pick = { kind: 'agent', id: this.id }; return m; };
  switch (style) {
    case 'santa': b(0.48, 0.15, 0.46, '#d42a2a', 0, 0.56, 0); b(0.52, 0.06, 0.5, '#f4f4f4', 0, 0.5, 0); b(0.26, 0.16, 0.26, '#d42a2a', 0.05, 0.7, -0.06); b(0.12, 0.12, 0.12, '#d42a2a', 0.14, 0.78, -0.12); b(0.1, 0.1, 0.1, '#ffffff', 0.2, 0.8, -0.16); break;
    case 'cap': b(0.48, 0.12, 0.46, col, 0, 0.54, 0); b(0.4, 0.03, 0.2, shade(col, 0.8), 0, 0.49, 0.3); b(0.06, 0.03, 0.06, shade(col, 1.2), 0, 0.615, 0); break;
    case 'visor': b(0.5, 0.06, 0.48, shade(col, 0.9), 0, 0.5, 0); b(0.42, 0.03, 0.2, col, 0, 0.5, 0.3); break;
    case 'beanie': b(0.48, 0.18, 0.46, col, 0, 0.55, 0); b(0.5, 0.06, 0.48, shade(col, 0.8), 0, 0.47, 0); b(0.1, 0.1, 0.1, '#f4ecd8', 0, 0.68, 0); break;
    case 'headphones': b(0.52, 0.05, 0.1, '#2a2a36', 0, 0.53, 0); b(0.07, 0.17, 0.15, '#2a2a36', -0.25, 0.3, 0); b(0.07, 0.17, 0.15, '#2a2a36', 0.25, 0.3, 0); b(0.02, 0.09, 0.08, col, -0.29, 0.3, 0); b(0.02, 0.09, 0.08, col, 0.29, 0.3, 0); break;
    case 'tophat': b(0.52, 0.03, 0.5, '#1c1c24', 0, 0.5, 0); b(0.34, 0.3, 0.32, '#1c1c24', 0, 0.66, 0); b(0.35, 0.05, 0.33, col, 0, 0.54, 0); break;
    case 'bandana': b(0.48, 0.08, 0.46, col, 0, 0.47, 0); b(0.1, 0.1, 0.06, col, 0, 0.42, -0.25); break;
    case 'crown': b(0.48, 0.09, 0.46, '#ff8a00', 0, 0.53, 0); for (const [x, z] of [[-0.18, 0.18], [0.18, 0.18], [-0.18, -0.18], [0.18, -0.18], [0, 0.2]]) b(0.08, 0.1, 0.06, '#ff8a00', x, 0.62, z); break;
  }
};

// ---------- feestjes: PR gemerged of een lange klus af ----------
function confetti(p) {
  for (let i = 0; i < 46; i++) spawn(p.x + rand(-0.2, 0.2), 1.6 + rand(0, 0.3), p.z + rand(-0.2, 0.2),
    pick(['#ff4d4d', '#5fd35f', '#ffd27a', '#7fc8ff', '#d84f6a', '#8a5cd8']),
    { vx: rand(-1.3, 1.3), vy: rand(1.6, 3.2), vz: rand(-1.3, 1.3), life: rand(1.5, 2.4), g: -4.8, size: 0.9 });
}
Agent.prototype.celebrate = function (text) {
  if (!on('celebrate')) return;
  this.cheerT = 4; this.sayLine(text, 3.2); confetti(this.root.position); tvEvent(this.root.position);
  for (const b of agents.values()) {
    if (b === this || b.leaving || b.state === 'waiting') continue;
    if (b.root.position.distanceTo(this.root.position) < 4.5) { b.cheerT = 2.6; b.heading = faceTo(b.root.position, this.root.position); setTimeout(() => b.sayLine(pick(['top!', 'nice!', 'yes!', 'goed zo!', 'woehoe!']), 2), rand(200, 900)); }
  }
};

// ---------- per agent: dutje, feest-timer ----------
Agent.prototype.extraUpdate = function (dt) {
  if (this.cheerT > 0) this.cheerT -= dt;
  if (this.swingT > 0) this.swingT -= dt;
  if (this.state !== 'coffee') { this.toSleep = false; return; }
  if (!on('doze')) { this.toSleep = false; if (this.sub === 'sleep' && this.mode === 'desk') this.sitDesk('rest'); return; }
  const idle = Date.now() - (this.session.since || Date.now());
  if (!this.leaving && idle > DOZE_MS && this.sub !== 'sleep' && !this.toSleep && !this.chat && !this.pong && !(this.step && this.step.busy)) {
    this.toSleep = true; this.goDesk('sleep', false);
  }
};

// ---------- stagiairs: elke draaiende subagent is een klein poppetje bij het bureau ----------
const ITEM_CLIPBOARD = (parent) => { const g = new THREE.Group(); box(g, 0.12, 0.16, 0.015, '#8b5a2b', 0, 0, 0); box(g, 0.1, 0.12, 0.005, '#f4f4ee', 0, -0.01, 0.01); box(g, 0.04, 0.02, 0.02, '#c8d0e0', 0, 0.08, 0.01); parent.add(g); return g; };
const INTERN_SPOTS = [[-0.55, 0.74], [0.0, 0.78], [0.55, 0.74], [-1.12, 0.2], [1.12, 0.2]];
class Intern {
  constructor(boss, idx) {
    this.boss = boss; this.idx = idx; this.id = `${boss.id}#${idx}`; this.session = null;
    this.look = lookFor(this.id);
    Agent.prototype.build.call(this);
    this.root.scale.setScalar(0.01); this.size = 0.62; this.scaleT = 0;
    this.root.position.set(0.95, 0, 0.45);
    this.path = []; this.pose = 'walk'; this.speed = 1.9; this.walkPhase = 0; this.heading = 0; this.item = null; this.say = null; this.leaving = false; this.mode = 'walk';
    this.clip = ITEM_CLIPBOARD(this.hand); this.clip.position.set(0, 0, 0.06);
    const [dx, dz] = INTERN_SPOTS[idx % INTERN_SPOTS.length], d = boss.desk;
    this.spot = { x: d.x + dx, z: d.z + dz };
    this.path = nav.path({ x: 0.95, z: 0.45 }, this.spot);
  }
  leave() { this.leaving = true; this.mode = 'walk'; this.pose = 'walk'; this.path = nav.path({ x: this.root.position.x, z: this.root.position.z }, { x: 0.95, z: 0.45 }); }
  update(dt, t) {
    if (this.mode === 'walk') {
      const p = this.path[0], pos = this.root.position;
      if (!p) { if (this.leaving) this.mode = 'gone'; else { this.mode = 'work'; this.pose = 'operate'; const d = this.boss.desk; this.heading = faceTo(pos, { x: d.x, z: d.z }); } }
      else {
        const dx = p.x - pos.x, dz = p.z - pos.z, dist = Math.hypot(dx, dz), step = this.speed * dt;
        if (dist <= step) { pos.x = p.x; pos.z = p.z; this.path.shift(); } else { pos.x += (dx / dist) * step; pos.z += (dz / dist) * step; this.heading = Math.atan2(dx, dz); }
      }
    }
    this.root.rotation.y = lerpAngle(this.root.rotation.y, this.heading, 1 - Math.exp(-dt * 12));
    const target = this.mode === 'gone' ? 0 : this.size;
    this.scaleT += (target - this.scaleT) * (1 - Math.exp(-dt * 6));
    this.root.scale.setScalar(Math.max(0.01, this.scaleT));
    Agent.prototype.applyPose.call(this, dt, t);
  }
  dispose() { scene.remove(this.root); }
}
const interns = new Map(); // baas-id -> [stagiairs]
function updateInterns(dt, t) {
  for (const a of agents.values()) {
    const want = on('interns') && a.state === 'working' && !a.leaving ? Math.min(5, a.session.subagents || 0) : 0;
    const list = interns.get(a.id) || [];
    const active = list.filter((i) => !i.leaving);
    for (let k = active.length; k < want; k++) list.push(new Intern(a, list.length));
    for (let k = active.length - 1; k >= want; k--) active[k].leave();
    interns.set(a.id, list);
  }
  for (const [id, list] of interns) {
    if (!agents.has(id)) list.forEach((i) => !i.leaving && i.leave());
    for (const i of list) i.update(dt, t);
    const keep = list.filter((i) => { if (i.mode === 'gone' && i.scaleT < 0.03) { i.dispose(); return false; } return true; });
    if (keep.length) interns.set(id, keep); else interns.delete(id);
  }
}

// ---------- bureau-extra's: telefoon, papierstapel (context), PR-lampje, serverkastje ----------
// geel bordje met een zwart uitroepteken (één textuur voor alle bureaus)
let bangMat = null;
function bangMaterial() {
  if (bangMat) return bangMat;
  const { tex } = canvasTexture(12, 12, (ctx) => {
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, 12, 12);
    ctx.fillStyle = '#f0b03c'; ctx.fillRect(1, 1, 10, 10);
    ctx.fillStyle = '#000'; ctx.fillRect(5, 2, 2, 5); ctx.fillRect(5, 8, 2, 2);
  });
  bangMat = new THREE.SpriteMaterial({ map: tex, depthTest: true });
  return bangMat;
}
function buildDeskExtras(g, d) {
  const phone = new THREE.Group(); phone.position.set(0.6, 0.79, 0.16); g.add(phone);
  box(phone, 0.16, 0.05, 0.12, '#1f1f28', 0, 0.025, 0); box(phone, 0.07, 0.006, 0.06, '#55606a', 0.03, 0.052, 0.01, { cast: false });
  const handset = box(phone, 0.05, 0.04, 0.14, '#2a2a36', -0.045, 0.07, 0);
  const papers = new THREE.Group(); papers.position.set(-0.5, 0.79, 0.12); g.add(papers);
  const prMat = glow('#000000', 1.3);
  const prLight = box(g, 0.1, 0.1, 0.02, '#000', 0.125, 0.52, 0.386, { material: prMat, cast: false });
  prLight.userData.pick = { kind: 'pr', index: d.index }; // klik = PR openen
  const prBang = new THREE.Sprite(bangMaterial());
  prBang.position.set(0.125, 0.95, 0.4); prBang.scale.set(0.34, 0.34, 1); prBang.visible = false;
  prBang.userData.pick = { kind: 'pr', index: d.index }; g.add(prBang);
  buildTray(g, d);
  const rack = new THREE.Group(); rack.position.set(1.02, 0, 0.05); rack.visible = false; g.add(rack);
  box(rack, 0.28, 0.62, 0.32, '#2a2a34', 0, 0.31, 0); box(rack, 0.26, 0.02, 0.3, '#3a3a48', 0, 0.62, 0);
  const leds = [];
  for (let i = 0; i < 6; i++) { const m = glow('#000', 1.5); box(rack, 0.04, 0.025, 0.01, '#000', -0.07 + (i % 2) * 0.08, 0.5 - Math.floor(i / 2) * 0.12, 0.162, { material: m, cast: false }); leds.push({ m, ph: Math.random() * 5, col: i % 3 ? '#5fd35f' : '#7fc8ff' }); }
  Object.assign(d, { phone, handset, papers, paperCount: 0, prMat, prLight, prBang, rack, leds });
}
const ringBubbles = new Map(); // bureau-index -> element
function updateDeskExtras(d, ag, dt, t) {
  // telefoon gaat over als iemand al 5 minuten op je wacht
  d.phone.visible = on('phone');
  const urgent = on('phone') && !!ag && ag.state === 'waiting' && !ag.leaving && Date.now() - (ag.session.since || 0) > URGENT_MS;
  d.ringing = urgent;
  d.handset.position.y = 0.07 + (urgent && Math.sin(t * 38) > 0 ? 0.03 : 0);
  d.handset.rotation.z = urgent ? Math.sin(t * 50) * 0.15 : 0;
  // papierstapel: één vel per 50k tokens context; bij compacten vliegen ze weg
  const want = ag && on('papers') ? clamp(Math.round((ag.session.context || 0) / 50000), 0, 24) : 0;
  if (want !== d.paperCount) {
    if (on('papers') && d.paperCount >= 4 && want < d.paperCount * 0.6) {
      for (let i = 0; i < d.paperCount * 2; i++) spawn(d.x - 0.5, 0.85 + i * 0.01, d.z + 0.12, '#f4f4ee', { vx: rand(-1, 1), vy: rand(1, 2.4), vz: rand(-1, 1), life: 1.6, g: -3, size: 1.4 });
    }
    d.papers.clear();
    for (let i = 0; i < want; i++) { const s = box(d.papers, 0.28, 0.011, 0.2, i % 2 ? '#f4f4ee' : '#e6e6dc', 0, i * 0.012 + 0.006, 0); s.rotation.y = Math.sin(i * 7.3) * 0.12; }
    d.paperCount = want;
  }
  d.prLight.visible = on('prLight');
  // uitroepteken: er staan opmerkingen op een PR waar nog niets mee gedaan is
  d.prBang.visible = on('prLight') && on('prComments') && !!ag && !ag.leaving && (ag.session.prUnhandled || 0) > 0;
  if (d.prBang.visible) d.prBang.position.y = 0.95 + Math.abs(Math.sin(t * 3)) * 0.06;
  d.prMat.emissive.set(prColor(ag?.session.pr, t) || '#000000');
  updateTray(d, ag, t);
  updateDeskHoliday(d, ag);
  d.rack.visible = on('rack') && !!ag && !!ag.session.background;
  if (d.rack.visible) for (const l of d.leds) l.m.emissive.set(Math.sin(t * 9 + l.ph * 7) > 0.2 ? l.col : '#000000');
}

// ---------- pingpong ----------
const PONG_C = { x: 9.95, z: 5.6 }; // een kwart slag gedraaid naast de boekenkast
const PONG = { a: { x: PONG_C.x, z: PONG_C.z - 1.4 }, b: { x: PONG_C.x, z: PONG_C.z + 1.4 } };
let pongGame = null, pongBall = null, lastPong = null;
const ITEM_PADDLE = (parent) => { const g = new THREE.Group(); box(g, 0.03, 0.07, 0.03, '#c58b4f', 0, -0.02, 0); box(g, 0.02, 0.13, 0.12, '#d42a2a', 0, 0.07, 0); parent.add(g); return g; };
function buildPong(parent) {
  const g = new THREE.Group(); g.position.set(PONG_C.x, 0, PONG_C.z); g.rotation.y = Math.PI / 2; parent.add(g);
  box(g, 2.1, 0.04, 1.2, '#1f5a8a', 0, 0.76, 0); // even groot als de pooltafel
  box(g, 2.1, 0.005, 0.015, '#f4f4f4', 0, 0.782, 0, { cast: false });
  box(g, 2.1, 0.005, 0.02, '#f4f4f4', 0, 0.782, 0.59, { cast: false }); box(g, 2.1, 0.005, 0.02, '#f4f4f4', 0, 0.782, -0.59, { cast: false });
  box(g, 0.02, 0.005, 1.2, '#f4f4f4', 1.04, 0.782, 0, { cast: false }); box(g, 0.02, 0.005, 1.2, '#f4f4f4', -1.04, 0.782, 0, { cast: false });
  box(g, 0.015, 0.1, 1.3, '#e8e8e8', 0, 0.83, 0, { cast: false });
  for (const [x, z] of [[-0.9, -0.5], [0.9, -0.5], [-0.9, 0.5], [0.9, 0.5]]) box(g, 0.06, 0.74, 0.06, '#2a2a2a', x, 0.37, z);
  pongBall = new THREE.Mesh(new THREE.SphereGeometry(0.03, 8, 6), new THREE.MeshBasicMaterial({ color: '#ffffff' }));
  pongBall.visible = false; parent.add(pongBall);
  obstacles.push([PONG_C.x - 0.62, PONG_C.z - 1.07, PONG_C.x + 0.62, PONG_C.z + 1.07]);
}
function startPong(a, b) {
  pongGame = { a, b, score: [0, 0], started: false, wait: 20, f: 0, from: 0, rally: 0 };
  reserved.set('pong', a.id);
  tvEvent(new THREE.Vector3(PONG_C.x, 0, PONG_C.z));
  for (const [me, spot, other] of [[a, PONG.a, b], [b, PONG.b, a]]) {
    me.runSteps([{ kind: 'pong', busy: true, pos: { ...spot }, face: spot === PONG.a ? 0 : Math.PI, pose: 'stand', dur: 1e9, label: `speelt pingpong tegen ${shortName(other.session.name)}` }],
      'loopt naar de pingpongtafel');
    me.pong = pongGame;
  }
}
function endPong() {
  const g = pongGame; if (!g) return;
  pongGame = null; reserved.delete('pong'); if (pongBall) pongBall.visible = false;
  for (const x of [g.a, g.b]) {
    if (x.pong !== g) continue;
    x.pong = null; x.dropItem();
    if (x.step?.kind === 'pong') { x.steps = []; x.nextStep(); }
  }
}
function updatePong(dt) {
  const g = pongGame; if (!g) return;
  const { a, b } = g;
  if (a.pong !== g || b.pong !== g || a.leaving || b.leaving || a.state !== 'coffee' || b.state !== 'coffee') return endPong();
  if (!g.started) {
    g.wait -= dt;
    if (g.wait <= 0) return endPong();
    if (a.mode === 'act' && b.mode === 'act') {
      g.started = true; a.pose = b.pose = 'pong'; pongBall.visible = true;
      for (const p of [a, b]) { p.dropItem(); p.item = ITEM_PADDLE(p.hand); p.itemKind = 'paddle'; }
    }
    return;
  }
  g.f += dt / 0.85;
  const z0 = PONG_C.z + (g.from === 0 ? -1.0 : 1.0), z1 = PONG_C.z + (g.from === 0 ? 1.0 : -1.0);
  const f = Math.min(1, g.f);
  pongBall.position.set(PONG_C.x + Math.sin(f * Math.PI) * 0.2 * (g.rally % 2 ? 1 : -1), 0.8 + Math.abs(Math.sin(f * Math.PI * 2)) * 0.28, z0 + (z1 - z0) * f);
  if (g.f >= 1) {
    const hitter = g.from === 0 ? b : a; // de bal komt aan bij de ander
    hitter.swingT = 0.3;
    g.rally++; g.f = 0; g.from = 1 - g.from;
    if (Math.random() < 0.2) { // punt voor degene die net sloeg
      const scorer = g.from === 0 ? b : a, k = scorer === a ? 0 : 1;
      g.score[k]++; g.rally = 0;
      scorer.sayLine(`${g.score[0]}–${g.score[1]}`, 1.6);
      if (g.score[k] >= 5) {
        const loser = scorer === a ? b : a;
        lastPong = { winner: scorer.session.name, loser: loser.session.name, score: `${Math.max(...g.score)}–${Math.min(...g.score)}` };
        bump('pong', scorer); addXp(scorer, 10); scorer.cheerT = 2.5; scorer.sayLine('gewonnen!', 2.5);
        setTimeout(() => loser.sayLine('goed gespeeld', 2.2), 900);
        drawAwards();
        endPong();
      }
    }
  }
}

// ---------- de kat loopt rond: boekenkast, bank, keuken of het toetsenbord van een vrij bureau ----------
function catSpots() {
  const list = [
    { name: 'shelf', top: { x: DIVX, y: 1.1, z: 6.35 }, floor: { x: DIVX + 0.5, z: 6.6 }, face: 0 },
    { name: 'sofa', top: { x: 15.3, y: 0.62, z: SOFA_Z }, floor: { x: 15.75, z: SOFA_Z - 0.65 }, face: -Math.PI / 2 },
    { name: 'kitchen', top: { x: 16.4, y: 0, z: 1.65 }, floor: { x: 16.4, z: 1.65 }, face: Math.PI },
  ];
  for (const d of desks) if (!d.occupant) list.push({ name: 'desk' + d.index, desk: d.index, top: { x: d.x - 0.05, y: 0.81, z: d.z - 0.05 }, floor: { x: d.x + 0.2, z: d.z + 0.78 }, face: Math.PI / 2 });
  return list;
}
function buildCat(parent) {
  const g = new THREE.Group(); parent.add(g);
  const fur = '#e8913a', dark = '#b8652a';
  const body = new THREE.Group(); g.add(body);
  const torso = box(body, 0.2, 0.15, 0.36, fur, 0, 0.075, 0);
  box(body, 0.2, 0.02, 0.06, dark, 0, 0.152, 0.05, { cast: false }); box(body, 0.2, 0.02, 0.05, dark, 0, 0.152, -0.08, { cast: false });
  const head = new THREE.Group(); head.position.set(0, 0.08, 0.2); body.add(head);
  box(head, 0.16, 0.13, 0.14, fur, 0, 0, 0);
  box(head, 0.04, 0.05, 0.03, dark, -0.05, 0.085, -0.01); box(head, 0.04, 0.05, 0.03, dark, 0.05, 0.085, -0.01);
  const eyes = [box(head, 0.04, 0.012, 0.01, '#3a2210', -0.035, 0.01, 0.072, { cast: false }), box(head, 0.04, 0.012, 0.01, '#3a2210', 0.035, 0.01, 0.072, { cast: false })];
  box(head, 0.03, 0.02, 0.01, '#ff9fb0', 0, -0.02, 0.072, { cast: false });
  const tail = new THREE.Group(); tail.position.set(0.07, 0.04, -0.18); body.add(tail);
  box(tail, 0.05, 0.05, 0.26, fur, 0, 0, -0.12); box(tail, 0.055, 0.055, 0.06, dark, 0, 0, -0.24);
  const legs = [];
  for (const [x, z] of [[-0.06, 0.12], [0.06, 0.12], [-0.06, -0.12], [0.06, -0.12]]) { const l = new THREE.Group(); l.position.set(x, 0.12, z); g.add(l); box(l, 0.05, 0.12, 0.05, fur, 0, -0.06, 0); legs.push(l); }
  const meshes = [];
  g.traverse((m) => { if (m.isMesh) { m.userData.pick = { kind: 'cat' }; meshes.push(m); } });
  wallPickables.push(...meshes);
  const home = catSpots()[0];
  g.position.set(home.top.x, home.top.y, home.top.z);
  cat = { g, body, torso, head, tail, legs, eyes, mode: 'sleep', timer: rand(25, 60), spot: home, heading: 0, path: [], jump: null, next: null, phase: 0 };
}
function catGo(forced) {
  const options = catSpots().filter((s) => s.name !== cat.spot.name);
  const next = forced || weighted(options.map((s) => [s, s.name === 'shelf' ? 3 : s.name === 'kitchen' ? 1.5 : s.desk != null ? 1.2 : 2]));
  cat.next = next;
  const here = cat.g.position;
  if (cat.spot.top.y > 0.05) { cat.mode = 'jump'; cat.jump = { from: here.clone(), to: new THREE.Vector3(cat.spot.floor.x, 0, cat.spot.floor.z), t: 0, then: 'walk' }; }
  else catWalk();
}
function catWalk() {
  cat.mode = 'walk';
  cat.path = nav.path({ x: cat.g.position.x, z: cat.g.position.z }, cat.next.floor);
}
function updateCatWalk(dt, t) {
  if (!cat) return;
  cat.g.visible = on('cat');
  if (!on('cat')) return;
  const g = cat.g;
  const standing = cat.mode !== 'sleep';
  const petted = (cat.petT || 0) > 0;
  if (petted) cat.petT -= dt;
  cat.body.position.y += ((standing ? 0.1 : 0) - cat.body.position.y) * (1 - Math.exp(-dt * 8));
  for (const l of cat.legs) l.visible = standing;
  for (const e of cat.eyes) e.scale.y = (standing || catMeow > 0) && !petted ? 2.2 : 1; // geaaid: ogen tevreden dicht
  cat.torso.scale.y = standing ? 1 : 1 + Math.sin(t * (petted ? 3 : 1.4)) * 0.05;
  cat.tail.rotation.y = Math.sin(t * (catMeow > 0 || standing ? 4 : petted ? 1.6 : 0.9)) * 0.5 + (standing ? 0 : 0.3);
  cat.tail.rotation.x = standing ? -0.5 : 0;
  cat.head.rotation.x = (catMeow > 0 || petted) && !standing ? -0.35 : 0;
  // geaaid: roze hartjes en hij blijft lekker liggen
  if (petted) {
    if (cat.mode === 'sleep') cat.timer = Math.max(cat.timer, 8);
    cat.heartT = (cat.heartT || 0) - dt;
    if (cat.heartT <= 0) { cat.heartT = 0.45; const p = cat.head.getWorldPosition(new THREE.Vector3()); spawn(p.x + rand(-0.05, 0.05), p.y + 0.12, p.z + rand(-0.05, 0.05), pick(['#ff7aa8', '#ff4d7a']), { vy: 0.35, vx: rand(-0.08, 0.08), life: 1.3, size: 0.9 }); }
  }
  if (cat.mode === 'play') {
    // spelen: achter het bolletje wol aan rennen en het bespringen
    const target = cat.chase;
    if (cat.pounceT > 0) {
      cat.pounceT -= dt;
      g.position.y = Math.sin((1 - cat.pounceT / 0.35) * Math.PI) * 0.18;
      if (cat.pounceT <= 0) { g.position.y = 0; const cb = cat.onCatch; cat.onCatch = null; cb && cb(); }
    } else if (target) {
      const dx = target.x - g.position.x, dz = target.z - g.position.z, dist = Math.hypot(dx, dz), step = 2.3 * dt;
      if (dist < 0.14) { cat.chase = null; cat.pounceT = 0.35; catMeow = 0.9; }
      else { g.position.x += (dx / dist) * Math.min(step, dist); g.position.z += (dz / dist) * Math.min(step, dist); cat.heading = Math.atan2(dx, dz); }
      cat.phase += dt * 24;
      cat.legs.forEach((l, i) => { l.rotation.x = Math.sin(cat.phase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.8; });
    } else if (cat.watch) cat.heading = faceTo(g.position, cat.watch);
  } else if (cat.mode === 'sleep') {
    cat.timer -= dt;
    // komt er iemand aan het bureau zitten waar de kat ligt, dan gaat hij weg
    if (cat.spot.desk != null && desks[cat.spot.desk]?.occupant) cat.timer = 0;
    if (cat.timer <= 0) catGo();
  } else if (cat.mode === 'jump') {
    const j = cat.jump; j.t = Math.min(1, j.t + dt / 0.45);
    g.position.lerpVectors(j.from, j.to, j.t); g.position.y += Math.sin(j.t * Math.PI) * 0.35;
    cat.heading = faceTo(j.from, j.to);
    if (j.t >= 1) { if (j.then === 'walk') catWalk(); else { cat.spot = cat.next; cat.mode = 'sleep'; cat.timer = cat.spot.name === 'kitchen' ? rand(10, 18) : rand(35, 90); cat.heading = cat.spot.face; } }
  } else if (cat.mode === 'walk') {
    const p = cat.path[0];
    if (!p) {
      const top = cat.next.top;
      if (cat.next.play) { cat.mode = 'play'; cat.spot = cat.next; cat.chase = null; } // geroepen om te spelen
      else if (top.y > 0.05) { cat.mode = 'jump'; cat.jump = { from: g.position.clone(), to: new THREE.Vector3(top.x, top.y, top.z), t: 0, then: 'land' }; }
      else { cat.spot = cat.next; cat.mode = 'sleep'; cat.timer = cat.spot.name === 'kitchen' ? rand(10, 18) : rand(35, 90); cat.heading = cat.spot.face; if (cat.spot.name === 'kitchen') { catMeow = 2; } }
    } else {
      const dx = p.x - g.position.x, dz = p.z - g.position.z, dist = Math.hypot(dx, dz), step = 1.0 * dt;
      if (dist <= step) { g.position.x = p.x; g.position.z = p.z; cat.path.shift(); } else { g.position.x += (dx / dist) * step; g.position.z += (dz / dist) * step; cat.heading = Math.atan2(dx, dz); }
      cat.phase += dt * 14;
      cat.legs.forEach((l, i) => { l.rotation.x = Math.sin(cat.phase + (i % 2 ? Math.PI : 0) + (i > 1 ? Math.PI / 2 : 0)) * 0.6; });
    }
  }
  g.rotation.y = lerpAngle(g.rotation.y, cat.heading, 1 - Math.exp(-dt * 10));
}

// ---------- kantoorprijzen (per dag, in deze browser bijgehouden) ----------
const AWARD_KEY = 'pk3d-awards-' + new Date().toLocaleDateString('sv-SE');
let awards = {};
try { awards = JSON.parse(localStorage.getItem(AWARD_KEY) || '{}'); } catch {}
function bump(kind, agent) {
  if (!agent?.session) return;
  const m = (awards[kind] ||= {}), e = (m[agent.id] ||= { n: 0, name: agent.session.name });
  e.n++; e.name = agent.session.name;
  try { localStorage.setItem(AWARD_KEY, JSON.stringify(awards)); } catch {}
  drawAwards();
}
function bumpMax(kind, agent, v) { // hoogste waarde van de dag, bijv. de beste dartsbeurt
  if (!agent?.session) return;
  const m = (awards[kind] ||= {}), e = (m[agent.id] ||= { n: 0, name: agent.session.name });
  if (v <= e.n) return;
  e.n = v; e.name = agent.session.name;
  try { localStorage.setItem(AWARD_KEY, JSON.stringify(awards)); } catch {}
  drawAwards();
}
function topOf(kind) { let best = null; for (const e of Object.values(awards[kind] || {})) if (!best || e.n > best.n) best = e; return best; }
let awardsTex = null, dayData = null;
function drawAwards() {
  if (!awardsTex) return;
  const { ctx, cv, tex } = awardsTex, W = cv.width, H = cv.height;
  ctx.fillStyle = '#1d3b2a'; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#244a35'; for (let i = 0; i < 400; i++) ctx.fillRect((i * 97) % W, (i * 61) % H, 2, 2);
  ctx.fillStyle = '#e8c25a'; ctx.font = 'bold 34px Consolas, monospace'; ctx.textAlign = 'center';
  ctx.fillText('Kantoorprijzen', W / 2, 46);
  ctx.font = '18px Consolas, monospace'; ctx.fillStyle = '#c9b993'; ctx.fillText('vandaag', W / 2, 70);
  ctx.textAlign = 'left';
  // langste werker en langst op kantoor komen uit het dagboek en de live sessies
  let worker = null;
  for (const s of dayData?.sessions || []) {
    const ms = s.segments.filter((g) => g.state === 'working').reduce((sum, g) => sum + ((g.to ?? dayData.now) - g.from), 0);
    if (ms > 0 && (!worker || ms > worker.ms)) worker = { name: s.name, ms };
  }
  const oldest = (lastData?.sessions || []).filter((s) => s.startedAt).sort((a, b) => a.startedAt - b.startedAt)[0];
  const hm = (ms) => new Date(ms).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const rows = [
    ['☕', 'Koffieleut', topOf('coffee'), (e) => `${e.n}× koffie`],
    ['🤝', 'Beste meekijker', topOf('help'), (e) => `${e.n}× meegekeken`],
    ['🏓', 'Pingpongkampioen', topOf('pong'), (e) => `${e.n}× gewonnen${lastPong ? ` (laatste: ${lastPong.score})` : ''}`],
    ['🎱', 'Poolkampioen', topOf('pool'), (e) => `${e.n}× gewonnen${lastPool ? ` (laatste: ${lastPool})` : ''}`],
    ['🎯', 'Dartskampioen', topOf('darts'), (e) => `${e.n}× gewonnen${topOf('dartsHigh') ? ` (beste beurt: ${topOf('dartsHigh').n})` : ''}`],
    ['🐈', 'Kattenvriend', topOf('cat'), (e) => `${e.n}× de kat geaaid`],
    ['🍟', 'Snackkoning', topOf('snack'), (e) => `${e.n} snack${e.n > 1 ? 's' : ''}`],
    ['⌨️', 'Harde werker', worker, (e) => `${ago(e.ms)} getypt`],
    ['🏢', 'Langst op kantoor', oldest && { name: oldest.name, at: oldest.startedAt }, (e) => `sinds ${hm(e.at)}`],
  ];
  rows.forEach(([icon, title, e, fmt], i) => {
    const y = 102 + i * 45.5;
    ctx.font = '24px "Segoe UI Emoji", sans-serif'; ctx.fillText(icon, 26, y + 8);
    ctx.fillStyle = '#e8c25a'; ctx.font = 'bold 18px Consolas, monospace'; ctx.fillText(title, 70, y - 5);
    ctx.fillStyle = e ? '#f4ecd8' : '#8fa592'; ctx.font = '16px Consolas, monospace';
    const line = e ? `${shortName(e.name)} · ${fmt(e)}` : 'nog niemand';
    ctx.fillText(line.length > 48 ? line.slice(0, 47) + '…' : line, 70, y + 14);
  });
  tex.needsUpdate = true;
}
function buildAwards(parent) {
  box(parent, 1.1, 0.9, 0.04, '#6b4423', 9.45, 1.75, 0.03, { cast: false });
  awardsTex = canvasTexture(512, 512, () => {}, true);
  const m = plane(parent, 1.0, 0.8, new THREE.MeshBasicMaterial({ map: awardsTex.tex }), 9.45, 1.75, 0.052);
  m.userData.pick = { kind: 'awards' }; wallPickables.push(m);
  // plankje met een gouden beker erop
  box(parent, 0.5, 0.03, 0.16, C.oakDark, 9.45, 2.27, 0.08);
  const cup = glow('#e8c25a', 0.35); cup.color.set('#c9a14a');
  box(parent, 0.14, 0.03, 0.1, '#000', 9.45, 2.3, 0.08, { material: cup }); box(parent, 0.04, 0.08, 0.04, '#000', 9.45, 2.36, 0.08, { material: cup });
  box(parent, 0.14, 0.12, 0.12, '#000', 9.45, 2.46, 0.08, { material: cup });
  box(parent, 0.03, 0.07, 0.03, '#000', 9.36, 2.47, 0.08, { material: cup }); box(parent, 0.03, 0.07, 0.03, '#000', 9.54, 2.47, 0.08, { material: cup });
  drawAwards();
}
async function loadDay() {
  if (DEMO) {
    const now = Date.now();
    dayData = { now, tokens: { input: 1200, output: 512000, cacheRead: 48_000_000, cacheWrite: 1_900_000, answers: 400 },
      sessions: demoSessions.map((s, i) => ({ id: s.id, name: s.name, segments: [
        { state: 'working', from: now - 5.5e6 + i * 4e5, to: now - 3.6e6 + i * 2e5 }, { state: 'coffee', from: now - 3.6e6 + i * 2e5, to: now - 2.4e6 },
        { state: i % 3 ? 'working' : 'waiting', from: now - 2.4e6, to: now - 9e5 }, { state: s.state, from: now - 9e5, to: null }] })) };
  } else {
    try { dayData = await (await fetch('/api/day', { cache: 'no-store' })).json(); } catch { return; }
  }
  drawBoard(); drawAwards(); syncPrBoard();
}
setInterval(loadDay, 15000);

// ---------- Hollandse snacks: broodje kroket bij de lunch, vrijdagmiddagborrel met patat en frikandel ----------
const FORCE_SNACKS = qs.get('snacks');
function snackTime(d = new Date()) {
  if (FORCE_SNACKS) return FORCE_SNACKS === 'lunch' ? 'lunch' : 'borrel';
  if (!on('snacks')) return null;
  const h = d.getHours() + d.getMinutes() / 60;
  if (d.getDay() === 5 && h >= 15 && h < 18.5) return 'borrel';
  if (h >= 12 && h < 13.5) return 'lunch';
  return null;
}
const SNACKS = {
  patat(parent) { const g = new THREE.Group(); box(g, 0.09, 0.1, 0.07, '#f4f4ee', 0, 0, 0); box(g, 0.092, 0.03, 0.072, '#d42a2a', 0, -0.02, 0);
    for (const [x, z, h] of [[-0.025, 0, 0.08], [0, 0.015, 0.1], [0.025, -0.01, 0.07], [0.01, -0.02, 0.09], [-0.01, 0.02, 0.06]]) box(g, 0.015, h, 0.015, '#f5c542', x, 0.05 + h / 2 - 0.02, z, { cast: false });
    box(g, 0.05, 0.025, 0.04, '#fffbe8', 0.005, 0.1, 0, { cast: false }); parent.add(g); return g; },
  frikandel(parent) { const g = new THREE.Group(); box(g, 0.08, 0.015, 0.2, '#f4f4ee', 0, 0, 0); box(g, 0.035, 0.035, 0.18, '#7a3f1f', 0, 0.025, 0);
    box(g, 0.012, 0.01, 0.16, '#fffbe8', -0.008, 0.045, 0, { cast: false }); box(g, 0.012, 0.01, 0.16, '#d43a2a', 0.008, 0.045, 0, { cast: false });
    for (let i = 0; i < 5; i++) box(g, 0.01, 0.01, 0.01, '#f4f4ee', (i % 2 ? 0.01 : -0.01), 0.052, -0.06 + i * 0.03, { cast: false }); parent.add(g); return g; },
  kroket(parent) { const g = new THREE.Group(); box(g, 0.11, 0.035, 0.16, '#e8c89a', 0, 0, 0); box(g, 0.06, 0.055, 0.13, '#a0622a', 0, 0.045, 0); box(g, 0.03, 0.01, 0.03, '#f5c542', 0, 0.075, 0.02, { cast: false }); parent.add(g); return g; },
};
let snackTray = null;
function buildSnackTray(parent) {
  const g = new THREE.Group(); g.position.set(15.0, 0.78, 3.2); parent.add(g);
  const lunch = new THREE.Group(), borrel = new THREE.Group(); g.add(lunch, borrel);
  // lunch: broodjes kroket op een plank, pak melk
  box(lunch, 0.42, 0.02, 0.24, C.oak, 0.22, 0.01, -0.22);
  for (let i = 0; i < 3; i++) { const k = SNACKS.kroket(lunch); k.position.set(0.1 + i * 0.12, 0.04, -0.22); k.rotation.y = 0.2; }
  box(lunch, 0.08, 0.16, 0.08, '#f4f4f4', -0.3, 0.08, 0.2); box(lunch, 0.08, 0.05, 0.081, '#3f7fd8', -0.3, 0.1, 0.2, { cast: false });
  // borrel: patat, frikandellen, kroketten, bitterballen met mosterd
  for (let i = 0; i < 3; i++) { const p = SNACKS.patat(borrel); p.position.set(-0.32 + i * 0.12, 0.06, 0.25); }
  box(borrel, 0.3, 0.015, 0.24, '#f4f4ee', 0.25, 0.01, 0.2);
  for (let i = 0; i < 3; i++) { const f = SNACKS.frikandel(borrel); f.position.set(0.17 + i * 0.07, 0.02, 0.2); f.children[0].visible = false; }
  for (let i = 0; i < 2; i++) { const k = SNACKS.kroket(borrel); k.position.set(0.2 + i * 0.13, 0.03, -0.25); k.children[0].visible = false; }
  cyl(borrel, 0.12, 0.03, '#f4f4f4', -0.3, 0.015, -0.2, 12);
  for (let i = 0; i < 7; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(0.025, 6, 5), mat('#8a4a1f')); b.position.set(-0.3 + Math.sin(i * 2.4) * 0.06, 0.05, -0.2 + Math.cos(i * 2.4) * 0.06); borrel.add(b); }
  cyl(borrel, 0.03, 0.04, '#f5c542', -0.12, 0.03, -0.12, 8);
  snackTray = { g, lunch, borrel };
}
function updateSnackTray() {
  if (!snackTray) return;
  const s = snackTime();
  snackTray.lunch.visible = s === 'lunch'; snackTray.borrel.visible = s === 'borrel';
}
const SNACK_LINES = ['lekker!', 'mayo erbij?', 'nog een frikandel?', 'ietsje mosterd?', 'krokant!', 'smakelijk!', 'speciaal graag', 'heet!'];
ACTIVITIES.snack = (a) => {
  const stool = freeStool();
  if (!stool) return ACTIVITIES.desk(a);
  const kind = snackTime() === 'lunch' ? 'kroket' : pick(['patat', 'patat', 'frikandel', 'kroket']);
  a.runSteps([{ spot: stool, pose: 'eat', dur: rand(9, 14), busy: true, label: kind === 'patat' ? 'eet een patatje' : kind === 'frikandel' ? 'eet een frikandel speciaal' : 'eet een kroket',
    next: rand(2, 4),
    onStart: (ag) => { ag.dropItem(); ag.item = SNACKS[kind](ag.hand); ag.itemKind = 'snack'; ag.item.position.set(0, 0, 0.06); ag.item.rotation.x = -0.4; bump('snack', ag); },
    onEnd: (ag) => ag.dropItem(), onCancel: (ag) => ag.dropItem(),
    tick(ag, dt) { this.next -= dt; if (this.next <= 0) { if (!ag.say && Math.random() < 0.5) ag.sayLine(pick(SNACK_LINES), 2); this.next = rand(3, 5); } },
  }], snackTime() === 'lunch' ? 'haalt een broodje kroket' : 'gaat naar de snacks');
};
ACTIVITIES.pingpong = (a) => {
  const b = findPartner(a);
  if (!b || pongGame || !isFree('pong')) return ACTIVITIES.desk(a);
  startPong(a, b);
};

// ---------- meldingen als iemand zijn hand opsteekt ----------
let notifyOn = localStorage.getItem('pk3d-notify') === 'on';
const prevSeen = new Map(); // id -> { state, since, pr }
function onSessionsSynced(list, isFirst) {
  for (const s of list) {
    const prev = prevSeen.get(s.id), a = agents.get(s.id);
    if (prev && !isFirst && a) {
      if (prev.state !== 'waiting' && s.state === 'waiting' && notifyOn && 'Notification' in window && Notification.permission === 'granted') {
        const n = new Notification(`${shortName(s.name)} wacht op je`, { body: s.detail, tag: 'pk-' + s.id });
        n.onclick = () => { window.focus(); focusSession(s); n.close(); };
      }
      if (prev.pr && prev.pr !== 'MERGED' && s.pr?.state === 'MERGED') { a.celebrate('gemerged! 🎉'); addXp(a, 50); orderPizza(a); }
      else if (prev.state === 'working' && s.state === 'coffee' && Date.now() - prev.since > 10 * 60 * 1000) { a.celebrate('klaar! 🎉'); addXp(a, 20); }
      if (prev.state !== 'waiting' && s.state === 'waiting') tvEvent(a.root.position);
      if (!prev.stuck && s.stuck) tvEvent(a.root.position);
    }
    prevSeen.set(s.id, { state: s.state, since: s.state === prev?.state ? prev.since : (s.since || Date.now()), pr: s.pr?.state || null, stuck: !!s.stuck });
  }
}
const notifyActive = () => notifyOn && 'Notification' in window && Notification.permission === 'granted';
// aan- of uitzetten vanuit het instellingenmenu; geeft terug of ze nu aan staan
async function setNotify(want) {
  if (!('Notification' in window)) { toast('Deze browser kan geen meldingen tonen.', true); return false; }
  if (want) {
    const p = Notification.permission === 'granted' ? 'granted' : await Notification.requestPermission();
    notifyOn = p === 'granted';
    toast(notifyOn ? 'Meldingen staan aan: je krijgt er een als een agent op je wacht.' : 'Meldingen zijn geblokkeerd. Zet ze aan in de instellingen van je browser.', !notifyOn);
  } else { notifyOn = false; toast('Meldingen staan uit.'); }
  localStorage.setItem('pk3d-notify', notifyOn ? 'on' : 'off');
  return notifyActive();
}

function buildExtrasEnv(parent) {
  buildPong(parent);
  buildPool(parent);
  buildDarts(parent);
  buildAquarium(parent);
  buildCommitTree(parent);
  buildDrill(parent);
  tree = buildTree(parent); xmasGroup = tree.g; xmasGroup.visible = xmasOn;
  buildSnackTray(parent); updateSnackTray();
  buildAwards(parent);
  buildExtrasEnv2(parent);
}
function updateExtras(dt, t) {
  updatePong(dt);
  updatePool(dt);
  updateDarts(dt);
  updateFun(dt, t);
  updateInterns(dt, t);
  updateCatWalk(dt, t);
  updateExtras2(dt, t);
  if (tree && xmasOn) for (const b of tree.balls) b.m.material.color.copy(b.base).multiplyScalar(0.45 + 0.55 * Math.max(0, Math.sin(t * 2 + b.ph)));
}
setInterval(updateSnackTray, 30000);
// sneeuw in het raam beweegt
setInterval(() => { if (xmasOn && windowTex && !reduceMotion) { drawWindow(windowTex.ctx, windowTex.cv.width, windowTex.cv.height); windowTex.tex.needsUpdate = true; for (const c of windowTex.clones || []) c.needsUpdate = true; } }, 250);

// =====================================================================
// Extra's deel 2: tokenvenster, vastlopers, PR openen, git-bakje, wachtrij, dagrapport, kapstok,
// tv-modus, echte praatjes, schoonmaakrobot, fietsen, feestdagen, levels, planten, koffie-dobbelen, foto.
// =====================================================================

// ---------- tokenvenster (sessiemeter tussen de ramen, boven de klok) ----------
let tokenTex = null;
function windowInfo() {
  const w = dayData?.window;
  if (!w) return null;
  let peak = Number(localStorage.getItem('pk3d-peak') || 0);
  if (w.peak > peak) { peak = w.peak; localStorage.setItem('pk3d-peak', String(peak)); }
  const frac = peak ? w.weighted / peak : null;
  return { ...w, peak, frac };
}
// Echte limieten (uit de statusregel) als die er zijn; anders de schatting uit de transcripts.
function realLimits() {
  const l = dayData?.limits;
  return l && (l.five_hour || l.seven_day) ? l : null;
}
const limitColor = (p) => (p < 60 ? '#5fd35f' : p < 85 ? '#f0b03c' : '#ff4d4d');
const fmtReset = (s, withDay) => new Date(s * 1000).toLocaleString('nl-NL', withDay ? { weekday: 'short', hour: '2-digit', minute: '2-digit' } : { hour: '2-digit', minute: '2-digit' });
function drawTokenMeter() {
  if (!tokenTex) return;
  const { ctx, cv, tex } = tokenTex, W = cv.width, H = cv.height, w = windowInfo();
  ctx.fillStyle = '#0d0b1a'; ctx.fillRect(0, 0, W, H);
  ctx.save(); ctx.translate(0, Math.round((H - 80) / 2)); // de inhoud is 80 hoog, verticaal in het midden
  const real = realLimits();
  if (real) { // twee balken: 5 uur en week
    ctx.textBaseline = 'middle';
    const rows = [['5 uur', real.five_hour, false], ['week', real.seven_day, true]];
    rows.forEach(([label, win, withDay], i) => {
      const y = 8 + i * 36, bx = 96, bw = W - bx - 14;
      ctx.fillStyle = '#e8c25a'; ctx.font = 'bold 18px Consolas, monospace'; ctx.textAlign = 'left'; ctx.fillText(label, 14, y + 14);
      ctx.fillStyle = '#2a2546'; ctx.fillRect(bx, y + 3, bw, 22);
      const p = win ? win.used_percentage : 0;
      for (let x = 0; x < bw * Math.min(1, p / 100); x += 8) { ctx.fillStyle = limitColor(p); ctx.fillRect(bx + x, y + 5, 6, 18); }
      ctx.textAlign = 'right'; ctx.fillStyle = '#f4ecd8'; ctx.font = 'bold 15px Consolas, monospace';
      ctx.fillText(win ? `${Math.round(p)}%${win.resets_at ? ` · reset ${fmtReset(win.resets_at, withDay)}` : ''}` : 'nog niets gebruikt', W - 20, y + 14);
    });
    ctx.textAlign = 'left'; ctx.restore(); tex.needsUpdate = true;
    return;
  }
  ctx.fillStyle = '#e8c25a'; ctx.font = 'bold 20px Consolas, monospace'; ctx.textBaseline = 'middle';
  ctx.fillText('5-uursvenster', 14, 22);
  const bx = 14, by = 44, bw = W - 28, bh = 22;
  ctx.fillStyle = '#2a2546'; ctx.fillRect(bx, by, bw, bh);
  if (!w || !w.start) {
    ctx.fillStyle = '#8f8670'; ctx.font = '16px Consolas, monospace'; ctx.fillText('geen actief venster', bx + 8, by + bh / 2);
  } else {
    const f = w.frac != null ? Math.min(1, w.frac) : Math.min(1, w.weighted / 5e6);
    const col = f < 0.6 ? '#5fd35f' : f < 0.9 ? '#f0b03c' : '#ff4d4d';
    for (let x = 0; x < bw * f; x += 8) { ctx.fillStyle = col; ctx.fillRect(bx + x, by + 2, 6, bh - 4); }
    ctx.textAlign = 'right'; ctx.fillStyle = '#f4ecd8'; ctx.font = '16px Consolas, monospace';
    const pct = w.frac != null ? (w.frac >= 1.5 ? `${w.frac.toFixed(1).replace('.', ',')}× je drukste` : `${Math.round(w.frac * 100)}% van je drukste`) : `${fmtTokens(w.weighted)} tokens`;
    ctx.fillText(`${pct} · reset ${new Date(w.resetAt).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' })}`, W - 14, 22);
    ctx.textAlign = 'left';
  }
  ctx.restore();
  tex.needsUpdate = true;
}
function buildTokenMeter(parent) { // tussen de ramen, boven de klok
  const it = WALL_ITEMS.tokens, c = it.center;
  box(parent, it.w + 0.06, it.h + 0.06, 0.05, '#3a3a48', c.x, c.y, 0.03, { cast: false });
  tokenTex = canvasTexture(512, Math.round(512 * it.h / it.w), () => {}, true);
  const m = plane(parent, it.w, it.h, new THREE.MeshBasicMaterial({ map: tokenTex.tex }), c.x, c.y, c.z);
  m.userData.pick = { kind: 'tokens' }; wallPickables.push(m);
  drawTokenMeter();
}
function updateTokenPanel() {
  const w = windowInfo(), el = document.getElementById('token-body');
  if (!el) return;
  const hm = (t) => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const real = realLimits();
  if (real) {
    const row = (label, win, withDay) => {
      const p = win ? Math.round(win.used_percentage) : 0;
      const left = win?.resets_at ? Math.max(0, win.resets_at * 1000 - Date.now()) : 0;
      return `<div class="lim"><div class="lim-top"><b>${label}</b><span>${win ? `${p}% gebruikt` : 'nog niets gebruikt'}</span></div>
        <div class="lim-bar"><i style="width:${Math.min(100, p)}%;background:${limitColor(p)}"></i></div>
        <p class="refresh">${win?.resets_at ? `Reset ${fmtReset(win.resets_at, withDay)}, over ${ago(left)}.` : ''}</p></div>`;
    };
    el.innerHTML = `<div class="big">${Math.round(real.five_hour?.used_percentage || 0)}%</div>
      <p class="date">van je 5-uurslimiet gebruikt</p>
      ${row('Sessielimiet (5 uur)', real.five_hour, false)}
      ${row('Weeklimiet (7 dagen)', real.seven_day, true)}
      <p class="refresh">Rechtstreeks van Claude Code, via je statusregel. Bijgewerkt om ${hm(real.at)}: dat gebeurt na elk antwoord in een sessie.</p>
      ${w?.start ? `<p class="refresh">Ter vergelijking, in de transcripts van dit venster: ${fmtTokens(w.output)} tokens geschreven, ${fmtTokens(w.input + w.cacheWrite)} nieuw gelezen.</p>` : ''}`;
    return;
  }
  if (!w || !w.start) { el.innerHTML = '<p>Er is nu geen actief 5-uursvenster: de laatste 5 uur is er niets gebruikt.</p>'; return; }
  const left = Math.max(0, w.resetAt - Date.now());
  el.innerHTML = `
    <div class="big">${fmtTokens(w.weighted)}</div>
    <p class="date">tokens in dit venster (nieuw gelezen + geschreven)</p>
    <p class="refresh">Begonnen om ${hm(w.start)}, reset om ${hm(w.resetAt)} (nog ${ago(left)}).</p>
    <div class="cp-row"><i style="background:var(--green)"></i><b>${fmtTokens(w.output)} geschreven</b><span>${w.answers} antwoorden</span></div>
    <div class="cp-row"><i style="background:var(--amber)"></i><b>${fmtTokens(w.input + w.cacheWrite)} nieuw gelezen</b><span>${fmtTokens(w.cacheWrite)} daarvan nieuw in de cache</span></div>
    <div class="cp-row"><i style="background:#7fc8ff"></i><b>${fmtTokens(w.cacheRead)} uit de cache</b><span>telt niet mee in de meter: cache-lezen is goedkoop</span></div>
    <p class="refresh">${w.peak ? `Je drukste afgeronde venster had ${fmtTokens(w.peak)}. Nu zit je op ${Math.round((w.frac || 0) * 100)}% daarvan.` : 'Er is nog geen afgerond venster om mee te vergelijken.'}
    Dit is een schatting. Je echte limiet verschijnt hier zodra de statusregel van het kantoor aanstaat.</p>`;
}

// ---------- wachtrij-nummers en vastlopers ----------
let waitRank = new Map();
function computeWaitRanks() {
  const waiting = [...agents.values()].filter((a) => a.state === 'waiting' && !a.leaving).sort((a, b) => (a.session.since || 0) - (b.session.since || 0));
  waitRank = new Map(waiting.length > 1 ? waiting.map((a, i) => [a.id, i + 1]) : []);
}
const isStuck = (a) => on('stuck') && !!a.session?.stuck && a.state === 'working' && a.mode === 'desk' && a.sub === 'work';

// ---------- PR openen: één PR direct, meer PR's als lijst met CI, labels en reviews ----------
// de PR van het lampje eerst, dan die met onbeantwoorde opmerkingen, dan de rest (nieuwste eerst)
const prsOf = (a) => { const s = a?.session, list = s?.prs?.length ? s.prs : s?.pr ? [s.pr] : []; return list.map((p, i) => [p, i]).sort(([p, i], [q, j]) => (i === 0 ? -1 : j === 0 ? 1 : (q.unhandled?.count ? 1 : 0) - (p.unhandled?.count ? 1 : 0) || i - j)).map(([p]) => p); };
function openPr(a) {
  const list = prsOf(a);
  if (!list.length) return toast('Deze sessie heeft geen pull request.', true);
  openPrPanel(a);
}
const prPanelEl = document.getElementById('pr-panel');
let prPanelFor = null;
function openPrPanel(a) {
  prPanelFor = a.id;
  renderPrPanel();
  prPanelEl.hidden = false; prPanelEl.scrollTop = 0;
  prPanelEl.querySelector('.pr-close').focus({ preventScroll: true });
}
function closePrPanel() {
  if (prPanelEl.hidden) return false;
  prPanelEl.hidden = true; prPanelFor = null;
  return true;
}
prPanelEl.querySelector('.pr-close').addEventListener('click', () => { const board = prPanelFor === 'board'; closePrPanel(); if (board) exitFocus(); });
// leesbare tekstkleur op een GitHub-labelkleur
const labelInk = (hex) => { const n = parseInt(hex || '888888', 16); return ((n >> 16) * 0.299 + ((n >> 8) & 255) * 0.587 + (n & 255) * 0.114) > 150 ? '#1b1b2b' : '#ffffff'; };
const elx = (tag, cls, text) => { const e = document.createElement(tag); if (cls) e.className = cls; if (text != null) e.textContent = text; return e; };
function ciText(c) {
  if (!c?.total) return 'geen checks';
  const parts = [];
  if (c.passed) parts.push(`${c.passed} groen`);
  if (c.failed) parts.push(`${c.failed} rood${c.failedNames?.length ? ` (${c.failedNames.slice(0, 4).join(', ')}${c.failedNames.length > 4 ? ', …' : ''})` : ''}`);
  if (c.pending) parts.push(`${c.pending} lopen nog`);
  const other = c.total - (c.passed || 0) - (c.failed || 0) - (c.pending || 0);
  if (other > 0) parts.push(`${other} overig`);
  return parts.join(', ');
}
function reviewText(pr) {
  const out = [];
  if (pr.approvals?.length) out.push(['ok', `✔ goedgekeurd door ${pr.approvals.join(', ')}`]);
  if (pr.changesRequested?.length) out.push(['bad', `✖ wijzigingen gevraagd door ${pr.changesRequested.join(', ')}`]);
  if (!out.length && pr.unhandled?.count && on('prComments')) return out; // de onbeantwoorde opmerkingen staan er al onder
  if (!out.length && pr.commented?.length) out.push(['', `💬 opmerkingen van ${pr.commented.join(', ')}`]);
  if (!out.length) out.push(['', pr.state !== 'OPEN' ? 'geen reviews' : pr.review === 'REVIEW_REQUIRED' ? 'wacht op een review' : 'nog geen review']);
  return out;
}
function renderPrPanel() {
  if (prPanelFor === 'board') return renderBoardPanel();
  const a = prPanelFor && agents.get(prPanelFor);
  if (!a || a.leaving) return closePrPanel();
  const list = prsOf(a);
  prPanelEl.querySelector('.pr-who').textContent = `${list.length} pull request${list.length === 1 ? '' : 's'} van ${shortName(a.session.name)}`;
  const box = prPanelEl.querySelector('.pr-list');
  box.textContent = '';
  for (const pr of list) box.append(prRow(pr));
}
function prRow(pr) {
  {
    const row = elx('a', 'pr-row'); row.href = pr.url; row.target = '_blank'; row.rel = 'noopener';
    row.title = `Open ${pr.repo || ''} #${pr.number} op GitHub`;
    const dot = elx('i'); dot.style.background = prColor(pr, 0) || '#555566';
    const head = elx('span', 'pr-head');
    head.append(dot, elx('b', null, `${pr.repo ? pr.repo + ' ' : ''}#${pr.number}`), elx('span', 'pr-state', prText(pr)));
    row.append(head, elx('span', 'pr-title', pr.title || ''));
    if (pr.state === 'OPEN') row.append(elx('span', 'pr-ci' + (pr.checks?.failed ? ' bad' : ''), `CI: ${ciText(pr.checks)}`));
    if (pr.labels?.length) {
      const labels = elx('span', 'pr-labels');
      for (const l of pr.labels) { const e = elx('em', null, l.name); e.style.background = '#' + (l.color || '888888'); e.style.color = labelInk(l.color); labels.append(e); }
      row.append(labels);
    }
    for (const [cls, t] of reviewText(pr)) row.append(elx('span', 'pr-rev ' + cls, t));
    if (pr.unhandled?.count && on('prComments')) {
      const n = pr.unhandled.count;
      row.append(elx('span', 'pr-unh', `! ${n} onbeantwoorde opmerking${n === 1 ? '' : 'en'}`));
      for (const c of pr.unhandled.items.slice(0, 3)) row.append(elx('span', 'pr-unh-item', `${c.who}${c.path ? ` · ${c.path.split('/').pop()}` : ''}: ${c.text || '(geen tekst)'}`));
    }
    return row;
  }
}

// ---------- PR-bord: al je open PR's als plakbriefjes, ook zonder sessie (linkermuur, links van het whiteboard) ----------
// Vier kolommen: concept, wacht (op CI of een review), actie nodig (CI rood, wijzigingen gevraagd, conflict, onbeantwoorde
// opmerkingen) en klaar (goedgekeurd, checks groen). Punaise = shirtkleur van de sessie die eraan werkt, grijs = geen sessie.
// Een oud briefje krult om en vergeelt. Gemerged: het briefje vliegt naar het aquarium; gesloten: het valt op de grond.
const PRB = WALL_ITEMS.prBoard, PRB_W = 2048, PRB_H = Math.round(2048 * PRB.h / PRB.w);
const PRB_COLS = [['draft', 'Concept', '#5a6190'], ['wait', 'Wacht', '#5a6190'], ['act', 'Actie nodig', '#c0282d'], ['ready', 'Klaar', '#256b33']];
const NOTE_COLORS = ['#fff176', '#ffb3c7', '#a7e3ff', '#b9f6a8', '#ffd59e', '#d7c2ff', '#9ef0e0', '#ffc8a8'];
let prBoard = null, corkCv = null, prBoardSyncedAt = 0;
const prBoardSeen = new Map(); // url -> kolom, voor de meldingen
const prNotePos = new Map();   // url -> waar het briefje hing (canvaspixels) en zijn kleur, voor het wegvliegen
const goneHandled = new Set();
const flyingNotes = [];
const DEMO_FLY = qs.has('prfly'), demoT0 = performance.now(); // ?demo&prfly: na 8 s wordt de eerste PR gemerged
function demoOpenPrs() {
  const now = Date.now(), green = { total: 3, passed: 3, failed: 0, pending: 0, failedNames: [] };
  const mk = (repo, number, title, age, o = {}) => ({ number, title, repo, url: `https://github.com/demo/${repo}/pull/${number}`, state: 'OPEN', draft: false, review: null, base: 'main',
    createdAt: new Date(now - age * 864e5).toISOString(), labels: [], approvals: [], changesRequested: [], commented: [], checks: green, ...o });
  const list = [
    mk('infrastructure', 51, 'Backups naar een tweede regio', 9, { review: 'APPROVED', approvals: ['collega'] }),
    mk('dashboard', 1071, 'Nieuwe grafiek voor bezoekers per bron', 0.2, { checks: { total: 3, passed: 1, failed: 0, pending: 2, failedNames: [] } }),
    mk('api', 4726, 'Fout 403 bij export van rapporten', 1.5, { checks: { total: 4, passed: 3, failed: 1, pending: 0, failedNames: ['tests'] } }),
    mk('crm', 14, 'Phase 5d: platformgebruik en telefonie', 0.1, { unhandled: { count: 2, items: [{ who: 'coderabbitai', path: 'src/sync.ts', text: '[Major] Ontbrekende foutafhandeling' }] } }),
    mk('crm', 13, 'Phase 5c: Gmail-tracking', 2.2), mk('crm', 12, 'Phase 5b: Klaviyo en nieuwsbrieven', 2.3), mk('crm', 11, 'Phase 5a: contactmomenten', 2.4),
    mk('crm', 10, 'Phase 4: offertes en facturen', 3.1), mk('crm', 9, 'Phase 3: deals en pijplijn', 3.2), mk('crm', 8, 'Phase 2: bedrijven en contactpersonen', 4),
    mk('api', 4013, 'Oude exportroute opruimen', 40, { conflict: true }),
    mk('asterisk-config', 185, 'Nieuwe wachtrij voor support', 4, { review: 'APPROVED', approvals: ['collega'] }),
    mk('dashboard', 1080, 'Dark mode voor de instellingen', 0.5, { draft: true, checks: { total: 0, passed: 0, failed: 0, pending: 0, failedNames: [] } }),
    mk('api', 4730, 'Snellere export met streaming', 3.5, { review: 'CHANGES_REQUESTED', changesRequested: ['collega'] }),
  ];
  return DEMO_FLY && performance.now() - demoT0 > 8000 ? list.slice(1) : list;
}
const openPrList = () => (DEMO ? demoOpenPrs() : dayData?.openPrs ? dayData.openPrs.list : null);
const openPrGone = () => (DEMO ? (DEMO_FLY && performance.now() - demoT0 > 9000 ? [{ url: 'https://github.com/demo/infrastructure/pull/51', state: 'MERGED' }] : []) : dayData?.openPrs?.gone || []);

const prApproved = (pr) => pr.review === 'APPROVED' || (!pr.review && pr.approvals?.length > 0 && !pr.changesRequested?.length);
function prColumn(pr) {
  if (pr.draft) return 'draft';
  if (pr.conflict || pr.checks?.failed || pr.review === 'CHANGES_REQUESTED' || pr.mergeState === 'BEHIND' || (on('prComments') && pr.unhandled?.count)) return 'act';
  if (pr.checks?.pending || !prApproved(pr)) return rabbitReady(pr) ? 'act' : 'wait';
  return 'ready';
}
function prReason(pr) {
  if (pr.draft) return pr.checks?.failed ? 'concept, CI rood' : 'concept';
  if (pr.conflict) return `conflict met ${pr.base || 'de basis'}`;
  if (pr.checks?.failed) return `${pr.checks.failed} check${pr.checks.failed > 1 ? 's' : ''} rood`;
  if (pr.review === 'CHANGES_REQUESTED') return 'wijzigingen gevraagd';
  if (on('prComments') && pr.unhandled?.count) { const n = pr.unhandled.count; return `${n} opmerking${n === 1 ? '' : 'en'} open`; }
  if (pr.mergeState === 'BEHIND') return `loopt achter op ${pr.base || 'de basis'}`;
  const rabbit = (pr.checks?.pending || !prApproved(pr)) && rabbitReason(pr);
  if (rabbit) return rabbit;
  if (pr.checks?.pending) return 'checks lopen nog';
  if (prApproved(pr)) return `goedgekeurd${pr.approvals?.length ? ` door ${pr.approvals.join(', ')}` : ''}`;
  return pr.review === 'REVIEW_REQUIRED' ? 'wacht op een review' : 'nog geen review';
}
function prReasonShort(pr) { // voor de kleine briefjes als een kolom vol zit
  if (pr.draft) return 'concept';
  if (pr.conflict) return 'conflict';
  if (pr.checks?.failed) return 'CI rood';
  if (pr.review === 'CHANGES_REQUESTED') return 'wijzigen';
  if (on('prComments') && pr.unhandled?.count) return `${pr.unhandled.count} opmerk.`;
  if (pr.mergeState === 'BEHIND') return 'bijwerken';
  if ((pr.checks?.pending || !prApproved(pr)) && rabbitReason(pr)) return rabbitReady(pr) ? 'review vrij' : rabbitOf(pr).waits || rabbitOf(pr).queued ? 'op limiet' : 'in review';
  if (pr.checks?.pending) return 'CI loopt';
  if (prApproved(pr)) return 'goedgekeurd';
  return 'geen review';
}
function prColumns(list) {
  const cols = Object.fromEntries(PRB_COLS.map(([k]) => [k, []]));
  for (const pr of list) cols[prColumn(pr)].push(pr);
  for (const k in cols) cols[k].sort((a, b) => String(a.createdAt).localeCompare(String(b.createdAt))); // oudste bovenaan: die vergeet je
  return cols;
}
const prAgent = (url) => [...agents.values()].find((a) => !a.leaving && (a.session?.pr?.url === url || (a.session?.prs || []).some((p) => p.url === url)));
const prAgeDays = (pr) => (pr.createdAt ? Math.max(0, (Date.now() - Date.parse(pr.createdAt)) / 864e5) : 0);
const ageText = (d) => (d < 1 ? 'vandaag' : d < 2 ? '1 dag' : `${Math.floor(d)} dagen`);
function mixHex(a, b, f) {
  const p = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)), x = p(a), y = p(b);
  return '#' + x.map((v, i) => Math.round(v + (y[i] - v) * f).toString(16).padStart(2, '0')).join('');
}
// briefjeskleur per repo; heeft de repo een eigen shirtkleur, dan een lichte versie daarvan
const noteColor = (repo) => { const own = repoSetting(repo).shirt; return own ? mixHex(own, '#ffffff', 0.5) : NOTE_COLORS[hash(repo || '?') % NOTE_COLORS.length]; };
function prFit(ctx, t, max) { let s = String(t); if (ctx.measureText(s).width <= max) return s; while (s.length > 1 && ctx.measureText(s + '…').width > max) s = s.slice(0, -1); return s.trimEnd() + '…'; }
function wrapText(ctx, text, maxW, maxLines) {
  if (maxLines < 1) return [];
  const words = String(text || '').split(/\s+/).filter(Boolean), lines = [];
  let cur = '', cut = false;
  for (const w of words) {
    const next = cur ? `${cur} ${w}` : w;
    if (!cur || ctx.measureText(next).width <= maxW) { cur = next; continue; }
    if (lines.length === maxLines - 1) { cut = true; break; }
    lines.push(cur); cur = w;
  }
  if (cur) lines.push(cur);
  return lines.map((l, i) => (cut && i === lines.length - 1 ? prFit(ctx, l + ' …', maxW).replace(/ …$/, '…') : prFit(ctx, l, maxW)));
}

function buildPrBoard(parent) {
  const g = new THREE.Group(); parent.add(g);
  const c = PRB.center;
  const frame = box(g, 0.05, PRB.h + 0.1, PRB.w + 0.1, '#5a3a22', 0.03, c.y, c.z, { cast: false });
  const tex = canvasTexture(PRB_W, PRB_H, () => {}, true);
  const mesh = plane(g, PRB.w, PRB.h, new THREE.MeshBasicMaterial({ map: tex.tex }), c.x, c.y, c.z, 0, Math.PI / 2);
  mesh.userData.pick = frame.userData.pick = { kind: 'prBoard' };
  mesh.userData.pickUv = true; // op het bord zelf weten we welk briefje
  wallPickables.push(mesh, frame);
  prBoard = { g, tex, notes: [] };
  buildRabbit(g);
  drawPrBoard();
}
function corkBackground() {
  if (corkCv) return corkCv;
  corkCv = document.createElement('canvas'); corkCv.width = PRB_W; corkCv.height = PRB_H;
  const c = corkCv.getContext('2d');
  c.fillStyle = '#b98a55'; c.fillRect(0, 0, PRB_W, PRB_H);
  let seed = 7; const r = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
  for (let i = 0; i < 9000; i++) { c.fillStyle = r() < 0.5 ? '#a67a48' : '#c99a62'; const s = 3 + Math.floor(r() * 5); c.fillRect(Math.floor(r() * PRB_W), Math.floor(r() * PRB_H), s, s); }
  return corkCv;
}
function paper(ctx, x, y, w, h, color = '#f7f3e6') { ctx.fillStyle = '#0000004d'; ctx.fillRect(x + 5, y + 7, w, h); ctx.fillStyle = color; ctx.fillRect(x, y, w, h); }
function drawPrBoard() {
  if (!prBoard) return;
  const { ctx, tex } = prBoard.tex, W = PRB_W, H = PRB_H, list = openPrList();
  ctx.drawImage(corkBackground(), 0, 0);
  ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'left';
  prBoard.notes = [];
  paper(ctx, 36, 22, 640, 84);
  ctx.fillStyle = '#2f3a8f'; ctx.font = `bold 54px ${MARKER}`; ctx.fillText('Open pull requests', 58, 82);
  if (!list) {
    const old = !DEMO && dayData && !('openPrs' in dayData); // de server draait nog een versie zonder PR-bord
    paper(ctx, W / 2 - 520, H / 2 - 90, 1040, old ? 170 : 120);
    ctx.fillStyle = '#3a2a1a'; ctx.font = `bold 44px ${MARKER}`; ctx.textAlign = 'center';
    ctx.fillText(old ? 'Herstart de server voor het PR-bord' : "PR's ophalen…", W / 2, H / 2 - 10);
    if (old) { ctx.font = `32px ${MARKER}`; ctx.fillText('stop.cmd en dan start.vbs', W / 2, H / 2 + 50); }
    ctx.textAlign = 'left';
    tex.needsUpdate = true; return;
  }
  const cols = prColumns(list);
  const sum = `${list.length} open · ${cols.act.length} actie nodig · ${cols.ready.length} klaar`;
  ctx.font = `34px ${MARKER}`;
  const sw = ctx.measureText(sum).width + 48;
  paper(ctx, W - 36 - sw, 34, sw, 62);
  ctx.fillStyle = cols.act.length ? '#c0282d' : '#22223a'; ctx.fillText(sum, W - 36 - sw + 24, 78);
  drawRabbitStrip(ctx, 700, W - 60 - sw);
  const colW = (W - 72 - 3 * 28) / 4, top = 206, avail = H - 26 - top, gap = 14;
  PRB_COLS.forEach(([key, label, ink], ci) => {
    const x = 36 + ci * (colW + 28), items = cols[key];
    // kolomkop op een stuk plakband
    ctx.save(); ctx.translate(x + colW / 2, 160); ctx.rotate((ci % 2 ? 1 : -1) * 0.01);
    ctx.fillStyle = '#efe6c8ee'; ctx.fillRect(-colW / 2, -30, colW, 60);
    ctx.fillStyle = ink; ctx.font = `bold 38px ${MARKER}`; ctx.fillText(label, -colW / 2 + 18, 13);
    ctx.textAlign = 'right'; ctx.font = `34px ${MARKER}`; ctx.fillText(String(items.length), colW / 2 - 18, 12); ctx.textAlign = 'left';
    ctx.restore();
    const two = items.length > 5, perRow = two ? 2 : 1, cap = two ? 18 : 5;
    const shown = items.length > cap ? items.slice(0, cap - 1) : items, extra = items.length - shown.length;
    const rows = Math.max(1, Math.ceil((shown.length + (extra ? 1 : 0)) / perRow));
    const nw = two ? (colW - gap) / 2 : colW, nh = Math.min(two ? 170 : 196, (avail - (rows - 1) * gap) / rows);
    const at = (i) => [x + (i % perRow) * (nw + gap), top + Math.floor(i / perRow) * (nh + gap)];
    shown.forEach((pr, i) => {
      const [nx, ny] = at(i);
      drawNote(ctx, pr, key, nx, ny, nw, nh);
      prBoard.notes.push({ pr, x: nx, y: ny, w: nw, h: nh });
      prNotePos.set(pr.url, { x: nx + nw / 2, y: ny + nh / 2, color: noteColor(pr.repo) });
    });
    if (extra) {
      const [nx, ny] = at(shown.length);
      paper(ctx, nx, ny, nw, nh);
      ctx.fillStyle = '#4a5070'; ctx.font = `bold 30px ${MARKER}`; ctx.textAlign = 'center';
      ctx.fillText(`+${extra} meer`, nx + nw / 2, ny + nh / 2 + 10); ctx.textAlign = 'left';
    }
  });
  if (!list.length) {
    paper(ctx, W / 2 - 360, H / 2 - 70, 720, 120, '#b9f6a8');
    ctx.fillStyle = '#22223a'; ctx.font = `bold 44px ${MARKER}`; ctx.textAlign = 'center'; ctx.fillText("Geen open PR's. Lekker bezig!", W / 2, H / 2 + 6); ctx.textAlign = 'left';
  }
  tex.needsUpdate = true;
}
function drawNote(ctx, pr, col, x, y, w, h) {
  const a = prAgent(pr.url), age = prAgeDays(pr), small = w < 300;
  const fs = small ? [26, 23, 21] : [34, 28, 25], pad = small ? 12 : 18;
  const bad = pr.checks?.failed || pr.conflict, stripe = bad ? (small ? 8 : 10) : 0;
  const unh = on('prComments') && pr.unhandled?.count;
  ctx.save();
  ctx.translate(x + w / 2, y + h / 2); ctx.rotate(((hash(pr.url) % 9) - 4) * 0.004); ctx.translate(-w / 2, -h / 2);
  const curl = age > 3 ? Math.min(small ? 30 : 46, 14 + age * 2) : 0;
  const shape = () => { ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(w, 0); ctx.lineTo(w, h - curl); ctx.lineTo(w - curl, h); ctx.lineTo(0, h); ctx.closePath(); };
  ctx.save(); ctx.translate(5, 7); shape(); ctx.fillStyle = '#0000004d'; ctx.fill(); ctx.restore();
  shape(); ctx.fillStyle = noteColor(pr.repo); ctx.fill();
  if (age > 7) { shape(); ctx.fillStyle = `rgba(150,110,40,${Math.min(0.3, 0.1 + (age - 7) * 0.01)})`; ctx.fill(); } // vergeeld
  if (curl) { ctx.fillStyle = '#00000030'; ctx.beginPath(); ctx.moveTo(w, h - curl); ctx.lineTo(w - curl, h - curl); ctx.lineTo(w - curl, h); ctx.closePath(); ctx.fill(); }
  if (stripe) { ctx.fillStyle = '#e03a3a'; ctx.fillRect(0, 0, stripe, h); }
  // punaise: de shirtkleur van de sessie die eraan werkt; grijs = geen sessie bezig
  const pr0 = small ? 9 : 12;
  ctx.fillStyle = '#00000059'; ctx.beginPath(); ctx.arc(w / 2 + 3, 13, pr0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = a ? (a.shirtCol || a.look?.shirt || '#d84f6a') : '#9a9aa6'; ctx.beginPath(); ctx.arc(w / 2, 10, pr0, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#ffffff99'; ctx.beginPath(); ctx.arc(w / 2 - pr0 * 0.35, 10 - pr0 * 0.35, pr0 * 0.35, 0, Math.PI * 2); ctx.fill();
  // kop: repo #nummer (de leeftijd staat rechtsonder)
  const left = pad + stripe;
  let ty = pad + fs[0] + (small ? 6 : 10);
  ctx.fillStyle = '#22223a'; ctx.font = `bold ${fs[0]}px ${MARKER}`;
  ctx.fillText(prFit(ctx, `${pr.repo} #${pr.number}`, w - left - pad - (unh ? 14 : 0)), left, ty);
  // titel, zoveel regels als er passen
  ctx.font = `${fs[1]}px ${MARKER}`; ctx.fillStyle = '#2a2a40';
  const lineH = Math.round(fs[1] * 1.3), bottom = h - pad - fs[2] - 6;
  for (const line of wrapText(ctx, pr.title, w - left - pad, Math.floor((bottom - ty) / lineH))) { ty += lineH; ctx.fillText(line, left, ty); }
  // onderaan: waarom hij in deze kolom staat (en welke sessie eraan werkt), rechts hoe lang hij al open staat
  const ageT = small ? (age < 1 ? 'nieuw' : `${Math.floor(age)} d`) : ageText(age), right = w - pad - curl * 0.75;
  ctx.textAlign = 'right'; ctx.font = `${fs[2]}px ${MARKER}`; ctx.fillStyle = age > 7 ? '#8a3a1a' : '#5a5a70'; ctx.fillText(ageT, right, h - pad); ctx.textAlign = 'left';
  const ageW = ctx.measureText(ageT).width;
  ctx.font = `bold ${fs[2]}px ${MARKER}`; ctx.fillStyle = col === 'act' ? '#b8202a' : col === 'ready' ? '#256b33' : '#4a5070';
  ctx.fillText(prFit(ctx, small ? prReasonShort(pr) : prReason(pr) + (a ? ` · ${shortName(a.session.name)}` : ''), right - ageW - 12 - left), left, h - pad);
  if (unh) { // geel uitroepteken, zoals boven het PR-lampje
    const r = small ? 15 : 18;
    ctx.fillStyle = '#00000059'; ctx.beginPath(); ctx.arc(w - 4 + 3, 4 + 3, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#f0b03c'; ctx.beginPath(); ctx.arc(w - 4, 4, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#1b1b2b'; ctx.font = `bold ${r + 8}px Consolas, monospace`; ctx.textAlign = 'center'; ctx.fillText('!', w - 4, 4 + r * 0.5); ctx.textAlign = 'left';
  }
  ctx.restore();
}
// welk briefje zit op deze plek van het bord (uv van de raycaster)
function prNoteAt(uv) {
  if (!uv || !prBoard) return null;
  const x = uv.x * PRB_W, y = (1 - uv.y) * PRB_H;
  return prBoard.notes.find((n) => x >= n.x && x <= n.x + n.w && y >= n.y && y <= n.y + n.h) || null;
}
// nieuwe stand van de server: meldingen bij een kolomwissel, wegvliegen bij merge of sluiten, opnieuw tekenen
function syncPrBoard() {
  const list = openPrList();
  if (list) {
    if (!prBoardSyncedAt) prBoardSyncedAt = Date.now();
    // de eerste minuten na het laden komen de opmerkingen pas binnen: dan nog geen meldingen
    const quiet = Date.now() - prBoardSyncedAt < 3 * 60 * 1000;
    for (const pr of list) {
      const col = prColumn(pr), prev = prBoardSeen.get(pr.url);
      if (!quiet && prev && prev !== col && (col === 'act' || col === 'ready') && on('prBoard') && on('prBoardNotify') && notifyActive() && !rabbitReady(pr)) { // voor CodeRabbit is er een eigen melding
        const n = new Notification(`${pr.repo} #${pr.number}: ${col === 'ready' ? 'klaar om te mergen' : 'actie nodig'}`, { body: `${pr.title} · ${prReason(pr)}`, tag: 'pk-pr-' + pr.url });
        n.onclick = () => { window.open(pr.url, '_blank', 'noopener'); n.close(); };
      }
      prBoardSeen.set(pr.url, col);
    }
  }
  const open = new Set((list || []).map((p) => p.url));
  for (const g of openPrGone()) {
    if (goneHandled.has(g.url) || !g.state || open.has(g.url)) continue;
    goneHandled.add(g.url);
    const pos = prNotePos.get(g.url);
    if (pos && on('prBoard') && !reduceMotion) launchNote(pos, g.state === 'MERGED');
  }
  syncRabbit();
  drawPrBoard();
  if (prPanelFor === 'board') renderPrPanel();
}
function launchNote(pos, merged) {
  const c = PRB.center, z = c.z + PRB.w / 2 - (pos.x / PRB_W) * PRB.w, y = c.y + PRB.h / 2 - (pos.y / PRB_H) * PRB.h;
  const m = new THREE.Mesh(geo(0.012, 0.08, 0.11), new THREE.MeshLambertMaterial({ color: pos.color }));
  m.position.set(0.09, y, z); m.castShadow = true; scene.add(m);
  const toTank = merged && on('aquarium');
  const to = toTank ? new THREE.Vector3(TANK.x, TANK.y0 + TANK.h + 0.03, TANK.z) : new THREE.Vector3(rand(0.35, 0.8), 0.008, z + rand(-0.3, 0.3));
  flyingNotes.push({ m, from: m.position.clone(), to, t: 0, dur: toTank ? 3.2 : 1.3, toTank, spin: rand(4, 7) });
}
function updatePrBoard(dt) {
  if (!prBoard) return;
  prBoard.g.visible = on('prBoard');
  updateRabbit();
  for (let i = flyingNotes.length - 1; i >= 0; i--) {
    const f = flyingNotes[i];
    f.t = Math.min(1, f.t + dt / f.dur);
    const p = f.m.position;
    p.lerpVectors(f.from, f.to, f.t);
    if (f.toTank) { p.y += Math.sin(f.t * Math.PI) * 1.0; f.m.rotation.set(f.t * f.spin, f.t * f.spin * 0.6, 0); } // boog door het kantoor
    else { p.y = f.from.y + (f.to.y - f.from.y) * f.t * f.t; f.m.rotation.set(f.t * 2, f.t * 3, f.t * (Math.PI / 2)); } // dwarrelt naar beneden
    if (f.t < 1) continue;
    flyingNotes.splice(i, 1);
    if (f.toTank) { // plons
      scene.remove(f.m);
      for (let k = 0; k < 12; k++) spawn(TANK.x + rand(-0.12, 0.12), TANK.y0 + TANK.h + 0.05, TANK.z + rand(-0.2, 0.2), '#bfe6ff', { vx: rand(-0.6, 0.6), vy: rand(0.8, 1.4), vz: rand(-0.6, 0.6), life: 0.5, g: -4, size: 0.45 });
    } else { // plat op de vloer; de robotstofzuiger ruimt het op
      f.m.rotation.set(0, Math.random() * Math.PI, Math.PI / 2); p.y = 0.008;
      if (on('roomba')) { litter.push(f.m); if (litter.length > 350) scene.remove(litter.shift()); }
      else setTimeout(() => scene.remove(f.m), 20000);
    }
  }
}
setInterval(() => { if (prBoard && on('prBoard')) drawPrBoard(); }, 5000); // punaises volgen de sessies

// het paneel naast het bord als je inzoomt: alle open PR's, de belangrijkste kolom eerst
function openBoardPanel() {
  prPanelFor = 'board';
  renderPrPanel();
  prPanelEl.hidden = false; prPanelEl.scrollTop = 0;
}
function renderBoardPanel() {
  const list = openPrList(), box = prPanelEl.querySelector('.pr-list');
  const oldServer = !DEMO && dayData && !('openPrs' in dayData);
  prPanelEl.querySelector('.pr-who').textContent = list ? `${list.length} open pull request${list.length === 1 ? '' : 's'}` : oldServer ? 'Herstart de server (stop.cmd, dan start.vbs)' : "PR's ophalen…";
  const had = prPanelEl.contains(document.activeElement) ? document.activeElement.dataset.rb : null; // toetsenbordfocus vasthouden bij verversen
  box.textContent = '';
  if (!list) return;
  if (!list.length) { box.append(elx('span', 'pr-ci', 'Geen open pull requests.')); return; }
  const card = rabbitCard(list);
  if (card) box.append(card);
  const cols = prColumns(list);
  for (const key of ['act', 'ready', 'wait', 'draft']) {
    const items = cols[key];
    if (!items.length) continue;
    box.append(elx('h4', 'pr-sec ' + key, `${PRB_COLS.find(([k]) => k === key)[1]} (${items.length})`));
    for (const pr of items) {
      const row = prRow(pr), a = prAgent(pr.url), age = prAgeDays(pr);
      row.querySelector('.pr-state').textContent = prReason(pr);
      row.append(elx('span', 'pr-sess', `${a ? `sessie: ${shortName(a.session.name)}` : 'geen sessie bezig'} · ${age < 1 ? 'vandaag geopend' : `${ageText(age)} open`}`));
      box.append(row);
      const r = rabbitOf(pr);
      if (r && !r.queued && (r.state === 'behind' || r.state === 'skipped')) { // laatste commits nog niet gereviewd: alleen als jij erom vraagt
        const ask = elx('div', 'rb-ask'); ask.append(elx('span', 'rb-say', 'laatste commits niet gereviewd'), rabbitButton('Vraag review', { action: 'start', url: pr.url })); box.append(ask);
      }
    }
  }
  tickRabbit();
  if (had) [...box.querySelectorAll('[data-rb]')].find((e) => e.dataset.rb === had)?.focus({ preventScroll: true });
}

// ---------- CodeRabbit: wanneer is er weer een review vrij? (strook en konijn op het PR-bord, wachtrij in het paneel) ----------
// De server leest de wachttijd uit CodeRabbits eigen berichten en start zo nodig de review (coderabbit.mjs).
const RABBIT_TEST = qs.get('rabbit'); // ?demo&rabbit=free of =auto; anders een wachttijd van 12 minuten
let rabbitDemo = null;
function demoRabbit() {
  if (rabbitDemo) return rabbitDemo;
  const free = RABBIT_TEST === 'free', auto = RABBIT_TEST === 'auto', url = (r, n) => `https://github.com/demo/${r}/pull/${n}`;
  const w = (place, o = {}) => ({ state: 'limited', owner: 'demo', waits: true, ready: free, place, queued: false, skipped: false, stuck: false, auto, ...o });
  return (rabbitDemo = { auto, events: [{ id: 1, at: Date.now() - 9 * 60e3, kind: 'started', repo: 'crm', number: 14, text: 'review aangevraagd', url: url('crm', 14) }],
    accounts: [{ owner: 'demo', state: free ? 'free' : 'wait', left: free ? 1 : 0, freeAt: free ? null : Date.now() + 11.6 * 60e3, estimated: false, rate: 2, chatUntil: 0 }],
    prs: { [url('crm', 13)]: w(1), [url('crm', 12)]: w(2), [url('crm', 11)]: w(null, { skipped: true, auto: false }), [url('dashboard', 1071)]: w(null, { state: 'reviewing', waits: false }), [url('crm', 10)]: w(null, { state: 'behind', waits: false }) } });
}
const rabbitData = () => (!on('rabbit') || !on('prBoard') ? null : DEMO ? demoRabbit() : dayData?.rabbit || null);
const rabbitOf = (pr) => rabbitData()?.prs[pr.url] || null;
const rabbitHm = (t) => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
const rabbitOpenAt = (a) => Math.max(a?.state === 'wait' ? a.freeAt || 0 : 0, a?.chatUntil || 0); // review- of berichtenlimiet, wat het laatst afloopt
function rabbitIn(t) { const m = Math.ceil((t - Date.now()) / 60e3); return m <= 0 ? 'zo' : m < 60 ? `over ${m} min` : `om ${rabbitHm(t)}`; }
// jij bent aan zet: er is een review vrij en niemand start hem voor je
const rabbitReady = (pr) => { const r = rabbitOf(pr); return !!r && r.waits && !r.queued && !r.skipped && (r.stuck || (r.ready && !r.auto)); };
function rabbitReason(pr) {
  const r = rabbitOf(pr);
  if (!r) return null;
  if (r.state === 'reviewing') return 'CodeRabbit is bezig';
  if (r.state === 'asked') return 'review aangevraagd';
  if (r.stuck) return 'CodeRabbit antwoordt niet';
  if (r.skipped || !(r.waits || r.queued)) return null;
  if (rabbitReady(pr)) return 'CodeRabbit is vrij';
  const at = rabbitOpenAt(rabbitData().accounts.find((a) => a.owner === r.owner));
  return at > Date.now() ? `CodeRabbit ${rabbitIn(at)}` : 'CodeRabbit is zo aan de beurt';
}
// het tegoed dat er nu toe doet: waar een PR op wacht, anders waar het laatst iets gebeurde
function rabbitMain() {
  const d = rabbitData();
  if (!d?.accounts.length) return null;
  const all = Object.values(d.prs), waiting = all.filter((r) => r.waits && !r.skipped || r.queued);
  const acc = d.accounts.find((a) => waiting.some((r) => r.owner === a.owner)) || [...d.accounts].sort((a, b) => (b.signalAt || 0) - (a.signalAt || 0))[0];
  const busy = all.some((r) => r.state === 'reviewing' || r.state === 'asked');
  const yours = waiting.some((r) => !r.queued && (r.stuck || (r.ready && !r.auto)));
  return { acc, auto: d.auto, waiting: waiting.length, mood: yours ? 'free' : busy ? 'work' : waiting.length ? 'wait' : 'idle' };
}
function rabbitAccText(a) {
  const at = rabbitOpenAt(a);
  if (at > Date.now()) return a.chatUntil >= at ? `leest weer berichten ${rabbitIn(at)}` : `${a.estimated ? 'waarschijnlijk ' : ''}vrij ${rabbitIn(at)}`;
  if (a.state === 'busy') return 'bezig met een review';
  if (a.state === 'free') return a.left > 1 ? `${a.left} reviews vrij` : 'review vrij';
  return a.state === 'wait' ? 'zo weer vrij' : 'tegoed onbekend';
}
function drawRabbitStrip(ctx, x0, x1) { // op het bord, tussen de titel en de telling
  const m = rabbitMain();
  if (!m || (m.mood === 'idle' && m.acc.state === 'unknown')) return;
  ctx.font = `bold 34px ${MARKER}`;
  const text = prFit(ctx, `CodeRabbit: ${rabbitAccText(m.acc)}${m.auto ? ' · auto' : ''}`, x1 - x0 - 48), w = ctx.measureText(text).width + 48, x = (x0 + x1 - w) / 2;
  paper(ctx, x, 34, w, 62, m.mood === 'free' ? '#b9f6a8' : '#ffe3c2');
  ctx.fillStyle = m.mood === 'free' ? '#1d5a2a' : '#7a3a12'; ctx.fillText(text, x + 24, 78);
}

// het paneel naast het bord: aftellen, de wachtrij en de knoppen
let rabbitBusy = null; // url (of 'auto') waarvoor we op de server wachten: gh kan er 20 s over doen
function rabbitButton(label, cmd, cls) {
  const b = elx('button', 'rb-btn' + (cls ? ' ' + cls : ''), label);
  b.type = 'button'; b.dataset.rb = `${cmd.action}|${cmd.url || ''}`; b.disabled = !!rabbitBusy;
  b.addEventListener('click', () => rabbitDo(cmd));
  return b;
}
function rabbitCard(list) {
  const d = rabbitData();
  if (!d?.accounts.length) return null;
  const card = elx('section', 'rb-card'), head = elx('div', 'rb-head'), sw = elx('label', 'rb-auto'), box = elx('input');
  box.type = 'checkbox'; box.checked = d.auto; box.disabled = !!rabbitBusy; box.dataset.rb = 'auto|';
  box.addEventListener('change', () => rabbitDo({ action: 'auto', on: box.checked }));
  sw.title = "Plaatst zelf '@coderabbitai review' op GitHub, namens jou, zodra er een review vrij is. Ook als deze pagina dicht is.";
  sw.append(box, elx('span', null, 'Automatisch starten'));
  head.append(elx('h4', null, 'CodeRabbit'), sw); card.append(head);
  for (const a of d.accounts) {
    const at = rabbitOpenAt(a), p = elx('p', 'rb-now ' + (at > Date.now() ? 'wait' : a.state));
    if (d.accounts.length > 1) p.append(elx('small', 'rb-owner', a.owner));
    if (at > Date.now()) { const b = elx('b', null, ''); b.dataset.until = at; p.append(b, elx('span', null, `${a.chatUntil >= at ? 'tot hij weer berichten leest' : a.estimated ? 'tot de volgende review (geschat)' : 'tot de volgende review'}, om ${rabbitHm(at)}`)); }
    else p.append(elx('b', null, { free: a.left > 1 ? `${a.left} vrij` : 'Vrij', busy: 'Bezig', wait: 'Zo vrij' }[a.state] || 'Onbekend'),
      elx('span', null, { free: a.left > 1 ? 'reviews die je nu kunt starten' : 'je kunt nu een review starten', busy: 'met een review van jou', wait: 'nog even controleren' }[a.state] || 'CodeRabbit noemde nog geen tegoed'));
    if (a.rate) p.append(elx('small', null, `nu ${a.rate} per uur`));
    card.append(p);
  }
  const rows = list.map((pr) => ({ pr, r: d.prs[pr.url] })).filter(({ r }) => r && (r.waits || r.queued || r.state === 'asked' || r.state === 'reviewing'))
    .sort((a, b) => (a.r.place || (a.r.skipped ? 99 : 0)) - (b.r.place || (b.r.skipped ? 99 : 0)));
  for (const { pr, r } of rows) {
    const row = elx('div', 'rb-row'), name = elx('span', 'rb-name'), cmd = (action) => ({ action, url: pr.url });
    name.append(elx('b', null, `${pr.repo} #${pr.number}`), elx('small', null, pr.title || '')); name.title = pr.title || '';
    row.append(name);
    const say = (t) => row.append(elx('span', 'rb-say', t));
    if (rabbitBusy === pr.url) say('even geduld…');
    else if (r.state === 'reviewing') say('wordt nu gereviewd');
    else if (r.state === 'asked') say('aangevraagd');
    else if (r.skipped) { say('overgeslagen'); row.append(rabbitButton('Toch wel', cmd('unskip'))); }
    else if (r.queued) { say('start vanzelf'); row.append(rabbitButton('Annuleer', cmd('unqueue'))); }
    else if (r.stuck) { say('geen antwoord'); row.append(rabbitButton('Opnieuw', cmd('start'), 'go')); }
    else if (r.auto) { say('start vanzelf'); if (r.place > 1) row.append(rabbitButton('Eerst', cmd('start'))); row.append(rabbitButton('Sla over', cmd('skip'))); }
    else row.append(r.ready ? rabbitButton('Start review', cmd('start'), 'go') : rabbitButton('Start zodra het kan', cmd('start')));
    card.append(row);
  }
  if (!rows.length) card.append(elx('p', 'rb-note', 'Geen PR wacht op CodeRabbit.'));
  const last = d.events.at(-1);
  if (last) card.append(elx('p', 'rb-note', `${rabbitHm(last.at)} ${last.repo} #${last.number}: ${last.text}`));
  if (on('rabbitNotify') && !notifyActive()) {
    const p = elx('p', 'rb-note', 'Je krijgt nu geen melding als er een review vrijkomt. '), b = elx('button', 'rb-btn', 'Zet meldingen aan');
    b.type = 'button'; b.dataset.rb = 'notify|'; b.addEventListener('click', async () => { await setNotify(true); renderPrPanel(); });
    p.append(b); card.append(p);
  }
  return card;
}
function tickRabbit() { // aftellen zonder het paneel opnieuw op te bouwen
  for (const b of prPanelEl.querySelectorAll('[data-until]')) {
    const s = Math.max(0, Math.round((Number(b.dataset.until) - Date.now()) / 1000)), p = (n) => String(n).padStart(2, '0');
    b.textContent = s >= 3600 ? `${Math.floor(s / 3600)}:${p(Math.floor(s / 60) % 60)}:${p(s % 60)}` : `${Math.floor(s / 60)}:${p(s % 60)}`;
  }
}
setInterval(tickRabbit, 1000);

async function rabbitDo(cmd) {
  if (rabbitBusy) return;
  const pr = cmd.url && (openPrList() || []).find((p) => p.url === cmd.url), name = pr ? `${pr.repo} #${pr.number}` : 'deze PR';
  const redraw = () => { drawPrBoard(); if (prPanelFor === 'board') renderPrPanel(); };
  if (DEMO) { demoRabbitDo(cmd); toast('Demo: er gaat niets naar GitHub.'); return redraw(); }
  rabbitBusy = cmd.url || cmd.action; redraw();
  try {
    const r = await (await fetch('/api/coderabbit', { method: 'POST', headers: { 'x-pixelkantoor': '1', 'content-type': 'application/json' }, body: JSON.stringify(cmd) })).json();
    if (r.rabbit && dayData) dayData.rabbit = r.rabbit;
    if (!r.ok) toast(`${name}: ${r.error || 'dat lukte niet'}.`, true);
    else if (r.started) toast(`Review aangevraagd op ${name}.`);
    else if (r.already) toast(r.already === 'reviewed' ? `${name} is al gereviewd.` : `CodeRabbit is al bezig met ${name}.`);
    else if (r.queued) toast(`${name} staat klaar en start vanzelf${r.freeAt ? `, ${rabbitIn(r.freeAt)}` : ''}.`);
    else if (cmd.action === 'auto') toast(cmd.on ? 'Automatisch starten staat aan.' : 'Automatisch starten staat uit.');
    else if (cmd.action === 'off') toast('CodeRabbit start niets meer vanzelf.');
  } catch { toast('De server reageert niet.', true); }
  rabbitBusy = null; redraw();
}
function demoRabbitDo({ action, url, on: want }) {
  const d = demoRabbit(), r = d.prs[url];
  if (action === 'auto') { d.auto = want; for (const x of Object.values(d.prs)) x.auto = want && x.waits && !x.skipped; }
  if (action === 'start') { if (r.ready) Object.assign(r, { state: 'asked', waits: false, place: null }); else Object.assign(r, { queued: true, skipped: false, place: 0.5 }); }
  if (action === 'unqueue') r.queued = false;
  if (action === 'skip') Object.assign(r, { skipped: true, auto: false, place: null });
  if (action === 'unskip') Object.assign(r, { skipped: false, auto: d.auto, place: 9 });
}
// zet je het onderdeel uit, dan mag de server ook niets meer vanzelf plaatsen
function rabbitOffCheck() {
  const d = !DEMO && dayData?.rabbit;
  if (d && !(on('rabbit') && on('prBoard')) && (d.auto || Object.values(d.prs).some((r) => r.queued))) rabbitDo({ action: 'off' });
}

// meldingen: een review is vrij (klik = starten), vanzelf gestart, of CodeRabbit zwijgt
function syncRabbit() {
  const events = !DEMO && dayData?.rabbit?.events;
  if (!events?.length) return;
  let seen = 0; try { seen = Number(localStorage.getItem('pk3d-rabbit-seen')) || 0; } catch {}
  const top = events.at(-1).id;
  if (top === seen) return;
  try { localStorage.setItem('pk3d-rabbit-seen', top); } catch {}
  if (!rabbitData() || !on('rabbitNotify') || !notifyActive()) return;
  for (const e of events) {
    if ((e.id <= seen && seen <= top) || Date.now() - e.at > 10 * 60e3 || !['free', 'started', 'stuck'].includes(e.kind)) continue;
    const name = `${e.repo} #${e.number}`, free = e.kind === 'free';
    const n = new Notification(free ? 'CodeRabbit heeft een review vrij' : e.kind === 'started' ? `Review gestart: ${name}` : `CodeRabbit antwoordt niet: ${name}`,
      { body: free ? `Klik om de review van ${name} te starten.\n${e.title}` : e.title, tag: 'pk-rabbit-' + (free ? 'free' : e.url), requireInteraction: free });
    n.onclick = () => { n.close(); if (free) { window.focus(); rabbitDo({ action: 'start', url: e.url }); } else window.open(e.url, '_blank', 'noopener'); };
  }
}

// het konijn op de lijst: slaapt zolang hij op de limiet zit, springt als er een review vrij is, knikt als hij leest
let rabbitPet = null;
function buildRabbit(parent) {
  const g = new THREE.Group(); parent.add(g);
  const white = '#f4f1ea', pink = '#ff9fb0', top = PRB.center.y + PRB.h / 2 + 0.05;
  box(parent, 0.2, 0.03, 0.34, '#5a3a22', 0.1, top + 0.015, PRB.center.z, { cast: false });
  g.position.set(0.11, top + 0.03, PRB.center.z); g.rotation.y = Math.PI / 2; g.scale.setScalar(1.25);
  box(g, 0.16, 0.13, 0.12, white, 0, 0.065, -0.01); box(g, 0.05, 0.03, 0.05, white, -0.05, 0.015, 0.06); box(g, 0.05, 0.03, 0.05, white, 0.05, 0.015, 0.06);
  const head = new THREE.Group(); head.position.set(0, 0.13, 0.02); g.add(head);
  box(head, 0.13, 0.11, 0.11, white, 0, 0.055, 0); box(head, 0.03, 0.02, 0.01, pink, 0, 0.045, 0.058, { cast: false });
  const eyes = [-0.035, 0.035].map((x) => box(head, 0.02, 0.026, 0.01, '#22223a', x, 0.075, 0.057, { cast: false }));
  const ears = [-1, 1].map((s) => { const e = new THREE.Group(); e.position.set(s * 0.035, 0.11, 0); head.add(e); box(e, 0.035, 0.13, 0.03, white, 0, 0.065, 0); box(e, 0.016, 0.09, 0.01, pink, 0, 0.065, 0.016, { cast: false }); return e; });
  const lamp = glow('#000', 1.4); box(g, 0.06, 0.05, 0.04, '#000', 0, 0.03, 0.085, { material: lamp, cast: false }); // wortel: licht op
  g.traverse((m) => { if (m.isMesh) { m.userData.pick = { kind: 'rabbit' }; wallPickables.push(m); } });
  rabbitPet = { g, head, eyes, ears, lamp, y: g.position.y, mood: '', at: 0 };
}
function updateRabbit() {
  const p = rabbitPet, t = performance.now() / 1000;
  if (!p) return;
  if (t - p.at > 1) { p.at = t; p.mood = rabbitMain()?.mood || 'off'; p.lamp.emissive.set({ free: '#3ddc5a', work: '#ff8a1f', wait: '#5a2c08' }[p.mood] || '#7a3c0a'); }
  p.g.visible = p.mood !== 'off';
  const sleep = p.mood === 'wait', move = !reduceMotion;
  p.g.position.y = p.y + (p.mood === 'free' && move ? Math.abs(Math.sin(t * 5)) * 0.09 : 0);
  p.head.position.y = sleep ? 0.1 : 0.13; p.head.rotation.x = p.mood === 'work' && move ? 0.18 + Math.sin(t * 6) * 0.12 : sleep ? 0.25 : 0;
  for (const e of p.eyes) e.scale.y = sleep ? 0.2 : 1;
  p.ears.forEach((e, i) => { e.rotation.x = sleep ? -1.9 : 0; e.rotation.z = (i ? -1 : 1) * (sleep ? 0.25 : 0.1 + (p.mood === 'free' && move ? Math.sin(t * 10) * 0.12 : 0)); });
}

// ---------- niet-gecommitte wijzigingen: bakje met briefjes en een waarschuwingslampje ----------
function buildTray(g, d) {
  const tray = new THREE.Group(); tray.position.set(-0.28, 0.79, -0.26); g.add(tray);
  box(tray, 0.24, 0.015, 0.18, '#3a3a48', 0, 0.008, 0);
  box(tray, 0.24, 0.05, 0.015, '#3a3a48', 0, 0.025, 0.085); box(tray, 0.24, 0.05, 0.015, '#3a3a48', 0, 0.025, -0.085);
  box(tray, 0.015, 0.05, 0.18, '#3a3a48', 0.115, 0.025, 0); box(tray, 0.015, 0.05, 0.18, '#3a3a48', -0.115, 0.025, 0);
  const sheets = new THREE.Group(); tray.add(sheets);
  const warnMat = glow('#000', 1.6);
  box(tray, 0.04, 0.04, 0.04, '#000', 0.1, 0.07, 0.07, { material: warnMat, cast: false });
  Object.assign(d, { tray, traySheets: sheets, trayCount: -1, warnMat });
}
function updateTray(d, ag, t) {
  d.tray.visible = on('tray');
  const git = ag?.session.git;
  const want = git ? Math.min(10, git.changed) : 0;
  if (want !== d.trayCount) {
    d.traySheets.clear();
    for (let i = 0; i < want; i++) { const s = box(d.traySheets, 0.2, 0.006, 0.14, i % 2 ? '#fff176' : '#ffe9a0', 0, 0.02 + i * 0.007, 0, { cast: false }); s.rotation.y = Math.sin(i * 3.1) * 0.15; }
    d.trayCount = want;
  }
  // lampje: wijzigingen staan er al meer dan 2 uur zonder commit
  const warn = on('trayWarn') && git && git.changed > 0 && git.lastCommit && Date.now() - git.lastCommit > 2 * 3600e3;
  d.warnMat.emissive.set(warn && (t * 2) % 2 < 1.2 ? '#ff8a00' : '#000000');
}

// ---------- echte praatjes over hun werk ----------
function realLines(a) {
  const s = a.session || {}, out = [];
  const cut = (x) => (String(x).length > 30 ? String(x).slice(0, 29) + '…' : String(x));
  if (s.pr?.state === 'MERGED') out.push(`#${s.pr.number} is erdoor!`, `PR #${s.pr.number} gemerged`);
  else if (s.pr?.checks?.failed) out.push('mijn CI is rood…', `${cut(s.pr.checks.failedNames?.[0] || 'een check')} faalt`);
  else if (s.pr) out.push(`#${s.pr.number} staat open`, 'wil jij mijn PR reviewen?');
  if (s.branch && !['main', 'master'].includes(s.branch)) out.push(`ik zit op ${cut(s.branch)}`);
  if (s.recentFiles?.[0]) out.push(`zat net in ${cut(s.recentFiles[0])}`, `${cut(s.recentFiles[0])}, pff`);
  if (s.context > 300e3) out.push(`${fmtTokens(s.context)} context, tijd om te compacten`);
  if (s.git?.changed) out.push(`${s.git.changed} bestanden niet gecommit`);
  if (s.state === 'coffee' && Date.now() - (s.since || Date.now()) > 30 * 60e3) out.push(`al ${ago(Date.now() - s.since)} pauze`);
  return out;
}
function chatLineFor(a) { const real = realLines(a); return real.length && Math.random() < 0.6 ? pick(real) : pick(CHAT_LINES); }

// ---------- rondslingerende confetti en papiertjes, en een schoonmaakrobot ----------
const litter = [];
const litterGeo = new THREE.BoxGeometry(0.06, 0.008, 0.06);
function dropLitter(x, z, color) {
  if (!on('roomba')) return;
  const m = new THREE.Mesh(litterGeo, mat(color)); m.position.set(x, 0.006, z); m.rotation.y = Math.random() * Math.PI; m.receiveShadow = true;
  scene.add(m); litter.push(m);
  if (litter.length > 350) scene.remove(litter.shift());
}
let roomba = null;
const DOCK = { x: 11.3, z: 0.35 };
function buildRoomba() {
  const g = new THREE.Group(); scene.add(g);
  cyl(g, 0.17, 0.07, '#2a2a32', 0, 0.04, 0, 14); cyl(g, 0.13, 0.01, '#4a4a58', 0, 0.08, 0, 14);
  const led = glow('#5fd35f', 1.5); box(g, 0.03, 0.02, 0.03, '#000', 0, 0.085, 0.1, { material: led, cast: false });
  const dock = new THREE.Group(); scene.add(dock); dock.position.set(DOCK.x, 0, DOCK.z - 0.22);
  box(dock, 0.3, 0.12, 0.08, '#3a3a48', 0, 0.06, 0); box(dock, 0.05, 0.02, 0.01, '#000', 0, 0.09, 0.045, { material: glow('#7fc8ff', 1.2), cast: false });
  g.position.set(DOCK.x, 0, DOCK.z);
  roomba = { g, led, path: [], target: null, heading: Math.PI, wob: 0 };
}
// ---------- geknoei: wie met eten of drinken loopt, laat het soms vallen en zet dan de robot aan ----------
const spills = [];   // { g } op de vloer, tot de robot ze opzuigt
const fallers = [];  // spullen die nog aan het vallen zijn
const SPILLABLE = new Set(['mug', 'cup', 'plate']);
const PUDDLE = { mug: ['#4a2c14', 0.2, 0.9], cup: ['#9fd8ff', 0.17, 0.55], plate: ['#d9a066', 0.15, 0.5] };
function spill(a) {
  if (!roomba || !a.item || !SPILLABLE.has(a.itemKind)) return;
  const item = a.item, kind = a.itemKind;
  const wp = new THREE.Vector3(), wq = new THREE.Quaternion();
  item.getWorldPosition(wp); item.getWorldQuaternion(wq);
  a.hand.remove(item); a.item = null; a.itemKind = null;
  scene.add(item); item.position.copy(wp); item.quaternion.copy(wq);
  const h = a.root.rotation.y;
  fallers.push({ item, kind, v: new THREE.Vector3(Math.sin(h) * 0.7, 0.9, Math.cos(h) * 0.7), spin: new THREE.Vector3(rand(4, 8), rand(-3, 3), rand(-4, 4)) });
  a.sayLine(pick(['oeps!', 'oh nee!', 'oei…', 'ai, mijn ' + (kind === 'plate' ? 'eten' : kind === 'cup' ? 'water' : 'koffie') + '!']), 2.2);
  // even schrikken, dan naar het dock en op de knop drukken
  const dockSpot = { x: DOCK.x - 0.2, z: DOCK.z + 0.62 };
  a.runSteps([
    { pos: { x: a.root.position.x, z: a.root.position.z }, pose: 'stand', dur: 1.3, busy: true, label: 'heeft iets laten vallen' },
    { pos: dockSpot, face: faceTo(dockSpot, DOCK), pose: 'operate', dur: 1.6, busy: true, label: 'zet de robotstofzuiger aan',
      onEnd: (ag) => { roomba.manualUntil = performance.now() + 120000; roomba.path = []; ag.sayLine(pick(['ruim jij het even op?', 'aan de slag, robot', 'sorry robot', 'robot, help!']), 2.4); } },
  ], 'heeft iets laten vallen');
  tvEvent(a.root.position);
}
function landSpill(f) {
  const { item, kind } = f, x = item.position.x, z = item.position.z;
  const g = new THREE.Group(); g.position.set(x, 0, z); scene.add(g);
  const [col, r, op] = PUDDLE[kind];
  const puddle = new THREE.Mesh(new THREE.CircleGeometry(r, 12), new THREE.MeshLambertMaterial({ color: col, transparent: true, opacity: op }));
  puddle.rotation.x = -Math.PI / 2; puddle.position.y = 0.006; puddle.scale.set(1, 1.4, 1); puddle.rotation.z = Math.random() * Math.PI; puddle.receiveShadow = true;
  g.add(puddle);
  // het gevallen ding blijft er schuin bij liggen
  scene.remove(item); g.add(item);
  item.position.set(rand(-0.06, 0.06), kind === 'plate' ? 0.015 : 0.045, rand(-0.06, 0.06));
  item.rotation.set(kind === 'plate' ? 0.15 : Math.PI / 2, Math.random() * Math.PI * 2, 0);
  if (kind === 'plate') for (let i = 0; i < 6; i++) box(g, 0.04, 0.03, 0.04, pick(['#e09a2f', '#3fae7a', '#d84f6a']), rand(-0.2, 0.2), 0.015, rand(-0.2, 0.2), { cast: false });
  spills.push({ g });
}
function updateFallers(dt) {
  for (let i = fallers.length - 1; i >= 0; i--) {
    const f = fallers[i];
    f.v.y -= 9 * dt;
    f.item.position.addScaledVector(f.v, dt);
    f.item.rotation.x += f.spin.x * dt; f.item.rotation.y += f.spin.y * dt; f.item.rotation.z += f.spin.z * dt;
    if (f.item.position.y <= 0.04) { fallers.splice(i, 1); landSpill(f); }
  }
}
// kans per seconde dat iemand die met eten of drinken loopt het laat vallen
function maybeSpill(dt) {
  if (!on('spills') || !on('roomba')) return;
  for (const a of agents.values()) {
    if (a.mode === 'walk' && !a.leaving && a.item && SPILLABLE.has(a.itemKind) && !a.dice && Math.random() < dt * 0.006) { spill(a); break; }
  }
}
// ---------- pooltafel: twee pauzerende agents spelen een potje ----------
const POOL = { w: 1.8, d: 0.9, r: 0.035, top: 0.785 };
const POOL_COLORS = ['#f5c542', '#3f7fd8', '#d84f6a', '#8a5cd8', '#e09a2f', '#3fae7a', '#1c1c24'];
let poolTable = null, poolGame = null, lastPool = null;
const poolCenter = () => ({ x: 9.9, z: 9.0 }); // tussen kantoor en zithoek, onder de pingpongtafel
const POOL_ROT = 0; // draaiing van de pooltafel (lange kant = x)
// tafel-coördinaten (lange kant = x) naar de wereld, en een richting op het laken naar een kijkrichting
const poolToWorld = (lx, lz) => { const c = poolTable.c; return { x: c.x + lx * Math.cos(POOL_ROT) + lz * Math.sin(POOL_ROT), z: c.z - lx * Math.sin(POOL_ROT) + lz * Math.cos(POOL_ROT) }; };
const poolHeading = (d) => Math.atan2(d.x * Math.cos(POOL_ROT) + d.z * Math.sin(POOL_ROT), -d.x * Math.sin(POOL_ROT) + d.z * Math.cos(POOL_ROT));
function buildPool(parent) {
  const c = poolCenter(), W = POOL.w, D = POOL.d;
  const g = new THREE.Group(); g.position.set(c.x, 0, c.z); g.rotation.y = POOL_ROT; parent.add(g);
  box(g, W + 0.3, 0.14, D + 0.3, '#5a2f14', 0, 0.71, 0);                       // houten kast
  box(g, W, 0.01, D, '#1f7a4a', 0, POOL.top - 0.005, 0, { cast: false });       // laken
  for (const s of [-1, 1]) {
    box(g, W + 0.3, 0.05, 0.15, '#6b3a1a', 0, 0.81, s * (D / 2 + 0.075));        // lange banden
    box(g, 0.15, 0.05, D, '#6b3a1a', s * (W / 2 + 0.075), 0.81, 0);               // korte banden
  }
  const pockets = [[-W / 2, -D / 2], [0, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [0, D / 2], [W / 2, D / 2]];
  for (const [x, z] of pockets) cyl(g, 0.06, 0.02, '#0d0b1a', x, POOL.top + 0.003, z, 10);
  for (const [x, z] of [[-W / 2, -D / 2], [W / 2, -D / 2], [-W / 2, D / 2], [W / 2, D / 2]]) box(g, 0.14, 0.66, 0.14, '#4a2610', x * 0.9, 0.33, z * 0.85);
  // ballen
  const geoBall = new THREE.SphereGeometry(POOL.r, 10, 8);
  const balls = [{ cue: true, color: '#f4f4f4' }, ...POOL_COLORS.map((color) => ({ color }))].map((b) => {
    const m = new THREE.Mesh(geoBall, mat(b.color)); m.castShadow = true; g.add(m);
    return { ...b, m, x: 0, z: 0, vx: 0, vz: 0, potted: false };
  });
  const ex = Math.abs(Math.cos(POOL_ROT)) * (W / 2 + 0.15) + Math.abs(Math.sin(POOL_ROT)) * (D / 2 + 0.15);
  const ez = Math.abs(Math.sin(POOL_ROT)) * (W / 2 + 0.15) + Math.abs(Math.cos(POOL_ROT)) * (D / 2 + 0.15);
  obstacles.push([c.x - ex, c.z - ez, c.x + ex, c.z + ez]);
  poolTable = { g, c, balls, pockets };
  rackPool();
}
// driehoek opzetten, de witte bal aan de andere kant
function rackPool() {
  const T = poolTable; if (!T) return;
  const r = POOL.r, gap = 2 * r + 0.003;
  const spots = [[0, 0], [1, -0.5], [1, 0.5], [2, -1], [2, 0], [2, 1], [3, 0]];
  T.balls.forEach((b, i) => {
    b.vx = b.vz = 0; b.potted = false; b.m.visible = true;
    if (b.cue) { b.x = -POOL.w / 4; b.z = 0; return; }
    const [row, off] = spots[i - 1];
    b.x = POOL.w / 5 + row * gap * 0.87; b.z = off * gap;
  });
  for (const b of T.balls) b.m.position.set(b.x, POOL.top + r, b.z);
}
// natuurkunde: rollen met wrijving, botsen tegen banden en elkaar, vallen in pockets
function poolStep(dt) {
  const T = poolTable; if (!T) return false;
  const r = POOL.r, hx = POOL.w / 2 - r, hz = POOL.d / 2 - r, sub = 4, h = dt / sub;
  for (let s = 0; s < sub; s++) {
    for (const b of T.balls) {
      if (b.potted) continue;
      b.x += b.vx * h; b.z += b.vz * h;
      const sp = Math.hypot(b.vx, b.vz);
      if (sp > 0) { const ns = Math.max(0, sp - (0.25 + sp * 0.6) * h); b.vx *= ns / sp; b.vz *= ns / sp; }
      if (b.x < -hx) { b.x = -hx; b.vx = Math.abs(b.vx) * 0.8; } else if (b.x > hx) { b.x = hx; b.vx = -Math.abs(b.vx) * 0.8; }
      if (b.z < -hz) { b.z = -hz; b.vz = Math.abs(b.vz) * 0.8; } else if (b.z > hz) { b.z = hz; b.vz = -Math.abs(b.vz) * 0.8; }
      for (const [px, pz] of T.pockets) if (Math.hypot(b.x - px, b.z - pz) < 0.065) { b.potted = true; b.vx = b.vz = 0; b.m.visible = false; poolGame?.potted.push(b); break; }
    }
    for (let i = 0; i < T.balls.length; i++) for (let j = i + 1; j < T.balls.length; j++) {
      const p = T.balls[i], q = T.balls[j];
      if (p.potted || q.potted) continue;
      const dx = q.x - p.x, dz = q.z - p.z, d = Math.hypot(dx, dz);
      if (d >= 2 * r || d === 0) continue;
      const nx = dx / d, nz = dz / d, push = (2 * r - d) / 2;
      p.x -= nx * push; p.z -= nz * push; q.x += nx * push; q.z += nz * push;
      const vn = (p.vx - q.vx) * nx + (p.vz - q.vz) * nz;
      if (vn > 0) { p.vx -= vn * nx; p.vz -= vn * nz; q.vx += vn * nx; q.vz += vn * nz; }
    }
  }
  let moving = false;
  for (const b of T.balls) {
    if (b.potted) continue;
    b.m.position.set(b.x, POOL.top + r, b.z);
    b.m.rotation.x += (b.vz * dt) / r; b.m.rotation.z -= (b.vx * dt) / r;
    if (Math.hypot(b.vx, b.vz) > 0.01) moving = true;
  }
  return moving;
}
const poolWorld = (b) => { const p = poolToWorld(b.x, b.z); return new THREE.Vector3(p.x, 0, p.z); };
function giveCue(x) {
  if (x.cue) return;
  const cue = new THREE.Group();
  box(cue, 0.022, 0.022, 1.15, '#c58b4f', 0, 0, 0.35); box(cue, 0.03, 0.03, 0.3, '#3a2a1a', 0, 0, -0.15); box(cue, 0.018, 0.018, 0.03, '#7fc8ff', 0, 0, 0.93);
  cue.position.set(0.1, 0.9, 0.1); cue.rotation.x = 0.12;
  x.root.add(cue); x.cue = cue;
}
function removeCue(x) { if (x.cue) { x.root.remove(x.cue); x.cue = null; } }
ACTIVITIES.pool = (a) => {
  const b = findPartner(a);
  if (!b || poolGame || !isFree('pool') || !poolTable) return ACTIVITIES.desk(a);
  startPool(a, b);
};
function startPool(a, b) {
  const c = poolTable.c;
  poolGame = { a, b, turn: a, score: new Map([[a, 0], [b, 0]]), phase: 'gather', wait: 25, t: 0, timeLeft: 90, potted: [] };
  reserved.set('pool', a.id);
  rackPool();
  const spots = [poolToWorld(-1.45, 0.3), poolToWorld(0.4, 0.95)];
  for (const [me, spot, other] of [[a, spots[0], b], [b, spots[1], a]]) {
    me.runSteps([{ kind: 'pool', busy: true, pos: spot, face: faceTo(spot, c), pose: 'stand', dur: 1e9, label: `speelt pool tegen ${shortName(other.session.name)}` }], 'loopt naar de pooltafel');
    me.pool = poolGame;
  }
  tvEvent(new THREE.Vector3(c.x, 0, c.z));
}
function endPool() {
  const g = poolGame; if (!g) return;
  poolGame = null; reserved.delete('pool');
  for (const x of [g.a, g.b]) {
    if (x.pool !== g) continue;
    x.pool = null; removeCue(x);
    if (x.step?.kind === 'pool') { x.steps = []; x.nextStep(); }
  }
}
// de speler aan de beurt zoekt een bal uit, loopt om de tafel en gaat achter de witte bal staan
function planShot(g) {
  const T = poolTable, cueB = T.balls[0], shooter = g.turn;
  const targets = T.balls.filter((b) => !b.cue && !b.potted);
  if (!targets.length || g.timeLeft <= 0) return finishPool(g);
  if (cueB.potted) { cueB.potted = false; cueB.m.visible = true; cueB.x = -POOL.w / 4; cueB.z = 0; }
  const tb = pick(targets);
  const ang = Math.atan2(tb.z - cueB.z, tb.x - cueB.x) + rand(-0.09, 0.09);
  const dir = { x: Math.cos(ang), z: Math.sin(ang) };
  let sx = cueB.x, sz = cueB.z;
  for (let d = 0.3; d < 2.5; d += 0.05) {
    sx = cueB.x - dir.x * d; sz = cueB.z - dir.z * d;
    if (Math.abs(sx) > POOL.w / 2 + 0.3 || Math.abs(sz) > POOL.d / 2 + 0.3) break;
  }
  g.shot = { dir, speed: rand(1.2, 2.3) };
  g.phase = 'walk'; g.t = 0;
  removeCue(g.turn === g.a ? g.b : g.a);
  const spot = poolToWorld(sx, sz);
  shooter.walkTo(spot, 1.3, () => {
    shooter.mode = 'act'; shooter.heading = poolHeading(dir); shooter.pose = 'cue';
    giveCue(shooter); g.phase = 'aim'; g.t = 0;
  });
}
function resolveShot(g) {
  const shooter = g.turn, other = shooter === g.a ? g.b : g.a;
  const scratch = g.potted.some((b) => b.cue), sunk = g.potted.filter((b) => !b.cue).length;
  g.potted = [];
  if (sunk) g.score.set(shooter, g.score.get(shooter) + sunk);
  if (sunk && !scratch) shooter.sayLine(pick(['in de hoek!', 'yes!', 'netjes', 'zag je dat?']), 2);
  else if (scratch) { shooter.sayLine('witte erin…', 2); setTimeout(() => other.sayLine(pick(['haha', 'mijn beurt!']), 1.8), 700); }
  else if (Math.random() < 0.5) shooter.sayLine(pick(['net mis…', 'bijna', 'pff', 'te hard']), 1.8);
  shooter.pose = 'stand'; removeCue(shooter);
  if (!sunk || scratch) g.turn = other; // gepot: nog een keer
  planShot(g);
}
function finishPool(g) {
  const [a, b] = [g.a, g.b], sa = g.score.get(a), sb = g.score.get(b);
  if (sa === sb) { a.sayLine(`gelijkspel ${sa}–${sb}`, 2.4); setTimeout(() => b.sayLine('revanche?', 2), 900); }
  else {
    const [win, lose] = sa > sb ? [a, b] : [b, a];
    win.cheerT = 2.5; win.sayLine(`gewonnen! ${Math.max(sa, sb)}–${Math.min(sa, sb)}`, 2.6); addXp(win, 8);
    lastPool = `${Math.max(sa, sb)}–${Math.min(sa, sb)}`; bump('pool', win);
    setTimeout(() => lose.sayLine('goed gespeeld', 2), 900);
  }
  endPool();
}
function updatePool(dt) {
  const moving = poolStep(dt);
  const g = poolGame;
  if (!g) return;
  const { a, b } = g;
  if (!on('pool') || a.pool !== g || b.pool !== g || a.leaving || b.leaving || a.state !== 'coffee' || b.state !== 'coffee') return endPool();
  if (g.phase === 'gather') {
    g.wait -= dt;
    if (g.wait <= 0) return endPool();
    if (a.mode === 'act' && b.mode === 'act') planShot(g);
    return;
  }
  g.timeLeft -= dt; g.t += dt;
  const watcher = g.turn === a ? b : a;
  if (watcher.mode !== 'walk') watcher.heading = faceTo(watcher.root.position, poolWorld(poolTable.balls[0]));
  if (g.phase === 'walk' && g.t > 15) { // vastgelopen op weg naar zijn plek: dan maar vanaf hier
    g.turn.mode = 'act'; g.turn.pose = 'cue'; giveCue(g.turn); g.turn.heading = poolHeading(g.shot.dir); g.phase = 'aim'; g.t = 0;
  } else if (g.phase === 'aim') {
    if (g.turn.cue) g.turn.cue.position.z = 0.1 - Math.max(0, Math.sin(g.t * 5)) * 0.12;
    if (g.t > 1.5) { // stoot
      const cueB = poolTable.balls[0];
      cueB.vx = g.shot.dir.x * g.shot.speed; cueB.vz = g.shot.dir.z * g.shot.speed;
      if (g.turn.cue) g.turn.cue.position.z = 0.22;
      g.phase = 'roll'; g.t = 0;
    }
  } else if (g.phase === 'roll' && g.t > 0.4 && !moving) resolveShot(g);
}

// ---------- dartbord naast de koelkast: twee pauzerende agents gooien om de beurt ----------
const DART = { x: 10.52, y: 1.72, z: 0.06, r: 0.22 }; // tussen het prijzenbord en het prikbord
const DART_NUMBERS = [20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];
const DART_SPOTS = { oche: { x: 10.52, z: 2.45 }, wait: { x: 9.6, z: 3.05 } };
let dartGame = null, lastDarts = '';
const flyingDarts = [];
function drawDartboard(ctx, w) {
  const c = w / 2, R = w / 2 - 1, seg = (Math.PI * 2) / 20;
  ctx.clearRect(0, 0, w, w);
  ctx.fillStyle = '#1c1c24'; ctx.beginPath(); ctx.arc(c, c, R, 0, Math.PI * 2); ctx.fill();
  const wedge = (r, i, col) => { const a0 = -Math.PI / 2 + (i - 0.5) * seg; ctx.fillStyle = col; ctx.beginPath(); ctx.moveTo(c, c); ctx.arc(c, c, r, a0, a0 + seg); ctx.closePath(); ctx.fill(); };
  for (let i = 0; i < 20; i++) {
    const ring = i % 2 ? '#3fae7a' : '#d42a2a', base = i % 2 ? '#f4ecd8' : '#1c1c24';
    wedge(R * 0.8, i, ring); wedge(R * 0.74, i, base); wedge(R * 0.5, i, ring); wedge(R * 0.44, i, base);
  }
  ctx.fillStyle = '#3fae7a'; ctx.beginPath(); ctx.arc(c, c, R * 0.1, 0, Math.PI * 2); ctx.fill();
  ctx.fillStyle = '#d42a2a'; ctx.beginPath(); ctx.arc(c, c, R * 0.05, 0, Math.PI * 2); ctx.fill();
}
function buildDarts(parent) {
  cyl(parent, DART.r + 0.04, 0.04, '#2a1c12', DART.x, DART.y, 0.02, 24).rotation.x = Math.PI / 2; // houten achterplaat
  const { tex } = canvasTexture(96, 96, (ctx, w) => drawDartboard(ctx, w), true);
  const board = new THREE.Mesh(new THREE.CircleGeometry(DART.r, 32), new THREE.MeshLambertMaterial({ map: tex, emissive: '#ffffff', emissiveMap: tex, emissiveIntensity: 0.35 }));
  board.position.set(DART.x, DART.y, DART.z); parent.add(board);
  board.userData.pick = { kind: 'dartboard' }; wallPickables.push(board);
  box(parent, 0.5, 0.01, 0.04, '#e8e8e8', DART_SPOTS.oche.x, 0.006, DART_SPOTS.oche.z - 0.12, { cast: false }); // werplijn
}
function dartScore(dx, dy) { // dx, dy in meters vanaf het midden van het bord
  const f = Math.hypot(dx, dy) / DART.r;
  if (f > 0.8) return { pts: 0, text: 'mis' };
  if (f < 0.05) return { pts: 50, text: 'bull!' };
  if (f < 0.1) return { pts: 25, text: '25' };
  let ang = Math.atan2(dx, dy); if (ang < 0) ang += Math.PI * 2;
  const n = DART_NUMBERS[Math.round(ang / ((Math.PI * 2) / 20)) % 20];
  if (f >= 0.74) return { pts: n * 2, text: `dubbel ${n}` };
  if (f >= 0.44 && f < 0.5) return { pts: n * 3, text: `triple ${n}!` };
  return { pts: n, text: String(n) };
}
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) * 0.8;
function makeDart(color) {
  const g = new THREE.Group();
  box(g, 0.008, 0.008, 0.11, '#c8d0e0', 0, 0, 0); box(g, 0.004, 0.004, 0.03, '#555', 0, 0, -0.07);
  box(g, 0.035, 0.002, 0.03, color, 0, 0, 0.055, { cast: false }); box(g, 0.002, 0.035, 0.03, color, 0, 0, 0.055, { cast: false });
  scene.add(g); return g;
}
ACTIVITIES.darts = (a) => {
  const b = findPartner(a);
  if (!b || dartGame || !isFree('darts')) return ACTIVITIES.desk(a);
  startDarts(a, b);
};
const dartFace = (p) => faceTo(p, { x: DART.x, z: 0 });
function startDarts(a, b) {
  dartGame = { a, b, turn: a, score: new Map([[a, 0], [b, 0]]), round: 1, thrown: 0, visit: 0, phase: 'gather', wait: 25, t: 0, stuck: [] };
  reserved.set('darts', a.id);
  a.runSteps([{ kind: 'darts', busy: true, pos: { ...DART_SPOTS.oche }, face: dartFace(DART_SPOTS.oche), pose: 'stand', dur: 1e9, label: `speelt darts tegen ${shortName(b.session.name)}` }], 'loopt naar het dartbord');
  b.runSteps([{ kind: 'darts', busy: true, pos: { ...DART_SPOTS.wait }, face: dartFace(DART_SPOTS.wait), pose: 'stand', dur: 1e9, label: `speelt darts tegen ${shortName(a.session.name)}` }], 'loopt naar het dartbord');
  a.darts = b.darts = dartGame;
  tvEvent(new THREE.Vector3(DART.x, 0, 1.5));
}
function clearDarts(g) { for (const d of g.stuck) scene.remove(d); g.stuck = []; }
function endDarts() {
  const g = dartGame; if (!g) return;
  dartGame = null; reserved.delete('darts'); clearDarts(g);
  for (const f of flyingDarts.splice(0)) scene.remove(f.dart);
  for (const x of [g.a, g.b]) {
    if (x.darts !== g) continue;
    x.darts = null; x.pose = 'stand';
    if (x.step?.kind === 'darts') { x.steps = []; x.nextStep(); }
  }
}
function throwDart(g) {
  const p = g.turn, from = p.hand.getWorldPosition(new THREE.Vector3());
  // mikt op triple 20, met een flinke spreiding
  const ex = gauss() * 0.07, ey = 0.47 * DART.r + gauss() * 0.07;
  const to = new THREE.Vector3(DART.x + ex, DART.y + ey, DART.z + 0.05);
  const dart = makeDart(p.look.shirt);
  flyingDarts.push({ dart, from, to, t: 0, onLand: () => {
    if (dartGame !== g) { scene.remove(dart); return; }
    const s = dartScore(ex, ey);
    g.visit += s.pts; g.score.set(p, g.score.get(p) + s.pts); g.stuck.push(dart);
    if (s.pts >= 50 || s.text.startsWith('triple') || s.pts === 0) p.sayLine(s.text, 1.4);
  } });
  p.throwT = 0.3; g.thrown++;
}
function updateDartFlights(dt) {
  for (let i = flyingDarts.length - 1; i >= 0; i--) {
    const f = flyingDarts[i]; f.t = Math.min(1, f.t + dt / 0.38);
    f.dart.position.lerpVectors(f.from, f.to, f.t); f.dart.position.y += Math.sin(f.t * Math.PI) * 0.12;
    f.dart.lookAt(f.to.x, f.to.y, f.to.z + 1); // punt naar het bord
    if (f.t >= 1) { flyingDarts.splice(i, 1); f.onLand(); }
  }
}
function updateDarts(dt) {
  updateDartFlights(dt);
  const g = dartGame; if (!g) return;
  const { a, b } = g;
  if (!on('darts') || a.darts !== g || b.darts !== g || a.leaving || b.leaving || a.state !== 'coffee' || b.state !== 'coffee') return endDarts();
  for (const x of [a, b]) if (x.throwT > 0) x.throwT -= dt;
  if (g.phase === 'gather') {
    g.wait -= dt;
    if (g.wait <= 0) return endDarts();
    if (a.mode === 'act' && b.mode === 'act') { g.phase = 'throw'; g.t = 0; a.pose = 'dart'; }
    return;
  }
  g.t += dt;
  if (g.phase === 'throw') {
    if (g.thrown < 3 && g.t > 1.3) { throwDart(g); g.t = 0; }
    else if (g.thrown >= 3 && g.t > 1.0 && !flyingDarts.length) {
      // beurt klaar: totaal roepen, dan wisselen
      g.turn.sayLine(g.visit === 180 ? '180!!!' : `${g.visit}`, 2);
      bumpMax('dartsHigh', g.turn, g.visit);
      if (g.visit === 180) { g.turn.cheerT = 3; confetti(g.turn.root.position); }
      g.phase = 'swap'; g.t = 0;
    }
  } else if (g.phase === 'swap' && g.t > 1.6) {
    clearDarts(g);
    const done = g.turn, next = done === a ? b : a;
    if (done === b) g.round++;
    if (g.round > 3) return finishDarts(g);
    g.turn = next; g.thrown = 0; g.visit = 0; done.pose = 'stand';
    done.walkTo(DART_SPOTS.wait, 1.3, () => { done.mode = 'act'; done.heading = dartFace(DART_SPOTS.wait); });
    next.walkTo(DART_SPOTS.oche, 1.3, () => { next.mode = 'act'; next.heading = dartFace(DART_SPOTS.oche); next.pose = 'dart'; g.phase = 'throw'; g.t = 0; });
    g.phase = 'walk'; g.t = 0;
  } else if (g.phase === 'walk' && g.t > 15) { g.phase = 'throw'; g.t = 0; g.turn.mode = 'act'; g.turn.pose = 'dart'; }
}
function finishDarts(g) {
  const [a, b] = [g.a, g.b], sa = g.score.get(a), sb = g.score.get(b);
  lastDarts = `Laatste potje: ${shortName(a.session.name)} ${sa} – ${sb} ${shortName(b.session.name)}`;
  if (sa === sb) a.sayLine(`gelijk: ${sa}`, 2.2);
  else {
    const [win, lose] = sa > sb ? [a, b] : [b, a];
    win.cheerT = 2.5; win.sayLine(`gewonnen! ${Math.max(sa, sb)}–${Math.min(sa, sb)}`, 2.6); addXp(win, 6);
    bump('darts', win);
    setTimeout(() => lose.sayLine(pick(['volgende keer', 'goed gegooid', 'revanche!']), 2), 900);
  }
  endDarts();
}

// ---------- aquarium: een visje per gemergde PR van deze week (achter de hoekbank) ----------
const TANK = { x: 17.45, z: 8.35, y0: 0.82, h: 0.5, w: 0.4, l: 1.25 };
const FISH_COLORS = ['#ff8a3d', '#f5c542', '#3f7fd8', '#d84f6a', '#3fae7a', '#8a5cd8', '#7fc8ff', '#ff5fa2'];
let aquarium = null;
function demoFish() {
  const t = ['Fix de login', 'Nieuwe grafiek', 'Snellere export', 'Kleine fixes', 'Dark mode', 'Herschreven rapport'];
  return t.map((title, i) => ({ url: 'demo' + i, number: 1070 + i, title, repo: i % 3 ? 'dashboard' : 'api', size: [40, 180, 900, 60, 420, 2400][i] }));
}
function fishList() { return DEMO ? demoFish() : (dayData?.fish || []); }
function buildAquarium(parent) {
  const g = new THREE.Group(); g.position.set(TANK.x, 0, TANK.z); parent.add(g);
  box(g, TANK.w + 0.06, TANK.y0, TANK.l + 0.06, '#3a2416', 0, TANK.y0 / 2, 0);                                  // kastje
  box(g, TANK.w, 0.04, TANK.l, '#e8d6a0', 0, TANK.y0 + 0.02, 0, { cast: false });                              // zand
  const water = new THREE.MeshLambertMaterial({ color: '#4fa3d8', transparent: true, opacity: 0.28, depthWrite: false });
  const glass = box(g, TANK.w, TANK.h, TANK.l, '#000', 0, TANK.y0 + TANK.h / 2, 0, { material: water, cast: false });
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]]) box(g, 0.02, TANK.h, 0.02, '#1c1c24', x * TANK.w / 2, TANK.y0 + TANK.h / 2, z * TANK.l / 2, { cast: false });
  box(g, TANK.w + 0.04, 0.05, TANK.l + 0.04, '#1c1c24', 0, TANK.y0 + TANK.h + 0.025, 0);                     // deksel
  box(g, TANK.w - 0.06, 0.01, TANK.l - 0.1, '#000', 0, TANK.y0 + TANK.h - 0.005, 0, { material: glow('#bfe6ff', 0.9), cast: false });
  // waterplanten, een steen en een kasteeltje
  for (const [z, h] of [[-0.48, 0.3], [-0.4, 0.22], [0.45, 0.34], [0.36, 0.2], [0.05, 0.16]]) box(g, 0.03, h, 0.03, '#2f8f4a', 0.08, TANK.y0 + 0.04 + h / 2, z, { cast: false });
  box(g, 0.12, 0.06, 0.1, '#8a8a96', -0.08, TANK.y0 + 0.07, -0.15, { cast: false });
  box(g, 0.12, 0.14, 0.12, '#b8a07a', -0.07, TANK.y0 + 0.11, 0.22, { cast: false }); box(g, 0.04, 0.06, 0.12, '#b8a07a', -0.07, TANK.y0 + 0.21, 0.22, { cast: false });
  obstacles.push([TANK.x - TANK.w / 2 - 0.05, TANK.z - TANK.l / 2 - 0.05, TANK.x + TANK.w / 2 + 0.05, TANK.z + TANK.l / 2 + 0.05]);
  glass.userData.pick = { kind: 'aquarium' }; wallPickables.push(glass);
  const lamp = new THREE.PointLight('#cfefff', 0.9, 1.6, 1.5); lamp.position.set(-0.3, TANK.y0 + TANK.h - 0.05, 0); g.add(lamp);
  aquarium = { g, fish: new Map(), bubbleT: 0 };
}
function makeFish(p) {
  const col = FISH_COLORS[hash(String(p.url || p.number)) % FISH_COLORS.length], s = p.size > 800 ? 1.6 : p.size > 200 ? 1.15 : 0.8;
  const f = new THREE.Group();
  box(f, 0.025, 0.04, 0.07, col, 0, 0, 0, { cast: false });
  box(f, 0.006, 0.035, 0.03, shade(col, 0.8), 0, 0, -0.045, { cast: false });       // staart
  box(f, 0.027, 0.008, 0.008, '#1c1c24', 0, 0.008, 0.025, { cast: false });         // oogjes
  f.scale.setScalar(s);
  const fish = { m: f, p, x: rand(-0.12, 0.12), y: TANK.y0 + TANK.h + 0.1, z: rand(-0.5, 0.5), to: null, speed: rand(0.08, 0.16) / Math.sqrt(s), t: rand(0, 6) };
  aquarium.g.add(f);
  return fish;
}
function updateAquarium(dt) {
  if (!aquarium) return;
  aquarium.g.visible = on('aquarium');
  if (!on('aquarium')) return;
  // vissen bijwerken: nieuwe PR = een visje erbij (plons van boven), weg uit de lijst = weg
  const list = fishList().slice(-24), want = new Set(list.map((p) => p.url));
  for (const p of list) if (!aquarium.fish.has(p.url)) aquarium.fish.set(p.url, makeFish(p));
  for (const [url, f] of aquarium.fish) if (!want.has(url)) { aquarium.g.remove(f.m); aquarium.fish.delete(url); }
  const hx = TANK.w / 2 - 0.05, hz = TANK.l / 2 - 0.07;
  for (const f of aquarium.fish.values()) {
    if (!f.to || Math.hypot(f.to.x - f.x, f.to.y - f.y, f.to.z - f.z) < 0.03) f.to = { x: rand(-hx, hx), y: rand(TANK.y0 + 0.1, TANK.y0 + TANK.h - 0.08), z: rand(-hz, hz) };
    const dx = f.to.x - f.x, dy = f.to.y - f.y, dz = f.to.z - f.z, d = Math.hypot(dx, dy, dz) || 1;
    f.x += (dx / d) * f.speed * dt; f.y += (dy / d) * f.speed * dt * (f.y > TANK.y0 + TANK.h ? 4 : 1); f.z += (dz / d) * f.speed * dt;
    f.t += dt;
    f.m.position.set(f.x, f.y + Math.sin(f.t * 2) * 0.004, f.z);
    f.m.rotation.y = lerpAngle(f.m.rotation.y, Math.atan2(dx, dz), 1 - Math.exp(-dt * 4));
    f.m.children[1].rotation.y = Math.sin(f.t * 9) * 0.5; // staart wiebelt
  }
  aquarium.bubbleT -= dt;
  if (aquarium.bubbleT <= 0) {
    aquarium.bubbleT = rand(0.4, 1.2);
    spawn(TANK.x + rand(-0.1, 0.1), TANK.y0 + 0.06, TANK.z + rand(-0.4, 0.4), '#dff4ff', { vx: 0, vy: 0.25, vz: 0, life: 1.6, g: 0.05, size: 0.5 });
  }
}

// ---------- commitboom: een blaadje per commit van vandaag (in de hoek vooraan) ----------
let commitTree = null;
const commitCount = () => (DEMO ? 9 : dayData?.commits?.count || 0);
const commitLast = () => (DEMO ? [{ subject: 'Fix de login' }] : dayData?.commits?.last || []);
function buildCommitTree(parent) {
  const x = DIVX, z = FD - 0.55; // waar eerst de plant bij de pooltafel stond
  const g = new THREE.Group(); g.position.set(x, 0, z); parent.add(g);
  box(g, 0.4, 0.34, 0.4, '#b8643a', 0, 0.17, 0); box(g, 0.44, 0.05, 0.44, '#9a5230', 0, 0.335, 0); box(g, 0.34, 0.02, 0.34, '#4a3020', 0, 0.345, 0, { cast: false });
  const trunk = new THREE.Mesh(new THREE.BoxGeometry(0.06, 1, 0.06).translate(0, 0.5, 0), mat('#6b4423')); trunk.position.y = 0.35; trunk.castShadow = true; g.add(trunk);
  // bordje in de pot met het aantal
  const sign = canvasTexture(48, 24, () => {});
  const signMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.22, 0.11), new THREE.MeshBasicMaterial({ map: sign.tex }));
  signMesh.position.set(0.15, 0.52, 0.15); signMesh.rotation.y = Math.PI / 4; g.add(signMesh);
  box(g, 0.015, 0.12, 0.015, '#6b4423', 0.13, 0.4, 0.13, { cast: false }); // stokje onder het bordje
  const leaves = [];
  for (let i = 0; i < 48; i++) {
    const a = i * 2.39996, y = 0.5 + i * 0.026, r = 0.07 + 0.05 * ((i * 7) % 5) / 4 + Math.min(0.08, i * 0.003);
    const m = box(g, 0.1, 0.05, 0.1, ['#3fae7a', '#2f8f4a', '#5fd35f', '#46b85a'][i % 4], Math.cos(a) * r, y, Math.sin(a) * r, { cast: false });
    m.rotation.y = a; m.scale.setScalar(0.01); leaves.push({ m, s: 0 });
  }
  const pick = { kind: 'commitTree' };
  g.traverse((m) => { if (m.isMesh) { m.userData.pick = pick; wallPickables.push(m); } });
  obstacles.push([x - 0.25, z - 0.25, x + 0.25, z + 0.25]);
  WALL_ITEMS.commitTree.center.set(x, 0.7, z);
  commitTree = { g, trunk, leaves, sign, shown: -1 };
}
function updateCommitTree(dt) {
  if (!commitTree) return;
  const n = on('commitTree') ? Math.min(48, commitCount()) : 14; // uit: gewoon een plant
  if (n !== commitTree.shown) {
    const { ctx, tex } = commitTree.sign; commitTree.shown = n;
    ctx.fillStyle = '#e8d6a0'; ctx.fillRect(0, 0, 48, 24); ctx.fillStyle = '#4a3020'; ctx.font = 'bold 16px Consolas, monospace'; ctx.textAlign = 'center';
    ctx.fillText(on('commitTree') ? String(commitCount()) : '', 24, 18); tex.needsUpdate = true;
  }
  const trunkH = 0.2 + Math.min(48, Math.max(n, 3)) * 0.026;
  commitTree.trunk.scale.y += (trunkH - commitTree.trunk.scale.y) * (1 - Math.exp(-dt * 2));
  commitTree.leaves.forEach((l, i) => {
    const want = i < n ? 1 : 0;
    l.s += (want - l.s) * (1 - Math.exp(-dt * (want ? 3 : 6)));
    l.m.scale.setScalar(Math.max(0.01, l.s * (1 + (want && l.s < 0.95 ? Math.sin(l.s * Math.PI) * 0.4 : 0)))); // nieuw blaadje: popt even op
  });
}

// ---------- pizzabezorger: bij een merge komt er pizza en wie pauze heeft eet mee ----------
const PIZZA_TABLE = { x: 15.0, z: 3.2 };
const PIZZA_DROP = { x: 15.0, z: 2.2 };
let courier = null, pizzaBoxes = null, pizzaUntil = 0;
const ITEM_SLICE = (parent) => {
  const g = new THREE.Group();
  box(g, 0.12, 0.012, 0.09, '#e0a050', 0, 0, 0); box(g, 0.11, 0.008, 0.07, '#f5c542', 0, 0.009, 0.005, { cast: false });
  for (const [x, z] of [[-0.03, 0], [0.02, 0.02], [0.03, -0.015]]) box(g, 0.02, 0.006, 0.02, '#d42a2a', x, 0.015, z, { cast: false });
  parent.add(g); return g;
};
function makePizzaBoxes() {
  const g = new THREE.Group();
  for (let i = 0; i < 3; i++) {
    box(g, 0.38, 0.045, 0.38, '#e8d8b0', 0, i * 0.05, 0, { cast: false });
    box(g, 0.12, 0.005, 0.12, '#d42a2a', 0, i * 0.05 + 0.025, 0, { cast: false });
  }
  scene.add(g); return g;
}
class Courier {
  constructor(forName) {
    this.id = 'pizza-' + Date.now(); this.session = null; this.forName = forName;
    this.look = { ...lookFor(this.id), shirt: '#d42a2a', pants: '#2a2a36' };
    Agent.prototype.build.call(this);
    this.root.position.set(0.95, 0, 0.45);
    this.pose = 'walk'; this.speed = 1.7; this.walkPhase = 0; this.heading = 0; this.item = null; this.say = null; this.mode = 'walk'; this.carry = true;
    this.boxes = makePizzaBoxes(); scene.remove(this.boxes); this.root.add(this.boxes); this.boxes.position.set(0, 0.92, 0.3);
    this.path = nav.path({ x: 0.95, z: 0.45 }, PIZZA_DROP); this.phase = 'in'; this.t = 0;
  }
  update(dt, t) {
    const pos = this.root.position;
    if (this.mode === 'walk') {
      const p = this.path[0];
      if (!p) { this.mode = 'stand'; this.pose = 'stand'; this.t = 0; }
      else {
        const dx = p.x - pos.x, dz = p.z - pos.z, dist = Math.hypot(dx, dz), step = this.speed * dt;
        if (dist <= step) { pos.x = p.x; pos.z = p.z; this.path.shift(); } else { pos.x += (dx / dist) * step; pos.z += (dz / dist) * step; this.heading = Math.atan2(dx, dz); }
      }
    } else if (this.phase === 'in') { // aangekomen: dozen op tafel, iedereen roepen
      this.heading = faceTo(pos, PIZZA_TABLE); this.t += dt;
      if (this.t > 0.8) {
        this.root.remove(this.boxes); scene.add(this.boxes); this.boxes.position.set(15.0, 0.78, 2.88); this.boxes.rotation.y = 0.2;
        pizzaBoxes = this.boxes; pizzaUntil = performance.now() + 120000; this.carry = false;
        callForPizza(this.forName);
        this.phase = 'out'; this.mode = 'walk'; this.pose = 'walk'; this.path = nav.path({ x: pos.x, z: pos.z }, { x: 0.95, z: 0.45 });
      }
    } else if (this.phase === 'out') { this.phase = 'gone'; }
    this.root.rotation.y = lerpAngle(this.root.rotation.y, this.heading, 1 - Math.exp(-dt * 12));
    Agent.prototype.applyPose.call(this, dt, t);
  }
  dispose() { scene.remove(this.root); }
}
function orderPizza(forAgent) {
  if (!on('pizza') || courier || pizzaBoxes) return;
  courier = new Courier(forAgent?.session?.name || '');
  forAgent?.sayLine?.('pizza besteld! 🍕', 2.4);
}
const pizzaFree = (a) => a.state === 'coffee' && !a.leaving && !a.pong && !a.pool && !a.darts && !a.dice && a.sub !== 'sleep' && !a.toSleep && !(a.step && a.step.busy);
const PIZZA_STAND = [{ x: 14.35, z: 2.45 }, { x: 15.65, z: 2.45 }];
let pizzaForName = '';
function callForPizza(forName) {
  pizzaForName = forName;
  const eaters = drill ? [] : [...agents.values()].filter(pizzaFree).slice(0, 5);
  eaters.forEach((a, i) => eatPizza(a, i));
  tvEvent(new THREE.Vector3(PIZZA_TABLE.x, 0, PIZZA_TABLE.z));
}
ACTIVITIES.pizza = (a) => eatPizza(a, Math.floor(Math.random() * 2));
function eatPizza(a, i) {
  const forName = pizzaForName;
  {
    const stool = freeStool();
    const step = { pose: stool ? 'eat' : 'drink', dur: rand(10, 16), busy: true, label: 'eet pizza',
      onStart: (ag) => { ag.lastPizza = performance.now(); ag.dropItem(); ag.item = ITEM_SLICE(ag.hand); ag.itemKind = 'snack'; ag.item.position.set(0, 0, 0.06); ag.item.rotation.x = -0.4; bump('snack', ag);
        if (Math.random() < 0.7) ag.sayLine(pick(['pizza! 🍕', 'op de merge!', 'wie heeft er besteld?', `dank je ${shortName(forName) || 'baas'}!`, 'mmm, salami']), 2.2); },
      onEnd: (ag) => { ag.dropItem(); if (Math.random() < 0.5) dropLitter(ag.root.position.x + rand(-0.2, 0.2), ag.root.position.z + rand(-0.2, 0.2), '#e0a050'); } };
    if (stool) step.spot = stool;
    else { const p = PIZZA_STAND[i % 2]; step.pos = { ...p }; step.face = faceTo(p, PIZZA_TABLE); }
    a.runSteps([step], 'loopt naar de pizza');
  }
}
function updatePizza(dt, t) {
  if (courier) {
    courier.update(dt, t);
    if (courier.phase === 'gone' && courier.mode !== 'walk') { courier.dispose(); courier = null; }
    else if (!on('pizza')) { courier.dispose(); courier = null; }
  }
  if (pizzaBoxes && (performance.now() > pizzaUntil || !on('pizza'))) { scene.remove(pizzaBoxes); pizzaBoxes = null; }
}

// ---------- papieren vliegtuigjes: wie pauze heeft vouwt er een en gooit hem naar een collega ----------
const planes = [];
function makePlane() {
  const g = new THREE.Group(), white = '#f4f4ee';
  box(g, 0.018, 0.02, 0.16, white, 0, 0, 0, { cast: false });
  const wl = box(g, 0.08, 0.004, 0.12, white, -0.045, 0.008, -0.015, { cast: false }); wl.rotation.z = 0.25;
  const wr = box(g, 0.08, 0.004, 0.12, white, 0.045, 0.008, -0.015, { cast: false }); wr.rotation.z = -0.25;
  g.scale.setScalar(1.7); scene.add(g); return g;
}
function planeTarget(a) {
  const others = [...agents.values()].filter((b) => b !== a && !b.leaving && b.root.position.distanceTo(a.root.position) > 1.5 && b.root.position.distanceTo(a.root.position) < 7);
  return others.length ? pick(others) : null;
}
ACTIVITIES.plane = (a) => {
  const b = planeTarget(a);
  if (!b) return ACTIVITIES.desk(a);
  const here = { x: a.root.position.x, z: a.root.position.z };
  let t = 0, thrown = false;
  a.runSteps([{ pos: here, face: faceTo(here, b.root.position), pose: 'operate', dur: 4, busy: true, label: `gooit een vliegtuigje naar ${shortName(b.session.name)}`,
    tick: (ag, dt) => {
      t += dt; ag.heading = faceTo(ag.root.position, b.root.position);
      if (!thrown && t > 1.8) { thrown = true; ag.pose = 'throw'; ag.swingT = 0.35; launchPlane(ag, b); if (Math.random() < 0.5) ag.sayLine(pick(['vang!', 'luchtpost!', 'pssst', 'hup!']), 1.4); }
    } }], 'vouwt een vliegtuigje');
};
function launchPlane(from, to) {
  const start = from.hand.getWorldPosition(new THREE.Vector3());
  const hit = Math.random() < 0.25; // soms precies tegen het hoofd
  const tp = to.root.position;
  let land = hit ? { x: tp.x + rand(-0.15, 0.15), z: tp.z + rand(-0.15, 0.15) } : { x: tp.x + rand(-0.8, 0.8), z: tp.z + rand(-0.8, 0.8) };
  const [ix, iz] = nav.cellOf(land.x, land.z);
  if (!nav.free(ix, iz)) land = { x: tp.x, z: tp.z };
  const end = new THREE.Vector3(land.x, hit ? 1.55 : 0.01, land.z);
  planes.push({ m: makePlane(), from: start, to: end, t: 0, dur: start.distanceTo(end) / 2.6 + 0.4, hit, target: to, prev: start.clone() });
}
function updatePlanes(dt) {
  for (let i = planes.length - 1; i >= 0; i--) {
    const p = planes[i];
    p.t = Math.min(1, p.t + dt / p.dur);
    const pos = new THREE.Vector3().lerpVectors(p.from, p.to, p.t);
    pos.y += Math.sin(p.t * Math.PI) * 0.6 + Math.sin(p.t * 14) * 0.03; // boogje en wiebelen
    p.m.position.copy(pos);
    const dir = pos.clone().sub(p.prev); if (dir.lengthSq() > 1e-8) p.m.lookAt(pos.clone().add(dir));
    p.prev.copy(pos);
    if (p.t >= 1) {
      planes.splice(i, 1);
      if (p.hit && p.target && !p.target.leaving) { p.target.sayLine(pick(['au!', 'hé!', 'wie was dat?', 'haha']), 1.6); p.m.position.y = 0.01; p.m.position.x += rand(-0.25, 0.25); }
      p.m.rotation.set(0, Math.random() * Math.PI * 2, 0); p.m.position.y = 0.012; // plat op de vloer
      if (on('roomba')) { litter.push(p.m); if (litter.length > 350) scene.remove(litter.shift()); }
      else setTimeout(() => scene.remove(p.m), 20000);
    }
  }
}
function updateFun(dt, t) {
  updateAquarium(dt); updateCommitTree(dt); updatePrBoard(dt); updatePizza(dt, t); updatePlanes(dt); updateDrill(dt, t); updatePanic();
}

// ---------- brandoefening: limiet op 100% → zwaailichten en iedereen naar de verzamelplaats tot de reset ----------
let drill = false, drillParts = null, drillChat = 0;
const DRILL_TEST = new URLSearchParams(location.search).has('drill'); // ?drill: oefening zonder volle limiet
const drillSlots = new Map(); // agent-id -> plek in de rij
function drillSpot(i) { return { x: 0.75 + (i % 8) * 0.55, z: i < 8 ? 1.0 : 1.55 }; }
function drillLimit() { // het venster dat vol zit (5 uur of week), of null
  const l = dayData?.limits;
  if (DRILL_TEST) return { label: '5-uursvenster', resets_at: Date.now() / 1000 + 3600 };
  if (l?.five_hour?.used_percentage >= 100) return { label: '5-uursvenster', ...l.five_hour };
  if (l?.seven_day?.used_percentage >= 100) return { label: 'weeklimiet', ...l.seven_day };
  return null;
}
Agent.prototype.goDrill = function () {
  this.cancelActivity(); this.dropItem(); this.sub = null;
  if (!drillSlots.has(this.id)) drillSlots.set(this.id, drillSlots.size);
  const spot = drillSpot(drillSlots.get(this.id));
  this.activity = 'loopt naar de verzamelplaats';
  this.walkTo(spot, 2.4, () => { this.mode = 'idle'; this.pose = 'stand'; this.heading = Math.PI * 0.75; this.activity = 'staat bij de verzamelplaats'; });
};
function buildDrill(parent) {
  const beacons = [];
  for (const [x, y, z, ry] of [[1.85, 2.68, 0.1, 0], [10.52, 2.62, 0.1, 0], [0.1, 2.68, 6.0, Math.PI / 2]]) {
    const g = new THREE.Group(); g.position.set(x, y, z); g.rotation.y = ry; parent.add(g);
    box(g, 0.16, 0.05, 0.12, '#2a2a2a', 0, -0.08, 0, { cast: false });
    const domeMat = glow('#ff2a2a', 0.2);
    box(g, 0.12, 0.12, 0.1, '#000', 0, 0.0, 0.02, { material: domeMat, cast: false });
    const beam = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 0.35), new THREE.MeshBasicMaterial({ color: '#ff3030', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.set(0, 0, 0.02); const spin = new THREE.Group(); spin.add(beam); beam.position.x = 0.8; g.add(spin);
    beacons.push({ g, domeMat, spin });
  }
  // bordje "verzamelplaats" op de linkermuur, tussen de posters bij de deur
  const sign = canvasTexture(64, 40, (ctx) => {
    ctx.fillStyle = '#1f9a4a'; ctx.fillRect(0, 0, 64, 40); ctx.fillStyle = '#fff';
    for (let i = 0; i < 4; i++) { const x = 8 + i * 8; ctx.fillRect(x, 8, 4, 4); ctx.fillRect(x - 1, 13, 6, 9); } // vier poppetjes
    ctx.fillRect(42, 14, 14, 4); ctx.fillRect(50, 10, 3, 12); ctx.fillRect(53, 12, 3, 8); // pijl
    ctx.font = 'bold 8px Consolas, monospace'; ctx.textAlign = 'center'; ctx.fillText('VERZAMEL', 32, 31); ctx.fillText('PLAATS', 32, 38);
  });
  const signMesh = plane(parent, 0.42, 0.26, new THREE.MeshBasicMaterial({ map: sign.tex }), 0.053, 2.5, 1.58, 0, Math.PI / 2);
  const light = new THREE.PointLight('#ff2020', 0, 40, 1.2); light.position.set(FW / 2, 2.6, FD / 2); parent.add(light);
  drillParts = { beacons, signMesh, light };
  for (const b of beacons) b.g.visible = false;
  signMesh.visible = false;
}
const drillBanner = Object.assign(document.createElement('div'), { hidden: true });
drillBanner.style.cssText = 'position:fixed;bottom:16px;left:560px;right:16px;max-width:720px;z-index:30;background:#b01818;color:#fff;font:bold 14px Consolas,monospace;padding:8px 14px;border:3px solid #ffd27a;box-shadow:0 4px 0 #000a;text-align:center;pointer-events:none';
document.body.append(drillBanner);
function startDrill() {
  drill = true; drillSlots.clear();
  endPong(); endPool(); endDarts();
  const list = [...agents.values()].filter((a) => !a.leaving).sort((a, b) => a.deskIndex - b.deskIndex);
  list.forEach((a) => a.goDrill());
  const lead = list[0];
  if (lead) setTimeout(() => lead.sayLine('brandoefening! iedereen naar buiten!', 2.6), 600);
  tvEvent(new THREE.Vector3(2.5, 0, 1.2), 15000);
}
function endDrill() {
  drill = false; drillSlots.clear();
  for (const a of agents.values()) {
    if (a.leaving) continue;
    a.followState(true);
    if (Math.random() < 0.5) a.sayLine(pick(['weer aan de slag!', 'eindelijk', 'reset!', 'tokens!']), 2);
  }
}
function updateDrill(dt, t) {
  if (!drillParts) return;
  const lim = on('drill') ? drillLimit() : null;
  if (!!lim !== drill) lim ? startDrill() : endDrill();
  const { beacons, signMesh, light } = drillParts;
  for (const b of beacons) {
    b.g.visible = drill;
    if (drill) { b.spin.rotation.y += dt * 7; b.domeMat.emissiveIntensity = 0.9 + Math.sin(t * 14) * 0.5; }
  }
  signMesh.visible = drill;
  light.intensity = drill ? 1.0 + Math.max(0, Math.sin(t * 7)) * 2.6 : 0;
  drillBanner.hidden = !drill;
  if (drill) {
    const at = lim.resets_at ? new Date(lim.resets_at * 1000).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' }) : '';
    const left = lim.resets_at ? ago(Math.max(0, lim.resets_at * 1000 - Date.now())) : '';
    drillBanner.textContent = `🚨 Brandoefening: je ${lim.label} zit op 100%${at ? `. Iedereen staat buiten tot de reset om ${at} (nog ${left})` : ''}`;
    drillChat -= dt;
    if (drillChat <= 0) {
      drillChat = rand(5, 9);
      const here = [...agents.values()].filter((a) => !a.leaving && a.mode === 'idle');
      if (here.length) pick(here).sayLine(pick(['is dit echt?', 'ik zat net in een flow', 'wie heeft alle tokens op?', 'iedereen er?', 'koud hier', 'nog even wachten…', 'tel je mee?']), 2.2);
    }
  }
}

// ---------- de kat aaien of ermee spelen ----------
const PLAY_AT = { x: 14.85, z: 8.5 }; // op het kleed in de lounge
const yarn = new THREE.Mesh(new THREE.SphereGeometry(0.05, 8, 6), new THREE.MeshLambertMaterial({ color: '#d84f6a' }));
yarn.castShadow = true; yarn.visible = false; scene.add(yarn);
const catIdle = () => cat && cat.mode === 'sleep' && isFree('cat');
ACTIVITIES.cat = (a) => {
  if (!catIdle()) return ACTIVITIES.desk(a);
  if (Math.random() < 0.45) playWithCat(a); else petCat(a);
};
function petCat(a) {
  const s = cat.spot, top = s.top;
  let spot = { x: s.floor.x, z: s.floor.z };
  if (Math.hypot(spot.x - top.x, spot.z - top.z) < 0.3) { // ligt hij op de vloer: er vlak naast gaan staan
    const d = new THREE.Vector2(FW / 2 - top.x, FD / 2 - top.z).normalize(); spot = { x: top.x + d.x * 0.5, z: top.z + d.y * 0.5 };
  }
  SPOT.cat = { ...spot, face: faceTo(spot, top) };
  a.runSteps([{ spot: 'cat', pose: 'pet', dur: rand(6, 9), busy: true, label: 'aait de kat',
    onStart: (ag) => {
      if (cat.spot !== s || cat.mode !== 'sleep') { ag.actTimer = 0; return; } // kat is al weg
      ag.catH = top.y; bump('cat', ag); ag.sayLine(pick(['hoi poes', 'wie is er lief?', 'goed geslapen?', 'poes poes']), 2);
    },
    tick(ag) { if (on('cat') && cat.spot === s && cat.mode === 'sleep') cat.petT = 0.6; else ag.actTimer = 0; },
    onEnd: (ag) => { addXp(ag, 2); if (Math.random() < 0.6) ag.sayLine(pick(['zo zacht', 'lieve kat', 'hij spint!']), 2); } }], 'loopt naar de kat');
}
function playWithCat(a) {
  SPOT.cat = { ...PLAY_AT, face: -Math.PI / 2 };
  const game = { rounds: 0, phase: 'wait', wait: 25, delay: 0 };
  a.runSteps([{ spot: 'cat', kind: 'catplay', pose: 'stand', dur: 1e9, busy: true, label: 'speelt met de kat',
    onStart: (ag) => {
      if (cat.mode !== 'sleep') { ag.actTimer = 0; return; }
      ag.sayLine(pick(['poes! kom spelen!', 'pss pss pss', 'kijk eens wat ik heb!']), 2.2);
      const c = { x: PLAY_AT.x - 0.75, z: PLAY_AT.z };
      catGo({ name: 'play', play: true, top: { ...c, y: 0 }, floor: c, face: Math.PI / 2 });
    },
    tick(ag, dt) { updateCatPlay(game, ag, dt); },
    onEnd: (ag) => endCatPlay(game, ag), onCancel: (ag) => endCatPlay(game, ag) }], 'roept de kat');
}
function yarnTarget(ag) {
  for (let i = 0; i < 8; i++) {
    const ang = ag.root.rotation.y + rand(-1, 1), d = rand(0.9, 1.6);
    const p = { x: ag.root.position.x + Math.sin(ang) * d, z: ag.root.position.z + Math.cos(ang) * d };
    const [ix, iz] = nav.cellOf(p.x, p.z);
    if (nav.free(ix, iz)) return p;
  }
  return { x: ag.root.position.x - 0.8, z: ag.root.position.z };
}
function rollYarn(game, from, to, dur, phase) {
  game.roll = { from: from.clone(), to: new THREE.Vector3(to.x, 0.05, to.z), t: 0, dur };
  game.phase = phase; yarn.visible = true;
}
function updateCatPlay(game, ag, dt) {
  if (!on('cat')) { ag.actTimer = 0; return; } // kat uitgezet in de instellingen: spel stopt
  if (cat.mode === 'play') ag.heading = faceTo(ag.root.position, cat.g.position);
  if (game.phase === 'wait') {
    game.wait -= dt;
    if (game.wait <= 0) { ag.actTimer = 0; return; }
    if (cat.mode === 'play' && !(cat.pounceT > 0)) { game.phase = 'throw'; game.delay = 0.5; }
    return;
  }
  if (game.phase === 'throw') {
    game.delay -= dt;
    if (game.delay > 0) return;
    ag.pose = 'throw'; ag.swingT = 0.35;
    rollYarn(game, ag.hand.getWorldPosition(new THREE.Vector3()), yarnTarget(ag), 0.85, 'roll');
    if (Math.random() < 0.7) ag.sayLine(pick(['pak hem!', 'daar!', 'hup!', 'vang!']), 1.4);
    cat.watch = null; cat.chase = yarn.position;
    cat.onCatch = () => { // terugtikken naar het poppetje
      const back = ag.root.position.clone().add(new THREE.Vector3(Math.sin(ag.root.rotation.y) * 0.3, 0, Math.cos(ag.root.rotation.y) * 0.3));
      rollYarn(game, yarn.position, back, 1.0, 'back');
      cat.watch = ag.root.position;
    };
    return;
  }
  if (game.phase === 'roll' || game.phase === 'back') {
    const r = game.roll; r.t = Math.min(1, r.t + dt / r.dur);
    yarn.position.lerpVectors(r.from, r.to, r.t);
    yarn.position.y = THREE.MathUtils.lerp(r.from.y, 0.05, Math.min(1, r.t * 2)) + Math.abs(Math.sin(r.t * Math.PI * 3)) * 0.1 * (1 - r.t);
    yarn.rotation.x += dt * 12;
    if (game.phase === 'back' && r.t >= 1) {
      game.rounds++;
      if (game.rounds >= 3) { ag.sayLine(pick(['goed gespeeld, poes', 'moe hè?', 'zo, genoeg']), 2.2); ag.actTimer = 0; }
      else { game.phase = 'throw'; game.delay = 1.0; ag.pose = 'stand'; }
    }
  }
}
function endCatPlay(game, ag) {
  yarn.visible = false;
  if (cat && cat.mode === 'play') {
    cat.chase = null; cat.watch = null; cat.onCatch = null;
    catGo(); // moe: ergens anders gaan slapen
  }
  if (game.rounds) addXp(ag, 3);
}

function roombaActive() {
  if (qs.has('roomba')) return true;
  const h = new Date().getHours();
  return h >= 18 || h < 7 || litter.length > 150;
}
function updateRoomba(dt, t) {
  if (!roomba || !nav) return;
  roomba.g.visible = on('roomba');
  if (!on('roomba')) return;
  const r = roomba, pos = r.g.position;
  // aangezet met de knop (na geknoei): rijdt meteen uit, eerst naar de knoeiboel
  const manual = (r.manualUntil || 0) > performance.now();
  if (manual && !spills.length && !litter.length) r.manualUntil = 0;
  const active = (manual && (spills.length || litter.length)) || (roombaActive() && (litter.length || spills.length));
  r.led.emissive.set(active ? ((t * 3) % 2 < 1 ? '#5fd35f' : '#1a4a1a') : '#3a6aff');
  if (!r.path.length) {
    if (active) {
      let best = null, bd = Infinity;
      const pool = spills.length ? spills.map((s) => s.g) : litter; // knoeiboel gaat voor
      for (const l of pool) { const d = (l.position.x - pos.x) ** 2 + (l.position.z - pos.z) ** 2; if (d < bd) { bd = d; best = l; } }
      if (best) r.path = nav.path({ x: pos.x, z: pos.z }, { x: best.position.x, z: best.position.z });
    } else if (Math.hypot(pos.x - DOCK.x, pos.z - DOCK.z) > 0.1) r.path = nav.path({ x: pos.x, z: pos.z }, DOCK);
  }
  for (let i = spills.length - 1; i >= 0; i--) {
    const s = spills[i];
    if ((s.g.position.x - pos.x) ** 2 + (s.g.position.z - pos.z) ** 2 < 0.38 * 0.38) {
      scene.remove(s.g); spills.splice(i, 1);
      if (!spills.length) r.path = []; // klaar: opnieuw kiezen (rest opzuigen of terug naar het dock)
    }
  }
  const p = r.path[0];
  if (p) {
    const dx = p.x - pos.x, dz = p.z - pos.z, dist = Math.hypot(dx, dz), step = 0.5 * dt;
    if (dist <= step) { pos.x = p.x; pos.z = p.z; r.path.shift(); } else { pos.x += (dx / dist) * step; pos.z += (dz / dist) * step; r.heading = Math.atan2(dx, dz); }
  }
  r.g.rotation.y = lerpAngle(r.g.rotation.y, r.heading + Math.sin(t * 6) * (p ? 0.08 : 0), 1 - Math.exp(-dt * 6));
  // opzuigen wat binnen bereik ligt
  for (let i = litter.length - 1; i >= 0; i--) {
    const l = litter[i];
    if ((l.position.x - pos.x) ** 2 + (l.position.z - pos.z) ** 2 < 0.3 * 0.3) { scene.remove(l); litter.splice(i, 1); }
  }
}

// ---------- Nederlandse feestdagen ----------
function easter(y) {
  const a = y % 19, b = Math.floor(y / 100), c = y % 100, d = Math.floor(b / 4), e = b % 4, f = Math.floor((b + 8) / 25), g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30, i = Math.floor(c / 4), k = c % 4, l = (32 + 2 * e + 2 * i - h - k) % 7, m = Math.floor((a + 11 * h + 22 * l) / 451);
  return new Date(y, Math.floor((h + l - 7 * m + 114) / 31) - 1, ((h + l - 7 * m + 114) % 31) + 1);
}
function holidayNow(d = new Date()) {
  if (qs.get('holiday')) return qs.get('holiday');
  if (!on('holidays')) return null;
  const m = d.getMonth(), day = d.getDate();
  if ((m === 10 && day >= 20) || (m === 11 && day <= 5)) return 'sint';
  if ((m === 11 && day === 31) || (m === 0 && day === 1)) return 'oudnieuw';
  const kd = new Date(d.getFullYear(), 3, 27); if (kd.getDay() === 0) kd.setDate(26);
  if (m === 3 && day === kd.getDate()) return 'koning';
  const diff = Math.round((new Date(d.getFullYear(), m, day) - easter(d.getFullYear())) / 864e5);
  if (diff >= -2 && diff <= 1) return 'pasen';
  return null;
}
let holiday = holidayNow(), holidayGroups = {};
function letterTexture(ch) {
  return canvasTexture(64, 64, (ctx) => {
    ctx.clearRect(0, 0, 64, 64); ctx.font = 'bold 60px Georgia, serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = '#3a1f0e'; ctx.fillText(ch, 34, 36); ctx.fillStyle = '#6b3a1a'; ctx.fillText(ch, 32, 34);
  }).tex;
}
function bowl(parent, x, y, z, color, n = 9, r = 0.022) {
  const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g);
  cyl(g, 0.11, 0.05, '#f4f4f4', 0, 0.025, 0, 12);
  for (let i = 0; i < n; i++) { const b = new THREE.Mesh(new THREE.SphereGeometry(r, 6, 5), mat(color)); b.position.set(Math.sin(i * 2.4) * 0.06 * (i % 3) / 2, 0.06 + (i % 2) * 0.015, Math.cos(i * 2.4) * 0.06 * (i % 3) / 2); g.add(b); }
  return g;
}
function buildHolidays(parent) {
  holidayGroups = {};
  // Sinterklaas: pepernoten, schoentjes met een wortel bij de deur (chocoladeletters per bureau komen bij de bureaus)
  const sint = new THREE.Group(); parent.add(sint);
  bowl(sint, 15.2, 0.78, 3.0, '#a0622a', 12, 0.018); bowl(sint, 15.0, 0.4, 7.5, '#a0622a', 12, 0.018);
  for (const [x, c] of [[1.75, '#5a3a22'], [1.95, '#2a2a3a'], [2.15, '#8b2f1f']]) {
    box(sint, 0.1, 0.07, 0.22, c, x, 0.035, 1.25); box(sint, 0.03, 0.03, 0.16, '#ff8a00', x, 0.09, 1.25);
  }
  holidayGroups.sint = sint;
  // Koningsdag: oranje vlaggetjes langs de muren en tompoucen op tafel
  const koning = new THREE.Group(); parent.add(koning);
  const flagCols = ['#ff8a00', '#ff8a00', '#d42a2a', '#f4f4f4', '#1f4fbf'];
  for (let x = 0.4, i = 0; x < FW - 0.3; x += 0.42, i++) { const f = box(koning, 0.2, 0.18, 0.01, flagCols[i % 5], x, 2.6 - Math.abs(Math.sin(x * 1.3)) * 0.06, 0.09, { cast: false }); f.scale.y = 1; }
  for (let z = 0.4, i = 0; z < FD - 0.3; z += 0.42, i++) box(koning, 0.01, 0.18, 0.2, flagCols[(i + 2) % 5], 0.09, 2.6 - Math.abs(Math.sin(z * 1.3)) * 0.06, z, { cast: false });
  for (let i = 0; i < 3; i++) { const t = new THREE.Group(); t.position.set(14.8 + i * 0.14, 0.79, 3.35); koning.add(t); box(t, 0.1, 0.02, 0.05, '#e8c89a', 0, 0.01, 0); box(t, 0.1, 0.025, 0.05, '#f5d96a', 0, 0.032, 0); box(t, 0.1, 0.01, 0.05, '#ff8fb0', 0, 0.05, 0); }
  holidayGroups.koning = koning;
  // Oud en nieuw: oliebollen met poedersuiker (vuurwerk komt in het raam)
  const oud = new THREE.Group(); parent.add(oud);
  const ob = bowl(oud, 15.2, 0.78, 3.05, '#8a4a1f', 8, 0.035);
  for (const b of ob.children.slice(1)) { const s = new THREE.Mesh(new THREE.SphereGeometry(0.036, 6, 5), new THREE.MeshLambertMaterial({ color: '#ffffff', transparent: true, opacity: 0.35 })); s.position.copy(b.position); s.position.y += 0.004; ob.add(s); }
  holidayGroups.oudnieuw = oud;
  // Pasen: mandje met gekleurde eieren
  const pasen = new THREE.Group(); parent.add(pasen);
  const basket = new THREE.Group(); basket.position.set(15.0, 0.4, 7.5); pasen.add(basket);
  cyl(basket, 0.14, 0.08, '#c58b4f', 0, 0.04, 0, 10); box(basket, 0.02, 0.18, 0.26, '#a0693a', 0, 0.14, 0);
  ['#ff7aa8', '#7fc8ff', '#f5c542', '#9fe39f', '#c89fff'].forEach((c, i) => { const e = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), mat(c)); e.scale.y = 1.3; e.position.set(Math.sin(i * 1.3) * 0.07, 0.1, Math.cos(i * 1.3) * 0.07); basket.add(e); });
  holidayGroups.pasen = pasen;
  applyHoliday();
}
function applyHoliday() {
  for (const [k, g] of Object.entries(holidayGroups)) g.visible = holiday === k;
  for (const a of agents.values()) a.buildHat();
}
// vuurwerk in het raam met oud en nieuw
function drawFireworks(ctx, w, h) {
  if (holiday !== 'oudnieuw') return;
  const t = performance.now() / 1000;
  for (let k = 0; k < 3; k++) {
    const cycle = (t * 0.5 + k * 0.37) % 1, cx = ((k * 31 + Math.floor(t * 0.5 + k * 0.37) * 17) % (w - 10)) + 5, cy = 10 + (k * 7) % 12;
    const col = ['#ff4d4d', '#ffd27a', '#7fc8ff'][k];
    for (let i = 0; i < 10; i++) { const a = (i / 10) * Math.PI * 2, r = cycle * 9; ctx.fillStyle = col; ctx.globalAlpha = 1 - cycle; ctx.fillRect(Math.round(cx + Math.cos(a) * r), Math.round(cy + Math.sin(a) * r), 1, 1); }
    ctx.globalAlpha = 1;
  }
}
// chocoladeletters (Sinterklaas) en paaseitjes per bureau
function updateDeskHoliday(d, ag) {
  const want = ag && (holiday === 'sint' || holiday === 'pasen') ? `${holiday}:${shortName(ag.session.name)[0].toUpperCase()}` : '';
  if (d.holidayKey === want) return;
  if (d.holidayMesh) { d.group.remove(d.holidayMesh); d.holidayMesh = null; }
  d.holidayKey = want;
  if (!want) return;
  if (holiday === 'sint') {
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.16, 0.16), new THREE.MeshLambertMaterial({ map: letterTexture(want.split(':')[1]), transparent: true, side: THREE.DoubleSide }));
    m.position.set(0.18, 0.87, 0.2); m.rotation.y = 0.3; d.group.add(m); d.holidayMesh = m;
  } else {
    const e = new THREE.Mesh(new THREE.SphereGeometry(0.035, 8, 6), mat(pick(['#ff7aa8', '#7fc8ff', '#f5c542', '#9fe39f']))); e.scale.y = 1.3; e.position.set(0.18, 0.83, 0.2); d.group.add(e); d.holidayMesh = e;
  }
}

// ---------- levels en badges ----------
let xp = {};
try { xp = JSON.parse(localStorage.getItem('pk3d-xp') || '{}'); } catch {}
const levelOf = (n) => Math.floor(Math.sqrt(n / 20)) + 1;
function addXp(a, n) {
  if (!a?.session) return;
  const e = (xp[a.id] ||= { xp: 0, name: a.session.name });
  e.xp += n; e.name = a.session.name;
  try { localStorage.setItem('pk3d-xp', JSON.stringify(xp)); } catch {}
  a.updateBadge();
}
const BADGE = (lv) => (lv >= 8 ? '#7fe8ff' : lv >= 5 ? '#e8c25a' : lv >= 3 ? '#c8d0e0' : '#b87333');
Agent.prototype.updateBadge = function () {
  const lv = levelOf(xp[this.id]?.xp || 0), col = on('badges') ? BADGE(lv) : null;
  if (this.badgeCol === col) return;
  if (this.badge) { this.body.remove(this.badge); this.badge = null; }
  this.badgeCol = col;
  if (!col) return;
  this.badge = box(this.body, 0.09, 0.09, 0.02, col, 0.13, 0.88, 0.145, { cast: false });
  this.badge.userData.pick = { kind: 'agent', id: this.id };
};
let xpClock = 0;
function tickXp(dt) {
  xpClock += dt;
  if (xpClock < 60) return;
  xpClock = 0;
  for (const a of agents.values()) if (a.state === 'working' && !a.leaving) addXp(a, 1); // 1 XP per minuut werk
}

// ---------- planten: worden in de loop van de week slap, agents geven water ----------
const plants = [];
let plantState = {};
try { plantState = JSON.parse(localStorage.getItem('pk3d-plants') || '{}'); } catch {}
function plantHealth(i) {
  if (!on('plants')) return 1;
  const s = plantState[i] || { h: 1, at: Date.now() };
  plantState[i] ||= s;
  return clamp(s.h - (Date.now() - s.at) / (4 * 864e5), 0, 1); // 25% per dag
}
function waterPlant(i) { plantState[i] = { h: 1, at: Date.now() }; try { localStorage.setItem('pk3d-plants', JSON.stringify(plantState)); } catch {} updatePlants(); }
function updatePlants() {
  for (const p of plants) {
    const h = plantHealth(p.i);
    p.leaves.forEach((m, k) => {
      m.material.color.copy(p.base[k]).lerp(new THREE.Color('#9a8a3a'), (1 - h) * 0.85);
      m.scale.y = 0.65 + 0.35 * h; m.rotation.z = (1 - h) * (k % 2 ? 0.35 : -0.35);
    });
  }
}
setInterval(updatePlants, 30000);
const ITEM_CAN = (parent) => { const g = new THREE.Group(); box(g, 0.1, 0.09, 0.07, '#3fae7a', 0, 0, 0); box(g, 0.02, 0.02, 0.14, '#3fae7a', 0, 0.03, 0.09); box(g, 0.05, 0.02, 0.02, '#2f8a5a', 0, 0.06, -0.03); parent.add(g); return g; };
ACTIVITIES.plant = (a) => {
  const p = [...plants].sort((x, y) => plantHealth(x.i) - plantHealth(y.i))[0];
  if (!p || plantHealth(p.i) > 0.7 || !isFree('plant' + p.i)) return ACTIVITIES.desk(a);
  const dir = new THREE.Vector2(FW / 2 - p.x, FD / 2 - p.z).normalize();
  const spot = { x: p.x + dir.x * 0.65, z: p.z + dir.y * 0.65 };
  SPOT['plant' + p.i] = { ...spot, face: faceTo(spot, p) };
  a.runSteps([{ spot: 'plant' + p.i, pose: 'pour', dur: 4.5, busy: true, label: 'geeft de plant water',
    onStart: (ag) => { ag.dropItem(); ag.item = ITEM_CAN(ag.hand); ag.itemKind = 'can'; ag.item.position.set(0, 0, 0.08); },
    tick(ag) { if (Math.random() < 0.3) spawn(p.x + rand(-0.1, 0.1), 0.75, p.z + rand(-0.1, 0.1), '#7fc8ff', { vy: -1.2, life: 0.5, size: 0.6 }); },
    onEnd: (ag) => { ag.dropItem(); waterPlant(p.i); ag.sayLine(pick(['zo, beter', 'groei maar', 'dorstig hè']), 2); addXp(ag, 3); },
    onCancel: (ag) => ag.dropItem() }], 'loopt naar een slappe plant');
};

// ---------- wie haalt koffie? dobbelen aan de eettafel ----------
let diceRound = null, die = null;
const ITEM_TRAY = (parent) => { const g = new THREE.Group(); box(g, 0.3, 0.015, 0.2, '#6b4423', 0, 0, 0); for (let i = 0; i < 3; i++) { box(g, 0.06, 0.07, 0.06, '#f2f2f2', -0.09 + i * 0.09, 0.04, 0); box(g, 0.05, 0.005, 0.05, '#5b3a1e', -0.09 + i * 0.09, 0.076, 0, { cast: false }); } parent.add(g); return g; };
function buildDie(parent) {
  const { tex } = canvasTexture(32, 32, (ctx) => {
    ctx.fillStyle = '#f4f4f4'; ctx.fillRect(0, 0, 32, 32); ctx.fillStyle = '#1c1c24';
    for (const [x, y] of [[8, 8], [24, 8], [16, 16], [8, 24], [24, 24]]) ctx.fillRect(x - 3, y - 3, 6, 6);
  });
  die = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.08, 0.08), new THREE.MeshLambertMaterial({ map: tex }));
  die.visible = false; die.castShadow = true; parent.add(die);
}
function idleFree(a) { return a.state === 'coffee' && !a.leaving && !a.chat && !a.pong && !a.pool && !a.darts && !a.dice && a.sub !== 'sleep' && !a.toSleep && !(a.step && a.step.busy); }
function startDice(players) {
  diceRound = { players, phase: 'gather', t: 0, wait: 25, rolls: [], loser: null };
  players.forEach((p, i) => {
    p.runSteps([{ spot: 'stool' + i, kind: 'dice', pose: 'sit-relax', dur: 1e9, busy: true, label: 'dobbelt om wie koffie haalt' }], 'loopt naar de eettafel');
    p.dice = diceRound;
  });
  reserved.set('dice', players[0].id);
  tvEvent(new THREE.Vector3(15, 0, 3.2));
}
function endDice() {
  const r = diceRound; if (!r) return;
  diceRound = null; reserved.delete('dice'); if (die) die.visible = false;
  for (const p of r.players) if (p.dice === r) { p.dice = null; if (p.step?.kind === 'dice' || p.step?.kind === 'serve') { p.steps = []; p.nextStep(); } }
}
function updateDice(dt) {
  const r = diceRound; if (!r) return;
  r.players = r.players.filter((p) => p.dice === r && !p.leaving && p.state === 'coffee');
  if (r.players.length < 2 || (r.loser && !r.players.includes(r.loser))) return endDice();
  r.t += dt;
  if (r.phase === 'gather') {
    r.wait -= dt;
    if (r.wait <= 0) return endDice();
    if (r.players.every((p) => p.mode === 'act')) { r.phase = 'roll'; r.t = 0; die.visible = true; }
  } else if (r.phase === 'roll') {
    const i = Math.floor(r.t / 1.8), f = (r.t % 1.8) / 1.8, p = r.players[i];
    if (p) {
      const from = p.root.position, mid = new THREE.Vector3(15, 0, 3.2);
      die.position.set(from.x + (mid.x - from.x) * f * 0.7, 0.8 + Math.abs(Math.sin(f * Math.PI * 3)) * 0.25 * (1 - f), from.z + (mid.z - from.z) * f * 0.7);
      die.rotation.set(r.t * 9, r.t * 7, r.t * 5);
      if (f > 0.85 && r.rolls.length === i) { const v = 1 + Math.floor(Math.random() * 6); r.rolls.push(v); p.sayLine(`🎲 ${v}`, 2.2); }
    } else {
      const min = Math.min(...r.rolls);
      r.loser = r.players[r.rolls.lastIndexOf(min)];
      r.players.forEach((p) => { if (p !== r.loser) setTimeout(() => p.sayLine(pick(['haha!', 'jij gaat!', 'twee suiker graag', 'zwart voor mij']), 2.2), rand(100, 700)); });
      r.loser.sayLine('ah nee…', 2.2);
      r.phase = 'fetch'; r.t = 0; die.visible = false;
      const loser = r.loser, others = r.players.filter((p) => p !== loser);
      loser.runSteps([
        { spot: 'coffee', pose: 'operate', dur: 6, busy: true, kind: 'serve', label: 'zet koffie voor iedereen',
          onStart: () => { machines.coffee.busy++; }, onEnd: (ag) => { machines.coffee.busy--; ag.dropItem(); ag.item = ITEM_TRAY(ag.hand); ag.itemKind = 'tray'; ag.item.position.set(0, 0, 0.1); },
          onCancel: () => { machines.coffee.busy--; } },
        ...others.map((o) => {
          const op = o.root.position, toward = new THREE.Vector2(15 - op.x, 3.2 - op.z).normalize();
          const spot = { x: op.x - toward.x * 0.55, z: op.z - toward.y * 0.55 };
          return { pos: spot, face: faceTo(spot, op), pose: 'stand', dur: 1.4, busy: true, kind: 'serve', label: 'deelt koffie uit',
            onStart: () => { if (o.dice === r) { o.holdItem('mug'); o.sayLine(pick(['dank je!', 'top!', 'lekker']), 2); bump('coffee', o); } } };
        }),
      ], 'haalt koffie voor iedereen');
      loser.dice = r;
    }
  } else if (r.phase === 'fetch') {
    // klaar zodra de verliezer alles heeft rondgebracht
    if (!r.loser.steps?.length && r.loser.mode === 'act' && r.loser.actTimer <= 0.05) { addXp(r.loser, 8); r.loser.dropItem(); endDice(); }
    if (r.t > 90) endDice();
  }
}
let diceTimer = rand(150, 300);
function maybeDice(dt) {
  if (diceRound || !on('dice')) return;
  diceTimer -= dt;
  if (diceTimer > 0 && !qs.has('dicenow')) return;
  diceTimer = rand(180, 360);
  const free = [...agents.values()].filter(idleFree);
  if (free.length >= 3 && freeOf(['stool0', 'stool1', 'stool2']).length === 3) startDice(free.slice(0, 3));
}

// ---------- tv-modus: de camera draait rond en vliegt naar wat er gebeurt ----------
let tv = false, tvTarget = new THREE.Vector3(), tvFocusUntil = 0, tvFocusPos = null, tvZoom = 1, tvT = 0;
function tvEvent(pos, ms = 9000) { if (!tv) return; tvFocusPos = pos.clone ? pos.clone() : new THREE.Vector3(pos.x, 0, pos.z); tvFocusUntil = performance.now() + ms; }
function stepTv(dt) {
  tvT += dt;
  const center = new THREE.Vector3(FW / 2 + 0.4, 0.6, FD / 2);
  const focused = tvFocusPos && performance.now() < tvFocusUntil;
  const goal = focused ? new THREE.Vector3(tvFocusPos.x, 0.8, tvFocusPos.z) : center;
  tvTarget.lerp(goal, 1 - Math.exp(-dt * 1.5));
  tvZoom += ((focused ? 2.3 : 1) - tvZoom) * (1 - Math.exp(-dt * 1.2));
  const az = 0.78 + Math.sin(tvT * 0.05) * 0.55, pol = 0.92 + Math.sin(tvT * 0.03) * 0.08;
  camera.position.copy(tvTarget).add(new THREE.Vector3().setFromSpherical(new THREE.Spherical(80, pol, az)));
  camera.lookAt(tvTarget); camera.zoom = tvZoom; camera.updateProjectionMatrix();
}
function setTv(on) {
  tv = on;
  document.getElementById('btn-tv')?.setAttribute('aria-pressed', String(tv));
  if (tv) {
    tvTarget.copy(controls.target); tvZoom = camera.zoom; controls.enabled = false;
    if (!rosterEl.classList.contains('closed')) rosterBtn.click();
    toast('Tv-modus: de camera volgt wat er gebeurt. Klik nog eens op Tv om te stoppen.');
  } else { controls.target.copy(tvTarget); controls.enabled = true; controls.update(); }
}

// ---------- fotomodus: een PNG van het kantoor, met naamkaartjes ----------
function takePhoto() {
  const cam = focus?.kind === 'fp' ? fpCam : camera;
  const prev = renderer.getPixelRatio();
  renderer.setPixelRatio(Math.min(devicePixelRatio, 2)); renderer.setSize(innerWidth, innerHeight, false);
  renderer.render(scene, cam);
  const out = document.createElement('canvas'); out.width = canvas.width; out.height = canvas.height;
  const ctx = out.getContext('2d'); ctx.imageSmoothingEnabled = false;
  ctx.drawImage(canvas, 0, 0);
  const sx = out.width / innerWidth;
  ctx.font = `bold ${Math.round(11 * sx)}px Consolas, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  for (const a of agents.values()) {
    if (a.leaving || (focus?.kind === 'fp' && a.id === focus.agentId)) continue;
    const v = new THREE.Vector3(a.root.position.x, 1.95, a.root.position.z).project(cam);
    if (v.z > 1) continue;
    const x = (v.x * 0.5 + 0.5) * out.width, y = (-v.y * 0.5 + 0.5) * out.height - 10 * sx, name = shortName(a.session.name);
    const w = ctx.measureText(name).width + 14 * sx;
    ctx.fillStyle = '#0d0b1ad9'; ctx.fillRect(x - w / 2, y - 9 * sx, w, 18 * sx);
    ctx.fillStyle = STATE_COLOR[a.state]; ctx.fillRect(x - w / 2 + 4 * sx, y - 3 * sx, 6 * sx, 6 * sx);
    ctx.fillStyle = '#f4ecd8'; ctx.fillText(name, x + 4 * sx, y);
  }
  const stamp = new Date().toLocaleString('nl-NL', { weekday: 'long', day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  ctx.textAlign = 'left'; ctx.font = `bold ${Math.round(14 * sx)}px Consolas, monospace`;
  const cap = `Pixelkantoor · ${stamp}`, cw = ctx.measureText(cap).width + 24 * sx;
  ctx.fillStyle = '#2a2546'; ctx.fillRect(16 * sx, out.height - 44 * sx, cw, 30 * sx);
  ctx.fillStyle = '#f4ecd8'; ctx.fillText(cap, 28 * sx, out.height - 29 * sx);
  renderer.setPixelRatio(prev); renderer.setSize(innerWidth, innerHeight, false);
  const a = document.createElement('a');
  a.download = `pixelkantoor-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.png`;
  a.href = out.toDataURL('image/png'); a.click();
  toast('Foto opgeslagen in je downloads.');
}

// ---------- tv in de zithoek: een Graylog-dashboard (cijfers via de server, zie graylog.mjs) ----------
const TV_COLORS = ['#5fb4ff', '#ffb35c', '#6fdc8c', '#ff7a90', '#b79bff', '#f5e06a'];
let graylogTex = null, graylogData = null, tvFlash = false;
// alleen bij verse cijfers: is Graylog onbereikbaar, dan staat die melding al rechtsboven
const tvAlarm = (w) => !!w.alarm && !graylogData.error && on('graylogAlarm');
const tvAlarms = () => (on('graylogTv') ? (graylogData?.pages || []).flatMap((p) => p.widgets).filter(tvAlarm) : []);
function buildGraylogTv(parent) {
  const { center: c, w, h } = WALL_ITEMS.graylog, g = new THREE.Group(); g.position.set(c.x, 0, 0); parent.add(g);
  box(g, 2.1, 0.4, 0.5, C.oakDark, 0, 0.26, 6.0); box(g, 2.16, 0.05, 0.54, C.oak, 0, 0.475, 6.0);
  for (const x of [-0.52, 0.52]) { box(g, 0.98, 0.3, 0.02, C.oak, x, 0.26, 6.255, { cast: false }); box(g, 0.14, 0.03, 0.02, C.brass, x, 0.34, 6.275, { cast: false }); }
  for (const x of [-0.95, 0.95]) box(g, 0.06, 0.08, 0.4, '#2a2a2a', x, 0.03, 6.0);
  box(g, 0.6, 0.03, 0.26, '#1c1c24', 0, 0.515, 6.0); box(g, 0.1, 0.1, 0.06, '#1c1c24', 0, 0.55, 5.99);
  const frame = box(g, w + 0.08, h + 0.08, 0.06, '#14141a', 0, c.y, c.z - 0.035);
  if (!graylogTex) graylogTex = canvasTexture(1280, 720, () => {}, true);
  const screen = plane(g, w, h, new THREE.MeshBasicMaterial({ map: graylogTex.tex }), 0, c.y, c.z);
  screen.userData.pick = frame.userData.pick = { kind: 'graylog' };
  wallPickables.push(screen, frame);
  drawGraylog();
}
const ALARM_TEST = new URLSearchParams(location.search).has('alarm'); // ?demo&alarm: de tv in de demo staat op rood
function demoGraylog() {
  const now = Date.now(), wave = (n, base, amp, ph) => Array.from({ length: n }, (_, i) => [now - (n - i) * 3e5, Math.round(base + amp * Math.sin(i / 3 + ph) + amp * 0.4 * Math.sin(i * 1.7))]);
  return { ok: true, at: now, title: 'Demo-dashboard', pages: [{ title: '', widgets: [
    { title: 'Berichten', kind: 'number', v: 128430, col: 1, row: 1, w: 3, h: 2 }, { title: 'Fouten', kind: 'number', ...(ALARM_TEST ? { v: 73, alarm: true } : { v: 37 }), col: 1, row: 3, w: 3, h: 2 },
    { title: 'Berichten per 5 minuten', kind: 'time', bars: false, series: [{ name: 'api', points: wave(40, 60, 22, 0) }, { name: 'dashboard', points: wave(40, 34, 12, 2) }], col: 4, row: 1, w: 9, h: 4 },
    { title: 'Fouten per bron', kind: 'bars', rows: [['api', 18], ['worker', 9], ['dashboard', 6], ['cron', 4]].map(([label, v]) => ({ label, v })), col: 1, row: 5, w: 6, h: 3 },
    { title: 'Laatste fouten', kind: 'list', rows: ['Timeout bij export', 'Ongeldig token', 'Wachtrij loopt vol', 'Bestand niet gevonden'].map((text, i) => ({ t: new Date(now - i * 4e5).toISOString(), text })), col: 7, row: 5, w: 6, h: 3 }] }] };
}
async function loadGraylog() {
  if (!on('graylogTv')) { drawGraylog(); return; }
  if (DEMO) graylogData = demoGraylog();
  else try {
    const r = await fetch('/api/graylog', { cache: 'no-store', headers: { 'x-pixelkantoor': '1' } });
    graylogData = r.ok ? await r.json() : { error: 'herstart de server van het kantoor' };
  } catch { graylogData = { ...graylogData, error: 'kantoorserver niet bereikbaar' }; }
  drawGraylog();
}
const tvNum = (v) => (v == null ? '–' : Math.abs(v) >= 1e6 ? (v / 1e6).toLocaleString('nl-NL', { maximumFractionDigits: 1 }) + ' mln' : v.toLocaleString('nl-NL', { maximumFractionDigits: Math.abs(v) < 100 ? 1 : 0 }));
const tvTime = (t) => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
function drawGraylog() {
  if (!graylogTex) return;
  const { ctx, cv, tex } = graylogTex, W = cv.width, H = cv.height, d = graylogData;
  const text = (s, x, y, size, color, max, align = 'left', bold = false) => {
    ctx.font = `${bold ? 'bold ' : ''}${size}px Consolas, monospace`; ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
    s = String(s); if (max && ctx.measureText(s).width > max) { while (s && ctx.measureText(s + '…').width > max) s = s.slice(0, -1); s += '…'; }
    ctx.fillText(s, x, y);
  };
  ctx.fillStyle = on('graylogTv') ? '#10131f' : '#050507'; ctx.fillRect(0, 0, W, H);
  tex.needsUpdate = true;
  if (!on('graylogTv')) return;
  if (!d?.pages?.length) {
    text('GRAYLOG', W / 2, H / 2 - 90, 72, '#ff5f6d', 0, 'center', true);
    const lines = d?.setup ? ['Nog niet ingesteld', 'Zet de link en het token in data/graylog.json'] : [d?.error || (d?.ok ? 'Dit dashboard is leeg' : 'Dashboard laden…')];
    lines.forEach((l, i) => text(l, W / 2, H / 2 + 20 + i * 56, 38, '#dfe4f5', W - 80, 'center'));
    return;
  }
  // meer tabbladen: elke 20 seconden het volgende
  const alarms = tvAlarms(), alarmPages = d.pages.filter((p) => p.widgets.some(tvAlarm)), show = alarmPages.length ? alarmPages : d.pages; // bij alarm alleen de tabbladen waar het om gaat
  const page = show[Math.floor(Date.now() / 20000) % show.length], n = d.pages.indexOf(page);
  text([d.title, page.title].filter(Boolean).join(' · '), 24, 34, 32, '#ffffff', W - 420, 'left', true);
  text(d.error ? `! ${d.error}` : `${d.pages.length > 1 ? `${n + 1}/${d.pages.length} · ` : ''}${tvTime(d.at)}`, W - 24, 34, 24, d.error ? '#ffb35c' : '#8f98b8', 380, 'right');
  const top = 64, rowsN = Math.max(...page.widgets.map((w) => w.row + w.h - 1)), cw = (W - 24) / 12, rh = (H - top - 12) / rowsN;
  for (const w of page.widgets) {
    const x = 12 + (w.col - 1) * cw + 5, y = top + (w.row - 1) * rh + 5, bw = w.w * cw - 10, bh = w.h * rh - 10;
    ctx.save(); ctx.beginPath(); ctx.rect(x, y, bw, bh); ctx.clip();
    const alarm = tvAlarm(w);
    ctx.fillStyle = !alarm ? '#1b2033' : tvFlash ? '#e0202f' : '#5a1220'; ctx.fillRect(x, y, bw, bh);
    const th = Math.min(34, bh * 0.3); text(w.title, x + 12, y + th / 2 + 2, Math.min(22, th * 0.7), alarm ? '#ffffff' : '#a9b3d6', bw - 24);
    drawTvWidget(ctx, text, w, x + 12, y + th + 4, bw - 24, bh - th - 14);
    ctx.restore();
  }
  if (alarms.length && tvFlash) { ctx.strokeStyle = '#ff2b3c'; ctx.lineWidth = 14; ctx.strokeRect(7, 7, W - 14, H - 14); } // ook van een afstand te zien
}
function drawTvWidget(ctx, text, w, x, y, bw, bh) {
  const rows = w.rows || [], empty = () => text('geen gegevens', x + bw / 2, y + bh / 2, Math.min(22, bh * 0.5), '#6d7697', bw, 'center');
  if (w.kind === 'number') {
    const s = tvNum(w.v); let size = Math.min(110, bh * 0.85); ctx.font = `bold ${size}px Consolas, monospace`;
    size *= Math.min(1, bw / ctx.measureText(s).width); return text(s, x + bw / 2, y + bh / 2, size, '#ffffff', 0, 'center', true);
  }
  if (w.kind === 'bars' || w.kind === 'list') {
    if (!rows.length) return empty();
    const n = Math.min(rows.length, Math.max(1, Math.floor(bh / 28))), lh = Math.min(44, bh / n), size = Math.min(24, lh * 0.65), max = Math.max(...rows.map((r) => Math.abs(r.v || 0)), 1e-9);
    rows.slice(0, n).forEach((r, i) => {
      const cy = y + (i + 0.5) * lh;
      if (w.kind === 'list') { text(r.t ? tvTime(r.t) : '', x, cy, size, '#8f98b8'); return text(r.text, x + size * 3.4, cy, size, '#dfe4f5', bw - size * 3.4); }
      ctx.fillStyle = '#2f4d7a'; ctx.fillRect(x, cy - lh * 0.42, Math.max(3, bw * Math.abs(r.v || 0) / max), lh * 0.84);
      text(r.label || '(leeg)', x + 8, cy, size, '#ffffff', bw * 0.72); text(tvNum(r.v), x + bw - 6, cy, size, '#ffffff', bw * 0.25, 'right', true);
    });
    return;
  }
  const pts = (w.series || []).flatMap((s) => s.points);
  if (w.kind !== 'time' || !pts.length) return empty();
  const leg = w.series.length > 1 && bh > 90 ? 26 : 0, foot = bh > 70 ? 22 : 0, gh = bh - leg - foot;
  const times = [...new Set(pts.map((p) => p[0]))].sort((a, b) => a - b), t0 = times[0], t1 = times.at(-1);
  const step = bw / times.length, at = new Map(times.map((t, i) => [t, i]));
  const stack = times.map(() => 0), px = (t) => x + (at.get(t) + 0.5) * step;
  if (w.bars) for (const [t, v] of pts) stack[at.get(t)] += v;
  const max = Math.max(...(w.bars ? stack : pts.map((p) => p[1])), 1e-9), py = (v) => y + leg + gh - (Math.max(0, v) / max) * (gh - 4);
  ctx.strokeStyle = '#2c3350'; ctx.lineWidth = 1;
  for (const f of [0, 0.5, 1]) { ctx.beginPath(); ctx.moveTo(x, py(max * f)); ctx.lineTo(x + bw, py(max * f)); ctx.stroke(); }
  const base = times.map(() => 0);
  w.series.forEach((s, i) => {
    ctx.fillStyle = ctx.strokeStyle = TV_COLORS[i % TV_COLORS.length]; ctx.lineWidth = 4;
    if (w.bars) for (const [t, v] of s.points) { const k = at.get(t), b = base[k]; base[k] += v; ctx.fillRect(x + k * step + step * 0.1, py(b + v), Math.max(1, step * 0.8), py(b) - py(b + v)); }
    else { ctx.beginPath(); s.points.forEach(([t, v], k) => (k ? ctx.lineTo(px(t), py(v)) : ctx.moveTo(px(t), py(v)))); ctx.stroke(); }
    if (leg) { const lw = bw / w.series.length; ctx.fillRect(x + i * lw, y + 6, 14, 14); text(s.name, x + i * lw + 20, y + 13, 18, '#dfe4f5', lw - 30); }
  });
  text(tvNum(max), x + 2, y + leg + 12, 18, '#a9b3d6');
  if (foot) { text(tvTime(t0), x, y + bh - 8, 18, '#8f98b8'); text(tvTime(t1), x + bw, y + bh - 8, 18, '#8f98b8', 0, 'right'); }
}
// één collega met pauze rent om de salontafel zolang de tv rood knippert
const PANIC_LOOP = { x: 14.2, z: 7.5, rx: 1.15, rz: 0.88 }; // ellips tussen de tafel, de tv-kast en de banken
const panicPos = (ang) => ({ x: PANIC_LOOP.x + Math.cos(ang) * PANIC_LOOP.rx, z: PANIC_LOOP.z + Math.sin(ang) * PANIC_LOOP.rz });
let panicker = null;
function startPanic(a) {
  const p = a.root.position;
  let ang = Math.atan2((p.z - PANIC_LOOP.z) / PANIC_LOOP.rz, (p.x - PANIC_LOOP.x) / PANIC_LOOP.rx), shout = 2;
  const wasAsleep = a.sub === 'sleep';
  a.toSleep = false; a.dropItem();
  a.runSteps([{ kind: 'panic', pos: panicPos(ang), pose: 'walk', speed: 3, dur: 1e9, busy: true, label: 'raakt in paniek: de tv knippert rood',
    tick(ag, dt) {
      const dx = -Math.sin(ang) * PANIC_LOOP.rx, dz = Math.cos(ang) * PANIC_LOOP.rz;
      ang += (ag.speed * dt) / Math.hypot(dx, dz); // overal even hard, ook in de bochten
      const q = panicPos(ang); ag.root.position.set(q.x, 0, q.z); ag.heading = Math.atan2(dx, dz);
      shout -= dt;
      if (shout <= 0) { shout = rand(3, 5.5); ag.sayLine(pick(['AAAH!', 'het is ROOD!', 'doe iets!', 'niemand in paniek!!', 'wie heeft er gedeployd?!', 'help!', ...tvAlarms().map((w) => `${w.title}!!`)]), 1.8); }
    },
    onEnd: (ag) => { ag.panic = false; panicker = null; ag.sayLine(pick(['pfoe…', 'het is weer goed', 'niks aan de hand']), 2.2); } }], 'raakt in paniek: de tv knippert rood');
  // zat hij in een spelletje, dan stopt dat ook voor de tegenspeler
  if (a.pong) endPong(); if (a.pool) endPool(); if (a.darts) endDarts();
  a.dice = null; a.pose = 'walk';
  a.sayLine(wasAsleep ? 'huh? wat? ROOD!' : 'de tv is ROOD!', 2);
  a.panic = true; panicker = a;
}
function updatePanic() {
  if (panicker && panicker.step?.kind !== 'panic') { panicker.panic = false; panicker = null; } // aan het werk, naar huis of brandoefening
  const want = on('graylogPanic') && !drill && tvAlarms().length > 0;
  if (panicker && !want) { if (panicker.mode === 'act') panicker.actTimer = 0; else { const a = panicker; a.panic = false; panicker = null; a.cancelActivity(); a.goDesk('rest', false); } }
  if (panicker || !want) return;
  const rest = [...agents.values()].filter((a) => a.state === 'coffee' && !a.leaving);
  // liefst iemand die niets doet, anders schrikt er een slaper wakker, anders laat iemand zijn praatje, eten of spelletje vallen
  const a = pick([rest.filter(idleFree), rest.filter((a) => a.sub === 'sleep'), rest].find((l) => l.length) || []);
  if (a) startPanic(a);
}
setInterval(loadGraylog, 10000);
setInterval(() => { if (tvAlarms().length) { tvFlash = !tvFlash; drawGraylog(); } }, 600); // rustig knipperen, minder dan één keer per seconde
setTimeout(loadGraylog, 500);

// ---------- Slack: een postduif op de vensterbank brengt je ongelezen directe berichten ----------
// De server vraagt Slack hoeveel er per chat ongelezen is (slack.mjs). Hier komt alleen van wie, hoeveel en wanneer, nooit de tekst.
// Gelezen in Slack? Dan vliegt de duif weer weg.
const SILL = new THREE.Vector3(6.45, 1.05, 0.16); // op de vensterbank van het rechterraam
const SLACK_TEST = qs.get('slack'); // ?demo&slack=leeg, setup, fout of nieuw (na 6 s een bericht, na 14 s nog twee, na 24 s alles gelezen)
const slackSince = Date.now(), slackSeen = new Map(); // meldingen alleen voor wat er binnenkomt terwijl de pagina open is
let slackData = null, slackPanelKey = '';
function demoSlack() {
  const chat = (id, name, count, at, bot = false) => ({ id, name, count, at, bot, url: 'https://slack.com/' }), t = performance.now() - demoT0, now = Date.now();
  if (SLACK_TEST === 'setup') return { ok: false, setup: true, unread: [] };
  if (SLACK_TEST === 'fout') return { ok: false, error: 'Slack weigert het token', unread: [] };
  let unread = [chat('D1', 'Sanne', 2, slackSince - 4 * 60e3), chat('D2', 'Agenda-app', 1, slackSince - 52 * 60e3, true)];
  if (SLACK_TEST === 'leeg') unread = [];
  if (SLACK_TEST === 'nieuw') unread = t < 6000 || t > 24000 ? [] : t < 14000 ? [chat('D1', 'Sanne', 1, now)] : [chat('D3', 'Joris', 2, now), chat('D1', 'Sanne', 1, now - 8000)];
  return { ok: true, unread, checked: 12, total: 12 };
}
const slackUnreadList = () => (on('slack') && slackData?.unread) || [];
const slackTotal = () => slackUnreadList().reduce((n, u) => n + u.count, 0);
const slackName = (u) => u.name || 'Iemand';
const slackCount = (n) => `${n} ongelezen bericht${n === 1 ? '' : 'en'}`;
async function loadSlack() {
  if (!on('slack')) return;
  if (DEMO) slackData = demoSlack();
  else try {
    const r = await fetch('/api/slack', { cache: 'no-store', headers: { 'x-pixelkantoor': '1' } });
    slackData = r.ok ? await r.json() : { unread: [], error: 'herstart de server van het kantoor' };
  } catch { slackData = { unread: [], ...slackData, error: 'kantoorserver niet bereikbaar' }; }
  slackNews();
  renderSlackPanel();
}
function slackNews() {
  for (const u of slackUnreadList()) {
    const isNew = u.at > Math.max(slackSince, slackSeen.get(u.id) || 0);
    slackSeen.set(u.id, Math.max(u.at || 0, slackSeen.get(u.id) || 0));
    if (!isNew) continue;
    if (pigeonPhase === 'sit') { pigeonHop = 1; pigeonCoo = 2.4; }
    if (!on('slackNotify') || !notifyActive() || DEMO) continue;
    const n = new Notification(`${slackName(u)} stuurde je een bericht`, { body: `${slackCount(u.count)} in Slack`, tag: 'pk-slack-' + u.id });
    n.onclick = () => { window.open(u.url, '_blank', 'noopener'); n.close(); };
  }
}
function slackLine() { // één regel voor het kaartje bij de muis
  const list = slackUnreadList(), n = slackTotal();
  if (n) return `${slackCount(n)} van ${list.slice(0, 3).map(slackName).join(', ')}${list.length > 3 ? ` en nog ${list.length - 3}` : ''}`;
  if (!slackData) return 'Berichten ophalen…';
  return slackData.setup ? 'Nog niet ingesteld' : slackData.error ? `Lukt niet: ${slackData.error}` : slackData.ok ? 'Geen ongelezen berichten' : 'Berichten ophalen…';
}

const slackPanelEl = document.getElementById('slack-panel');
function openSlackPanel() {
  slackPanelKey = ''; slackPanelEl.hidden = false; slackPanelEl.scrollTop = 0;
  renderSlackPanel();
  slackPanelEl.querySelector('.pr-close').focus({ preventScroll: true });
}
function closeSlackPanel() {
  if (slackPanelEl.hidden) return false;
  slackPanelEl.hidden = true;
  return true;
}
slackPanelEl.querySelector('.pr-close').addEventListener('click', closeSlackPanel);
function renderSlackPanel() {
  if (slackPanelEl.hidden) return;
  const d = slackData || {}, list = slackUnreadList(), key = JSON.stringify([d, Math.floor(Date.now() / 60e3)]);
  if (key === slackPanelKey) return; // niets veranderd: niet onder je muis opnieuw opbouwen
  slackPanelKey = key;
  const box = slackPanelEl.querySelector('.pr-list'), had = box.contains(document.activeElement) ? document.activeElement.dataset.id : null;
  slackPanelEl.querySelector('.pr-who').textContent = list.length ? `Slack: ${slackCount(slackTotal())}` : 'Slack';
  box.textContent = '';
  for (const u of list) {
    const row = elx('a', 'pr-row'), head = elx('span', 'pr-head'), dot = elx('i'); row.href = u.url; row.target = '_blank'; row.rel = 'noopener'; row.dataset.id = u.id;
    row.title = `Open de chat met ${slackName(u)} in Slack`; dot.style.background = '#e01e5a';
    head.append(dot, elx('b', null, slackName(u)), elx('span', 'pr-state', `${u.count} nieuw`));
    row.append(head, elx('span', 'pr-title', [u.bot && 'app', u.at && `laatste bericht ${ago(Math.max(0, Date.now() - u.at))} geleden`].filter(Boolean).join(' · ')));
    box.append(row);
  }
  if (d.setup) box.append(elx('span', 'pr-title', 'Nog niet ingesteld. Maak een Slack-app met de rechten im:read en users:read en zet het token in data/slack.json. De stappen staan in README.md, onder Slack.'));
  else if (d.error) box.append(elx('span', 'pr-ci bad', `Slack ophalen lukt niet: ${d.error}.`));
  else if (!d.ok) box.append(elx('span', 'pr-ci', 'Berichten ophalen…'));
  else if (!list.length) box.append(elx('span', 'pr-ci', 'Geen ongelezen berichten.'));
  if (d.checked < d.total && !d.error) box.append(elx('span', 'pr-ci', `Nog aan het nakijken: ${d.checked} van ${d.total} chats.`));
  if (had) [...box.querySelectorAll('[data-id]')].find((e) => e.dataset.id === had)?.focus({ preventScroll: true });
}

// de duif: weg → vliegt over de muur naar binnen → zit → vliegt weer weg
let pigeon = null, pigeonPhase = 'away', pigeonT = 0, pigeonHop = 0, pigeonCoo = 0;
const PIGEON_SIZE = 1.6, PIGEON_SIT = 1.55; // van opzij, met zijn snavel naar het postbakje
const PIGEON_IN = new THREE.QuadraticBezierCurve3(new THREE.Vector3(SILL.x + 4.5, 5.2, -3), new THREE.Vector3(SILL.x + 1.4, 3.6, 2.4), SILL);
const PIGEON_OUT = new THREE.QuadraticBezierCurve3(SILL, new THREE.Vector3(SILL.x - 0.6, 3.4, 2.6), new THREE.Vector3(SILL.x - 4.5, 5.6, -3));
const pigeonBubble = Object.assign(document.createElement('div'), { className: 'bubble cat', hidden: true });
document.getElementById('bubbles').appendChild(pigeonBubble);
function envelope(parent) {
  const g = new THREE.Group(); parent.add(g);
  box(g, 0.2, 0.018, 0.13, '#f7f3e6', 0, 0, 0);
  for (const s of [-1, 1]) box(g, 0.115, 0.003, 0.008, '#b9ae92', s * 0.048, 0.01, -0.03, { cast: false }).rotation.y = s * 0.55;
  box(g, 0.034, 0.006, 0.034, '#4a154b', 0, 0.011, 0.004, { cast: false }); // lakzegel
  return g;
}
function buildPigeon(parent) {
  // het postbakje staat er altijd; zo kun je er ook op klikken als er niets is
  const tray = new THREE.Group(); tray.position.set(SILL.x + 0.52, SILL.y, SILL.z - 0.04); parent.add(tray);
  box(tray, 0.28, 0.014, 0.18, '#5a3a22', 0, 0.007, 0);
  for (const x of [-0.135, 0.135]) box(tray, 0.014, 0.045, 0.18, '#6b4423', x, 0.022, 0, { cast: false });
  box(tray, 0.28, 0.03, 0.012, '#6b4423', 0, 0.015, 0.088, { cast: false });
  const lamp = glow('#000', 1.6); box(tray, 0.05, 0.022, 0.012, '#000', 0, 0.016, 0.098, { material: lamp, cast: false }); // rood: Slack ophalen lukt niet
  const pile = Array.from({ length: 6 }, (_, i) => { const e = envelope(tray); e.position.set(((i * 7) % 3 - 1) * 0.012, 0.026 + i * 0.021, ((i * 5) % 3 - 1) * 0.008); e.rotation.y = ((i * 3) % 5 - 2) * 0.07; return e; });
  const hit = box(tray, 1.1, 0.6, 0.3, '#000', -0.34, 0.3, 0.02, { material: new THREE.MeshBasicMaterial({ colorWrite: false, depthWrite: false }), cast: false, receive: false }); // ruim klikvlak
  hit.userData.pick = { kind: 'slack' }; wallPickables.push(hit);

  const g = new THREE.Group(); g.scale.setScalar(PIGEON_SIZE); parent.add(g);
  const body = new THREE.Group(); body.position.y = 0.06; g.add(body);
  box(body, 0.14, 0.12, 0.2, '#98a2b5', 0, 0.06, 0); box(body, 0.12, 0.09, 0.05, '#8a78ab', 0, 0.075, 0.115);
  const tail = box(body, 0.1, 0.025, 0.14, '#525a6b', 0, 0.075, -0.15); tail.rotation.x = 0.25;
  for (const s of [-1, 1]) { box(g, 0.016, 0.06, 0.016, '#e0705a', s * 0.035, 0.03, 0.01, { cast: false }); box(g, 0.03, 0.008, 0.045, '#e0705a', s * 0.035, 0.004, 0.02, { cast: false }); }
  const head = new THREE.Group(); head.position.set(0, 0.12, 0.1); body.add(head);
  box(head, 0.075, 0.07, 0.07, '#4f9a86', 0, 0.02, 0); box(head, 0.09, 0.085, 0.09, '#76819a', 0, 0.09, 0.01);
  box(head, 0.024, 0.022, 0.05, '#e8a03c', 0, 0.08, 0.075, { cast: false });
  for (const s of [-1, 1]) box(head, 0.008, 0.024, 0.024, '#ff8a1f', s * 0.047, 0.1, 0.025, { cast: false });
  box(head, 0.1, 0.03, 0.095, '#2f4f8f', 0, 0.145, 0.005); box(head, 0.08, 0.01, 0.04, '#1d3260', 0, 0.134, 0.065, { cast: false }); box(head, 0.022, 0.018, 0.008, C.brass, 0, 0.147, 0.055, { cast: false }); // postbodepet
  const mail = envelope(head); mail.position.set(0, 0.06, 0.13); mail.scale.setScalar(0.75); mail.rotation.x = 1.2;
  const folded = [-1, 1].map((s) => { const w = new THREE.Group(); w.position.set(s * 0.078, 0.07, -0.02); body.add(w); box(w, 0.018, 0.085, 0.19, '#b4bccb', 0, 0, 0); box(w, 0.02, 0.05, 0.022, '#3f4656', 0, -0.012, -0.03, { cast: false }); box(w, 0.02, 0.05, 0.022, '#3f4656', 0, -0.012, -0.075, { cast: false }); return w; });
  const wings = [-1, 1].map((s) => { const w = new THREE.Group(); w.position.set(s * 0.06, 0.11, 0); body.add(w); box(w, 0.24, 0.014, 0.15, '#b4bccb', s * 0.12, 0, 0); box(w, 0.07, 0.016, 0.13, '#3f4656', s * 0.245, 0, -0.01, { cast: false }); return w; });
  pigeon = { g, body, head, mail, folded, wings, tray, lamp, pile, look: 0, lookAt: 0, peck: 0 };
  if (pigeonPhase === 'sit') { g.position.copy(SILL); g.rotation.y = PIGEON_SIT; } // het kantoor is opnieuw gebouwd terwijl hij er al zat
}
function updatePigeon(dt, t) {
  const p = pigeon;
  if (!p) return;
  const total = slackTotal(), enabled = on('slack');
  if (!enabled) pigeonPhase = 'away';
  else if (pigeonPhase === 'away' && total) { pigeonPhase = 'in'; pigeonT = 0; tvEvent(SILL, 7000); }
  else if (pigeonPhase === 'sit' && !total) { pigeonPhase = 'out'; pigeonT = 0; }
  if (pigeonPhase === 'in' || pigeonPhase === 'out') {
    pigeonT = reduceMotion ? 1 : pigeonT + dt / (pigeonPhase === 'in' ? 2.6 : 2.2);
    if (pigeonT >= 1) {
      if (pigeonPhase === 'in') { pigeonPhase = 'sit'; pigeonCoo = 2.4; p.g.position.copy(SILL); } else pigeonPhase = 'away';
    }
  }
  const flying = pigeonPhase === 'in' || pigeonPhase === 'out', sitting = pigeonPhase === 'sit';
  p.tray.visible = enabled;
  p.lamp.emissive.set(slackData?.error ? '#ff2a2a' : '#000');
  p.g.visible = flying || sitting;
  // de stapel: pas als hij geland is
  const n = sitting ? total : 0;
  p.pile.forEach((e, i) => { e.visible = i < n; });
  pigeonCoo = Math.max(0, pigeonCoo - dt); pigeonHop = Math.max(0, pigeonHop - dt * 1.6);
  if (!p.g.visible) return;

  const flap = flying || (pigeonHop > 0 && !reduceMotion);
  p.wings.forEach((w, i) => { w.visible = flap; w.rotation.z = (i ? 1 : -1) * Math.sin(t * 26) * 0.8; });
  p.folded.forEach((w) => { w.visible = !flap; });
  p.mail.visible = pigeonPhase === 'in';
  if (flying) {
    const curve = pigeonPhase === 'in' ? PIGEON_IN : PIGEON_OUT, k = easeInOut(Math.min(1, pigeonT)), d = curve.getTangent(Math.min(0.999, k));
    curve.getPoint(k, p.g.position);
    p.g.rotation.y = lerpAngle(p.g.rotation.y, pigeonPhase === 'in' && k > 0.9 ? PIGEON_SIT : Math.atan2(d.x, d.z), 1 - Math.exp(-dt * 10));
    p.g.scale.setScalar(PIGEON_SIZE * Math.min(1, (pigeonPhase === 'in' ? k : 1 - k) * 8 + 0.01)); // ver weg wordt hij klein
    p.body.rotation.x = pigeonPhase === 'in' ? 0.15 - k * 0.5 : -0.35; p.head.rotation.y = 0;
    return;
  }
  p.g.scale.setScalar(PIGEON_SIZE); p.g.rotation.y = lerpAngle(p.g.rotation.y, PIGEON_SIT, 1 - Math.exp(-dt * 8));
  p.g.position.y = SILL.y + (reduceMotion ? 0 : Math.sin(Math.PI * Math.min(1, pigeonHop)) * 0.14);
  if (t > p.lookAt) { p.lookAt = t + rand(0.8, 2.8); p.look = pick([-0.9, -0.4, 0, 0.5, 0.9]); p.peck = !reduceMotion && Math.random() < 0.18 ? 1 : 0; }
  p.peck = Math.max(0, p.peck - dt * 1.4);
  p.head.rotation.y = reduceMotion ? 0 : lerpAngle(p.head.rotation.y, p.look, 1 - Math.exp(-dt * 18)); // duiven kijken met rukjes
  p.body.rotation.x = Math.sin(Math.PI * p.peck) * 0.55;
}
function drawPigeonBubble(cam) { // boven zijn pet: hoeveel er ongelezen is, en even 'roekoe!' als er iets binnenkomt
  const visible = pigeonPhase === 'sit' && on('slack') && (!focus || focus.kind === 'fp');
  pigeonBubble.hidden = !visible;
  if (!visible) return;
  const coo = pigeonCoo > 0 && on('talk'), n = slackTotal(), text = coo ? 'roekoe!' : n > 99 ? '99+' : String(n);
  if (pigeonBubble.textContent !== text) { pigeonBubble.textContent = text; pigeonBubble.classList.toggle('mail', !coo); }
  const v = new THREE.Vector3(SILL.x + 0.1, SILL.y + 0.74, SILL.z).project(cam);
  if (v.z > 1) { pigeonBubble.hidden = true; return; }
  pigeonBubble.style.transform = `translate(${((v.x * 0.5 + 0.5) * innerWidth).toFixed(1)}px, ${((-v.y * 0.5 + 0.5) * innerHeight).toFixed(1)}px) translate(-50%, -100%)`;
}
setInterval(loadSlack, DEMO ? 1000 : 10000);
setTimeout(loadSlack, 500);

// ---------- kapstok: wie is er vandaag naar huis ----------
let coatGroup = null;
function buildCoatRack(parent) {
  const g = new THREE.Group(); g.position.set(0.24, 0, 0.3); parent.add(g); // in de hoek naast de deur
  cyl(g, 0.16, 0.03, '#3a2a1a', 0, 0.015, 0, 10); cyl(g, 0.025, 1.75, '#5a3a22', 0, 0.875, 0, 6);
  for (let i = 0; i < 6; i++) { const hk = box(g, 0.12, 0.02, 0.02, '#5a3a22', Math.sin(i * 1.05) * 0.06, 1.68, Math.cos(i * 1.05) * 0.06); hk.rotation.y = i * 1.05; }
  const coats = new THREE.Group(); g.add(coats);
  g.traverse((m) => { if (m.isMesh) m.userData.pick = { kind: 'coats' }; });
  wallPickables.push(...g.children.filter((m) => m.isMesh));
  coatGroup = { g, coats, key: '' };
  obstacles.push([0.06, 0.1, 0.42, 0.5]);
}
function closedToday() { return (dayData?.sessions || []).filter((s) => !s.live && !agents.has(s.id)).sort((a, b) => b.lastSeen - a.lastSeen); }
function updateCoats() {
  if (!coatGroup) return;
  const closed = closedToday().slice(0, 6), key = closed.map((s) => s.id).join(',');
  if (key === coatGroup.key) return;
  coatGroup.key = key; coatGroup.coats.clear();
  closed.forEach((s, i) => {
    const a = i * 1.05, c = box(coatGroup.coats, 0.2, 0.5, 0.08, shade(lookFor(s.id).shirt, 0.9), Math.sin(a) * 0.12, 1.4, Math.cos(a) * 0.12);
    c.rotation.y = a; c.userData.pick = { kind: 'coats' }; wallPickables.push(c);
  });
}
async function showCoatPanel() {
  const panel = document.getElementById('coat-panel'), list = document.getElementById('coat-list'), body = document.getElementById('coat-body');
  const closed = closedToday();
  const hm = (t) => new Date(t).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  body.replaceChildren();
  list.replaceChildren(...(closed.length ? closed.map((s) => {
    const b = document.createElement('button'); b.className = 'row';
    b.innerHTML = '<i></i><span class="n"></span><span class="s"></span><span class="t">Klik om terug te lezen wat er gebeurde</span>';
    b.querySelector('i').style.background = lookFor(s.id).shirt;
    b.querySelector('.n').textContent = s.name; b.querySelector('.s').textContent = `weg om ${hm(s.lastSeen)}`;
    b.addEventListener('click', () => loadCoat(s));
    return b;
  }) : [Object.assign(document.createElement('p'), { textContent: 'Vandaag is er nog niemand naar huis gegaan.' })]));
  panel.hidden = false;
}
async function loadCoat(s) {
  const body = document.getElementById('coat-body');
  body.textContent = 'laden…';
  let items = [];
  if (DEMO) items = demoTranscript({ session: { state: 'coffee' } });
  else try { const r = await (await fetch(`/api/transcript?id=${encodeURIComponent(s.id)}`, { headers: { 'x-pixelkantoor': '1' } })).json(); items = r.ok ? r.items : []; } catch {}
  body.replaceChildren(Object.assign(document.createElement('h3'), { textContent: s.name }),
    ...items.slice(-25).map((it) => {
      const p = document.createElement('div'); p.className = 'ln ' + it.role;
      p.textContent = it.role === 'user' ? `> ${it.text}` : it.role === 'tool' ? `● ${it.name}(${it.text})` : it.role === 'result' ? `  ⎿ ${it.text.split('\n')[0]}` : `● ${it.text}`;
      return p;
    }));
  if (!items.length) body.append('Geen transcript gevonden.');
}

// ---------- bouwen en bijwerken ----------
function buildExtrasEnv2(parent) {
  plants.length = 0; // de planten worden hierna opnieuw gebouwd
  buildTokenMeter(parent);
  buildPrBoard(parent);
  buildCoatRack(parent);
  buildPigeon(parent);
  buildHolidays(parent);
  buildDie(parent);
  updatePlants();
}
function updateExtras2(dt, t) {
  updateFallers(dt);
  updatePigeon(dt, t);
  maybeSpill(dt);
  updateRoomba(dt, t);
  updateDice(dt);
  maybeDice(dt);
  tickXp(dt);
  computeWaitRanks();
}
setInterval(() => { drawTokenMeter(); updateCoats(); if (focus?.kind === 'tokens') updateTokenPanel(); }, 2000);
setInterval(() => { // vuurwerk in het raam
  if (holiday === 'oudnieuw' && windowTex && !reduceMotion) { drawWindow(windowTex.ctx, windowTex.cv.width, windowTex.cv.height); windowTex.tex.needsUpdate = true; for (const c of windowTex.clones || []) c.needsUpdate = true; }
}, 120);
setInterval(() => { const h = holidayNow(); if (h !== holiday) { holiday = h; applyHoliday(); } }, 60000);
// middernacht met oud en nieuw: iedereen viert feest
setInterval(() => { const d = new Date(); if (d.getMonth() === 0 && d.getDate() === 1 && d.getHours() === 0 && d.getMinutes() < 2) for (const a of agents.values()) if (!a.leaving && !(a.cheerT > 0)) a.celebrate('gelukkig nieuwjaar! 🎆'); }, 20000);
function setupButtons2() {
  const meta = document.querySelector('.sign .meta'), two = meta.querySelector('a.btn');
  const mk = (id, text, title, fn) => { const b = Object.assign(document.createElement('button'), { id, textContent: text, title }); b.addEventListener('click', fn); meta.insertBefore(b, two); return b; };
  mk('btn-report', 'Dagrapport', 'Wat er vandaag per sessie gebeurde', () => window.open('/report', '_blank', 'noopener'));
  mk('btn-tv', 'Tv', 'De camera draait rond en volgt wat er gebeurt', () => setTv(!tv)).setAttribute('aria-pressed', 'false');
  mk('btn-photo', 'Foto', 'Sla een foto van het kantoor op als PNG', takePhoto);
}
setupButtons2();
buildRoomba();

// ---------- instellingenmenu linksonder ----------
// [sleutel, label, uitleg, keuzes (dan een keuzelijst), alleen-als (een andere sleutel moet aan staan)]
const SETTINGS_SPEC = [
  ['Weergave', [
    ['pixels', 'Grove pixels'],
    ['labels', 'Naamkaartjes boven de poppetjes'],
    ['talk', 'Praatjes in tekstballonnen', 'kletsen, advies, oeps'],
    ['notify', 'Melding als een agent op je wacht'],
  ]],
  ['Seizoen en feestdagen', [
    ['xmas', 'Kerst', 'boom, sneeuw, lichtjes; automatisch = 6 dec – 6 jan', [['auto', 'automatisch'], ['on', 'altijd aan'], ['off', 'uit']]],
    ['xmasHats', 'Kerstmutsen met kerst', 'anders houden ze hun eigen hoofddeksel op'],
    ['holidays', 'Feestdagen', 'Sinterklaas, Koningsdag, oud en nieuw, Pasen'],
    ['snacks', 'Hollandse snacks', 'kroket bij de lunch, vrijdagmiddagborrel'],
  ]],
  ['Op het bureau', [
    ['lamp', 'Statuslampje'],
    ['ring', 'Rode ring op de vloer als hij wacht'],
    ['holo', 'Groene plus boven de vrije plek'],
    ['prLight', 'PR-lampje'],
    ['prComments', 'Uitroepteken bij onbeantwoorde opmerkingen', 'op een PR: geen reactie, commit of resolve erna', null, 'prLight'],
    ['papers', 'Papierstapel', 'context: één vel per 50k tokens'],
    ['tray', 'Bakje met gele briefjes', 'bestanden die nog niet gecommit zijn'],
    ['trayWarn', 'Oranje lampje op het bakje', 'meer dan 2 uur niet gecommit', null, 'tray'],
    ['phone', 'Telefoon die rinkelt', 'na 5 minuten wachten'],
    ['rack', 'Serverkastje', 'bij een achtergrondtaak'],
    ['deskMug', 'Mok op het bureau'],
    ['sparks', 'Codevonkjes bij het typen'],
  ]],
  ['Poppetjes', [
    ['hats', 'Hoofddeksels', 'kies ze per repo hieronder'],
    ['badges', 'Level-badge op het shirt'],
    ['interns', 'Stagiairs voor subagents'],
    ['waitRank', 'Wachtrijnummers', '! 1e, ! 2e …'],
    ['stuck', 'Rood vraagteken bij vastlopen'],
    ['urgent', 'Springen en wild zwaaien', 'na 5 minuten wachten'],
    ['celebrate', 'Feestjes met confetti', 'PR gemerged of lange klus af'],
    ['doze', 'Dutje na een uur pauze'],
  ]],
  ['In de pauze', [
    ['help', 'Meekijken bij een collega'],
    ['pong', 'Pingpong'],
    ['pool', 'Pool', 'twee agents spelen een potje aan de pooltafel'],
    ['darts', 'Darts', 'om de beurt drie pijltjes, drie rondes'],
    ['pizza', 'Pizzabezorger bij een merge', 'wie pauze heeft eet mee'],
    ['planes', 'Papieren vliegtuigjes', 'ze blijven liggen tot de stofzuiger komt'],
    ['dice', 'Dobbelen om de koffie'],
    ['plants', 'Planten worden slap en krijgen water'],
    ['spills', 'Knoeien met koffie en eten', null, null, 'roomba'],
  ]],
  ['Kantoor', [
    ['cat', 'De kat'],
    ['prBoard', 'PR-bord aan de muur', "al je open PR's als plakbriefjes, ook zonder sessie"],
    ['prBoardNotify', 'Melding als een PR klaar is of actie nodig heeft', 'alleen als Meldingen (bij Weergave) ook aan staat', null, 'prBoard'],
    ['rabbit', 'CodeRabbit op het PR-bord', 'wanneer er weer een review vrij is, met een wachtrij; uit = ook niets automatisch starten', null, 'prBoard'],
    ['rabbitNotify', 'Melding als CodeRabbit een review vrij heeft', 'klik op de melding start de review; alleen als Meldingen ook aan staat', null, 'rabbit'],
    ['slack', 'Postduif met je Slack-berichten', 'landt op de vensterbank bij een ongelezen direct bericht; token in data/slack.json'],
    ['slackNotify', 'Melding bij een nieuw Slack-bericht', 'standaard uit, want Slack meldt het zelf al; alleen als Meldingen ook aan staat', null, 'slack'],
    ['graylogTv', 'Graylog op de tv', 'dashboard uit data/graylog.json, elke minuut ververst'],
    ['graylogAlarm', 'Tv knippert rood bij een alarm', 'bijvoorbeeld geen calls of veel fouten; de grenzen staan in graylog.mjs', null, 'graylogTv'],
    ['graylogPanic', 'Iemand raakt in paniek van het rode licht', 'een collega met pauze rent met zijn handen omhoog om de salontafel', null, 'graylogAlarm'],
    ['aquarium', 'Aquarium', 'een visje per gemergde PR van deze week'],
    ['commitTree', 'Commitboom', 'een blaadje per commit van vandaag'],
    ['drill', 'Brandoefening bij 100% limiet', 'zwaailichten, iedereen naar de verzamelplaats tot de reset'],
    ['roomba', 'Rommel op de vloer en de robotstofzuiger'],
  ]],
];
const HAT_NAMES = { cap: 'pet', beanie: 'muts', headphones: 'koptelefoon', tophat: 'hoge hoed', bandana: 'bandana', visor: 'zonneklep' };
const settingsEl = document.getElementById('settings'), settingsBtn = document.getElementById('btn-settings');

// pixels en meldingen hadden al een eigen opslag; de rest staat in 'settings'
const getSetting = (k) => (k === 'pixels' ? pixels : k === 'notify' ? notifyActive() : k === 'xmas' ? settings.xmas : on(k));
async function setSetting(k, v) {
  if (k === 'pixels') { pixels = v; applyPixels(); return; }
  if (k === 'notify') { await setNotify(v); syncSettingsUi(); return; }
  settings[k] = v; saveSettings();
  applySettingEffects(k);
  syncSettingsUi();
}
// wat niet elke frame vanzelf wordt bijgewerkt
function applySettingEffects(k) {
  if (k === 'xmas' || k === 'xmasHats') { xmasOn = xmasWanted(); applyXmas(); }
  if (k === 'holidays') { holiday = holidayNow(); applyHoliday(); }
  if (k === 'snacks') { updateSnackTray(); drawBoard(); }
  if (k === 'hats') for (const a of agents.values()) a.buildHat();
  if (k === 'badges') for (const a of agents.values()) a.updateBadge();
  if (k === 'plants') updatePlants();
  if (k === 'graylogTv') loadGraylog();
  if (k === 'slack') { loadSlack(); if (!on('slack')) closeSlackPanel(); }
  if (k === 'graylogAlarm') drawGraylog();
  if (k === 'prBoard' || k === 'rabbit') rabbitOffCheck();
  if (k === 'prBoard' || k === 'prComments' || k === 'rabbit' || k === 'rabbitNotify') { drawPrBoard(); if (prPanelFor === 'board') renderPrPanel(); }
  if (k === 'roomba' && !on('roomba')) { // rommel en geknoei meteen weg
    for (const l of litter) scene.remove(l); litter.length = 0;
    for (const sp of spills) scene.remove(sp.g); spills.length = 0;
  }
}

function settingsRow(key, label, hint, choices, needs) {
  const row = document.createElement('label');
  row.className = 'set-row'; row.dataset.key = key; if (needs) row.dataset.needs = needs;
  const text = Object.assign(document.createElement('span'), { className: 'set-text' });
  text.append(Object.assign(document.createElement('b'), { textContent: label }));
  if (hint) text.append(Object.assign(document.createElement('small'), { textContent: hint }));
  if (choices) {
    const sel = document.createElement('select');
    for (const [v, t] of choices) sel.append(new Option(t, v));
    sel.addEventListener('change', () => setSetting(key, sel.value));
    row.append(text, sel);
  } else {
    const box = Object.assign(document.createElement('input'), { type: 'checkbox' });
    box.addEventListener('change', () => setSetting(key, box.checked));
    row.append(box, text);
  }
  return row;
}
function buildSettings() {
  const body = settingsEl.querySelector('.set-body');
  body.textContent = '';
  for (const [title, items] of SETTINGS_SPEC) {
    const sec = document.createElement('section');
    const head = document.createElement('div'); head.className = 'set-head';
    const bools = items.filter((it) => !it[3] && it[0] !== 'notify').map((it) => it[0]);
    const all = Object.assign(document.createElement('button'), { type: 'button', className: 'set-all' });
    all.addEventListener('click', () => {
      const want = !bools.every(getSetting);
      for (const k of bools) {
        if (k === 'pixels') { pixels = want; applyPixels(); continue; }
        settings[k] = want; applySettingEffects(k);
      }
      saveSettings(); syncSettingsUi();
    });
    all.dataset.keys = bools.join(',');
    head.append(Object.assign(document.createElement('h3'), { textContent: title }), all);
    sec.append(head);
    for (const it of items) sec.append(settingsRow(...it));
    body.append(sec);
  }
  // per repo: hoofddeksel, kleur van het hoofddeksel, shirtkleur
  const sec = document.createElement('section');
  sec.innerHTML = '<div class="set-head"><h3>Per repo</h3></div><p class="set-note">Hoofddeksel, kleur van het hoofddeksel en shirtkleur voor iedereen die in die map werkt. Een vaag kleurvakje betekent automatisch; ↺ zet de repo terug.</p><div class="repo-list"></div>';
  body.append(sec);
  renderRepos();
  const foot = document.createElement('div'); foot.className = 'set-foot';
  const reset = Object.assign(document.createElement('button'), { type: 'button', textContent: 'Alles terug naar standaard', title: 'Zet alle schakelaars terug op standaard en de repo-keuzes op automatisch' });
  reset.addEventListener('click', () => {
    if (!confirm('Alle instellingen terug naar standaard, ook de keuzes per repo?')) return;
    const seen = settings.seenRepos;
    settings = { ...SETTING_DEFAULTS, repos: {}, seenRepos: seen };
    saveSettings();
    for (const k of Object.keys(SETTING_DEFAULTS)) applySettingEffects(k);
    for (const a of agents.values()) { a.applyShirt(); a.buildHat(); }
    renderRepos(); syncSettingsUi();
  });
  foot.append(reset);
  body.append(foot);
  syncSettingsUi();
}
function syncSettingsUi() {
  for (const row of settingsEl.querySelectorAll('.set-row')) {
    const k = row.dataset.key, v = getSetting(k), input = row.querySelector('input, select');
    if (input.type === 'checkbox') input.checked = !!v; else input.value = v;
    const blocked = row.dataset.needs && !on(row.dataset.needs);
    row.classList.toggle('blocked', !!blocked);
    input.disabled = !!blocked;
    row.title = blocked ? `Werkt alleen als "${SETTINGS_SPEC.flatMap((s) => s[1]).find((it) => it[0] === row.dataset.needs)[1]}" aan staat` : '';
  }
  for (const b of settingsEl.querySelectorAll('.set-all')) b.textContent = b.dataset.keys.split(',').every(getSetting) ? 'alles uit' : 'alles aan';
}

// alle projectmappen die we kennen: van nu, van eerder en uit de vaste lijst
function noteRepos(list) {
  let added = false;
  for (const s of list) { const r = repoOf(s); if (r && !settings.seenRepos.includes(r)) { settings.seenRepos.push(r); added = true; } }
  if (added) { saveSettings(); if (!settingsEl.hidden) renderRepos(); }
  else if (!settingsEl.hidden) markLiveRepos();
}
function liveRepoCounts() {
  const n = new Map();
  for (const a of agents.values()) if (!a.leaving) n.set(repoOf(a.session), (n.get(repoOf(a.session)) || 0) + 1);
  return n;
}
function updateRepo(folder, patch) {
  const cur = { ...repoSetting(folder), ...patch };
  for (const k of Object.keys(cur)) if (!cur[k]) delete cur[k];
  if (Object.keys(cur).length) settings.repos[folder] = cur; else delete settings.repos[folder];
  saveSettings();
  for (const a of agents.values()) if (repoOf(a.session) === folder) { a.applyShirt(); a.buildHat(); }
}
function renderRepos() {
  const box = settingsEl.querySelector('.repo-list');
  if (!box) return;
  const live = liveRepoCounts();
  const folders = [...new Set([...live.keys(), ...settings.seenRepos, ...Object.keys(HAT_BY_FOLDER), ...Object.keys(settings.repos)])].filter(Boolean)
    .sort((a, b) => (live.has(b) - live.has(a)) || a.localeCompare(b, 'nl'));
  box.textContent = '';
  const head = document.createElement('div'); head.className = 'repo-row repo-cols'; head.setAttribute('aria-hidden', 'true');
  for (const t of ['map', 'hoofddeksel', 'hoed', 'shirt', '']) head.append(Object.assign(document.createElement('span'), { textContent: t }));
  box.append(head);
  for (const folder of folders) {
    const rs = repoSetting(folder);
    const row = document.createElement('div'); row.className = 'repo-row'; row.dataset.folder = folder;
    const name = Object.assign(document.createElement('span'), { className: 'repo-name', title: folder });
    name.append(Object.assign(document.createElement('i')), document.createTextNode(folder));
    const sel = document.createElement('select'); sel.title = `Hoofddeksel voor ${folder}`; sel.setAttribute('aria-label', sel.title);
    sel.append(new Option(`${HAT_NAMES[hatFor(folder)]} (auto)`, ''));
    for (const [v, t] of Object.entries(HAT_NAMES)) sel.append(new Option(t, v));
    sel.append(new Option('geen', 'none'));
    sel.value = rs.hat || '';
    sel.addEventListener('change', () => updateRepo(folder, { hat: sel.value }));
    const color = (key, auto, title) => {
      const c = Object.assign(document.createElement('input'), { type: 'color', value: rs[key] || auto, title });
      c.setAttribute('aria-label', title);
      c.classList.toggle('auto', !rs[key]);
      c.addEventListener('input', () => { c.classList.remove('auto'); updateRepo(folder, { [key]: c.value }); });
      return c;
    };
    const hatCol = color('hatColor', hatColorFor(folder), `Kleur van het hoofddeksel voor ${folder}`);
    // shirt: automatisch heeft elke sessie zijn eigen kleur; de kiezer start op die van de eerste sessie in deze map
    const first = [...agents.values()].find((a) => repoOf(a.session) === folder);
    const shirt = color('shirt', first?.baseShirt || SHIRT[hash(folder) % SHIRT.length], `Shirtkleur voor ${folder}`);
    const back = Object.assign(document.createElement('button'), { type: 'button', className: 'repo-reset', textContent: '↺', title: `Alles voor ${folder} terug naar automatisch` });
    back.setAttribute('aria-label', back.title);
    back.addEventListener('click', () => { delete settings.repos[folder]; saveSettings(); for (const a of agents.values()) if (repoOf(a.session) === folder) { a.applyShirt(); a.buildHat(); } renderRepos(); });
    row.append(name, sel, hatCol, shirt, back);
    box.append(row);
  }
  markLiveRepos();
}
function markLiveRepos() {
  const live = liveRepoCounts();
  for (const row of settingsEl.querySelectorAll('.repo-row[data-folder]')) {
    const n = live.get(row.dataset.folder) || 0;
    row.querySelector('.repo-name i').style.background = n ? 'var(--green)' : 'transparent';
    row.querySelector('.repo-name').title = n ? `${row.dataset.folder}: ${n} op kantoor` : row.dataset.folder;
  }
}

// het paneel staat boven (of op een smal scherm onder) het bordje
function placeSettings() {
  const r = document.querySelector('.sign').getBoundingClientRect();
  if (r.top > innerHeight / 2) { settingsEl.style.top = ''; settingsEl.style.bottom = `${innerHeight - r.top + 14}px`; settingsEl.style.maxHeight = `${r.top - 30}px`; }
  else { settingsEl.style.bottom = ''; settingsEl.style.top = `${r.bottom + 14}px`; settingsEl.style.maxHeight = `${innerHeight - r.bottom - 30}px`; }
}
function openSettings() {
  renderRepos(); syncSettingsUi();
  settingsEl.hidden = false; settingsBtn.setAttribute('aria-expanded', 'true'); settingsBtn.setAttribute('aria-pressed', 'true');
  placeSettings();
  settingsEl.querySelector('input, select')?.focus({ preventScroll: true });
}
function closeSettings() {
  if (settingsEl.hidden) return false;
  settingsEl.hidden = true; settingsBtn.setAttribute('aria-expanded', 'false'); settingsBtn.setAttribute('aria-pressed', 'false');
  settingsBtn.focus({ preventScroll: true });
  return true;
}
settingsBtn.addEventListener('click', () => (settingsEl.hidden ? openSettings() : closeSettings()));
settingsEl.querySelector('.set-close').addEventListener('click', closeSettings);
addEventListener('resize', () => { if (!settingsEl.hidden) placeSettings(); });
buildSettings();

// ---------- start ----------
buildOffice(3);
resetView();
applyPixels();
applyXmas();
loadDay();
refresh();
setInterval(refresh, REFRESH * 1000);
if (TICK) setInterval(simulate, 33);
frame();
// Om te testen: ?watch zoomt in op het scherm van de eerste werkende agent, ?follow loopt mee met de eerste pauzerende.
const testParams = new URLSearchParams(location.search);
if (testParams.has('watch')) setTimeout(() => { const a = [...agents.values()].find((x) => x.state !== 'coffee'); if (a) enterFocus('screen', { deskIndex: a.deskIndex, agentId: a.id }); }, 2500);
if (testParams.has('follow')) setTimeout(() => { const a = [...agents.values()].find((x) => x.state === 'coffee'); if (a) enterFP(a); }, Number(testParams.get('follow')) * 1000 || 2500);
// ?helpnow: de eerste pauzerende agent gaat meteen meekijken bij een werkende collega
if (testParams.has('helpnow')) setTimeout(() => { const a = [...agents.values()].find((x) => x.state === 'coffee'); if (a) ACTIVITIES.help(a); }, 2500);
if (testParams.has('tv')) setTimeout(() => setTv(true), 1500);
// ?prsnow: open meteen de PR-lijst van de sessie met de meeste PR's
if (testParams.has('prsnow')) setTimeout(() => { const a = [...agents.values()].sort((x, y) => prsOf(y).length - prsOf(x).length)[0]; if (a && prsOf(a).length) openPrPanel(a); }, 3000);
if (testParams.has('prboard')) setTimeout(() => enterFocus('prBoard'), 3000); // testschakelaar: meteen inzoomen op het PR-bord
if (testParams.has('slackpanel')) setTimeout(openSlackPanel, 3000); // ?demo&slackpanel: de lijst met Slack-berichten meteen open
// ?catnow=pet of ?catnow=play: de eerste pauzerende agent gaat meteen naar de kat
// ?pizzanow: de bezorger komt meteen; ?planenow: iemand gooit meteen een vliegtuigje
if (testParams.has('pizzanow')) setTimeout(() => orderPizza([...agents.values()][0]), 2500);
if (testParams.has('planenow')) setTimeout(() => { const a = [...agents.values()].find((x) => idleFree(x) && planeTarget(x)); if (a) ACTIVITIES.plane(a); }, 2500);
// ?dartsnow: twee pauzerende agents gaan meteen darten
if (testParams.has('dartsnow')) setTimeout(() => { const [a, b] = [...agents.values()].filter((x) => x.state === 'coffee' && x.sub !== 'sleep' && !x.leaving); if (a && b) startDarts(a, b); }, 2500);
// ?poolnow: twee pauzerende agents gaan meteen poolen
if (testParams.has('poolnow')) setTimeout(() => { const [a, b] = [...agents.values()].filter((x) => x.state === 'coffee' && x.sub !== 'sleep' && !x.leaving); if (a && b && poolTable) startPool(a, b); }, 2500);
if (testParams.has('catnow')) { // wacht tot de kat ligt te slapen en er iemand pauze heeft
  const tryCat = () => { const a = [...agents.values()].find((x) => idleFree(x)); if (a && cat && (testParams.get('catnow') === 'play' || cat.mode === 'sleep')) (testParams.get('catnow') === 'play' ? playWithCat : petCat)(a); else setTimeout(tryCat, 1000); };
  setTimeout(tryCat, 2500);
}
// ?spillnow: de eerste pauzerende agent krijgt een mok en laat hem meteen vallen
if (testParams.has('spillnow')) setTimeout(() => { const a = [...agents.values()].find((x) => x.state === 'coffee' && x.sub !== 'sleep'); if (a) { a.holdItem('mug'); spill(a); } }, 2500);
// ?pongnow: twee pauzerende agents gaan meteen pingpongen
if (testParams.has('pongnow')) setTimeout(() => { const [a, b] = [...agents.values()].filter((x) => x.state === 'coffee' && x.sub !== 'sleep'); if (a && b) startPong(a, b); }, 2500);
// ?focus=board of ?focus=clock zoomt meteen in (handig om te testen)
const startFocus = new URLSearchParams(location.search).get('focus');
if (WALL_ITEMS[startFocus]) {
  setTimeout(() => enterFocus(startFocus), 1500);
  const back = Number(new URLSearchParams(location.search).get('back'));
  if (back) setTimeout(exitFocus, 1500 + back * 1000); // ?back=N: na N seconden weer terug
}
