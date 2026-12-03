# CT-120 / INT-008 통합개발실 명세 (독립 모듈·통합 후보 — index.html 변경 없음)

작성: 통합개발실(INT, Sonnet) · 2026-12-01 · 이 문서는 **명세와 후보**예요. 화면 연결·main 병합·배포는 INT 단일 슬롯 승인 뒤에만 해요.
실제 법률 수치·근거가 확인되지 않은 항목은 **HOLD를 유지**해요(아래에서 값을 채우지 않았어요).

## 0. 시작 상태 (전체 SHA)

| PR | head | base |
|---|---|---|
| #8 | `9b5b81c203ead4fbcebbe8eb3e0957f1a71eefe6` | main `05bbdf62a25d1d62955a8b208470173725831bca` |
| #11 | `6aa50a2a7d84a3bc5c1f1cf0039b63724bbee558` | #8 |
| #14 | `a90f7fdf37bd2b7c68573484ce7cb4be3a0640b4` → 이번에 `0b7031a0f3b1d20814869b5c18aad0e418737295` | #11 |
| #22 | `451aaadda8872938f354ff8effaf2c300c931111` | #11 |
| #27 | `fc3e5cf6fe9ba2ff5feb01e67a25a0eca6fc5a99` | #19 `f503c16` |
| #29 | `47a74e23835f9b663043e017ce1360db99db7d8d` | #25 `63b7fe8` |

시작 때 작업 폴더는 깨끗(미커밋 0)했고 main은 그대로예요. 다른 개발실 파일은 고치지 않았어요.

## 1. 금융 직접 호출 경로 감사 (index.html 실제 함수를 꺼내 실행)

### 1-1 호출 경로

| 경로 | 위치 | 하는 일 | 위험 |
|---|---|---|---|
| `bankLim(p,inc,debt,u)` | 정의 1곳 | LTV·상한·DSR 중 최솟값 | 아래 H1~H3 |
| `calcLoan` | 주거 대출 화면 | **bankLim을 부르지 않고 같은 식을 한 번 더 인라인**으로 가짐(`let cap=Infinity`) | 중복 경로 — 한쪽만 고치면 어긋남 |
| 주거 자금 계획(`opts.push('은행 주택담보대출')`) | bankLim 호출 | `debt`는 화면 값 | H1 |
| 경매 `auBidRun`(#20) | `bankLim(bankv,inc,0,u).lim` | **기존 부채를 0으로 고정**(경매 화면에 칸 없음) | H5(모름→0) |
| `taxPct(p,after,reg)` | 호출 6곳 + REDEV 연결(`deps.taxPct`) | 취득세율(%) | H4 |
| `lib/finance-core.js estimateLoanLimit` | 화면 미연결 | `capWon==null → Infinity` | H6 |
| `lib/loan-limit-core.js`(#27) | 화면 미연결 | 4종 제약, 모름=HOLD | 안전 — 연결 대기 |

화면은 `JGFinance`·`JGLoanLimit`을 **아직 하나도 쓰지 않아요**(시험이 확인).

### 1-2 실측 위험 (tests/finance-callpath-audit.test.mjs, KNOWN-HAZARD)

- **H1 (P1) 모르는 값은 조용히 빠지고 남은 제약으로 숫자를 내요.** `bankLim`의 `parts.filter(isFinite)`가 NaN을 '없는 제약'으로 처리해요. 기존 부채 `undefined`/`NaN` → DSR가 빠지고 LTV 한도만 나와요. 소득 NaN → 마찬가지. 집값 NaN → 상한 구간이 가장 작은 쪽(2억)으로 가서 근거 없는 숫자(2억)가 나와요. 지금은 화면 입력 검사가 NaN을 막아 도달하기 어렵지만, **함수 자체는 막지 않아요.**
- **H2 (P1) 자료가 비어도 계산해요.** `dsr.bank` 없음 → DSR 제약이 사라지고 LTV만. `zones.*.ltv` 없음 → LTV가 사라지고 DSR·상한만. `zones.*.cap` 필드 없음 → 상한 없음(Infinity)으로 보고 상한을 건너뜀. 알 수 없는 지역·빈 `caps`는 예외.
- **H3 (P2) 음수 입력**: 기존 부채 −5,000 → DSR 여력이 늘어요. 음수 집값은 0으로 둔갑.
- **H4 (P2) `taxPct`**: 집값 NaN → 3.3%(최고 구간), 주택 수 `undefined` → 다주택 쪽. 입력 검사가 앞에서 막는 게 전제예요. **호출처가 `/100`을 하는 곳(경매 `rateFn`)에 `null`을 돌려주면 0%가 되므로** 반환형을 바꾸려면 호출처를 같이 고쳐야 해요(REDEV는 이미 비유한 값을 invalid로 처리).
- **H5 (P1, 경매) 기존 부채 모름 = 0**: 경매 대출 참고값은 기존 부채 0 가정. 기존 부채가 있으면 DSR 한도가 줄어 실제보다 크게 보여요(손해 방향). 화면에는 "참고·심사 전"만 있어요.
- **H6 (P1, finance-core) `capWon==null → Infinity`**: 상한을 모르는 것과 "상한 없음"이 같은 값이에요. #27의 `toLegacyInput`이 모름일 때 legacy 입력을 아예 만들지 않아 막지만, 누가 `estimateLoanLimit`을 **직접** 부르면 못 막아요(화면 미연결이라 지금은 무해).

### 1-3 unknown → Infinity 차단 연계안

원칙: **`Infinity`는 자료가 "상한 없음"을 명시(`cap:false`, 근거·기준일·검증)했을 때만** 쓰고, NaN/undefined/누락은 항상 HOLD.

1. **결과 모양 통일**: `{state:'estimate'|'hold'|'invalid', lim|null, reasons[]}`. 호출처는 `lim===null`이면 숫자를 쓰지 않고 이유 문구("모르는 값이 있어 한도를 계산하지 않았어요")를 보여줘요. 이미 쓰는 `loan:null, why:'…'` 표시 경로가 있어(주거 자금 계획) 화면 변경이 작아요.
2. **bankLim 교체(슬롯, INT)**: 입력 검사를 함수 안으로(후보 `bankLimSafe`, tests/finance-callpath-audit.test.mjs). 정상 입력 288격자에서 현재 `bankLim`과 **한도·구속 제약이 같음**을 시험으로 확인했어요. 달라지는 건 모르는 값일 때뿐(숫자 대신 HOLD).
3. **calcLoan 인라인 식 제거**: `bankLim` 하나만 쓰게(같은 슬롯). 한 곳만 고치면 어긋나는 위험 제거.
4. **finance-core**: `estimateLoanLimit`에 `capState:'none'|'known'`을 필수로(없고 `capWon==null`이면 hold `cap-unknown`). `toLegacyInput`은 비적용(근거 있음)일 때만 `capState:'none'`. INT 소유라 승인 뒤 한 PR로(#12·#19·#27 시험 갱신 포함).
5. **자료 근거**: `loanrules.json`의 `zones`·`caps`·`dsr`에는 규칙별 근거(출처·기준일·검증)가 **없어요**(`regulations[]`만 있고 규칙 검증은 partial/unverified). 그래서 `JGLoanLimit`을 엄격하게 연결하면 지금 숫자는 **전부 HOLD**가 돼요. 이게 현재 사실에 맞는 결과예요. 연결 순서: (a) HOME이 규칙별 근거 제공 → (b) INT가 `regulations[].rule`→`evidence` adapter → (c) 화면. 그 전까지 화면의 숫자는 "참고·추정" 배지를 유지하고 새 숫자를 만들지 않아요.
6. **화면 방어**: 이미 있는 e2e 검사(화면 글자에 `NaN|Infinity|undefined` 0)를 연결 슬롯의 필수 시험으로 유지.
7. **taxPct**: 입력이 유한하지 않거나 주택 수가 1 미만 정수가 아니면 `null`을 돌려주고, **호출처 6곳이 `null`을 보류로 처리**(경매 `rateFn`은 `null/100=0`이 되지 않게). REDEV `deps.taxPct`는 이미 대응. 취득세율 표 자체의 법률 검증은 HOME 근거 필요 → HOLD.

## 2. HOME 훅 연결 명세 (#22 `451aaad` + #29 `47a74e2`)

기준: `lib/storage-core.js`(#22) `registerReset`·`runHooks`·`resetAll`·`onStorageEvent`·`recheck`, `lib/home-core.js`(#29) `homeResetPlan`·`homeApplyReset`, `docs/HOME-RESET-HOOK.md`.

### 2-1 연결 코드(슬롯 승인 뒤)
```js
JGStorage.registerReset('HOME', homeResetHook);               // #29 문서 2절의 homeResetHook(저장소를 쓰지 않는 단계만)
JGStorage.registerReset('AUC',  ctx => auOnStorageCleared(ctx.removed));   // #20: 인자가 ctx가 아니라 removed 배열 → 어댑터 필요
JGStorage.registerReset('INT',  intResetHook);                // 아래 2-4: 메모리 속 프로필(R.u)·첫 화면
```
`homeResetState`(#25)는 등록 금지(저장소를 씀). 지도 설명도 그렇게 정정했어요(#14).

### 2-2 선택 삭제
- 훅은 **지워진 키가 있는 분야만** 불려요(`runHooks`가 `removed`를 소유자별로 묶음). `kinds=['record']`만 지우면 HOME은 체크리스트 키(`jg-ck*`)만, AUC는 `jg-aurate`만 받아요 → HOME 입력칸은 그대로.
- `homeResetPlan(ctx)`가 키별로 계획을 세워요(체크리스트·입력·청약 점수). `jg-profile`만 지우면(INT 소유) HOME 훅은 안 불리지만 **HOME 계산이 메모리의 프로필 기본값(`base`: 집값·소득)을 `saveInputs`로 다시 써요** → 아래 2-4의 INT 훅이 메모리 프로필도 버려야 해요(P1 연결 조건).
- `saved` 종류(관심 물건·지역)는 기본 삭제에서 제외, 따로 선택.
- AUC 주의: `auOnStorageCleared`는 호출되면 `#auf #arf #arc` 입력칸을 **모두** 처음 값으로 되돌려요. 저장된 낙찰가율(`jg-aurate`)만 지워도 입력 중이던 경매 값이 사라져요 → CT 결정: ① 그대로(간단) ② `removed`에 따라 낙찰가율만 정리(AUC 소유, 변경 요청).

### 2-3 구버전 탭·다른 탭·재생성
- 다른 탭이 `removeItem`하면 이 탭의 `storage` 이벤트로 `onStorageEvent`가 불려요(`newValue===null`만). `localStorage.clear()`(`e.key===null`)는 모든 분야 훅. 같은 탭의 삭제는 이벤트가 없어 `resetAll`이 직접 훅을 불러요.
- 이 탭의 **입력 중인 값이 다른 탭 삭제로 사라져요**(훅이 칸을 비움). 의도된 동작이지만 삭제 화면에 "다른 탭에서 지우면 이 탭의 입력도 비워져요" 안내가 필요해요(INT 화면).
- **구버전 코드가 열린 탭**(훅이 없는 예전 배포)은 지운 뒤에도 키를 다시 쓸 수 있어요(코드로 못 막음). 대응: `resetAll` 직후·몇 초 뒤·`storage` 이벤트 때 `recheck(store, removed)` → `regenerated`가 비어 있지 않으면 "다른 탭을 닫아 주세요" 안내 + 재삭제 버튼. 값은 로그에 남기지 않아요.
- 재생성 경로(HOME 문서 3절): `saveInputs`←`calcLoan`/`calcMoney`, `calcScore`, `ckSave`. 훅은 이 함수를 부르지 않고 `CKS`를 버리고 칸을 이벤트 없이 비워요(`homeApplyReset` + 정적 시험이 금지 이름 검사).

### 2-4 INT 훅이 해야 할 일 (INT 소유, 아직 없음)
`jg-profile` 삭제 후: 메모리 `R.u`/`U`(답한 조건)를 비우고 첫 화면(질문)으로, `jg-mode/theme/fold`는 `setting`이라 기본 삭제에서 제외. 훅은 `INT`가 **항상 마지막**에 불려요(`runHooks` 정렬) → HOME·AUC 정리 뒤 첫 화면 전환. 저장 키를 쓰는 함수(`store.set`, `saveInputs`)는 금지(같은 정적 시험으로).

### 2-5 실패 처리 (UI 문구 규칙)
| `resetAll` 결과 | 의미 | 화면 |
|---|---|---|
| `ok:true` | 지움·훅·재생성 없음 | "지웠어요" |
| `failed[]` | 지우지 못한 키 | "지우지 못한 항목이 있어요" + 항목 이름만, 재시도, **메모리는 유지**(저장된 값이 남았으니) |
| `unreadable[]` | 읽을 수 없어 지웠는지 모름 | "지웠는지 확인할 수 없어요"(사생활 보호 모드 등) — 성공이라 말하지 않음 |
| `hooks.errors[]` | 키는 지웠으나 화면 정리 실패 | "저장값은 지웠어요. 화면을 새로 고쳐 주세요" |
| `hooks.missing[]` | 훅 없는 분야에 지워진 키 | 개발 시험에서 실패(연결 누락) — 화면에는 새로 고침 안내 |
| `regenerated[]` | 지운 뒤 다시 생김 | 다른 탭 닫기 안내 + 재삭제 |

### 2-6 이번에 확인한 조정 필요
- `auOnStorageCleared(removed)`는 인자 모양이 `registerReset`의 `ctx`와 달라 어댑터가 필요해요(2-1).
- #25의 `homeResetState` 설명이 "메모리만"이라고 잘못 적혀 있었어요 → 정정(실제는 `homeClear('contract')`로 `jg-ck2` 저장).
- HOME `homeResetHook`·INT 훅은 아직 index.html에 없어요 → 5가지 화면 시험(HOME 문서 4절)은 **연결 전이라 실행 불가**.

## 3. 슬롯 7 최우선 후보: 경매 패치안 A' (PR #20 본문 3절 → 합친 코드에 맞게 보정)

원안 A는 `min(bid,appr)` 줄을 바꾸는 안이었는데 #20 `a1338ef`에서 그 줄이 사라지고 `bankLim(bankv,…)`(금융기관 인정가액)가 됐어요. 보정한 후보(경매 영역 한 줄 묶음, `bankLim`·공통 코드 무변경):
```js
// auBidRun의 'const bankv=…' 줄을 아래로 교체
const bankv=v.bankv,noLoan=u.houses>=1&&u.capital,ls=AUC.loanState(v.inc,noLoan,bankv);
const z0=D.lr.zones[u.zone||'local'];
const bl=z0&&ls==='est'?bankLim(bankv,inc,0,u):null;
const capMk=!z0?null:z0.cap?((D.lr.caps.find(c=>c.upTo==null||mk<=c.upTo)||{cap:0}).cap):Infinity;   // 상한 구간 = 시세
const loan=bl&&capMk!==null?Math.min(bl.lim,capMk):0;
```
- 효과: LTV는 인정가액, **상한 구간은 시세**로 골라 `min` → 어떤 경우에도 현재 값보다 커지지 않아요. QA P1-4 사례(규제지역 시세 16억·인정가액 14억): 현재 5.6억 → 4억.
- 시험: `tests/slot7-auction-patch-a.test.mjs`가 실제 `bankLim`을 꺼내 3지역×6×7×3 격자에서 `후보 ≤ 현재`를 확인(고의 고장 시 실패).
- 영향: 경매 화면만. 주거·재개발·공통 영향 0. `D.lr`는 읽기만.
- **미해결(후보 밖)**: H5 기존 부채 0 고정 — 경매 입력에 기존 부채 칸이 필요(AUC 소유) 또는 문구에 "다른 대출 없음 가정" 명시. 시세 구간 기준 15억/25억의 최신 시행 규정은 HOME 근거 확정 전 HOLD, 문구는 "시세 기준으로 어림했어요".
- 적용 전제: INT 단일 슬롯 승인 + AUC 화면 시험(auction_dom) 재실행.

## 4. #14 소유권 재집계 (CT-120)

- 시험 병합(main + #2 #1 #4 #6 #21 #25 #29 #5 #20 #8 #11 #14 #12 #19 #27 #22 #16 #26 #28 #17 #18 #23): 충돌 없음, 최상위 이름 **208개**: INT 84 · HOME 60 · AUC 29 · REDEV 8 · MAP 27, 미등록 0, 두 번 선언 0.
- 조정: `auOnStorageCleared`(AUC) 등록, `homeResetState` 설명 정정, 자체 시험을 "기준선과의 차이"로 바꿔 합친 상태에서도 안 흔들리게(고의 누락·중복·신규 이름 시험).
- **엄격 모드**(`JG_OWNERSHIP_STRICT=1`) 합친 상태에서 통과(5개 시간대). 필수 검사로 올리는 건 CT 승인 뒤: 경고 → (지금) 합친 상태 통과 확인 → 승인 시 STRICT를 CI에 켜기. 개별 PR에서는 다른 PR의 새 이름 때문에 STRICT가 깨질 수 있어 **병합 순서 뒤에** 켜야 해요.

## 5. 시험 병합·CI 증거

- 단위 343개(+todo 1): 5개 시간대(UTC·Asia/Seoul·Pacific/Kiritimati·Pacific/Pago_Pago·America/Los_Angeles) 모두 통과, STRICT 포함. todo 1건은 #11의 월 계산 `todo`(#17 병합 뒤 제거 예정, 아직 main에 #17이 없어 그대로).
- GitHub Actions 실제 결과: #11 `6aa50a2` success(unit UTC·KST, e2e offline, `jipgil-tests (all)`), #22 `451aaad` success, #14 새 head는 단위 success·e2e 진행/결과는 PR에 기록. #29는 base 사슬에 워크플로가 없어 Actions 없음(로컬만).
- 합친 상태 e2e(smoke·features·`*_dom`): 이 환경에서 로컬 서버 실행이 허용되지 않아 **직접 실행하지 못했어요.** 대신 합친 상태 draft PR로 Actions e2e를 돌려 증거를 받았어요(PR 본문 참고).

## 6. 하지 않은 것 · 승인 필요
index.html·finance-core·loanrules.json 변경 없음, 실제 법률 계수 없음, main 병합·배포·설정 변경 없음. 슬롯 7·bankLim 교체·finance-core `capState`·INT 훅은 모두 CT 승인 대기.
