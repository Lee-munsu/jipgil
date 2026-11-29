# 집길 통합 개발 계획 (통합개발실 관리)

- 업무번호: DEV-001 · 작성: Claude 통합개발실 · 기준: main `05bbdf6`, 2026-11-29
- 이 문서는 **병합 순서, 공용 구역, 모듈화 단계, 통합 점검 방법**만 다뤄요.
  규칙은 `docs/AI-COLLABORATION.md`, 현황과 인수인계는 `docs/HANDOFF.md`(둘 다 PR #1·#2), 데이터 규격은 `docs/shared-map-data-contract.md`(`chatgpt/data-pipeline`)를 따르고, 여기에 다시 적지 않아요.

## 1. 열린 PR과 의존관계 (2026-11-29 확인)

| PR | 가지 → 대상 | 바뀐 파일 | 의존 |
|---|---|---|---|
| #1 | `docs/chatgpt-claude-handoff` → main | docs 3개(초안) | 없음 |
| #2 | `claude/review-handoff` → **#1 가지** | docs 4개(#1 내용 + HANDOFF 채움 + 경매 검토) | #1 위에 쌓임 |
| #4 | `claude/home-p0-beginner` → main | index.html, lib/home-core.js, tests 1개 | 없음 |
| #6 | `claude/home-p0-safety` → **#4 가지** | index.html, lib/home-core.js, data/fraud.json, tests 2개 | #4 위에 쌓임 |
| #5 | `claude/auction-safety` → main | index.html(경매 부분), tests 1개 | 없음 |
| #7 | `claude/shared-contract-review` → `chatgpt/data-pipeline` | docs 1개 | data-pipeline 위 |

### 권장 병합 순서
1. **#2 → #1 가지**, 그다음 **#1 → main** (문서만, 화면 영향 없음)
2. **#4 → main** — 반드시 **"Create a merge commit"** 방식. Squash로 합치면 #6이 #4의 커밋을 다시 들고 있어 충돌이 나요.
3. **#6의 대상(base)을 main으로 변경** → 차이가 #6 커밋 1개만 남는지 확인 → #6 → main
4. **#5 → main** (#4·#6과 순서 바꿔도 됨, 아래 시험 결과 참고)
5. #7은 data-pipeline 내부 문서라 위 순서와 무관. 단, data-pipeline을 main에 합치기 전에 아래 3절 ①을 먼저 해결.

## 2. index.html 동시 수정 시험 결과 (#4·#5·#6)

- 시험 병합: main 위에 #2 → #1 → #4 → #6 → #5, 그리고 #5 → #4 → #6 두 순서 모두 **충돌 없음**.
- 겹치는 위치: #4·#6은 CSS 305·363줄 부근, 주거 함수(510~655줄), 전역 click 처리기. #5는 CSS 241줄, 경매 함수(758~807줄), 전역 submit 처리기. **같은 줄을 고친 곳은 없음.** 다만 전역 이벤트 처리기와 CSS 블록은 둘 다 건드려 다음 PR부터 충돌 위험이 큰 곳이에요(4절 공용 구역).
- 합친 결과: `node --test tests/*.test.mjs` 45개 통과(UTC·Asia/Seoul), 인라인 스크립트 문법 검사 통과, `tests/e2e/smoke.py` 28화면(7상황 × 라이트·다크 × 360·1280px) 통과. 결과 페이지 수 main과 같음(매매·결혼·출산·잘 모르겠어요 7, 전세·재개발·경매 6).
- localStorage 키 충돌 없음: `jg-theme jg-profile jg-fold jg-mode jg-inputs jg-ck jg-score jg-aurate`.

## 3. 통합 전에 풀어야 할 문제

1. **`chatgpt/data-pipeline`이 main보다 21커밋 뒤** (168905f 기준). main에 직접 올라간 워크플로와 `.github/workflows/jipgil-geocode-review.yml`이 충돌하고, 이 가지는 `jipgil-public-data-smoke.yml`을 지운 상태예요. 담당(ChatGPT)이 main을 받아 정리한 뒤 PR로 올려야 해요.
2. **#6 쌓인 PR**: 1절 2·3번 순서를 지키지 않으면 충돌.
3. **#6 체크리스트 2·3번 문구 변경**: 예전 사용자가 체크한 `jg-ck` 값이 새 문구에 그대로 남아요. 병합 전에 키 버전을 올릴지(`jg-ck` → `jg-ck2`) 정하는 걸 권해요.
4. **PR에서 테스트가 자동으로 돌지 않음**: 테스트는 PR 작성자가 직접 돌린 결과만 있어요. 5절 M1에서 Actions 추가 제안.
5. **지워도 되는 가지**(모두 main에 반영됐거나 다른 가지로 대체): `docs/ai-collaboration`, `claude/handoff-doc`(→ #2), `page-preview`, `zone-map`(→ zone-national), `rent-visual`, `price-map`, `auction-stats`(→ auction-statlink), `auction-statlink`, `zone-national`, `release-1129`. 이 작업 환경에서는 가지 삭제가 막혀 있어 운영자가 GitHub에서 지워야 해요.

## 4. index.html 공용 구역 (고치기 전에 통합개발실에 알리기)

> 개발실별 전체 소유권과 단계적 분리 순서(S1~S8)는 `docs/CODE-OWNERSHIP.md`(DEV-005)를 기준으로 해요.

여러 영역이 함께 쓰는 곳이라, 한 PR이 바꾸면 다른 PR이 깨지기 쉬워요. PR 설명에 "공용 구역 변경: 있음/없음"을 적어 주세요.

| 공용 구역 | 위치(05bbdf6 기준 대략) | 이유 |
|---|---|---|
| CSS 색 변수·공통 클래스(`:root`, `.card .btn .badge .fold`) | `<style>` 앞부분 | 라이트·다크 전체 |
| `store`, `$`, `$$`, `esc`, `won` 등 도우미 | 스크립트 첫머리 | 모든 영역 |
| `showResults` / `showInvest` / `buildDock` / `DOCKL` | 결과·투자 조립 | 페이지 순서·하단 독 |
| `paginate` / `showPage` / `jump` | 페이지 넘기기 | 모든 결과 화면 |
| 전역 `click`·`submit`·`input` 처리기 | "이벤트" 구역 | 한 줄짜리 큰 처리기라 충돌 1순위 |
| 자료 불러오기 `Promise.all([...])` 목록 | "시작" 구역 | 파일 하나라도 없으면 전체가 멈춤 |
| localStorage 키 | 곳곳 | 이름 겹침·형식 변경 |

영역별 코드(주거 `home`·`ruleSec`·`calcLoan`·`calcMoney`…, 정비사업 `rd*`, 경매 `au*`/`AUC`, 시세 지도 `pm*`)는 해당 담당이 고쳐요.

## 5. 점진적 모듈화 단계

원칙: **한 번에 한 영역, 동작은 그대로, 옮기기와 고치기는 다른 PR**. 각 단계는 별도 가지·PR이고, 단계마다 `node --test`와 `tests/e2e/smoke.py` 결과가 main과 같아야 해요. 빌드 도구(번들러)는 쓰지 않아요 — 지금처럼 정적 파일 그대로 Cloudflare Pages에 올라가요.

이미 쓰고 있는 방식이 두 가지예요: 주거는 `lib/home-core.js`(파일 분리, `window.JGHome`/require), 경매는 index.html 안 `/* ==AUCALC-START== */` 표시 구간을 테스트가 잘라 읽음. **앞으로는 `lib/<영역>-core.js` 방식 하나로 맞춰요.**

| 단계 | 내용 | 위험 | 시점 |
|---|---|---|---|
| M0 | 이 문서 + `tests/e2e/smoke.py` (코드 변경 없음) | 없음 | 지금 (이 PR) |
| M1 | PR마다 `node --test`(UTC·KST)·스모크·기능 회귀를 돌리는 Actions 워크플로 → **DEV-002, `jipgil-tests.yml`** | 없음(화면 무관) | 지금 (DEV-002 PR) |
| M2 | 경매 `AUC` 구간 → `lib/auction-core.js` 이동. 테스트를 require 방식으로 교체. index.html엔 `<script src>` 한 줄 | 낮음 | #5 병합 후 |
| M3 | 영역 경계 표시 통일: `/* ==AREA:home START== */` … `END` (home·redev·auction·pricemap·zonemap·common). 코드 위치는 그대로, 주석만 | 매우 낮음 | M2와 같이 또는 다음 |
| M4 | 전역 이벤트 처리기 나누기: 영역마다 자기 `document.addEventListener`를 가진 작은 처리기로 분리(동작 동일). 공용 처리기엔 공통 동작만 남김 | 중간 — 이벤트 순서 확인 필요 | M3 후, 영역 PR이 없는 때 |
| M5 | 공통 데이터 어댑터 `lib/shared-data.js` (PR #7 1단계 계획 그대로. 매니페스트 없으면 기존 파일 사용 → 화면 영향 0) | 낮음 | 규격 v0.2 확정 후 |
| M6 | 영역 화면 함수(`rd*`, `au*`, `pm*`)를 `lib/<영역>-ui.js`로 하나씩 이동. 한 PR에 한 영역 | 중간 | M4 후, 영역별 협의 |
| (보류) | CSS 파일 분리 | 첫 화면 깜박임·요청 수 증가 | 필요해질 때 다시 검토 |

M2~M4는 "옮기기만" 하므로 영역 담당의 진행 중 PR이 없을 때 해요. 진행 중 PR이 있으면 그 PR을 먼저 합치고 옮겨요.

## 6. 협업 문서 체계

| 무엇을 | 어디에 (하나만) | 고치는 사람 |
|---|---|---|
| 협업 규칙 | `docs/AI-COLLABORATION.md` | 운영자 승인으로 누구나 PR |
| 현황·작업 보드·인수인계 | `docs/HANDOFF.md` | 작업 끝낸 담당이 자기 줄만 |
| 영역 계획·검토 | `docs/<영역>-PLAN.md` / `-REVIEW.md` (예: AUCTION) | 해당 영역 담당 / 검토자 |
| 공통 지도·데이터 규격 | `docs/shared-map-data-contract.md` | ChatGPT (다른 사람은 검토 문서·PR 댓글) |
| 병합 순서·공용 구역·모듈화 | `docs/INTEGRATION-PLAN.md` (이 문서) | Claude 통합개발실 |
| 개발실별 파일·코드 소유권 | `docs/CODE-OWNERSHIP.md` | Claude 통합개발실 (CT 확정) |
| 논의·리뷰 | 이슈·PR 댓글 | 모두 |

- Claude 프로젝트 메모(claude.ai)는 Claude 쪽 작업 노트일 뿐이고, 기준은 GitHub `docs/`예요. ChatGPT는 그 메모를 볼 수 없어요.
- **업무번호**: 컨트롤타워 업무번호(`DEV-001` 등)를 PR 제목 앞에 붙여요. 예: `[DEV-002] 경매 계산 lib 분리`.
- **PR 설명 필수 항목**: 업무번호 · 바뀐 파일 · 공용 구역 변경 여부 · 다른 영역 영향 · 테스트(실행/미실행 구분) · 데이터 출처·기준일 · 되돌리는 방법.

## 7. 통합 점검 방법 (통합개발실이 병합 전에 하는 일)

```bash
git fetch origin
git checkout -b scratch/check origin/main
git merge --no-ff origin/<가지>            # 순서대로 하나씩
node --test tests/*.test.mjs               # Node 22: tests/ 대신 tests/*.test.mjs
TZ=Asia/Seoul node --test tests/*.test.mjs
python -m http.server 8765 & python tests/e2e/smoke.py && python tests/e2e/features.py
```

테스트 종류와 검증 범위는 `tests/README.md`에 있어요.

스모크 테스트가 대신하지 못하는 것: 실제 휴대폰·Safari·Firefox, 스크린리더, 배포 사이트(외부 글꼴·Worker 포함), 출처 링크 열람. 이것들은 PR에 "미실행"으로 적어요.

## 8. 자동 테스트와 병합 차단 (DEV-002)

- `.github/workflows/jipgil-tests.yml`: 모든 PR·main push에서 실행. 비밀키 없음, `permissions: contents: read`, 경로 필터 없음.
  - `unit (UTC)`, `unit (Asia/Seoul)`: `node --test tests/*.test.mjs`
  - `e2e (offline)`: 스모크 44화면 + 기능 회귀(외부 주소 차단, 실거래가 서버는 가짜 응답)
  - **`jipgil-tests (all)`**: 위 셋이 모두 성공해야 성공 → **이것 하나만 필수 검사로 지정**
- `.github/workflows/jipgil-live-api.yml`: 실제 실거래가 서버 확인, 수동 실행만, 필수 검사 아님.
- 기존 워크플로(`geocode-review`, `kakao-smoke`, `public-data-smoke`, data-pipeline의 `source-check`)는 모두 수동 또는 다른 경로 조건이라 이름·실행 조건이 겹치지 않아요.

### 병합을 막는 방법 (운영자 설정, 최선 → 차선)
1. **최선 — Ruleset**: Settings → Rules → Rulesets → New branch ruleset, 대상 `main`.
   "Require a pull request before merging", "Require status checks to pass" → `jipgil-tests (all)` 추가,
   "Block force pushes", "Restrict deletions". 우회 목록(Bypass)은 비워 둠. → main 직접 push도 막혀요.
2. **차선 — Branch protection rule**(옛 방식): Settings → Branches → Add rule `main`, 같은 항목.
3. 설정 전까지: PR 화면의 검사 결과가 초록일 때만 병합한다는 규칙을 `AI-COLLABORATION.md`에 적고 통합개발실이 병합 전에 확인.

주의: 쌓인 PR(#6 → #4 가지)도 `pull_request`라 테스트가 돌아요. 필수 검사는 main 대상 PR에만 적용돼요.
