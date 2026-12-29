import fs from 'fs';
import { pathToFileURL } from 'url';
const P = process.argv[2];
const E = await import(pathToFileURL(`${P}/js/engine.js`).href);
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const ranges = JSON.parse(fs.readFileSync(`${P}/data/ranges.json`, 'utf8')).ranges;
const mk = (name, sk, mod) => { const op = ops.find((o) => o.name === name), e = op.phases.length - 1; const m = mod ? op.modules.find((z) => z.type === mod) : null; return { op, cfg: { id: op.id, uid: name, elite: e, level: op.phases[e].max, pot: 1, trust: 100, skill: sk, skillLv: 10, mod: m ? m.id : '', modLv: 3, pos: { x: 5, y: 3 }, dir: 0, buff: {}, tokens: [] } }; };
const run = (label, list, dummies) => { const r = E.simulateAll(list, { dummies: dummies.map((d) => ({ def: 500, res: 20, hp: 0, ele: 1000, ...d })), duration: 300, hitsTaken: 1 }, ranges); console.log(label.padEnd(36), r.units.map((u) => `${u.dps.toFixed(0)} (평타 ${u.off.dps.toFixed(0)}, 원소 ${(u.eleDamage / 300).toFixed(0)})`).join(' | ')); };
for (const mod of [null, 'LOR-X', 'LOR-D']) { run(`쏜즈 S3 ${mod} 근거리`, [mk('쏜즈', 2, mod)], [{ x: 6, y: 3 }]); run(`쏜즈 S3 ${mod} 원거리`, [mk('쏜즈', 2, mod)], [{ x: 6, y: 3, ranged: true }]); }
for (const mod of [null, 'MSC-Y', 'MSC-D']) { run(`에벤홀츠 S3 ${mod} 1마리`, [mk('에벤홀츠', 2, mod)], [{ x: 6, y: 3 }]); run(`에벤홀츠 S3 ${mod} 붙은 2마리`, [mk('에벤홀츠', 2, mod)], [{ x: 6, y: 3 }, { x: 7, y: 3 }]); run(`에벤홀츠 S3 ${mod} 떨어진 2마리`, [mk('에벤홀츠', 2, mod)], [{ x: 6, y: 3 }, { x: 6, y: 5 }]); }
