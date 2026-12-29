import fs from 'fs';
import { pathToFileURL } from 'url';
const [P, ...specs] = process.argv.slice(2);
const E = await import(pathToFileURL(`${P}/js/engine.js`).href);
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const ranges = JSON.parse(fs.readFileSync(`${P}/data/ranges.json`, 'utf8')).ranges;
const theirs = JSON.parse(fs.readFileSync('theirs.json', 'utf8')).rows;
for (const spec of specs) {
  const [name, sk] = spec.split(':'); const op = ops.find((o) => o.name === name); const elite = op.phases.length - 1;
  const out = [];
  for (const [def, res] of [[0, 0], [500, 20], [1500, 50]]) {
    const cfg = { id: op.id, uid: 'a', elite, level: op.phases[elite].max, pot: 1, trust: 100, skill: Math.max(0, sk - 1), skillLv: 10, mod: null, pos: { x: 5, y: 3 }, dir: 0, buff: {} };
    const u = E.simulateAll([{ op, cfg }], { dummies: [{ x: 6, y: 3, def, res, hp: 0 }], duration: 300, hitsTaken: 1 }, ranges).units[0];
    out.push(`dps ${u.dps.toFixed(0)} 1회 ${u.skillTotal?.toFixed(0)} 스킬중 ${u.skillDps?.toFixed(0)} 평타 ${u.off.dps.toFixed(0)} 발동 ${u.casts} [${u.kind}] atk ${u.off.atk.toFixed(0)}/${u.on?.atk?.toFixed(0)}`);
  }
  const t = theirs.find((x) => x.id === op.id && x.skill === Number(sk));
  console.log(`## ${name} S${sk}\n  내: ${out.join('\n      ')}\n  타: ${t ? t.dps.map((v) => v.toFixed(0)).join('/') + ' 끔 ' + t.low.map((v) => v.toFixed(0)).join('/') : '-'}`);
}
