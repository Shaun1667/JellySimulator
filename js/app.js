import { ELE_NAME,
  simulateAll, sweep, activeTalents, traitInfo, skillLevel, skillDamageType, renderDesc, maxLevel, maxElite, FPS,
  rangeTiles, baseRangeId, skillRangeId, skillRangeExt, isSplash, DEFAULT_SPLASH, tokenFor, tokenEntry,
} from './engine.js';
import { lineChart, fmt } from './chart.js';

const $ = (s, r = document) => r.querySelector(s);
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const ENEMY_ICON = (id) => `https://raw.githubusercontent.com/ArknightsAssets/ArknightsAssets2/cn/assets/dyn/arts/enemies/${id}.png`;
const AVATAR = (id) => `https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main/avatar/${id}.png`;
// 소장품·암호판 그림과 분대 그림은 저장소 안의 폴더가 다르다
const RELIC_ICON = (n) => `https://raw.githubusercontent.com/ArknightsAssets/ArknightsAssets2/cn/assets/dyn/${/_band_/.test(n) ? `ui/rogueliketopic/topics/${n.match(/^rogue_\d+/)[0]}/init/initreliciconpic` : 'arts/ui/rogueliketopic/itempic'}/${n}.png`;
const relicImg = (r) => `<span class="ric">${r.img ? `<img src="${RELIC_ICON(r.img)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
const PROF = { PIONEER: '뱅가드', WARRIOR: '가드', TANK: '디펜더', SNIPER: '스나이퍼', CASTER: '캐스터', MEDIC: '메딕', SUPPORT: '서포터', SPECIAL: '스페셜리스트' };
const DMG = { phys: '물리', arts: '마법', true: '트루', heal: '치유 (대미지 없음)' };
const MAX_CAST_DOTS = 40;
const MAX_OPS = 8, MAX_DUMMIES = 12, MAX_TOKENS = 5, COLS = 11, ROWS = 7;
const STORE = 'ak-dps-sim-v2';
const uid = () => Math.random().toString(36).slice(2);
const ENV0 = () => ({
  duration: 120, hitsTaken: 1, defDown: 0, defDownPct: 0, resDown: 0, fragile: 0,
  dummies: [{ uid: uid(), x: 6, y: 3, def: 500, res: 20, hp: 0, name: '' }],
  rogue: { topic: '', picks: {} }, // picks: { 소장품 id: 중첩 수 }
});

let OPS = [], ENEMIES = [], RANGES = {}, ROGUE = [], byId = new Map();
let state = { env: ENV0(), ops: [], tab: 'cum', sel: null };
let result = { units: [], dummies: [] };

// ── 상태 ────────────────────────────────────────────────────────────────────
function save() { try { localStorage.setItem(STORE, JSON.stringify(state)); } catch { /* 저장 못 해도 동작에는 지장 없음 */ } }
function restore() {
  try {
    const s = JSON.parse(localStorage.getItem(STORE));
    if (s?.env?.dummies && Array.isArray(s.ops)) state = { env: { ...ENV0(), ...s.env }, ops: s.ops.filter((o) => byId.has(o.id) && o.pos), tab: s.tab || 'cum', sel: null };
    state.ops.forEach(syncTokens);
  } catch { /* 깨진 저장값은 버린다 */ }
}

const occupied = (x, y, except) => state.ops.some((o) => (o.uid !== except && o.pos.x === x && o.pos.y === y) || (o.tokens || []).some((t) => t.uid !== except && t.pos.x === x && t.pos.y === y)) || state.env.dummies.some((d) => d.uid !== except && d.x === x && d.y === y);
const inMap = (x, y) => x >= 0 && y >= 0 && x < COLS && y < ROWS;

// 새 오퍼레이터는 1번 허수아비가 사거리에 들어오는 자리(가능하면 오른쪽을 보도록)에 놓는다
function autoPlace(op, cfg, near) {
  const target = state.env.dummies[0];
  let best = null;
  if (target) {
    for (const dir of [0, 2, 1, 3]) for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
      if (occupied(x, y)) continue;
      const hit = rangeTiles(RANGES, baseRangeId(op, cfg), { x, y, dir }).some(([tx, ty]) => tx === target.x && ty === target.y);
      if (!hit) continue;
      const score = (dir === 0 ? 0 : 100) + Math.abs(y - target.y) * 3 + Math.abs(x - target.x) + (near ? (Math.abs(x - near.x) + Math.abs(y - near.y)) * 0.1 : 0);
      if (!best || score < best.score) best = { x, y, dir, score };
    }
  }
  if (!best) for (let y = 0; y < ROWS && !best; y++) for (let x = 0; x < COLS && !best; x++) if (!occupied(x, y)) best = { x, y, dir: 0 };
  return { x: best.x, y: best.y, dir: best.dir };
}

function defaultCfg(op) {
  const elite = maxElite(op);
  const skill = op.skills.length - 1;
  const used = new Set(state.ops.map((o) => o.color));
  let color = 1; while (used.has(color)) color++;
  const cfg = {
    uid: uid(), id: op.id, color,
    elite, level: maxLevel(op, elite), pot: 1, trust: 100,
    skill, skillLv: skill >= 0 ? op.skills[skill].levels.length : 1,
    mod: '', modLv: 3, dmg: op.dmg, dmgOn: '', talentsOff: [], splash: DEFAULT_SPLASH,
    buff: { atkPct: 0, atkFlat: 0, aspd: 0, dmgPct: 0 },
  };
  cfg.pos = autoPlace(op, cfg);
  syncTokens(cfg);
  return cfg;
}

// ── 소환물 ──────────────────────────────────────────────────────────────────
// cfg.tokens: [{ uid, tid, pos }] — 오퍼레이터 선택 창이나 카드에서 직접 추가한다. 지금 고른 스킬에서 쓰는 소환물만 남긴다
function addToken(cfg, tok) {
  if (cfg.tokens.length >= MAX_TOKENS) return;
  const inst = { uid: uid(), tid: tok.id, pos: { x: -1, y: -1, dir: 0 } };
  cfg.tokens.push(inst);
  inst.pos = autoPlace({ phases: tok.phases }, { elite: Math.min(cfg.elite, tok.phases.length - 1) }, cfg.pos);
}
function syncTokens(cfg) {
  const tok = tokenFor(byId.get(cfg.id), cfg);
  cfg.tokens = tok ? (cfg.tokens || []).filter((t) => t.tid === tok.id && t.pos) : [];
}
const findTok = (id) => { for (const cfg of state.ops) { const inst = (cfg.tokens || []).find((t) => t.uid === id); if (inst) return { cfg, inst, tok: tokenFor(byId.get(cfg.id), cfg) }; } return null; };
const TOK_ELITE = (cfg, tok) => Math.min(cfg.elite, tok.phases.length - 1);

/** 시뮬레이션 목록: 오퍼레이터 바로 뒤에 그 소환물들이 온다. map[j] = { i: 오퍼 순번, t: 소환물 순번(-1 이면 본체) } */
function simList() {
  const list = [], map = [];
  state.ops.forEach((cfg, i) => {
    const op = byId.get(cfg.id), at = list.length, tok = tokenFor(op, cfg);
    list.push({ op, cfg }); map.push({ i, t: -1 });
    if (tok) (cfg.tokens || []).forEach((inst, t) => { list.push(tokenEntry(op, cfg, tok, inst, at)); map.push({ i, t }); });
  });
  return { list, map };
}

// ── 통합전략 소장품 ──────────────────────────────────────────────────────────
const rogueTopic = () => ROGUE.find((t) => t.id === state.env.rogue?.topic);
const pickedRelics = () => (rogueTopic()?.relics || []).filter((r) => r.fx && state.env.rogue.picks[r.id] != null);
/** 고른 소장품의 효과를 중첩 수까지 곱해 펼친다 */
function relicFx() {
  const out = [];
  for (const r of pickedRelics()) {
    const n = Math.max(0, Number(state.env.rogue.picks[r.id]) || 0);
    for (const e of r.fx) out.push(e.per ? { ...e, v: e.add ? 1 + e.v * n : e.v * n } : e);
  }
  return out;
}
// ── 통합전략 난이도 ──────────────────────────────────────────────────────────
// 고른 단계까지의 규칙이 모두 쌓인다. 적 능력치 변화만 계산에 넣는다
const WHO = { all: ['NORMAL', 'ELITE', 'BOSS'], E: ['ELITE'], B: ['BOSS'], EB: ['ELITE', 'BOSS'] };
const WHO_NAME = { all: '모든 적', E: '정예', B: '리더', EB: '정예·리더' };
function diffRules() {
  const t = rogueTopic(), key = t && state.env.rogue.diff?.[t.id];
  const cur = key && (t.diffs || []).find((d) => d.key === key);
  if (!cur) return [];
  return cur.mode === 'EASY' ? [cur] : t.diffs.filter((d) => d.mode === 'NORMAL' && d.grade <= cur.grade);
}
function diffFx() {
  const mk = () => ({ def: 0, hp: 0, res: 0, take: 1, takeAll: 1, early: null });
  const out = { NORMAL: mk(), ELITE: mk(), BOSS: mk() };
  for (const d of diffRules()) for (const e of d.fx || []) for (const c of WHO[e.who]) {
    const o = out[c];
    if (e.k === 'take' && e.dur) o.early = { mul: (o.early?.mul ?? 1) * (1 + e.v), dur: e.dur };
    else if (e.k === 'take' || e.k === 'takeAll') o[e.k] *= 1 + e.v; // 받는 피해 감소는 곱으로 겹친다고 본다
    else o[e.k] += e.v; // 능력치 증가는 합으로 겹친다고 본다
  }
  return out;
}
const dummyClass = (d) => (d.eid && ENEMIES.find((e) => e.id === d.eid)?.lvl) || (d.ele === 2000 ? 'ELITE' : 'NORMAL');
function diffDummy(d, fx) {
  const o = fx[dummyClass(d)];
  const out = { ...d, def: Math.round((d.def || 0) * (1 + o.def)), res: Math.min(100, (d.res || 0) + o.res), hp: Math.round((d.hp || 0) * (1 + o.hp)) };
  if (o.take !== 1) out._take = o.take;
  if (o.takeAll !== 1) out._takeAll = o.takeAll;
  if (o.early) out._early = { mul: o.early.mul, until: o.early.dur * FPS };
  return out;
}
const simEnv = () => { const fx = diffRules().length ? diffFx() : null; return { ...state.env, dummies: fx ? state.env.dummies.map((d) => diffDummy(d, fx)) : state.env.dummies, relicFx: relicFx() }; };
function renderDiff() {
  const t = rogueTopic(); if (!t) return;
  const diffs = t.diffs || [], cur = state.env.rogue.diff?.[t.id] || '';
  $('#rogue-diff').innerHTML = '<option value="">선택 안 함</option>' + diffs.map((d) => `<option value="${d.key}"${d.key === cur ? ' selected' : ''}>${esc(d.name)}${d.mode === 'NORMAL' ? ` ${d.grade}` : ''}</option>`).join('');
  const rules = diffRules();
  $('#diff-rules').innerHTML = rules.map((d) => `<li class="${d.fx ? 'on' : ''}"><b>${d.mode === 'NORMAL' ? d.grade : '–'}</b><span>${esc(d.rule)}${d.fx ? '<span class="badge">계산 반영</span>' : d.cond ? '<span class="badge warn" title="특정 작전·특정 적에만 걸려 계산에 넣지 않습니다">조건부 · 미반영</span>' : ''}</span></li>`).join('');
  $('#diff-rules').hidden = !rules.length;
  const fx = rules.length ? diffFx() : null, parts = [];
  if (fx) {
    const same = (k, f) => ['NORMAL', 'ELITE', 'BOSS'].map((c) => f(fx[c]));
    const line = (label, vals, fmtV, zero) => {
      if (vals.every((v) => v === zero)) return;
      if (vals.every((v) => v === vals[0])) { parts.push(`${label} ${fmtV(vals[0])}`); return; }
      parts.push(`${label} ${['일반', '정예', '리더'].map((nm, i) => (vals[i] === zero ? null : `${nm} ${fmtV(vals[i])}`)).filter(Boolean).join(' / ')}`);
    };
    const pct = (v) => `${v >= 0 ? '+' : ''}${Math.round(v * 100)}%`;
    line('방어력', same('def', (o) => o.def), pct, 0);
    line('HP', same('hp', (o) => o.hp), pct, 0);
    line('마법 저항', same('res', (o) => o.res), (v) => `+${v}`, 0);
    line('받는 물리·마법 피해', same('take', (o) => +(o.take - 1).toFixed(4)), pct, 0);
    line('받는 모든 피해', same('takeAll', (o) => +(o.takeAll - 1).toFixed(4)), pct, 0);
    line('등장 후 20초간 받는 물리·마법 피해', same('early', (o) => (o.early ? +(o.early.mul - 1).toFixed(4) : 0)), pct, 0);
  }
  $('#diff-sum').textContent = !rules.length ? (diffs.length ? '난이도를 고르면 그 단계까지 쌓인 변경점이 아래에 나옵니다.' : '') : parts.length ? `허수아비·적에 적용: ${parts.join(' · ')}` : '이 난이도까지는 DPS 계산에 영향을 주는 변경점이 없습니다.';
}
const KIND = { relic: '소장품', band: '분대', totem: '암호판' };
const kindOf = (r) => r.kind || 'relic';
const relicMark = (r) => (r.kind ? `<span class="kind">${KIND[r.kind]}</span>` : `<i class="rar ${r.rarity}"></i>`);
const relicBadges = (r) => (r.fx ? '' : '<span class="badge">DPS 영향 없음</span>')
  + (r.cond ? '<span class="badge" title="고르면 조건이 충족된 것으로 계산합니다">조건부</span>' : '')
  + (r.stack ? '<span class="badge">중첩</span>' : '')
  + (r.partial ? `<span class="badge warn">${r.fx ? '일부 미반영' : '계산 미반영'}</span>` : '');

function renderRogue() {
  const t = rogueTopic();
  $('#rogue-topic').value = t ? t.id : '';
  $('#rogue-box').hidden = !t;
  if (!t) return;
  renderDiff();
  const list = pickedRelics();
  $('#rogue-count').textContent = list.length ? `${list.length}개 선택 · 모든 오퍼레이터와 허수아비에 적용` : `계산에 반영되는 항목: ${['relic', 'band', 'totem'].map((k) => [k, t.relics.filter((r) => r.fx && kindOf(r) === k).length]).filter(([, n]) => n).map(([k, n]) => `${KIND[k]} ${n}개`).join(', ')}`;
  $('#rogue-picked').innerHTML = list.map((r) => `<li data-id="${r.id}">
      ${relicImg(r)}<span class="nm" title="${esc(r.usage)}">${relicMark(r)}${esc(r.name)}</span>
      ${r.stack ? `<label>${esc(r.stack.label || '중첩 수')}<input type="number" min="0" max="${r.stack.max}" step="1" value="${state.env.rogue.picks[r.id]}"></label>` : '<span></span>'}
      <button data-del title="해제" aria-label="${esc(r.name)} 해제">×</button>
      <small>${esc(r.usage)}${relicBadges(r)}</small></li>`).join('');
}

const rpick = { q: '', all: false, only: false, kind: '' };
function renderRelicList() {
  const t = rogueTopic(); if (!t) return;
  const picks = state.env.rogue.picks;
  const kinds = ['relic', 'band', 'totem'].filter((k) => t.relics.some((r) => kindOf(r) === k));
  if (!kinds.includes(rpick.kind)) rpick.kind = '';
  $('#relic-filters').innerHTML = kinds.map((k) => `<button data-kind="${k}" aria-pressed="${rpick.kind === k}">${KIND[k]}</button>`).join('') + `<i></i><button data-f="all" aria-pressed="${!rpick.all}">DPS에 영향 있는 것만</button><button data-f="only" aria-pressed="${rpick.only}">선택한 것만</button>`;
  const q = rpick.q.trim().toLowerCase();
  const list = t.relics.filter((r) => (!rpick.kind || kindOf(r) === rpick.kind) && (rpick.all || r.fx || r.partial) && (!rpick.only || picks[r.id] != null) && (!q || r.name.toLowerCase().includes(q) || r.usage.toLowerCase().includes(q)));
  $('#relic-list').innerHTML = list.length ? list.map((r) => `<li class="${picks[r.id] != null ? 'on' : ''}${r.fx ? '' : ' off'}"><label>
      <input type="checkbox" data-id="${r.id}"${picks[r.id] != null ? ' checked' : ''}${r.fx ? '' : ' disabled'}>
      ${relicImg(r)}<strong>${relicMark(r)}${esc(r.name)}${relicBadges(r)}</strong>
      <small>${esc(r.usage)}</small></label></li>`).join('') : '<li class="hint">조건에 맞는 소장품이 없습니다.</li>';
}

// ── 계산과 결과 표시 ─────────────────────────────────────────────────────────
function recompute() {
  const { list, map } = simList();
  const raw = simulateAll(list, simEnv(), RANGES);
  // 소환물이 준 대미지는 주인의 합계에 더하고, 소환물별 결과는 주인 아래에 따로 둔다
  const owners = [];
  raw.units.forEach((u, j) => {
    const m = map[j];
    if (m.t < 0) { u.tokens = []; u.self = { dps: u.dps, total: u.total }; owners[m.i] = u; return; }
    const o = owners[m.i];
    u.trapOff = !!list[j].cfg.trapOff;
    o.tokens.push(u); o.dps += u.dps; o.total += u.total;
    for (let k = 0; k < o.cum.length; k++) o.cum[k] += u.cum[k];
    u.perDummy.forEach((v, k) => { o.perDummy[k] += v; });
  });
  result = { units: owners, dummies: raw.dummies };
  state.ops.forEach((cfg, i) => renderResult(cfg, result.units[i]));
  renderMap();
  renderDummyNotes();
  renderChart();
  save();
}

const sec = (v) => (v == null ? '–' : `${+v.toFixed(1)}초`);
const stat = (label, value, sub = '', cls = '') => `<div class="stat ${cls}"><span>${label}</span><b>${value}</b>${sub ? `<small>${sub}</small>` : ''}</div>`;

function renderResult(cfg, r) {
  const card = $(`.card[data-uid="${cfg.uid}"]`);
  if (!card) return;
  const hasSkill = r.kind !== 'none';
  const oneShot = r.kind === 'instant' || r.kind === 'burst';
  const hitTxt = (p) => (p.targets ? `${fmt(p.hit)}${p.times > 1 ? ` × ${p.times}타` : ''}${p.targets > 1 ? ` · ${p.targets}명 타격` : ''}` : '대상 없음');
  const targetsTxt = hasSkill && r.on.targets !== r.off.targets ? `${r.off.targets} → ${r.on.targets}명` : `${r.off.targets}명`;
  $('.results', card).innerHTML = [
    stat('평균 DPS', fmt(r.dps), r.tokens.length ? `본체 ${fmt(r.self.dps)} + ${tokenFor(byId.get(cfg.id), cfg)?.trap ? '함정' : '소환물'} ${fmt(r.dps - r.self.dps)}` : `${state.env.duration}초 기준`, 'hero'),
    stat('총 대미지', fmt(r.total)),
    stat(oneShot ? '스킬 1회 대미지' : '스킬 중 DPS', hasSkill ? (oneShot ? fmt(r.skillTotal) : fmt(r.skillDps)) : '–', hasSkill ? (oneShot ? `${r.casts}회 발동` : `가동률 ${(r.uptime * 100).toFixed(0)}% · ${r.casts}회 발동`) : ''),
    stat('평타 DPS', fmt(r.off.dps), `${hitTxt(r.off)} / ${r.off.intervalSec.toFixed(2)}초`),
    stat('공격력', hasSkill && r.on.atk !== r.off.atk ? `${fmt(r.off.atk)} → ${fmt(r.on.atk)}` : fmt(r.off.atk), `기본 ${Math.round(r.base.atk)}`),
    stat('공격 간격', hasSkill && r.on.interval !== r.off.interval ? `${r.off.intervalSec.toFixed(2)} → ${r.on.intervalSec.toFixed(2)}초` : `${r.off.intervalSec.toFixed(2)}초`, `공격 속도 ${Math.round(r.off.aspd)}${hasSkill && r.on.aspd !== r.off.aspd ? ` → ${Math.round(r.on.aspd)}` : ''}`),
    stat('타격 대상', targetsTxt, hasSkill && r.on.targets !== r.off.targets ? '평타 → 스킬' : '사거리 안 허수아비'),
    stat('첫 스킬 발동', hasSkill ? sec(r.firstCast) : '–'),
    r.eleType || r.eleDamage > 0 ? stat('원소 대미지', `${fmt(r.eleDamage / state.env.duration)}/초`, r.eleType ? `${ELE_NAME[r.eleType]} 손상 초당 ${fmt(r.eleBuild / state.env.duration)} · 폭발 ${r.eleBursts}회` : '평균 DPS에 포함') : '',
    rogueTopic() && pickedRelics().length ? stat('소장품', `${r.relicN}개 효과`, r.relicN ? '이 오퍼레이터에 적용' : '해당하는 효과 없음') : '',
  ].join('');
  // 소환물
  const op = byId.get(cfg.id), tok = tokenFor(op, cfg), box = $('.tok-box', card);
  box.hidden = !tok;
  if (tok) {
    const full = cfg.tokens.length >= MAX_TOKENS;
    box.innerHTML = `<div class="tok-head"><b>${tok.trap ? '함정' : '소환물'} · ${esc(tok.name)}</b><span class="hint">${cfg.tokens.length}개 배치 · 대미지는 위 합계에 포함</span><button class="icon-btn" data-act="tok-add" ${full ? 'disabled' : ''}>${tok.trap ? '함정' : '소환물'} 추가</button></div>`
      + (r.tokens.map((t, k) => {
        const inst = cfg.tokens[k];
        if (tok.trap) return `<div class="tok-row${state.sel?.uid === inst.uid ? ' sel' : ''}" data-tuid="${inst.uid}"><span class="no">${k + 1}</span>
          <span><b>${fmt(t.dps)}</b> DPS</span><span>${t.trapOff ? '<em>다른 바둑돌과 맞닿아야 활성화됩니다</em>' : t.on.targets ? (t.total ? `${t.casts}회 발동 · 1회 ${fmt(t.skillTotal)}` : `${t.casts}회 발동 · 대미지 없이 효과만 부여`) : '<em>발동 범위 안에 허수아비 없음</em>'}</span><span>총 ${fmt(t.total)}</span>
          <button class="icon-btn" data-act="tok-locate">범위 보기</button><button class="icon-btn" data-act="tok-del" aria-label="함정 ${k + 1} 삭제">✕</button></div>`;
        const buffed = t.kind !== 'none' && (t.on.atk !== t.off.atk || t.on.intervalSec !== t.off.intervalSec || t.on.hit !== t.off.hit);
        return `<div class="tok-row${state.sel?.uid === inst.uid ? ' sel' : ''}" data-tuid="${inst.uid}"><span class="no">${k + 1}</span>
          <span><b>${fmt(t.dps)}</b> DPS</span>
          <span>${t.off.targets || t.on.targets ? `한 방 ${fmt(t.off.hit)}${buffed ? ` → ${fmt(t.on.hit)}` : ''} / ${t.off.intervalSec.toFixed(2)}${buffed && t.on.intervalSec !== t.off.intervalSec ? ` → ${t.on.intervalSec.toFixed(2)}` : ''}초` : '<em>범위 안에 허수아비 없음</em>'}</span>
          <span>공격력 ${fmt(t.off.atk)}${buffed && t.on.atk !== t.off.atk ? ` → ${fmt(t.on.atk)}` : ''} · ${DMG[t.fx?.type || tok.dmg] || DMG[tok.dmg]}</span>
          <button class="icon-btn" data-act="tok-locate">범위 보기</button><button class="icon-btn" data-act="tok-del" aria-label="소환물 ${k + 1} 삭제">✕</button></div>`;
      }).join('') || '<p class="hint">배치된 소환물이 없습니다.</p>')
      + (r.tokens[0]?.fx?.note ? `<p class="hint">계산 메모: ${esc(r.tokens[0].fx.note)}</p>` : '');
  }
  const warn = $('.warn-line', card);
  const none = !r.off.targets && !r.on.targets;
  warn.hidden = !(none || r.idle > 0.02);
  warn.textContent = none ? '사거리 안에 허수아비가 없습니다. 맵에서 위치나 방향을 바꿔 주세요.' : `전투 시간의 ${(r.idle * 100).toFixed(0)}% 동안 공격할 대상이 없었습니다.`;
}

function opNames() {
  return state.ops.map((cfg) => {
    const op = byId.get(cfg.id);
    const dup = state.ops.filter((o) => o.id === cfg.id).length > 1;
    return dup && cfg.skill >= 0 ? `${op.name} (${op.skills[cfg.skill].name})` : op.name;
  });
}

function renderChart() {
  const panel = $('#chart-panel');
  panel.hidden = !state.ops.length;
  $('#empty').hidden = !!state.ops.length;
  $('#add-op').disabled = state.ops.length >= MAX_OPS;
  if (!state.ops.length) return;

  const names = opNames();
  const color = (cfg) => `var(--series-${cfg.color})`;
  panel.querySelectorAll('[role=tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === state.tab)));
  $('#legend').innerHTML = state.ops.length > 1 ? state.ops.map((cfg, i) => `<span><i class="sw" style="background:${color(cfg)}"></i>${esc(names[i])}</span>`).join('') : '';

  const root = $('#chart');
  if (state.tab === 'cum') {
    const T = state.env.duration, step = T > 240 ? 2 : T > 90 ? 1 : 0.5;
    const xs = []; for (let t = 0; t <= T + 1e-9; t += step) xs.push(+t.toFixed(2));
    const tick = [10, 15, 20, 30, 60, 120].find((s) => T / s <= 8) || 120;
    const xTicks = []; for (let t = 0; t <= T; t += tick) xTicks.push(t);
    lineChart(root, xs, state.ops.map((cfg, i) => ({ name: esc(names[i]), color: color(cfg), values: xs.map((t) => result.units[i].cum[Math.min(result.units[i].cum.length - 1, Math.round(t * FPS))]) })),
      { title: '시간에 따른 누적 대미지', xTicks, xLabel: (t) => `${t}초`, yLabel: (v) => fmt(v),
        // 스킬 발동 시점 (너무 잦은 스킬은 점이 선을 덮으므로 생략)
        points: state.ops.flatMap((cfg, i) => { const at = result.units[i].castAt || []; return at.length > MAX_CAST_DOTS ? [] : at.map((t) => ({ x: t, series: i, title: `${esc(names[i])} 스킬 발동` })); }),
        // 허수아비가 아닌 적이 쓰러진 시점
        marks: state.env.dummies.map((d, i) => ({ d, i, at: result.dummies[i]?.killedAt })).filter((k) => k.d.name && k.at != null)
          .map((k) => ({ x: k.at, label: String(k.i + 1), title: `${k.i + 1}번 ${esc(k.d.name)} 처치 · ${sec(k.at)}` })) });
    const castN = state.ops.map((cfg, i) => (result.units[i].castAt || []).length);
    if (castN.some((v) => v > 0)) $('#legend').insertAdjacentHTML('beforeend', `<span><i class="sw cast-sw"></i>스킬 발동${castN.some((v) => v > MAX_CAST_DOTS) ? ` (${MAX_CAST_DOTS}회를 넘는 스킬은 생략)` : ''}</span>`);
    const kills = state.env.dummies.some((d, i) => d.name && result.dummies[i]?.killedAt != null);
    $('#legend').insertAdjacentHTML('beforeend', kills ? '<span><i class="sw mark-sw"></i>적 처치 시점 (숫자는 적 번호)</span>' : '');
  } else {
    const isDef = state.tab === 'def';
    const xs = []; for (let v = 0; v <= (isDef ? 3000 : 100); v += isDef ? 100 : 5) xs.push(v);
    const xTicks = isDef ? [0, 500, 1000, 1500, 2000, 2500, 3000] : [0, 20, 40, 60, 80, 100];
    const { list, map } = simList();
    const rawSweep = sweep(list, simEnv(), RANGES, isDef ? 'def' : 'res', xs);
    const data = state.ops.map(() => xs.map(() => 0));
    rawSweep.forEach((row, j) => row.forEach((v, k) => { data[map[j].i][k] += v; }));
    lineChart(root, xs, state.ops.map((cfg, i) => ({ name: esc(names[i]), color: color(cfg), values: data[i] })),
      { title: isDef ? '허수아비 방어력에 따른 평균 DPS' : '허수아비 마법 저항에 따른 평균 DPS', xTicks, xTick: (v) => (isDef ? String(v) : `${v}%`), xLabel: (v) => (isDef ? `모든 허수아비 방어 ${v}` : `모든 허수아비 저항 ${v}%`), yLabel: (v) => `${fmt(v)} DPS` });
  }

  const D = state.env.dummies;
  const order = state.ops.map((cfg, i) => i).sort((a, b) => result.units[b].dps - result.units[a].dps);
  $('#summary').innerHTML = `<thead><tr><th>오퍼레이터</th><th>평균 DPS</th><th>총 대미지</th><th>스킬 중 DPS</th><th>가동률</th>${D.map((d, k) => `<th title="방어 ${d.def} · 저항 ${d.res}">허수아비 ${k + 1}</th>`).join('')}</tr></thead><tbody>${order.map((i) => {
    const r = result.units[i], cfg = state.ops[i];
    return `<tr><td><i class="sw" style="background:${color(cfg)}"></i>${esc(names[i])}${r.tokens.length ? ` <span class="badge">${tokenFor(byId.get(cfg.id), cfg)?.trap ? '함정' : '소환물'} ${r.tokens.length} 포함</span>` : ''}</td><td>${fmt(r.dps)}</td><td>${fmt(r.total)}</td><td>${r.skillDps == null ? '–' : fmt(r.skillDps)}</td><td>${['none', 'instant', 'burst'].includes(r.kind) ? '–' : `${(r.uptime * 100).toFixed(0)}%`}</td>${r.perDummy.map((v) => `<td>${v ? fmt(v) : '–'}</td>`).join('')}</tr>`;
  }).join('')}</tbody><tfoot><tr><td>허수아비가 받은 대미지</td><td>${fmt(result.units.reduce((s, u) => s + u.dps, 0))}</td><td>${fmt(result.units.reduce((s, u) => s + u.total, 0))}</td><td></td><td></td>${result.dummies.map((d) => `<td>${fmt(d.taken)}${d.killedAt != null ? ` · ${sec(d.killedAt)} 처치` : ''}</td>`).join('')}</tr></tfoot>`;
}

// ── 맵 ──────────────────────────────────────────────────────────────────────
function renderMap() {
  const map = $('#map');
  map.style.gridTemplateColumns = `repeat(${COLS}, 1fr)`;
  const selOp = state.sel?.type === 'op' ? state.ops.find((o) => o.uid === state.sel.uid) : null;
  const range = new Set(), skillRange = new Set();
  const selTok = state.sel?.type === 'tok' ? findTok(state.sel.uid) : null;
  if (selTok?.tok) rangeTiles(RANGES, selTok.tok.phases[TOK_ELITE(selTok.cfg, selTok.tok)].r, selTok.inst.pos).forEach(([x, y]) => range.add(`${x},${y}`));
  const rc = selOp || selTok?.cfg;
  if (selOp) {
    const op = byId.get(selOp.id);
    rangeTiles(RANGES, baseRangeId(op, selOp), selOp.pos).forEach(([x, y]) => range.add(`${x},${y}`));
    if (skillRangeId(op, selOp) !== baseRangeId(op, selOp) || skillRangeExt(op, selOp)) rangeTiles(RANGES, skillRangeId(op, selOp), selOp.pos, skillRangeExt(op, selOp)).forEach(([x, y]) => skillRange.add(`${x},${y}`));
  }
  let html = '';
  for (let y = 0; y < ROWS; y++) for (let x = 0; x < COLS; x++) {
    const k = `${x},${y}`;
    const o = state.ops.find((c) => c.pos.x === x && c.pos.y === y);
    const di = state.env.dummies.findIndex((d) => d.x === x && d.y === y);
    let inner = '';
    let tk = null;
    if (!o && di < 0) for (const c of state.ops) { const inst = (c.tokens || []).find((t) => t.pos.x === x && t.pos.y === y); if (inst) { tk = { c, inst, tok: tokenFor(byId.get(c.id), c) }; break; } }
    if (tk?.tok) {
      inner = `<div class="ent ent-op ent-tok${state.sel?.uid === tk.inst.uid ? ' sel' : ''}" data-ent="tok" data-uid="${tk.inst.uid}" data-dir="${tk.inst.pos.dir}" title="${esc(tk.tok.name)} (${esc(byId.get(tk.c.id).name)}의 ${tk.tok.trap ? '함정' : '소환물'})" style="--c:var(--series-${tk.c.color});background-image:url(${AVATAR(tk.tok.id)})"><span>${esc(tk.tok.name.replace(/['‘’]/g, '').slice(0, 3))}</span></div>`;
    } else if (o) {
      const op = byId.get(o.id);
      inner = `<div class="ent ent-op${state.sel?.uid === o.uid ? ' sel' : ''}" data-ent="op" data-uid="${o.uid}" data-dir="${o.pos.dir}" title="${esc(op.name)}" style="--c:var(--series-${o.color});background-image:url(${AVATAR(op.id)})"></div>`;
    } else if (di >= 0) {
      const d = state.env.dummies[di], dead = result.dummies[di]?.killedAt != null;
      inner = `<div class="ent ent-dummy${state.sel?.uid === d.uid ? ' sel' : ''}${dead ? ' dead' : ''}" data-ent="dummy" data-uid="${d.uid}" title="${esc(d.name || `허수아비 ${di + 1}`)} · 방어 ${d.def} · 저항 ${d.res}"${d.eid ? ` style="background:linear-gradient(#000a,#000a),url('${ENEMY_ICON(d.eid)}') center/cover"` : ''}><b>${di + 1}</b><span>${d.def}/${d.res}</span></div>`;
    }
    html += `<div class="tile${range.has(k) ? ' range' : ''}${skillRange.has(k) ? ' range-skill' : ''}" data-x="${x}" data-y="${y}"${rc ? ` style="--rc:var(--series-${rc.color})"` : ''}>${inner}</div>`;
  }
  map.innerHTML = html;
  $('#rotate').disabled = !selOp && !selTok;
  $('#remove-sel').disabled = !state.sel;
  $('#map-hint').textContent = selTok?.tok
    ? `${selTok.tok.name} (${byId.get(selTok.cfg.id).name}의 소환물): 색칠된 칸이 공격 범위입니다. 끌어서 옮기고 R 키로 방향을 돌립니다.`
    : selOp
    ? `${byId.get(selOp.id).name}: 색칠된 칸이 평타 범위${skillRange.size ? ', 테두리 칸이 스킬 범위' : ''}입니다. 끌어서 옮기고 R 키로 방향을 돌립니다.`
    : '빈 칸을 누르면 오퍼레이터나 적을 골라 놓을 수 있습니다. 오퍼레이터와 허수아비는 끌어서 옮기고, 오퍼레이터를 누르면 공격 범위가 보입니다.';
}

function select(sel) {
  state.sel = sel;
  document.querySelectorAll('.dummy-row').forEach((r) => r.classList.toggle('sel', sel?.uid === r.dataset.uid));
  document.querySelectorAll('.tok-row').forEach((r) => r.classList.toggle('sel', sel?.uid === r.dataset.tuid));
  renderMap();
}

function addDummy(x, y, en) {
  if (state.env.dummies.length >= MAX_DUMMIES) return;
  if (x == null) {
    outer: for (let yy = 0; yy < ROWS; yy++) for (let xx = COLS - 1; xx >= 0; xx--) if (!occupied(xx, yy)) { x = xx; y = yy; break outer; }
  }
  const last = state.env.dummies.at(-1);
  const d = en ? { uid: uid(), x, y, def: en.def, res: en.res, hp: en.hp, name: en.name, eid: en.id, ele: en.lvl === 'NORMAL' ? 1000 : 2000, mass: en.mass ?? 1 }
    : { uid: uid(), x, y, def: last?.def ?? 500, res: last?.res ?? 20, hp: 0, name: '', mass: last?.mass ?? 1 };
  state.env.dummies.push(d);
  state.sel = { type: 'dummy', uid: d.uid };
  renderDummies(); recompute();
}

function removeSelected() {
  if (!state.sel) return;
  if (state.sel.type === 'tok') {
    const f = findTok(state.sel.uid); state.sel = null;
    if (f) { f.cfg.tokens = f.cfg.tokens.filter((t) => t !== f.inst); if (!f.cfg.tokens.length) f.cfg.tokOff = true; }
    recompute();
  } else if (state.sel.type === 'dummy') { state.env.dummies = state.env.dummies.filter((d) => d.uid !== state.sel.uid); state.sel = null; renderDummies(); recompute(); }
  else { state.ops = state.ops.filter((o) => o.uid !== state.sel.uid); state.sel = null; renderCards(); }
}

function rotateSelected() {
  const o = state.sel?.type === 'tok' ? findTok(state.sel.uid)?.inst : state.sel?.type === 'op' && state.ops.find((c) => c.uid === state.sel.uid);
  if (!o) return;
  o.pos.dir = (o.pos.dir + 1) % 4;
  recompute();
}

function initMap() {
  const map = $('#map');
  let drag = null;
  const tileAt = (ev) => document.elementFromPoint(ev.clientX, ev.clientY)?.closest?.('.tile');
  map.addEventListener('pointerdown', (ev) => {
    const ent = ev.target.closest('.ent');
    if (!ent) return;
    drag = { type: ent.dataset.ent, uid: ent.dataset.uid, x0: ev.clientX, y0: ev.clientY, moved: false };
    ev.preventDefault();
  });
  window.addEventListener('pointermove', (ev) => {
    if (!drag) return;
    if (Math.hypot(ev.clientX - drag.x0, ev.clientY - drag.y0) > 6) drag.moved = true;
    if (!drag.moved) return;
    map.querySelector(`.ent[data-uid="${drag.uid}"]`)?.classList.add('dragging');
    map.querySelectorAll('.tile.drop').forEach((t) => t.classList.remove('drop'));
    tileAt(ev)?.classList.add('drop');
  });
  window.addEventListener('pointerup', (ev) => {
    if (!drag) return;
    const d = drag; drag = null;
    const tile = tileAt(ev);
    if (d.moved && tile) {
      const x = Number(tile.dataset.x), y = Number(tile.dataset.y);
      if (!occupied(x, y, d.uid)) {
        if (d.type === 'tok') Object.assign(findTok(d.uid).inst.pos, { x, y });
        else if (d.type === 'op') Object.assign(state.ops.find((o) => o.uid === d.uid).pos, { x, y });
        else Object.assign(state.env.dummies.find((o) => o.uid === d.uid), { x, y });
      }
      state.sel = { type: d.type, uid: d.uid };
      document.querySelectorAll('.dummy-row').forEach((r) => r.classList.toggle('sel', state.sel.uid === r.dataset.uid));
      recompute();
    } else {
      // 제자리 클릭: 선택 (이미 선택된 오퍼레이터면 방향을 돌린다)
      if (d.type !== 'dummy' && state.sel?.uid === d.uid) rotateSelected();
      else select({ type: d.type, uid: d.uid });
    }
    map.dataset.justDragged = '1';
    setTimeout(() => { delete map.dataset.justDragged; }, 0);
  });
  map.addEventListener('click', (ev) => {
    if (map.dataset.justDragged || ev.target.closest('.ent')) return;
    const tile = ev.target.closest('.tile');
    if (!tile) return;
    const x = Number(tile.dataset.x), y = Number(tile.dataset.y);
    if (!inMap(x, y) || occupied(x, y)) return;
    openPicker({ x, y });
  });
  $('#rotate').addEventListener('click', rotateSelected);
  $('#remove-sel').addEventListener('click', removeSelected);
  document.addEventListener('keydown', (ev) => {
    if (ev.target.matches('input, select, textarea') || $('#picker').open) return;
    if (ev.key === 'r' || ev.key === 'R' || ev.key === 'ㄱ') rotateSelected();
    if (ev.key === 'Delete') removeSelected();
    if (ev.key === 'Escape') select(null);
  });
}

// ── 허수아비 목록 ────────────────────────────────────────────────────────────
function renderDummies() {
  $('#dummies').innerHTML = state.env.dummies.map((d, i) => `
    <div class="dummy-row${state.sel?.uid === d.uid ? ' sel' : ''}" data-uid="${d.uid}">
      <span class="no" title="맵에서 선택">${i + 1}</span>
      <label class="field">방어력<input type="number" data-d="def" value="${d.def}" min="0" step="50"></label>
      <label class="field">저항 %<input type="number" data-d="res" value="${d.res}" min="0" max="100" step="5"></label>
      <label class="field">체력<input type="number" data-d="hp" value="${d.hp || ''}" min="0" step="1000" placeholder="무한"></label>
      <label class="field" title="원소 손상이 이만큼 쌓이면 폭발합니다 (일반 1000, 정예·보스 2000)">원소 게이지<select data-d="ele"><option value="1000"${d.ele === 2000 ? '' : ' selected'}>1000</option><option value="2000"${d.ele === 2000 ? ' selected' : ''}>2000</option></select></label>
      <label class="field dummy-mass" title="적의 무게 등급 (0~13). 무게에 따라 달라지는 효과에 쓰입니다 (예: 무게 3 이하·3 이상 조건)">무게<input type="number" data-d="mass" value="${d.mass ?? 1}" min="0" max="13" step="1"></label>
      <label class="field dummy-chk" title="원거리 공격을 하는 적으로 봅니다 (쏜즈 중독 2배 등)">원거리<input type="checkbox" data-d="ranged"${d.ranged ? ' checked' : ''}></label>
      <button class="x" data-del aria-label="허수아비 ${i + 1} 삭제">✕</button>
      <span class="dummy-note"></span>
    </div>`).join('') || '<p class="hint">허수아비가 없습니다. 맵의 빈 칸을 누르거나 아래 버튼으로 추가하세요.</p>';
  $('#add-dummy').disabled = state.env.dummies.length >= MAX_DUMMIES;
}
function renderDummyNotes() {
  document.querySelectorAll('.dummy-row').forEach((row) => {
    const i = state.env.dummies.findIndex((d) => d.uid === row.dataset.uid);
    const d = state.env.dummies[i], r = result.dummies[i];
    if (!d || !r) return;
    const parts = [];
    if (d.name) parts.push(d.name);
    if (diffRules().length) { const e = diffDummy(d, diffFx()); if (e.def !== d.def || e.res !== d.res || e.hp !== (d.hp || 0)) parts.push(`난이도 적용 방어 ${e.def} · 저항 ${e.res}${e.hp ? ` · 체력 ${fmt(e.hp)}` : ''}`); }
    if (state.ops.length) parts.push(`받은 대미지 ${fmt(r.taken)}`);
    if (r.bursts) parts.push(`원소 폭발 ${r.bursts}회`);
    if (r.killedAt != null) parts.push(`${sec(r.killedAt)}에 처치`);
    $('.dummy-note', row).textContent = parts.join(' · ');
  });
}
function renderEnemyList(q) {
  const ul = $('#enemy-list');
  q = q.trim().toLowerCase();
  if (!q) { ul.hidden = true; return; }
  const list = ENEMIES.filter((e) => e.name.toLowerCase().includes(q)).slice(0, 40);
  ul.hidden = false;
  ul.innerHTML = list.length ? list.map((e) => `<li data-id="${e.id}"><span>${esc(e.name)}${e.lvl === 'BOSS' ? ' <span class="badge">보스</span>' : e.lvl === 'ELITE' ? ' <span class="badge">정예</span>' : ''}</span><small>방 ${e.def} · 저 ${e.res}</small></li>`).join('')
    : '<li><span class="hint">검색 결과가 없습니다</span></li>';
}

// ── 오퍼 카드 ────────────────────────────────────────────────────────────────
const opt = (v, label, cur) => `<option value="${esc(v)}"${String(v) === String(cur) ? ' selected' : ''}>${esc(label)}</option>`;
const lvName = (n, total) => (total > 7 && n > 7 ? `마스터리 ${n - 7}` : `레벨 ${n}`);

function cardHTML(cfg) {
  const op = byId.get(cfg.id);
  const sl = skillLevel(op, cfg);
  const talents = activeTalents(op, cfg);
  const T = traitInfo(op, cfg);
  // 특성 줄: 켜고 끄는 조건부 효과 / 모듈 특성 강화가 계산에 들어가는지
  const traitRow = T.opt
    ? `<label><input type="checkbox" data-traitopt ${(cfg.traitOpt ?? T.opt.def) ? 'checked' : ''}><span><b>${T.modDesc ? '모듈 특성' : '특성'}</b> ${esc(T.modDesc || op.trait)} <span class="badge">조건부 · 직접 선택</span></span></label>`
    : T.modDesc
      ? `<label class="${T.modApplied ? '' : 'na'}"><span><b>모듈 특성</b> ${esc(T.modDesc)} <span class="badge">${T.modApplied ? '배치에 따라 자동 반영' : '계산 제외'}</span></span></label>`
      : '';
  const autoOn = sl ? skillDamageType({ ...op, dmg: cfg.dmg }, sl.skill) : cfg.dmg;
  const field = (label, html, cls = '') => `<label class="field ${cls}">${label}${html}</label>`;
  const num = (key, v, attrs = '') => `<input type="number" data-k="${key}" value="${v}" ${attrs}>`;

  return `
  <div class="card-head">
    <img class="avatar" src="${AVATAR(op.id)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
    <div class="card-title">
      <strong>${esc(op.name)}</strong> <span class="stars" style="color:var(--r${op.rarity})">${'★'.repeat(op.rarity)}</span>${op.future ? '<span class="badge warn" title="중국 서버 선행 오퍼레이터입니다. 수치는 중국 서버 데이터, 글은 테라 아카이브(terra-archive.net)의 비공식 번역입니다. 스킬 효과는 설명문을 읽고 옮긴 것이며 다른 계산기와 대조하지 못했습니다">미래시</span>' : ''}
      <div class="meta">${PROF[op.prof] || op.prof} · ${esc(op.subName)} · ${esc(op.trait)}</div>
    </div>
    <button class="icon-btn" data-act="locate" title="맵에서 이 오퍼레이터의 공격 범위 보기">범위 보기</button>
    <button class="icon-btn" data-act="dup" title="같은 오퍼를 다른 설정으로 비교">복제</button>
    <button class="icon-btn" data-act="del" aria-label="${esc(op.name)} 삭제">✕</button>
  </div>
  <div class="controls">
    ${field('정예화', `<select data-k="elite">${op.phases.map((_, i) => opt(i, `정예화 ${i}`, cfg.elite)).join('')}</select>`)}
    ${field(`레벨 (최대 ${maxLevel(op, cfg.elite)})`, num('level', cfg.level, `min="1" max="${maxLevel(op, cfg.elite)}"`))}
    ${field('잠재능력', `<select data-k="pot">${[1, 2, 3, 4, 5, 6].slice(0, op.pots.length + 1).map((p) => opt(p, `잠재 ${p}`, cfg.pot)).join('')}</select>`)}
    ${field('신뢰도 (%)', num('trust', cfg.trust, 'min="0" max="200" step="10"'))}
    ${field('스킬', `<select data-k="skill">${opt(-1, '스킬 없음 (평타)', cfg.skill)}${op.skills.map((s, i) => opt(i, `${i + 1}스킬 · ${s.name}`, cfg.skill)).join('')}</select>`, 'span2')}
    ${sl ? field('스킬 레벨', `<select data-k="skillLv">${sl.skill.levels.map((_, i) => opt(i + 1, lvName(i + 1, sl.skill.levels.length), cfg.skillLv)).join('')}</select>`) : ''}
    ${op.modules.length ? field('모듈', `<select data-k="mod" ${cfg.elite < 2 ? 'disabled title="정예화 2 에서 열립니다"' : ''}>${opt('', '모듈 없음', cfg.mod)}${op.modules.map((m) => opt(m.id, `${m.type} · ${m.name}`, cfg.mod)).join('')}</select>`, 'span2') : ''}
    ${op.modules.length && cfg.mod && cfg.elite >= 2 ? field('모듈 단계', `<select data-k="modLv">${[1, 2, 3].map((n) => opt(n, `${n}단계`, cfg.modLv)).join('')}</select>`) : ''}
    ${field('대미지 유형', `<select data-k="dmg">${Object.entries(DMG).map(([k, v]) => opt(k, v, cfg.dmg)).join('')}</select>`)}
    ${sl ? field('스킬 중 유형', `<select data-k="dmgOn">${opt('', `자동 (${DMG[autoOn].split(' ')[0]})`, cfg.dmgOn)}${['phys', 'arts', 'true'].map((k) => opt(k, DMG[k], cfg.dmgOn)).join('')}</select>`) : ''}
    ${isSplash(op) ? field('폭발 반경 (칸)', num('splash', cfg.splash ?? DEFAULT_SPLASH, 'min="0" max="5" step="0.1" title="주 대상 주변 이 거리 안의 허수아비가 함께 맞습니다"')) : ''}
  </div>
  ${sl ? `<p class="skill-desc"><b style="color:var(--text-primary)">${esc(sl.skill.name)}</b>
      <span class="badge">${{ INCREASE_WITH_TIME: '자동 회복', INCREASE_WHEN_ATTACK: '공격 회복', INCREASE_WHEN_TAKEN_DAMAGE: '피격 회복' }[sl.skill.spType] || '패시브'}</span>${sl.sp ? `<span class="badge">SP ${sl.sp} · 초기 ${sl.init}</span>` : ''}${sl.dur > 0 ? `<span class="badge">${sl.dur}초 지속</span>` : ''}${sl.r || skillRangeExt(op, cfg) ? '<span class="badge">범위 변경</span>' : ''}${sl.na ? '<span class="badge warn">스킬 대미지 계산 제외</span>' : sl.note ? '<span class="badge warn">일부 근사</span>' : ''}${sl.unknown.length ? `<span class="badge warn" title="계산에 넣지 못한 수치: ${esc(sl.unknown.join(', '))}">미반영 효과 있음</span>` : ''}
${esc(sl.d || renderDesc(sl.skill.desc, sl.bb))}</p>${sl.na || sl.note ? `<p class="hint">계산 메모: ${esc(sl.na || sl.note)}</p>` : ''}` : ''}
  ${cfg.dmg === 'heal' ? '<p class="hint">치유 오퍼레이터라 대미지가 0 으로 계산됩니다. 공격하는 스킬이라면 대미지 유형을 바꿔 주세요.</p>' : ''}
  ${talents.length || traitRow ? `<div class="talents">${traitRow}${talents.map((t) => (t.usable
    ? `<label><input type="checkbox" data-talent="${t.index}" ${cfg.talentsOff.includes(t.index) ? '' : 'checked'}><span><b>${esc(t.name)}</b> ${esc(t.desc)}${t.upgraded ? ' <span class="badge">모듈 강화</span>' : ''}</span></label>`
    : `<label class="na"><span><b>${esc(t.name)}</b> ${esc(t.desc)} <span class="badge">계산 제외</span></span></label>`)).join('')}</div>` : ''}
  <details class="buffs" ${Object.values(cfg.buff).some(Boolean) ? 'open' : ''}>
    <summary>추가 버프 (다른 오퍼의 지원, 미반영 효과 보정)</summary>
    <div class="controls">
      ${field('공격력 +%', num('buff.atkPct', cfg.buff.atkPct, 'step="5"'))}
      ${field('공격력 + (수치)', num('buff.atkFlat', cfg.buff.atkFlat, 'step="10"'))}
      ${field('공격 속도 +', num('buff.aspd', cfg.buff.aspd, 'step="5"'))}
      ${field('최종 대미지 +%', num('buff.dmgPct', cfg.buff.dmgPct, 'step="5"'))}
    </div>
  </details>
  <p class="warn-line" hidden></p>
  <div class="results"></div>
  <div class="tok-box" hidden></div>`;
}

function renderCards() {
  const root = $('#cards');
  root.innerHTML = '';
  for (const cfg of state.ops) {
    const card = document.createElement('section');
    card.className = 'card'; card.dataset.uid = cfg.uid;
    card.style.setProperty('--c', `var(--series-${cfg.color})`);
    card.innerHTML = cardHTML(cfg);
    root.appendChild(card);
  }
  recompute();
}

function rerenderCard(cfg) {
  const card = $(`.card[data-uid="${cfg.uid}"]`);
  const focus = document.activeElement?.dataset?.k;
  card.innerHTML = cardHTML(cfg);
  if (focus) $(`[data-k="${focus}"]`, card)?.focus();
}

function onCardInput(ev, structural) {
  const card = ev.target.closest('.card');
  if (!card) return;
  const cfg = state.ops.find((o) => o.uid === card.dataset.uid);
  const op = byId.get(cfg.id);
  const t = ev.target;
  if (t.dataset.traitopt != null) {
    cfg.traitOpt = t.checked;
  } else if (t.dataset.talent != null) {
    const i = Number(t.dataset.talent);
    cfg.talentsOff = t.checked ? cfg.talentsOff.filter((x) => x !== i) : [...cfg.talentsOff, i];
  } else if (t.dataset.k) {
    const k = t.dataset.k;
    const isText = k === 'mod' || k === 'dmg' || k === 'dmgOn';
    const v = isText ? t.value : Number(t.value) || 0;
    if (k.startsWith('buff.')) cfg.buff[k.slice(5)] = v; else cfg[k] = v;
    if (k === 'mod') delete cfg.traitOpt;
    if (k === 'elite') { cfg.level = maxLevel(op, cfg.elite); if (cfg.elite < 2) cfg.mod = ''; }
    if (k === 'skill' && cfg.skill >= 0) cfg.skillLv = op.skills[cfg.skill].levels.length;
    if (k === 'skill') { cfg.dmgOn = ''; delete cfg.tokOff; }
    if (k === 'skill' || k === 'elite') syncTokens(cfg);
  } else return;
  // 숫자를 치는 도중에는 카드를 다시 그리지 않는다 (입력 포커스 유지)
  if ((structural && t.tagName !== 'INPUT') || t.type === 'checkbox') rerenderCard(cfg);
  else if (structural && t.dataset.k === 'level') { cfg.level = Math.max(1, Math.min(cfg.level, maxLevel(op, cfg.elite))); rerenderCard(cfg); }
  recompute();
}

// ── 오퍼 선택 창 ─────────────────────────────────────────────────────────────
const pick = { q: '', prof: '', rarity: 0, tab: 'op', lvl: '', at: null };
const LVL = { NORMAL: '일반', ELITE: '정예', BOSS: '보스' };
function openPicker(at, tab) {
  Object.assign(pick, { q: '', at: at || null, tab: tab || pick.tab });
  $('#picker-search').value = '';
  renderPicker(); $('#picker').showModal(); $('#picker-search').focus();
}
function renderEnemyPicker() {
  $('#picker-filters').innerHTML = Object.entries(LVL).map(([k, v]) => `<button data-lvl="${k}" aria-pressed="${pick.lvl === k}">${v}</button>`).join('');
  const q = pick.q.trim().toLowerCase();
  const list = ENEMIES.filter((e) => (!pick.lvl || e.lvl === pick.lvl) && (!q || e.name.toLowerCase().includes(q) || String(e.code).toLowerCase().includes(q)));
  const full = state.env.dummies.length >= MAX_DUMMIES;
  $('#picker-grid').innerHTML = (full ? '<p class="hint" style="grid-column:1/-1">허수아비·적은 최대 ' + MAX_DUMMIES + '개까지 놓을 수 있습니다.</p>' : '')
    + (!q && !pick.lvl ? `<button class="pick pick-dummy" data-enemy=""><span class="ph">허</span><div><strong>허수아비</strong><small>방어력·저항을 직접 설정</small></div></button>` : '')
    + (list.map((e) => `<button class="pick" data-enemy="${e.id}">
      <img src="${ENEMY_ICON(e.id)}" alt="" loading="lazy" onerror="if(!this.dataset.fb){this.dataset.fb=1;this.src='https://raw.githubusercontent.com/yuanyan3060/ArknightsGameResource/main/enemy/${e.id}.png'}else this.style.visibility='hidden'">
      <div><strong>${esc(e.name)}</strong><small>${e.lvl === 'NORMAL' ? '' : `<span class="badge">${LVL[e.lvl]}</span> `}방 ${e.def} · 저 ${e.res} · 체 ${fmt(e.hp)} · 무게 ${e.mass ?? 0}</small></div></button>`).join('')
    || (q || pick.lvl ? '<p class="hint">검색 결과가 없습니다.</p>' : ''));
}
function renderPicker() {
  document.querySelectorAll('#picker-tabs [data-ptab]').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.ptab === pick.tab)));
  $('#picker-at').textContent = pick.at ? `${pick.at.x + 1}열 ${pick.at.y + 1}행에 배치` : '';
  $('#picker-search').placeholder = pick.tab === 'enemy' ? '적 이름 검색' : '이름 검색 (한글·영문)';
  if (pick.tab === 'enemy') return renderEnemyPicker();
  $('#picker-filters').innerHTML =
    Object.entries(PROF).map(([k, v]) => `<button data-prof="${k}" aria-pressed="${pick.prof === k}">${v}</button>`).join('') + '<i></i>' +
    [6, 5, 4, 3].map((r) => `<button data-rarity="${r}" aria-pressed="${pick.rarity === r}">${r}★</button>`).join('');
  const q = pick.q.trim().toLowerCase();
  const list = OPS.filter((o) => (!pick.prof || o.prof === pick.prof) && (!pick.rarity || o.rarity === pick.rarity) && (!q || o.name.toLowerCase().includes(q) || o.en.toLowerCase().includes(q) || (o.tokens || []).some((t) => t.name.toLowerCase().includes(q))));
  $('#picker-grid').innerHTML = list.length ? list.map((o) => `<button class="pick" data-id="${o.id}">
      <img src="${AVATAR(o.id)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
      <div><strong>${esc(o.name)}</strong><small><span style="color:var(--r${o.rarity})">★${o.rarity}</span> ${esc(o.subName)}${o.future ? ' · 미래시' : ''}</small></div></button>` + (o.tokens || []).filter((t) => !q || o.name.toLowerCase().includes(q) || o.en.toLowerCase().includes(q) || t.name.toLowerCase().includes(q)).map((t) => `<button class="pick pick-tok" data-id="${o.id}" data-tok="${t.id}" title="${esc(o.name)}의 소환물">
      <img src="${AVATAR(t.id)}" alt="" loading="lazy" onerror="this.style.visibility='hidden'">
      <div><strong>${esc(t.name)}</strong><small>${t.trap ? '함정' : '소환물'} · ${esc(o.name)}${t.only ? ` ${t.only.map((i) => i + 1).join('·')}스킬` : ''}</small></div></button>`).join('')).join('')
    : '<p class="hint">조건에 맞는 오퍼레이터가 없습니다.</p>';
}

// ── 시작 ────────────────────────────────────────────────────────────────────
async function init() {
  const get = (f) => fetch(f).then((r) => { if (!r.ok) throw new Error(`${f}: ${r.status}`); return r.json(); });
  const [o, e, rg, ro] = await Promise.all([get('data/operators.json'), get('data/enemies.json'), get('data/ranges.json'), get('data/roguelike.json').catch(() => ({ topics: [] }))]);
  OPS = o.operators; ENEMIES = e.enemies; RANGES = rg.ranges; ROGUE = ro.topics; byId = new Map(OPS.map((x) => [x.id, x]));
  $('#built').textContent = `· ${o.meta.builtAt.slice(0, 10)} 기준 오퍼레이터 ${OPS.length}명`;
  restore();
  const syncEnv = () => document.querySelectorAll('[data-env]').forEach((i) => { i.value = state.env[i.dataset.env] ?? 0; });
  syncEnv();
  if (!state.env.rogue?.picks) state.env.rogue = { topic: '', picks: {} };
  $('#rogue-topic').insertAdjacentHTML('beforeend', ROGUE.map((t, i) => `<option value="${t.id}">#${i + 1} ${esc(t.name)}</option>`).join(''));
  renderRogue();
  initMap();
  renderDummies();
  renderCards();

  document.querySelectorAll('[data-env]').forEach((inp) => inp.addEventListener('input', () => {
    const k = inp.dataset.env;
    let v = Number(inp.value) || 0;
    if (k === 'duration') v = Math.max(5, Math.min(600, v));
    state.env[k] = v;
    recompute();
  }));
  $('#reset-env').addEventListener('click', () => { state.env = ENV0(); state.sel = null; $('#enemy-search').value = ''; syncEnv(); renderDummies(); renderRogue(); recompute(); });

  // 통합전략: 테마 선택, 소장품 창
  const rdlg = $('#relic-dlg');
  $('#rogue-topic').addEventListener('change', (ev) => { state.env.rogue.topic = ev.target.value; renderRogue(); recompute(); });
  $('#rogue-diff').addEventListener('change', (ev) => { const t = rogueTopic(); if (!t) return; (state.env.rogue.diff ||= {})[t.id] = ev.target.value; renderDiff(); recompute(); });
  $('#rogue-open').addEventListener('click', () => { rpick.q = ''; $('#relic-search').value = ''; renderRelicList(); rdlg.showModal(); $('#relic-search').focus(); });
  $('#relic-close').addEventListener('click', () => rdlg.close());
  rdlg.addEventListener('click', (ev) => { if (ev.target === rdlg) rdlg.close(); });
  $('#relic-search').addEventListener('input', (ev) => { rpick.q = ev.target.value; renderRelicList(); });
  $('#relic-filters').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.kind) rpick.kind = rpick.kind === b.dataset.kind ? '' : b.dataset.kind;
    else rpick[b.dataset.f] = !rpick[b.dataset.f];
    renderRelicList();
  });
  $('#relic-clear').addEventListener('click', () => {
    for (const r of rogueTopic()?.relics || []) delete state.env.rogue.picks[r.id];
    renderRelicList(); renderRogue(); recompute();
  });
  $('#relic-list').addEventListener('change', (ev) => {
    const id = ev.target.dataset.id; if (!id) return;
    const rel = rogueTopic().relics;
    if (ev.target.checked) {
      // 분대는 한 번에 하나만 고를 수 있다
      if (rel.find((r) => r.id === id)?.kind === 'band') for (const r of rel) if (r.kind === 'band') delete state.env.rogue.picks[r.id];
      state.env.rogue.picks[id] = 1;
    } else delete state.env.rogue.picks[id];
    renderRelicList();
    renderRogue(); recompute();
  });
  $('#rogue-picked').addEventListener('click', (ev) => {
    const li = ev.target.closest('li'); if (!li || !ev.target.closest('[data-del]')) return;
    delete state.env.rogue.picks[li.dataset.id]; renderRogue(); recompute();
  });
  $('#rogue-picked').addEventListener('input', (ev) => {
    const li = ev.target.closest('li'); if (!li || ev.target.type !== 'number') return;
    state.env.rogue.picks[li.dataset.id] = Math.max(0, Math.min(Number(ev.target.max) || 999, Number(ev.target.value) || 0));
    recompute();
  });

  const dl = $('#dummies');
  dl.addEventListener('input', (ev) => {
    const row = ev.target.closest('.dummy-row'); if (!row || !ev.target.dataset.d) return;
    const d = state.env.dummies.find((x) => x.uid === row.dataset.uid);
    d[ev.target.dataset.d] = ev.target.type === 'checkbox' ? ev.target.checked : Math.max(0, Number(ev.target.value) || 0);
    if (!['hp', 'ele', 'ranged', 'mass'].includes(ev.target.dataset.d)) { d.name = ''; delete d.eid; }
    recompute();
  });
  dl.addEventListener('focusin', (ev) => { const row = ev.target.closest('.dummy-row'); if (row && state.sel?.uid !== row.dataset.uid) select({ type: 'dummy', uid: row.dataset.uid }); });
  dl.addEventListener('click', (ev) => {
    const row = ev.target.closest('.dummy-row'); if (!row) return;
    if (ev.target.closest('[data-del]')) { state.sel = { type: 'dummy', uid: row.dataset.uid }; removeSelected(); } else if (state.sel?.uid !== row.dataset.uid) select({ type: 'dummy', uid: row.dataset.uid });
  });
  $('#add-dummy').addEventListener('click', () => addDummy());

  $('#enemy-search').addEventListener('input', (ev) => renderEnemyList(ev.target.value));
  $('#enemy-search').addEventListener('focus', (ev) => renderEnemyList(ev.target.value));
  $('#enemy-list').addEventListener('click', (ev) => {
    const li = ev.target.closest('li[data-id]'); if (!li) return;
    const en = ENEMIES.find((x) => x.id === li.dataset.id);
    let d = state.sel?.type === 'dummy' && state.env.dummies.find((x) => x.uid === state.sel.uid);
    if (!d) d = state.env.dummies[0];
    if (!d) return;
    Object.assign(d, { def: en.def, res: en.res, hp: en.hp, name: en.name, eid: en.id, ele: en.lvl === 'NORMAL' ? 1000 : 2000, mass: en.mass ?? 1 });
    state.sel = { type: 'dummy', uid: d.uid };
    $('#enemy-search').value = ''; $('#enemy-list').hidden = true;
    renderDummies(); recompute();
  });
  document.addEventListener('click', (ev) => { if (!ev.target.closest('#enemy-list, #enemy-search')) $('#enemy-list').hidden = true; });

  const cards = $('#cards');
  cards.addEventListener('input', (ev) => { if (ev.target.tagName === 'INPUT' && ev.target.type === 'number') onCardInput(ev, false); });
  cards.addEventListener('change', (ev) => onCardInput(ev, true));
  cards.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-act]'); if (!b) return;
    const id = b.closest('.card').dataset.uid;
    const i = state.ops.findIndex((o) => o.uid === id);
    if (b.dataset.act.startsWith('tok-')) {
      const cfg = state.ops[i], tok = tokenFor(byId.get(cfg.id), cfg), tu = b.closest('.tok-row')?.dataset.tuid;
      if (b.dataset.act === 'tok-add') { delete cfg.tokOff; addToken(cfg, tok); state.sel = { type: 'tok', uid: cfg.tokens.at(-1).uid }; recompute(); }
      else if (b.dataset.act === 'tok-del') { state.sel = { type: 'tok', uid: tu }; removeSelected(); }
      else { select({ type: 'tok', uid: tu }); $('#map-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); }
      return;
    }
    if (b.dataset.act === 'locate') { select({ type: 'op', uid: id }); $('#map-panel').scrollIntoView({ behavior: 'smooth', block: 'nearest' }); return; }
    if (b.dataset.act === 'del') { state.ops.splice(i, 1); if (state.sel?.uid === id) state.sel = null; }
    else if (state.ops.length < MAX_OPS) {
      const op = byId.get(state.ops[i].id);
      const fresh = defaultCfg(op);
      const copy = { ...structuredClone(state.ops[i]), uid: fresh.uid, color: fresh.color };
      copy.pos = { ...fresh.pos };
      copy.tokens = []; state.ops.splice(i + 1, 0, copy); syncTokens(copy); state.ops.splice(i + 1, 1);
      state.ops.splice(i + 1, 0, copy);
    }
    renderCards();
  });

  const dlg = $('#picker');
  $('#add-op').addEventListener('click', () => openPicker(null, 'op'));
  $('#picker-tabs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-ptab]'); if (!b) return; pick.tab = b.dataset.ptab; pick.q = ''; $('#picker-search').value = ''; renderPicker(); $('#picker-grid').scrollTop = 0; });
  $('#picker-close').addEventListener('click', () => dlg.close());
  dlg.addEventListener('click', (ev) => { if (ev.target === dlg) dlg.close(); });
  $('#picker-search').addEventListener('input', (ev) => { pick.q = ev.target.value; renderPicker(); });
  $('#picker-filters').addEventListener('click', (ev) => {
    const b = ev.target.closest('button'); if (!b) return;
    if (b.dataset.prof) pick.prof = pick.prof === b.dataset.prof ? '' : b.dataset.prof;
    if (b.dataset.rarity) pick.rarity = pick.rarity === Number(b.dataset.rarity) ? 0 : Number(b.dataset.rarity);
    if (b.dataset.lvl) pick.lvl = pick.lvl === b.dataset.lvl ? '' : b.dataset.lvl;
    renderPicker();
  });
  $('#picker-grid').addEventListener('click', (ev) => {
    const b = ev.target.closest('.pick'); if (!b) return;
    const at = pick.at && !occupied(pick.at.x, pick.at.y) ? pick.at : null;
    if (b.dataset.enemy != null) { // 허수아비 또는 적
      if (state.env.dummies.length >= MAX_DUMMIES) return;
      addDummy(at?.x, at?.y, b.dataset.enemy ? ENEMIES.find((e) => e.id === b.dataset.enemy) : { def: 500, res: 20, hp: 0, name: '', lvl: 'NORMAL' });
      dlg.close(); return;
    }
    const op = byId.get(b.dataset.id), tok = (op.tokens || []).find((t) => t.id === b.dataset.tok);
    // 소환물을 고르면 맵에 있는 주인에게 붙이고, 주인이 없으면 주인도 함께 놓는다
    const owners = tok ? state.ops.filter((o) => o.id === op.id) : [];
    let cfg = owners.find((o) => tokenFor(op, o) === tok) || owners.at(-1);
    if (!cfg) {
      if (state.ops.length >= MAX_OPS) return;
      cfg = defaultCfg(op);
      if (at && !tok) { // 누른 칸에 놓고, 첫 허수아비가 사거리에 들어오는 방향을 고른다
        const target = state.env.dummies[0];
        const dir = (target && [0, 2, 1, 3].find((d) => rangeTiles(RANGES, baseRangeId(op, cfg), { x: at.x, y: at.y, dir: d }).some(([tx, ty]) => tx === target.x && ty === target.y))) || 0;
        cfg.pos = { x: at.x, y: at.y, dir };
      }
      state.ops.push(cfg);
    }
    state.sel = { type: 'op', uid: cfg.uid };
    if (tok) {
      if (tokenFor(op, cfg) !== tok) { cfg.skill = tok.only[0]; cfg.skillLv = op.skills[cfg.skill].levels.length; cfg.dmgOn = ''; syncTokens(cfg); }
      if (cfg.tokens.length >= MAX_TOKENS) return;
      addToken(cfg, tok);
      if (at && !occupied(at.x, at.y)) Object.assign(cfg.tokens.at(-1).pos, { x: at.x, y: at.y });
      state.sel = { type: 'tok', uid: cfg.tokens.at(-1).uid };
    }
    dlg.close(); renderCards();
  });

  $('#chart-panel .tabs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-tab]'); if (b) { state.tab = b.dataset.tab; renderChart(); save(); } });
  let w = 0;
  new ResizeObserver(() => { const nw = $('#chart').clientWidth; if (nw && nw !== w) { w = nw; if (state.ops.length) renderChart(); } }).observe($('#chart'));
}

init().catch((err) => {
  document.querySelector('main').innerHTML = `<p class="panel">데이터를 불러오지 못했습니다. <code>node scripts/build-data.mjs</code> 로 데이터를 만들고, 파일을 직접 열지 말고 로컬 서버로 열어 주세요.<br><small>${esc(err.message)}</small></p>`;
});
