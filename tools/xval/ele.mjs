import fs from 'fs';
import { pathToFileURL } from 'url';
const P = process.argv[2];
const E = await import(pathToFileURL(`${P}/js/engine.js`).href);
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const ranges = JSON.parse(fs.readFileSync(`${P}/data/ranges.json`, 'utf8')).ranges;
const theirs = JSON.parse(fs.readFileSync('theirs.json', 'utf8')).rows;
const names = ['비르투오사', '트라고디아', '디아만테', '님프', '워미', '블레이즈 디 이그나이팅 스파크', '미스 크리스틴', '만트라', '그레이스베어러', '발라크빈', '보빙', '보타니', '위', '케언', '크랙본', '필라에', 'PhonoR-0'];
for (const name of names) {
  const op = ops.find((o) => o.name === name); if (!op) { console.log(name, '없음'); continue; }
  const elite = op.phases.length - 1; const melee = op.pos === 'MELEE';
  for (let sk = -1; sk < op.skills.length; sk++) {
    const cfg = { id: op.id, uid: 'a', elite, level: op.phases[elite].max, pot: 1, trust: 100, skill: Math.max(0, sk), skillLv: 10, mod: null, pos: { x: 5, y: 3 }, dir: 0, buff: {} };
    if (sk < 0) continue;
    const r = E.simulateAll([{ op, cfg }], { dummies: [{ x: 6, y: 3, def: 500, res: 20, hp: 0, ele: Number(process.argv[3] || 1000) }], duration: 300, hitsTaken: 1 }, ranges);
    const u = r.units[0]; const t = theirs.find((x) => x.id === op.id && x.skill === sk + 1);
    console.log(`${name} S${sk + 1} [${u.kind}] DPS ${u.dps.toFixed(0)} (스킬 중 ${u.skillDps == null ? '-' : u.skillDps.toFixed(0)}) | 원소 ${(u.eleDamage / 300).toFixed(0)}/s 폭발 ${u.eleBursts}회 누적 ${(u.eleBuild / 300).toFixed(1)}/s | 타 ${t ? t.dps[1].toFixed(0) + ' (조건끔 ' + t.low[1].toFixed(0) + ')' : '-'}`);
  }
}
