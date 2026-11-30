# 집길 개발 환경 정리 (CT-013)

- 담당: 통합개발실(INT) · 작성일: 2026-11-30 · 상태: **설계·측정 문서 + 순수 모듈**. `index.html`은 바꾸지 않았어요(CT 작업 순서 승인 뒤).
- 함께 보는 문서: `docs/INTEGRATION-PLAN.md` 8절(CI·병합 막기), `docs/CODE-OWNERSHIP.md`(PR #14, 저장 키 표), PR #15 `docs/ux`(UX-002 완료 기준).

## 1. main 보호 규칙 설정 절차

저장소 관리자(Lee-munsu)가 GitHub 화면에서 한 번 설정해요. 통합개발실 권한으로는 설정을 바꾸지 않았어요.

1. 저장소 → **Settings → Rules → Rulesets → New ruleset → New branch ruleset**
2. 이름 `main 보호`, Enforcement status **Active**
3. **Bypass list: 비워 둠**(관리자도 PR을 거치게. 긴급 수정이 필요하면 그때 잠깐 추가하고 기록)
4. Target branches → **Add target → Include default branch**(main)
5. 규칙 체크
   - ☑ Restrict deletions(지우기 막기)
   - ☑ Block force pushes(강제 덮어쓰기 막기)
   - ☑ Require a pull request before merging — Required approvals **1**, ☑ Dismiss stale approvals when new commits are pushed, ☑ Require conversation resolution
   - ☑ Require status checks to pass — ☑ Require branches to be up to date, 검사 추가: **`jipgil-tests (all)`** (2절 조건을 갖춘 뒤)
   - ☐ Require linear history는 켜지 않음(쌓인 PR을 merge commit으로 합치는 지금 방식 유지)
6. **Create**. 확인: main에 직접 push → 거부되는지, 검사 실패 PR의 Merge 버튼이 막히는지.

참고: 개인 무료 저장소에서도 공개 저장소면 Rulesets를 쓸 수 있어요. 비공개로 바꾸면 요금제에 따라 막힐 수 있으니 그때는 Settings → Branches → Branch protection rule(같은 항목)로 해요.

## 2. 필수 검사 `jipgil-tests (all)` 적용 준비

GitHub는 **main에서 한 번이라도 실행된 검사 이름**만 필수 검사 목록에서 고를 수 있어요. 순서:

| 순서 | 할 일 | 조건 |
|---|---|---|
| 1 | PR #11(작업 흐름 `.github/workflows/jipgil-tests.yml`, 5805610 고정)을 main에 병합 | CT 승인 |
| 2 | main에서 Actions 실행 1회 확인 → `jipgil-tests (all)`이 초록 | 병합 직후 자동 |
| 3 | 1절 5번에서 `jipgil-tests (all)` 추가 | 관리자 |
| 4 | 열린 PR마다 main을 받아 다시 실행(Update branch) | 각 개발실 |

- `all`은 `unit`(UTC·Asia/Seoul)과 `e2e`(외부 요청 막음, `*_dom.py`)를 모두 기다리는 묶음이라, 필수 검사는 이것 하나만 걸면 돼요. 새 영역 테스트는 `tests/e2e/<영역>_dom.py` 이름으로 넣으면 자동으로 포함돼요.
- `tests/*.test.mjs`는 이름 규칙으로 자동 포함 → 이번 `tests/storage-core.test.mjs`, PR #19 `tests/regulations.test.mjs`도 들어가요.
- 실시간 외부 API 확인(R-ONE, 브이월드 등)은 필수 검사에 넣지 않아요(외부 장애로 병합이 막히지 않게).

## 3. 개인정보 삭제 공통 기능 설계

### 3-1. 지금 상태
이 기기 브라우저(localStorage)에 집길 값 10개가 남아요(CT-021: PR #21의 `jg-ck2.bak` 추가, 키 목록 버전 2). 서버로 보내지는 않지만, 같은 기기를 쓰는 다른 사람이 볼 수 있어요. 지금은 지우는 버튼이 없어요(브라우저 설정에서만 가능).

| 종류 | 키 | 기본 삭제 |
|---|---|---|
| 개인(personal) | `jg-profile`(답한 조건), `jg-inputs`(계산기 금액), `jg-score`(청약 가점) | ✅ |
| 기록(record) | `jg-ck`(예전 체크), `jg-ck2`(계약 전 체크 — 지난 계약 보관 `archive` 최근 3개 포함), `jg-ck2.bak`(손상 원본 백업, #21), `jg-aurate`(저장한 낙찰가율) | ✅ |
| 설정(setting) | `jg-mode`, `jg-theme`, `jg-fold` | 선택(기본은 남김) |

sessionStorage·쿠키·IndexedDB는 지금 쓰지 않아요(점검: `index.html`에서 검색 0건). 새로 쓰게 되면 이 목록에 먼저 올려요.

### 3-2. 순수 모듈 `lib/storage-core.js` (이번 PR, 화면 연결 전)
- `KEYS`: 위 표 그대로(주인 개발실·종류·이름). **CODE-OWNERSHIP 저장 키 표와 같은지 테스트가 확인**해요.
- `inventory(store)`: 남아 있는 키와 크기만 돌려줘요(값은 돌려주지 않음 → 삭제 화면에 개인정보를 다시 띄우지 않음).
- `clearKeys(store, kinds)`: 등록된 키만 지워요. `localStorage.clear()`는 쓰지 않아요(같은 주소의 다른 값까지 지워질 수 있어서). 지운 뒤 다시 읽어 확인하고 실패 목록을 돌려줘요.
- `unregistered(store)`: 목록에 없는 `jg-` 키를 찾아요(새 기능이 목록에 안 올린 경우 테스트에서 잡기).
- `registerReset` · `resetAll`(삭제 → 훅 → 재생성 확인) · `onStorageEvent`(다른 탭) · `ownerOf` · `REGISTRY_VERSION`(CT-021)
- 시험 17개(`tests/storage-core.test.mjs`, 읽기·삭제·재확인 실패 사례 포함): 기본 삭제 범위, 설정 포함 삭제, 모르는 종류 거부, 다른 키 보존, 삭제 실패·오류, 읽기 막힘(사생활 보호 모드), 문서 표 일치.

### 3-2-1. 삭제 범위 확정 (CT-017·CT-021)
- **전체 삭제 ≠ HOME 계약 초기화.** HOME의 '새 계약 시작'(#21)은 지금 기록을 `jg-ck2` 안 `archive`로 옮기는 HOME 기능이고 `JGStorage`를 쓰지 않아요. 공통 삭제는 `jg-ck2` 전체(보관분 포함)와 `jg-ck`·`jg-ck2.bak`을 함께 지워요(같은 기기의 다른 사람이 지난 계약 기록을 볼 수 없게).
- 기본 = 개인 + 기록. 화면 설정(`jg-mode` `jg-theme` `jg-fold`)은 사용자가 고를 때만.
- 새 저장 키를 만드는 PR은 **같은 PR에서** `KEYS`에 등록하고 `REGISTRY_VERSION`을 올려요. 등록 안 된 `jg-` 키는 `unregistered()`가 찾아요(화면 테스트에서 실패로 쓸 예정).

### 3-2-2. 분야별 초기화 훅 규격 (CT-021 확정안)
```js
// 각 개발실이 자기 영역 코드 안에서 한 번 등록
JGStorage.registerReset('HOME', function (ctx) {
  // ctx = { removed: ['jg-ck2', ...이 분야 키만], kinds: ['personal','record'], source: 'this-tab' | 'other-tab' }
  // 메모리 상태만 비우고 다시 그리기. 지워진 키에 다시 쓰지 않기.
});
```
| 규칙 | 내용 | 확인 방법 |
|---|---|---|
| 분야 | `INT` `HOME` `AUC` `REDEV` `MAP` 중 하나, 분야당 함수 1개 | `registerReset` 반환 `ok:false` |
| 호출 | 지운 키의 주인 분야만, **INT는 마지막**(첫 화면으로 돌리기) | 단위 시험 |
| 동기·멱등 | 여러 번 불러도 같은 결과. 비동기 저장 금지 | 코드 검토 |
| 재생성 금지 | 훅이 지운 키를 다시 쓰면 `regenerated`로 실패 처리 | `resetAll` 재확인 |
| 예외 | 한 분야 예외는 다른 분야를 막지 않음, `hooks.errors`로 보고 → 화면은 "일부를 지우지 못했어요" | 단위 시험 |
| 훅 없음 | 키는 지우고 `hooks.missing`으로 알림 → 그 분야는 새로고침 안내 | 단위 시험 |
| 다른 탭 | 공통 코드가 `storage` 이벤트를 받아 `onStorageEvent`로 같은 훅을 `source:'other-tab'`으로 부름. HOME #21의 기존 `storage` 처리기(jg-ck2 다시 읽기)와 겹쳐도 결과 같음(빈 상태) | 화면 시험(두 탭) |

분야별로 비워야 할 메모리 상태(연결 PR에서 각 개발실이 구현):
| 분야 | 키 | 비울 상태(예) |
|---|---|---|
| INT | `jg-profile` (설정 선택 시 `jg-mode` `jg-theme` `jg-fold`) | 답한 조건 `U`, 결과 화면 → 첫 화면, 페이지 번호 |
| HOME | `jg-inputs` `jg-score` `jg-ck` `jg-ck2` `jg-ck2.bak` | 계산기 입력칸, 청약 가점, 체크리스트 상태 `CKS` |
| AUC | `jg-aurate` | 저장한 낙찰가율, 경매 계산 입력 |
| REDEV · MAP | 없음(지금 저장 키 없음) | 키를 만들면 등록 + 훅 |

### 3-2-2-1. 공통 인터페이스 확정 (CT-045-R1)
**확정**: `JGStorage.registerReset(area, fn)` 하나. 분야별 이름은 자유지만 아래 계약을 지켜요.
| 항목 | 확정 내용 |
|---|---|
| 등록 | `registerReset('HOME', ctx => …)` — 분야당 1개, 다시 등록하면 교체. 반환 `{ok}` / `{ok:false,error}` |
| 훅이 하는 일 | **메모리 상태·화면만** 비움. **저장소 키는 지우지도 쓰지도 않음**(키 삭제는 공통 `resetAll`이 함, 훅이 쓰면 `regenerated`로 실패) |
| 인자 | `ctx = {removed:[이 분야 키], kinds, source:'this-tab'\|'other-tab'}` |
| HOME(#25) 연결 | `registerReset('HOME', ctx => homeResetState('all'))` — **`HC.homeClear`는 공통 삭제에서 부르지 않음**(HOME 단독 '계약 초기화' 전용). HOME_KEYS 5개(`jg-ck2` `jg-ck2.bak` `jg-ck` `jg-inputs` `jg-score`)는 `KEYS`의 HOME 항목과 같아야 해요(대조 시험은 병합 뒤 HOME·INT 공동) |
| 성공 판정 | `resetAll().ok` = 키 삭제 실패 0 **그리고 읽기 불가 0** **그리고** 훅 오류 0 **그리고** 재생성·재확인 불가 0. 하나라도 있으면 화면은 "지웠어요"가 아니라 "일부를 지우지 못했어요(목록)"로 안내 |
| 반환 모양 | `{ok, removed[], failed[], unreadable[], hooks{called,missing,errors}, regenerated[]}`, 인자 오류는 `error`(`no-store` `empty-kinds` `unknown-kind:…`) |

읽기 실패(QA-004 P1): 저장소 읽기가 예외를 던지면 '원래 없음'이 아니라 `unreadable`이에요. 이때 지워졌는지 확인할 수 없으므로 `removed`에 넣지 않고 `ok:false`예요. `inventory`는 `readable:false`, `recheck`는 `unreadable`로 알려요.

### 3-2-3. DESIGN_SYSTEM(#10) 요구 반영
- **구버전 탭 재생성**: 훅이 없는 예전 코드가 열린 탭은 메모리 값을 다시 저장할 수 있어요. 화면은 지운 직후·3초 뒤·다른 탭 `storage` 이벤트 때 `recheck(store, removed)`를 불러, 다시 생긴 키가 있으면 "다른 탭에 열린 집길을 닫고 한 번 더 지워 주세요"를 띄워요. `recheck`는 키 이름과 분야만 돌려줘요(값·개인정보를 로그에 남기지 않음).
- **관심 저장(`saved`)**: 관심 물건·지역(R2·R6 예정)은 기본 삭제에서 빼고 따로 고르게 범주만 마련(지금 키 없음).
- **공용 기기 안내**: 삭제 시트 첫 줄 "이 기기에만 저장돼요. 여러 사람이 쓰는 기기라면 다 쓴 뒤 지워 주세요."
- 계약 초기화(HOME)와 전체 삭제는 다른 버튼·다른 문구.

### 3-3. 화면 연결안 (CT 승인 뒤 별도 PR)
- 위치: 바닥글(footer)의 출처 아래 **"이 기기에 저장된 내 정보 지우기"** 버튼 1개 + 결과 첫 화면 `조건 다시 입력하기` 옆 작은 글자 링크. 어느 페이지에서나 같은 함수 사용.
- 누르면 시트(기존 `#sheet` 재사용)에 `inventory` 결과를 이름으로만 보여줌 → "개인 정보와 기록 지우기"(기본) / "화면 설정까지 모두 지우기" 두 버튼 + 취소. 되돌릴 수 없다는 문구.
- 지운 뒤: 화면 안 변수(`U`, 계산기 입력, 체크 상태)도 비우고 첫 화면으로. 결과는 `#tip`(role=status)으로 "지웠어요 / ○개는 지우지 못했어요"를 읽어 줘요.
- 영역 영향: HOME(체크·계산기), AUC(낙찰가율)는 **화면 안 상태 초기화 함수 1개씩**만 노출하면 돼요(`JGStorage`가 부름). 영역 코드는 각 개발실이 고쳐요.
- e2e(`tests/e2e/common_ui_dom.py`, #11에 신설됨 — 연결 PR에서 항목 추가): 값 10개 심기 → 지우기 → 다른 탭 반영 → 재생성 없음 → 지우기 → 새로고침 뒤 질문지 첫 화면, 설정 유지, 키보드만으로 가능, 360px.

## 4. UX-001 U1·U2 재현 (기준: PR #15 UX-002 4절)

측정 스크립트: `tests/e2e/repro_u1_u2.py` (이름이 `*_dom.py`가 아니라 필수 검사에 안 들어감). 경로 5개(매매·전세·월세·재개발·경매), 390px·360px(움직임 줄이기)·1280px.
- main: 로컬 `origin/main`. 합친 상태: main + #2 #1 #4 #6 #5 #8 #11 #14 #12 #19 (#17 포함, 단위 142 통과 상태).

### 4-1. U2 결과 첫 화면 빈 공간 — **재현됨, 원인 확인**

| 상태 | 화면 | 첫 글자 위치(머리 아래 72px) | `.prof` opacity | 안 보이는 `.rv` |
|---|---|---|---|---|
| main | 390px | 296~333px (**빈 공간 약 224~261px**) | 0 | 1개(=`.prof`) |
| main | 360px 움직임 줄이기 | 94px ✅ | 1 | 0 |
| main | 1280px | 259~275px | 0 | 1개 |
| 합친 상태 | 390px | 매매 782px · 전세/월세 765px · 재개발·경매 333px | 0 | 1개 |

원인: `showPage()`가 **보이는 구역(`section.blk`) 안의** `.rv`에만 `in`을 붙여요. 첫 화면의 프로필 카드 `#app .prof.rv`는 구역 밖이라 IntersectionObserver를 기다리는데, 페이지 전환 직후에는 보이지 않은 채 남아요(움직임 줄이기 설정에서는 `reveal()`이 바로 `in`을 붙여 정상). 합친 상태에서 매매·전세·월세가 더 나쁜 건 #4가 프로필 카드 아래 내용을 늘려 투명한 카드 높이가 커졌기 때문이에요(원인은 같음). 경매 PR #5의 `auShow`와 같은 종류의 문제예요.

수정안(공통, 1줄): `showPage()`에서 `pf.hidden=i!==0` 다음에 `if(i===0)pf.classList.add('in')` — 또는 일반화해서 `#app > .rv`(구역 밖 카드) 모두에 `in`. 영향: 첫 화면 등장 움직임 1개가 생략될 뿐, 다른 영역 동작 변화 없음.

### 4-2. U1 '용어' 버튼·하단 메뉴 가림 — **재현됨, 기준 해석 필요**

| 상태(390px) | 매매 | 전세 | 월세 | 재개발 | 경매 |
|---|---|---|---|---|---|
| main: 지나가는 겹침(200px마다) | 70 | 45 | 41 | 37 | 48 |
| main: **끝까지 가려짐** | 4 | 2 | 2 | 0 | 0 |
| 합친 상태: 끝까지 가려짐 | 8 | 2 | 2 | 0 | 5 |

- "끝까지 가려짐" = 어느 스크롤 위치에서도 떠 있는 요소와 안 겹친 채 화면에 다 들어오지 못한 요소(긴 표처럼 원래 화면보다 큰 요소는 뺌). 사용자가 **절대 온전히 볼 수 없는** 글자·버튼이라 이게 진짜 결함이에요.
- 1280px: 겹침 0(재개발 2). 끝 여백 판정 'False'는 넓은 화면에서 하단 메뉴가 옆 세로 메뉴로 바뀌어 높이(340~386px)를 잘못 잰 **측정 오류** → 넓은 화면은 끝 여백 판정에서 빼야 해요.
- **기준 문제**: UX-002 U1은 "200px씩 내리며 겹치는 요소 0개"인데, 하단 고정 메뉴·떠 있는 버튼이 있는 한 스크롤 중 아래로 지나가는 겹침은 0이 될 수 없어요(모든 앱이 같음). CT 확인 요청: U1 자동 기준을 **"끝까지 가려짐 0개 + 페이지 끝 여백 ≥ 떠 있는 요소 높이 + 16px(모바일만)"**으로 해석해도 되는지.

수정안(CT 순서 승인 뒤, 공통 CSS 위주):
1. 끝 여백: `body.paged.has-dock main`에 `padding-bottom: calc(92px + 52px + 16px + env(safe-area-inset-bottom))`(하단 메뉴 위로 '용어' 버튼이 올라가 있는 높이만큼) → "끝까지 가려짐"의 대부분(페이지 끝 이전·다음 버튼, 마지막 안내문) 해소 예상.
2. '용어' 버튼: 모바일(≤1099px)에서 하단 메뉴가 켜지면 글자 없는 44px 원형으로 줄이거나, 아래로 스크롤하는 동안 숨기고 위로 올릴 때 보이기. 어느 쪽이 나은지는 UX 판단 → CT 결정.
3. 회귀 테스트: 수정 PR에서 `repro_u1_u2.py`의 판정을 `common_ui_dom.py`로 옮겨 필수 검사에 포함.

## 5. UX 측정 스크립트 도입 범위 검토

| 단계 | 넣는 것 | 필수 검사? | 이유 |
|---|---|---|---|
| 지금(이번 PR) | `repro_u1_u2.py` — 수치만 출력·JSON 저장 | 아니요 | main이 아직 기준 미달이라 넣으면 모든 PR이 막혀요 |
| U1·U2 수정 PR | 같은 판정을 `common_ui_dom.py`의 통과/실패로 | **예** | 고친 뒤 다시 나빠지지 않게 |
| 그 뒤 | UX-002의 다른 자동 항목(U3~U10 중 '자동' 표시) — 키보드 이동, 360px 가로 넘침 0, 글자 대비 | 하나씩, 통과 확인 뒤 | 한꺼번에 넣으면 원인 찾기 어려움 |
| 넣지 않음 | 실제 기기 확인, 사용자 이해도 조사, 시간 측정(초) | 아니요 | 기계마다 흔들려 CI에서 거짓 실패. 사람 확인 기록으로 남김 |

- 실행 시간: 5경로 × 3화면 약 5분. 필수 검사에는 390px만(약 1분 30초), 전체는 주 1회 수동 실행(`workflow_dispatch`)을 권장.
- 측정 코드는 공통 도우미(`tests/e2e/common.py`)만 써서 영역 테스트와 겹치지 않아요. 측정 항목 정의는 UX-002 문서가 기준이고, 이 스크립트는 그 정의를 바꾸지 않아요.
