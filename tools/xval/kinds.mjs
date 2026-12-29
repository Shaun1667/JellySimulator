import fs from 'fs';
import { dev } from './stats.mjs';
const rows = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).filter((r) => !r.miss && r.skill > 0);
const g = {};
for (const r of rows) { const k = ['timed', 'permanent', 'ammo'].includes(r.kind) ? '지속형' : '즉발·폭발·기타'; g[k] = g[k] || [0, 0, 0]; const d = Math.abs(dev(r)); g[k][d < 0.05 ? 0 : d < 0.15 ? 1 : 2]++; }
console.log(JSON.stringify(g));
const big = rows.filter((r) => Math.abs(dev(r)) >= 0.15);
console.log('15%+ 중 미반영 주석 있는 것', big.filter((r) => r.note || r.na).length, '/', big.length);
