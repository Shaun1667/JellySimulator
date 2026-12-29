# 교차 검증 도구

시뮬레이터의 계산을 오픈소스 DPS 계산기(ArknightsDpsCompare)의 수식과 대조할 때 쓴 스크립트입니다. 사이트 동작에는 필요 없습니다.

모든 명령은 이 폴더에서 실행하고, `<P>`에는 프로젝트 루트(`../..`)를 넣습니다.

## 자주 쓰는 것

| 명령 | 하는 일 |
|---|---|
| `node reg.mjs <P>` | 모든 오퍼·스킬·모듈 조합을 한 번씩 돌려 오류·NaN 이 없는지 확인 (회귀) |
| `node compare.mjs <P> theirs.json cmp.json` | 상대 계산기 값(`theirs.json`)과 비교해 `cmp.json` 을 만들고 구간별 집계 출력 |
| `node report.mjs cmp.json <P>` | `cmp.json` 으로 프로젝트의 `검증결과.md` 를 다시 씀 |
| `node stats.mjs cmp.json` | 평타·스킬별 일치 구간 집계 |
| `node elebd.mjs <P> "이름:스킬번호" …` | 방어 500·저항 20 에서 타격/원소 대미지 내역, 폭발·발동 횟수 |
| `node tot.mjs <P> "이름:스킬번호" …` | 방어·저항 세 지점의 DPS, 스킬 1회 총 대미지 |
| `node fut.mjs <P>` | 미래시 오퍼의 스킬별 DPS 와 해석하지 못한 수치 |
| `node mass.mjs <P>` | 허수아비 무게별 계산값 |

비교 조건: 잠재 1, 모듈 없음, 신뢰도 100, 대상 1명, 방어/저항 (0,0)·(500,20)·(1500,50).

## 상대 계산기 값을 다시 만들 때

`theirs.json` 은 이미 계산해 둔 결과라서 보통은 다시 만들 필요가 없습니다. 다시 만들려면:

1. Python 가상환경을 만들고 `numpy` 를 설치합니다.
2. 중국 서버 게임 데이터(`zh_CN` 폴더가 든 저장소)를 내려받습니다. 용량이 커서 여기에 복사하지 않았습니다.
3. `python runner.py ext/adc <게임 데이터 폴더> theirs.json`

`ext/adc` 는 https://github.com/WhoAteMyCQQkie/ArknightsDpsCompare 의 사본(수식과 데이터 리더만)입니다. 다른 사람의 코드이고 라이선스 파일이 없어, `.gitignore` 로 저장소에 올라가지 않게 해 두었습니다.
