import fs from 'fs';
import { pathToFileURL } from 'url';
const P = process.argv[2];
const E = await import(pathToFileURL(`${P}/js/engine.js`).href);
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const ranges = JSON.parse(fs.readFileSync(`${P}/data/ranges.json`, 'utf8')).ranges;
for (const [name, sk] of [['안젤리나 더 멜로우 위시', 2], ['홈바운드', 1], ['클레멘티아', 0]]) for (const mass of [undefined, 1, 3, 4]) {
  const op = ops.find((o) => o.name === name), e = op.phases.length - 1;
  const cfg = { id: op.id, uid: 'a', elite: e, level: op.phases[e].max, pot: 1, trust: 100, skill: sk, skillLv: 10, mod: null, pos: { x: 5, y: 3 }, dir: 0, buff: {} };
  const r = E.simulateAll([{ op, cfg }], { dummies: [{ x: 6, y: 3, def: 500, res: 20, hp: 0, mass }], duration: 300, hitsTaken: 1 }, ranges);
  console.log(name, 'S' + (sk + 1), '무게', mass, Math.round(r.units[0].dps));
}
