// 의존성 없는 SVG 선 그래프. 십자선 + 툴팁 포함.
const NS = 'http://www.w3.org/2000/svg';
const el = (name, attrs = {}, parent) => {
  const n = document.createElementNS(NS, name);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, v);
  if (parent) parent.appendChild(n);
  return n;
};

export const fmt = (v) => {
  if (v == null || Number.isNaN(v)) return '–';
  const a = Math.abs(v);
  if (a >= 1e6) return `${+(v / 1e6).toFixed(2)}M`;
  if (a >= 1e4) return `${+(v / 1e3).toFixed(1)}K`;
  return Math.round(v).toLocaleString('ko-KR');
};

function niceTicks(max, n = 5) {
  if (max <= 0) return [0, 1];
  const raw = max / n;
  const mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw);
  const out = [];
  for (let v = 0; v <= max + step * 0.999; v += step) out.push(+v.toFixed(6));
  return out;
}

/**
 * series: [{ name, color, values:[y…] }], xs: [x…] (모든 시리즈 공통)
 * opts: { xLabel:(x)=>string, yLabel:(y)=>string, xTicks:[…], step:boolean,
 *         marks:[{ x, label, title }] — 가장 높은 선 위에 붉은 점과 번호로 찍는 시점 표시,
 *         points:[{ x, series, title }] — 해당 시리즈의 선 위에 노란 점으로 찍는 시점 표시 }
 */
export function lineChart(root, xs, series, opts) {
  root.innerHTML = '';
  const W = Math.max(320, root.clientWidth), H = Math.round(Math.min(360, Math.max(220, W * 0.42)));
  const m = { l: 52, r: 16, t: 10, b: 28 };
  const svg = el('svg', { viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.title }, root);
  const yMax = Math.max(1, ...series.flatMap((s) => s.values));
  const yT = niceTicks(yMax);
  const yTop = yT.at(-1);
  const x0 = xs[0], x1 = xs.at(-1);
  const X = (x) => m.l + ((x - x0) / (x1 - x0 || 1)) * (W - m.l - m.r);
  const Y = (y) => H - m.b - (y / yTop) * (H - m.t - m.b);

  const axis = el('g', { class: 'axis' }, svg);
  for (const t of yT) {
    el('line', { class: 'grid', x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t) }, svg);
    el('text', { x: m.l - 8, y: Y(t) + 4, 'text-anchor': 'end' }, axis).textContent = fmt(t);
  }
  for (const t of opts.xTicks) el('text', { x: X(t), y: H - 8, 'text-anchor': t === x1 ? 'end' : t === x0 ? 'start' : 'middle' }, axis).textContent = (opts.xTick || opts.xLabel)(t);

  for (const s of series) {
    const d = s.values.map((v, i) => `${i ? 'L' : 'M'}${X(xs[i]).toFixed(1)},${Y(v).toFixed(1)}`).join('');
    el('path', { d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round' }, svg);
  }

  // 시점 표시 (적이 쓰러진 순간): 그 시각에 가장 높은 선 위에 붉은 점 + 번호
  const marks = (opts.marks || []).filter((k) => k.x >= x0 && k.x <= x1).sort((a, b) => a.x - b.x);
  const valueAt = (s, x) => {
    let i = 0; while (i < xs.length - 2 && xs[i + 1] < x) i++;
    const a = xs[i], b = xs[i + 1] ?? a, t = b > a ? (x - a) / (b - a) : 0;
    return s.values[i] + ((s.values[i + 1] ?? s.values[i]) - s.values[i]) * Math.min(1, Math.max(0, t));
  };
  const points = (opts.points || []).filter((k) => k.x >= x0 && k.x <= x1 && series[k.series]);
  for (const k of points) el('circle', { class: 'cast-dot', cx: X(k.x), cy: Y(valueAt(series[k.series], k.x)), r: 4 }, svg);
  const placed = [];
  for (const k of marks) {
    const cx = X(k.x), base = Y(Math.max(0, ...series.map((s) => valueAt(s, k.x))));
    let cy = Math.max(m.t + 10, base);
    while (placed.some((p) => Math.abs(p.cx - cx) < 20 && Math.abs(p.cy - cy) < 20)) cy -= 21; // 겹치면 위로 쌓는다
    if (cy < m.t + 10) cy = Math.min(H - m.b - 10, Math.max(...placed.filter((p) => Math.abs(p.cx - cx) < 20).map((p) => p.cy)) + 21);
    placed.push({ cx, cy });
    el('line', { class: 'mark-line', x1: cx, x2: cx, y1: cy, y2: H - m.b }, svg);
    el('circle', { class: 'mark-dot', cx, cy, r: 9 }, svg);
    el('text', { class: 'mark-num', x: cx, y: cy + 3.5, 'text-anchor': 'middle' }, svg).textContent = k.label;
  }

  // 호버 레이어
  const cross = el('line', { class: 'cross', y1: m.t, y2: H - m.b, visibility: 'hidden' }, svg);
  const dots = series.map((s) => el('circle', { r: 4, fill: s.color, stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden' }, svg));
  const tip = document.createElement('div');
  tip.className = 'tip'; tip.hidden = true; root.appendChild(tip);
  const hit = el('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent' }, svg);

  const move = (ev) => {
    const box = svg.getBoundingClientRect();
    const px = ((ev.clientX - box.left) / box.width) * W;
    const xv = x0 + ((px - m.l) / (W - m.l - m.r)) * (x1 - x0);
    let i = 0;
    for (let k = 1; k < xs.length; k++) if (Math.abs(xs[k] - xv) < Math.abs(xs[i] - xv)) i = k;
    const cx = X(xs[i]);
    cross.setAttribute('x1', cx); cross.setAttribute('x2', cx); cross.setAttribute('visibility', 'visible');
    dots.forEach((d, k) => { d.setAttribute('cx', cx); d.setAttribute('cy', Y(series[k].values[i])); d.setAttribute('visibility', 'visible'); });
    const rows = series.map((s, k) => ({ s, v: s.values[i], k })).sort((a, b) => b.v - a.v)
      .map(({ s, v }) => `<div><i class="sw" style="background:${s.color}"></i>${s.name}<em>${opts.yLabel(v)}</em></div>`).join('');
    const half = (xs[1] - xs[0]) / 2 || 0;
    const near = marks.filter((k) => Math.abs(k.x - xs[i]) <= half + 1e-9).map((k) => `<div><i class="sw mark-sw"></i>${k.title}</div>`).join('');
    const cast = points.filter((k) => Math.abs(k.x - xs[i]) <= half + 1e-9).map((k) => `<div><i class="sw cast-sw"></i>${k.title}</div>`).join('');
    tip.innerHTML = `<b>${opts.xLabel(xs[i])}</b>${rows}${cast}${near}`;
    tip.hidden = false;
    const scale = box.width / W;
    const left = cx * scale + 14;
    tip.style.left = `${left + tip.offsetWidth > box.width ? cx * scale - tip.offsetWidth - 14 : left}px`;
    tip.style.top = `${m.t * scale + 4}px`;
  };
  const leave = () => { cross.setAttribute('visibility', 'hidden'); dots.forEach((d) => d.setAttribute('visibility', 'hidden')); tip.hidden = true; };
  hit.addEventListener('pointermove', move);
  hit.addEventListener('pointerdown', move);
  hit.addEventListener('pointerleave', leave);
}
