import fs from 'fs';
import { pathToFileURL } from 'url';
const P = process.argv[2];
const E = await import(pathToFileURL(`${P}/js/engine.js`).href);
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const rows = JSON.parse(fs.readFileSync('cmp.json', 'utf8'));
for (const a of process.argv.slice(3)) {
  const [name, sk] = a.split(':'); const op = ops.find((o) => o.name === name); const k = Number(sk) - 1;
  const e = op.phases.length - 1; const r = rows.find((x) => x.name === name && x.skill === k + 1);
  const t = E.activeTalents(op, { elite: e, level: op.phases[e].max, pot: 1, trust: 100, skill: Math.max(0, k), skillLv: 10 }).map((x) => JSON.stringify(x.bb)).join(' ');
  const s = k >= 0 ? op.skills[k] : null, l = s?.levels.at(-1);
  console.log(`${name} S${k + 1} atk ${r?.atk?.toFixed(0)} off ${r?.offAtk?.toFixed(0)} on ${r?.onAtk?.toFixed(0)} int ${r?.int?.toFixed(3)}/${r?.onInt?.toFixed(3)} tAtk ${r?.tAtk} tInt ${r?.tInt} | T ${t.slice(0, 200)} | ${s ? `${s.spType.replace('INCREASE_', '')} sp ${l.sp} init ${l.init} dur ${l.dur} ${JSON.stringify(l.bb).slice(0, 220)}` : ''}`);
}
