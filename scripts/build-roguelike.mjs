// 통합전략 소장품 데이터를 내려받아 DPS 계산에 쓰는 효과 목록(data/roguelike.json)으로 바꾼다.
//
//   node scripts/build-roguelike.mjs            # 원본이 없으면 내려받고 가공
//   node scripts/build-roguelike.mjs --fresh    # 원본을 다시 내려받는다
//   node scripts/build-roguelike.mjs --report   # 소장품별 변환 결과를 출력 (점검용)
//
// 효과 한 줄의 모양: { t: 종류, v: 값, sel: 대상 조건, ... }
//   sel   { prof: ['CASTER'], sub: ['musha'], build: 'melee' | 'ranged' }  — 없으면 전원
//   per   true 면 중첩 수만큼 곱한다
//   when  'blocked' | 'adjacent' | 'front' | 'block1' | 'block2' | 'block3' | 'blocking' — 배치로 판정
//   win   { on: 'deploy' | 'skill', dur } — 배치 직후 / 스킬 발동 직후 일정 시간만
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data', 'raw', 'roguelike_topic_table.json');
const URL = 'https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/kr/gamedata/excel/roguelike_topic_table.json';
const fresh = process.argv.includes('--fresh');
const report = process.argv.includes('--report');

const arr = (x) => (Array.isArray(x) ? x : x ? Object.values(x) : []);
const round = (v) => Math.round(v * 1e6) / 1e6;

async function loadRaw() {
  let have = true;
  try { await access(RAW); } catch { have = false; }
  if (!have || fresh) {
    await mkdir(dirname(RAW), { recursive: true });
    process.stdout.write('내려받는 중: roguelike_topic_table … ');
    const res = await fetch(URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const text = await res.text();
    await writeFile(RAW, text);
    console.log(`${(text.length / 1e6).toFixed(1)}MB`);
    return JSON.parse(text);
  }
  return JSON.parse(await readFile(RAW, 'utf8'));
}

const PROFS = ['WARRIOR', 'SNIPER', 'TANK', 'MEDIC', 'SUPPORT', 'CASTER', 'SPECIAL', 'PIONEER'];
const BRACKET_PROF = { warrior: 'WARRIOR', sniper: 'SNIPER', tank: 'TANK', medic: 'MEDIC', support: 'SUPPORT', caster: 'CASTER', special: 'SPECIAL', pioneer: 'PIONEER' };

/** 블랙보드의 selector.* → 대상 조건. 소환물·장치 전용이면 null */
function selector(bb) {
  const sel = {};
  const p = String(bb['selector.profession'] ?? bb['selector.profession '] ?? '').toUpperCase().split('|').filter(Boolean);
  if (p.length) {
    const real = p.filter((x) => PROFS.includes(x));
    if (!real.length) return null; // token, trap, none
    if (real.length < PROFS.length) sel.prof = real;
  }
  const s = String(bb['selector.sub_profession'] ?? '').toLowerCase().split('|').filter(Boolean);
  if (s.length) sel.sub = s;
  const b = String(bb['selector.buildable'] ?? '').toLowerCase();
  if (b === 'melee' || b === 'ranged') sel.build = b;
  if (bb['selector.char']) return null; // 특정 유닛(대부분 장치) 전용
  return sel;
}
const num = (v) => (typeof v === 'number' && v !== 0 ? v : null);

/**
 * 버프 하나 → 효과 목록. 반환: { fx: [], stack?, cond?, partial? }
 * type: 버프 종류, key: 블랙보드의 key(전역 버프의 세부 이름), bb: 수치
 */
function mapBuff(type, bb) {
  const out = { fx: [] };
  const sel = selector(bb);
  const key = String(bb.key ?? '').replace(/^rogue_?\d_/, '');
  const push = (e) => { if (e.v == null && e.t !== 'noop') return; out.fx.push({ ...e, ...(sel && Object.keys(sel).length && !e.sel && !e.nosel ? { sel } : {}) }); };
  const stack = (max, label) => { out.stack = { max: Math.max(1, Math.min(999, Math.round(max || 99))), ...(label ? { label } : {}) }; };
  const stat = (extra = {}) => { // 공격력·공격 속도 일반 처리
    push({ t: 'atk', v: num(bb.atk), ...extra });
    push({ t: 'aspd', v: num(bb.attack_speed), ...extra });
  };
  if (sel === null && !/^enemy|global_buff_stack_base_one/.test(type + key)) return out;

  switch (type) {
    case 'char_attribute_mul':
      push({ t: 'atkBase', v: num(bb.atk) });
      if (bb['validator.roguelike_event_type']) out.cond = true;
      return out;
    case 'char_attribute_add':
      push({ t: 'aspd', v: num(bb.attack_speed) });
      push({ t: 'defPen', v: num(bb.def_penetrate) });
      if (bb.condition_key) out.cond = true;
      return out;
    case 'layer_char_attribute_mul':
    case 'char_squad_attribute_mul':
    case 'char_squad_attribute_mul_ex':
    case 'zone_into_buff':
      push({ t: 'atkBase', v: num(bb.atk), per: true });
      if (out.fx.length) stack(99);
      return out;
    case 'layer_char_attribute_add':
    case 'char_squad_attribute_add':
      push({ t: 'aspd', v: num(bb.attack_speed), per: true });
      if (out.fx.length) stack(99);
      return out;
    case 'char_random_target_attribute':
    case 'char_specific_target_attribute_cost':
      push({ t: 'atkBase', v: num(bb['multiplier@atk']) });
      if (out.fx.length) out.cond = true;
      return out;
    case 'layer_char_random_target_attribute':
      push({ t: 'atkBase', v: num(bb['multiplier@atk']), per: true });
      if (out.fx.length) { out.cond = true; stack(99); }
      return out;
    case 'char_skill_cost_mul':
      push({ t: 'spCost', v: num(bb.scale) });
      return out;
    case 'global_buff_stack_base_one': {
      const m = key.match(/^enemy_damage_scale\[(\w+)\]/);
      if (m && bb.damage_scale) out.fx.push({ t: 'fragile', v: bb.damage_scale, dtype: { phy: 'phys', magic: 'arts', pure: 'true' }[m[1]] || m[1] });
      else out.partial = true;
      return out;
    }
    case 'global_buff_stack':
      if (/^modify_sp\[/.test(key)) push({ t: 'spInit', v: num(bb.sp) });
      else if (/^modify_sp_recover\[normal\]/.test(key)) push({ t: 'spRec', v: num(bb.sp_recovery_per_sec) });
      else out.partial = true;
      return out;
    case 'enemy_attribute_mul':
    case 'enemy_attribute_add':
      return out; // 특정 적 전용, 상태 이상 시간
  }
  if (!['global_buff_normal', 'char_ability_new', 'char_ability_new_at_root', 'global_buff_layer', 'global_buff_with_condition'].includes(type)) return out;

  // ── 이름으로 구분되는 전역 버프 ──
  const bracket = (key.match(/\[(\w+)\]/) || [])[1];
  const bprof = BRACKET_PROF[bracket];
  const K = (re) => re.test(key);

  // 적에게 걸리는 효과
  if (K(/^enemy_def_down$/)) { if (type === 'global_buff_normal') out.fx.push({ t: 'eDefPct', v: bb.def >= 1 ? bb.def - 1 : bb.def }); return out; }
  if (K(/^enemy_max_hp_down$/)) { if (type === 'global_buff_normal') out.fx.push({ t: 'eHpPct', v: bb.max_hp >= 1 ? bb.max_hp - 1 : bb.max_hp }); return out; }
  if (K(/^enemy_hp_savage$/)) { out.fx.push({ t: 'eHpPct', v: bb.max_hp - 1 }); out.cond = true; return out; }
  if (K(/^enemy_damage_resistance\[inf\]$/)) { out.fx.push({ t: 'fragile', v: 1 - bb.damage_resistance, dtype: 'phys' }, { t: 'fragile', v: 1 - bb.damage_resistance, dtype: 'arts' }); return out; }
  if (K(/^(enemy_weak\[|enemy_weak\[levitateUnbalanceMassLossEnter\])/)) { out.fx.push({ t: 'fragile', v: bb.damage_scale, dtype: 'all' }); out.cond = true; return out; }
  if (K(/^attri_down\[unbalance\]$/)) { out.fx.push({ t: 'eDefPct', v: bb.def }, { t: 'eResPct', v: bb.magic_resistance }); out.cond = true; return out; }
  if (K(/^defdown\[support\]$/)) { out.fx.push({ t: 'eDefPct', v: bb.def }, { t: 'eResPct', v: bb.magic_resistance }); out.cond = true; return out; }
  if (K(/^damage_scale_by_distance$/)) { out.fx.push({ t: 'distDmg', v: bb.damage_scale, min: bb.min_dist, max: bb.max_dist, far: true }); return out; }
  if (K(/^enemy_damage_scale_by_distance$/)) { out.fx.push({ t: 'distDmg', v: bb.damage_scale, min: bb.min_dist, max: bb.max_dist, far: false }); return out; }
  if (K(/^enemy_def_up\[down_when_take_dmg\]$/)) { out.partial = true; return out; }
  if (K(/^(enemy_|periodic_damage|stun_on|damage_on_reach|inherit_|dyswrd|blackfog|spawn_|char_first_summon)/)) return out;

  // SP
  if (K(/^modify_sp\[attack_or_damage\]$/)) { push({ t: 'spTick', v: num(bb.sp), interval: bb.interval }); return out; }
  if (K(/^modify_sp\[(take_damage|tank)\]$/)) { out.fx.push({ t: 'spTaken', v: bb.sp, ...(bprof ? { sel: { prof: [bprof] } } : sel && Object.keys(sel).length ? { sel } : {}) }); return out; }
  if (K(/^modify_sp\[take_ep_damage\]$/)) return out;
  if (K(/^modify_sp\[\w+\]$/) && bprof) { out.fx.push({ t: 'spAttack', v: bb.sp, sel: { prof: [bprof] } }); return out; }
  if (K(/^modify_sp_recover\[final_scale\]$/)) { push({ t: 'spRecMul', v: 1 + bb.sp_recovery_per_sec }); return out; }
  if (K(/^modify_sp_recover\[\w+\]$/)) { out.fx.push({ t: 'spRec', v: bb.sp_recovery_per_sec, ...(bprof ? { sel: { prof: [bprof] } } : {}) }); return out; }
  if (K(/^(hit_to_add_sp|caster_hand\[pair\]$)/) && bb.sp) { push({ t: 'spHit', v: bb.sp }); return out; }
  if (K(/^hit_to_add_sp\[tag\]$/)) { push({ t: 'spHit', v: bb.sp }); out.cond = true; return out; }
  if (K(/^sp_skill_end$/)) { push({ t: 'spEnd', v: bb.sp }); return out; }
  if (K(/^charge_sp_when_first_skill_end$/)) { push({ t: 'spFirstEnd', v: bb.sp }); return out; }
  if (K(/^sp_recovery_up\[stack\]$/)) { push({ t: 'spRec', v: bb.sp_recovery_per_sec, per: true }); stack(bb.max_stack_cnt, '스킬 사용 횟수'); return out; }
  if (K(/^hp_ratio_to_attr_add\[sp_recover\]$/)) { push({ t: 'spRec', v: Math.max(bb.min_sp_recovery_per_sec, bb.max_sp_recovery_per_sec) }); out.cond = true; return out; }
  if (K(/^caster_book$/)) { push({ t: 'spHit', v: bb.sp }); push({ t: 'atk', v: bb.atk, per: true }); stack(bb.max_stack_cnt, '공격력 중첩'); return out; }

  // 대미지 배율
  if (K(/^damage_scale\[\w+\]$/) && bprof) { out.fx.push({ t: 'dmg', v: bb.damage_scale, dtype: 'arts', sel: { prof: [bprof] } }); return out; }
  if (K(/^damage_scale_magic_physical\[when_block\]$/)) { push({ t: 'dmg', v: bb.damage_scale, when: 'blocked' }); return out; }
  if (K(/^damage_scale_in_range$/)) { push({ t: 'dmg', v: bb.damage_scale, when: 'adjacent' }); return out; }
  if (K(/^(damage_scale\[(filter_tag|tag)\]|char_shield_damage_scale)$/)) { push({ t: 'dmg', v: bb.damage_scale }); out.cond = true; return out; }
  if (K(/^atk_scale\[filter_tag\]$/)) { push({ t: 'atkScale', v: bb.atk_scale }); out.cond = true; return out; }
  if (K(/^dmg_penetrate\[filter_tag\]$/)) { push({ t: 'defPen', v: bb.def_penetrate }); push({ t: 'resPen', v: bb.magic_resist_penetrate }); out.cond = true; return out; }
  if (K(/^extra_magic_damage\[filter_tag\]$/)) { push({ t: 'extraHit', v: bb.atk_scale, dtype: 'arts' }); out.cond = true; return out; }
  if (K(/^sniper_book_\d+$/) && bb.atk_scale) { push({ t: 'atkScale', v: bb.atk_scale, when: 'front' }); return out; }
  if (K(/^extraDamage\[whenAttack\]$/)) { push({ t: 'flatHit', v: bb.value, dtype: 'arts' }); return out; }
  if (K(/^extra_aoe_damage\[hand\]$/)) { push({ t: 'extraHit', v: bb.atk_scale * (bb.prob ?? 1) }); return out; }
  if (K(/^damage_in_attack_range$/)) { push({ t: 'rangeDot', v: bb.atk_scale, dtype: 'arts' }); return out; }
  if (K(/^PeriodicDamageViaAtkToBlockees/)) { push({ t: 'blockDot', v: bb.atk_scale, dtype: 'arts' }); return out; }
  if (K(/^PeriodicDamageViaDefToBlockees/)) { push({ t: 'blockDot', v: bb.atk_scale, dtype: 'arts', stat: 'def' }); return out; }
  if (K(/^unmovableAndDmgAura$/)) { push({ t: 'blockDot', v: bb.atk_scale, dtype: 'true', interval: bb.interval }); return out; }

  // 시간 한정
  if (K(/^atk_up_on_skill_start$/) || K(/^atk_up_when_skill_start\[global\]$/) || K(/^sniper_book$/)) { push({ t: 'atk', v: bb.atk, win: { on: 'skill', dur: bb.duration } }); return out; }
  if (K(/^ammo_skill_start_attri_up$/)) { push({ t: 'aspd', v: bb.attack_speed, win: { on: 'skill', dur: bb.duration, ammo: true } }); return out; }
  if (K(/^add_remaining_ammo_by_max_ratio$/)) { push({ t: 'ammoAdd', v: bb.ammo_add_ratio }); return out; }
  if (K(/^(attr_up\[limited\](\[effect\])?|attri_up_limit_game_time|relic_after_play_time|character_atk_up\[extend_by_candle\])$/)) {
    stat({ win: { on: 'deploy', dur: bb.duration ?? bb.time } });
    if (K(/candle/)) out.cond = true;
    return out;
  }

  // 조건이 배치로 정해지는 것
  if (K(/^AtkUp\[BlockJustOne\]$/)) { stat({ when: 'block1' }); return out; }
  if (K(/^AtkAndDefUp\[BlockTwoOrMore\]$/)) { stat({ when: 'block2' }); return out; }
  if (K(/^AtkSpeedUpAndEvade\[BlockThreeOrMore\]$/)) { stat({ when: 'block3' }); return out; }
  if (K(/^get_atk_when_blocked\[stack\]$/)) { push({ t: 'atk', v: bb.each_atk, when: 'blocking' }); return out; }

  // 중첩
  if (K(/^(atk_up_on_skill_start\[stacked\]|attack_up_after_skill|attack_speed_up_not_in_skill|pioneer_hand\[skill\]|special_hand\[time\]|atk_up_when_atk_in_ammo_skill_state|atk_up_on_output_damage\[stack\]|attribute_up_when_take_damage|character_in_candle_holder_common_buff\[stack\])$/)) {
    stat({ per: true }); stack(bb.max_stack_cnt); return out;
  }
  if (K(/^(rangedATKUp|rangedATKSpeedUp)$/)) { stat({ per: true }); stack(4, '주변 4칸의 오퍼레이터 수'); return out; }
  if (K(/^relic_inventory$/)) { stat({ per: true }); stack(30, '부품 수'); return out; }
  if (K(/^char_invisible_aura$/)) { out.fx.push({ t: 'atk', v: bb.atk, per: true }); stack(8, '범위에 넣어 준 오퍼레이터 수'); return out; }
  if (K(/^fly_aura$/)) { out.fx.push({ t: 'atk', v: bb.atk, per: true }); stack(12, '이륙한 아군 수'); out.cond = true; return out; }
  if (K(/^relic_book_\d+$/) && type === 'char_ability_new' && bb.max_valid_stack_cnt) {
    // "배치된 ○○ 1명당 모든 아군" — selector 는 세는 대상이라 수혜자 조건이 아니다
    if (num(bb.atk)) out.fx.push({ t: 'atk', v: bb.atk, per: true });
    if (num(bb.attack_speed)) out.fx.push({ t: 'aspd', v: bb.attack_speed, per: true });
    if (num(bb.atk_scale)) out.fx.push({ t: 'atkScaleAdd', v: bb.atk_scale, per: true });
    if (out.fx.length) stack(bb.max_valid_stack_cnt, '배치된 해당 직군 수');
    return out;
  }
  if (K(/^relic_book_\d+$/) && bb.damage_scale_factor) { out.fx.push({ t: 'fragile', v: bb.damage_scale_factor, dtype: 'arts', per: true, add: true }); stack(8, '배치된 캐스터 수'); return out; }
  if (K(/^relic_book_\d+$/) && bb.max_valid_stack_cnt && num(bb.sp_recovery_per_sec)) { out.fx.push({ t: 'spRec', v: bb.sp_recovery_per_sec, per: true }); stack(bb.max_valid_stack_cnt, '배치된 서포터 수'); return out; }
  if (K(/^relic_fight_\d+$/) && type === 'char_ability_new' && bb.magic_resistance < 0) { out.fx.push({ t: 'eRes', v: bb.magic_resistance, per: true }); stack(12, '배치된 캐스터 수'); return out; }
  if (type === 'global_buff_layer') {
    if (bb['selector.enemy'] || K(/^encore|^enemy|^start_/)) return out;
    stat({ per: true });
    if (out.fx.length) stack(bb.stack_layer_effect ?? bb.max_stack_cnt ?? 99);
    return out;
  }

  // 켜면 조건이 충족된 것으로 보는 것
  if (K(/^atkdown\[/)) return out; // 적 공격력 감소
  if (K(/^atk_up_in_range$/)) { out.fx.push({ t: 'atk', v: bb.atk }); out.cond = true; return out; } // 서포터 범위 안의 아군
  if (K(/^lossHP$/)) { push({ t: 'atk', v: bb.value / 100 }); push({ t: 'aspd', v: bb.value }); return out; }
  if (K(/hp_ratio_to_attr_add\[attack_speed\]$/)) { push({ t: 'aspd', v: Math.max(bb.min_attack_speed, bb.max_attack_speed) }); out.cond = true; return out; }
  if (K(/hp_ratio_to_attr_add\[atk\]$/)) { push({ t: 'atk', v: Math.max(bb.min_atk, bb.max_atk) }); out.cond = true; return out; }
  if (K(/^atk_up\[life_point\]\[king_suit\]$/)) { out.fx.push({ t: 'atk', v: bb['rogue_2_atk_up[king_suit].atk'] ?? 0.5 }); out.cond = true; return out; }
  if (K(/^(attr_up(_2)?\[evade\]|attack_speed_up\[life_point\]|AttackSpeedUp\[LifePoint\]|attack_speed_up\[no_ally_in_range\]|AttackSpeedUp\[NoAllyInRange\]|AtkUp\[NoAllyInRange\]|AttackSpeedUp\[NoCharInRange\]|atk_up_when_skill_start_finish|atk_up_locate_on_begin_tile|first_deploy_char_attri_up|attri_up_count_deploy\[unique\]|attribute_up_2\[random_tile\]|encore_cost_buff|relic_employ|char_ep_break_fix\[anger\]|char_kill_target\[attack_speed\]|atk_speed_boost\[when_take_dmg\]|tokenEvolution)$/)) {
    stat(); if (out.fx.length) out.cond = true; return out;
  }

  if (K(/^skill_forbidden$/)) { stat(); out.fx.push({ t: 'noSkill', v: 1 }); return out; }
  if (K(/^sp_recover$/)) { push({ t: 'spRec', v: num(bb.sp_recovery_per_sec) }); return out; }
  // 이름을 모르는 버프라도 공격력·공격 속도 수치가 있으면 조건부 효과로 싣는다
  if (!K(/(extra_damage|special_book|deck_buff|tank_book|random_tile|pair\]|enemy|token)/i) && (num(bb.atk) || num(bb.attack_speed)) && !bb.def && !bb.max_hp) {
    stat(); if (out.fx.length) { out.cond = true; return out; }
  }
  // 그 밖: 공격에 영향을 줄 만한 수치가 있으면 "미반영"으로 표시
  if (K(/(extra_damage|dmgScaleViaTargetHpRatio|char_first_damage|next_atk_up|special_book|character_connect|extra_aoe_damage|char_first_shield|take_off_damage|land_damage|damage_via_es|character_cost_damage|damage_after_max_cost|random_damage_on_born|sp_recover_any|lose_sp|caster_book_\d|char_kill_add_sp|char_kill_target\[sp\]|pioneer_hand\[pair\]|special_hand\[pair\]|caster_hand|tank_book$|SPChain|chargeSP|add_sp_on_reach|relic_legacy_14[12]|relic_farmer_6|deck_buff_(attri_up|left_add)|attribute_up\[random_tile\])/)) out.partial = true;
  return out;
}

function buildRelic(item, relic, charBuffs) {
  const r = { id: item.id, name: item.name, usage: (item.usage || '').replace(/<[^>]*>/g, '').trim(), rarity: item.rarity, fx: [] };
  const skipped = [];
  // "다음에 모집하는 오퍼레이터에게" 주는 버프는 따로 적혀 있다 → 그 오퍼레이터가 받았다고 보고 조건부로 싣는다
  const buffs = [];
  for (const b of arr(relic?.buffs)) {
    const bb = Object.fromEntries(arr(b.blackboard).map((x) => [x.key, x.valueStr ?? x.value]));
    const ref = charBuffs?.[bb.char_buff ?? bb.char_buff_list];
    if (ref) { r.cond = true; for (const c of arr(ref.buffs)) buffs.push([c.key, Object.fromEntries(arr(c.blackboard).map((x) => [x.key, x.valueStr ?? x.value]))]); }
    else buffs.push([b.key, bb]);
  }
  for (const [bkey, bb] of buffs) {
    const b = { key: bkey };
    const m = mapBuff(b.key, bb);
    for (const e of m.fx) { if (typeof e.v === 'number') e.v = round(e.v); r.fx.push(e); }
    if (m.stack) r.stack = r.stack ? { ...r.stack, max: Math.min(r.stack.max, m.stack.max), label: r.stack.label || m.stack.label } : m.stack;
    if (m.cond) r.cond = true;
    if (m.partial) r.partial = true;
    if (!m.fx.length) skipped.push(`${b.key}/${bb.key ?? ''}`);
  }
  // 중첩 한도가 따로 적힌 경우 (보유 수·전투 횟수 등)
  for (const b of arr(relic?.buffs)) {
    if (!/^layer_(relic_owned|after_battle_data)/.test(b.key) || !r.stack) continue;
    const mx = arr(b.blackboard).find((x) => x.key === 'max')?.value;
    if (mx) r.stack.max = Math.min(999, mx);
  }
  // 공격 범위 밖 설명("단 ○○에서만 적용")이나 랜덤 대상은 조건부로
  if (r.fx.length && /랜덤 1명|에서만 적용|경우|될 때|일 시/.test(r.usage) && !r.stack) r.cond = r.cond || /랜덤 1명|에서만 적용/.test(r.usage);
  if (!r.fx.length) delete r.fx;
  return { r, skipped };
}

const table = await loadRaw();
// ── 난이도 ──────────────────────────────────────────────────────────────────
// 규칙 문장에서 적 능력치 변화를 읽는다. who: all | E(정예) | B(리더) | EB, k: def | hp | res | take(물리·마법 피해) | takeAll(모든 피해)
const SUBJ = /(모든 정예, 리더|모든 정예 및 리더|정예 및 리더|모든 리더|모든|리더|정예) 적(?:의|이)/g;
function parseRule(rule) {
  const fx = [];
  const subs = [...rule.matchAll(SUBJ)];
  subs.forEach((mt, si) => {
    const q = mt[1], who = /정예/.test(q) && /리더/.test(q) ? 'EB' : /리더/.test(q) ? 'B' : /정예/.test(q) ? 'E' : 'all';
    const seg = rule.slice(mt.index + mt[0].length, subs[si + 1]?.index ?? rule.length);
    let prev = 0;
    for (const v of seg.matchAll(/([+-]\d+(?:\.\d+)?)(%?)/g)) {
      const text = seg.slice(prev, v.index); prev = v.index + v[0].length;
      if (/['<\[]|의 /.test(text.replace(/^, /, ''))) break; // 다른 대상에 대한 문장이 시작됨
      const num = Number(v[1]), pct = v[2] === '%';
      const dur = Number(/등장 후 (\d+)초간/.exec(text)?.[1]) || 0;
      if (/물리 및 마법 대미지/.test(text) && pct) fx.push({ who, k: 'take', v: num / 100, ...(dur ? { dur } : {}) });
      else if (/(피격|받는) 대미지/.test(text) && pct) fx.push({ who, k: 'takeAll', v: num / 100 });
      else {
        if (/방어력/.test(text) && pct) fx.push({ who, k: 'def', v: num / 100 });
        if (/HP/.test(text) && pct) fx.push({ who, k: 'hp', v: num / 100 });
        if (/마법 저항/.test(text) && !pct) fx.push({ who, k: 'res', v: num });
      }
    }
  });
  // 적 능력치를 건드리지만 읽지 못한 문장 (특정 작전·특정 적 한정) → 조건부로 표시만 한다
  const cond = !fx.length && /적의 [^,]*(방어력|HP|대미지)[^,]*[+-]\d+%/.test(rule);
  return { fx, cond };
}
function difficultiesOf(tid) {
  return (table.details[tid]?.difficulties || []).filter((d) => d.modeDifficulty === 'EASY' || d.modeDifficulty === 'NORMAL')
    .map((d) => { const { fx, cond } = parseRule(d.ruleDesc || ''); return { key: d.modeDifficulty[0] + d.grade, mode: d.modeDifficulty, grade: d.grade, name: d.name, rule: d.ruleDesc || '', ...(fx.length ? { fx } : {}), ...(cond ? { cond: true } : {}) }; });
}

// 그림: ArknightsAssets2 저장소에 있는 파일 이름만 모아 두고, 화면에서 주소를 만든다 (js/app.js 의 RELIC_ICON)
async function loadIcons() {
  const file = join(dirname(RAW), 'relic-icons.json');
  if (!fresh) try { return JSON.parse(await readFile(file, 'utf8')); } catch { /* 처음 받는 경우 */ }
  const DYN = 'https://api.github.com/repos/ArknightsAssets/ArknightsAssets2/git/trees/cn:assets/dyn/';
  const dirs = ['arts/ui/rogueliketopic/itempic', ...Object.keys(table.details).map((t) => `ui/rogueliketopic/topics/${t}/init/initreliciconpic`)];
  const names = (await Promise.all(dirs.map(async (d) => {
    const res = await fetch(DYN + d);
    if (!res.ok) throw new Error(`그림 목록 ${d}: HTTP ${res.status}`);
    return (await res.json()).tree.filter((x) => x.path.endsWith('.png')).map((x) => x.path.slice(0, -4));
  }))).flat();
  await writeFile(file, JSON.stringify(names));
  return names;
}
const icons = new Map((await loadIcons()).map((n) => [n.toLowerCase(), n]));
const iconOf = (id) => id && icons.get(id.toLowerCase());

const topics = [];
let noIcon = 0;
for (const [tid, d] of Object.entries(table.details)) {
  const t = table.topics[tid];
  const items = Object.values(d.items).filter((i) => i.type === 'RELIC').sort((a, b) => a.sortId - b.sortId);
  const relics = [];
  // 분대(시작 시 고르는 것)와 토템 효과(밀문의 판)도 같은 버프 표를 쓴다 → kind 로 구분해 같은 목록에 싣는다
  const bands = Object.values(d.items).filter((i) => i.type === 'BAND').sort((a, b) => a.sortId - b.sortId).map((i) => ({ ...i, kind: 'band' }));
  const totems = Object.values(d.items).filter((i) => i.type === 'TOTEM_EFFECT').map((i) => {
    const parent = d.items[`${tid}_totem_${(i.id.match(/^node_effect_(\w+?_E\d+)_/) || [])[1]}`];
    return { ...i, kind: 'totem', iconId: parent?.iconId, name: parent?.name || i.name, usage: i.usage || i.name };
  }).filter((i) => i.usage);
  // 단계가 오른 분대는 그림이 따로 없어 이름이 같은 분대의 것을 쓴다
  const bandIcon = Object.fromEntries(bands.filter((i) => iconOf(i.iconId)).reverse().map((i) => [i.name, iconOf(i.iconId)]));
  for (const it of [...items, ...bands, ...totems]) {
    const { r, skipped } = buildRelic(it, d.relics[it.id], d.charBuffData);
    if (it.kind) { r.kind = it.kind; delete r.rarity; }
    // α·β·γ 등급판(_a·_b·_c)은 원래 소장품의 그림을 쓴다
    const img = iconOf(it.iconId) || iconOf(it.iconId?.replace(/_[abc]$/, '')) || (it.kind === 'band' && bandIcon[it.name]);
    if (img) r.img = img; else noIcon++;
    relics.push(r);
    if (report && (r.fx || r.partial)) console.log(`${tid} ${r.name} | ${r.usage.replace(/\n/g, ' ')}\n    → ${JSON.stringify(r.fx || [])}${r.stack ? ` stack${JSON.stringify(r.stack)}` : ''}${r.cond ? ' COND' : ''}${r.partial ? ' PARTIAL' : ''}${skipped.length ? `  (skip: ${skipped.join(', ')})` : ''}`);
  }
  topics.push({ id: tid, name: t?.name || tid, sort: t?.sort ?? 99, relics, diffs: difficultiesOf(tid) });
}
topics.sort((a, b) => a.sort - b.sort);
const out = { meta: { server: 'kr', source: 'ArknightsAssets/ArknightsGamedata', builtAt: new Date().toISOString() }, topics };
await writeFile(join(ROOT, 'data', 'roguelike.json'), JSON.stringify(out));
const cnt = (k) => topics.reduce((s, t) => s + t.relics.filter((r) => r.kind === k).length, 0);
const cntFx = (k) => topics.reduce((s, t) => s + t.relics.filter((r) => r.kind === k && r.fx).length, 0);
console.log(`분대 ${cnt('band')}개 (계산 반영 ${cntFx('band')}개), 토템 효과 ${cnt('totem')}개 (계산 반영 ${cntFx('totem')}개)`);
const n = topics.reduce((s, t) => s + t.relics.filter((r) => !r.kind).length, 0);
const used = topics.reduce((s, t) => s + t.relics.filter((r) => r.fx && !r.kind).length, 0);
const part = topics.reduce((s, t) => s + t.relics.filter((r) => r.partial && !r.fx && !r.kind).length, 0);
console.log(`통합전략 ${topics.length}개, 소장품 ${n}개 (계산 반영 ${used}개, 미반영 표시 ${part}개) 가공 완료`);
