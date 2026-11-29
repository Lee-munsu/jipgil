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
이 기기 브라우저(localStorage)에 집길 값 9개가 남아요. 서버로 보내지는 않지만, 같은 기기를 쓰는 다른 사람이 볼 수 있어요. 지금은 지우는 버튼이 없어요(브라우저 설정에서만 가능).

| 종류 | 키 | 기본 삭제 |
|---|---|---|
| 개인(personal) | `jg-profile`(답한 조건), `jg-inputs`(계산기 금액), `jg-score`(청약 가점) | ✅ |
| 기록(record) | `jg-ck`(예전 체크), `jg-ck2`(계약 전 체크), `jg-aurate`(저장한 낙찰가율) | ✅ |
| 설정(setting) | `jg-mode`, `jg-theme`, `jg-fold` | 선택(기본은 남김) |

sessionStorage·쿠키·IndexedDB는 지금 쓰지 않아요(점검: `index.html`에서 검색 0건). 새로 쓰게 되면 이 목록에 먼저 올려요.

### 3-2. 순수 모듈 `lib/storage-core.js` (이번 PR, 화면 연결 전)
- `KEYS`: 위 표 그대로(주인 개발실·종류·이름). **CODE-OWNERSHIP 저장 키 표와 같은지 테스트가 확인**해요.
- `inventory(store)`: 남아 있는 키와 크기만 돌려줘요(값은 돌려주지 않음 → 삭제 화면에 개인정보를 다시 띄우지 않음).
- `clearKeys(store, kinds)`: 등록된 키만 지워요. `localStorage.clear()`는 쓰지 않아요(같은 주소의 다른 값까지 지워질 수 있어서). 지운 뒤 다시 읽어 확인하고 실패 목록을 돌려줘요.
- `unregistered(store)`: 목록에 없는 `jg-` 키를 찾아요(새 기능이 목록에 안 올린 경우 테스트에서 잡기).
- 시험 6개(`tests/storage-core.test.mjs`): 기본 삭제 범위, 설정 포함 삭제, 모르는 종류 거부, 다른 키 보존, 삭제 실패·오류, 읽기 막힘(사생활 보호 모드), 문서 표 일치.

### 3-3. 화면 연결안 (CT 승인 뒤 별도 PR)
- 위치: 바닥글(footer)의 출처 아래 **"이 기기에 저장된 내 정보 지우기"** 버튼 1개 + 결과 첫 화면 `조건 다시 입력하기` 옆 작은 글자 링크. 어느 페이지에서나 같은 함수 사용.
- 누르면 시트(기존 `#sheet` 재사용)에 `inventory` 결과를 이름으로만 보여줌 → "개인 정보와 기록 지우기"(기본) / "화면 설정까지 모두 지우기" 두 버튼 + 취소. 되돌릴 수 없다는 문구.
- 지운 뒤: 화면 안 변수(`U`, 계산기 입력, 체크 상태)도 비우고 첫 화면으로. 결과는 `#tip`(role=status)으로 "지웠어요 / ○개는 지우지 못했어요"를 읽어 줘요.
- 영역 영향: HOME(체크·계산기), AUC(낙찰가율)는 **화면 안 상태 초기화 함수 1개씩**만 노출하면 돼요(`JGStorage`가 부름). 영역 코드는 각 개발실이 고쳐요.
- e2e(`tests/e2e/common_ui_dom.py` 신설 예정): 값 9개 심기 → 지우기 → 새로고침 뒤 질문지 첫 화면, 설정 유지, 키보드만으로 가능, 360px.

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
