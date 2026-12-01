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

## 4. 연결 때 추가할 화면 시험 (지금은 연결 전이라 못 돌려요)
1. 입력칸에 값 → 공통 삭제 → 칸이 비고 `jg-inputs`·`jg-score` 키가 없음 → 다른 칸 하나를 입력해도 이전 칸 값이 다시 저장되지 않음.
2. 체크 3개 → 공통 삭제 → 체크 0개 → 체크 1개 → 저장값에 그 1개만(지운 3개 없음).
3. 다른 탭 삭제(`storage` 이벤트, `source:'other-tab'`) → 같은 정리.
4. 삭제 뒤 `JGStorage.recheck`가 `regenerated: []`.
5. 정적 시험(`tests/home-reset.test.mjs`)이 `homeResetHook` 본문에 금지 이름(`HC.HOME_FORBIDDEN_IN_RESET`)이 없는지 자동 검사해요(연결되면 자동으로 켜짐).

## 5. 남은 한계
- 구버전 코드가 열린 탭은 지운 뒤에도 `jg-ck`를 다시 쓸 수 있어요(코드로 막지 못함). 새 화면은 자동으로 인정하지 않고 "이어 쓰기" 질문만 띄워요. 삭제 화면에 "다른 탭을 닫아 주세요" 안내를 권장해요(INT 화면).
- 결과 화면을 새로 열면 `calcLoan`/`calcMoney`가 `jg-inputs`를 새로 만들어요(정상 동작: 사용자가 다시 화면을 쓴 것). 프로필(`jg-profile`)이 지워지면 질문부터 다시 시작하니 개인 정보는 다시 입력을 받아야 생겨요.
