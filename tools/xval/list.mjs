import fs from 'fs';
import { dev } from './stats.mjs';
const [file, mode, minS, proj] = process.argv.slice(2);
const rows = JSON.parse(fs.readFileSync(file, 'utf8')).filter((r) => !r.miss);
const ops = JSON.parse(fs.readFileSync(`${proj}/data/operators.json`, 'utf8')).operators; const by = new Map(ops.map((o) => [o.id, o]));
const f = (a) => a.map((v) => v.toFixed(0)).join('/');
for (const r of rows.filter((r) => (mode === 's0' ? r.skill === 0 : r.skill > 0) && Math.abs(dev(r)) >= Number(minS)).sort((a, b) => dev(b) - dev(a))) {
  const op = by.get(r.id);
  console.log(`# ${r.name} S${r.skill} ${r.sub} [${r.kind}] ${(dev(r) * 100).toFixed(0)}% | 타 ${f(r.theirs)} (조건끔 ${f(r.low)}) | 내 ${f(r.mine.map((m) => m.use))} (avg ${r.mine[1].avg.toFixed(0)} off ${r.mine[1].off.toFixed(0)} on ${r.mine[1].on.toFixed(0)}) | atk ${r.atk.toFixed(0)}→${r.offAtk.toFixed(0)}/${r.onAtk.toFixed(0)} int ${r.int.toFixed(2)}/${r.onInt.toFixed(2)} tInt ${(r.tInt / (r.tAspd / 100)).toFixed(2)} up ${(r.uptime * 100).toFixed(0)}% ${r.na || r.note ? '· ' + (r.na || r.note).slice(0, 60) : ''}`);
  if (mode === 's0') { console.log('     trait', op.trait.replace(/\n/g, ' ').slice(0, 90), JSON.stringify(op.traitBB.at(-1)?.bb || {})); for (const t of op.talents) { const c = t.at(-1); console.log('     T', c.desc.replace(/\n/g, ' ').slice(0, 140), JSON.stringify(c.bb)); } }
}
