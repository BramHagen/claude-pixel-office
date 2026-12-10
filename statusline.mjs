// Statusregel voor Claude Code: toont je 5-uurs- en weeklimiet onderaan de terminal,
// en bewaart ze in data/limits.json zodat het pixelkantoor ze kan laten zien.
// Claude Code geeft de gegevens via stdin (documentatie: https://code.claude.com/docs/en/statusline).
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
let input = '';
process.stdin.setEncoding('utf8');
process.stdin.on('data', (c) => (input += c));
process.stdin.on('end', () => {
  let data = {};
  try { data = JSON.parse(input.replace(/^﻿/, '')); } catch {}
  const rl = data.rate_limits || null;
  if (rl && (rl.five_hour || rl.seven_day)) {
    try {
      const dir = path.join(HERE, 'data');
      fs.mkdirSync(dir, { recursive: true });
      const file = path.join(dir, 'limits.json'), tmp = file + '.' + process.pid + '.tmp';
      fs.writeFileSync(tmp, JSON.stringify({ at: Date.now(), five_hour: rl.five_hour || null, seven_day: rl.seven_day || null }));
      fs.renameSync(tmp, file); // in één keer vervangen, zodat het kantoor nooit een half bestand leest
    } catch {}
  }
  const hm = (s) => new Date(s * 1000).toLocaleTimeString('nl-NL', { hour: '2-digit', minute: '2-digit' });
  const day = (s) => new Date(s * 1000).toLocaleDateString('nl-NL', { weekday: 'short' });
  const parts = [];
  if (rl?.five_hour) parts.push(`5u ${Math.round(rl.five_hour.used_percentage)}%${rl.five_hour.resets_at ? ` · reset ${hm(rl.five_hour.resets_at)}` : ''}`);
  if (rl?.seven_day) parts.push(`week ${Math.round(rl.seven_day.used_percentage)}%${rl.seven_day.resets_at ? ` · reset ${day(rl.seven_day.resets_at)} ${hm(rl.seven_day.resets_at)}` : ''}`);
  const model = data.model?.display_name || '';
  process.stdout.write(parts.length ? `${model ? model + ' | ' : ''}${parts.join(' | ')}` : model);
});
