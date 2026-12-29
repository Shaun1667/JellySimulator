import fs from 'fs';
import { dev } from './stats.mjs';
const rows = JSON.parse(fs.readFileSync('cmp.json', 'utf8')).filter((r) => !r.miss);
const f = (a) => a.map((v) => v.toFixed(0)).join('/');
const out = rows.filter((r) => { const d = Math.abs(dev(r)); return d >= Number(process.env.LO || 0.01) && d < Number(process.env.HI || 0.05); }).sort((a, b) => (a.skill === 0) - (b.skill === 0) || a.kind.localeCompare(b.kind) || dev(b) - dev(a));
for (const r of out) console.log(`${r.name} S${r.skill} ${r.sub} [${r.kind}] ${(dev(r, 0) * 100).toFixed(1)}/${(dev(r) * 100).toFixed(1)}/${(dev(r, 2) * 100).toFixed(1)}% 타 ${f(r.theirs)}${r.low[1] !== r.theirs[1] ? ' 끔 ' + f(r.low) : ''} 내 ${f(r.mine.map((m) => m.use))} on ${r.mine[1].on.toFixed(0)} int ${r.int.toFixed(2)}/${r.onInt.toFixed(2)}`);
