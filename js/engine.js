// DPS 시뮬레이션 엔진 — DOM 을 모르는 순수 함수만 둔다.
// 게임과 같은 30프레임 단위로 공격·SP 충전·스킬 발동을 순서대로 돌린다.

import { SKILL_FX, TOKEN_FX, TOKEN_BASE, ELE_FX } from './skillfx.js';

export const FPS = 30;

// 직군 특성에 따른 타격 방식
//   splash: 주 대상 주변 반경 안의 적 전부 / all: 사거리 안 전부 / 숫자: 사거리 안에서 그 수만큼
const SPLASH = new Set(['splashcaster', 'aoesniper', 'bombarder', 'fortress']);
const ALL_IN_RANGE = new Set(['reaper', 'reaperrange', 'blastcaster', 'phalanx', 'stalker']);
// 저지 중인 적을 모두 공격하는 직군
const HIT_BLOCKED = new Set(['centurion', 'crusher', 'pusher']);
const SP_TYPES = ['INCREASE_WITH_TIME', 'INCREASE_WHEN_ATTACK', 'INCREASE_WHEN_TAKEN_DAMAGE'];
// 스킬 고유 효과를 계산할 때 넘기는 배치 정보의 기본값 (화면에 설명만 띄울 때)
const NO_CTX = { blocked: false, n: 1, dist: 0, col: 1, row: 0, inBase: true, t: () => ({}) };
// 재능으로 붙는 추가 타격 (타격마다 대상에게 마법 대미지). def: 대상 방어력 비례, solo: 범위 안에 대상이 하나일 때만
// 수치만으로는 잘못 읽히는 재능 보정 (다른 계산기와의 교차 검증에서 찾은 것)
// 오퍼 이름 → { 재능 순번: null(계산 제외) | (bb) => 바꿔 쓸 bb | (bb) => ({ on: 스킬 중, off: 평소 }) }
const SKILL_ONLY = (b) => ({ on: b, off: {} });
const TALENT_FIX = {
  '첸 더 홀룽데이': { 1: (b) => ({ attack_speed: b['chen2_t_2[common].attack_speed'] }) }, // 물 지형 추가분은 제외
  '리': { 0: (b, c) => ({ attack_speed: b['lmlee_t_1[self].attack_speed'] * (c.near8 === 1 ? 2 : 1) }) }, // 자신의 공격 속도 +14, 주변 8칸에 적이 1명뿐이면 2배
  '울피아누스': { 1: null }, // 처치 시 공격력 +30(수치)이 +3000% 로 읽혔다
  '시데로카': { 0: null }, // "5명 처치 후"의 5가 5연타로 읽혔다
  '니엔': { 1: null }, // 실드 3회가 3연타로 읽혔다
  '카제마루': { 0: null }, // 대역 등장 시 1회 피해가 상시 대미지 배율로 읽혔다
  '토미미': { 0: SKILL_ONLY },
  '텍사스 디 오메르토사': { 0: (b) => ({ on: { atk: b.atk }, off: {} }) },
  '카프카': { 0: (b) => ({ on: { atk: b.atk }, off: {} }) },
  '스즈란': { 1: (b) => ({ damage_scale: b.damage_scale }) },
  '비그나': { 0: (b) => ({ off: { atk: b.atk * b.prob1 }, on: { atk: b.atk * b.prob2 } }) }, // 확률 발동의 기댓값
  '맨티코어': { 0: (b, c) => (c.skill === 1 ? { on: { atk: b.atk }, off: {} } : {}) }, // 2스킬은 공격 간격이 5초를 넘어 매 공격이 은신 첫 타가 된다
  '우요우': { 0: null }, '콜드샷': { 0: null }, // 한동안 공격하지 않은 뒤의 첫 타만 강해진다
  '엑시아 더 뉴 커버넌트': { 0: null, 1: (b) => ({ atk: b.atk * (b.mult || 1) }) },
  '아': { 0: (b) => ({ atk_scale: b.atk_scale, prob: 0.25 }) }, // 4종 효과 중 무작위 1종
  '샬렘': { 0: null, 1: (b) => ({ off: { _eres: -b.magic_resistance * (1 - (1 - b.prob) ** 2) }, on: { _eres: -b.magic_resistance * (1 - (1 - b.prob) ** 11) } }) }, // 0: 통합전략 전용, 1: 확률·3초 지속 → 3초 안의 타격 수(평소 2회, 6연 공격 중 약 11회)로 가동률 추정
  '헤이즈': { 0: (b) => ({ _eres: -b.magic_resistance }) }, // 공격이 저항을 먼저 깎고 대미지를 준다
  '미스 크리스틴': { 0: null }, // 마비된 적에게 주는 원소 피해
  '총웨': { 0: (b) => ({ damage_scale: 1 + (b.damage_scale - 1) * 0.6 }) }, // 25% 확률·2.5초 지속 → 가동률 약 60%
  '메테오라이트': { 0: (b) => ({ atk: b.atk * b.prob }) },
  '칸타빌레': { 0: (b, c) => (c.blocking ? { atk: b.atk } : { attack_speed: b.attack_speed }) }, // 저지 여부에 따라 둘 중 하나
  '루나컵': { 0: SKILL_ONLY },
  '비비아나': { 0: (b) => ({ damage_scale: 1 + b.damage_scale_m }) },
  '이프리트': { 0: (b) => ({ _eres: -b.magic_resistance }) },
  '무스': { 0: (b) => ({ damage_scale: 1 + b.prob }) }, // 확률로 2회 공격
  '노시스': { 0: (b) => ({ damage_scale: b.damage_scale_cold }) }, // 자신의 공격이 냉기를 건다
  '로고스': { 1: (b) => ({ magic_resist_penetrate_fixed: -b.magic_resistance }) },
  '이네스': { 0: (b) => ({ _atk_flat: b.steal_atk }) },
  '레드': { 0: (b) => ({ _min_dmg: b.atk_scale }) },
  '데겐블레허': { 1: (b) => ({ def_penetrate: b.def_penetrate, prob: 0.55 }) }, // 전율은 타격마다 10% 확률·5초 지속 → 가동률 약 55%
  '네크라스': { 0: null }, // 소환물 강화 수치가 본체 공격력 +100% 로 읽혔다
  '아렌': { 0: null }, // [드론] 대상 한정
  '애시드드롭': { 0: (b) => ({ _min_dmg: b.atk_scale }) },
  '티폰': {
    0: (b) => ({ def_penetrate: b.def_penetrate * b.max_stack_cnt }), // 연속 공격으로 최대 중첩
    1: (b, c) => ({ on: { atk_scale: 1 + (b.atk_scale - 1) / (c.skill === 2 ? 5 : c.skill === 1 ? 2 : 1) }, off: {} }), // 대상에게 처음 맞는 한 발만: 3스킬은 5발 중 1발, 2스킬은 2발 중 1발
  },
  '플래티넘': { 0: (b, c) => (c.skill === 1 ? { on: { atk_scale: 1 + ((1.25 - b['attack@min_delta']) / (b['attack@max_delta'] - b['attack@min_delta'])) * (b['attack@max_atk_scale'] - 1) }, off: {} } : {}) }, // 2스킬 공격 간격 1.25초 기준
  '이그제큐터 디 엑스 포에데레': { 0: (b) => ({ off: { damage_scale: 1 + b.prob }, on: { damage_scale: 1 + b.prob + b.prob_add * 3.5 } }) }, // 확률 추가 공격의 기댓값 (스킬 중 탄약 소모로 상승)
  '트라고디아': { 1: null }, // 공격 속도 -16 은 적에게 거는 효과
  '유텐지 냐무': { 0: (b, c) => ({ off: { damage_scale: 1 + (b.damage_scale - 1) * 0.2 }, on: { damage_scale: 1 + (b.damage_scale - 1) * (c.skill === 0 ? 0.4 : 0.7) } }) }, // 타격당 10% 확률·2초 지속의 가동률 어림
  '리드 더 플레임 섀도우': { 0: (b, c) => ({ off: { damage_scale: 1 + (b.damage_scale - 1) * 0.75 }, on: { damage_scale: c.skill === 2 ? b.damage_scale : 1 + (b.damage_scale - 1) * 0.75 } }) }, // 화흔: 30% 확률·6초 지속 → 가동률 약 75% (3스킬은 100%), 공격력 -22% 는 적에게 거는 효과
  '디아만테': { 0: null }, '님프': { 1: null }, '보타니': { 0: null }, // 폭발 상태·폭발 횟수에 따른 공격력은 원소 처리에서 따로 계산
  '마운틴': { 0: (b) => ({ atk_scale: b.atk_scale, prob: b.prob }) }, // 공격력 -15% 는 적에게 거는 효과
  // ── 미래시 (중국 서버 선행) ──
  '모피어스': { 0: null, 1: (b, c) => (c.skill === 2 ? { on: { magic_resist_penetrate_fixed: b.pen_per_stack * b['morphs_t_2[penetrate].max_stack_cnt'] }, off: {} } : {}) }, // 칼턴이 있는 3스킬 중에만 저항 무시 최대 중첩
  '섬피': { 1: null }, // 폭발마다 얻는 방어력·보호막 (모듈의 공격력 +5 가 +500% 로 읽힌다)
  '안젤리나 더 멜로우 위시': { 0: null, 1: (b) => ({ on: { atk: b.atk }, off: {} }) }, // 이륙 상태(스킬 중)에만 공격력 증가
  '유키 마코토': { 0: null, 1: null }, // [대역] 상태의 수치와 종료 시 총공격은 스킬 효과에서 직접 쓴다
  '클레멘티아': { 0: (b) => ({ atk_scale: b.t1_atk_scale, prob: b.prob_normal }) },
  '테리토리야': { 0: null, 1: null }, // 공격 속도 -15 는 적에게, 600% 는 철수 시 1회
  '데 톨레도': { 0: null }, // 취약은 범위 안 적에게 건다 (TALENT_MARK)
  '올가': { 0: (b, c) => ({ off: { atk: b['alga[atk_up].atk'] }, on: { atk: b['alga[atk_up].atk'] * (c.skill === 1 ? 2 : 1) } }) }, // 정예·보스가 있을 때의 추가분은 제외
  '허드벨스': { 0: (b, c) => (c.blocking ? {} : { atk: b.atk }) },
  '코로마루': { 0: null }, // 배치 직후 1회 (TALENT_DEPLOY)
};
// 공격 범위 안의 적에게 취약을 거는 재능: (t, 스킬 순번) => { v: 비율, onMul: 스킬 중 배수 }
const TALENT_MARK = {
  '데 톨레도': (t, k) => (t(0).damage_scale > 1 ? { v: t(0).damage_scale - 1, onMul: k === 1 ? 2 : 1 } : null),
};
// 배치 직후 가장 가까운 적에게 한 번 들어가는 재능 피해: hits [[배율, 횟수]]
const TALENT_DEPLOY = {
  '코로마루': (t) => (t(0).atk_scale > 0 ? { hits: [[t(0).atk_scale, 5], [t(0).final_atk_scale, 1]], type: 'arts' } : null),
};
// 재능이 주는 추가 피해: 오퍼 이름 → { 재능 순번: (bb) => { scale(공격력 배율) | flat(고정 수치), type, perSec(초당 지속 피해), first(주 대상만) } }
const TALENT_ADD = {
  '키린R 야토': { 0: (b) => ({ scale: b['attack@atk_scale_1'], type: 'arts' }) },
  '티티': { 0: (b) => ({ scale: b.extra_atk_scale, type: 'arts' }) }, // 이동 중이 아닌 적(허수아비)에게 추가 마법 대미지
  '미즈키': { 0: (b) => ({ scale: b['attack@mizuki_t_1.atk_scale'], type: 'arts', first: true }) },
  '아스카론': { 0: (b) => ({ scale: b.atk_ratio * b.max_stack_cnt, type: 'arts', perSec: true }) },
  '블루포이즌': { 0: (b) => ({ flat: b.poison_damage, type: 'arts', perSec: true }) },
  '엔텔레키아': { 0: (b) => ({ flat: b.magic_value, type: 'arts', perSec: true }) },
  '언더플로우': { 0: (b) => ({ flat: b.damage, type: 'arts', perSec: true }) },
  '로고스': { 1: (b) => ({ flat: b.atk_addition, type: 'arts' }) },
  '엑시아 더 뉴 커버넌트': { 0: (b) => ({ scale: b.aoe_atk_scale, prob: b.prob, type: 'phys', ammo: true }) },
  '안젤리나 더 멜로우 위시': { 0: (b) => ({ scale: b.atk_scale_lo, light: { max: b.mass_level, scale: b.atk_scale_hi }, type: 'arts' }) }, // light: 무게가 max 이하인 적에게는 높은 배율
  '롤랜드': { 0: (b) => ({ scale: b.atk_scale, type: 'phys' }) }, // 메리 앤이 배치되어 있다고 본다 // 탄약 소모 시 확률 폭격의 기대값 (자신의 탄약 스킬 중에만)
};
// 공격 간격 변화가 초 단위가 아니라 "기본 공격 간격의 비율"인 스킬 (다른 계산기의 스킬별 수치와 대조해 정함)
const BAT_RATIO = new Set(['skchr_aosta_2', 'skchr_ashlok_2', 'skchr_brownb_2', 'skchr_broca_2', 'skchr_dusk_3', 'skchr_glady_2', 'skchr_crow_2', 'skchr_f12yin_3',
  'skchr_mudrok_3', 'skchr_pasngr_2', 'skchr_rosmon_2', 'skchr_rosmon_3', 'skchr_aprot2_1', 'skchr_tachak_2', 'skchr_toddi_2', 'skchr_weedy_2']);
// 주기적으로 SP 를 주는 재능: types = 적용되는 SP 회복 방식
const TALENT_SP = {
  '아르케토': { 0: (b) => ({ interval: b.interval, v: b.sp, types: ['INCREASE_WHEN_ATTACK'] }) },
  '첸': { 0: (b) => ({ interval: b.interval, v: b.sp, types: ['INCREASE_WHEN_ATTACK', 'INCREASE_WHEN_TAKEN_DAMAGE'] }) },
  '이프리트': { 1: (b) => ({ interval: b.interval, v: b.sp, types: SP_TYPES }) },
};
const TALENT_EXTRA = {
  케오베: (v) => ({ def: v }),
  불피스폴리아: (v) => ({ scale: v }),
  에벤홀츠: (v) => ({ scale: v, solo: true }),
};
function resolveFx(sk, bb, ctx, tok) {
  // 소환물은 주인의 스킬이 소환물에 주는 효과를 따로 본다 (주인과 같은 스킬을 쓰는 소환물은 예외)
  if (tok && !TOKEN_BASE[tok.id]?.own) {
    const t = TOKEN_FX[sk.id];
    return (t ? (typeof t === 'function' ? t(bb, ctx, tok.id) : t) : null) || { bb: {} };
  }
  const e = SKILL_FX[sk.id];
  return e ? (typeof e === 'function' ? e(bb, ctx) : e) : null;
}
const TARGET_N = { chain: 4 };
// 공격할 때 확률로 SP 를 얻는 재능의 기대값
const TALENT_SP_ATK = { '좌락': (t) => (t(1).prob_1 || 0) * (t(1).sp || 0) };
const TALENT_DOT = {
  '테리토리야': (t) => (t(0).atk_scale > 0 ? { scale: t(0).atk_scale, onMul: 1, type: 'arts' } : null), // '국가'(자신의 공격 범위) 안의 적에게 초당 마법 대미지
  '레이즈 더 썬더브링어': (t) => (t(0).atk_scale_t > 0 ? { scale: 0.1 * t(0).atk_scale_t / (t(0).interval || 1), onMul: t(0)['atk_scale[skill_up]'] || 1, type: 'arts' } : null),
};
const DEF_SKIP_TALENT = new Set(['프란카']);
export const isSplash = (op) => SPLASH.has(op.sub);
export const DEFAULT_SPLASH = 1;
const BASE_TIMES = { sword: 2 };

// 데이터 값만으로는 맞지 않는 스킬 보정
const SKILL_FIX = {
  // 엑시아 3스킬: 공격 간격 감소가 표기값의 2배로 적용된다
  skchr_angel_3: (bb) => ({ ...bb, base_attack_time: (bb.base_attack_time || 0) * 2 }),
};

// 계산에 반영하는 키. 이 밖의 키가 있으면 "미반영 효과 있음"으로 알린다.
const KNOWN = new Set([
  'atk', 'atk_scale', 'attack_speed', 'base_attack_time', 'damage_scale', 'times', 'max_target',
  'def_penetrate', 'def_penetrate_fixed', 'magic_resist_penetrate_fixed', 'trigger_time', 'talent@prob',
]);

// 특성 수치의 쓰임새. 직군(기본 특성)과 모듈 종류(특성 강화)별로 같은 키가 다른 조건을 뜻하므로 표로 둔다.
//   ranged/unblocked: 저지하지 않은 적 · blocked/blockedDmg: 저지 중인 적 · frontRow: 전방 첫 줄 · front: 정면 · near8: 주변 8칸
//   always: 항상 · opt/optOn: 화면에서 켜고 끄는 조건부 효과(기본 꺼짐/켜짐) · whenBlocking/whenNotBlocking: 저지 여부에 따라
const TRAIT_ROLE = {
  lord: { atk_scale: 'ranged', atk_scale_m: 'extraArts' },
  instructor: { atk_scale: 'unblocked' },
  reaperrange: { atk_scale: 'frontRow' },
  tactician: { atk_scale: 'opt' },
  hunter: { atk_scale: 'optOn' },
  chain: { 'attack@chain.atk_scale': 'chain' },
  bombarder: { 'attack@append_atk_scale': 'aftershock', 'attack@times': 'aftershockTimes' },
  hammer: { 'attack@atk_scale_2': 'splash2', 'attack@ability_range_radius': 'splash2Radius', atk_scale_e: 'crowd', cnt: 'crowdCnt' },
  funnel: { init_atk_scale: 'fInit', delta_atk_scale: 'fDelta', max_atk_scale: 'fMax' },
  'dre-x': { atk_scale: 'blocked' }, 'cen-x': { atk_scale: 'blocked' }, 'for-x': { atk_scale: 'blocked' },
  'cru-y': { damage_scale: 'blockedDmg' }, 'aft-y': { damage_scale: 'blockedDmg' },
  'swo-x': { damage_scale: 'skillDmg' },
  'swo-y': { def_penetrate_fixed: 'always' }, 'art-y': { def_penetrate_fixed: 'always' },
  'ccr-x': { magic_resist_penetrate_fixed: 'always' },
  'dea-x': { damage_scale: 'distBonus', min_dist: 'distMin', max_dist: 'distMax' },
  'sie-y': { damage_scale: 'distBonus', min_dist: 'distMin', max_dist: 'distMax' },
  'bla-x': { damage_scale: 'distBonus', min_dist: 'distMin', max_dist: 'distMax' },
  'arc-y': { atk_scale: 'front' }, 'lps-x': { atk_scale: 'near8' },
  'sol-x': { atk: 'whenBlocking' }, 'hes-y': { atk: 'whenBlocking' }, 'aft-x': { attack_speed: 'whenNotBlocking' },
  'rea-y': { value: 'aspdReach2' }, 'ast-x': { atk_scale: 'extraArts' },
  'art-x': { atk_scale: 'opt' }, 'exe-y': { atk: 'opt' }, 'uny-y': { atk: 'opt' }, 'chg-y': { atk_scale: 'opt' },
  'mar-x': { atk_scale: 'opt' }, 'soc-x': { atk_scale: 'opt' }, 'dre-y': { attack_speed: 'opt' }, 'fgt-y': { attack_speed: 'optOn' },
};
const GENERIC_ROLES = new Set(['always', 'opt', 'optOn', 'whenBlocking', 'whenNotBlocking', 'aspdReach2', 'skillDmg']);

/**
 * 현재 설정에서 적용되는 특성(기본 + 모듈 강화)을 해석한다.
 *   r: 대상별 조건 효과 { 쓰임새: 값 } / generic: [키, 쓰임새, 값] / opt: 켜고 끄는 조건부 효과가 있으면 { def }
 *   modDesc: 모듈 특성 설명, modApplied: 그 수치를 계산에 쓰는지
 */
export function traitInfo(op, cfg) {
  let bb = {};
  for (const c of op.traitBB || []) if (c.e <= cfg.elite) bb = c.bb;
  bb = { ...bb };
  const lv = moduleOf(op, cfg);
  const mod = lv && op.modules.find((x) => x.id === cfg.mod);
  let modDesc = '', modKeys = [];
  for (const c of lv?.trait || []) {
    if ((cfg.pot || 1) - 1 < c.pot) continue;
    Object.assign(bb, c.bb); modDesc = c.desc || modDesc; modKeys = modKeys.concat(Object.keys(c.bb));
  }
  const roles = { ...TRAIT_ROLE[op.sub], ...(mod && modKeys.length ? TRAIT_ROLE[mod.icon] : null) };
  const r = {}, generic = [];
  for (const [k, v] of Object.entries(bb)) {
    const role = roles[k];
    if (!role) continue;
    if (GENERIC_ROLES.has(role)) generic.push([k, role, v]); else r[role] = v;
  }
  if (op.sub === 'chain' && r.chain == null) r.chain = 0.85;
  if (op.sub === 'bombarder' && r.aftershock != null) r.aftershockN = Math.max(0, (r.aftershockTimes ?? 2) - 1);
  const o = generic.find((g) => g[1] === 'opt' || g[1] === 'optOn');
  return { bb, r, generic, opt: o ? { def: o[1] === 'optOn' } : null, modDesc, modApplied: modKeys.some((k) => roles[k]) };
}
// 대미지와 상관없어 알림 대상에서 빼는 키
const HARMLESS = new Set([
  'cost', 'def', 'max_hp', 'block_cnt', 'magic_resistance', 'taunt_level', 'ability_range_forward_extend',
  'heal_scale', 'hp_recovery_per_sec', 'hp_recovery_per_sec_by_max_hp_ratio', 'stun', 'sluggish', 'force',
  'move_speed', 'sleep', 'projectile_range', 'range_radius', 'duration', 'respawn_time',
]);

const norm = (key) => key.replace(/^attack@/, '');

export function maxLevel(op, elite) { return op.phases[Math.min(elite, op.phases.length - 1)].max; }
export function maxElite(op) { return op.phases.length - 1; }

/** 정예화·레벨·신뢰도·잠재·모듈을 합친 기본 스탯 */
export function baseStats(op, cfg) {
  const ph = op.phases[Math.min(cfg.elite, op.phases.length - 1)];
  const lv = Math.max(1, Math.min(cfg.level, ph.max));
  const t = ph.max > 1 ? (lv - 1) / (ph.max - 1) : 0;
  const s = {};
  for (const k of ['hp', 'atk', 'def']) s[k] = Math.round(ph.lo[k] + (ph.hi[k] - ph.lo[k]) * t);
  s.res = ph.hi.res; s.aspd = ph.hi.aspd; s.bat = ph.hi.bat; s.block = ph.hi.block;

  const tr = Math.max(0, Math.min(cfg.trust ?? 100, 100)) / 100;
  for (const k of ['hp', 'atk', 'def']) s[k] += Math.round((op.trust[k] || 0) * tr);

  op.pots.slice(0, Math.max(0, (cfg.pot || 1) - 1)).forEach((p) => { if (p.k) s[p.k] += p.v; });

  const mod = moduleOf(op, cfg);
  if (mod) for (const k of ['hp', 'atk', 'def', 'res', 'aspd']) s[k] += mod[k] || 0;
  return s;
}

export function moduleOf(op, cfg) {
  if (cfg.elite < 2 || !cfg.mod) return null;
  const m = op.modules.find((x) => x.id === cfg.mod);
  return m ? m.levels[Math.max(0, Math.min((cfg.modLv || 1) - 1, m.levels.length - 1))] : null;
}

/** 현재 정예화·레벨·잠재에서 열린 재능 (재능 칸마다 가장 높은 단계 하나) */
export function activeTalents(op, cfg) {
  const out = [];
  const pot = (cfg.pot || 1) - 1;
  // 모듈 2단계부터 재능이 강화된다: 원래 재능 칸(ti)별로 잠재 조건에 맞는 마지막 후보
  const ups = new Map();
  for (const c of moduleOf(op, cfg)?.talents || []) if (pot >= c.pot) ups.set(c.ti, c);
  op.talents.forEach((cands, i) => {
    let best = null;
    for (const c of cands) {
      const ok = (cfg.elite > c.e || (cfg.elite === c.e && cfg.level >= c.lv)) && pot >= c.pot;
      if (ok) best = c;
    }
    const ti = cands[0].ti ?? i;
    const up = ups.get(ti); ups.delete(ti);
    if (up) best = { ...(best || {}), name: up.name, desc: up.desc, bb: up.bb, upgraded: true };
    if (best) out.push({ ...best, index: i, usable: usesKnown(best.bb) || (DEF_SKIP_TALENT.has(op.name) && best.bb.prob > 0) || !!TALENT_FIX[op.name]?.[i] || !!TALENT_ADD[op.name]?.[i] || !!TALENT_SP[op.name]?.[i] || best.bb['attack@bomb_atk_scale'] > 0 });
  });
  // 모듈이 새로 주는 재능
  for (const [ti, up] of ups) out.push({ name: up.name, desc: up.desc, bb: up.bb, upgraded: true, index: 100 + ti, usable: usesKnown(up.bb) });
  return out;
}

function usesKnown(bb) { return Object.keys(bb).some((k) => KNOWN.has(norm(k)) && norm(k) !== 'trigger_time'); }

export function skillLevel(op, cfg) {
  const sk = op.skills[cfg.skill];
  if (!sk) return null;
  const lv = sk.levels[Math.max(0, Math.min((cfg.skillLv || 1) - 1, sk.levels.length - 1))];
  const bb = SKILL_FIX[sk.id] ? SKILL_FIX[sk.id](lv.bb) : lv.bb;
  // 보정표에 있는 스킬은 수치의 쓰임새를 직접 정했으므로 "모르는 수치" 경고 대신 남은 한계(note)를 알린다
  const fx = resolveFx(sk, bb, NO_CTX, op.token);
  const unknown = fx ? [] : Object.keys(bb).map(norm).filter((k) => !KNOWN.has(k) && !HARMLESS.has(k));
  return { skill: sk, ...lv, bb, unknown, note: fx?.note || '', na: fx?.na || '' };
}

/** 스킬 설명 속 문구로 스킬 중 대미지 유형 변화를 짐작한다 */
export function skillDamageType(op, sk) {
  const d = (sk?.desc || '').replace(/<[^>]*>/g, '');
  if (/대미지 유형이[^.\n]*트루/.test(d)) return 'true';
  if (/대미지 유형이[^.\n]*마법/.test(d) || /공격이 마법 대미지/.test(d)) return 'arts';
  return op.dmg;
}

export function renderDesc(tpl, bb) {
  return (tpl || '')
    .replace(/<[@$][^>]*>|<\/>/g, '')
    .replace(/\{(-?)([^}:]+)(?::([^}]+))?\}/g, (m, neg, key, fmt) => {
      let v = bb[key.toLowerCase()];
      if (typeof v !== 'number') return m;
      if (neg) v = -v;
      if (fmt && fmt.includes('%')) return `${+(v * 100).toFixed(1)}%`;
      return String(+v.toFixed(2));
    });
}

// ── 배치와 공격 범위 ─────────────────────────────────────────────────────────
// dir: 0 오른쪽, 1 아래, 2 왼쪽, 3 위
const ROT = [(c, r) => [c, r], (c, r) => [-r, c], (c, r) => [-c, -r], (c, r) => [r, -c]];

/** 범위 표 + 위치·방향 → 맵 좌표 목록. ext: 전방으로 늘어나는(음수면 줄어드는) 칸 수 */
export function rangeTiles(ranges, rangeId, pos, ext = 0) {
  let grid = ranges[rangeId] || [[0, 0]];
  // 자기 칸만 범위인 유닛은 저지한 적만 때린다. 허수아비는 같은 칸에 설 수 없으므로 맞닿은 4칸을 범위로 본다
  if (grid.length === 1 && !grid[0][0] && !grid[0][1]) grid = [[0, 0], [1, 0], [-1, 0], [0, 1], [0, -1]];
  if (ext) {
    // 좌우 줄마다 가장 먼 칸을 기준으로 늘리거나 줄인다
    const far = new Map();
    for (const [c, r] of grid) far.set(r, Math.max(far.get(r) ?? -Infinity, c));
    if (ext > 0) { grid = [...grid]; for (const [r, c] of far) for (let k = 1; k <= ext; k++) grid.push([c + k, r]); }
    else grid = grid.filter(([c, r]) => c <= 0 || c <= far.get(r) + ext);
  }
  return grid.map(([c, r]) => { const [dx, dy] = ROT[pos.dir || 0](c, r); return [pos.x + dx, pos.y + dy]; });
}
export function baseRangeId(op, cfg) { return op.phases[Math.min(cfg.elite, op.phases.length - 1)].r; }
export function skillRangeId(op, cfg) { return skillLevel(op, cfg)?.r || baseRangeId(op, cfg); }
/** 스킬이 공격 거리를 몇 칸 늘리는지 ("공격 거리 +1" 류) */
export function skillRangeExt(op, cfg) { return Math.trunc(skillLevel(op, cfg)?.bb.ability_range_forward_extend || 0); }

// 버프 묶음 → 한 번의 공격이 어떻게 나가는지 (적 스탯과 무관한 부분)
// skillBB: 스킬 수치. 스킬 배율을 뺀 공격력(rawNoSkill)을 따로 구해 추가 타격·즉발 피해에 쓴다
function profile(op, base, bbs0, cfg, skillBB) {
  const bbs = skillBB ? [...bbs0, skillBB] : bbs0;
  let scaleNoSkill = 1;
  let atkPct = (cfg.buff?.atkPct || 0) / 100;
  let aspd = base.aspd + (cfg.buff?.aspd || 0);
  let bat = base.bat;
  let scale = 1;
  let dmgScale = 1 + (cfg.buff?.dmgPct || 0) / 100;
  let times = BASE_TIMES[op.sub] || 1;
  let mode = SPLASH.has(op.sub) ? 'splash' : ALL_IN_RANGE.has(op.sub) ? 'all' : 'n';
  let maxTarget = HIT_BLOCKED.has(op.sub) ? base.block : TARGET_N[op.sub] || 1;
  let defIgnore = 0, resIgnore = 0, atkFlat = 0, minDmg = 0, eRes = 0, tPen = null, crit = null;

  // 스킬이 재능 발동 확률을 바꾸는 경우 (예: 슈바르츠 3스킬은 100%)
  const talentProb = bbs.map((b) => b['talent@prob']).find((v) => typeof v === 'number');

  for (const src of bbs) {
    const raw = talentProb !== undefined && src.prob > 0 && src.prob < 1 ? { ...src, prob: talentProb } : src;
    const bb = {};
    for (const [k, v] of Object.entries(raw)) bb[norm(k)] = v;
    if (bb.atk) atkPct += bb.atk;
    if (bb._atk_flat) atkFlat += bb._atk_flat;
    if (bb._min_dmg) minDmg = Math.max(minDmg, bb._min_dmg);
    if (bb._eres) eRes = 1 - (1 - eRes) * (1 - bb._eres);
    // 재능의 방어력 n% 무시 (확률이 붙으면 그 비율의 타격에만 적용)
    if (src !== skillBB && bb.def_penetrate > 0) tPen = { p: raw.prob > 0 && raw.prob < 1 ? raw.prob : 1, pct: bb.def_penetrate };
    if (bb.attack_speed) aspd += bb.attack_speed;
    if (bb.base_attack_time) bat += bb.base_attack_time;
    // 재능의 1 미만 배율은 "공격력의 n% 추가 피해"라서 공격 배율이 아니다 (추가 타격은 TALENT_EXTRA 에서 따로 처리)
    if (src !== skillBB && bb.atk_scale < 1) delete bb.atk_scale;
    if (src !== skillBB && bb.damage_scale < 1) { if (bb.damage_scale <= 0.5) bb.damage_scale += 1; else delete bb.damage_scale; }
    if (bb.atk_scale) {
      // 확률이 붙은 배율(치명타류)은 기댓값으로 계산
      const p = raw.prob > 0 && raw.prob < 1 ? raw.prob : 1;
      // 확률 배율(치명타)은 방어력을 적용한 뒤에 평균을 내야 하므로 따로 들고 간다 (첫 번째 것만, 나머지는 기댓값 배율)
      if (p < 1 && !crit) crit = { p, s: bb.atk_scale };
      else {
        scale *= 1 + p * (bb.atk_scale - 1);
        if (src !== skillBB) scaleNoSkill *= 1 + p * (bb.atk_scale - 1);
      }
    }
    if (bb.damage_scale) dmgScale *= bb.damage_scale;
    if (bb.times) times = bb.times;
    if (bb.max_target) { maxTarget = bb.max_target; if (mode === 'all') mode = 'n'; }
    if (bb.def_penetrate_fixed) defIgnore += Math.abs(bb.def_penetrate_fixed);
    if (bb.magic_resist_penetrate_fixed) resIgnore += Math.abs(bb.magic_resist_penetrate_fixed);
  }

  const atk = base.atk * (1 + atkPct) + (cfg.buff?.atkFlat || 0) + atkFlat;
  aspd = Math.max(10, Math.min(600, aspd));
  const interval = Math.max(1, Math.round((Math.max(0.05, bat) * 100 / aspd) * FPS));
  return { atk, aspd, interval, intervalSec: interval / FPS, raw: atk * scale, rawNoSkill: atk * scaleNoSkill, dmgScale, times, mode, maxTarget, defIgnore, resIgnore, minDmg, eRes, tPen, crit };
}

// ── 통합전략 소장품 ──────────────────────────────────────────────────────────
// env.relicFx: [{ t, v, sel, when, win, dtype, ... }] — 화면에서 고른 소장품의 효과를 중첩 수까지 곱해 펼친 목록
const relicHits = (op, e) => !e.sel || ((!e.sel.prof || e.sel.prof.includes(op.prof)) && (!e.sel.sub || e.sel.sub.includes(op.sub))
  && (!e.sel.build || (e.sel.build === 'melee') === (op.pos === 'MELEE')));

/** 적에게 걸리는 소장품 효과 (오퍼레이터와 무관) */
export function relicEnemy(env) {
  const r = { defMul: 1, resMul: 1, resAdd: 0, hpMul: 1, typeMul: { phys: 1, arts: 1, true: 1 }, dist: [] };
  for (const e of env.relicFx || []) {
    if (e.t === 'eDefPct') r.defMul += e.v;
    else if (e.t === 'eResPct') r.resMul += e.v;
    else if (e.t === 'eRes') r.resAdd += e.v;
    else if (e.t === 'eHpPct') r.hpMul += e.v;
    else if (e.t === 'distDmg') r.dist.push(e);
    else if (e.t === 'fragile') for (const k of e.dtype === 'all' ? ['phys', 'arts', 'true'] : [e.dtype]) if (k in r.typeMul) r.typeMul[k] *= e.v;
  }
  r.defMul = Math.max(0, r.defMul); r.resMul = Math.max(0, r.resMul); r.hpMul = Math.max(0.01, r.hpMul);
  return r;
}

/** 이 오퍼레이터가 받는 소장품 효과. nBlocked: 저지 중으로 보는 허수아비 수 */
export function relicInfo(op, env, nBlocked = 0) {
  const r = {
    n: 0, atkBase: 0, bb: {}, defPen: 0, resPen: 0, typeMul: {}, target: [], win: [],
    spInit: 0, spRec: 0, spRecMul: 1, spCost: 1, spTick: [], spAttack: 0, spHit: 0, spTaken: 0, spEnd: 0, spFirstEnd: 0,
    ammoAdd: 0, noSkill: false, flatHit: [], extraHit: [], rangeDot: [], blockDot: [],
  };
  const unitWhen = { block1: nBlocked === 1, block2: nBlocked >= 2, block3: nBlocked >= 3, blocking: nBlocked >= 1 };
  const add = (k, v) => { r.bb[k] = (r.bb[k] || 0) + v; };
  const mul = (k, v) => { r.bb[k] = (r.bb[k] || 1) * v; };
  for (const e of env.relicFx || []) {
    if (/^(e[A-Z]|fragile|distDmg)/.test(e.t) || !relicHits(op, e)) continue;
    if (e.when in unitWhen && !unitWhen[e.when]) continue;
    r.n++;
    if (e.win) { r.win.push(e); continue; }
    if (e.when && !(e.when in unitWhen)) { r.target.push(e); continue; }
    switch (e.t) {
      case 'atkBase': r.atkBase += e.v; break;
      case 'atk': add('atk', e.v); break;
      case 'aspd': add('attack_speed', e.v); break;
      case 'atkScale': mul('atk_scale', e.v); break;
      case 'dmg': if (e.dtype) r.typeMul[e.dtype] = (r.typeMul[e.dtype] || 1) * e.v; else mul('damage_scale', e.v); break;
      case 'defPen': r.defPen = 1 - (1 - r.defPen) * (1 - e.v); break;
      case 'resPen': r.resPen = 1 - (1 - r.resPen) * (1 - e.v); break;
      case 'spRecMul': case 'spCost': r[e.t] *= e.v; break;
      case 'spTick': case 'flatHit': case 'extraHit': case 'rangeDot': case 'blockDot': r[e.t].push(e); break;
      case 'noSkill': r.noSkill = true; break;
      default: if (typeof r[e.t] === 'number') r[e.t] += e.v; else r.n--;
    }
  }
  return r;
}

/** 한 타가 허수아비 하나에게 주는 대미지. m: 대상별 배율 { a: 공격력, d: 최종 대미지 } */
let sawArts = false; // 방금 계산한 타격에 마법 대미지가 섞였는지 (화염벽·모듈 특성용)
export function hitDamage(p, dummy, env, dmgType, m) {
  if (dmgType === 'arts') sawArts = true;
  const raw = p.raw * (m?.a ?? 1);
  const rx = env.rx; // 소장품이 적에게 거는 효과
  const def = Math.max(0, ((dummy.def || 0) * (rx?.defMul ?? 1) - (env.defDown || 0)) * (1 - (env.defDownPct || 0) / 100) * (dummy._defUntil > (env.clock?.f ?? 0) ? 1 - dummy._defPct : 1) - p.defIgnore - (dummy._waterDef || 0)) * (1 - (p.defPen || 0)) * (1 - (p.S?.eDef || 0));
  const res = Math.max(0, Math.min(100, (dummy.res || 0) * (rx?.resMul ?? 1) + (rx?.resAdd ?? 0) - (env.resDown || 0) - (p.resIgnore || 0) - (dummy._fireUntil > (env.clock?.f ?? 0) ? 20 : 0))) * (dummy._resDnUntil > (env.clock?.f ?? 0) ? 1 - dummy._resDnPct : 1) * (1 - (p.resPen || 0)) * (1 - (p.S?.eRes || 0)) * (1 - (p.eRes || 0));
  const min = p.minDmg || 0.05; // 최소 대미지 비율 (레드는 재능으로 더 높다)
  const one = (raw) => {
    if (dmgType === 'phys') {
      let h = Math.max(raw - def, raw * min);
      if (p.tPen) h += p.tPen.p * (Math.max(raw - def * (1 - p.tPen.pct), raw * min) - h);
      if (p.defSkip) h += p.defSkip * (raw - h);
      return h;
    }
    if (dmgType === 'weak') return Math.max(raw - def, raw * (1 - res / 100), raw * min); // 약점 대미지: 물리·마법 중 더 아픈 쪽
    if (dmgType === 'arts') return Math.max(raw * (1 - res / 100), raw * min);
    return dmgType === 'true' ? raw : 0; // 0: 치유
  };
  // critLow: 대상의 방어력이 깎여 있을 때의 치명 확률 (클레멘티아)
  const cp = p.crit ? (p.critLow && ((dummy._waterDef || 0) > 0 || dummy._defUntil > (env.clock?.f ?? 0) || env.defDown > 0 || env.defDownPct > 0) ? p.critLow : p.crit.p) : 0;
  const hit = p.crit ? (1 - cp) * one(raw) + cp * one(raw * p.crit.s) : one(raw);
  // 통합전략 난이도: 받는 물리·마법 피해 감소(등장 직후 한정 포함), 받는 모든 피해 감소
  const tk = (dmgType === 'phys' || dmgType === 'arts' || dmgType === 'weak' ? (dummy._take ?? 1) * (dummy._early && (env.clock?.f ?? 0) < dummy._early.until ? dummy._early.mul : 1) : 1) * (dummy._takeAll ?? 1);
  return hit * tk * p.dmgScale * (m?.d ?? 1) * (1 + (env.fragile || 0) / 100) * (rx?.typeMul[dmgType] ?? 1) * (p.typeMul?.[dmgType] ?? 1);
}

// 오퍼레이터 한 명의 전투 상태. step() 을 프레임마다 부른다.
function createUnit(op, cfg, env0, ranges, units = []) {
  const F = cfg.follow != null ? units[cfg.follow] : null; // 소환물이 따르는 주인
  const TB = op.token ? TOKEN_BASE[op.token.id] || {} : null;
  const env = { ...env0, rx: relicEnemy(env0) };
  const base = { ...baseStats(op, cfg) };
  const talents = activeTalents(op, cfg).filter((t) => t.usable && !(cfg.talentsOff || []).includes(t.index));
  const fixT = TALENT_FIX[op.name] || {};
  const fixBB = (t, on) => {
    const f = fixT[t.index];
    if (f === undefined) return t.bb;
    if (f === null) return {};
    const g = f(t.bb, { skill: cfg.skill, near8: env0.dummies.filter((d) => Math.max(Math.abs(d.x - (cfg.pos?.x ?? 0)), Math.abs(d.y - (cfg.pos?.y ?? 0))) <= 1).length, blocking: op.pos === 'MELEE' && env0.dummies.some((d) => Math.abs(d.x - (cfg.pos?.x ?? 0)) + Math.abs(d.y - (cfg.pos?.y ?? 0)) <= 1) });
    return 'on' in g || 'off' in g ? (on ? g.on : g.off) || {} : g;
  };
  const talentBBs = talents.map((t) => fixBB(t, false)), talentOnBBs = talents.map((t) => fixBB(t, true));
  const sl = skillLevel(op, cfg);
  const sk = sl?.skill;

  const pos = cfg.pos || { x: 0, y: 0, dir: 0 };
  const inRange = (rangeId, ext = 0) => {
    const set = new Set(rangeTiles(ranges, rangeId, pos, ext).map(([x, y]) => `${x},${y}`));
    return env.dummies.map((d, i) => (set.has(`${d.x},${d.y}`) ? i : -1)).filter((i) => i >= 0);
  };
  const reachBase = inRange(baseRangeId(op, cfg));
  const reachSkill = sl && !(TB && !TB.own) ? inRange(sl.r || baseRangeId(op, cfg), skillRangeExt(op, cfg)) : reachBase;

  // 허수아비별 상대 위치: 거리와 오퍼레이터 기준 전방(col)·좌우(row)
  const geo = env.dummies.map((d) => {
    const dx = d.x - pos.x, dy = d.y - pos.y;
    const [col, row] = ROT[(4 - (pos.dir || 0)) % 4](dx, dy);
    return { man: Math.abs(dx) + Math.abs(dy), euc: Math.hypot(dx, dy), cheb: Math.max(Math.abs(dx), Math.abs(dy)), col, row };
  });
  // 허수아비는 저지되지 않으므로, 근거리 오퍼레이터와 맞닿은 칸의 허수아비를 "저지 중"으로 본다
  const melee = op.pos === 'MELEE';
  const blocked = (i) => melee && geo[i].man <= 1;
  const blockingAny = env.dummies.some((_, i) => blocked(i));
  const RX = relicInfo(op, env, env.dummies.filter((_, i) => blocked(i)).length);
  base.atk *= 1 + RX.atkBase; // 소장품의 "공격력 +n%"는 기본 스탯에 곱해진다

  // 스킬 고유 효과: 주 대상의 상황에 따라 달라지는 스킬이 있어 배치 정보를 넘긴다
  const main = reachSkill[0] ?? reachBase[0];
  const ctx = main == null ? { ...NO_CTX, n: 0 } : { blocked: blocked(main), n: reachSkill.length, dist: geo[main].euc, col: geo[main].col, row: geo[main].row, inBase: reachBase.includes(main) };
  ctx.t = (i) => activeTalents(op, cfg).find((x) => x.index === i)?.bb || {}; // 스킬 효과가 재능 수치를 읽을 때
  const fx0 = sl ? resolveFx(sk, sl.bb, ctx, op.token) : null;
  const passive = !!sk && (sk.type === 'PASSIVE' || !SP_TYPES.includes(sk.spType)) && !fx0?.kind;
  const reachOff = passive ? reachSkill : reachBase;
  const dmgOff = op.sub === 'artsprotector' && (cfg.dmg || op.dmg) === 'arts' ? 'phys' : cfg.dmg || op.dmg;
  const typeOf = (fx) => cfg.dmgOn || fx?.type || (op.name === '토미미' && sk ? 'phys' : null) || (sk ? skillDamageType({ ...op, dmg: cfg.dmg || op.dmg }, sk) : dmgOff);

  // 특성(기본 + 모듈): 조건이 맞는 일반 수치는 버프 묶음으로, 대상별 조건은 R 로
  const T = traitInfo(op, cfg);
  const R = T.r;
  const optOn = cfg.traitOpt ?? T.opt?.def ?? false;
  const traitBB = {}, skillOnlyBB = {};
  for (const [k, role, v] of T.generic) {
    if (role === 'skillDmg') skillOnlyBB[k] = v;
    else if (role === 'aspdReach2') { if (reachOff.length >= 2) traitBB.attack_speed = v; }
    else if (role === 'always' || ((role === 'opt' || role === 'optOn') && optOn)
      || (role === 'whenBlocking' && blockingAny) || (role === 'whenNotBlocking' && !blockingAny)) traitBB[k] = v;
  }
  // 해방자는 스킬 중에만 공격하며, 쌓아 둔 특성 공격력(최대치 가정)을 스킬에 싣는다. 팔랑크스도 스킬 중에만 공격한다.
  const libAtk = op.sub === 'librator' ? T.bb.atk || 0 : 0;
  const idleOff = !!fx0?.idle || !!TB?.idle || op.sub === 'librator' || op.sub === 'phalanx';
  const frostPen = op.name === 'Frost' ? activeTalents(op, cfg).filter((t) => !(cfg.talentsOff || []).includes(t.index)).map((t) => Number(/방어력 (\d+) 무시/.exec(t.desc)?.[1])).find((v) => v > 0) : 0;
  // 도로시 '몽상가': 함정이 발동할 때마다 공격력이 쌓인다 (기본 프로필에 1중첩이 이미 들어 있음)
  const eleT = [], eleD = []; if (!op.token) for (const t of activeTalents(op, cfg)) if (!(cfg.talentsOff || []).includes(t.index)) { eleT[t.index] = t.bb; eleD[t.index] = t.desc || ''; }
  const eleTf = (i) => eleT[i] || {}; eleTf.d = (i) => eleD[i] || ''; eleTf.has = (i) => !!eleT[i];
  const eleMod = { type: null, trait: {} };
  { const lv = !op.token && moduleOf(op, cfg); if (lv) { eleMod.type = op.modules.find((x) => x.id === cfg.mod)?.type || null; for (const c of lv.trait || []) if ((cfg.pot || 1) - 1 >= c.pot) Object.assign(eleMod.trait, c.bb); } }
  const EL = !op.token && ELE_FX[op.name] ? ELE_FX[op.name](eleTf, sl?.bb || {}, sk ? cfg.skill : -1, eleMod) : null;
  if (EL?.vsBurst) delete traitBB.damage_scale; // 폭발 상태 대상에게만 적용
  const stackBB = op.name === '도로시' ? talentBBs.find((b) => b.atk > 0 && b.max_stack_cnt > 0) : EL?.stack ? { atk: EL.stack.atk || 0, attack_speed: EL.stack.aspd || 0, max_stack_cnt: EL.stack.max + 1 } : null;
  const common = [...(frostPen ? [{ def_penetrate_fixed: frostPen }] : []), ...talentBBs, traitBB, fx0?.always || {}, TB?.always || {}, RX.bb];
  const hammer = R.splash2 != null;
  const splashR = hammer ? R.splash2Radius ?? 1 : cfg.splash ?? DEFAULT_SPLASH;

  // 확률로 방어력을 무시하는 재능 (기댓값으로 계산)
  const defSkip0 = DEF_SKIP_TALENT.has(op.name) ? activeTalents(op, cfg).filter((t) => !(cfg.talentsOff || []).includes(t.index)).map((t) => t.bb.prob).find((v) => v > 0 && v < 1) || 0 : 0;
  const abjurer = op.sub === 'blessing'; // 가호 서포터는 스킬 중 공격 대신 치료한다
  const skillBB = (fx) => {
    const b = { ...(fx?.bb ?? sl.bb) };
    if (BAT_RATIO.has(sk?.id) && b.base_attack_time) b.base_attack_time *= base.bat;
    if (fx?.batMul) b.base_attack_time = (b.base_attack_time || 0) + base.bat * (fx.batMul - 1);
    if (libAtk) b.atk = (b.atk || 0) + libAtk * (fx?.traitMul ?? 1);
    return b;
  };
  const finish = (p, fx, reach) => {
    p.S = fx || {}; p.reach = reach;
    if (op.name === '클레멘티아' && p.crit) p.critLow = ctx.t(0).prob_special || 0;
    p.defPen = 1 - (1 - RX.defPen) * (1 - (fx?.defPen || 0)); p.resPen = RX.resPen; p.typeMul = RX.typeMul;
    if (defSkip0) p.defSkip = Math.min(1, defSkip0 * (fx?.talentScale || 1));
    if (fx?.mode) p.mode = fx.mode;
    else if (TB?.mode) p.mode = TB.mode;
    else if (hammer && p.mode === 'n' && p.maxTarget <= 1) p.mode = 'splash';
    if (fx?.interval) { p.interval = Math.max(1, Math.round(fx.interval * FPS)); p.intervalSec = p.interval / FPS; }
    return p;
  };
  // extra: 시간 한정 버프처럼 그때그때 얹는 수치
  const commonOn = common.map((b) => { const k = talentBBs.indexOf(b); return k >= 0 ? talentOnBBs[k] : b; });
  const mkOn = (fx, extra = {}) => finish({ ...profile(op, base, [...commonOn, extra, skillOnlyBB], cfg, skillBB(fx)), dmgType: typeOf(fx) }, fx, reachSkill);
  const mkOff = (extra = {}) => (passive
    ? finish({ ...profile(op, base, [...commonOn, extra, skillOnlyBB], cfg, skillBB(fx0)), dmgType: typeOf(fx0) }, fx0, reachOff)
    : finish({ ...profile(op, base, [...common, extra], cfg, null), dmgType: dmgOff }, null, reachOff));
  const off = mkOff();

  const ammoOf = (fx) => fx?.ammo ?? (sk.ammo ? (sl.bb['attack@trigger_time'] ?? sl.bb.trigger_time ?? 0) : 0);
  const kindOf = (fx) => {
    if (!sl || passive || fx?.na || RX.noSkill) return 'none';
    if (fx?.kind) return fx.kind;
    return ammoOf(fx) > 0 ? 'ammo' : sl.dur > 0 ? 'timed' : sl.dur < 0 || /무한 ?지속/.test(sk.desc) ? 'permanent' : 'instant';
  };
  let cur = { fx: fx0, kind: kindOf(fx0) };
  cur.on = cur.kind === 'none' ? off : mkOn(fx0);
  const on = cur.on;

  // 대상별 배율. order: 이번 공격에서 몇 번째 대상인지(0 = 주 대상), count: 함께 맞는 수, S: 스킬 고유 효과
  const mods = (i, order, count, S) => {
    const g = geo[i];
    let a = 1, d = 1;
    if (R.ranged && !blocked(i) && !S.noRangedPenalty) a *= R.ranged;
    if (R.unblocked && !blocked(i)) a *= R.unblocked;
    if (R.blocked && blocked(i)) a *= R.blocked;
    if (R.frontRow && (g.col === 1 || S.frontAll)) a *= R.frontRow;
    if (R.front && g.row === 0 && g.col > 0) a *= R.front;
    if (R.near8 && g.cheb <= 1) a *= R.near8;
    if (R.chain != null && order > 0) a *= R.chain ** order;
    if (hammer && order > 0) a *= R.splash2;
    if (S.otherScale != null && order > 0) a *= S.otherScale;
    if (R.crowd && count >= (R.crowdCnt || 3)) a *= R.crowd;
    if (R.blockedDmg && blocked(i)) d *= R.blockedDmg;
    for (const e of RX.target) {
      const ok = e.when === 'blocked' ? blocked(i) : e.when === 'adjacent' ? g.man <= 1 : e.when === 'front' ? g.row === 0 && g.col > 0 : false;
      if (!ok) continue;
      if (e.t === 'dmg') d *= e.v; else if (e.t === 'atkScale') a *= e.v;
    }
    for (const e of env.rx.dist) {
      const k = Math.max(0, Math.min(1, (g.euc - e.min) / Math.max(0.01, e.max - e.min)));
      d *= 1 + e.v * (e.far ? k : 1 - k);
    }
    if (R.distBonus) {
      const lo = R.distMin ?? 0, hi = R.distMax ?? lo + 1;
      d *= 1 + R.distBonus * Math.max(0, Math.min(1, (g.euc - lo) / (hi - lo)));
    }
    return { a, d };
  };
  // 공격력의 scale 배(또는 고정 수치 flat)짜리 별도 타격
  // Ela: 지뢰 효과를 받은 대상에게 '불스아이'가 확정 발동 → 기댓값으로 넣어 둔 배율을 확정 배율로 바꾸는 비율
  const markCrit = op.name === 'Ela' ? talentBBs.filter((b) => b.prob > 0 && b.prob < 1 && b.atk_scale > 1).map((b) => b.atk_scale / (1 + b.prob * (b.atk_scale - 1)))[0] || 0 : 0;
  let isMarked = null;
  const sideHit = (p, i, scale, type, d = 1, flat) => hitDamage(
    flat != null ? { ...p, raw: flat, dmgScale: 1, crit: null } : { ...p, raw: p.rawNoSkill * scale, crit: null },
    env.dummies[i], env, type || (p.dmgType === 'heal' ? 'arts' : p.dmgType), { a: 1, d });
  // 한 번의 공격이 대상 하나에게 주는 총 대미지 (다단 타격·추가 타격 포함). funnel: 부유포 배율
  let liveRef = null; // 살아 있는 허수아비 (step 에서 갱신)
  const zoneUntil = {}; let zoneDef = 0; // 스킬이 깔아 둔 구역: 그 안의 적을 공격할 때 방어력을 무시한다
  const attackDamage = (p, i, order, count, funnel) => {
    if (zoneDef && zoneUntil[i] > (env.clock?.f ?? 0)) p = { ...p, defIgnore: (p.defIgnore || 0) + zoneDef };
    const S = p.S, dm = env.dummies[i], m = mods(i, order, count, S);
    let dmg = S.noMain ? 0 : hitDamage(p, dm, env, p.dmgType, bombT && order === 0 ? { a: m.a * bombT['attack@main_atk_scale'], d: m.d } : m) * p.times;
    if (markCrit && isMarked?.(i)) dmg *= markCrit; // 지뢰 효과를 받은 대상에게는 확률 재능이 확정 발동
    if (p.dmgType !== 'heal') {
      if (R.extraArts) dmg += hitDamage({ ...p, raw: p.atk * R.extraArts }, dm, env, 'arts', { a: 1, d: m.d }) * p.times;
      const aN = S.aftershockN ?? R.aftershockN, aS = S.aftershockScale ?? R.aftershock ?? 0.5;
      if (aN) dmg += hitDamage(p, dm, env, p.dmgType, { a: m.a * aS * (bombT && order === 0 ? bombT['attack@main_atk_scale'] : 1), d: m.d }) * aN; // 위셔델: 주 대상에 대한 공격력 증가는 여진에도 걸린다
      if (aN && bombT && order === 0) dmg += sideHit(p, i, bombT['attack@bomb_atk_scale'], 'phys', m.d) * (1 - (1 - (S.bb?.['talent@prob'] ?? bombT['attack@prob'])) ** aN);
    }
    if (funnel && order === 0) dmg += hitDamage({ ...p, raw: p.atk * funnel }, dm, env, 'arts', { a: 1, d: m.d }) * (1 + (S.drones || 0));
    for (const e of tAdd) if ((!e.first || order === 0) && (!e.ammo || (p !== off && cur.kind === 'ammo'))) dmg += sideHit(p, i, (e.light && (dm.mass ?? 1) <= e.light.max ? e.light.scale : e.scale) || 0, e.type, m.d, e.flat) * (e.perSec ? p.intervalSec : e.ammo ? S.ammoPer || 1 : S.noMain ? 1 : p.times) * (e.prob ?? 1);
    for (const e of tExtra) {
      if (e.solo) { // 대상 주변에 다른 적이 있는지 거리로 판정한다
        const crowd = env.dummies.some((d, x) => x !== i && (!liveRef || liveRef[x]) && Math.hypot(d.x - dm.x, d.y - dm.y) <= (e.r || 1.1) + 1e-9);
        if (crowd) { if (e.alt > 0) dmg += sideHit(p, i, e.alt, 'arts', m.d) * (S.noMain ? 1 : p.times); continue; }
      }
      dmg += sideHit(e.solo ? { ...p, rawNoSkill: p.atk } : p, i, e.scale, 'arts', m.d, e.def != null ? (dm.def || 0) * e.def : undefined) * (S.noMain ? 1 : p.times);
    }
    if (p.dmgType !== 'heal') {
      for (const e of RX.extraHit) dmg += sideHit(p, i, e.v, e.dtype, m.d) * (S.noMain ? 1 : p.times);
      if (order === 0) for (const e of RX.flatHit) dmg += sideHit(p, i, 0, e.dtype, m.d, e.v);
    }
    for (const e of S.extra || []) if (e.all || order === 0) dmg += sideHit(e.min ? { ...p, minDmg: e.min } : e.owner && F ? F.prof() : p, i, e.scale, e.type, m.d, e.flat) * (e.hits || 1);
    return dmg;
  };
  const tSp = talents.filter((t) => TALENT_SP[op.name]?.[t.index]).map((t) => TALENT_SP[op.name][t.index](t.bb));
  const bombT = op.name === '위셔델' ? talentBBs.find((b) => b['attack@bomb_atk_scale']) : null;
  const tAdd = talents.filter((t) => TALENT_ADD[op.name]?.[t.index]).map((t) => TALENT_ADD[op.name][t.index](t.bb));
  const tExtra = TALENT_EXTRA[op.name]
    ? talents.filter((t) => t.bb.atk_scale > 0 && t.bb.atk_scale < 1).map((t) => ({ ...TALENT_EXTRA[op.name](t.bb.atk_scale), alt: t.bb.atk_scale_2 || 0, r: t.bb.range_radius })) : [];
  const hasFunnel = R.fMax != null;
  let fStack = 0, fLast = -1;

  // 살아 있는 허수아비 중 이번 공격이 맞히는 대상 (번호가 앞선 허수아비 우선)
  const splashAround = (first, alive) => {
    const m = env.dummies[first];
    return [first, ...env.dummies.map((d, i) => i).filter((i) => i !== first && alive[i] && Math.hypot(env.dummies[i].x - m.x, env.dummies[i].y - m.y) <= splashR + 1e-9)];
  };
  const pickTargets = (p, alive, how = p.mode === 'n' ? p.maxTarget : p.mode) => {
    // { rows: n }: 배치 방향 앞쪽으로 좌우 n줄 안의 적 전부
    if (how && typeof how === 'object') return [...env.dummies.keys()].filter((i) => alive[i] && geo[i].col > 0 && Math.abs(geo[i].row) <= how.rows);
    const cand = p.reach.filter((i) => alive[i]);
    if (!cand.length || how === 'all') return cand;
    if (how === 'splash') return splashAround(cand[0], alive);
    return cand.slice(0, Math.max(1, how || 1));
  };
  // 스킬 중 주기 피해 한 번(tick)의 대미지. stack: 같은 대상을 계속 맞혀 쌓인 횟수
  const dotDamage = (p, d, i, stack) => sideHit(d.owner && F ? F.prof() : p, i, d.scale + (d.ramp ? d.ramp.delta * Math.min(stack, d.ramp.max) : 0), d.type, 1, d.flat) * (d.hits || 1);
  const preview = (p) => {
    const all = env.dummies.map(() => true);
    const t = pickTargets(p, all);
    const fMax = hasFunnel ? R.fMax * (p.S.fMaxMul || 1) : 0; // 미리보기는 부유포가 최대로 쌓인 상태
    let perSec = p.S.noAttack ? 0 : t.reduce((s, i, k) => s + attackDamage(p, i, k, t.length, fMax), 0) / p.intervalSec;
    for (const d of p.S.dot || []) perSec += pickTargets(p, all, d.targets).reduce((s, i) => s + dotDamage(p, d, i, d.ramp?.max || 0), 0) / d.interval;
    return { targets: t.length, hit: t.length && !p.S.noAttack && !p.S.noMain ? hitDamage(p, env.dummies[t[0]], env, p.dmgType, mods(t[0], 0, t.length, p.S)) : 0, dps: perSec };
  };
  Object.assign(off, preview(off));
  if (idleOff && !passive) { off.hit = 0; off.dps = 0; }
  if (on !== off) Object.assign(on, preview(on));
  if (abjurer && on !== off && !['instant', 'burst'].includes(cur.kind)) { on.hit = 0; on.dps = 0; }

  const u = {
    base, off, on, kind: cur.kind, passive, dmgOff, dmgOn: on.dmgType, talents, trait: T,
    relicN: RX.n + (env.relicFx || []).filter((e) => /^(e[A-Z]|fragile|distDmg)/.test(e.t)).length, unknown: sl ? sl.unknown : [], fx: fx0 || TB?.note ? { note: [TB?.note, fx0?.note].filter(Boolean).join(' · '), na: fx0?.na || '', type: fx0?.type || '' } : null,
    total: 0, onDamage: 0, onFrames: 0, casts: 0, castAt: [], ends: 0, firstCast: null, idleFrames: 0,
    perDummy: env.dummies.map(() => 0), cum: null, eleDamage: 0, eleBuild: 0, eleBursts: 0, eleType: EL?.type || null,
  };
  const spCost = sl ? sl.sp * RX.spCost : 0;
  let sp = sl ? Math.min(spCost, sl.init + RX.spInit) : 0;
  let lastCast = -1, firstEndDone = false;
  // 시간 한정 소장품 버프가 켜진 상태의 공격 프로필 (조합별로 한 번만 만든다)
  const variants = new Map();
  const withWindows = (p0, f) => {
    let mask = 0;
    RX.win.forEach((w, j) => {
      const on = w.win.on === 'deploy' ? f < w.win.dur * FPS : lastCast >= 0 && f - lastCast < w.win.dur * FPS && (!w.win.ammo || cur.kind === 'ammo');
      if (on) mask |= 1 << j;
    });
    const st = stackBB ? Math.max(0, Math.min(stacks, stackBB.max_stack_cnt) - 1) : 0;
    if (!mask && !st) return p0;
    const key = `${p0 === off ? 'off' : p0 === lateP ? 'late' : `on${usedSecond ? 2 : 1}`}|${mask}|${st}`;
    if (!variants.has(key)) {
      const extra = st ? { atk: stackBB.atk * st } : {};
      if (st && stackBB.attack_speed) extra.attack_speed = stackBB.attack_speed * st;
      RX.win.forEach((w, j) => { if (mask & (1 << j)) { const k = w.t === 'aspd' ? 'attack_speed' : 'atk'; extra[k] = (extra[k] || 0) + w.v; } });
      variants.set(key, p0 === off ? mkOff(extra) : mkOn(p0 === lateP ? lateFx : cur.fx, extra));
    }
    return variants.get(key);
  };
  let active = false, remain = 0, ammo = 0, pending = false, cd = 0, delayLeft = 0, gone = false, usedSecond = false;
  // late: 스킬 지속 시간의 절반이 지나면 바뀌는 상태 (위셔델 2스킬의 과부하)
  let lateFx = null, lateP = null, lateAt = -1;
  const tDot = TALENT_DOT[op.name]?.(ctx.t) || null;
  const spAtkT = TALENT_SP_ATK[op.name]?.(ctx.t) || 0;
  const tOn = (i) => talents.some((t) => t.index === i);
  const tMark = tOn(0) && TALENT_MARK[op.name]?.(ctx.t, cfg.skill) || null;
  const tDep = tOn(0) && TALENT_DEPLOY[op.name]?.(ctx.t) || null;
  const onNow = () => (lateP && active && remain <= lateAt ? lateP : cur.on);
  let dotT = [], dotStack = [], A = null, D = null, stacks = EL?.stack ? 1 : 0, curF = 0, ticks = [];
  // ── 원소 ──
  const eleSeen = new Set();
  const eleHit = (i, raw, skill) => {
    if (!D) return;
    const dmg = D(i, raw * (1 - (env.dummies[i].eleRes || 0) / 100) * (env.dummies[i]._takeAll ?? 1), true);
    u.total += dmg; u.perDummy[i] += dmg; u.eleDamage += dmg;
    if (skill) u.onDamage += dmg;
    sawArts = false;
  };
  const inj = (i, amt) => { if (EL.type && D) D.ele(i, EL.type, amt * (EL.own && (!EL.own.blocked || blocked(i)) ? EL.own.v : 1), u); };
  const reachNow = () => (active ? cur.on : off).reach;
  if (EL?.amp > 1) u.eleAmp = (i, type) => (!gone && type === EL.type && reachNow().includes(i) ? (active && EL.ampOn) || EL.amp : 1);
  if (EL?.recover?.v > 0) u.eleRecover = (i, type) => (!gone && active && type === EL.type && cur.on.reach.includes(i) ? EL.recover.v : 0);
  if (EL?.wall) u.onAllyHit = (i, who, arts) => { if (!gone && active && arts) inj(i, EL.wall.atk * cur.on.atk); };
  if (EL?.allyHit) u.onAllyHit = (i, who) => { if (!gone && active && who !== u && who === D.topAlly(u)) inj(i, EL.allyHit.atk * cur.on.atk); };
  if (EL?.allyPhys) u.onAllyHit = (i, who, arts) => { if (!gone && active && !arts && who !== u && cur.on.reach.includes(i)) inj(i, EL.allyPhys.atk * cur.on.atk); };
  if (EL?.burstDef > 0) u.eleBurstDef = (i, type) => (!gone && active && type === EL.type ? EL.burstDef : 0);
  const trails = [];
  let s3n = 0;
  if (EL?.palsy) {
    u.palsyKeep = EL.palsy.keep; u.palsyStart = EL.palsy.start;
    u.onPalsy = (i, w) => { if (!gone) eleHit(i, EL.palsy.atk * u.prof().atk * w, active); };
    const s3 = EL.palsy.s3;
    if (s3) u.onCast = (who) => {
      if (gone || !A || !(active || who === u)) return;
      if (who === u) s3n = 0;
      if (s3n >= s3.max) return;
      s3n++;
      for (const i of cur.on.reach) {
        if (!A[i]) continue;
        const over = D.palsy(i, s3.per, s3.cap);
        if (!(over > 0)) continue;
        eleHit(i, over * s3.over * cur.on.atk, true); // 최대치를 넘긴 중첩마다 원소 대미지가 대상과 다른 적 사이를 튕긴다
        const j = s3.chain > 0 ? cur.on.reach.find((x) => x !== i && A[x]) : null;
        if (j != null) eleHit(j, over * s3.over * cur.on.atk, true);
      }
    };
  }
  if (EL?.palsyHit) u.onPalsied = (i) => { if (!gone && D && reachNow().includes(i)) eleHit(i, EL.palsyHit.atk * u.prof().atk, active); };
  const eleOk = (e, on) => (e.on == null || e.on === on) && (e.until == null || curF < e.until * FPS);
  const vsMul = (p) => 1 + (EL?.vs?.atk || 0) * base.atk / p.atk;
  u.eleHit = eleHit;
  u.onEle = (i, type) => {
    if (!EL || EL.type !== type || gone) return;
    if (EL.stack && (!EL.stack.reach || reachNow().includes(i))) stacks++;
    if (EL.onBurst && (EL.onBurst.where === 'any' || off.reach.includes(i))) eleHit(i, EL.onBurst.atk * u.prof().atk, false);
    // trail: 폭발한 적이 남기는 장판의 주기 피해 (제자리의 적이 계속 밟는 것으로 본다)
    if (EL.trail) trails.push({ i, until: curF + Math.round(EL.trail.dur * FPS), every: Math.max(1, Math.round(EL.trail.interval * FPS)), t: 0 });
    // strike: 폭발이 일어날 때마다 탄약 1발을 써서 그 적과 맞닿은 칸에 물리 + 원소 대미지
    if (EL.strike && active && cur.kind === 'ammo' && ammo > 0) {
      const c = env.dummies[i];
      for (const x of env.dummies.keys()) {
        if (!A[x] || Math.abs(env.dummies[x].x - c.x) + Math.abs(env.dummies[x].y - c.y) > 1) continue;
        hit(x, sideHit(cur.on, x, EL.strike.scale, 'phys') * EL.strike.n, true);
        eleHit(x, EL.strike.ele * cur.on.atk * EL.strike.n, true);
      }
      if (--ammo <= 0) end();
    }
  };
  const hit = (i, raw, skill) => {
    const arts = sawArts; sawArts = false;
    const dmg = D(i, raw);
    u.total += dmg; u.perDummy[i] += dmg;
    if (skill) u.onDamage += dmg;
    if (!(dmg > 0)) return;
    if (EL?.all && (!EL.all.arts || arts)) inj(i, EL.all.dmg * dmg);
    if (D.hooks) D.onHit(i, u, arts);
  };
  const burst = (at) => {
    for (const b of cur.fx?.burst || []) {
      if ((b.at || 'start') !== at) continue;
      let p = b.owner && F ? F.prof() : b.plain ? off : cur.on;
      if (b.owner && cfg.trapRes) p = { ...p, resIgnore: (p.resIgnore || 0) + cfg.trapRes };
      for (const i of pickTargets(cur.on, A, b.targets)) {
        if (EL && b.eleConvert && D.bursting(i, EL.type)) { eleHit(i, p.rawNoSkill * b.scale * (b.hits || 1), true); continue; }
        // series: 타마다 배율·저항 감소가 달라지는 연속 피해 / talentAdd: 재능의 추가 타격이 스킬 타격에도 붙는 경우의 배율
        let dmg = (b.series ? b.series.reduce((s, x) => s + sideHit({ ...p, eRes: x.eRes || 0 }, i, x.scale, b.type), 0) : sideHit(p, i, b.scale, b.type) * (b.capBySp ? Math.min(b.hits, spCost || b.hits) : b.hits || 1)) * (b.owner ? cfg.trapMul || 1 : 1); // capBySp: 지속 피해가 다음 발동에 덮이면 재사용 주기까지만
        if (b.talentAdd) for (const t of tAdd) dmg += sideHit(p, i, (t.scale || 0) * b.talentAdd, t.type) * (b.hits || 1);
        if (b.heavy && (env.dummies[i].mass ?? 1) >= b.heavy.min) dmg += sideHit(p, i, b.heavy.scale, b.type) * (b.hits || 1); // heavy: 무게가 min 이상인 적이 추가로 받는 피해
        hit(i, dmg, true);
        if (b.zone) { zoneDef = b.zone.defIgnore; zoneUntil[i] = (env.clock?.f ?? 0) + (cur.fx.useAttack ? cur.on.interval : 0) + Math.round(b.zone.dur * FPS); } // 투척이 다음 공격 차례에 나가므로 구역도 그때부터 센다
        if (EL && b.ele) inj(i, (b.ele.atk || 0) * p.atk * (b.hits || 1) + (b.ele.dmg || 0) * dmg);
      }
    }
  };
  const end = () => {
    burst('end');
    active = false; u.ends++;
    sp += RX.spEnd + (firstEndDone ? 0 : RX.spFirstEnd); firstEndDone = true;
    if (cur.fx?.retreat) gone = true;
    if (cur.kind === 'deploy') cur = { fx: null, kind: 'none', on: off };
    else if (cur.fx?.second && !usedSecond) {
      // 두 번째 발동부터 달라지는 스킬
      usedSecond = true;
      const fx = { ...cur.fx, ...cur.fx.second, second: null };
      cur = { fx, kind: kindOf(fx), on: mkOn(fx) };
    }
  };
  const cast = (f) => {
    u.casts++; lastCast = f; u.castAt.push(f / FPS);
    D?.cast?.(u);
    if (u.firstCast === null) u.firstCast = f / FPS;
    const { fx, kind } = cur;
    if (kind === 'instant') { pending = true; return; }
    if (kind === 'burst') { burst('start'); if (fx?.useAttack) cd = Math.max(0, cd) + cur.on.interval; return; } // useAttack: 투척이 일반 공격 1회를 대신한다
    active = true;
    const dur = fx?.durTaken ? fx.durTaken / Math.max(0.01, env.hitsTaken ?? 1) : fx?.dur ?? sl.dur; // durTaken: 피격 횟수로 끝나는 스킬
    remain = (kind === 'timed' || kind === 'deploy') && dur >= 0 ? Math.round(dur * FPS) : Infinity;
    ammo = kind === 'ammo' ? ammoOf(fx) + Math.round(ammoOf(fx) * RX.ammoAdd) : 0;
    delayLeft = Math.round((fx?.delay || 0) * FPS);
    if (fx?.durHits && kind === 'deploy') remain = Math.round(fx.durHits * cur.on.intervalSec * FPS); // durHits: 공격 횟수로 끝나는 배치형 버프
    if (fx?.late && Number.isFinite(remain)) { lateFx ??= { ...fx, ...fx.late, late: null }; lateP ??= mkOn(lateFx); lateAt = Math.round(remain / 2); } else lateAt = -1;
    dotT = (fx?.dot || []).map((d) => Math.round((d.taken ? FPS / Math.max(0.01, env.hitsTaken ?? 1) : d.interval * FPS)));
    dotStack = dotT.map(() => 0);
    burst('start');
    if (remain === 0) end();
  };

  let seen = 0;
  u.prof = () => withWindows(active || pending ? onNow() : off, curF);
  u.addStack = () => { stacks++; };
  u.isActive = () => active;
  u.step = (f, alive, deal) => {
    if (gone) return;
    A = alive; liveRef = alive; D = deal; isMarked = deal.marked; curF = f;
    if (F && TB?.trap) {
      // 함정: 시작할 때 한 번, 그 뒤로는 주인이 스킬로 함정을 얻을 때마다 놓인 함정이 차례로 다시 발동한다
      const fire = () => {
        if (cur.kind !== 'burst' || cfg.trapOff) return;
        cast(f);
        F.addStack();
        const mk = cur.fx?.mark, tk = cur.fx?.tick;
        if (mk) for (const i of pickTargets(cur.on, alive, mk.targets)) deal.mark(i, mk);
        if (tk) for (const i of pickTargets(cur.on, alive, tk.targets)) ticks.push({ i, left: tk.n, t: FPS });
      };
      // 발동 뒤 초마다 들어가는 지속 대미지
      for (const k of ticks) {
        if (--k.t > 0 || !alive[k.i]) continue;
        k.t = FPS; k.left--;
        const tk = cur.fx.tick, p0 = F.prof();
        hit(k.i, sideHit(cfg.trapRes ? { ...p0, resIgnore: (p0.resIgnore || 0) + cfg.trapRes } : p0, k.i, tk.scale, tk.type) * (cfg.trapMul || 1), true);
      }
      if (ticks.length) ticks = ticks.filter((k) => k.left > 0 && alive[k.i]);
      if (f === 0) fire();
      const gain = Math.max(1, cur.fx?.gain || 1), N = Math.max(1, cfg.trapN || 1);
      for (const got = cur.fx?.onEnd ? F.ends : F.casts; seen < got; seen++) {
        for (let j = 0; j < gain; j++) if ((seen * gain + j) % N === (cfg.trapK || 0)) fire();
      }
    } else if (F) {
      // 소환물: 주인이 스킬을 쓸 때 함께 켜지고, 따로 정한 지속 시간이 없으면 주인의 스킬과 함께 끝난다
      if (F.casts > seen) { seen = F.casts; if (cur.kind !== 'none' && !active && !pending) cast(f); }
      if (active && cur.fx?.dur == null && cur.kind !== 'deploy' && !['instant', 'burst'].includes(F.kind) && !F.isActive()) end();
    } else if (cur.kind === 'deploy') { if (f === 0) cast(f); }
    else if (cur.kind !== 'none' && !active && !pending) {
      if (sk.spType === 'INCREASE_WITH_TIME') sp += Math.max(0, (1 + RX.spRec) * RX.spRecMul) / FPS;
      else {
        if (sk.spType === 'INCREASE_WHEN_TAKEN_DAMAGE') sp += (env.hitsTaken ?? 1) / FPS;
        for (const e of RX.spTick) if (f > 0 && f % Math.max(1, Math.round(e.interval * FPS)) === 0) sp += e.v;
      }
      sp += RX.spTaken * (env.hitsTaken ?? 1) / FPS;
      for (const e of tSp) if (e.types.includes(sk.spType) && f > 0 && f % Math.max(1, Math.round(e.interval * FPS)) === 0) sp += e.v;
      if (sp >= spCost - 1e-9) {
        // 즉발 피해 스킬은 맞힐 대상이 있을 때까지 SP 를 쥐고 기다린다
        if (cur.kind === 'burst' && cur.fx?.burst && !cur.on.reach.some((i) => alive[i])) sp = spCost;
        // hold: 원소 폭발 중이 아닌 적만 노리는 스킬 — 범위 안 적이 모두 폭발 중이면 쏘지 않고 충전(최대 hold 회)을 모은다
        else if (cur.fx?.hold && D?.bursting && cur.on.reach.some((i) => alive[i]) && cur.on.reach.every((i) => !alive[i] || D.bursting(i, EL?.type))) sp = Math.min(sp, spCost * cur.fx.hold);
        else if (cur.fx?.hold) { sp -= spCost; cast(f); }
        else { sp = 0; cast(f); }
      }
    }
    if (active) {
      (cur.fx?.dot || []).forEach((d, j) => {
        if (--dotT[j] > 0) return;
        dotT[j] = Math.round((d.taken ? FPS / Math.max(0.01, env.hitsTaken ?? 1) : (d.lateInterval && lateAt >= 0 && remain <= lateAt ? d.lateInterval : d.interval) * FPS));
        for (const i of pickTargets(cur.on, alive, d.targets)) {
          const vb = EL?.vsBurst && deal.bursting(i) ? EL.vsBurst : 1;
          if (EL && d.eleConvert && deal.bursting(i, EL.type)) { eleHit(i, cur.on.rawNoSkill * d.scale * cur.on.dmgScale, true); continue; } // 폭발 상태인 대상에게는 원소 대미지로 바뀐다
          const dmg = dotDamage(cur.on, d, i, dotStack[j]) * vb;
          if (EL && d.eleBonus && deal.bursting(i, EL.type)) eleHit(i, d.eleBonus * cur.on.atk * vb, true);
          hit(i, dmg, true);
          if (EL && d.ele) inj(i, (d.ele.atk || 0) * cur.on.atk + (d.ele.dmg || 0) * dmg + (d.ele.flat || 0));
        }
        dotStack[j]++;
      });
    }
    if (cd <= 0) {
      const skillHit = active || pending;
      const p = withWindows(skillHit ? onNow() : off, f);
      const resting = skillHit ? p.S.noAttack || delayLeft > 0 || (abjurer && active) : idleOff && !passive;
      const targets = resting ? [] : pickTargets(p, alive);
      if (targets.length) {
        // resDown: 스킬 공격이 맞은 대상의 마법 저항을 일정 시간 깎는다 (그 공격 자체에도 적용, 다른 오퍼도 혜택)
        if (skillHit && p.S.resDown) for (const i of targets) { const d = env.dummies[i]; if (!(d._resDnUntil > f && d._resDnPct > p.S.resDown.pct)) { d._resDnPct = p.S.resDown.pct; d._resDnUntil = f + Math.round(p.S.resDown.dur * FPS); } }
        if (skillHit && p.S.markHit) for (const i of targets) deal.mark(i, p.S.markHit); // markHit: 스킬 공격이 맞은 대상에게 거는 방어력 감소·취약 (아군 전체가 혜택)
        let funnel = 0;
        if (hasFunnel) {
          if (targets[0] !== fLast) { fStack = 0; fLast = targets[0]; }
          funnel = Math.min(R.fMax * (p.S.fMaxMul || 1), (R.fInit || 0) + (R.fDelta || 0) * fStack++);
        }
        for (const [k, i] of targets.entries()) {
          let dmg = attackDamage(p, i, k, targets.length, funnel);
          if (!EL) { hit(i, dmg, skillHit); continue; }
          const bursting = !!EL.type && deal.bursting(i, EL.type);
          let vm = bursting ? vsMul(p) : 1;
          if (EL.vsBurst && deal.bursting(i)) vm *= EL.vsBurst;
          if (EL.vsPalsy && deal.palsied(i)) vm *= EL.vsPalsy;
          const fresh = EL.fresh && skillHit && k === 0 && !deal.bursting(i) && deal.gauge(i, EL.type) === 0;
          if (EL.bind && skillHit && k === 0) deal.eleMul(i, EL.type, EL.bind.mul, EL.bind.dur);
          if (bursting && EL.convert && skillHit) { dmg = 0; eleHit(i, p.raw * p.times * vm, true); } // 공격 자체가 원소 대미지로 바뀐다
          else { dmg *= vm; hit(i, dmg, skillHit); }
          if (bursting) for (const e of EL.bonus || []) if (eleOk(e, skillHit)) eleHit(i, e.atk * p.atk * vm, skillHit);
          if (EL.cdCut > 0 && p.dmgType === 'phys') deal.eleCut(i, EL.type, EL.cdCut);
          if (EL.once?.atk > 0 && !eleSeen.has(i)) { eleSeen.add(i); inj(i, EL.once.atk * p.atk); }
          for (const e of EL.hit || []) if (eleOk(e, skillHit) && (!e.first || k === 0)) inj(i, ((e.atk || 0) * p.atk + (e.dmg || 0) * dmg + (e.flat || 0)) * (e.elite && p.reach.some((x) => env.dummies[x].ele === 2000) ? e.elite : 1));
          if (fresh) { hit(i, sideHit(p, i, EL.fresh.scale, 'arts'), true); inj(i, EL.fresh.atk * p.atk); }
          if (EL.poison?.flat > 0) { // 중독: 공격 간격 동안 유지된다고 본다 (지속 시간보다 길면 지속 시간만큼)
            const pz = EL.poison, amt = (env.dummies[i].ranged && pz.ranged > 0 ? pz.ranged : pz.flat) * Math.min(p.intervalSec, pz.dur) * Math.min(pz.max || 1, Math.max(1, Math.ceil(pz.dur / p.intervalSec)));
            if (bursting && EL.poison.mul > 0) eleHit(i, amt * EL.poison.mul, skillHit); else hit(i, sideHit(p, i, 0, 'arts', 1, amt), skillHit);
          }
          if (k === 0 && EL.near) for (const x of env.dummies.keys()) if (x !== i && alive[x] && Math.hypot(env.dummies[x].x - env.dummies[i].x, env.dummies[x].y - env.dummies[i].y) <= EL.near.r + 1e-9) inj(x, EL.near.atk * p.atk);
          if (k === 0 && EL.other) {
            const j = p.reach.find((x) => x !== i && alive[x]);
            if (j != null) {
              hit(j, EL.other.prob * sideHit(p, j, EL.other.scale, 'arts'), skillHit);
              if (EL.other.ele > 0 && deal.bursting(j, EL.type)) eleHit(j, EL.other.prob * EL.other.ele * p.atk, skillHit);
            }
          }
        }
        cd = p.interval;
        // splashOthers: 맞은 대상 주변의 다른 적에게 들어가는 범위 피해
        if (p.S.splashOthers) for (const x of env.dummies.keys()) if (alive[x] && !targets.includes(x) && targets.some((i) => Math.hypot(env.dummies[x].x - env.dummies[i].x, env.dummies[x].y - env.dummies[i].y) <= splashR + 1e-9)) hit(x, sideHit(p, x, p.S.splashOthers.scale, p.S.splashOthers.type), skillHit);
        if (pending) pending = false;
        else if (!active && cur.kind !== 'none' && cur.kind !== 'deploy') sp += (sk.spType === 'INCREASE_WHEN_ATTACK' ? cur.fx?.spHits || 1 : 0) + RX.spAttack + spAtkT + RX.spHit * targets.length;
        if (active && cur.kind === 'ammo' && !p.S.ammoOnBurst && (ammo -= p.S.ammoPer || 1) <= 0) end();
      } else if (!resting) u.idleFrames++;
    }
    cd--;
    if (EL && f > 0 && f % FPS === 0) {
      const p = withWindows(active ? onNow() : off, f);
      for (const e of EL.aura || []) {
        if (!eleOk(e, active)) continue;
        for (const i of e.where === 'blocked' ? [...env.dummies.keys()].filter(blocked) : p.reach) if (alive[i]) inj(i, ((e.atk || 0) * p.atk + (e.flat || 0)) * (e.taken ? env.hitsTaken ?? 1 : 1));
      }
      for (const e of EL.perSec || []) for (const i of p.reach) if (alive[i] && deal.bursting(i, EL.type)) eleHit(i, e.atk * p.atk, active);
    }
    // 재능의 주기 피해 (레이즈 얼터의 번개: 초당 확률 × 배율의 기대값)
    if (tDot && f > 0 && f % FPS === 0) {
      const p = withWindows(active ? onNow() : off, f);
      for (const i of p.reach) if (alive[i]) hit(i, sideHit(p, i, tDot.scale * (active ? tDot.onMul : 1), tDot.type), active);
    }
    // 소장품의 주기 피해: 범위 안 전원 / 저지 중인 적
    if (RX.rangeDot.length + RX.blockDot.length) {
      for (const e of RX.rangeDot) if (f > 0 && f % FPS === 0) for (const i of off.reach) if (alive[i]) hit(i, sideHit(off, i, e.v, e.dtype), false);
      for (const e of RX.blockDot) if (f > 0 && f % Math.max(1, Math.round((e.interval || 1) * FPS)) === 0) for (const i of env.dummies.keys()) if (alive[i] && blocked(i)) hit(i, sideHit(off, i, e.v, e.dtype, 1, e.stat === 'def' ? base.def * e.v : undefined), false);
    }
    // 재능: 범위 안 적에게 거는 취약 / 배치 직후 1회 피해 / 폭발이 남긴 장판
    if (tMark && f % FPS === 0) for (const i of reachNow()) if (alive[i]) deal.mark(i, { v: tMark.v * (active ? tMark.onMul || 1 : 1), dur: 1.04 });
    if (tDep && f === 0) {
      const near = [...env.dummies.keys()].filter((i) => alive[i] && geo[i].euc <= 2.9).sort((a, b) => geo[a].euc - geo[b].euc)[0];
      if (near != null) for (const [sc, n] of tDep.hits) hit(near, sideHit(off, near, sc, tDep.type) * n, false);
    }
    for (const t of trails) if (f < t.until && alive[t.i] && ++t.t % t.every === 0) hit(t.i, sideHit(u.prof(), t.i, EL.trail.scale, 'arts'), active);
    if (delayLeft > 0) delayLeft--;
    if (active) {
      u.onFrames++;
      if (remain !== Infinity && --remain <= 0) end();
    }
  };
  return u;
}

/**
 * 시뮬레이션 본체 — 맵 위의 모든 오퍼레이터가 같은 허수아비들을 함께 공격한다.
 * list: [{ op, cfg }]
 *   cfg: { elite, level, pot, trust, skill, skillLv, mod, modLv, dmg, dmgOn, talentsOff, splash, buff, pos:{x,y,dir} }
 * env: { dummies:[{x,y,def,res,hp}], duration, defDown, defDownPct, resDown, fragile, hitsTaken }
 *   hp 가 0 이면 죽지 않는 허수아비
 */
// 원소 폭발 효과 (게임 용어 사전의 '아군' 판). 소각: 7000 + 10초간 마법 저항 -20 / 신경: 6000 (쿨타임 10초) / 쇠약: 15초간 초당 800
// 침식: 5000 + 방어력 120 영구 감소(중첩), 쿨타임 8초 / 광란: 15초간 초당 (160 + 130×초) 원소 대미지 (합계 18000)
export const ELE_BURST = { fire: { dmg: 7000, dur: 10 }, nerve: { dmg: 6000, dur: 10 }, dark: { tick: 800, dur: 15 }, water: { dmg: 5000, dur: 8, def: 120 }, rage: { ramp: [160, 130], dur: 15 } };
export const ELE_NAME = { fire: '소각', nerve: '신경', dark: '쇠약', water: '침식', rage: '광란' };
export function simulateAll(list, env, ranges) {
  // 함정이 거는 시간 한정 효과를 담기 위해 허수아비를 복사해 쓴다
  const clock = { f: 0 };
  env = { ...env, clock, dummies: env.dummies.map((d) => ({ ...d })) };
  const frames = Math.round((env.duration || 60) * FPS);
  const units = [];
  for (const { op, cfg } of list) units.push(createUnit(op, cfg, env, ranges, units));
  units.forEach((u) => { u.cum = new Float64Array(frames + 1); });
  const hpMul = relicEnemy(env).hpMul;
  const hp = env.dummies.map((d) => (d.hp > 0 ? d.hp * hpMul : Infinity));
  const alive = env.dummies.map(() => true);
  const dummies = env.dummies.map(() => ({ taken: 0, killedAt: null }));
  let now = 0;
  // 함정이 거는 효과(취약 등)는 걸려 있는 동안 누가 때리든 적용된다. 전투 조건의 취약과는 큰 쪽만 적용
  const marks = env.dummies.map(() => ({ until: -1, v: 0 }));
  const frag0 = 1 + (env.fragile || 0) / 100;
  const deal = (i, dmg, ele) => {
    if (!ele && now < marks[i].until && 1 + marks[i].v > frag0) dmg *= (1 + marks[i].v) / frag0; // 원소 대미지는 취약의 영향을 받지 않는다
    const real = Math.min(dmg, hp[i]);
    hp[i] -= real; dummies[i].taken += real;
    if (hp[i] <= 0) { alive[i] = false; dummies[i].killedAt = now / FPS; }
    return real;
  };
  // mk: { v: 취약 비율, def: 방어력 감소 비율, dur: 초 }
  deal.mark = (i, mk) => {
    const until = now + Math.round(mk.dur * FPS);
    if (!(now < marks[i].until && marks[i].v > (mk.v || 0))) marks[i] = { until, v: mk.v || 0 }; // 더 큰 취약이 걸려 있으면 그대로 둔다
    if (mk.def) { const d = env.dummies[i]; if (!(d._defUntil > now) || mk.def >= d._defPct) { d._defPct = mk.def; d._defUntil = until; } }
  };
  deal.marked = (i) => now < marks[i].until;
  deal.eleCut = (i, type, sec) => { const s = est[i]; if (now < s.until && s.type === type) { s.until -= Math.round(sec * FPS); if (type === 'fire') env.dummies[i]._fireUntil = s.until; } };
  // 원소 손상: 게이지(일반 1000, 정예·보스 2000)가 차면 폭발하고, 폭발 중에는 손상이 쌓이지 않는다
  const est = env.dummies.map((d) => ({ g: {}, type: null, start: 0, until: -1, src: null, max: d.ele > 0 ? d.ele : 1000 }));
  deal.gauge = (i, type) => est[i].g[type] || 0;
  deal.eleMul = (i, type, v, dur) => { if (v > 0) est[i].mul = { type, v, until: now + dur * FPS }; };
  deal.onHit = (i, u, arts) => { for (const v of units) if (v.onAllyHit) v.onAllyHit(i, u, arts); };
  const tops = new Map();
  deal.topAlly = (self) => { if (!tops.has(self)) tops.set(self, units.filter((v) => v !== self).reduce((a, v) => (!a || v.prof().atk > a.prof().atk ? v : a), null)); return tops.get(self); };
  deal.cast = (u) => { for (const v of units) if (v.onCast) v.onCast(u); };
  // 마비: 적이 공격하려 할 때 중첩 1회를 써서 그 공격을 막는다
  const pal = env.dummies.map(() => 0);
  deal.palsied = (i) => pal[i] > 1e-3;
  deal.palsy = (i, n, cap) => {
    const tot = pal[i] + n, over = cap != null ? Math.max(0, tot - cap) : 0;
    pal[i] = tot - over;
    for (const v of units) if (v.onPalsied) v.onPalsied(i);
    return over;
  };
  deal.bursting = (i, type) => now < est[i].until && (!type || est[i].type === type);
  deal.ele = (i, type, amt, u) => {
    const s = est[i];
    if (!alive[i] || now < s.until || !(amt > 0)) return false;
    let mul = 1; for (const v of units) { const a = v.eleAmp ? v.eleAmp(i, type) : 1; if (a > mul) mul = a; }
    if (s.mul && s.mul.type === type && now < s.mul.until) mul *= s.mul.v;
    amt *= mul;
    s.g[type] = (s.g[type] || 0) + amt; u.eleBuild += amt;
    if (s.g[type] < s.max) return false;
    const B = ELE_BURST[type];
    let rec = 0; for (const v of units) rec += v.eleRecover ? v.eleRecover(i, type) : 0;
    Object.assign(s, { g: {}, type, start: now, until: now + Math.round(B.dur * FPS / (1 + rec)), src: u });
    dummies[i].bursts = (dummies[i].bursts || 0) + 1; u.eleBursts++;
    if (type === 'fire') env.dummies[i]._fireUntil = s.until;
    if (type === 'water') { let ex = 0; for (const v of units) ex += v.eleBurstDef ? v.eleBurstDef(i, type) : 0; env.dummies[i]._waterDef = (env.dummies[i]._waterDef || 0) + B.def + ex; }
    if (B.dmg) u.eleHit(i, B.dmg, u.isActive());
    if (B.phys) u.eleHit(i, Math.max(B.phys - (env.dummies[i].def || 0), B.phys * 0.05), u.isActive());
    for (const v of units) v.onEle?.(i, type);
    return true;
  };
  deal.hooks = units.some((v) => v.onAllyHit);
  const palOn = units.some((v) => v.onPalsy || v.onPalsied), palKeep = Math.max(0, ...units.map((v) => v.palsyKeep || 0));
  const palEvery = Math.max(1, Math.round(FPS / Math.max(0.01, env.hitsTaken ?? 1))); // 허수아비는 '초당 피격 횟수'만큼 공격한다고 본다
  for (let f = 0; f < frames; f++) {
    now = f; clock.f = f;
    // 쇠약 폭발: 15초간 초당 원소 대미지
    est.forEach((s, i) => { if (s.type === 'dark' && alive[i] && f > s.start && f - s.start <= ELE_BURST.dark.dur * FPS && (f - s.start) % FPS === 0) s.src.eleHit(i, ELE_BURST.dark.tick, s.src.isActive()); });
    est.forEach((s, i) => { if (s.type === 'rage' && alive[i] && f > s.start && f - s.start <= ELE_BURST.rage.dur * FPS && (f - s.start) % FPS === 0) s.src.eleHit(i, ELE_BURST.rage.ramp[0] + ELE_BURST.rage.ramp[1] * ((f - s.start) / FPS), s.src.isActive()); });
    for (const u of units) { u.step(f, alive, deal); u.cum[f + 1] = u.total; }
    if (palOn) {
      if (f === 0 && units.some((v) => v.palsyStart)) env.dummies.forEach((d, i) => { if (alive[i]) deal.palsy(i, 1); });
      if (f > 0 && f % palEvery === 0) for (const i of env.dummies.keys()) {
        if (!alive[i] || pal[i] <= 1e-3) continue;
        const w = Math.min(1, pal[i]);
        pal[i] -= w * (1 - palKeep); if (pal[i] <= 1e-3) pal[i] = 0;
        for (const v of units) if (v.onPalsy) v.onPalsy(i, w);
      }
    }
  }
  const dur = frames / FPS;
  for (const u of units) {
    u.dps = u.total / dur;
    u.skillDps = ['none', 'instant', 'burst'].includes(u.kind) ? null : u.onFrames ? u.onDamage / (u.onFrames / FPS) : 0;
    u.skillTotal = u.casts ? u.onDamage / u.casts : 0;
    u.uptime = u.onFrames / frames;
    u.idle = u.idleFrames / frames;
    delete u.step; delete u.prof; delete u.isActive; delete u.eleHit; delete u.onEle;
    for (const k of ['eleAmp', 'eleRecover', 'onAllyHit', 'onPalsy', 'onCast', 'onPalsied', 'palsyKeep', 'palsyStart']) delete u[k];
  }
  return { units, dummies };
}

/** 모든 허수아비의 방어력(또는 마법 저항)을 같은 값으로 바꿔 가며 오퍼별 평균 DPS 를 구한다 */
export function sweep(list, env, ranges, key, values) {
  const out = list.map(() => []);
  for (const v of values) {
    const r = simulateAll(list, { ...env, dummies: env.dummies.map((d) => ({ ...d, [key]: v, hp: 0 })) }, ranges);
    r.units.forEach((u, i) => out[i].push(u.dps));
  }
  return out;
}

// ── 소환물 ───────────────────────────────────────────────────────────────────
/** 지금 고른 스킬에서 쓰는 소환물 (없으면 null) */
export function tokenFor(op, cfg) {
  return (op.tokens || []).find((t) => !t.only || t.only.includes(cfg.skill)) || null;
}
/** 소환물 하나를 시뮬레이션 목록에 넣을 { op, cfg } 로 만든다. follow: 목록에서 주인이 있는 자리 */
export function tokenEntry(op, cfg, tok, inst, follow) {
  const tb = TOKEN_BASE[tok.id] || {};
  const elite = Math.min(cfg.elite, tok.phases.length - 1);
  const mod = moduleOf(op, cfg);
  const k = (cfg.tokens || []).indexOf(inst);
  const trap = {};
  if (tok.trap) {
    Object.assign(trap, { trapK: Math.max(0, k), trapN: Math.max(1, (cfg.tokens || []).length), trapMul: mod && op.modules.find((m) => m.id === cfg.mod)?.type === 'TRP-Y' ? 1.2 : 1 });
    const line = activeTalents(op, cfg).find((t) => t.bb['attack@per_atk_scale'] && !(cfg.talentsOff || []).includes(t.index));
    if (op.name === '왕') {
      // 바둑돌은 다른 바둑돌과 맞닿아야 활성화되고, 같은 직선으로 이어진 다른 바둑돌 하나마다 대미지와 저항 무시가 붙는다
      const at = new Set((cfg.tokens || []).filter((t) => t !== inst).map((t) => `${t.pos.x},${t.pos.y}`));
      const run = (dx, dy) => { let c = 0; for (const sg of [1, -1]) for (let q = 1; at.has(`${inst.pos.x + dx * q * sg},${inst.pos.y + dy * q * sg}`); q++) c++; return c; };
      const row = run(1, 0), col = run(0, 1);
      trap.trapOff = !(row + col);
      if (line) { const st = Math.min(line.bb['attack@max_trigger_cnt'] || 3, Math.max(row, col)); trap.trapMul *= 1 + line.bb['attack@per_atk_scale'] * st; trap.trapRes = (line.bb['attack@per_magic_resist_penetrate_fixed'] || 0) * st; }
    }
  }
  const top = {
    id: tok.id, name: tok.name, rarity: op.rarity, prof: 'TOKEN', sub: 'token', subName: '소환물', pos: tok.pos === 'ALL' ? 'RANGED' : tok.pos,
    trait: tok.desc, dmg: tok.dmg, traitBB: [], phases: tok.phases, trust: { hp: 0, atk: 0, def: 0 }, pots: [], skills: op.skills, talents: [], modules: [], token: tok,
  };
  // 주인 공격력의 일부를 받는 재능 (격려)
  let atkFlat = 0;
  if (tb.inspire) {
    const t = activeTalents(op, cfg).find((v) => v.name === tb.inspire && !(cfg.talentsOff || []).includes(v.index));
    if (t?.bb.atk) atkFlat = baseStats(op, cfg).atk * t.bb.atk;
  }
  return {
    op: top,
    cfg: {
      uid: inst.uid, elite, level: Math.min(cfg.level, tok.phases[elite].max), pot: 1, trust: 0, skill: cfg.skill, skillLv: cfg.skillLv,
      mod: '', modLv: 0, dmg: tok.dmg, dmgOn: '', talentsOff: [], buff: { atkPct: 0, atkFlat, aspd: 0, dmgPct: 0 }, pos: inst.pos, ...(tb.own ? {} : { follow }),
      // 함정: 몇 번째 함정인지, 모두 몇 개인지, 모듈의 "20% 확률로 2배 대미지" 기댓값
      ...trap,
    },
  };
}
