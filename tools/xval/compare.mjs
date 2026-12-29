// 사용: node compare.mjs <프로젝트 경로> <theirs.json> <출력 json> [이름 필터]
import fs from 'fs';
import { pathToFileURL } from 'url';
const [proj, theirsPath, outPath, filter] = process.argv.slice(2);
const E = await import(pathToFileURL(`${proj}/js/engine.js`).href);
const data = JSON.parse(fs.readFileSync(`${proj}/data/operators.json`, 'utf8'));
const ranges = JSON.parse(fs.readFileSync(`${proj}/data/ranges.json`, 'utf8')).ranges;
const theirs = JSON.parse(fs.readFileSync(theirsPath, 'utf8'));
const byId = new Map(data.operators.map((o) => [o.id, o]));
const DX = 6, DY = 3;

// 허수아비 하나가 평타·스킬 범위에 모두 들어오는 가장 가까운 자리
function place(op, cfg) {
  let best = null;
  for (let y = 0; y < 7; y++) for (let x = 0; x < 11; x++) {
    if (x === DX && y === DY) continue;
    for (const dir of [0, 1, 2, 3]) {
      const pos = { x, y, dir };
      const inB = E.rangeTiles(ranges, E.baseRangeId(op, cfg), pos).some(([a, b]) => a === DX && b === DY);
      const inS = E.rangeTiles(ranges, E.skillRangeId(op, cfg), pos, E.skillRangeExt(op, cfg)).some(([a, b]) => a === DX && b === DY);
      if (!inB && !inS) continue;
      const score = (inB && inS ? 0 : 50) + Math.abs(x - DX) + Math.abs(y - DY) + (dir ? 0.1 : 0);
      if (!best || score < best.score) best = { ...pos, score };
    }
  }
  return best || { x: DX - 1, y: DY, dir: 0 };
}

const rows = [];
for (const t of theirs.rows) {
  const op = byId.get(t.id);
  if (!op) { rows.push({ ...t, miss: 'no-op' }); continue; }
  if (filter && !op.name.includes(filter) && !t.key.toLowerCase().includes(filter.toLowerCase())) continue;
  const elite = E.maxElite(op), si = t.skill - 1;
  if (si >= op.skills.length) continue;
  const cfg = { elite, level: E.maxLevel(op, elite), trust: 100, pot: 1, skill: si, skillLv: si < 0 ? 1 : op.skills[si].levels.length, mod: '', modLv: 3, talentsOff: [], dmg: op.dmg, dmgOn: '', buff: { atkPct: 0, atkFlat: 0, aspd: 0, dmgPct: 0 } };
  cfg.pos = place(op, cfg);
  const mine = [];
  let meta = null;
  for (const [def, res] of theirs.points) {
    const r = E.simulateAll([{ op, cfg }], { dummies: [{ x: DX, y: DY, def, res, hp: 0 }], duration: 300, hitsTaken: 1 }, ranges);
    const u = r.units[0];
    const steady = ['timed', 'ammo', 'permanent', 'deploy'].includes(u.kind);
    mine.push({ skill: u.skillDps, avg: u.dps, off: u.off.dps, on: u.on.dps, use: (u.eleDamage > 0 && u.kind === 'permanent' ? u.dps : steady && u.skillDps != null ? u.skillDps : u.dps), ele: u.eleDamage > 0, tot: u.skillTotal ?? null });
    meta = { kind: u.kind, atk: u.base.atk, offAtk: u.off.atk, onAtk: u.on.atk, int: u.off.intervalSec, onInt: u.on.intervalSec, uptime: u.uptime, na: u.fx?.na || '', note: u.fx?.note || '' };
  }
  rows.push({ id: t.id, name: op.name, key: t.key, skill: t.skill, sid: si >= 0 ? op.skills[si].id : '', rarity: op.rarity, sub: op.sub, dmg: op.dmg, theirs: t.dps, low: t.low, tname: t.name, tname2: t.name2, tAtk: t.atk, tInt: t.interval, tAspd: t.aspd, mine, ...meta });
}
fs.writeFileSync(outPath, JSON.stringify(rows));

const ok = rows.filter((r) => !r.miss);
const ratio = (r, k = 1) => (r.theirs[k] > 0 ? r.mine[k].use / r.theirs[k] : r.mine[k].use > 0 ? Infinity : 1);
const band = (lo, hi) => ok.filter((r) => { const q = Math.abs(ratio(r) - 1); return q >= lo && q < hi; }).length;
console.log('compared', ok.length, 'no-op', rows.length - ok.length);
console.log('기본 공격력 불일치(>0.6):', ok.filter((r) => Math.abs(r.atk - r.tAtk) > 0.6).length, '공격 간격 불일치:', ok.filter((r) => Math.abs(r.int - r.tInt / (r.tAspd / 100)) > 0.035).length);
console.log('방어500/저항20 기준 차이: <1%', band(0, 0.01), '| 1~5%', band(0.01, 0.05), '| 5~15%', band(0.05, 0.15), '| 15~50%', band(0.15, 0.5), '| >50%', band(0.5, Infinity));
if (filter || process.env.SHOW) for (const r of ok) console.log(`${r.name} S${r.skill} [${r.kind}] 타:${r.theirs.map((v) => v.toFixed(0)).join('/')} 내:${r.mine.map((m) => m.use.toFixed(0)).join('/')} (skill ${r.mine[1].skill?.toFixed(0)} avg ${r.mine[1].avg.toFixed(0)} off ${r.mine[1].off.toFixed(0)}) atk ${r.atk.toFixed(0)}/${r.tAtk.toFixed(0)} ${r.na || r.note}`);
