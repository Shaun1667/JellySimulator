// 스킬 고유 효과 보정표 (6성 → 5성 이하 순).
// 게임 데이터의 수치만으로는 "무엇에 쓰이는 값인지" 알 수 없는 스킬을, 스킬 설명에 맞춰 엔진이 아는 형태로 옮긴다.
//
// 항목: 스킬 id → 명세(또는 (b, c) => 명세).  b: 스킬 수치(원본 키), c: { blocked: 주 대상이 저지 중인지 }
//   kind     'timed' | 'instant'(다음 공격 1회) | 'permanent' | 'burst'(발동 즉시 피해만) | 'deploy'(배치 즉시 발동) | 'none'
//   bb       공격에 적용할 수치 묶음. 주면 원본 수치 대신 이것만 쓴다 (atk, atk_scale, times, max_target, attack_speed, base_attack_time …)
//   always   스킬을 쓰지 않을 때도 적용되는 패시브 수치
//   mode     'all'(사거리 안 전부) | 'splash' | 'n'
//   type     스킬 중 대미지 유형
//   noAttack 스킬 중 일반 공격을 하지 않음 / noMain: 본체 타격 없이 추가 타격만
//   interval 스킬 중 공격 간격(초) 고정 / delay: 스킬 시작 후 이 시간 동안 공격하지 않음 / dur: 지속시간(초) 덮어쓰기
//   burst    [{ scale, hits, type, targets, at }]  발동 시(at:'end' 면 종료 시) 한 번 들어가는 피해. targets: 'all' | 'splash' | 수
//   dot      [{ scale, interval, type, targets, hits, ramp:{delta,max} }]  스킬 중 주기 피해
//   extra    [{ scale, type, hits, all }]  공격마다 주 대상(all 이면 모든 대상)에게 들어가는 추가 타격
//   otherScale 주 대상이 아닌 대상에게 적용할 배율 / aftershockN: 여진 횟수 / drones: 추가 부유포 수 / traitMul: 특성 효과 배율
//   retreat  스킬 종료 후 퇴각 / second: 두 번째 발동부터 쓸 명세
//   note     계산에 넣지 못한 내용 / na: 대미지를 계산하지 않는 스킬인 이유
const OK = {};
const SUMMON = '소환물의 대미지는 맵에 놓인 소환물에서 따로 계산합니다 (소환물이 나타나지 않는 오퍼는 계산 제외)';
const ELEMENT = '원소 손상 누적과 폭발, 폭발 상태 대상에 대한 원소 대미지를 계산합니다';
const NOATK = { bb: {}, noAttack: true };
const ABJURER = { noAttack: true, note: '스킬 중에는 공격 대신 아군을 치료합니다 (특성)' };
const TRAP = { kind: 'burst', bb: {}, note: '함정 대미지는 맵에 놓은 함정에서 따로 계산합니다 (오퍼레이터 선택 창이나 카드에서 함정 추가)' };
// 추가 필드: defPen(방어력 n% 무시) · eDef/eRes(자신의 공격에 한해 적 방어력/마법 저항 n% 감소) · fMaxMul(부유포 최대 배율 배수)
//           talentScale(재능 확률 배수) · extra/dot 의 flat(고정 수치 피해)

// 미래시 — 유키 마코토: 스킬을 쓰면 20초간 [대역] 상태(재능의 공격력·공격 간격 적용)로 싸우고, 끝날 때 총공격(트루 대미지)이 들어간다
const MAKOTO = (c, bb, type, note) => ({
  kind: 'timed', dur: 20, type, bb: { atk: c.t(0).atk || 0, base_attack_time: c.t(0).base_attack_time || 0, ...bb },
  burst: c.t(1).atk_scale > 0 ? [{ scale: c.t(1).atk_scale, type: 'true', targets: 'all', at: 'end', plain: true }] : [],
  note: `[대역] 상태 20초를 스킬 지속 시간으로 계산하고, 끝날 때 총공격은 공격 범위 안의 적이 1회 맞는 것으로 봅니다${note ? '. ' + note : ''}`,
});
// 미래시 — 토스카: 발동형 효과를 줄 때마다 다음 공격의 대상이 8초간 초당 마법 대미지를 받는다 (제2재능)
const TOCKA_T2 = (c) => (c.t(1)['attack@t2_magic_atk_scale'] > 0 ? [{ scale: c.t(1)['attack@t2_magic_atk_scale'], hits: c.t(1)['attack@t2_buff_duration'], capBySp: true, type: 'arts', targets: 1 }] : []);
const TOCKA_NOTE = '발동형 효과를 줄 때마다 붙는 재능의 지속 마법 대미지를 발동 순간에 한꺼번에 넣습니다. 아군에게 주는 효과는 계산하지 않습니다';

export const SKILL_FX = {
  // ── 미래시 (중국 서버 선행) ──
  // 모피어스
  skchr_morphs_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.base_atk_scale, type: 'arts', targets: 'all' }], note: '칼턴이 쓰러질 때마다 붙는 대미지 +15%(최대 5회)와 2회 충전은 반영하지 않습니다' }),
  skchr_morphs_2: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed, max_target: b['attack@max_target'] }, note: `수면·악몽과, 악몽에서 깰 때의 300% 피해는 반영하지 않습니다. ${SUMMON}` }),
  skchr_morphs_3: (b) => ({ bb: { atk: b.atk, atk_scale: b['attack@atk_scale'], max_target: b['attack@max_target'] }, splashOthers: { scale: b['attack@splash_atk_scale'], type: 'arts' }, note: `칼턴으로 쌓는 마법 저항 무시(재능)는 최대 중첩으로 가정합니다. ${SUMMON}` }),
  // 섬피
  skchr_thumpy_1: (b) => ({ bb: { atk: b.atk, max_target: 3 }, note: ELEMENT }),
  skchr_thumpy_2: (b, c) => ({ bb: { atk: b.atk }, dot: [{ scale: b.atk_scale, interval: b.interval, type: 'phys', targets: 'all', ele: { atk: c.t(0)['ep_damage_ratio[trigger]'] || 0 } }], note: `접착제는 공격 범위 안의 적에게 닿는 것으로 봅니다. 다른 오퍼가 그 적에게 물리 대미지를 줄 때 붙는 침식 손상도 계산합니다. ${ELEMENT}` }),
  skchr_thumpy_3: (b, c) => ({ bb: { atk: b.atk, max_target: 3 + (b.block_cnt || 0) }, dot: [{ scale: b.atk_scale, interval: b.interval, type: 'phys', targets: 'all', ele: { atk: c.t(0)['ep_damage_ratio[trigger]'] || 0 } }], note: `컨베이어는 공격 범위 안의 적에게 닿는 것으로 봅니다. 스킬 중 침식 폭발은 방어력을 30 더 깎습니다. ${ELEMENT}` }),
  // 안젤리나 더 멜로우 위시
  skchr_aglna2_1: (b) => ({ kind: 'deploy', bb: { atk: b.atk, max_target: b['attack@max_target'] }, note: '배치 직후 60초간의 이륙 상태를 계산합니다' }),
  skchr_aglna2_2: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, max_target: b['attack@max_target'] }, type: 'arts', delay: b.chant_duration, note: '활공하는 2.5초 동안은 공격하지 않는 것으로 봅니다' }),
  skchr_aglna2_3: (b) => ({ bb: { atk: b.atk, atk_scale: b['attack@atk_scale'], max_target: 3 }, note: '비행 적 1명 추가 공격은 반영하지 않습니다' }),
  // 유키 마코토
  skchr_makoto_1: (b, c) => MAKOTO(c, { atk_scale: b['attack@atk_scale'] }, 'arts'),
  skchr_makoto_2: (b, c) => MAKOTO(c, { atk_scale: b['attack@atk_scale'], max_target: b['attack@max_target'] }, 'arts', '공포 상태인 적의 즉시 처치는 반영하지 않습니다'),
  skchr_makoto_3: (b, c) => MAKOTO(c, { atk_scale: b['attack@atk_scale'], max_target: b['attack@max_target'], attack_speed: b['talent@attack_speed'] }, 'weak', '약점 대미지는 물리·마법 중 대상에게 더 큰 쪽으로 계산합니다'),
  // 클레멘티아
  skchr_clemnt_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, note: ELEMENT }),
  skchr_clemnt_2: (b) => ({ bb: { attack_speed: b.attack_speed, atk_scale: b['attack@aoe_atk_scale'] }, mode: 'splash', dot: [{ scale: b['attack@physical_atk_scale'], interval: 1, type: 'phys', targets: 'all', ele: { flat: b['attack@water_element'] } }], note: `소용돌이는 스킬 동안 공격 범위 안의 적에게 계속 닿는 것으로 봅니다 (추방정이 이동하는 시간은 반영하지 않음). ${ELEMENT}` }),
  skchr_clemnt_3: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], max_target: b['attack@max_target'] }, ammo: b.trigger_time, ammoOnBurst: true, note: `탄약은 공격이 아니라 침식 폭발이 일어날 때 1발씩 줄고, 그때마다 폭발한 적과 맞닿은 칸에 물리 300% + 원소 250%가 3회 들어갑니다. ${ELEMENT}` }),
  // 탈룰라
  skchr_oxi_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 1 }], note: ELEMENT }),
  skchr_oxi_2: (b) => ({ kind: 'timed', dur: b.stack_duration, bb: { atk: b.atk, max_target: 2 }, burst: [{ scale: b.retaliate_atk_scale, type: 'arts', targets: 'splash' }], note: `공격받을 때 발동하는 스킬이라, 충전될 때마다 바로 발동하는 것으로 봅니다 (공격력 증가는 1중첩만). ${ELEMENT}` }),
  skchr_oxi_3: (b, c) => ({ bb: { atk: b.atk, damage_scale: 1 + (c.t(0).arcane_max || 0) }, noAttack: true, late: {}, dot: [{ scale: b.heatwave_atk_scale, interval: b.normal_interval, lateInterval: b.overload_interval, type: 'arts', targets: { rows: b.normal_half_width }, eleConvert: true }], note: `불무리는 배치 방향 앞쪽 5줄 안의 적이 한 차례에 1개씩 맞는 것으로 봅니다. 공격을 멈춘 동안 오르는 대미지(재능)는 최대치로 가정하고, 지속 시간 절반부터 과부하(2초 간격)입니다. ${ELEMENT}` }),
  // 테리토리야
  skchr_dminon_2: (b) => ({ bb: { atk: b.atk }, second: { bb: { atk: b.atk, attack_speed: b.attack_speed }, kind: 'permanent' }, note: '두 번째 발동부터 공격 속도가 더해지고 끝나지 않습니다' }),
  skchr_dminon_3: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed }, dot: [{ scale: b['attack@aoe_atk_scale'], interval: 1, taken: true, type: 'phys', targets: 'all' }], note: "반격 피해는 전투 조건의 '초당 피격 횟수'만큼 발동하는 것으로 봅니다. '국가'가 퍼져 범위가 넓어지는 것은 반영하지 않습니다" }),
  // 토스카
  skchr_tocka_1: (b, c) => ({ kind: 'burst', bb: {}, burst: TOCKA_T2(c), note: TOCKA_NOTE }),
  skchr_tocka_2: (b, c) => ({ kind: 'burst', bb: {}, burst: TOCKA_T2(c), note: TOCKA_NOTE }),
  skchr_tocka_3: (b, c) => ({ bb: { attack_speed: b.attack_speed, atk_scale: b['attack@atk_scale'], max_target: b['attack@max_target'], atk: b.bonus_init_atk * Math.min(b.bonus_duration, b.bonus_init_atk / b.bonus_atk_dec_per_sec) / 2 / 20 }, burst: TOCKA_T2(c), note: `점점 줄어드는 공격력 증가(+120%에서 15초에 걸쳐 0)는 스킬 20초 동안의 평균값(+45%)으로 넣습니다. ${TOCKA_NOTE}` }),
  // 데 톨레도
  skchr_toledo_1: (b) => ({ bb: { atk: b.atk }, note: '적의 공격력을 낮추는 약화는 대미지와 무관합니다' }),
  skchr_toledo_2: { bb: {}, note: "재능의 취약 효과가 2배가 됩니다. '정복자의 전설'은 공격하지 않습니다" },
  // 롤랜드
  skchr_roland_2: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed, max_target: b['attack@max_target'] }, markHit: { def: -b['attack@def'], dur: b['attack@buff_duration'] }, note: '메리 앤이 배치되어 있다고 보고 방어력 -30%를 적용합니다 (다른 오퍼의 공격에도 적용)' }),
  // 리네이처
  skchr_renatu_2: (b) => ({ bb: { atk: b.atk, max_target: 2 } }),
  // 아이기스
  skchr_aigis_1: (b) => ({ bb: { atk: b.atk }, note: '스킬이 끝난 뒤의 10초 기절은 반영하지 않습니다' }),
  skchr_aigis_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: b.times, type: 'phys', targets: 1 }, { scale: b.kick_atk_scale, type: 'phys', targets: 'splash' }] }),
  // 올가
  skchr_alga_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_alga_2: (b) => ({ bb: { atk: b.atk }, note: '재능의 공격력 증가가 2배가 됩니다' }),
  // 자신타
  skchr_jcinta_2: NOATK,
  // 칼레이도
  skchr_caledo_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, max_target: 3 }, note: ELEMENT }),
  skchr_caledo_2: (b) => ({ bb: { atk: b.atk, max_target: 3 }, note: ELEMENT }),
  // 타임슬롯
  skchr_tmslot_2: (b) => ({ bb: {}, drones: b['attack@cnt'], late: { bb: { atk: b.atk, attack_speed: b.attack_speed }, noMain: true }, note: '지속 시간 절반부터 과부하(본체 공격 중지, 공격력·공격 속도 증가)로 계산합니다' }),
  // 타케바 유카리
  skchr_yukari_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.multi_atk_scale, hits: 3, type: 'arts', targets: 1 }, { scale: b.final_atk_scale, type: 'arts', targets: 'splash' }] }),
  skchr_yukari_2: { kind: 'none', na: '아군에게 발동형 효과(마법 충만)를 주는 스킬이라 자신의 대미지는 없습니다' },
  // 홈바운드
  skchr_hbound_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: b.projectile_delay_time, type: 'arts', targets: 'splash' }], note: '연금 유닛의 10초분 피해를 발동 순간에 한꺼번에 넣습니다. 2회 충전은 반영하지 않습니다' }),
  skchr_hbound_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: b.projectile_delay_time, type: 'arts', targets: 'splash', heavy: { min: b.value, scale: b.heavy_atk_scale } }], note: '연금 유닛의 35초분 피해를 발동 순간에 한꺼번에 넣습니다. 무게 3 이상인 적은 초당 180%를 추가로 받습니다 (허수아비의 무게 설정)' }),
  // 허드벨스
  skchr_hdbell_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, mode: 'all', note: '버든비스트가 지나가는 줄의 적이 모두 맞는 것으로 봅니다' }),
  skchr_hdbell_2: (b, c) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, damage_scale: Math.min(b['attack@max_atk_scale'], 1 + b['attack@delta_atk_scale'] * Math.max(0, Math.round(c.dist || 0))) }, mode: 'all', note: '거리에 따른 대미지 증가는 주 대상까지의 칸 수로 계산해 모든 대상에 같이 적용합니다' }),
  // 공격이 n연 사격·공격으로 바뀌는 스킬
  skchr_swllow_2: (b) => ({ bb: { atk: b.atk, times: 3 } }),
  skchr_kroos2_1: (b) => ({ bb: { atk: b.atk, times: 2 } }),
  skchr_acdrop_2: (b) => ({ bb: { atk: b.atk, times: 2 } }),
  skchr_akafyu_1: (b) => ({ bb: { atk: b.atk, times: 2 } }),
  // 가비알 디 인빈서블
  skchr_gvial2_3: OK,
  // 골든글로우
  skchr_gdglow_1: { drones: 1 },
  skchr_gdglow_2: { drones: 1 },
  skchr_gdglow_3: { drones: 2, noMain: true },
  // 글래디아
  skchr_glady_1: OK,
  skchr_glady_3: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: b.interval, type: 'arts', targets: 'splash' }] }),
  // 나란투야
  skchr_narant_1: (b) => ({ kind: 'permanent', bb: { atk_scale: b['attack@atk_scale'], max_target: 3 }, note: '투사체 회수 시간은 반영하지 않습니다' }),
  skchr_narant_2: (b) => ({ bb: { atk_scale: b['attack@atk_scale'] }, extra: [{ scale: b['attack@atk_scale_comeback'] }], note: '회수 타격은 주 대상만 맞는 것으로 계산합니다' }),
  skchr_narant_3: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], times: b.cnt }, extra: [{ scale: b.atk_scale_aoe }], note: '회수 후 광역 타격은 주 대상만 맞는 것으로 계산합니다' }),
  // 나이팅게일
  skchr_cgbird_2: OK, skchr_cgbird_3: OK,
  // 내스티
  skchr_nasti_1: OK,
  skchr_nasti_2: { kind: 'none', na: '공격하지 않는 스킬입니다' },
  // 네크라스
  skchr_necras_1: { kind: 'none', na: SUMMON },
  skchr_necras_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: b.interval, type: 'arts', targets: b.max_target }], note: SUMMON }),
  skchr_necras_3: (b) => ({ kind: 'burst', bb: { atk: b['attack@atk'] }, burst: [{ scale: b['attack@atk_scale'], hits: 3, type: 'arts', targets: 'all' }], note: SUMMON }),
  // 노시스
  skchr_gnosis_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_gnosis_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all' }] }),
  skchr_gnosis_3: (b) => ({ bb: { attack_speed: b.attack_speed, max_target: b.max_target }, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all', at: 'end' }], note: '종료 시 피해는 대상이 모두 빙결 상태라고 가정합니다' }),
  // 니어 더 래디언트 나이트
  skchr_nearl2_2: (b) => ({ kind: 'deploy', retreat: true, bb: { atk: b.atk } }),
  skchr_nearl2_3: (b, c) => ({ bb: { atk: b.atk }, type: c.blocked ? 'true' : 'phys', burst: [{ scale: b.value, type: 'true', targets: 'all' }] }),
  // 니엔
  skchr_nian_2: { bb: {}, noAttack: true, note: '피격 시 반격 대미지는 계산하지 않습니다' },
  skchr_nian_3: (b) => ({ bb: { atk: b['nian_s_3[self].atk'] } }),
  // 님프
  skchr_nymph_1: { note: ELEMENT },
  skchr_nymph_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'splash', ele: { dmg: b.ep_damage_ratio } }], note: ELEMENT }),
  skchr_nymph_3: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed, max_target: 2 }, note: ELEMENT }),
  // 데겐블레허
  skchr_blkkgt_1: (b) => ({ bb: { atk_scale: b.atk_scale_s1, times: 2, max_target: b.max_target } }),
  skchr_blkkgt_2: (b, c) => ({ kind: 'instant', bb: { atk_scale: b.dot_scale, times: c.blocked ? 3 : 2, max_target: b.max_target, 'talent@prob': 1 } }),
  skchr_blkkgt_3: (b) => ({ kind: 'burst', bb: { 'talent@prob': 1 }, burst: [{ scale: b.d_atk_scale, hits: 10, targets: b.max_target }, { scale: b.e_atk_scale_end, targets: b.max_target }] }),
  // 도로시
  skchr_doroth_1: TRAP,
  skchr_doroth_2: TRAP,
  skchr_doroth_3: TRAP,
  // 라이디언
  skchr_radian_1: { bb: {}, note: SUMMON }, skchr_radian_2: { note: SUMMON },
  skchr_radian_3: (b) => ({ bb: { atk: b.atk, damage_scale: b.damage_scale }, note: SUMMON }),
  // 라플란드 더 데카덴차
  skchr_whitw2_1: (b) => ({ kind: 'permanent', bb: { atk: b.atk }, always: {}, drones: 1 }),
  skchr_whitw2_2: (b) => ({ bb: { atk: b.atk }, drones: 3 }),
  skchr_whitw2_3: (b) => ({ bb: { atk: b.atk }, drones: 2, note: '특수 부유포의 초당 광역 피해 대신 일반 부유포 2기로 계산합니다' }),
  // 레싱
  skchr_lessng_2: (b) => ({ kind: 'deploy', bb: { atk: b.atk, times: 2 }, note: '제1재능 강화는 반영하지 않습니다' }),
  skchr_lessng_3: (b, c) => ({ bb: { atk_scale: c.blocked ? b['lessng_s3[atk_scale].atk_scale'] : 1 } }),
  // 레이
  skchr_ray_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_ray_3: (b) => ({ bb: { atk_scale: b['attack@atk_scale'] }, note: '재장전 시간은 반영하지 않습니다' }),
  // 레이즈 더 썬더브링어
  skchr_leizi2_1: (b, c) => ({ kind: 'instant', bb: { atk_scale: b['attack@atk_scale_s1'] * (c.t(0)['atk_scale[skill_up]'] || 1) }, mode: 'all' }),
  skchr_leizi2_2: (b, c) => ({ bb: { atk_scale: b['attack@atk_scale_s2'] * (c.t(0)['atk_scale[skill_up]'] || 1), max_target: b['attack@max_target_s2'] }, note: '번개가 떨어질 때마다 쌓이는 공격력은 반영하지 않습니다' }),
  skchr_leizi2_3: (b, c) => ({ bb: { atk_scale: b['attack@atk_scale_s3'] * (c.t(0)['atk_scale[skill_up]'] || 1), base_attack_time: b.base_attack_time }, mode: 'splash', dot: [{ scale: b['attack@atk_scale_current'] * (c.t(0)['atk_scale[skill_up]'] || 1), interval: 0.6, type: 'arts', targets: 'all' }], note: '범위 안의 적이 계속 전류 위에 있다고 가정합니다' }),
  // 로고스
  skchr_logos_1: { note: '즉사 효과와 전이 대미지는 계산하지 않습니다' },
  skchr_logos_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b['attack@atk_scale_base'], interval: b['attack@cooldown'], type: 'arts', targets: 1, ramp: { delta: b['attack@atk_scale_delta'], max: b['attack@max_stack_cnt'] } }] }),
  skchr_logos_3: OK,
  // 로사
  skchr_poca_3: (b) => ({ bb: { atk: b.atk, max_target: b.max_target }, interval: b.hit_interval }),
  // 로즈몬티스
  skchr_rosmon_1: (b) => ({ bb: {}, extra: [{ scale: b.extra_atk_scale, type: 'arts' }] }),
  skchr_rosmon_2: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk: b.atk }, aftershockN: 1 + b.add_times }),
  skchr_rosmon_3: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk: b.atk, max_target: 2 }, note: '전술 장비의 방어력 감소는 반영하지 않습니다' }),
  // 루멘
  skchr_lumen_1: OK,
  // 르무엔
  skchr_lemuen_1: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], max_target: 2 } }),
  skchr_lemuen_2: (b) => ({ kind: 'permanent', bb: { atk: b.atk, atk_scale: b['attack@fin_atk_scale'] }, interval: b['attack@aim_duration'], note: '항상 끝까지 조준한 저격으로 계산하며, 탄약 소진은 반영하지 않습니다' }),
  skchr_lemuen_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b['attack@proj_atk_scale_1'], hits: b['attack@trigger_time'], targets: 1 }], note: '5발이 모두 주 대상의 중심에 맞는 것으로 계산합니다' }),
  // 리
  skchr_lmlee_1: OK,
  skchr_lmlee_2: (b) => ({ kind: 'burst', bb: {}, always: { attack_speed: b.attack_speed }, burst: [{ scale: b.default_atk_scale, type: 'arts', targets: 'splash' }], note: '아군 공격으로 늘어나는 폭발 대미지는 반영하지 않습니다' }),
  skchr_lmlee_3: OK,
  // 리드 더 플레임 섀도우
  skchr_reed2_2: (b) => ({ bb: {}, dot: [{ scale: b.atk_scale, interval: b.cooldown, type: 'arts', targets: 1, hits: b.max_target }], note: '불덩이를 받은 아군 2명이 모두 같은 대상을 치는 것으로 계산합니다' }),
  skchr_reed2_3: (b) => ({ bb: { atk: b['reed2_skil_3[switch_mode].atk'], max_target: b.max_target, 'talent@prob': 1 }, dot: [{ scale: b['talent@s3_atk_scale'], interval: 1, type: 'arts', targets: b.max_target }], note: '처치 시 폭발은 계산하지 않습니다' }),
  // 린
  skchr_lin_3: OK,
  // 링
  skchr_ling_1: { note: SUMMON },
  skchr_ling_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: b.value }], note: SUMMON }),
  skchr_ling_3: (b) => ({ bb: { atk: b.atk }, note: SUMMON }),
  // 마르실
  skchr_marcil_1: (b) => ({ kind: 'permanent', bb: { atk: b.atk }, note: '마력 소모와 영창 시간은 반영하지 않습니다' }),
  skchr_marcil_2: (b) => ({ kind: 'permanent', bb: { atk: b.atk }, note: '사역마와 영창 시간은 반영하지 않습니다' }),
  skchr_marcil_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: Math.floor(b.mana_max / b.sp_cost_extra), type: 'arts', targets: 'all' }], note: '마력을 가득 채워 최대 횟수로 폭발시키는 것으로 계산합니다' }),
  // 마운틴
  skchr_f12yin_2: (b) => ({ kind: 'permanent', bb: { atk: b.atk, max_target: 2 } }),
  skchr_f12yin_3: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk: b.atk, times: 2, max_target: b['attack@max_target'], 'talent@prob': b['talent@prob'] } }),
  // 마젤란
  skchr_mgllan_1: { bb: {}, note: SUMMON }, skchr_mgllan_2: { note: SUMMON }, skchr_mgllan_3: { note: SUMMON },
  // 만트라
  skchr_mantra_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, note: ELEMENT }),
  skchr_mantra_2: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk_scale: b['attack@atk_scale'], max_target: 1 + b.chain_times }, otherScale: b['attack@chain.atk_scale'] / b['attack@atk_scale'], note: ELEMENT }),
  skchr_mantra_3: (b) => ({ bb: { atk: b.atk, max_target: b['attack@max_target'] }, note: ELEMENT }),
  // 머드락
  skchr_mudrok_2: (b) => ({ bb: { atk_scale: b.atk_scale }, mode: 'all' }),
  skchr_mudrok_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, max_target: 3 }, delay: b.sleep }),
  // 메커니스트
  skchr_mcnist_1: { mode: 'splash' },
  skchr_mcnist_2: (b) => ({ kind: 'permanent', bb: { atk: b.atk }, note: '보호막 파괴 시 마법 대미지와 탄약 소진은 반영하지 않습니다' }),
  skchr_mcnist_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, atk_scale: b['attack@atk_scale'] }, type: 'arts', mode: 'splash', note: '구조적 원리의 돌진 대미지는 계산하지 않습니다' }),
  // 모스티마
  skchr_mostma_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: 1, type: 'arts', targets: 'all' }] }),
  skchr_mostma_3: OK,
  // 무에나
  skchr_mlynar_2: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], base_attack_time: b.base_attack_time, times: 2 } }),
  skchr_mlynar_3: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], max_target: b['attack@max_target'] }, traitMul: b.trait_up, extra: [{ scale: b.atk_scale, type: 'true', all: true }], note: '적을 처치할 때마다 줄어드는 특성 효과는 반영하지 않습니다' }),
  // 뮤엘시스
  skchr_mlyss_1: { note: SUMMON }, skchr_mlyss_2: (b) => ({ bb: { atk: b.atk }, note: SUMMON }), skchr_mlyss_3: (b) => ({ bb: { atk: b.atk }, note: SUMMON }),
  // 미즈키
  skchr_mizuki_1: { note: '제1재능의 추가 타격은 계산하지 않습니다' },
  skchr_mizuki_2: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk: b.atk }, note: '제1재능의 추가 타격은 계산하지 않습니다' }),
  skchr_mizuki_3: (b) => ({ bb: { atk: b.atk }, note: '제1재능의 추가 타격은 계산하지 않습니다' }),
  // 백파이프
  skchr_bpipe_2: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_bpipe_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, times: 3 } }),
  // 벨로네
  skchr_demetr_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_demetr_3: (b) => ({ bb: { atk: b['attack@demetr_s3[bonus].atk'], attack_speed: b['attack@demetr_s3[bonus].attack_speed'], atk_scale: 1 + b['attack@demetr_s3[bonus].prob'] * (b['attack@demetr_s3[bonus].prob_atk_scale'] - 1) } }),
  // 불피스폴리아
  skchr_vulpis_1: (b) => ({ bb: {}, extra: [{ scale: b.extra_damage_ratio, type: 'arts' }] }),
  skchr_vulpis_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: b.max_target }] }),
  skchr_vulpis_3: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed / 2, max_target: 2 }, note: '점점 줄어드는 공격 속도를 평균값(+90)으로 계산합니다' }),
  // 블레미샤인
  skchr_blemsh_1: OK, skchr_blemsh_2: OK,
  skchr_blemsh_3: (b) => ({ bb: { atk: b.atk }, extra: [{ scale: b['attack@blemsh_s_3_extra_dmg[magic].atk_scale'], type: 'arts' }] }),
  // 블레이즈
  skchr_huang_3: (b) => ({ bb: { atk: b.atk }, burst: [{ scale: b.damage_by_atk_scale, targets: 'all', at: 'end' }], note: '점진적으로 오르는 공격력을 처음부터 최대치로 계산합니다' }),
  // 블레이즈 디 이그나이팅 스파크
  skchr_blaze2_1: (b) => ({ kind: 'permanent', bb: {}, dot: [{ scale: b.atk_scale, interval: b.interval, type: 'arts', targets: 'all', ele: { dmg: b.element_multiplier } }], note: `지속 시간(20초)이 재사용 주기보다 길어, 첫 발동 뒤로는 계속 켜져 있는 것으로 계산합니다. ${ELEMENT}` }),
  skchr_blaze2_2: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, max_target: b['attack@max_target'] }, dot: [{ scale: b.atk_scale, interval: 1, type: 'arts', targets: b['attack@max_target'], ele: { dmg: b.element_damage_scale } }], note: ELEMENT }),
  skchr_blaze2_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time }, mode: 'splash', note: ELEMENT }),
  // 비나 빅토리아
  skchr_siege2_1: (b) => ({ bb: {}, extra: [{ scale: b.atk_scale, type: 'true', all: true }], mode: 'all' }),
  skchr_siege2_2: OK,
  // 비르투오사
  skchr_cello_1: (b) => ({ kind: 'instant', idle: true, hold: 3, bb: { atk_scale: b.atk_scale }, note: `대상이 원소 폭발 중이면 쏘지 않고 충전을 3회까지 모읍니다. ${ELEMENT}` }),
  skchr_cello_2: (b) => ({ bb: { attack_speed: b.attack_speed, max_target: 2 }, note: ELEMENT }),
  skchr_cello_3: (b) => ({ bb: { atk: b.atk }, noAttack: true, note: ELEMENT }),
  // 비비아나
  skchr_vvana_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_vvana_2: (b) => ({ bb: { atk: b.atk, max_target: 2, atk_scale: b['attack@prob_once'] + b['attack@prob_twice'] * b['attack@atk_scale_twice'] * 2 }, note: '공격 속도 탈취는 반영하지 않습니다' }),
  skchr_vvana_3: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk: b.atk, times: 2 }, note: '2회차부터의 3연 공격·지속시간 연장은 반영하지 않습니다' }),
  // 비이
  skchr_veen_2: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk: b['attack@veen_s_2_buff[stack].atk'] * b['attack@veen_s_2_buff[stack].max_stack_cnt'], attack_speed: b['attack@veen_s_2_buff[stack].attack_speed'] * b['attack@veen_s_2_buff[stack].max_stack_cnt'] }, note: '중첩 버프를 처음부터 최대 중첩으로 계산합니다' }),
  skchr_veen_3: (b) => ({ bb: { attack_speed: b.attack_speed }, note: '저장 에너지의 튕김 대미지는 계산하지 않습니다' }),
  // 비질
  skchr_vigil_2: { bb: {}, note: SUMMON },
  skchr_vigil_3: { bb: { times: 3 }, note: SUMMON },
  // 사가
  skchr_saga_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 6 }] }),
  skchr_saga_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, max_target: 2 }, note: 'HP 절반 미만인 대상에 대한 추가 공격은 반영하지 않습니다' }),
  // 사리아
  skchr_demkni_1: OK, skchr_demkni_3: OK,
  // 사일라흐
  'skcom_assist_cost[3]': { bb: {}, noAttack: true },
  skchr_sleach_2: { bb: {}, noAttack: true },
  skchr_sleach_3: (b) => ({ bb: {}, noAttack: true, burst: [{ scale: b.atk_scale, targets: 'splash' }], note: '취약 효과는 "모든 허수아비에 걸린 디버프"에 직접 넣어 주세요' }),
  // 사일런스 더 패러디그매틱
  skchr_slent2_2: OK, skchr_slent2_3: OK,
  // 산크타 믹사파라토
  skchr_rmixer_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, times: 3 } }),
  skchr_rmixer_2: OK,
  skchr_rmixer_3: (b) => ({ kind: 'timed', durTaken: b['attack@trigger_time'], bb: { atk: b.atk }, noAttack: true, dot: [{ scale: 1, taken: true, interval: 1, type: 'phys', targets: b['attack@max_target'] }], note: "'초당 피격 횟수'만큼 반격하고, 탄약을 다 쓰면 스킬이 끝나는 것으로 계산합니다" }),
  // 샤이닝
  skchr_shining_2: OK,
  // 수르트
  skchr_surtr_2: (b, c) => ({ bb: { atk: b.atk, max_target: b['attack@max_target'], atk_scale: c.n <= 1 ? b['attack@surtr_s_2[critical].atk_scale'] : 1 } }),
  skchr_surtr_3: OK,
  // 슈
  skchr_shu_1: OK, skchr_shu_2: { bb: {}, noAttack: true }, skchr_shu_3: (b) => ({ bb: { atk: b.atk } }),
  // 스와이어 디 엘리건트 위트
  skchr_swire2_1: { bb: {} },
  skchr_swire2_2: (b) => ({ kind: 'permanent', bb: {}, dot: [{ scale: b.atk_scale, hits: 2, interval: 3, type: 'phys', targets: 1 }], note: '3초마다 금화 1개로 샴페인 폭탄을 설치하고, 폭탄이 2회(충돌 시·3초 후) 모두 맞는다고 가정합니다' }),
  skchr_swire2_3: { kind: 'permanent', bb: { times: 2 }, note: '금화를 소모하는 종료 시 공격은 계산하지 않습니다' },
  // 스즈란
  skchr_lisa_3: { bb: {}, noAttack: true },
  // 스카디
  skchr_skadi_2: (b) => ({ kind: 'deploy', dur: b.duration, bb: { atk: b.atk } }),
  // 스카디 더 커럽팅 하트
  skchr_skadi2_1: { bb: {} }, skchr_skadi2_2: { bb: {} },
  skchr_skadi2_3: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: 1, type: 'true', targets: 'all' }] }),
  // 스테인리스
  skchr_ironmn_1: OK,
  skchr_ironmn_2: (b) => ({ bb: { atk: b.atk, max_target: 2 } }),
  // 스펙터 디 언체인드
  skchr_ghost2_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, max_target: 2 }, extra: [{ scale: b['attack@atk_scale_ex'], all: true }] }),
  // 시
  skchr_dusk_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_dusk_2: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed }, mode: 'all', note: 'HP 50% 미만인 대상에 대한 대미지 증가는 반영하지 않습니다' }),
  skchr_dusk_3: { note: SUMMON },
  // 시빌라이트 에테르나
  skchr_cetsyr_1: { bb: {} }, skchr_cetsyr_3: { bb: {} },
  skchr_cetsyr_2: (b) => ({ bb: {}, dot: [{ scale: b.atk_scale, interval: 7 / 6, type: 'true', targets: 1 }], note: "'먼지' 6개가 각각 7초(재생성 6초 + 이동 1초)마다 주 대상에게 부딪힌다고 가정합니다" }),
  // 시즈
  skchr_siege_2: (b) => ({ bb: { atk_scale: b.atk_scale }, mode: 'all' }),
  skchr_siege_3: OK,
  // 실버애쉬
  skchr_svrash_2: { kind: 'permanent', bb: {} },
  // 실버애쉬 더 레인프로스트
  skchr_svash2_1: { kind: 'burst', bb: {} },
  skchr_svash2_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: b.max_target }] }),
  skchr_svash2_3: (b) => ({ bb: { atk_scale: b.bird_atk_scale, damage_scale: b.damage_scale }, mode: 'all' }),
  // 쏜즈
  skchr_thorns_2: { bb: {}, noAttack: true, note: '피격 시 반격 대미지는 계산하지 않습니다' },
  skchr_thorns_3: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed }, noRangedPenalty: true, second: { kind: 'permanent', bb: { atk: b['thorns_s_3[b].atk'], attack_speed: b['thorns_s_3[b].attack_speed'] } } }),
  // 쏜즈 더 로드스타
  skchr_thorn2_1: { kind: 'burst', bb: {} },
  skchr_thorn2_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: b.remaining_time, type: 'arts', targets: 'all' }], note: '15초에 걸친 지속 피해를 발동 시점에 한꺼번에 계산합니다' }),
  skchr_thorn2_3: (b) => {
    const series = [];
    for (let t = 0; t < b.projectile_delay_time; t++) series.push({ scale: Math.min(b.max_atk_scale, b.atk_scale + b.atk_scale_per_interval * t), eRes: Math.min(-b.max_magic_resistance, -(b.magic_resistance + b.magic_resistance_per_interval * t)) });
    return { kind: 'burst', bb: {}, burst: [{ series, type: 'arts', targets: 'all' }], note: '23초에 걸친 지속 피해를 발동 시점에 한꺼번에 계산합니다. 마법 저항 감소는 이 피해에만 반영하고, 방어력 감소는 반영하지 않습니다' };
  },
  // 아
  skchr_haak_2: { bb: {} },
  skchr_haak_3: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed } }),
  // 아르케토
  skchr_archet_1: (b) => ({ bb: { atk_scale: b.atk_scale, max_target: b.max_target }, otherScale: b.atk_scale_2 / b.atk_scale }),
  skchr_archet_2: OK,
  // 아스카론
  skchr_ascln_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_ascln_3: OK,
  // 아스트젠 더 라이트체이서
  skchr_halo2_1: (b) => ({ bb: { atk: b.atk, max_target: 1 + b['attack@chain.max_target'] } }),
  skchr_halo2_2: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, max_target: b.max_target_attack }, note: '연결된 주변 적에게 전달되는 대미지는 계산하지 않습니다' }),
  skchr_halo2_3: (b, c) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, max_target: 2, damage_scale: c.n >= 2 ? 1 + b['attack@atk_share'] : 1 } }),
  // 아이린
  skchr_irene_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_irene_2: (b) => ({ bb: { atk_scale: b.atk_scale, max_target: b.max_target, times: 1 } }),
  skchr_irene_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'all' }, { scale: b.multi_atk_scale, hits: b.multi_times, targets: 1 }], note: '무작위 폭격 12회가 모두 주 대상에게 맞는 것으로 계산합니다' }),
  // 아프리사
  skchr_aphris_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: b.interval, type: 'arts', targets: 'all' }] }),
  skchr_aphris_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, atk_scale: b['attack@atk_scale'] }, delay: b.charge_time, note: "'중계기'를 통과한 추가 대미지는 계산하지 않습니다" }),
  // 안젤리나
  skchr_aglina_2: (b) => ({ idle: true, bb: { atk_scale: b.damage_scale }, batMul: b.base_attack_time }),
  skchr_aglina_3: { idle: true },
  // 에벤홀츠
  skchr_ebnhlz_1: (b) => ({ bb: { atk_scale: b['attack@atk_scale'] }, batMul: b.base_attack_time }),
  skchr_ebnhlz_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all' }], note: '잔상 1개가 터지는 것으로 계산합니다' }),
  skchr_ebnhlz_3: (b) => ({ bb: { attack_speed: b.attack_speed, atk: b.atk }, note: '제1재능의 추가 대미지는 계산하지 않습니다' }),
  // 에이야퍄들라
  skchr_amgoat_1: (b) => ({ bb: { attack_speed: b['amgoat_s_1[a].attack_speed'] }, second: { bb: { attack_speed: b['amgoat_s_1[b].attack_speed'], atk: b['amgoat_s_1[b].atk'] } } }),
  skchr_amgoat_2: (b) => ({ kind: 'instant', bb: { atk_scale: b.fk }, mode: 'splash', otherScale: b.atk_scale_2 / b.fk, resDown: { pct: -b.magic_resistance, dur: b.duration }, note: '명중한 대상의 마법 저항을 6초간 25% 깎습니다 (이 공격부터 적용, 다른 오퍼의 공격에도 적용)' }),
  // 에이야퍄들라 더 크비트 아스카
  skchr_agoat2_1: { bb: {} }, skchr_agoat2_2: { bb: {} }, skchr_agoat2_3: { bb: {} },
  // 엑시아 더 뉴 커버넌트
  skchr_angel2_1: OK,
  skchr_angel2_2: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], base_attack_time: b.base_attack_time, attack_speed: b.steal } }),
  skchr_angel2_3: (b) => ({ bb: { atk: b.atk, atk_scale: b['attack@atk_scale'], times: 5 }, ammoPer: 5, note: '배달 좌표의 스플래시 대미지는 계산하지 않습니다' }),
  // 엔텔레키아
  skchr_etlchi_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_etlchi_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: b.interval, targets: 'all' }], note: '자신에게 소환된 피의 낫 하나만 계산합니다' }),
  skchr_etlchi_3: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed, max_target: b['attack@max_target'] }, extra: [{ scale: 1, all: true, min: 0.35 }], note: '마음의 양초가 받은 대미지(최소 공격력의 35%)가 적 본체에도 그대로 들어가는 것으로 계산합니다' }),
  // 염호룡 오키드
  skchr_orchd2_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale_1, times: 4 }, note: '충전 없이 쓰는 기본 4연사로 계산합니다' }),
  skchr_orchd2_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b['attack@atk_scale_loop'], hits: 12, targets: 'all' }, { scale: b['attack@atk_scale_end'], targets: 'all' }] }),
  skchr_orchd2_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'all' }, { scale: b.atk_scale_magic, type: 'arts', targets: 'all' }], note: '화살이 대상마다 한 번씩만 터지는 것으로 계산합니다' }),
  // 오올헤약
  skchr_heyak_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, max_target: 2 } }),
  skchr_heyak_2: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], times: 9 } }),
  skchr_heyak_3: (b, c) => ({ bb: { base_attack_time: b.base_attack_time, atk_scale: b['attack@min_atk_scale'] + (b['attack@max_atk_scale'] - b['attack@min_atk_scale']) * Math.min(1, c.dist / 3) } }),
  // 왕
  skchr_wang_1: TRAP,
  skchr_wang_2: TRAP,
  skchr_wang_3: TRAP,
  // 외드레르
  skchr_hodrer_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_hodrer_2: (b) => ({ kind: 'permanent', always: { atk: b.atk }, bb: { base_attack_time: b.base_attack_time } }),
  skchr_hodrer_3: (b) => ({ bb: { atk: b.atk }, dot: [{ flat: b['attack@damage'], interval: 1, type: 'true', targets: 'all' }] }),
  // 울피아누스
  skchr_ulpia_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, max_target: b.max_target }, note: '닻 던지기가 일반 공격 1회를 대신하는 것으로 계산합니다' }),
  skchr_ulpia_2: OK,
  skchr_ulpia_3: (b) => ({ bb: { atk: b.atk }, burst: [{ scale: b.atk_scale, targets: 'all' }] }),
  // 위
  skchr_yu_1: { bb: {}, note: ELEMENT },
  skchr_yu_2: (b) => ({ bb: { atk: b.atk, max_target: 5 }, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all' }] }),
  skchr_yu_3: (b) => ({ bb: { atk: b.atk }, note: ELEMENT }),
  // 위디
  skchr_weedy_2: (b) => ({ kind: 'permanent', bb: { atk: b.atk, base_attack_time: b.base_attack_time }, mode: 'splash' }),
  skchr_weedy_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'splash' }], note: '밀려난 거리에 비례하는 트루 대미지는 계산하지 않습니다' }),
  // 위셔델
  skchr_wisdel_1: (b) => ({ bb: {}, aftershockN: 3, aftershockScale: b.append_atk_scale }),
  skchr_wisdel_2: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk: b.atk, max_target: 3 }, late: { bb: { base_attack_time: b.base_attack_time, atk: b.atk, atk_scale: b['attack@atk_scale_ol'], times: 4 }, aftershockN: 4 }, note: '지속 시간의 절반이 지나면 과부하(4연 공격)로 바뀝니다. 4연 공격은 모두 주 대상에게 맞는다고 가정합니다' }),
  skchr_wisdel_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, atk_scale: b['attack@atk_scale_3'], 'talent@prob': 1 }, note: SUMMON }),
  // 이그제큐터 디 엑스 포에데레
  skchr_excu2_2: OK,
  skchr_excu2_3: (b) => ({ bb: { atk: b.atk + b['attack@atk'] * (b['attack@trigger_time'] + 1) / 2, base_attack_time: b.base_attack_time }, burst: [{ scale: b['attack@final_atk_scale'], targets: 'all', at: 'end' }], note: '탄약을 쓸 때마다 쌓이는 공격력을 평균값으로 계산합니다' }),
  // 이네스
  skchr_ines_1: (b) => ({ bb: {}, extra: [{ scale: b.bleed_atk_scale * b.bleed_duration, type: 'arts' }] }),
  skchr_ines_2: (b) => ({ bb: { atk: b.atk, attack_speed: b['attack@steal_atk_speed_max'] * 0.6 }, note: '공격할 때마다 쌓이는 공격 속도 탈취는 스킬 중 평균(최대치의 60%)으로 계산합니다' }),
  skchr_ines_3: (b) => ({ kind: 'deploy', bb: { atk: b.atk }, burst: [{ scale: b.atk_scale, targets: b.max_target }] }),
  // 이프리트
  skchr_ifrit_2: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, extra: [{ scale: b['burn.atk_scale'], type: 'arts', hits: Math.floor(b.duration) }], note: '화상은 3초분을 명중 시점에 한꺼번에 넣으며, 방어력 감소는 반영하지 않습니다' }),
  skchr_ifrit_3: (b) => ({ bb: { magic_resist_penetrate_fixed: -b.magic_resistance }, noAttack: true, dot: [{ scale: b.atk_scale, interval: 1, type: 'arts', targets: 'all' }], note: '최대 HP 비례 감소는 계산하지 않습니다' }),
  // 제시카 더 리버레이티드
  skchr_jesca2_2: OK,
  skchr_jesca2_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time }, note: '기동 방패 배치 시 포탄 대미지는 계산하지 않습니다' }),
  // 좌락
  skchr_zuole_1: { note: '자신의 HP가 낮을 때의 추가 공격은 반영하지 않습니다' },
  skchr_zuole_2: (b) => ({ bb: { atk: b.atk, max_target: 2 } }),
  skchr_zuole_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: b.times - 1 + b.last_atk_bonus, targets: 3 }] }),
  // 지마 더 레이징 타이드
  skchr_headb2_2: (b) => ({ bb: { atk: b.atk }, second: { kind: 'permanent', bb: { atk: b['headb2_s_2[second].atk'] } } }),
  skchr_headb2_3: (b) => ({ kind: 'burst', bb: { atk: b.atk_base + b.atk_step * 2 }, burst: [{ scale: b.atk_scale, hits: 5, targets: 'splash' }], note: '타격마다 오르는 공격력을 평균값으로 계산합니다' }),
  // 첸
  skchr_chen_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 1 } }),
  skchr_chen_2: (b) => ({ bb: { atk_scale: b.atk_scale, max_target: b.max_target, times: 1 }, extra: [{ scale: b.atk_scale, type: 'arts', all: true }] }),
  // 첸 더 던스트릭
  skchr_chen3_1: (b) => ({ bb: { atk: b.atk, times: 2 } }),
  skchr_chen3_2: (b) => ({ bb: { atk: b['chen3_s2[respawn_buff].atk'] }, burst: [{ scale: b.atk_scale, hits: 10, type: 'arts', targets: 1, plain: true }], note: '참격 10회를 발동 시점에 한꺼번에 계산합니다' }),
  skchr_chen3_3: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], max_target: b['attack@max_target'], times: 3 }, burst: [{ scale: b.projectile_min_atk_scale, type: 'arts', targets: 'all' }], note: '검기는 최소 대미지(공격력의 580%)로 계산합니다' }),
  // 첸 더 홀룽데이
  skchr_chen2_1: (b) => ({ bb: { atk: b.atk }, frontAll: true }),
  skchr_chen2_2: (b) => ({ bb: { atk: b.atk, def_penetrate_fixed: -b['attack@def'] } }),
  skchr_chen2_3: (b) => ({ bb: { atk: b.atk, times: 2, def_penetrate_fixed: -b['attack@def'] }, frontAll: true, ammoPer: 2 }),
  // 총웨
  skchr_chyue_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 1 }, note: '충전을 모으지 않고 바로 쓰는 것으로 계산합니다' }),
  skchr_chyue_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: b.max_target }, { scale: b.atk_scale_down, targets: b.max_target }], note: '대상에게 제1재능이 적용되어 있다고 가정합니다' }),
  skchr_chyue_3: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 }, always: { times: 2 }, spHits: 2, mode: 'splash', note: '5회 발동 후의 강화 상태(일반 공격·스킬 모두 2연 공격)로 계산합니다' }),
  // 치우바이
  skchr_qiubai_1: (b) => ({ kind: 'instant', bb: {}, extra: [{ scale: b.aoe_scale, type: 'arts' }] }),
  skchr_qiubai_2: (b) => ({ bb: { atk: b.atk }, burst: [{ scale: b.sword_begin_atk_scale, type: 'arts', targets: 'all' }, { scale: b.sword_end_atk_scale, type: 'phys', targets: 'all', at: 'end' }] }),
  skchr_qiubai_3: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed * b.max_stack_cnt, max_target: 3 }, noRangedPenalty: true, note: '공격 속도 중첩을 처음부터 최대로 계산하며, 제1재능의 추가 대미지는 계산하지 않습니다' }),
  // 카넬리안
  skchr_billro_2: (b) => ({ bb: { base_attack_time: b.base_attack_time }, note: '차지 추가 효과는 반영하지 않습니다' }),
  skchr_billro_3: (b) => ({ bb: { atk: b.atk / 2 }, note: '점진적으로 오르는 공격력을 평균값으로 계산하며, 차지 추가 효과는 반영하지 않습니다' }),
  // 케오베
  skchr_cerber_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_cerber_2: (b) => ({ bb: {}, batMul: b.base_attack_time }),
  skchr_cerber_3: (b) => ({ bb: { atk: b.atk }, type: 'phys' }),
  // 켈시
  skchr_kalts_1: { bb: {}, note: SUMMON }, skchr_kalts_2: (b) => ({ bb: { attack_speed: b.attack_speed }, note: SUMMON }), skchr_kalts_3: { bb: {}, note: SUMMON },
  // 켈시 에스페란타
  skchr_kalts2_1: OK,
  skchr_kalts2_2: (b) => ({ bb: { atk: b.atk, atk_scale: b['attack@atk_scale'] }, type: 'true', mode: 'splash' }),
  // 크라운슬레이어
  skchr_crosly_1: (b) => ({ kind: 'deploy', bb: { atk: b.atk } }),
  skchr_crosly_2: (b) => ({ kind: 'deploy', dur: b.duration, bb: {}, noAttack: true, burst: [{ scale: b['attack@atk_scale_s2'], targets: 'all', at: 'end' }] }),
  skchr_crosly_3: (b) => ({ kind: 'deploy', bb: {}, noAttack: true, dot: [{ scale: b['attack@atk_scale_s3'], interval: b['attack@s3_cd'], hits: b['attack@times'], targets: 1 }] }),
  // 클로저
  skchr_closur_1: { bb: {} },
  skchr_closur_2: (b) => ({ bb: { atk: b.atk, max_target: 2 }, note: SUMMON }),
  skchr_closur_3: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], base_attack_time: b.base_attack_time }, note: '9회 공격마다 늘어나는 대상 수는 반영하지 않습니다' }),
  // 키린R 야토
  skchr_yato2_1: (b) => ({ kind: 'deploy', bb: { attack_speed: b.attack_speed, times: 10 / 3 } }),
  skchr_yato2_2: (b) => ({ kind: 'deploy', dur: 0, bb: {}, burst: [{ scale: b.atk_scale, hits: 16, targets: 'all', talentAdd: b.talent_scale }] }),
  skchr_yato2_3: (b) => ({ kind: 'deploy', dur: 0, bb: {}, burst: [{ scale: b.atk_scale, hits: Math.round(b.min_dist / b.dist_unit), targets: 'all', talentAdd: b.atk_scale }], note: '기본 돌진 거리(2칸)만큼의 참격 횟수로 계산합니다' }),
  // 텍사스 디 오메르토사
  skchr_texas2_1: (b) => ({ kind: 'deploy', bb: { atk: b.atk }, dot: [{ flat: b['attack@texas2_s_1[dot].dot_damage'], interval: 1, type: 'arts', targets: 1 }] }),
  skchr_texas2_2: (b) => ({ kind: 'deploy', bb: { atk: b.atk, times: 2 }, type: 'arts', burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all' }], note: '마법 저항 감소는 반영하지 않습니다' }),
  skchr_texas2_3: (b) => ({ kind: 'deploy', bb: {}, burst: [{ scale: b['appear.atk_scale'], hits: 2, type: 'arts', targets: 'all' }], dot: [{ scale: b.atk_scale, interval: 1, type: 'arts', targets: b.max_target }] }),
  // 토가와 사키코
  skchr_oblvns_1: (b) => ({ kind: 'instant', type: 'arts', bb: { atk_scale: [b.atk_scale, b.atk_scale_2, b.atk_scale_3, b.atk_scale_4, b.atk_scale_5, b.atk_scale_6, b.atk_scale_7, b.atk_scale_8].reduce((s, v) => s + v, 0) } }),
  skchr_oblvns_2: (b) => ({ kind: 'permanent', bb: { atk: b['attack@atk'] }, note: '피아노 음색 기준으로 계산하며, Fever 상태는 반영하지 않습니다' }),
  skchr_oblvns_3: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], times: 2 }, extra: [{ scale: b['attack@atk_scale'], type: 'arts', hits: 2 }] }),
  // 트라고디아
  skchr_phatm2_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, times: 2 }, note: ELEMENT }),
  skchr_phatm2_2: (b) => ({ kind: 'permanent', bb: { attack_speed: b.attack_speed }, note: `'본능의 부름'의 지속 피해는 계산하지 않습니다. ${ELEMENT}` }),
  skchr_phatm2_3: (b) => ({ bb: { atk: b.atk }, note: ELEMENT }),
  // 티티
  skchr_titi_1: OK, skchr_titi_2: { bb: {}, noAttack: true },
  skchr_titi_3: (b, c) => ({ bb: { atk: b.atk, max_target: 2 }, dot: [{ scale: c.t(0).damage_atk_scale || 0, interval: 1, type: 'arts', targets: 2 }, { scale: b.max_atk_scale, interval: b['attack@sleep'], type: 'arts', targets: 2 }], note: '스킬 중 대상이 계속 수면 상태이고, 수면이 끝날 때마다 최대 배율로 터진다고 가정합니다' }),
  // 티폰
  skchr_typhon_2: (b) => ({ bb: { atk: b.atk, times: 2 }, second: { kind: 'permanent' } }),
  skchr_typhon_3: (b) => ({ ammo: b['attack@s3_trigger_time'], bb: { base_attack_time: b.base_attack_time, atk_scale: b['attack@s3_atk_scale'], times: b['attack@s3_max_hit_num'] } }),
  // 파죰카
  skchr_bgsnow_1: (b) => ({ bb: { atk: b.atk, atk_scale: 1 + b.prob * (b.atk_scale - 1) } }),
  skchr_bgsnow_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: 3, targets: 'all' }] }),
  skchr_bgsnow_3: (b, c) => ({ bb: { base_attack_time: b.base_attack_time, atk_scale: c.row === 0 && c.col >= 1 && c.col <= 3 ? b['bgsnow_s_3[atk_up].atk_scale'] : b.atk_scale } }),
  // 파투스
  skchr_fartth_3: (b, c) => ({ bb: { atk: b.atk, damage_scale: c.inBase ? 1 : b.damage_scale } }),
  // 팔라스
  skchr_pallas_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_pallas_2: OK,
  skchr_pallas_3: (b) => ({ bb: { atk: b.atk, max_target: b['attack@max_target'] }, note: '기운 충만 효과(공격력 +50%)는 반영하지 않습니다' }),
  // 패신저
  skchr_pasngr_1: (b) => ({ kind: 'instant', bb: { atk_scale: b['pasngr_s_1.atk_scale'], max_target: b['pasngr_s_1.max_target'] } }),
  skchr_pasngr_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: Math.round(b.duration / b.interval), type: 'arts', targets: 1 }], note: '천둥 구역의 타격 8회가 주 대상에게만 맞는 것으로 계산합니다' }),
  // 팬텀
  skchr_phatom_1: { bb: {} },
  skchr_phatom_2: (b) => ({ kind: 'deploy', durHits: b.times, bb: { atk: b.atk * (b.times + 1) / 2 }, note: '배치 후 10회 공격 동안 줄어드는 공격력 버프를 평균값으로 계산합니다' }),
  skchr_phatom_3: (b) => ({ kind: 'deploy', dur: 0, bb: {}, burst: [{ scale: b.atk_scale, targets: 'all' }] }),
  // 페넌스
  skchr_judge_1: (b) => ({ kind: 'instant', bb: {}, extra: [{ scale: b.atk_scale_2, type: 'arts' }] }),
  skchr_judge_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: 1, type: 'arts', targets: 'all' }] }),
  skchr_judge_3: OK,
  // 페페
  skchr_pepe_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_pepe_2: OK,
  skchr_pepe_3: (b) => ({ bb: { atk: b.atk + b['attack@atk'] * b['attack@max_stack_cnt'], base_attack_time: b.base_attack_time }, note: '공격력 중첩을 처음부터 최대로 계산합니다' }),
  // 프라마닉스 더 프레리타
  skchr_sbell2_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all' }] }),
  skchr_sbell2_2: (b) => ({ kind: 'permanent', bb: { atk_scale: b['attack@atk_scale_s2'] }, dot: [{ scale: b['talent@s2_magic_scale'], interval: 1, type: 'arts', targets: 'all' }] }),
  skchr_sbell2_3: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed, magic_resist_penetrate_fixed: b.magic_resist_penetrate_fixed, atk_scale: b['attack@atk_scale_s3'] } }),
  // 플레임테일
  skchr_flamtl_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: 2, targets: b.max_target }] }),
  skchr_flamtl_3: (b) => ({ bb: { atk: b.atk }, batMul: b.base_attack_time }),
  // 피아메타
  skchr_phenxi_2: (b) => ({ bb: { atk_scale: b.atk_scale }, extra: [{ scale: b.atk_scale_2 }], note: '화흔 폭발은 주 대상에게 한 번 맞는 것으로 계산합니다' }),
  skchr_phenxi_3: (b) => ({ bb: { atk_scale: b['attack@atk_scale'] }, otherScale: b['attack@atk_scale_2'] / b['attack@atk_scale'], note: '주 대상이 폭격 중심에 있다고 가정합니다' }),
  // 하루카
  skchr_haruka_2: (b) => ({ bb: {}, second: { kind: 'permanent', bb: { atk: b.atk } }, note: '치료 시 주변 적에게 주는 마법 대미지는 계산하지 않습니다' }),
  skchr_haruka_3: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk: b.atk }, note: '공중 부양 상태의 적에게 주는 지속 대미지는 계산하지 않습니다' }),
  // 헬라그
  skchr_helage_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_helage_2: (b) => ({ bb: { atk: b.atk, times: 2 } }),
  // 호시구마
  skchr_hsguma_2: { bb: {}, note: '피격 시 반격 대미지는 계산하지 않습니다' },
  skchr_hsguma_3: (b) => ({ bb: { atk: b.atk, max_target: 3 } }),
  // 호시구마 더 브리처
  skchr_hsgma2_1: (b) => ({ bb: { atk: b.atk }, note: '피격 시 반격 대미지는 계산하지 않습니다' }),
  skchr_hsgma2_2: (b) => ({ kind: 'instant', bb: { atk_scale: b['attack@atk_scale'], times: 3, max_target: 3 }, note: '투척한 방패의 지속 대미지는 계산하지 않습니다' }),
  skchr_hsgma2_3: (b) => ({ bb: { atk: b.atk, max_target: b['attack@max_target'], times: 2 }, note: '수동 종료 후의 4연 공격 상태는 반영하지 않습니다' }),
  // 혼
  skchr_horn_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_horn_2: (b) => ({ ammo: b['attack@s2.trigger_time'], bb: { atk_scale: b['attack@s2.atk_scale'] }, mode: 'splash', note: '과부하 상태는 반영하지 않습니다' }),
  skchr_horn_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time }, note: '과부하 상태는 반영하지 않습니다' }),
  // Ash
  skchr_ash_2: (b) => ({ ammo: 31, bb: { base_attack_time: b.base_attack_time, atk_scale: b['ash_s_2[atk_scale].atk_scale'] }, note: '대상이 항상 기절 상태라고 가정합니다' }),
  skchr_ash_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'all' }, { scale: b.not_hitwall_scale, targets: 'all' }], note: '고지대에 부딪히지 않은 폭파로 계산하며, 배치당 2회 제한은 반영하지 않습니다' }),
  // Ela
  skchr_ela_1: { kind: 'burst', bb: {} },
  skchr_ela_2: (b) => ({ bb: { def_penetrate_fixed: b.def_penetrate_fixed }, mode: 'splash' }),
  skchr_ela_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time }, note: '지뢰의 취약 효과는 맵에 GRZMOT 지뢰를 놓으면 계산합니다 (오퍼레이터 선택 창이나 카드에서 추가)' }),
  // Mon3tr
  skchr_monstr_1: { bb: {} }, skchr_monstr_2: { bb: {} },
  skchr_monstr_3: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, max_target: 3 }, type: 'true' }),
  // W
  skchr_cqbw_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'splash' }] }),
  skchr_cqbw_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'splash' }], note: '지뢰가 매설 즉시 주 대상 위치에서 터지는 것으로 계산합니다' }),
  skchr_cqbw_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: b.max_target }] }),

  // ══ 5성 이하 ═══════════════════════════════════════════════════════════════
  // ── 뱅가드 ──
  skchr_surfer_1: { kind: 'deploy' },
  skchr_surfer_2: { note: '방어력 탈취는 반영하지 않습니다' },
  skchr_chilc_1: NOATK, skchr_chilc_2: OK,
  skchr_ctable_1: { kind: 'deploy' },
  skchr_puzzle_2: (b) => {
    const s = b['attack@atk_scale_2'], n = Math.min(b['attack@max_cnt'], 8);
    return { bb: { attack_speed: b.attack_speed }, dot: [{ scale: s, interval: 1, type: 'arts', targets: 1, ramp: { delta: s, max: b['attack@max_cnt'] - 1 } }],
      burst: [{ scale: s * n * b['attack@duration_2'], type: 'arts', targets: 1, at: 'end' }], note: '지속 피해 중첩이 초당 1회씩 쌓인다고 보고, 스킬이 끝난 뒤 남는 16초분은 종료 시점에 한꺼번에 넣습니다' };
  },
  skchr_elysm_2: { bb: {}, noAttack: true, note: '지정한 적의 방어력 감소는 반영하지 않습니다' },
  skchr_wanqin_2: NOATK, 'skcom_assist_cost[2]': NOATK, skchr_myrtle_2: NOATK,
  skchr_sddrag_2: (b) => ({ bb: { atk: b.atk }, extra: [{ scale: b['attack@skill.atk_scale'], type: 'arts' }] }),
  skchr_fang2_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_fang2_2: (b) => ({ kind: 'deploy', bb: { atk: b.atk, max_target: 2 } }),
  skchr_grani_2: (b) => ({ bb: { atk: b.atk, max_target: 2 } }),
  skchr_wildmn_1: { kind: 'deploy' },
  skchr_makiri_1: { kind: 'burst', bb: {} },
  skchr_makiri_2: (b) => ({ bb: { atk: b['makiri_s_2[passive].atk'] } }),
  skchr_headbr_2: OK, skchr_rfalcn_2: OK, skchr_buildr_2: OK, skchr_blackd_2: OK,
  skchr_chiave_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all' }], note: '마법 저항 감소는 반영하지 않습니다' }),
  skchr_texas_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: 2, type: 'arts', targets: 'all' }] }),
  skchr_mitm_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.aoe_damage_scale, targets: 'splash' }], note: '체리 3호가 주 대상 옆에 있다고 가정합니다' }),
  skchr_mitm_2: { note: SUMMON },
  skchr_blkngt_1: { bb: {}, note: SUMMON }, skchr_blkngt_2: { kind: 'burst', bb: {}, note: SUMMON },
  skchr_bstalk_2: { bb: {}, note: SUMMON },

  // ── 가드 ──
  skchr_varkis_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 3 } }),
  skchr_varkis_2: (b) => ({ bb: { atk_scale: b['attack@s2_atk_scale'] } }),
  skchr_fuze_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: 5, targets: 'splash' }], note: '폭발 5회가 모두 주 대상에게 맞는다고 가정하며, 고지대 조건과 배치당 3회 제한은 반영하지 않습니다' }),
  skchr_savage_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: b.max_target }] }),
  skchr_chimes_2: (b) => ({ bb: { atk: b.atk }, noAttack: true, burst: [{ scale: b['attack@atk_scale'], targets: 'all', at: 'end' }], note: '공격력이 최대까지 오른 뒤 끝나는 것으로 계산합니다' }),
  skchr_quartz_2: (b) => ({ bb: { attack_speed: b.attack_speed, atk_scale: b['attack@s2_atk_scale'] } }),
  skchr_laios_1: (b) => ({ bb: { atk: b['peak_performance.atk'] }, note: 'HP가 50%보다 높다고 가정합니다' }),
  skchr_laios_2: (b) => ({ bb: {}, noAttack: true, burst: [{ scale: b.atk_scale, targets: 'all', at: 'end' }] }),
  skchr_morgan_1: OK,
  skchr_morgan_2: (b) => ({ kind: 'deploy', bb: { atk_scale: b['attack@atk_scale'] } }),
  skchr_franka_2: (b) => ({ bb: { atk: b.atk }, talentScale: b.talent_scale }),
  skchr_flameb_1: OK,
  skchr_peacok_1: (b) => ({ bb: { atk_scale: b.atk_scale * (1 + b['peacok_s_1[crit].prob'] * (b['peacok_s_1[crit].atk_scale'] - 1)) }, note: '5% 확률의 800% 공격은 기댓값으로 계산합니다' }),
  skchr_peacok_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b['success.atk_scale'] * b.prob, type: 'arts', targets: 'all' }], note: '성공 확률 50%를 기댓값으로 계산합니다' }),
  skchr_humus_1: OK,
  skchr_humus_2: (b) => ({ bb: { atk: b['humus_s_2[peak_2].peak_performance.atk'] }, note: 'HP가 80%보다 높다고 가정합니다' }),
  skchr_dagda_1: (b) => ({ bb: { atk_scale: b['attack@defensive_atk_scale'] } }),
  skchr_dagda_2: (b) => ({ bb: { atk: b.atk, times: 2, 'talent@prob': b['talent@prob'] } }),
  skchr_tiger_1: (b) => ({ bb: { atk: b.atk }, defPen: b.def_penetrate }),
  skchr_brownb_1: OK,
  skchr_jaksel_2: { bb: {}, noAttack: true, note: '회피 후 반격 대미지는 계산하지 않습니다' },
  skchr_odda_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_odda_2: OK,
  skchr_amoris_1: (b) => ({ bb: { atk_scale: b['attack@atk_scale_heavy'] }, extra: [{ scale: b['attack@atk_scale_light'], hits: 2, all: true }] }),
  skchr_amoris_2: (b) => ({ bb: { atk_scale: b['attack@atk_scale_heavy'], times: 2 }, extra: [{ scale: b['attack@atk_scale_light'], hits: 6, all: true }], note: '무작위 대상 대신 주 대상 기준으로 계산합니다' }),
  skchr_swire_1: OK, skchr_swire_2: OK, skchr_sophia_1: (b, c) => ({ bb: { attack_speed: (c.t(0)['sophia_t_1_less.attack_speed'] || 0) * b.talent_scale }, note: '저지 수 3 미만인 자신도 제1재능의 50% 효과를 받는 것으로 계산합니다' }), skchr_doberm_2: OK,
  skchr_sophia_2: (b, c) => ({ bb: { atk: b.atk, max_target: 3, attack_speed: (c.t(0).attack_speed || 0) * b.talent_scale }, note: '스킬 중 저지 수가 3이 되어 자신의 제1재능(공격 속도)을 받는 것으로 계산합니다' }),
  skchr_rdoc_1: { note: '배치당 3회 제한은 반영하지 않습니다' },
  skchr_rdoc_2: { kind: 'burst', bb: {} },
  skchr_takila_2: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], max_target: 2 }, note: '차지하지 않은 상태로 계산합니다' }),
  skchr_whitew_1: OK,
  skchr_whitew_2: (b) => ({ bb: { atk: b.atk, max_target: 2 }, noRangedPenalty: true }),
  skchr_leto_2: { noRangedPenalty: true },
  skchr_lolxh_1: (b) => ({ kind: 'permanent', bb: { attack_speed: b.attack_speed }, mode: 'all', noRangedPenalty: true, note: '전환한 뒤의 상태(주변 4칸 공격)로 계산합니다' }),
  skchr_lolxh_2: (b) => ({ bb: { atk: b.atk, max_target: 2 }, noRangedPenalty: true, note: 'HP 50% 미만인 적에게 들어가는 추가 공격은 반영하지 않습니다' }),
  skchr_frostl_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_frostl_2: OK,
  skchr_ayer_1: { type: 'arts' },
  skchr_ayer_2: { bb: {}, note: '아군이 저지 중인 적에게 주는 추가 마법 대미지는 계산하지 않습니다' },
  skchr_spikes_1: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], times: 2 } }),
  skchr_spikes_2: { type: 'arts', noRangedPenalty: true },
  skchr_catap2_1: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk_scale: b['attack@atk_magic'], times: 7.5 }, type: 'arts', mode: 'all', note: '5연·10연 공격을 평균 7.5연으로 계산하며, 배치 코스트 소모는 반영하지 않습니다' }),
  skchr_catap2_2: (b) => ({ bb: { atk: b.atk }, burst: [{ scale: b['attack@extra_physic_atk_scale'], type: 'phys', targets: 'all', at: 'end' }, { scale: b['attack@extra_magic_atk_scale'], type: 'arts', targets: 'all', at: 'end' }], note: '장비응변은 스킬이 끝날 때 충전 1회분으로 한 번 쓰는 것으로 계산합니다' }),
  skchr_hadiya_1: (b) => ({ bb: { atk: b['extra.atk'] }, note: '장비응변을 항상 쓴다고 가정합니다 (배치 코스트 소모 미반영)' }),
  skchr_hadiya_2: { note: '장비응변으로 늘어나는 지속 시간은 반영하지 않습니다' },
  skchr_noirc2_1: (b) => ({ bb: {}, noAttack: true, burst: [{ scale: b.multi_atk_scale, hits: b.multi_times, targets: 1 }], note: '스킬마다 반격이 한 번 나간다고 가정하며, 처치 시 재발동은 반영하지 않습니다' }),
  skchr_noirc2_2: (b) => ({ bb: {}, noAttack: true, burst: [{ scale: b.multi_atk_scale, hits: b.multi_times, targets: 1 }] }),
  skchr_akafyu_2: OK,
  skchr_utage_1: NOATK,
  skchr_utage_2: (b) => ({ kind: 'deploy', dur: b.duration, bb: { atk: b.atk }, type: 'arts' }),
  skchr_graceb_1: (b) => ({ bb: { atk_scale: b['attack@atk_scale'], times: 2 }, note: ELEMENT }),
  skchr_graceb_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: 3, targets: b.max_target, eleConvert: true }], note: ELEMENT }),
  skchr_crow_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_crow_2: { note: 'HP 50% 미만인 적에 대한 추가 공격력은 반영하지 않습니다' },
  skchr_highmo_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_highmo_2: OK,
  skchr_bibeak_1: (b) => ({ bb: { atk_scale: b.atk_scale }, note: '전방의 다른 적에게 주는 마법 대미지는 계산하지 않습니다' }),
  skchr_bibeak_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: b.max_target }] }),
  skchr_tachak_1: (b) => ({ kind: 'burst', useAttack: true, bb: {}, burst: [{ scale: b.atk_scale, hits: b.projectile_delay_time, type: 'arts', targets: 'splash', zone: { defIgnore: b.def_penetrate_fixed, dur: b.projectile_delay_time } }], note: '연소 구역 6초분의 피해를 발동 순간에 한꺼번에 넣습니다. 구역이 남아 있는 6초 동안 그 안의 적을 공격하면 방어력 200을 무시합니다' }),
  skchr_tachak_2: OK,
  skchr_cutter_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: b.times, targets: 1 }], note: '비도가 모두 주 대상에게 맞는 것으로 계산합니다' }),
  skchr_cutter_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: b.max_target }], note: '공중 유닛 대상 2배는 반영하지 않습니다' }),
  skchr_frncat_1: OK,
  skchr_astesi_2: (b) => ({ bb: { atk: b.atk, max_target: 2 } }),

  // ── 디펜더 ──
  skchr_aprot2_2: { note: '6연 공격이 모두 주 대상에게 들어가는 것으로 계산합니다' },
  skchr_asbest_1: { bb: {} },
  skchr_asbest_2: { mode: 'splash' },
  skchr_durnar_2: (b) => ({ bb: { atk: b.atk, max_target: 3 } }),
  skchr_pianst_2: (b) => ({ bb: { atk: b.atk * b.max_stack_cnt }, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all', at: 'end' }], note: '피격 중첩이 최대(10회)인 상태로 계산합니다' }),
  skchr_cement_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'all' }] }),
  skchr_cement_2: OK, skchr_aurora_1: OK,
  skchr_aurora_2: (b) => ({ kind: 'ammo', ammo: 9, bb: { atk: b.atk, base_attack_time: b.base_attack_time, atk_scale: (2 + b.atk_scale) / 3 }, note: '세 번에 한 번 빙결 상태의 적을 때린다고 보고 평균 배율로 계산합니다' }),
  skchr_firwhl_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, extra: [{ scale: b['burn.atk_scale'], type: 'arts', hits: b.burn_duration }] }),
  skchr_firwhl_2: (b) => ({ bb: {}, dot: [{ scale: b['burn.atk_scale'], interval: 1, type: 'arts', targets: 'splash' }], note: '연소 구역이 스킬 내내 주 대상 주변에 깔려 있다고 계산합니다 (종료 후 남는 시간 제외)' }),
  skchr_nearl_1: OK, skchr_baslin_1: OK, skchr_sunbr_1: OK, skchr_hmau_1: OK,
  skchr_baslin_2: NOATK, skchr_sensi_1: NOATK, skchr_sensi_2: NOATK, skchr_hmau_2: NOATK, skchr_sunbr_2: NOATK,
  skchr_cairn_2: (b) => ({ kind: 'timed', dur: b.buff_duration, bb: {}, dot: [{ scale: b.atk_scale, interval: 1, type: 'arts', targets: 'all', ele: { atk: b.ep_damage_ratio } }], note: ELEMENT }),
  skchr_tanya_1: OK, skchr_philae_1: OK,
  skchr_tanya_2: { bb: {}, note: ELEMENT },
  skchr_philae_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: b.aoe_cd, type: 'arts', targets: 'all', ele: { atk: b.ep_damage_ratio } }], note: '2초마다 피격된다고 가정합니다. ' + ELEMENT }),
  skchr_bison_2: NOATK, skchr_zebra_2: NOATK, skchr_snakek_2: NOATK,
  skchr_moeshd_1: OK, skchr_zebra_1: OK,
  skchr_moeshd_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'all' }] }),
  skchr_bubble_2: { bb: {}, noAttack: true, note: '피격 시 반격 대미지는 계산하지 않습니다' },
  skchr_liskam_2: { type: 'arts' },
  skchr_udflow_2: OK,
  skchr_blitz_1: { kind: 'none', na: '대미지를 주지 않는 스킬입니다' },
  skchr_blitz_2: (b) => ({ bb: { attack_speed: b.attack_speed, atk_scale: (1 + 0.65 * b.talent_scale) / 1.65 }, burst: [{ scale: b.atk_scale, targets: 'all' }] }),
  skchr_hpsts_2: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, max_target: 2 } }),
  skchr_branch_1: OK,
  skchr_branch_2: (b) => ({ bb: { atk: b.atk, max_target: 3 } }),
  skchr_luton_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.magic_atk_scale, interval: b.interval, type: 'arts', targets: 'all' }] }),

  // ── 스나이퍼 ──
  skchr_bdhkgt_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: b.interval, type: 'phys', targets: 'splash' }] }),
  skchr_catap_1: OK,
  skchr_meteo_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'splash' }], note: '방어력 감소 디버프는 반영하지 않습니다' }),
  skchr_yuki_2: { type: 'arts', note: '수리검이 대상마다 한 번 피해를 주는 것으로 계산합니다' },
  skchr_greyy2_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: Math.floor(b.projectile_delay_time / b.interval), type: 'arts', targets: 'splash' }], note: '뇌전구의 12초분 피해를 발동 순간에 한꺼번에 넣습니다' }),
  skchr_melnte_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'all' }], note: '거리에 따른 대미지 감소는 반영하지 않습니다' }),
  skchr_prove_1: { note: '목표의 남은 HP에 따른 공격력 증가는 반영하지 않습니다' },
  skchr_swllow_1: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_kroos2_2: (b) => ({ bb: { base_attack_time: b.base_attack_time, times: 10 / 3 }, note: '32회 명중까지 약 10초가 걸린다고 보고 2연·4연 사격을 평균해 계산합니다' }),
  skchr_bluep_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, max_target: 2 } }),
  skchr_bluep_2: (b) => ({ bb: { atk: b.atk, max_target: 3 }, extra: [{ scale: 1 }] }),
  skchr_aprl_2: { kind: 'deploy' },
  skchr_platnm_2: { kind: 'permanent' },
  skchr_shotst_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, note: '방어력 감소 디버프는 반영하지 않습니다' }),
  skchr_shotst_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 5 }], note: '방어력 감소 디버프는 반영하지 않습니다' }),
  skchr_mm_2: OK, skchr_jesica_2: OK,
  skchr_snhunt_2: (b) => ({ bb: { atk_scale: b.atk_scale_2, times: 2 }, note: '허수아비는 움직이지 않으므로 260% 배율로 계산합니다' }),
  skchr_coldst_2: (b) => ({ bb: { atk: b.atk }, note: '재장전 딜레이 증가는 반영하지 않습니다' }),
  skchr_lunacu_2: OK,
  skchr_milu_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: b.max_cnt }], note: '폭탄이 서로 다른 적에게 하나씩 떨어진다고 보고, 폭발 범위가 겹치는 것은 반영하지 않습니다' }),
  skchr_brigid_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, note: '투사체의 튕김은 반영하지 않습니다' }),
  skchr_brigid_2: (b) => ({ bb: { atk: b.atk }, extra: [{ scale: b['attack@cut_scale'], hits: 4 }] }),
  skchr_caper_2: (b) => ({ bb: { atk: b.atk, times: 2 } }),
  skchr_aosta_2: { note: '재능 대미지 2배는 반영하지 않습니다' },
  skchr_kichi_1: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk: b.atk * b.max_stack_cnt }, note: '공격력 중첩이 최대(4회)인 상태로 계산합니다' }),
  skchr_kichi_2: OK,
  skchr_excu_1: { frontAll: true },
  skchr_excu_2: (b) => ({ bb: { base_attack_time: b.base_attack_time, times: 2 } }),
  skchr_pinecn_1: OK,
  skchr_pinecn_2: (b) => ({ bb: { atk: b['pinecn_s_2[a].atk'] }, second: { bb: { atk: b['pinecn_s_2[b].atk'] } }, note: '세 번째 발동부터 더 오르는 공격력은 반영하지 않습니다' }),
  skchr_ju_1: (b) => ({ bb: { atk_scale: b.atk_scale_s1 }, note: 'HP가 50%보다 높은 적을 목표에서 빼는 조건은 반영하지 않습니다' }),
  skchr_ju_2: (b) => ({ bb: { atk: b.atk, max_target: b['attack@max_target_s2'] }, note: 'HP 50% 미만인 적에게 한 번 들어가는 추가 대미지는 계산하지 않습니다' }),
  skchr_toddi_1: (b) => ({ eDef: -b.def, note: '표기한 적의 방어력 감소는 자신의 공격에만 반영합니다' }),
  skchr_toddi_2: (b) => ({ extra: [{ scale: b['attack@splash_atk_scale'] }], note: '지연 폭발은 주 대상에게만 들어가는 것으로 계산합니다' }),
  skchr_totter_2: (b, c) => ({ bb: { attack_speed: b.attack_speed, max_target: b['attack@s2n.max_target'], atk_scale: c.n <= 1 ? b['attack@s2c.atk_scale'] : 1 } }),

  // ── 캐스터 ──
  skchr_aroma_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, note: '공중 적 추가 대미지는 반영하지 않습니다' }),
  skchr_aroma_2: (b) => ({ bb: { atk: b.atk }, note: '착지 시 대미지는 계산하지 않습니다' }),
  skchr_serum_2: OK,
  skchr_akkord_2: { note: '다른 오퍼레이터 위치에서 터지는 소리 폭발은 계산하지 않습니다' },
  skchr_halo_1: (b) => ({ bb: { atk_scale: b.atk_scale }, note: '동시에 공격하는 2개 중 하나의 튕김만 계산합니다' }),
  skchr_nightm_1: { bb: {} },
  skchr_nightm_2: { kind: 'none', na: '이동 거리에 비례하는 대미지라 허수아비로는 계산할 수 없습니다' },
  skchr_qanik_1: OK,
  skchr_qanik_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.trigger_atk_scale, interval: b.interval, type: 'arts', targets: b.max_target }], burst: [{ scale: b.critical_damage_scale, type: 'arts', targets: b.max_target, at: 'end' }] }),
  skchr_tomimi_2: (b) => ({ bb: { atk_scale: (2 + b['attack@tomimi_s_2.atk_scale']) / 3 }, note: '세 효과가 고르게 나온다고 보고 평균 배율로 계산하며, 광역 판정은 반영하지 않습니다' }),
  skchr_rockr_2: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed }, fMaxMul: b.scale, note: '스킬 종료 후 기절은 반영하지 않습니다' }),
  skchr_malist_2: (b) => ({ bb: { atk_scale: b.atk_scale, times: 2 } }),
  skchr_kjera_2: (b) => ({ bb: { atk: b.atk }, drones: b['attack@cnt'] }),
  skchr_cammou_2: (b) => ({ bb: { atk: b.atk } }),
  skchr_delphn_1: (b) => ({ bb: { atk_scale: b['attack@atk_scale'] }, batMul: b.base_attack_time }),
  skchr_hamoni_1: (b) => ({ bb: { atk_scale: b['attack@atk_scale'] }, batMul: b.base_attack_time }),
  skchr_iris_1: (b) => ({ bb: { atk_scale: b['attack@atk_scale'] }, batMul: b.base_attack_time }),
  skchr_indigo_1: (b) => ({ bb: { atk_scale: b['attack@atk_scale'] }, batMul: 1 + b.base_attack_time }),
  skchr_delphn_2: (b) => ({ bb: { atk: b.atk }, dot: [{ scale: b.damage_addition, interval: 1, type: 'arts', targets: 1, ramp: { delta: b.damage_addition, max: 3 } }], note: '지속 피해 중첩은 초당 1회씩 쌓이는 것으로 계산합니다' }),
  skchr_hamoni_2: (b) => ({ bb: {}, batMul: b.base_attack_time, dot: [{ scale: 0, flat: b.damage_value, interval: 1, type: 'arts', targets: 'all' }], note: '범위 안의 적이 모두 수역 위에 있다고 가정하며, 저지당한 적만 공격하는 조건은 반영하지 않습니다' }),
  skchr_indigo_2: (b) => ({ bb: {}, batMul: b.base_attack_time, dot: [{ scale: b['indigo_s_2[damage].atk_scale'], interval: b['indigo_s_2[damage].interval'], type: 'arts', targets: 'all' }], note: '범위 안의 적이 모두 속박 상태라고 가정합니다' }),
  skchr_iris_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: b.max_target }], note: '적이 깨어날 때의 대미지를 발동 순간에 넣습니다' }),
  skchr_kaitou_1: { note: ELEMENT }, skchr_christ_1: { note: ELEMENT }, skchr_warmy_1: { note: ELEMENT },
  skchr_kaitou_2: (b) => ({ bb: { attack_speed: b.attack_speed, max_target: 2 }, note: ELEMENT }),
  skchr_christ_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: b.interval, type: 'arts', targets: 'splash', eleBonus: b.atk_scale_ep }], note: ELEMENT }),
  skchr_warmy_2: (b) => ({ bb: { atk: b.atk, base_attack_time: b.base_attack_time, max_target: 2 }, note: '차지하지 않은 상태로 계산합니다. ' + ELEMENT }),
  skchr_tecno_2: { note: SUMMON },
  skchr_lava2_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: b.interval, type: 'arts', targets: 'all' }], note: '공격 범위 안의 적이 고리 하나에 맞는 것으로 계산합니다' }),
  skchr_lionhd_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all' }], note: '마법 저항 감소는 반영하지 않습니다' }),
  skchr_liesel_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_liesel_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: b.max_target_cnt }, { scale: b['liesel_s_2[dot].atk_scale'], hits: b['liesel_s_2[dot].duration'], type: 'arts', targets: b.max_target_cnt }], note: '6초 지속 피해를 발동 순간에 한꺼번에 넣으며, 스플래시는 반영하지 않습니다' }),
  skchr_sntlla_2: { note: '고드름이 항상 주 대상 위치에 떨어진다고 계산합니다' },
  skchr_greyy_2: OK,
  skchr_fmout_2: (b) => ({ bb: { atk: b.atk }, mode: 'all', note: '종료 후 10초간 공격 중지는 반영하지 않습니다' }),
  skchr_mint_2: (b) => ({ bb: { atk_scale: b['attack@atk_scale'] }, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all', at: 'end' }] }),
  skchr_beewax_2: (b) => ({ bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all' }], note: '첨탑이 범위 안의 적 옆에 소환된다고 가정합니다' }),

  // ── 서포터 ──
  skchr_ncdeer_1: ABJURER, skchr_ncdeer_2: ABJURER, skchr_xingzh_2: ABJURER, skchr_tknogi_1: ABJURER, skchr_tknogi_2: ABJURER,
  skchr_quercu_1: ABJURER, skchr_quercu_2: ABJURER,
  skchr_xingzh_1: { kind: 'burst', bb: {} }, skchr_flwr2_1: { kind: 'burst', bb: {} },
  skchr_flwr2_2: { kind: 'deploy', bb: {}, noAttack: true, note: '배치 직후 한 번 발동해 그동안 아군을 치료하는 것으로 계산합니다' },
  skchr_dolris_1: { bb: {} }, skchr_sora_1: { bb: {} }, skchr_sora_2: { bb: {} }, skchr_heidi_1: { bb: {} }, skchr_heidi_2: { bb: {} },
  skchr_dolris_2: (b, c) => ({ bb: {}, noAttack: true, dot: [{ scale: b['attack@atk_scale'] + (c.t(1).atk_scale || 0), interval: b.interval, type: 'arts', targets: 1 }], note: '자신도 Ave Mujica 멤버이므로 제2재능의 추가 마법 대미지가 붙는 것으로 계산합니다' }),
  skchr_alanna_1: { bb: {} }, skchr_alanna_2: OK, skchr_windft_2: OK,
  skchr_windft_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, mode: 'all' }),
  skchr_cathy_1: (b) => ({ bb: { atk: b.s1_atk } }),
  skchr_cathy_2: NOATK, skchr_robrta_2: NOATK,
  skchr_threye_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, note: ELEMENT }),
  skchr_threye_2: (b) => ({ bb: { attack_speed: b.attack_speed, max_target: 2 }, note: ELEMENT }),
  skchr_bobb_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, note: ELEMENT }),
  skchr_bobb_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b['attack@atk_scale'], interval: 1, type: 'arts', targets: 'splash', ele: { atk: b['attack@ep_damage_ratio'] } }], note: ELEMENT }),
  skchr_botany_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, note: ELEMENT }),
  skchr_botany_2: (b) => ({ bb: { max_target: 2 }, extra: [{ scale: b['attack@extra_atk_scale'], type: 'phys', all: true }], note: ELEMENT }),
  skchr_grabds_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, max_target: 2 } }),
  skchr_glacus_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b['atk_scale[normal]'], type: 'arts', targets: 'all' }], note: '[드론] 대상 2배는 반영하지 않습니다' }),
  skchr_provs_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_provs_2: (b) => ({ bb: { base_attack_time: b.base_attack_time }, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all' }] }),
  skchr_skgoat_2: NOATK,
  skchr_podego_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: b.projectile_delay_time, type: 'arts', targets: 'splash' }], note: '포자 범위 6초분을 발동 순간에 한꺼번에 넣습니다' }),
  skchr_otter_1: { bb: {} },
  skchr_otter_2: { kind: 'burst', bb: {}, note: SUMMON },
  skchr_lasher_2: { bb: {}, note: SUMMON }, skchr_folivo_2: { bb: {}, note: SUMMON }, skchr_deepcl_2: { bb: {} },
  skchr_pedro_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale, max_target: 2 }, note: '표식의 추가 마법 대미지(아군의 마법 타격 시 발동)는 계산하지 않습니다' }),
  skchr_pedro_2: { kind: 'burst', bb: {} },
  skchr_haini_2: OK, skchr_vodfox_1: OK,
  skchr_slbell_1: { bb: { max_target: 2 } },
  skchr_slbell_2: (b) => ({ bb: {}, eDef: -b.def, eRes: -b.magic_resistance, note: '적 방어력·마법 저항 감소는 자신의 공격에만 반영합니다' }),

  // ── 스페셜리스트 ──
  skchr_tinman_1: (b, c) => ({ kind: 'burst', useAttack: true, bb: {}, burst: [{ scale: b.atk_scale * (c.t(1)['skill@damage_scale'] || 1), hits: b.projectile_delay_time, type: 'arts', targets: 'splash' }], note: '연금 유닛의 10초분 피해를 발동 순간에 한꺼번에 넣습니다' }),
  skchr_tinman_2: (b, c) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale * (c.t(1)['skill@damage_scale'] || 1), hits: b.projectile_delay_time, type: 'arts', targets: 'splash' }], note: '연금 유닛의 15초분 피해(초당 1회로 봄)를 발동 순간에 한꺼번에 넣습니다' }),
  skchr_bena_1: (b) => ({ bb: { atk: b.atk }, defPen: b.def_penetrate }),
  skchr_bena_2: OK,
  skchr_mortis_2: (b) => ({ bb: { base_attack_time: b.base_attack_time, atk_scale: b['attack@atk_scale'], times: 3 }, type: 'arts', note: '3연 공격이 모두 주 대상에게 들어가는 것으로 계산합니다' }),
  skchr_kazema_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale } }),
  skchr_kazema_2: { note: SUMMON },
  skchr_iana_1: { bb: {}, note: '<대역> 전환 시 대미지는 계산하지 않습니다' },
  skchr_iana_2: { note: '<대역>으로 전환한 뒤의 능력치 차이는 반영하지 않습니다' },
  skchr_vrdant_2: OK, skchr_gravel_2: OK,
  skchr_red_1: { kind: 'deploy' },
  skchr_red_2: (b) => ({ kind: 'deploy', bb: {}, burst: [{ scale: b.atk_scale, targets: 'all' }] }),
  skchr_waaifu_1: (b) => ({ kind: 'deploy', bb: { atk: b['waaifu_s_1[self].atk'] } }),
  skchr_waaifu_2: (b) => ({ kind: 'deploy', bb: {}, burst: [{ scale: b.atk_scale, targets: 'all' }] }),
  skchr_kafka_1: (b) => ({ kind: 'deploy', dur: b.duration, bb: {}, noAttack: true, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all', at: 'end' }] }),
  skchr_kafka_2: (b) => ({ kind: 'deploy', dur: b.duration, bb: {}, type: 'arts', burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all' }], note: '이후 15초간의 지속 마법 대미지는 일반 공격이 마법 대미지로 바뀌는 것으로 계산합니다' }),
  skchr_spuria_1: { kind: 'deploy' }, skchr_spuria_2: OK,
  skchr_almond_1: OK,
  skchr_almond_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: b.hit_interval, targets: 1 }] }),
  skchr_snsant_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'splash' }] }),
  skchr_slchan_1: { type: 'arts' },
  skchr_slchan_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'true', targets: b.max_target }] }),
  skchr_rope_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: b.max_target }] }),
  skchr_nothin_1: { kind: 'none', na: 'HP 조건으로 발동하는 생존 스킬입니다' },
  skchr_nothin_2: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed / 3 }, note: '무작위 효과 3종 중 공격 속도 증가는 기댓값(1/3)으로 계산합니다' }),
  skchr_talr_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: 1, targets: b.max_target }] }),
  skchr_strong_1: OK, skchr_strong_2: OK,
  skchr_forcer_1: { kind: 'instant', bb: {} },
  skchr_forcer_2: { kind: 'none', na: '대미지를 주지 않는 스킬입니다' },
  skchr_panda_1: { kind: 'instant', bb: {} },
  skchr_panda_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'splash' }] }),
  skchr_sqrrel_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'all' }] }),
  skchr_tippi_1: OK,
  skchr_tippi_2: (b) => ({ bb: { atk: b.atk, times: 3 } }),
  skchr_ctrail_1: (b) => ({ kind: 'deploy', bb: { atk: b.atk } }),
  skchr_ctrail_2: (b) => ({ bb: { atk: b.atk, max_target: 2 } }),
  skchr_skybx_1: (b) => ({ kind: 'instant', bb: { atk_scale: b.atk_scale }, mode: 'splash' }),
  skchr_tmoris_1: (b) => ({ bb: {}, noAttack: true, burst: [{ scale: b.atk_scale, hits: b.times, type: 'arts', targets: 'all' }] }),
  skchr_tmoris_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b['attack@atk_scale'], interval: 1, type: 'arts', targets: 'all' }] }),
  skchr_kirara_1: (b) => ({ bb: {}, extra: [{ scale: b['kirara_s_1.atk_scale'], type: 'arts', all: true }] }),
  skchr_kirara_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b['attack@atk_scale'], interval: 1, type: 'arts', targets: 'all' }] }),
  skchr_ethan_1: (b) => ({ bb: {}, extra: [{ scale: 0, flat: b['attack@poison_damage'] * Math.min(b['attack@duration'], 3.5), type: 'arts', all: true }], note: '독 피해는 공격 주기(3.5초)마다 갱신되는 것으로 계산합니다' }),
  skchr_ethan_2: OK,
  skchr_robin_1: TRAP, skchr_robin_2: TRAP, skchr_wulfen_1: TRAP, skchr_wulfen_2: TRAP, skchr_rfrost_1: TRAP, skchr_rfrost_2: TRAP,

  // ── 메딕 (치유량은 계산하지 않으므로 대미지에 영향이 있는 것만 따로 적는다) ──
  skchr_turdus_1: OK, skchr_turdus_2: OK, skchr_peper_2: OK, skchr_papyrs_1: OK, skchr_papyrs_2: OK, skchr_nowell_2: OK,
  skchr_ceylon_1: OK, skchr_ceylon_2: OK, skchr_whispr_1: OK, skchr_whispr_2: OK, skchr_reckpr_1: OK, skchr_reckpr_2: OK,
  skchr_silent_2: OK, skchr_bldsk_1: OK, skchr_bldsk_2: OK, skchr_tuye_1: OK, skchr_tuye_2: OK, skchr_rosesa_1: OK, skchr_rosesa_2: OK,
  skchr_breeze_2: OK, skchr_mberry_1: OK, skchr_mberry_2: OK, skchr_harold_2: OK, skchr_glider_1: OK, skchr_taraxa_1: OK, skchr_taraxa_2: OK,
  skchr_ccheal_1: OK, skchr_ccheal_2: OK, skchr_myrrh_1: OK, skchr_susuro_2: OK, skchr_chnut_1: OK, skchr_chnut_2: OK,
  skchr_hbisc2_2: (b) => ({ bb: {}, noAttack: true, dot: [{ scale: b.atk_scale, interval: 1, type: 'arts', targets: b.max_target }] }),
  skchr_vendla_2: (b) => ({ bb: { atk: b.atk }, note: '아군 피격 시 반격 대미지는 계산하지 않습니다' }),
  skchr_folnic_2: (b) => ({ bb: { atk_scale: b['attack@atk_scale'] }, type: 'arts' }),
};

// ══ 소환물 ═══════════════════════════════════════════════════════════════════
// TOKEN_BASE: 소환물 id → 늘 적용되는 성질
//   always(상시 수치) · mode · idle(주인의 스킬 중에만 존재) · own(주인과 같은 스킬을 제 SP 로 따로 씀) · inspire(주인 공격력의 일부를 받는 재능 이름) · note
// TOKEN_FX: 주인의 스킬 id → (b, c, 소환물 id) => 주인의 스킬이 켜져 있는 동안 소환물에 적용할 명세 (없으면 변화 없음)
//   burst/dot/extra 에 owner: true 를 주면 소환물이 아니라 주인의 공격력으로 계산한다
const TRAP_NOTE = '허수아비는 움직이지 않으므로, 놓인 함정이 전투 시작 때 한 번씩 발동하고 그 뒤로는 스킬로 함정을 얻을 때마다 차례로 다시 발동하는 것으로 계산합니다. 대상은 함정과 맞닿은(광역 함정은 주변 8칸) 허수아비입니다. 함정이 거는 방어력 감소는 걸려 있는 동안 모든 오퍼레이터에게 적용됩니다';
const TRAP_BASE = { trap: true, idle: true, note: TRAP_NOTE };
export const TOKEN_BASE = {
  token_10033_ela_grzmot: { ...TRAP_BASE, note: TRAP_NOTE + ' · 지뢰는 대미지 없이 효과만 겁니다. 3스킬의 취약은 걸려 있는 동안 모든 오퍼레이터의 대미지에 적용되고(전투 조건의 취약과는 큰 쪽만), 지뢰 효과를 받은 대상에게는 Ela 의 \'불스아이\'가 확정 발동합니다. 2·3스킬의 지뢰는 스킬이 끝날 때 얻습니다' },
  token_10025_doroth_recttp: TRAP_BASE, token_10013_robin_mine: TRAP_BASE, token_10016_rfrost_mine: TRAP_BASE, token_10044_wulfen_mine: TRAP_BASE,
  token_10064_wang_stone1: { ...TRAP_BASE, note: TRAP_NOTE + ' · 바둑돌은 다른 바둑돌과 맞닿게 놓아야 활성화되며, 같은 직선으로 이어진 다른 바둑돌 하나마다 수읽기 보너스가 붙습니다 (최대 3)' },
  token_10014_bstalk_crab: {},
  token_10001_deepcl_tentac: {},
  token_10021_blkngt_hypnos: {},
  token_10037_mitm_trshrb: {},
  token_10042_tecno_puppet: { note: '적을 처치해야 생기는 소환물입니다. 놓인 동안 계속 공격하는 것으로 계산합니다' },
  token_10004_otter_motter: {},
  token_10010_folivo_car: {},
  token_10036_lasher_mcbird: {},
  token_10022_kazema_shadow: { idle: true, note: '스킬 중에만 공격합니다. 등장할 때의 마법 대미지(재능)는 계산하지 않습니다' },
  token_10026_bgsnow_subbow: { own: true, note: '파죰카와 같은 스킬을 따로 씁니다. 25초 지속 시간과 방어력 감소 재능은 반영하지 않습니다' },
  token_10028_vigil_wolf: { always: { times: 3, def_penetrate_fixed: 200 }, note: "'그림자 늑대' 3마리(3회 타격)이고 적을 저지 중이라고 가정합니다" },
  token_10015_dusk_drgn: { idle: true, note: '3스킬 중에만 있는 것으로 계산하며, 25초 지속 시간은 반영하지 않습니다' },
  token_10043_necras_skeltn: { note: '적을 처치해야 생기는 소환물입니다. 강화 단계와 3스킬의 특수 형태는 반영하지 않습니다' },
  token_10005_mgllan_drone2: {},
  token_10005_mgllan_drone3: { mode: 'splash' },
  token_10051_radian_tower1: { inspire: '화이팅~' },
  token_10052_radian_tower2: { inspire: '화이팅~', note: '탄환이 항상 주 대상에게 맞는 것으로 계산합니다' },
  token_10053_radian_tower3: { inspire: '화이팅~', note: '소환물끼리의 협동 공격은 계산하지 않습니다' },
  token_10020_ling_soul1: {},
  token_10020_ling_soul2: {},
  token_10020_ling_soul3: { always: { max_target: 2 }, note: '기본 형태 기준입니다 (상급 형태 미반영)' },
  token_10007_phatom_twin: { own: true },
  token_10009_weedy_cannon: { note: '20초 지속 시간은 반영하지 않습니다' },
  token_10002_kalts_mon3tr: {},
  token_10069_mcnist_mcgraf: { note: '30초 지속 시간과 시간에 따른 공격력 감소는 반영하지 않습니다' },
  token_10040_siege2_vlion: { idle: true, note: '3스킬 중에만 공격하는 것으로 계산합니다' },
  token_10063_buddy_bddg: { note: '배치 시 참격(공격력의 200%)은 계산하지 않습니다' },
};
export const TOKEN_FX = {
  // 함정: gain = 스킬 한 번에 얻는(다시 발동하는) 함정 수 · onEnd = 스킬이 끝날 때 얻음 · mark = 발동 시 대상에게 거는 효과 { v: 취약 비율, dur: 초 }
  skchr_ela_1: (b) => ({ kind: 'burst', bb: {}, mark: { v: 0, dur: b.duration, targets: 'all' } }),
  skchr_ela_2: (b) => ({ kind: 'burst', onEnd: true, bb: {}, mark: { v: 0, dur: b.stun, targets: 'all' } }),
  skchr_ela_3: (b) => ({ kind: 'burst', onEnd: true, gain: b.cnt, bb: {}, mark: { v: b.damage_scale - 1, dur: b.sluggish, targets: 'all' } }),
  skchr_robin_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'phys', owner: true }] }),
  skchr_robin_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'phys', owner: true }] }),
  skchr_rfrost_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'phys', owner: true }] }),
  skchr_rfrost_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.trap_atk_scale, type: 'phys', owner: true }, { scale: b.atk_scale, hits: b.times, type: 'phys', owner: true }], note: '대상이 Frost 의 공격 범위 안에 있어 3회 추가 공격이 들어간다고 가정합니다' }),
  skchr_wulfen_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'phys', targets: 'all', owner: true }] }),
  skchr_wulfen_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, hits: 2, type: 'phys', targets: 'all', owner: true }], mark: { def: -b.def, dur: b.duration, targets: 'all' } }),
  skchr_doroth_1: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'phys', owner: true }], mark: { def: -b.def, dur: b.duration } }),
  skchr_doroth_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'phys', targets: 'all', owner: true }] }),
  skchr_doroth_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all', owner: true }] }),
  skchr_wang_1: (b) => ({ kind: 'burst', gain: b.cnt, bb: {}, tick: { scale: b['attack@atk_scale'], n: Math.floor(b['attack@sluggish']), type: 'arts' } }),
  skchr_wang_2: (b) => ({ kind: 'burst', gain: b.cnt, bb: {}, burst: [{ scale: b['attack@atk_scale'], type: 'arts', targets: 'all', owner: true }] }),
  skchr_wang_3: (b) => ({ kind: 'burst', gain: b.cnt + b.trigger_time, bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'all', owner: true }], note: '스킬마다 바둑돌 28개(즉시 8 + 탄약 20)가 놓인 자리에 차례로 다시 놓여 발동하는 것으로 계산합니다. 공격을 멈추는 시간은 조작에 달려 있어 반영하지 않습니다' }),
  skchr_deepcl_1: (b) => ({ bb: { atk: b.atk } }),
  skchr_blkngt_1: (b) => ({ kind: 'timed', dur: 20, delay: 10, bb: { atk: b['blkngt_hypnos_s_1[rage].atk'], attack_speed: b['blkngt_hypnos_s_1[rage].attack_speed'] * 100 }, note: '10초 잠든 뒤 10초간 강화되는 것으로 계산합니다' }),
  skchr_blkngt_2: (b) => ({ kind: 'timed', dur: b['blkngt_s_2.duration'], bb: { atk_scale: b['blkngt_s_2.atk_scale'] }, type: 'arts', mode: 'splash', note: '대상이 수면 상태라고 가정합니다' }),
  skchr_mitm_2: { bb: {}, noAttack: true },
  skchr_tecno_2: (b) => ({ bb: { attack_speed: b['tecno_s_2[token][mode].attack_speed'] }, note: '원거리 공격으로 바뀌는 사거리 변화는 반영하지 않습니다' }),
  skchr_otter_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'splash', owner: true }], note: '기폭 뒤 회수·재배치에 걸리는 시간은 반영하지 않습니다' }),
  skchr_folivo_1: (b) => ({ bb: { atk: b.atk } }),
  skchr_folivo_2: (b) => ({ bb: { atk: b.atk }, note: '종료 후 5초 기절은 반영하지 않습니다' }),
  skchr_lasher_1: (b) => ({ bb: { attack_speed: b.attack_speed } }),
  skchr_lasher_2: (b) => ({ bb: { atk: b.atk } }),
  skchr_vigil_2: (b) => ({ kind: 'instant', bb: { atk_scale: b['vigil_wolf_s_2.atk_scale'] } }),
  skchr_vigil_3: (b) => ({ bb: {}, extra: [{ scale: b['attack@vigil_s_3.atk_scale'], type: 'arts', hits: 3, owner: true }], note: '추가 마법 대미지가 타격마다(3회) 들어가는 것으로 계산합니다' }),
  skchr_mgllan_2: (b) => ({ bb: { attack_speed: b.attack_speed }, mode: 'splash' }),
  skchr_mgllan_3: (b) => ({ bb: { atk: b.atk } }),
  skchr_radian_2: (b) => ({ bb: { atk: b.atk, times: 3 } }),
  skchr_radian_3: (b) => ({ bb: { atk: b.atk, damage_scale: b.damage_scale } }),
  skchr_ling_1: (b) => ({ bb: { atk: b.atk, attack_speed: b.attack_speed }, type: 'arts' }),
  skchr_ling_2: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: b.value }] }),
  skchr_ling_3: (b) => ({ bb: { atk: b.atk }, dot: [{ scale: b.atk_scale, interval: b.interval, type: 'arts', targets: 'all', owner: true }], note: '주변 4칸 피해는 소환물의 공격 범위 안 적에게 들어가는 것으로 계산합니다' }),
  skchr_weedy_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, type: 'arts', targets: 'splash' }], note: '위디 주변 4칸에 놓여 함께 발사한다고 가정하며, 밀려난 거리 비례 트루 대미지는 계산하지 않습니다' }),
  skchr_kalts_2: (b) => ({ bb: { atk: b['attack@atk'], max_target: 3 } }),
  skchr_kalts_3: (b) => ({ bb: { atk: b['attack@atk'] / 2 }, type: 'true', note: '공격력 +260%가 0%까지 줄어드는 것을 평균(+130%)으로 계산합니다' }),
  skchr_mcnist_3: (b) => ({ kind: 'burst', bb: {}, burst: [{ scale: b.atk_scale, targets: 'all', owner: true }], note: '돌진이 공격 범위 안의 적에게 바로 닿는다고 가정합니다' }),
};

/**
 * 원소 손상·원소 대미지. 오퍼 이름 → (t, b, k) => 명세
 *   t(i): i번째 재능 수치, b: 고른 스킬 수치, k: 스킬 순번(0부터, 없으면 -1)
 * 명세: type 'dark'(쇠약) | 'nerve'(신경) | 'fire'(소각) | 'water'(침식) | 'rage'(광란)
 *   hit   공격이 맞을 때 쌓는 손상 [{ atk: 공격력 비율, dmg: 입힌 대미지 비율, flat, on: 스킬 중(true)/평소(false), first: 주 대상만, until: 배치 후 n초까지 }]
 *   aura  초마다 쌓는 손상 [{ atk, on, where: 'reach'(공격 범위) | 'blocked'(저지 중), taken: 피격 횟수에 비례 }]
 *   bonus 폭발 상태인 대상을 칠 때 추가 원소 대미지 [{ atk, on }]      perSec 폭발 상태인 범위 내 대상에게 초당 원소 대미지 [{ atk }]
 *   convert 스킬 중 폭발 상태인 대상에 대한 공격이 원소 대미지로 바뀜  onBurst 폭발 순간 추가 원소 대미지 { atk, where: 'reach' | 'any' }
 *   vs 폭발 상태인 대상에 대한 공격력 증가 { atk }                    stack 폭발할 때마다 공격력 증가 { atk, max }
 *   once 대상을 처음 칠 때 한 번 쌓는 손상 { atk }                    amp / ampOn 범위 안 적이 받는 같은 종류 손상 배율(아군 전체)
 *   all 입힌 모든 대미지에 비례한 손상 { dmg, arts: 마법만 }          other 확률로 다른 대상 추가 타격 { prob, scale, ele }
 *   near 주 대상 주변의 다른 적에게 쌓는 손상 { atk, r }              bind 스킬 타격 후 대상이 받는 손상 배율 { mul, dur }
 *   recover 범위 안 적의 폭발 쿨타임 회복 속도 { v }                  fresh 손상이 없던 대상 추가 타격 { scale, atk }
 *   wall 아군이 마법 대미지를 입힐 때마다 쌓는 손상 { atk }           allyHit 공격력이 가장 높은 아군이 대미지를 입힐 때 { atk }
 *   poison 공격 시 중독 { flat: 초당, ranged: 원거리 적, dur, mul: 폭발 대상 배율, max: 중첩 }       vsBurst 원소 폭발 상태(종류 무관) 대상 대미지 배율
 *   palsy 마비 발동 시 원소 대미지 { atk, keep, start, s3 }           palsyHit 범위 안 적이 마비에 걸릴 때 { atk }  vsPalsy 마비 대상 공격력 배율
 * 넷째 인자 m: 장착한 모듈 { type, trait: 특성 수치 }. t.d(i): 재능 설명, t.has(i): 재능 개방 여부
 */
const E = (v) => (v > 0 ? v : 0);
const L = (...a) => a.filter((e) => e && (e.atk > 0 || e.dmg > 0 || e.flat > 0));
export const ELE_FX = {
  // ── 미래시 ── own: 자신이 쌓는 손상 배율(blocked: 저지 중인 적만) · cdCut: 물리 타격마다 대상의 폭발 쿨타임 단축(초) · allyPhys: 스킬 중 다른 오퍼의 물리 타격에 붙는 손상
  //   burstDef: 스킬 중 침식 폭발이 추가로 깎는 방어력 · strike: 폭발 때 탄약을 써서 넣는 타격 · trail: 폭발한 적이 남기는 장판의 주기 피해
  '섬피': (t, b, k, m) => ({
    type: 'water', hit: L({ atk: t(0)['ep_damage_ratio[trigger]'] }), cdCut: t(0).duration_dec || 0,
    own: m.type === 'PRP-X' && m.trait.ep_damage_scale > 1 ? { v: m.trait.ep_damage_scale, blocked: true } : null,
    allyPhys: k === 1 ? { atk: b['ep_damage_ratio[damage]'] } : null, burstDef: k === 2 ? -(b['thumpy[ep_break_water].def'] || 0) : 0,
  }),
  '칼레이도': (t, b, k, m) => ({
    type: 'rage', own: m.type === 'PRP-X' && m.trait.ep_damage_scale > 1 ? { v: m.trait.ep_damage_scale, blocked: true } : null,
    hit: L(k === 0 && { atk: b.ep_damage_ratio, on: true }, k === 1 && { atk: b['attack@ep_damage_ratio'], on: true }),
  }),
  '클레멘티아': (t, b, k) => ({
    type: 'water', hit: L(k === 0 && { dmg: b.ep_damage_ratio, on: true }, k === 2 && { dmg: b['attack@ep_damage_ratio'], on: true }),
    strike: k === 2 ? { scale: b.s3_atk_scale, ele: b.ep_damage_scale, n: b.audio_trigger_cnt || 3 } : null,
  }),
  '탈룰라': (t) => ({
    type: 'fire', all: t(0).ep_damage_ratio > 0 ? { dmg: t(0).ep_damage_ratio, arts: true } : null,
    trail: t(1).field_atk_scale > 0 ? { scale: t(1).field_atk_scale, interval: t(1).field_interval, dur: 5 + t(1).field_duration } : null,
  }),
  '비르투오사': (t, b, k) => ({
    type: 'dark', amp: t(1).ep_damage_scale || 1, ampOn: k === 2 ? 1 + E((t(1).ep_damage_scale || 1) - 1) * (b.scale_delta_to_one || 1) : null,
    allyHit: k === 1 ? { atk: b.ep_damage_ratio } : null,
    aura: L({ atk: t(0).ep_damage_ratio, where: 'reach' }),
    hit: L(k === 0 && { atk: b.ep_damage_ratio, on: true }, k === 1 && { atk: b.ep_damage_ratio, on: true }),
  }),
  '트라고디아': (t, b, k) => ({
    type: 'nerve', hit: L({ atk: t(0)['attack@ep_damage_ratio'], first: true }),
    near: t(0).ep_damage_ratio > 0 ? { atk: t(0).ep_damage_ratio, r: (k === 1 && b['talent@range_radius']) || t(0).range_radius || 1.3 } : null,
    aura: L(k === 2 && { atk: b.ep_damage_ratio, on: true, where: 'reach' }, { flat: t(1).value, where: 'reach', taken: true }),
    bind: k === 0 ? { mul: b.ep_damage_scale, dur: b.unmove } : null, recover: k === 2 ? { v: b['talent@ep_break_recover_speed'] } : null,
  }),
  '디아만테': (t, b, k) => ({ type: 'dark', vs: { atk: E(t(0).atk) }, hit: L(k === 0 && { dmg: b['attack@ep_damage_ratio'], on: true }), bonus: L(k >= 0 && { atk: b['attack@extra_ep_damage_scale'], on: true }) }),
  '님프': (t, b, k) => ({
    type: 'dark', perSec: L({ atk: t(0).element_atk_scale }), stack: t(1).atk > 0 ? { atk: t(1).atk, max: t(1).max_stack_cnt } : null,
    hit: L(k === 0 && { dmg: b['attack@ep_damage_ratio'], on: true }), bonus: L(k === 0 && { atk: b['attack@extra_ep_damage_scale'], on: true }), convert: k === 2,
  }),
  '워미': (t, b, k) => ({ type: 'fire', onBurst: t(0).ep_damage_scale > 0 ? { atk: t(0).ep_damage_scale, where: 'reach' } : null, hit: L(k === 0 && { dmg: b['attack@ep_damage_ratio'], on: true }), bonus: L(k === 1 && { atk: b['attack@ep_damage_scale'], on: true }) }),
  '블레이즈 디 이그나이팅 스파크': (t, b, k) => ({ type: 'fire', onBurst: t(0).ep_damage_scale > 0 ? { atk: t(0).ep_damage_scale, where: 'any' } : null, bonus: L(k === 2 && { atk: b['attack@atk_scale'], on: true }) }),
  '미스 크리스틴': (t, b, k, m) => ({ type: 'nerve', palsyHit: t(0).atk_scale > 0 ? { atk: t(0).atk_scale } : null, vsPalsy: /마비 상태인 목표를 공격할 시 공격력이 (\d+)%/.test(t.d(0)) ? Number(RegExp.$1) / 100 : null, vsBurst: m.type === 'PRI-X' ? m.trait.damage_scale : null, hit: L(k === 0 && { dmg: b['attack@ep_damage_ratio'], on: true }) }),
  '만트라': (t, b, k, m) => ({
    type: 'nerve', vsBurst: m.type === 'PRI-X' ? m.trait.damage_scale : null,
    palsy: t(0).atk_scale > 0 ? { atk: t(0).atk_scale, keep: t(0).prob || 0, start: t.has(1), s3: k === 2 ? { per: b.per_active, max: b.max_trigger_cnt, cap: 2, over: b.atk_scale, chain: b.chain_times } : null } : null,
    hit: L(k === 0 && { dmg: b.ep_damage_ratio, on: true }, k === 1 && { dmg: b['attack@ep_damage_ratio'], on: true }),
    bonus: L(k === 0 && { atk: b.element_atk_scale, on: true }, k === 1 && { atk: b['attack@element_atk_scale'], on: true }),
  }),
  '그레이스베어러': (t, b, k) => ({ type: 'nerve', hit: L(k === 0 && { dmg: b.ep_damage_ratio, on: true }) }),
  '발라크빈': (t, b, k) => ({ type: 'dark', hit: L(k === 0 && { atk: b.ep_damage_ratio, on: true }, k === 1 && { atk: b['attack@ep_damage_ratio'], on: true }) }),
  '보빙': (t, b, k) => ({ type: 'fire', once: { atk: E(t(0)['attack@ep_damage_ratio_talent']) * E(t(0)['attack@dmg_duration']) }, hit: L(k === 0 && { atk: b.ep_damage_ratio, on: true }) }),
  '보타니': (t, b, k) => ({ type: 'water', stack: t(0).attack_speed > 0 ? { aspd: t(0).attack_speed, max: t(0).max_stack_cnt, reach: true } : null, fresh: k === 0 ? { scale: b['botany_s1_extra.atk_scale'], atk: b['botany_s1_extra.ep_damage_ratio'] } : null, recover: k === 1 ? { v: b['attack@ep_break_recover_speed'] } : null, hit: L(k === 0 && { atk: b.ep_damage_ratio, on: true }, k === 1 && { atk: b['attack@ep_damage_ratio'], on: true }) }),
  '위': (t, b, k) => ({ type: 'fire', wall: k === 2 ? { atk: b.ep_damage_ratio } : null, aura: L({ atk: t(0)['yu_t_1[enemy].ep_damage_ratio'], where: 'blocked' }, k === 0 && { atk: b.ep_damage_ratio, where: 'blocked', taken: true, on: true }) }),
  '케언': (t) => ({ type: 'nerve', aura: L({ atk: t(0).ep_damage_ratio, where: 'blocked' }) }),
  '크랙본': (t, b, k) => ({ type: 'water', aura: L(k === 1 && { atk: b.ep_damage_ratio, where: 'blocked', taken: true }) }),
  '필라에': () => ({ type: 'dark' }),
  // ── 모듈·재능으로 원소 효과를 얻는 오퍼 ──
  '로고스': (t) => (t(0).prob > 0 ? { type: 'dark', other: { prob: t(0).prob, scale: t(0).atk_scale, ele: t(0).element_atk_scale || 0 } } : null),
  '이프리트': (t, b, k, m) => (m.type === 'BLA-D' && m.trait.ep_damage_ratio > 0 ? { type: 'fire', all: { dmg: m.trait.ep_damage_ratio, arts: true }, bonus: L({ atk: Number(/공격력의 (\d+)%에 해당하는 원소 대미지/.exec(t.d(0))?.[1] || 0) / 100 }) } : null),
  '에벤홀츠': (t) => (t(1).element_atk_scale > 0 ? { type: 'dark', bonus: L({ atk: t(1).element_atk_scale }) } : null),
  '비비아나': (t, b, k, m) => (t(0).ep_damage_ratio_m > 0 ? { type: 'fire', hit: L({ dmg: t(0).ep_damage_ratio_m, elite: t(0).super_scale }), bonus: L(m.type === 'AFT-D' && { atk: m.trait.ep_damage_ratio }) } : null),
  '쏜즈': (t, b, k, m) => {
    const ele = m.type === 'LOR-D' && m.trait.ep_damage_ratio > 0;
    return t(0)['damage[normal]'] > 0 || ele ? { type: ele ? 'nerve' : null, all: ele ? { dmg: m.trait.ep_damage_ratio } : null, poison: { flat: t(0)['damage[normal]'] || 0, ranged: t(0)['damage[ranged]'] || 0, dur: t(0).duration || 3, mul: t(0).ep_break_multi || 0, max: t(0).max_cnt || 1 } } : null;
  },
  'PhonoR-0': (t) => ({ type: 'dark', hit: L({ flat: t(0)['attack@dark_damage_value'], until: t(0).duration }) }),
};
