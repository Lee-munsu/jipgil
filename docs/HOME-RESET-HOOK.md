# HOME 초기화 훅 연결 안내 (HOME-DEV-005, CT-094)

공통 삭제 모듈(`lib/storage-core.js`, PR #22, INT 소유)이 키를 지우고 HOME 훅을 부르면, HOME은 **화면 안 메모리·입력칸만** 비워요. 저장소는 지우지도 다시 쓰지도 않아요.
이 문서는 `index.html`에 연결할 때(INT 단일 슬롯 승인 뒤) 그대로 붙일 수 있게 정리한 거예요. **지금은 index.html을 바꾸지 않았어요.**

## 1. 호출 규약 (#22 `registerReset(area, fn)`)
- `fn({ removed:[HOME 키], kinds:[...], source:'this-tab'|'other-tab' })` — 동기, 여러 번 불러도 같은 결과, 키 재생성 금지.
- 지워진 HOME 키: `jg-ck2`, `jg-ck2.bak`, `jg-ck`, `jg-inputs`, `jg-score` (`HC.HOME_KEYS` = storage-core의 HOME 소유 키와 같아야 해요. 테스트가 대조).

## 2. 연결 제안 (index.html, 슬롯 승인 뒤)
```js
// 저장소를 쓰지 않는 함수만 넘겨요. 계산·저장 함수는 부르지 않아요.
function homeResetHook(ctx){
  HC.homeApplyReset(ctx,{
    dropChecklist(){CKS=null;CKSAVE=true},                       // 지우기 전 체크 상태를 버림(남으면 체크 한 번에 되살아남)
    blankFields(ids){ids.forEach(id=>{const el=document.getElementById(id);if(el)el.value=''})},  // 이벤트(dispatchEvent) 없이 값만 비움
    markResultsStale(){/* 계산 결과 칸을 "다시 계산해 주세요" 상태로 — 계산 함수 호출 금지 */},
    repaintChecklist(){if($('#ck'))ckRender()}                   // ckRender는 읽기 전용
  });
}
JGStorage.registerReset('HOME',homeResetHook);
```
- `homeResetState`(PR #25)는 `HC.homeClear`로 저장소에 접근하므로 **등록하지 않아요**(정적 시험이 막아요). `homeClear('all')`은 이제 `deletion-is-int`를 돌려줘요. `homeClear('contract')`(사용자 계약 초기화 버튼)만 남아요.

## 3. 왜 계산 함수를 부르면 안 되나 (index.html 확인)
| 되살아나는 길 | 이유 |
|---|---|
| `saveInputs()` ← `calcLoan`·`calcMoney` | 화면 입력칸 값을 통째로 `jg-inputs`에 씀. 프로필에서 온 기본값(`base`: 집값·소득)도 같이 써서 **빈 칸이어도 개인 정보가 다시 저장**돼요 |
| `calcScore()` | 부를 때마다 `jg-score`에 씀 |
| `ckSave()` | 메모리의 `CKS` 전체를 `jg-ck2`에 씀 |
| 입력칸 값 그대로 + 다음 입력 | 칸 하나만 바꿔도 `saveInputs`가 나머지 칸 값까지 다시 씀 → 훅이 칸을 비워야 해요 |

## 4. 연결 때 추가할 화면 시험 (HOME-DEV-006 보완판 — 지금은 연결 전이라 실제 index.html 로는 못 돌려요)
시제품 검증: `tests/e2e/home_reset_proto.py` 가 실제 페이지에 훅을 런타임 주입해 아래 1~5를 이미 같은 순서로 돌려요(43/43). **연결 뒤에는 `<script>` 주입 부분만 지우고 `window.__JGQA.good` 대신 실제 `homeResetHook`을 쓰면 같은 시험이 그대로 통과해야 해요.** 공통 준비: 전세 흐름으로 체크리스트 화면, `Storage.prototype.setItem` 쓰기 기록, 공통 삭제는 `JGStorage.resetAll(localStorage[, kinds])`.
| # | 준비 | 조작 | 기대 결과(전부 충족) |
|---|---|---|---|
| 1 | `mn-d=5000`,`mn-h=30000` 입력(input 이벤트) | `resetAll()` | 두 칸 빈 값 · `jg-inputs`·`jg-score` 키 없음 · 삭제·훅 중 HOME 키 쓰기 0건 · `regenerated=[]` · 2.5초 대기·focus/blur/visibilitychange/pagehide 뒤에도 키 없음 · 이후 `mn-d` 하나만 입력하면 `jg-inputs.vals`에 `mn-d`만 |
| 2 | 체크 3개 | `resetAll()` → 체크 1개 | 삭제 직후 체크 0개·`jg-ck2` 없음 · 1개 체크 뒤 저장값에 그 1개만(지운 3개 없음) |
| 3 | 탭 A(훅 연결)·탭 B | B에서 `resetAll()` | A에 storage 이벤트 도착 → A 입력칸 비움·체크 0개(`source:'other-tab'`) · A가 키를 다시 만들지 않음 · A에서 칸 하나 입력 시 그 칸만 저장 |
| 4 | 1~3 각각 | `resetAll()` 반환값 | `regenerated: []`, `hooks.errors: []` |
| 5 | 정적 | `tests/home-reset.test.mjs` | `homeResetHook` 본문에 `HC.HOME_FORBIDDEN_IN_RESET` 이름 없음, `homeResetState` 는 `registerReset` 에 등록 안 됨 |
| 6 (INT 의존) | 프로필(`jg-profile`)이 있는 상태 | `resetAll()` 후 `mn-d` 하나 입력 | `jg-inputs.base`에 프로필 값(집값·소득)이 **다시 쓰이지 않음** — 지금은 쓰여요(아래 R1). INT 삭제 훅이 `R=null`·첫 화면 복귀를 해야 통과 |
| 7 (선택 삭제) | 체크 3개+입력칸 | `resetAll(['personal'])` / `(['record'])` / `(['setting'])` / `([])` | personal: 입력·점수 정리, 체크·`jg-ck2`·`jg-ck2.bak` 유지 · record: 체크 정리, 입력칸·`jg-inputs` 유지 · setting/`[]`/`saved`: HOME 훅 호출 안 함·상태 그대로(`[]`는 `empty-kinds` 거부) |
| 8 (`jg-ck2.bak`) | 손상된 `jg-ck2`를 가진 채 체크 1회(백업 생성) | 기본 삭제 / `['personal']` | 기본: `jg-ck2.bak` 삭제·새로고침 뒤에도 안 생김 · personal만: 원본 그대로 남음(설계) · `jg-ck2` 없이 `.bak`만 있어도 상태에 되살리지 않음·정상 기록 생성 때 덮어쓰지 않음 |

### 재현된 위험(시제품 QA, 연결 전 수정 불가·소유 밖 포함)
| ID | 내용 | 소유·조치 |
|---|---|---|
| R1 | 삭제 뒤 같은 탭에서 칸 하나만 입력해도 메모리 `R.u`(프로필)에서 `base`(집값·소득)가 `jg-inputs`에 다시 쓰임 | INT 삭제 훅이 `R` 비움·첫 화면 복귀. HOME 훅으론 불가 |
| R2 | HOME 키가 하나도 없으면(저장 실패 기기) `personal` 삭제에서도 HOME 훅이 불리지 않아 칸 값이 화면에 남음(`storage-core.runHooks`는 지워진 키가 있는 분야만 호출) | INT: kinds에 해당 종류가 있으면 키가 없어도 호출하거나, 첫 화면 복귀로 가림 |
| R3 | `jg-ck2.bak`은 사용자가 만든 적 없는 손상 원본 복사본이라 화면에 안 보이는데, `record`를 고르지 않으면 계속 남음 | INT 삭제 목록 문구·SEC 정책. 1회 백업 정책은 임시 유지(SEC/INT 승인 전 변경 금지) |
| (대조) | 훅 미연결 탭에서는 삭제 직후 체크 한 번에 지운 3개가 되살아나고, 다른 탭 삭제 뒤 칸 입력이 지운 값을 다시 저장함 | 훅 연결 필요성의 근거. 체크 자체는 기존 `storage` 리스너(`ckLoad`)가 다른 탭 삭제를 반영 |

## 5. 남은 한계
- 구버전 코드가 열린 탭은 지운 뒤에도 `jg-ck`를 다시 쓸 수 있어요(코드로 막지 못함). 새 화면은 자동으로 인정하지 않고 "이어 쓰기" 질문만 띄워요. 삭제 화면에 "다른 탭을 닫아 주세요" 안내를 권장해요(INT 화면).
- 결과 화면을 새로 열면 `calcLoan`/`calcMoney`가 `jg-inputs`를 새로 만들어요(정상 동작: 사용자가 다시 화면을 쓴 것). 프로필(`jg-profile`)이 지워지면 질문부터 다시 시작하니 개인 정보는 다시 입력을 받아야 생겨요.
