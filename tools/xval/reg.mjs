import fs from 'fs';
import { pathToFileURL } from 'url';
const P = process.argv[2];
const E = await import(pathToFileURL(`${P}/js/engine.js`).href);
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const ranges = JSON.parse(fs.readFileSync(`${P}/data/ranges.json`, 'utf8')).ranges;
let runs = 0, err = 0, nan = 0;
for (const op of ops) {
  const elite = op.phases.length - 1;
  for (let sk = 0; sk < Math.max(1, op.skills.length); sk++) for (const mod of [null, ...(op.modules || []).map((m) => m.id)]) {
    const cfg = { id: op.id, uid: 'a', elite, level: op.phases[elite].max, pot: 6, trust: 100, skill: sk, skillLv: 10, mod, modLv: 3, pos: { x: 5, y: 3 }, dir: 0, buff: {} };
    try {
      const r = E.simulateAll([{ op, cfg }], { dummies: [{ x: 6, y: 3, def: 500, res: 20, hp: 0 }], duration: 120, hitsTaken: 1 }, ranges);
      runs++; if (!Number.isFinite(r.units[0].dps)) { nan++; console.log('NaN', op.name, sk, mod); }
    } catch (e) { err++; if (err < 6) console.log('ERR', op.name, sk, mod, e.message); }
  }
}
console.log('runs', runs, 'errors', err, 'NaN', nan);
