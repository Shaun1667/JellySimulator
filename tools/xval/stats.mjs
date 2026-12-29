import fs from 'fs';
const rows = JSON.parse(fs.readFileSync(process.argv[2], 'utf8')).filter((r) => !r.miss);
// 타 계산기의 "조건 전부 켬"과 "전부 끔" 사이에 들어오면 일치로 본다
const dev1 = (r, k, m) => {
  const lo = Math.min(r.theirs[k], r.low[k]), hi = Math.max(r.theirs[k], r.low[k]);
  if (m >= lo * 0.99 && m <= hi * 1.01) return 0;
  const ref = m < lo ? lo : hi;
  return ref > 0 ? m / ref - 1 : m > 1 ? 9 : 0;
};
// 지속형 스킬은 실측 구간 평균(use)과 정상 상태 DPS(on) 중 가까운 쪽으로 본다 (상대 계산기는 정상 상태 공식)
export const dev = (r, k = 1) => {
  const a = dev1(r, k, r.mine[k].use);
  // 즉발·폭발·배치형: 상대가 '스킬 1회 총 대미지'를 내놓는 경우가 있어 그 기준으로도 본다
  if (['instant', 'burst', 'deploy'].includes(r.kind) && r.mine[k].tot > 0) { const t = dev1(r, k, r.mine[k].tot); const o = r.kind === 'deploy' && r.mine[k].on > 0 ? dev1(r, k, r.mine[k].on) : a; return [t, o, a].sort((x, y) => Math.abs(x) - Math.abs(y))[0]; }
  if (r.mine[k].ele) return a; // 원소 대미지는 정상 상태 공식(on)에 없으므로 실측 평균으로만 본다
  if (!['timed', 'ammo', 'permanent', 'deploy'].includes(r.kind) || !(r.mine[k].on > 0)) return a;
  const b = dev1(r, k, r.mine[k].on);
  return Math.abs(b) < Math.abs(a) ? b : a;
};
const b = (a, lo, hi) => a.filter((r) => { const d = Math.abs(dev(r)); return d >= lo && d < hi; }).length;
for (const [nm, a] of [['평타', rows.filter((r) => r.skill === 0)], ['스킬', rows.filter((r) => r.skill > 0)]])
  console.log(nm, a.length, '| 일치(1% 이내 또는 조건 범위 안)', b(a, 0, 0.01), '| 1~5%', b(a, 0.01, 0.05), '| 5~15%', b(a, 0.05, 0.15), '| 15~50%', b(a, 0.15, 0.5), '| >50%', b(a, 0.5, 1e9));
