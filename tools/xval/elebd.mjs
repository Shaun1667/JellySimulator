import fs from 'fs';
import { pathToFileURL } from 'url';
const P = process.argv[2];
const E = await import(pathToFileURL(`${P}/js/engine.js`).href);
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const ranges = JSON.parse(fs.readFileSync(`${P}/data/ranges.json`, 'utf8')).ranges;
const T = Number(process.env.T || 300), HT = Number(process.env.HT ?? 1);
for (const a of process.argv.slice(3)) {
  const [name, sk] = a.split(':'); const op = ops.find((o) => o.name === name); const s = Number(sk);
  const cfg = { id: op.id, uid: 'a', elite: op.phases.length - 1, level: op.phases.at(-1).max, pot: 1, trust: 100, skill: Math.max(0, s - 1), skillLv: s ? 10 : 1, mod: null, pos: { x: 5, y: 3 }, dir: 0, buff: {} };
  if (!s) cfg.skill = -1;
  const r = E.simulateAll([{ op, cfg }], { dummies: [{ x: 6, y: 3, def: 500, res: 20, hp: 0 }], duration: T, hitsTaken: HT }, ranges); const u = r.units[0];
  console.log(`${name} S${s} [${u.kind}] dps ${u.dps.toFixed(0)} = 타격 ${((u.total - u.eleDamage) / T).toFixed(0)} + 원소 ${(u.eleDamage / T).toFixed(0)} | 폭발 ${u.eleBursts}회(${(T / Math.max(1, u.eleBursts)).toFixed(1)}초마다) 누적 ${(u.eleBuild / T).toFixed(0)}/초 | 발동 ${u.casts} 가동 ${(u.uptime * 100).toFixed(0)}% 스킬중 ${u.skillDps?.toFixed(0)} atk ${u.off.atk.toFixed(0)}/${u.on.atk.toFixed(0)} int ${u.off.intervalSec.toFixed(2)}/${u.on.intervalSec.toFixed(2)}`);
}
