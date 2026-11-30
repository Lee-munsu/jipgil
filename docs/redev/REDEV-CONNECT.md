# 정비사업 화면 연결 규격 (REDEV-DEV-003, CT-022)

- 소유: REDEV. 연결 시점: CT-017 공통 index 슬롯 3번(별도 승인 후). **이 가지에서는 index.html을 바꾸지 않아요.**
- 선행: PR #16 `b167250`(보존, QA 대상). 이 가지는 그 위에 쌓은 별도 작업 가지 `dev/redev/REDEV-DEV-003`이에요.
- 적용할 패치: `docs/redev/REDEV-DEV-003-index.patch` (main `05bbdf6` 기준, `git apply --check` 통과).
- 화면 확인: `tests/e2e/redev_connect_check.py` (#11의 `tests/e2e/common.py` 필요). 연결 전에는 PENDING만 내요.
- 법률 의미: `data/invest.json stages`의 rd/rc 일반 기준만 써요. CT-021 권고 중 **판정을 좁히는 것(규제 여부 모름 → 보류)만** 반영했고, 예외·입주권·실거주 특례 자동 판정은 넓히지 않았어요(ChatGPT 04 검증 대기).

## 1. 업무 1 점검 — PR #16에서 이미 해결 / 이번에 보완

| 항목 | #16 `b167250` | 이번 가지 |
|---|---|---|
| 사업 단계 기본값 = 아직 모름 | 모듈: `stageState` 미확인 기본 | 화면 패치: `rd-stage` 첫 선택지 "아직 모름 (확인 전)" 기본 |
| 미확인 단계 지위양도 판정 보류 | `judgeTransfer` → `unknown`/`hold` | 그대로. **투기과열지구 여부 모름(`regulated` null)도 보류**(`regulation-unknown`) 추가 — CT-021 P0 |
| 사업 기간 자동 입력 금지 | 단계를 알면 자동 기간으로 차익 계산 가능 | **사용자가 넣은 기간만 사용**(`yearsFromUser`), 단계 평균은 `stageYearsHint` 문구로만. 화면 `rdStageRun`의 `rc-years` 자동 채움 삭제, 기본값 11 삭제 |
| 빈칸·0·오류 구분 | `parseNumber`/`validateField` | 그대로. 화면은 `validity.badInput`이면 `NaN`을 넘겨 형식 오류로(아래 3-2) |
| 음수·비정상 숫자 차단 | 형식 정규식, 음수 금지 | 그대로 |
| 항목별 허용 범위 | `FIELDS` | 그대로 |
| 계산 가정·미반영 비용 | `gainLabel`, `excluded`, `notes` | **`assumptions[]`** 추가: 주택 세율, 규제 모름 시 높은 쪽 세율, 기본값 비례율·금리, 직접 넣은 기간, 시나리오 가정 |
| 비규제 문구 | "지위 양도 제한이 없어요"(초록) | "투기과열지구 양도 제한 대상이 아니에요" + "입주권을 보장하지는 않아요"(노랑) — CT-021 |

## 2. 모듈 인터페이스 (lib/redev-core.js, `window.JGRedev`)

| 함수 | 입력 | 출력 · 화면 사용처 |
|---|---|---|
| `stageState(stages, {stageId, basis?, asOf?, src?})` | `#rd-stage` 값 | `{known, basis:'unknown'|'user'|'data', index, label, note}` → rdJudge·rdStageRun·rdCalcRun |
| `regState(v)` | `true/false/그 밖` | `true/false/null` |
| `judgeTransfer({state, type, regulated, region})` | | `{status, certainty, level, title, body, actions[]}` → rdJudge 첫 카드 |
| `stageCheckActions(region)` | | 확인할 곳 목록 → 미확인 안내 |
| `stageYearsHint(state)` | | `null` 또는 `{years, text}` → `#rc-years-hint` 문구만 |
| `analyze({raw, houses, regulated, state, yearsFromUser, assumed}, {taxPct})` | 입력칸 값 그대로 | `{status:'invalid'|'need-core'|'core-only'|'full', errors, warns, missing, core, gain, scenarios, notes, assumptions, excluded}` → rdCalcRun |
| `fieldStates(res)` | analyze 결과 | 칸마다 `{id, msgId, invalid, message, kind}` → aria 표시 |
| `investPrep(res, {stages, type, regulated})` | analyze 결과 | 업무 3용(4절). 아직 화면 연결 안 함 |

공통 의존: `taxPct`(index.html, deps로 주입). 투기과열지구 여부는 기존 `derive()` 결과에서 `rdReg(u) = u.zoneGuess ? null : u.zone==='regulated'` (새 지역 판정 없음).

## 3. 화면 함수별 연결 규격

### 3-1. rdRule (단계 선택칸) · rdJudge
- 초기값: `sel('rd-stage', [['','아직 모름 (확인 전)'], ...S], '')`.
- `rdState()` = `JGRedev.stageState(D.inv.stages, {stageId: #rd-stage 값})`.
- 첫 카드(지위 양도)만 `judgeTransfer` 결과로 고름:
  - `block` → **기존 문구 그대로**(법정 예외 설명 포함) + 가정이면 "(고른 단계 기준 · 가정)" + 확인할 곳.
  - `ok` → 기존 문구 그대로 + 가정 표시 + 확인할 곳.
  - `unknown` / `regulation-unknown` / `not-regulated` → `vfold(level, title, body + 확인할 곳)`. 초록(ok) 확정 표시는 쓰지 않음.
- 토지거래허가·대출·세금 카드는 **바꾸지 않음**(규제 UI 슬롯 2번·HOME 영역).

### 3-2. rdCalc (입력칸)
- `rc-years`: 기본값 11 → 빈칸, 안내 "직접 입력 (예: 8)". 폼 아래 `<p id="rc-years-hint">`.
- `rc-ratio` 100, `rc-rate` 4.5 기본값은 유지(기존 결과 유지). 값이 기본값과 같으면 `assumed`로 넘겨 "기본값(가정)"을 표시.
- 공통 `fld()`·공용 input 처리기는 바꾸지 않음.

### 3-3. rdCalcRun
1. 칸 값 읽기: `type=number` 칸은 브라우저가 형식이 틀린 값(예: `1e`, `--5`)을 빈 문자열로 주므로 **`el.validity.badInput`이면 `NaN`**을 넘김 → 형식 오류. (`0x10`은 Chrome이 `x`를 아예 못 치게 해서 `010` = 10이 돼요. 붙여넣기는 badInput.) `1e5`는 브라우저가 받아 주지만 모듈이 막아요.
2. `yearsFromUser = rc-years 칸이 비어 있지 않음`(자동 채움이 없으므로 칸 값은 모두 사용자 입력).
3. `JGRedev.analyze(...)` → `rdMarks(res)`(아래) → 상태별 화면:
   - `invalid`: 계산 결과를 그리지 않고 `role="alert"` 한 줄 "계산하지 않았어요. (첫 오류) 외 N곳".
   - `need-core`: 기존 안내 문구(비례율 포함으로 수정).
   - `core-only`: 권리가액·분담금 목록은 보여주고, 차익 자리에 "입주까지 기간을 넣어 주세요" 등 빠진 칸 안내.
   - `full`: 기존 화면과 같은 구성(차익·비교 막대·목록·시나리오·프리미엄 비율) + "계산 가정 · 빠진 비용" 목록.
4. 차익 제목: "기대 차익 (기본 시나리오 · 세금·부담금 전 추정)".

### 3-4. rdMarks (접근성)
- 칸마다 `fieldStates`: 오류면 `aria-invalid="true"`, 문구 `<p id="rc-*-msg">`를 칸 바로 뒤에 만들고 `aria-describedby`로 연결(`rc-years`는 `rc-years-hint`도 함께). 고치면 `aria-invalid` 제거, 문구 숨김.
- 결과 오류 한 줄은 `role="alert"`. 단계 목록 현재 단계에 `aria-current="step"`.
- #11 `features.py`의 KNOWN(재개발 음수 금리)이 FIXED?로 바뀌어요.

### 3-5. rdStage · rdStageRun
- 미확인: 맨 위에 "사업 단계 미확인 · 설명 + 확인할 곳", 단계 목록은 현재 표시 없이.
- 확인(가정): "조합설립인가 (내가 고른 단계 · 가정)" 한 줄, 현재 단계 "입주까지 약 10~12년 **(예시 가정)**".
- `rc-years` 자동 채움(`dataset.touched` 분기) 삭제. 대신 `#rc-years-hint` 문구만 바꾸고 `rdCalcRun()` 다시 실행.
- "여기부터 양도 제한" 배지는 `rdReg(u)===true`일 때만(기존과 같음).

## 4. 업무 3 — 투자 분석 준비 `investPrep(res, ctx)`
새 공식·법률 기준 없이 `analyze` 결과를 다시 묶기만 해요. 화면 연결은 하지 않았어요.

| 항목 | 값 | 출처 |
|---|---|---|
| 필요 자기자금 `cash` | now = 매수가+취득세, atMoveIn = 분담금(+)만, total, `excludes`(대출·전세 승계·이주비·납부 일정·중개보수) | `core.cashNow/cashAtMoveIn/total` |
| 추가 분담금 `contribution` | value, kind `pay`/`refund`/`none`, "관리처분 뒤에도 변경 가능" | `core.share` |
| 자금이 묶이는 기간 `lockup` | 사용자가 넣은 기간만, 없으면 null | `gain.years` |
| 사업 지연 `delay` | 지연이 있는 시나리오(2년, 둘 다) | `scenarios` |
| 되돌리기 어려운 시점 `irreversible` | 자료의 첫 양도 제한 단계(재개발 mgmt, 재건축 union) + 분양 신청 마감·이주철거·계약 단계 이름. `autoJudged:false`, `pendingLegal:true`, 규제 모름이면 `applies:null` | `stages` rd/rc |
| 예상 차익 `gain` | 기존 기대 차익 + "세금·부담금 전 추정" | `gain.value` |
| 실제 수익률 `realReturn` | **항상 null, `not-defined`** — 공식 CT 결정 대기 | 없음 |

## 5. 기존 결과 유지 (확인함)
같은 입력이면 목록 숫자와 시나리오 글자가 main과 같아요. 기본·환급·비례율 90·프리미엄 음수·기간 0년 5사례(`redev_connect_check.py`, 원래 화면 주소 `JG_BASE_ORIG`와 비교). 비례율 계산을 0.5% 바꾸는 고의 고장을 넣으면 5건 모두 FAIL로 잡혀요.

**의도된 차이**(승인 필요):
1. 기간을 넣기 전에는 차익·시나리오가 나오지 않아요(이전: 단계 평균 11년으로 자동 계산).
2. 경기에서 구·시를 고르지 않은 2주택 이상 사용자: 취득세를 규제지역(높은 쪽)으로 계산하고 표시(이전: 비규제 가정).
3. 비규제 지위양도 카드가 초록 → 노랑, 문구 변경.
4. 형식이 틀린 칸이 있으면 이전처럼 0으로 계산하지 않고 계산을 멈춰요.

## 6. 연결 PR 체크리스트 (슬롯 3번)
1. 최신 main에서 가지를 만들고 `git apply docs/redev/REDEV-DEV-003-index.patch`. 스크립트 태그 hunk는 다른 `lib/*.js` 태그 뒤에 손으로 넣기(시험 병합본에서는 이 hunk만 충돌, 나머지 2개는 그대로 적용).
2. `tests/e2e/redev_connect_check.py` → `tests/e2e/redev_dom.py`로 이름 바꾸기(#11 CI 자동 실행).
3. `node --test tests/*.test.mjs`(UTC·KST), smoke, features(재개발 KNOWN → FIXED?), redev_dom 21개.
4. 기술검증실 독립 QA → 컨트롤타워 승인 → 병합.
