# 다른 계산기(ArknightsDpsCompare)의 수식을 같은 게임 데이터로 돌려 결과를 JSON 으로 낸다.
# 사용: python runner.py <저장소 경로> <게임 데이터 폴더> <출력 json>
import sys, os, types, json, copy, inspect

repo, gd, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
os.chdir(gd)

def read(p):
    with open(os.path.join(repo, p), encoding='utf8') as f:
        return f.read()

# 1) 데이터 리더: 오퍼레이터 부분만 (피클 저장·적·스테이지 부분은 뺀다)
src = read('Database/JsonReader.py')
src = src[:src.index('class EnemyData')]
src = src.replace('import dill\n', '').replace('if __name__ == "__main__":', 'if True:', 1)
jr = types.ModuleType('Database.JsonReader')
exec(compile(src, 'JsonReader.py', 'exec'), jr.__dict__)
pkg = types.ModuleType('Database'); pkg.JsonReader = jr
sys.modules['Database'] = pkg; sys.modules['Database.JsonReader'] = jr

op_data, failed = {}, []
for key, cid in jr.id_dict.items():
    try:
        op_data[key] = jr.OperatorData(cid)
    except Exception as e:
        failed.append(f'{key}: {type(e).__name__} {e}')

# 2) 매개변수 클래스만 따로 (원본 utils 는 디스코드·그래프 모듈을 끌어온다)
u = read('damagecalc/utils.py')
a = u.index('class PlotParameters:'); b = u.index('class PlotParametersSet')
um = types.ModuleType('damagecalc.utils'); um.copy = copy
exec(compile(u[a:b], 'utils.py', 'exec'), um.__dict__)
dpkg = types.ModuleType('damagecalc'); dpkg.utils = um
sys.modules['damagecalc'] = dpkg; sys.modules['damagecalc.utils'] = um

# 3) 수식: 피클 대신 방금 만든 데이터를 쓴다
f = read('damagecalc/damage_formulas.py')
a = f.index("with open('Database/json_data.pkl'"); b = f.index('class AttackSpeed')
f = f[:a].replace('import dill\n', '') + 'op_data_dict = __OPD__\n\n' + f[b:]
fm = types.ModuleType('damage_formulas'); fm.__OPD__ = op_data
exec(compile(f, 'damage_formulas.py', 'exec'), fm.__dict__)

PP = um.PlotParameters
POINTS = [(0, 0), (500, 20), (1500, 50)]
rows, errors = [], []
seen = set()
for cls in fm.op_dict.values():
    if cls in seen or not inspect.isclass(cls):
        continue
    seen.add(cls)
    for skill in (0, 1, 2, 3):
        try:
            op = cls(PP(pot=1, skill=skill, module=0, trust=100, targets=1))
            op2 = cls(PP(pot=1, skill=skill, module=0, trust=100, targets=1, conditionals=[False]*5))
            key = op.name.split(' ')[0]
            if op.skill != skill:
                continue
            vals = []
            for d, r in POINTS:
                v = op.skill_dps(d, r)
                vals.append(float(v))
            rows.append({'key': key, 'id': jr.id_dict.get(key), 'cls': cls.__name__, 'skill': skill, 'name': op.name,
                         'atk': float(op.atk), 'aspd': float(op.attack_speed), 'interval': float(op.atk_interval),
                         'dur': float(getattr(op, 'skill_duration', 0) or 0), 'dps': vals, 'low': [float(op2.skill_dps(d, r)) for d, r in POINTS], 'name2': op2.name})
        except Exception as e:
            errors.append(f'{cls.__name__} S{skill}: {type(e).__name__} {e}')

with open(out_path, 'w', encoding='utf8') as fo:
    json.dump({'points': POINTS, 'rows': rows, 'errors': errors, 'failed': failed}, fo, ensure_ascii=False)
print('data ok', len(op_data), 'failed', len(failed), '| rows', len(rows), 'errors', len(errors))
for e in (failed + errors)[:15]:
    print('  ', e)
