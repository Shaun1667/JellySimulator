import fs from 'fs';
import { pathToFileURL } from 'url';
const P = process.argv[2];
const E = await import(pathToFileURL(`${P}/js/engine.js`).href);
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const ranges = JSON.parse(fs.readFileSync(`${P}/data/ranges.json`, 'utf8')).ranges;
const g = (n) => ops.find((o) => o.name === n);
const mk = (name, sk, mod, x = 5, y = 3, uid = name) => { const op = g(name), e = op.phases.length - 1; const m = mod ? op.modules.find((z) => z.type === mod) : null; return { op, cfg: { id: op.id, uid, elite: e, level: op.phases[e].max, pot: 1, trust: 100, skill: sk, skillLv: 10, mod: m ? m.id : '', modLv: 3, pos: { x, y }, dir: 0, buff: {}, tokens: [] } }; };
const run = (label, list, dummies = [{ x: 6, y: 3 }], dur = 300) => {
  const r = E.simulateAll(list, { dummies: dummies.map((d) => ({ def: 500, res: 20, hp: 0, ele: 1000, ...d })), duration: dur, hitsTaken: 1 }, ranges);
  console.log(label.padEnd(34), r.units.map((u) => `${u.dps.toFixed(0)} (원소 ${(u.eleDamage / dur).toFixed(0)}, 누적 ${(u.eleBuild / dur).toFixed(1)}/s, 폭발 ${u.eleBursts})`).join(' | '), '허수', r.dummies.map((d) => d.bursts || 0).join(','));
};
for (const [n, sk, mod] of [['로고스', 2, 'CCR-D'], ['이프리트', 1, 'BLA-D'], ['에벤홀츠', 2, 'MSC-D'], ['비비아나', 2, 'AFT-D'], ['쏜즈', 2, 'LOR-D'], ['만트라', 2, 'PRI-X'], ['미스 크리스틴', 0, 'PRI-X'], ['보타니', 0, null], ['트라고디아', 0, null], ['위', 2, null]]) {
  run(`${n} S${sk + 1} 모듈없음`, [mk(n, sk, null)]);
  if (mod) run(`${n} S${sk + 1} ${mod}`, [mk(n, sk, mod)]);
}
run('로고스 CCR-D 2마리', [mk('로고스', 2, 'CCR-D')], [{ x: 6, y: 3 }, { x: 7, y: 3 }]);
run('로고스 CCR-D +비르투오사 2마리', [mk('로고스', 2, 'CCR-D'), mk('비르투오사', 1, null, 5, 4)], [{ x: 6, y: 3 }, { x: 7, y: 3 }]);
run('에벤홀츠 MSC-D +비르투오사', [mk('에벤홀츠', 2, 'MSC-D'), mk('비르투오사', 1, null, 5, 4)]);
run('디아만테 S2 +비르투오사 S2', [mk('디아만테', 1, null), mk('비르투오사', 1, null, 5, 4)]);
run('발라크빈 S2 단독', [mk('발라크빈', 1, null)]);
run('발라크빈 S2 +비르투오사 S3', [mk('발라크빈', 1, null), mk('비르투오사', 2, null, 5, 4)]);
run('트라고디아 S3 2마리 인접', [mk('트라고디아', 2, null)], [{ x: 6, y: 3 }, { x: 7, y: 3 }]);
run('만트라 S3 +미스 크리스틴 S1', [mk('만트라', 2, 'PRI-X'), mk('미스 크리스틴', 0, 'PRI-X', 5, 4)]);
run('위 S3 +에이야퍄들라 S2', [mk('위', 2, null), mk('에이야퍄들라', 1, null, 4, 3)]);
run('에이야퍄들라 S2 단독', [mk('에이야퍄들라', 1, null, 4, 3)]);
