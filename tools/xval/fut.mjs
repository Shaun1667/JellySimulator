import fs from 'fs';
import { pathToFileURL } from 'url';
const P = process.argv[2];
const E = await import(pathToFileURL(`${P}/js/engine.js`).href);
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const ranges = JSON.parse(fs.readFileSync(`${P}/data/ranges.json`, 'utf8')).ranges;
for (const op of ops.filter((o) => o.future)) {
  const elite = op.phases.length - 1, out = [];
  for (let sk = 0; sk < Math.max(1, op.skills.length); sk++) {
    const cfg = { id: op.id, uid: 'a', elite, level: op.phases[elite].max, pot: 1, trust: 100, skill: op.skills.length ? sk : -1, skillLv: 10, mod: null, modLv: 3, pos: { x: 5, y: 3 }, dir: 0, buff: {} };
    const r = E.simulateAll([{ op, cfg }], { dummies: [{ x: 6, y: 3, def: 500, res: 20, hp: 0 }], duration: 300, hitsTaken: 1 }, ranges);
    const sl = E.skillLevel(op, cfg);
    out.push(`S${sk + 1} ${Math.round(r.units[0].dps)}${sl?.unknown?.length ? ' ?[' + sl.unknown.join(',') + ']' : ''}`);
  }
  console.log(op.name, '|', out.join(' | ').slice(0, 330));
}
