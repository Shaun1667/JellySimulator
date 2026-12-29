import fs from 'fs';
import { dev } from './stats.mjs';
const ld = (f) => JSON.parse(fs.readFileSync(f, 'utf8')).filter((r) => !r.miss);
const a = ld('cmp.json'), hi = new Map(ld('cmp_hi.json').map((r) => [r.id + '|' + r.skill, r]));
const rows = a.filter((r) => { const d = Math.abs(dev(r)); return d >= 0.01 && d < 0.05; });
let fixed = 0; const rest = [];
for (const r of rows) { const h = hi.get(r.id + '|' + r.skill); const d = h ? dev(h) : NaN; if (Math.abs(d) < 0.01) fixed++; else rest.push(`${r.name} S${r.skill} [${r.kind}] 30fps ${(dev(r) * 100).toFixed(1)}% → 300fps ${(d * 100).toFixed(1)}%`); }
console.log('rows', rows.length, '반올림 제거 시 일치', fixed); console.log(rest.join('\n'));
