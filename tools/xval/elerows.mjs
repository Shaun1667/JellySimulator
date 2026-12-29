import fs from 'fs';
import { dev } from './stats.mjs';
const rows = JSON.parse(fs.readFileSync('cmp.json', 'utf8')).filter((r) => !r.miss && r.mine[1].ele);
for (const r of rows) console.log(`${Math.abs(dev(r)) >= 0.01 ? '*' : ' '} ${r.name} S${r.skill} [${r.kind}] ${(dev(r) * 100).toFixed(1)}% 타 ${r.theirs.map((v) => v.toFixed(0)).join('/')} 끔 ${r.low.map((v) => v.toFixed(0)).join('/')} 내 ${r.mine.map((m) => m.use.toFixed(0)).join('/')} avg ${r.mine[1].avg.toFixed(0)} on ${r.mine[1].on.toFixed(0)}`);
