import fs from 'fs';
process.argv[2] = 'cmp.json';
const { dev } = await import('./stats.mjs');
const P = process.argv[3];
const all = JSON.parse(fs.readFileSync('cmp.json', 'utf8'));
const rows = all.filter((r) => !r.miss);
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const covered = new Set(rows.map((r) => r.id));
const bad = rows.map((r) => ({ r, d: dev(r) })).filter((x) => Math.abs(x.d) >= 0.01).sort((a, b) => Math.abs(b.d) - Math.abs(a.d));
const band = (d) => (Math.abs(d) >= 0.5 ? '50% 이상' : Math.abs(d) >= 0.15 ? '15~50%' : Math.abs(d) >= 0.05 ? '5~15%' : '1~5%');
const KIND = { timed: '지속', ammo: '탄약', permanent: '영구', instant: '즉발', burst: '폭발', deploy: '배치', none: '평타' };
let md = `# 교차 검증 결과 (일치 항목 제외)\n\n- 기준: 방어력 500 · 저항 20 허수아비 1개, 정예화·레벨·스킬 최대, 모듈 없음. 비교 상대는 오픈소스 계산기(ArknightsDpsCompare)이며 인게임 실측이 아닙니다.\n- 폭발·즉발·배치형 스킬은 평균 DPS와 "스킬 1회 총 대미지" 중 상대 값에 가까운 쪽으로 봅니다.\n- 일치 = 차이 1% 이내, 또는 상대 계산기의 "조건 전부 켬"과 "전부 끔" 사이에 들어온 경우.\n- 비교한 행 ${rows.length}개(오퍼레이터 ${covered.size}명) 중 일치 ${rows.length - bad.length}개, 아래 표는 나머지 ${bad.length}개입니다.\n- 상대 계산기에 없어 비교하지 못한 오퍼레이터: ${ops.length - covered.size}명 (맨 아래 목록).\n- 차이 = (내 값 ÷ 상대 값 − 1). 양수면 내 값이 높습니다.\n\n`;
for (const b of ['50% 이상', '15~50%', '5~15%', '1~5%']) {
  const list = bad.filter((x) => band(x.d) === b);
  md += `## 차이 ${b} — ${list.length}개\n\n| 오퍼레이터 | 스킬 | 유형 | 차이 | 내 값 | 상대 값 (조건 켬 / 끔) |\n|---|---|---|---:|---:|---:|\n`;
  for (const { r, d } of list) {
    const useOn = ['timed', 'ammo', 'permanent'].includes(r.kind) && r.mine[1].on > 0;
    md += `| ${r.name} | ${r.skill ? `S${r.skill}` : '평타'} | ${r.skill ? KIND[r.kind] || r.kind : '평타'} | ${d > 0 ? '+' : ''}${(d * 100).toFixed(0)}% | ${r.mine[1].use.toFixed(0)}${useOn ? ` (정상 상태 ${r.mine[1].on.toFixed(0)})` : ''}${['instant','burst','deploy'].includes(r.kind) && r.mine[1].tot > 0 ? ` (1회 ${r.mine[1].tot.toFixed(0)})` : ''} | ${r.theirs[1].toFixed(0)} / ${r.low[1].toFixed(0)} |\n`;
  }
  md += '\n';
}
md += `## 비교하지 못한 오퍼레이터 (${ops.length - covered.size}명)\n\n${ops.filter((o) => !covered.has(o.id)).map((o) => o.name).join(', ')}\n`;
fs.writeFileSync(`${P}/검증결과.md`, md);
const byOp = new Map(); for (const { r, d } of bad) byOp.set(r.name, Math.max(byOp.get(r.name) || 0, Math.abs(d)));
console.log('rows', rows.length, 'ops', covered.size, 'bad', bad.length, 'badOps', byOp.size, 'uncovered', ops.length - covered.size);
for (const b of ['50% 이상', '15~50%']) console.log(b, bad.filter((x) => band(x.d) === b).map(({ r, d }) => `${r.name} ${r.skill ? 'S' + r.skill : '평타'} ${(d * 100).toFixed(0)}%`).join(', '));
console.log('high', bad.filter((x) => x.d > 0).length, 'low', bad.filter((x) => x.d < 0).length);
