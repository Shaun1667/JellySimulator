import fs from 'fs';
const [P, adc, ...names] = process.argv.slice(2);
const rows = JSON.parse(fs.readFileSync('cmp.json', 'utf8'));
const ops = JSON.parse(fs.readFileSync(`${P}/data/operators.json`, 'utf8')).operators;
const theirs = JSON.parse(fs.readFileSync('theirs.json', 'utf8')).rows;
const py = fs.readFileSync(`${adc}/damagecalc/damage_formulas.py`, 'utf8').split('\n');
const fx = fs.readFileSync(`${P}/js/skillfx.js`, 'utf8').split('\n');
const W = Number(process.env.W || 190), L = Number(process.env.L || 45);
for (const spec of names) {
  const [n, sks] = spec.split(':'); const want = sks ? sks.split(',').map(Number) : null;
  const o = ops.find((x) => x.name === n); const r = rows.find((x) => x.name === n); const cls = theirs.find((t) => t.id === o.id)?.cls;
  console.log(`\n===== ${n} (${cls}) ${o.sub} trait: ${o.trait.replace(/\n/g, ' ').slice(0, 100)} ${JSON.stringify(o.traitBB.at(-1)?.bb || {}).slice(0, 120)}`);
  for (const t of o.talents) { const c = t.at(-1); console.log('  T ' + c.desc.replace(/\n/g, ' ').slice(0, 170) + ' ' + JSON.stringify(c.bb).slice(0, 170)); }
  o.skills.forEach((s, k) => { if (want && !want.includes(k + 1)) return; const l = (s.levels || []).at(-1) || s;
    console.log(`  S${k + 1} ${s.id} | ${String(l.desc || s.desc).replace(/<[^>]+>/g, '').replace(/\n/g, ' ').slice(0, 260)} | ${JSON.stringify(l.bb || s.bb).slice(0, 260)}`);
    const f = fx.find((x) => x.includes(s.id + ':')); console.log('     FX: ' + (f || '(없음)').trim().slice(0, 260)); });
  const i = py.findIndex((x) => x.startsWith(`class ${cls}(`)); if (i < 0) continue;
  let j = i + 1; while (j < py.length && !py[j].startsWith('class ')) j++;
  const want1 = want;
  const body = py.slice(i, j); const k0 = body.findIndex((x) => x.includes('def skill_dps')); let out = [], keep = true, bi = null;
  for (const x of body.slice(k0)) { const ind = x.match(/^\s*/)[0].replace(/\t/g, '    ').length; const t = x.trim();
    if (bi != null && ind <= bi && !/^(if|elif|else)/.test(t)) { keep = true; bi = null; }
    const mm = t.match(/^(if|elif) (.*self\.skill.*):/) ; if (mm && want1 && (bi == null || ind <= bi)) { bi = ind; keep = want1.some((k) => { try { return eval(mm[2].replace(/self\.skill\b/g, k).replace(/(\d+) in \[([^\]]*)\]/g, '[$2].includes($1)').replace(/\band\b/g, '&&').replace(/\bor\b/g, '||').replace(/\bnot\b/g, '!').replace(/self\.[a-z_0-9]+/g, 'true')); } catch { return true; } }); }
    else if (/^else:/.test(t) && bi != null && ind === bi) keep = true;
    if (keep) out.push(x); }
  console.log(out.slice(0, L).filter((x) => x.trim() && !/self\.name \+=|^\s*#/.test(x)).map((x) => x.replace(/\t/g, ' ').slice(0, W)).join('\n'));
}
