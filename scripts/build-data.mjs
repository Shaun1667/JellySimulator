// 공개 게임 데이터(ArknightsAssets/ArknightsGamedata, 한국 서버)를 내려받아
// 사이트가 쓰는 가벼운 JSON(data/operators.json, data/enemies.json)으로 가공한다.
//
//   node scripts/build-data.mjs           # 원본이 없으면 내려받고 가공
//   node scripts/build-data.mjs --fresh   # 원본을 다시 내려받는다
import { mkdir, readFile, writeFile, access } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const RAW = join(ROOT, 'data', 'raw');
const SERVER = 'kr';
const BASE = `https://raw.githubusercontent.com/ArknightsAssets/ArknightsGamedata/master/${SERVER}/gamedata`;
const SOURCES = {
  character_table: `${BASE}/excel/character_table.json`,
  skill_table: `${BASE}/excel/skill_table.json`,
  uniequip_table: `${BASE}/excel/uniequip_table.json`,
  battle_equip_table: `${BASE}/excel/battle_equip_table.json`,
  enemy_handbook_table: `${BASE}/excel/enemy_handbook_table.json`,
  range_table: `${BASE}/excel/range_table.json`,
  enemy_database: `${BASE}/levels/enemydata/enemy_database.json`,
};
// 미래시: 중국 서버에만 있는 오퍼레이터. 수치는 중국 서버 데이터, 한글은 테라 아카이브의 공개 번역 사전 (아래 loadDict)
const CN_BASE = BASE.replace(`/${SERVER}/`, '/cn/');
for (const k of ['character_table', 'skill_table', 'uniequip_table', 'battle_equip_table', 'range_table']) SOURCES[`cn/${k}`] = `${CN_BASE}/excel/${k}.json`;
const fresh = process.argv.includes('--fresh');

async function load(name) {
  const file = join(RAW, `${name}.json`);
  let have = true;
  try { await access(file); } catch { have = false; }
  if (!have || fresh) {
    process.stdout.write(`내려받는 중: ${name} … `);
    const res = await fetch(SOURCES[name]);
    if (!res.ok) throw new Error(`${name}: HTTP ${res.status}`);
    const text = await res.text();
    await writeFile(file, text);
    console.log(`${(text.length / 1e6).toFixed(1)}MB`);
    return JSON.parse(text);
  }
  return JSON.parse(await readFile(file, 'utf8'));
}

// 테라 아카이브(terra-archive.net)의 중국어→한국어 공개 번역 사전. 출처를 밝히면 자유롭게 쓸 수 있다.
// 안내대로 manifest 의 해시가 바뀐 파일만 다시 받는다. 서버에 묻는 것은 --fresh 이거나 받아 둔 사전이 없을 때뿐이다.
const DICT_MANIFEST = 'https://files.terra-archive.net/assets/tl/manifest.json';
const DICT_FILES = ['op.json', 'autochess-kits.json']; // 앞의 파일이 우선
async function loadDict() {
  const dir = join(RAW, 'tl'), stamp = join(dir, 'hash.json');
  await mkdir(dir, { recursive: true });
  let hashes = {};
  try { hashes = JSON.parse(await readFile(stamp, 'utf8')); } catch { /* 처음 받는 경우 */ }
  if (fresh || DICT_FILES.some((f) => !hashes[f])) {
    const get = async (url) => { const res = await fetch(url); if (!res.ok) throw new Error(`번역 사전 ${url}: HTTP ${res.status}`); return res.text(); };
    const { files } = JSON.parse(await get(DICT_MANIFEST));
    for (const name of DICT_FILES) {
      const m = files.find((x) => x.file === name);
      if (!m) throw new Error(`번역 사전 목록에 ${name} 이 없습니다`);
      if (hashes[name] === m.hash) continue;
      console.log(`내려받는 중: 번역 사전 ${name}`);
      await writeFile(join(dir, name), await get(m.url));
      hashes[name] = m.hash;
      await writeFile(stamp, JSON.stringify(hashes));
    }
  }
  const dict = new Map();
  for (const name of DICT_FILES) for (const [cn, v] of Object.entries(JSON.parse(await readFile(join(dir, name), 'utf8')))) {
    const k = dictKey(cn);
    if (v.ko && !dict.has(k)) dict.set(k, v.ko);
  }
  return dict;
}
// 사전의 키는 중국어 원문이지만 파일에 따라 서식 태그가 있거나 없으므로 떼고 견준다
const dictKey = (s) => s.replace(/<[@$][^>]*>|<\/>/g, '').replace(/\\n|\r\n/g, '\n').trim();
const isKo = (s) => /[가-힣]/.test(s || '');

// 게임 데이터는 빈 배열이 {} 로 나오기도 한다.
const arr = (x) => (Array.isArray(x) ? x : x ? Object.values(x) : []);
const bbToObj = (bb) => Object.fromEntries(arr(bb).map((b) => [b.key.toLowerCase(), round(b.value)]));
const round = (v) => (typeof v === 'number' ? Math.round(v * 1e6) / 1e6 : v);
const phaseNum = (p) => (typeof p === 'number' ? p : Number(String(p).replace('PHASE_', '')) || 0);
const rarityNum = (r) => (typeof r === 'number' ? r + 1 : Number(String(r).replace('TIER_', '')) || 1);

// "<@ba.vup>{atk:0%}</>" 같은 서식 문자열을 값으로 채운다.
function render(tpl, bb) {
  if (!tpl) return '';
  return tpl
    .replace(/<[@$][^>]*>|<\/>/g, '')
    .replace(/\{(-?)([^}:]+)(?::([^}]+))?\}/g, (m, neg, key, fmt) => {
      let v = bb[key.toLowerCase()];
      if (typeof v !== 'number') return m;
      if (neg) v = -v;
      if (fmt && fmt.includes('%')) {
        const digits = (fmt.split('.')[1] || '').replace('%', '').length;
        return `${(v * 100).toFixed(digits)}%`;
      }
      if (fmt && fmt.includes('.')) return v.toFixed(fmt.split('.')[1].length);
      return String(Math.round(v * 100) / 100);
    });
}

const STAT = (d) => ({
  hp: d.maxHp, atk: d.atk, def: d.def, res: d.magicResistance,
  aspd: d.attackSpeed, bat: d.baseAttackTime, block: d.blockCnt,
});
const ATTR = { MAX_HP: 'hp', ATK: 'atk', DEF: 'def', MAGIC_RESISTANCE: 'res', ATTACK_SPEED: 'aspd', 0: 'hp', 1: 'atk', 2: 'def', 3: 'res', 7: 'aspd' };

// 직군 특성 설명에서 기본 대미지 유형을 짐작한다. (화면에서 바꿀 수 있다)
function guessDamageType(op) {
  const text = (op.description || '').replace(/<[^>]*>/g, '');
  if (/마법 대미지|法术伤害/.test(text)) return 'arts';
  if (op.profession === 'MEDIC' && !/대미지/.test(text)) return 'heal';
  if (op.subProfessionId === 'bard') return 'heal'; // 공격하지 않는 서포터
  return 'phys';
}

const [chars, skills, uniequip, battleEquip, handbook, rangeTable, enemyDb, cnChars, cnSkills, cnUniequip, cnBattleEquip, cnRangeTable] = await (async () => {
  await mkdir(join(RAW, 'cn'), { recursive: true });
  const out = [];
  for (const k of Object.keys(SOURCES)) out.push(await load(k));
  return out;
})();

// ── 오퍼레이터 ───────────────────────────────────────────────────────────────
// T: 글을 번역하는 함수 (한국 서버 데이터는 그대로)
function modulesOf(uniequip, battleEquip, T) {
const modulesByChar = {};
for (const eq of Object.values(uniequip.equipDict)) {
  if (eq.type === 'INITIAL' || !battleEquip[eq.uniEquipId]) continue;
  (modulesByChar[eq.charId] ??= []).push({
    id: eq.uniEquipId,
    name: T(eq.uniEquipName),
    type: `${eq.typeName1}${eq.typeName2 ? '-' + eq.typeName2 : ''}`,
    icon: String(eq.typeIcon || '').toLowerCase(), // 특성 강화 종류 (예: lor-x)
    levels: battleEquip[eq.uniEquipId].phases.map((p) => {
      const b = bbToObj(p.attributeBlackboard);
      // 특성 강화: 잠재 조건별 후보 / 재능 강화: 원래 재능 칸(ti)을 대체하는 후보
      const trait = [], talents = [];
      for (const part of arr(p.parts)) {
        for (const c of arr(part.overrideTraitDataBundle?.candidates)) {
          const bb = bbToObj(c.blackboard);
          if (!Object.keys(bb).length) continue;
          trait.push({ pot: c.requiredPotentialRank || 0, desc: render(T(c.additionalDescription || c.overrideDescripton || ''), bb), bb });
        }
        for (const c of arr(part.addOrOverrideTalentDataBundle?.candidates)) {
          if (c.isHideTalent || !c.name || c.talentIndex < 0) continue;
          const bb = bbToObj(c.blackboard);
          talents.push({ ti: c.talentIndex, pot: c.requiredPotentialRank || 0, name: T(c.name), desc: render(T(c.upgradeDescription || c.description || ''), bb), bb });
        }
      }
      return { hp: b.max_hp || 0, atk: b.atk || 0, def: b.def || 0, res: b.magic_resistance || 0, aspd: b.attack_speed || 0, trait, talents };
    }),
  });
}
return modulesByChar;
}

// 공개 사전에 없어 중국어로 남은 글만 data/future-ko.json 으로 채운다 (수치는 그대로)
function applyKo(op, ko) {
  op.future = true;
  const gap = (o, key, text) => { if (!isKo(o[key]) && text) o[key] = text; };
  // 계산 표가 이름을 열쇠로 쓰므로, 사전의 이름이 바뀌어도 여기 적힌 이름을 쓴다
  if (isKo(op.name) && op.name !== ko.name) console.warn(`이름이 사전과 다릅니다: ${op.id} ${ko.name} (사전: ${op.name})`);
  op.name = ko.name;
  gap(op, 'subName', ko.subProfession); gap(op, 'trait', ko.trait);
  op.pots.forEach((p, i) => gap(p, 'desc', ko.potentials?.[i]));
  for (const s of op.skills) {
    const k = ko.skills?.[s.id];
    if (!k) continue;
    gap(s, 'name', k.name); gap(s, 'desc', k.desc);
    // d: 레벨별로 값이 채워진 설명 (없으면 최고 레벨 기준 설명 하나)
    if (k.tpl) s.levels.forEach((l, i) => { if (!l.d && k.tpl.v[i]) l.d = k.tpl.tpl.replace(/\{(\d+)\}/g, (m, n) => k.tpl.v[i][n] ?? m); });
  }
  op.talents.forEach((cands, n) => cands.forEach((x) => { gap(x, 'name', ko.talents?.[n]?.name); gap(x, 'desc', ko.talents?.[n]?.desc); }));
  for (const m of op.modules) {
    const k = ko.modules?.[m.id];
    gap(m, 'name', k?.name);
    m.levels.forEach((l, i) => {
      const eff = k?.levels[i] || [];
      l.trait.forEach((t) => gap(t, 'desc', eff[0]));
      l.talents.forEach((t) => { gap(t, 'name', op.talents.find((c) => c[0].ti === t.ti)?.[0].name); gap(t, 'desc', eff.at(-1)); });
    });
  }
  for (const t of op.tokens || []) { const k = ko.summons?.[t.id]; gap(t, 'name', k?.name); gap(t, 'desc', k?.trait); }
}

// 특성 설명만으로는 알 수 없는 기본 대미지 유형 (탈룰라: 제1재능으로 공격이 마법 대미지)
const DMG_FIX = { char_4247_oxi: 'arts' };
// 공격하지 않거나(그림자·표식) 다른 오퍼를 복사해 계산할 수 없는 소환물
const TOKEN_SKIP = new Set(['token_10035_wisdel_wward', 'token_10039_ulpia_block', 'token_10030_mlyss_wtrman']);
// 함정술사의 함정: 스스로 공격하지 않지만 발동 대미지를 계산한다. 값은 발동 범위 (없으면 맞닿은 칸)
const TRAPS = { token_10025_doroth_recttp: 'x-4', token_10064_wang_stone1: 'x-4', token_10044_wulfen_mine: 'x-4', token_10033_ela_grzmot: 'x-4', token_10013_robin_mine: null, token_10016_rfrost_mine: null };
function buildOps(chars, skills, uniequip, battleEquip, want = () => true, KO = {}, T = (s) => s) {
const modulesByChar = modulesOf(uniequip, battleEquip, T);
const operators = [];
for (const [id, c] of Object.entries(chars)) {
  if (!id.startsWith('char_') || c.isNotObtainable || !arr(c.phases).length || !want(id)) continue;
  const ko = KO[id];
  const sub = uniequip.subProfDict[c.subProfessionId];
  const op = {
    id,
    name: T(c.name),
    en: c.appellation,
    rarity: rarityNum(c.rarity),
    prof: c.profession,
    sub: c.subProfessionId,
    subName: (ko && koSub[c.subProfessionId]?.subProfessionName) || T(sub?.subProfessionName || c.subProfessionId),
    pos: c.position,
    trait: render(T(c.description), bbToObj(arr(c.trait?.candidates).at(-1)?.blackboard)),
    dmg: DMG_FIX[id] || guessDamageType(ko ? { ...c, description: T(c.description) + (ko.trait || '') } : c),
    traitBB: arr(c.trait?.candidates).map((x) => ({ e: phaseNum(x.unlockCondition?.phase), bb: bbToObj(x.blackboard) })).filter((x) => Object.keys(x.bb).length),
    phases: arr(c.phases).map((p) => ({
      max: p.maxLevel,
      r: p.rangeId,
      lo: STAT(p.attributesKeyFrames[0].data),
      hi: STAT(p.attributesKeyFrames.at(-1).data),
    })),
    trust: (() => { const d = arr(c.favorKeyFrames).at(-1)?.data; return d ? { hp: d.maxHp, atk: d.atk, def: d.def } : { hp: 0, atk: 0, def: 0 }; })(),
    pots: arr(c.potentialRanks).map((r) => {
      const m = arr(r.buff?.attributes?.attributeModifiers)[0];
      const k = m && ATTR[m.attributeType];
      return { desc: T(r.description), ...(k ? { k, v: m.value } : {}) };
    }),
    skills: [],
    talents: [],
    modules: modulesByChar[id] || [],
  };
  for (const s of arr(c.skills)) {
    const sk = skills[s.skillId];
    if (!sk) continue;
    const levels = arr(sk.levels);
    const last = levels.at(-1);
    op.skills.push({
      id: s.skillId,
      name: T(last.name),
      desc: T(last.description || ''),
      type: last.skillType, // AUTO | MANUAL | PASSIVE
      ammo: last.durationType === 'AMMO',
      spType: last.spData.spType, // INCREASE_WITH_TIME | INCREASE_WHEN_ATTACK | INCREASE_WHEN_TAKEN_DAMAGE | 8(패시브)
      levels: levels.map((l) => ({ sp: l.spData.spCost, init: l.spData.initSp, dur: round(l.duration), ...(l.rangeId ? { r: l.rangeId } : {}), bb: bbToObj(l.blackboard), ...(ko && isKo(T(l.description || '')) ? { d: render(T(l.description), { ...bbToObj(l.blackboard), duration: l.duration }) } : {}) })),
    });
  }
  for (const [ti, t] of arr(c.talents).entries()) {
    const cands = arr(t.candidates).filter((x) => x.name && !x.isHideTalent && x.prefabKey !== '#');
    if (!cands.length) continue;
    op.talents.push(cands.map((x) => {
      const bb = bbToObj(x.blackboard);
      return { ti, name: T(x.name), e: phaseNum(x.unlockCondition.phase), lv: x.unlockCondition.level, pot: x.requiredPotentialRank, desc: render(T(x.description), bb), bb };
    }));
  }
  // 소환물: 스스로 공격하는 것만 싣는다 (함정·장치·표식류는 공격력이 자리표시 값이다)
  const skillTok = arr(c.skills).map((x) => x.overrideTokenKey || null);
  const tokIds = new Set([c.tokenKey, ...Object.keys(c.displayTokenDict || {}), ...skillTok].filter(Boolean));
  op.tokens = [];
  for (const tid of tokIds) {
    const t = chars[tid];
    if (!t || TOKEN_SKIP.has(tid) || !arr(t.phases).length) continue;
    const trap = tid in TRAPS;
    if (!trap && arr(t.phases).at(-1).attributesKeyFrames.at(-1).data.atk <= 130) continue;
    const text = T(t.description || '').replace(/<[^>]*>/g, '');
    // 스킬마다 소환물이 다른 오퍼(링·마젤란 등)는 해당 스킬에서만, 아니면 모든 스킬에서 쓴다
    const only = skillTok.map((k, i) => (k === tid ? i : -1)).filter((i) => i >= 0);
    op.tokens.push({
      id: tid, name: T(t.name), pos: t.position, desc: text,
      dmg: /트루 대미지|真实伤害/.test(text) ? 'true' : /마법 대미지|法术伤害/.test(text) ? 'arts' : 'phys',
      ...(only.length ? { only } : {}), ...(trap ? { trap: true } : {}),
      phases: arr(t.phases).map((p) => ({ max: p.maxLevel, r: TRAPS[tid] || p.rangeId, lo: STAT(p.attributesKeyFrames[0].data), hi: STAT(p.attributesKeyFrames.at(-1).data) })),
    });
  }
  if (!op.tokens.length) delete op.tokens;
  if (ko) applyKo(op, ko);
  operators.push(op);
}
return operators;
}
const KO = JSON.parse(await readFile(join(ROOT, 'data', 'future-ko.json'), 'utf8')).operators;
const koSub = uniequip.subProfDict; // 세부 직군 이름은 한국 서버의 공식 이름이 있으면 그것을 쓴다
const dict = await loadDict();
const T = (s) => (s && dict.get(dictKey(s))) || s;
const operators = buildOps(chars, skills, uniequip, battleEquip);
const future = buildOps(cnChars, cnSkills, cnUniequip, cnBattleEquip, (id) => !chars[id] && KO[id], KO, T);
{
  const left = future.flatMap((o) => [o.name, o.trait, ...o.pots.map((p) => p.desc), ...o.skills.flatMap((k) => [k.name, k.desc]), ...o.talents.flat().flatMap((t) => [t.name, t.desc]), ...o.modules.flatMap((m) => [m.name, ...m.levels.flatMap((l) => [...l.trait, ...l.talents].map((t) => t.desc))]), ...(o.tokens || []).flatMap((t) => [t.name, t.desc])].filter((x) => /[\u4e00-\u9fff]/.test(x) && !isKo(x)).map((x) => `${o.name}: ${x.slice(0, 60)}`));
  if (left.length) console.warn(`번역이 없는 글 ${left.length}개\n  ${left.join('\n  ')}`);
}
operators.push(...future);
operators.sort((a, b) => b.rarity - a.rarity || a.name.localeCompare(b.name, 'ko'));

// ── 적 ──────────────────────────────────────────────────────────────────────
const val = (x) => (x && x.m_defined ? x.m_value : undefined);
const enemies = [];
for (const h of Object.values(handbook.enemyData)) {
  if (h.hideInHandbook) continue;
  const lv0 = arr(enemyDb[h.enemyId] ?? arr(enemyDb.enemies).find((e) => e.Key === h.enemyId)?.Value)[0];
  const a = lv0?.enemyData?.attributes;
  if (!a) continue;
  enemies.push({
    id: h.enemyId, code: h.enemyIndex, name: h.name, lvl: h.enemyLevel,
    hp: val(a.maxHp) ?? 0, def: val(a.def) ?? 0, res: val(a.magicResistance) ?? 0, mass: val(a.massLevel) ?? 0,
  });
}
enemies.sort((a, b) => a.code.localeCompare(b.code, 'en', { numeric: true }));

const meta = { server: SERVER, source: 'ArknightsAssets/ArknightsGamedata', builtAt: new Date().toISOString() };
await writeFile(join(ROOT, 'data', 'operators.json'), JSON.stringify({ meta, operators }));
await writeFile(join(ROOT, 'data', 'enemies.json'), JSON.stringify({ meta, enemies }));
// 공격 범위: [전방(col), 좌우(row)] 칸 목록
const ranges = Object.fromEntries([...Object.values(cnRangeTable), ...Object.values(rangeTable)].map((r) => [r.id, r.grids.map((g) => [g.col, g.row])]));
await writeFile(join(ROOT, 'data', 'ranges.json'), JSON.stringify({ meta, ranges }));
console.log(`오퍼레이터 ${operators.length}명(미래시 ${future.length}명), 적 ${enemies.length}종 가공 완료`);
