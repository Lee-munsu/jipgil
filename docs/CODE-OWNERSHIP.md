# 집길 개발실별 파일·코드 영역 소유권 (DEV-005 설계안)

- 근거: CT-012 조직 개편, `docs/INTEGRATION-PLAN.md` 4절(공용 구역)·5절(모듈화 단계)
- 기준: 열린 PR을 모두 합친 상태(main `05bbdf6` + #2·#1·#4·#6·#5·#8·#11·#12, index.html 1,466줄). 줄 번호는 대략이며 PR 병합 뒤 바뀌어요.
- 상태: **설계안(코드 변경 없음)**. 소유권 확정과 공통 코드 변경 승인은 컨트롤타워가 해요.
- **CT-013 결정 반영(2026-11-30)**: 정비사업 전용 영역 = 정비사업 개발실(REDEV), 지도 엔진·좌표·공간 데이터 = 탐색·지도(MAP), 정비사업 의미 해석·사업성 = REDEV, `jg-mode` = 공통 UI 설정(INT), `invest.json` = 호환 유지하며 단계적 분리, `bankLim` 구조 이동과 계산 규칙 변경은 별도 PR, 경락대출 상한 기준 변경은 공식 근거 확인 전 보류.
- 원칙: 전면 재작성 금지, **구조 이동 PR과 기능 변경 PR은 따로**, 한 PR에 한 영역.

## 1. 개발실과 약칭

| 약칭 | 개발실 | 맡는 것 |
|---|---|---|
| **INT** | 통합개발실 | 공통 아키텍처·모듈화, 공통 금융 엔진, 공통 데이터 인터페이스, 공통 UI·디자인 시스템, 자동 테스트·배포, PR 통합·충돌 해결, 공통 규제 유효기간 |
| **HOME** | 주거·금융 개발실 | 매매·전세·월세·청약 결과 화면과 계산, 사기 예방·체크리스트 |
| **AUC** | 경매·공매 개발실 | 경매 길잡이·규제·입찰가 계산기·권리분석·물건·지역 통계 |
| **MAP** | 탐색·지도 개발실 | **지도 엔진·좌표·공간 데이터**(시세 지도·구역 지도 그리기, 경계·좌표 변환, 공간 자료 만들기), 실거래가 표시, 데이터 파이프라인 |
| **REDEV** | 정비사업 개발실 | 재개발·재건축 판정·분담금 계산·단계 진단, 구역의 **의미 해석·사업성**(단계·위험·기간 문구) — CT-013 지정 |

## 2. index.html 영역 지도

### 2-1. 공통 (INT 소유 — 다른 개발실은 고치기 전에 CT 승인)

| 영역 | 대략 위치 | 내용 | 비고 |
|---|---|---|---|
| CSS 기본 | `<style>` 12~383 중 변수·공통 클래스 | `:root` 색, `.card .btn .badge .fold .tog .field .vc .lad` | 분야별 CSS는 각 개발실(아래) |
| 도우미 | 399~412 | `$` `$$` `esc` `store` `RM` `won` `CAT` `EXT` `D` | 모든 영역이 씀 |
| 테마 | 403~405 | `paintTheme`, `#theme` 클릭 | `jg-theme` |
| 용어·말풍선 | 435~438, 1404~1412 | `buildTerms` `lt` `showTip` `openDict` `dictRender` | 용어 내용(glossary.json)은 영역별 기여 |
| 움직임 | 440~448 | `reveal` `countUp` | |
| 진입·질문 | 450~503 | `home` `W` `SIT` `startWiz` `stepWiz` `answer` | 모든 경로의 입구. 질문 추가는 해당 개발실 요청 → INT |
| 결과 틀 | 532~580 | `showResults` `openSheet` `closeSheet` `srcHtml` | 주거 결과 조립은 HOME과 공동 |
| 투자 결과 조립 | 725~745 | `isInv` `RD_SECS` `AU_SECS` `showInvest` | REDEV·AUC 페이지 순서를 정하는 곳 |
| 공통 화면 조각 | 730~741 | `dsv` `sel` `fld` `vfold` `VLEG` `cmpBars` `ladder` `vcard` | 디자인 시스템 후보 |
| 하단 메뉴·페이지 | 1287~1292, 1362~1400 | `SECS` `DOCKL` `buildDock` `foldify` `paginate` `showPage` `jump` `spy` | |
| 보기 방식(쉽게/자세히) | #4의 `getMode`·`setMode`, #5의 `auMode`·`auSetMode` | 저장 키 `jg-mode` | **공통 UI 설정(CT-013)** — 두 구현을 S6에서 하나로 합침 |
| **전역 이벤트** | 1415~1454 | 공용 `click`(버튼 30여 개 분기)·`submit`·폼 `input`·`toggle`·`keydown`·`scroll` | **충돌 1순위** — #4·#5·#6에서 실제로 충돌 |
| 시작 | 1456~ | `Promise.all([...])` 자료 불러오기 | 파일 하나라도 없으면 첫 화면이 멈춤 |
| 공통 금융 | 622~634(현재 주거 안) | `annuity` `bankLim` | HOME·AUC가 함께 씀 → `lib/finance-core.js`로 옮길 대상 |
| 공통 세금 | 731 | `taxPct` | HOME·REDEV·AUC가 씀 |
| 시세 자료 읽기 | 640~643, 742~743 | `wm` `parseWon` `hpGuess` `afterPrice` `marketPrice` | 표시 형식(`wm`)은 INT, 시세 자료 해석은 MAP |

### 2-2. 분야별 (각 개발실 소유)

| 개발실 | 대략 위치 | 함수·상태 |
|---|---|---|
| HOME | 414~424 | 정책 판정 `ev` `judge` `derive` |
| HOME | 506~530 | 추천 `recommend` `keyNums` `numHtml` |
| HOME | 583~720 | `regionName` `HC` `homeTop` 입력 기억 `ruleSec` `calcLoan` `moneySec` `calcMoney` `acqTax` `brokBuy` `brokLease` `jRatio` |
| HOME | 1263~1286, 1299~1360 | 사기 예방 `fraudPick` `safeSec`, 준비 순서 `ROADS` `roadSec` `calcScore`, 체크리스트 `CK` `ck*` |
| HOME | 1294~1298 | 바뀐 정책 `changeSec` |
| REDEV | 746~795, 822 | `rdRule` `rdJudge` `rdCalc` `rdCalcRun` `rdStage` `rdStageRun` `rdCheck` |
| MAP (엔진) · REDEV (내용) | 795~821 | 구역 지도. **MAP**: `ZG` `ZF` `zLoad` `rdMap`의 그리기·확대·좌표·경계·파일 불러오기. **REDEV**: 단계 색·이름, `zdetRun`의 단계·위험·입주 기간·양도 제한 문구, 목록 정렬 기준. 한 함수 안에 섞인 부분은 S7에서 '그리기'와 '해석'으로 나눠요 |
| AUC | 826~977 | `AUC`(순수 계산, `==AUCALC==` 표시) |
| AUC | 978~1171 | `auGuide` `auTrend` `auRule` `auBid` `auBidRun` `auRight*` `AR_*` `auTenantIn` `auBranch` `smallTier` `myRate` `auRate` `auCourts` `auStat` `auLocal` + 전용 click·input 처리기 |
| MAP | 1172~1262 | 실거래가 `API` `loadConfig` `liveStats` `liveRent`, `naverCard`, `priceSec` `dvRows`, 시세 지도 `PM` `pmLoad` `pmCard` `pmDraw` `pmInfo` + 전용 click·keydown |

### 2-3. 전역 상태와 저장 키

| 이름 | 종류 | 소유 | 쓰는 곳 |
|---|---|---|---|
| `D` | 불러온 자료 전부 | INT | 모두(읽기만) |
| `U` `R` `wz` | 현재 사용자 답·결과·질문 진행 | INT | 모두. **R에 필드를 더할 때는 영역 접두어**(예: AUC의 `R.auRL` `R.auApply` `R.auSig`) |
| `PG` `PGi` `DOCKL` | 페이지·하단 메뉴 | INT | |
| `API` | 실거래가 서버 주소 | INT(데이터 인터페이스) | MAP |
| `PM` `PMS` `prMode` | 시세 지도 | MAP | |
| `ZF` `ZSEL` | 구역 지도 | MAP | REDEV |
| `CKS` `CKSAVE` | 체크리스트 | HOME | |
| `jg-theme` `jg-profile` `jg-fold` | localStorage | INT | |
| `jg-mode` | localStorage (쉽게/자세히) | **INT(공통 UI 설정, CT-013 확정)** | HOME·AUC 함께 씀. 값 `easy`·`pro` 유지 |
| `jg-inputs` `jg-score` `jg-ck`(이력) `jg-ck2` | localStorage | HOME | |
| `jg-aurate` | localStorage | AUC | |

새 저장 키는 `jg-<영역>-<이름>`으로 만들고, 형식에 버전을 넣고(`schemaVersion`), 이 표에 먼저 올려요. 저장한 개인정보를 지우는 기능(QA-001 P1-6)은 INT가 공통으로 만들 대상이에요.

## 3. index.html 밖의 파일

| 파일 | 소유 | 비고 |
|---|---|---|
| `lib/home-core.js` | HOME | |
| `lib/finance-core.js` | INT | HOME·AUC가 사용 |
| `lib/auction-core.js`(예정) | AUC | `AUC` 구간을 옮길 곳 |
| `lib/shared-data.js`(예정) | INT | 공통 데이터 어댑터. 지도·공간 자료 규격은 MAP과 공동 |
| `data/policies.json` `fraud.json` | HOME | |
| `data/loanrules.json` | INT(규제 항목 `regulations[]`·기한·검증 상태, DEV-004 PR #19) · HOME(주거 화면 문구 `note`) | 규제 수치 변경은 INT, HOME 검증(HOME-004 방식) 결과를 반영 |
| `data/invest.json` | AUC(`auction`) · REDEV(그 밖의 정비사업 칸) | **CT-013: 호환 유지하며 단계적 분리** — ① 지금 키는 그대로 두고 새 파일(`data/auction.json`·`data/redev.json`) 추가 ② 화면이 새 파일을 먼저 읽고 없으면 `invest.json`(어댑터 1곳) ③ 모든 사용처 이전·테스트 뒤 `invest.json`에서 해당 키 제거(별도 PR) |
| `data/prices.json` `pricemap.json` `zones/` | MAP | 경계·좌표·파일 구조는 MAP, 구역 단계·이름·출처 내용(`tools/zones_src.json`, 단계 판정)은 REDEV |
| `data/regions.json` `sources.json` `glossary.json` `changelog.json` `config.json` | INT | 영역별 내용 추가는 해당 개발실이 PR |
| `worker/` | INT | 실거래가 표시 요구는 MAP |
| `tools/` (`zones_build.py` `pricemap_build.py` `raw/`) | MAP | |
| `tests/*.test.mjs` | 해당 영역 (`auction-calc`→AUC, `home-*`→HOME, `finance-core` `data-integrity` `worker`→INT) | |
| `tests/e2e/common.py` `smoke.py` `features.py` `baseline.json`, `.github/workflows/` | INT | 영역별 화면 테스트 `tests/e2e/<영역>_dom.py`는 각 개발실(CI가 자동 실행) |
| `docs/` | 문서 이름의 영역. `INTEGRATION-PLAN.md` `CODE-OWNERSHIP.md` `FINANCE-DATA-SPEC.md`는 INT | |

## 4. 고칠 때 규칙

1. **자기 영역 안에서만** 고쳐요. 다른 영역이나 공통 영역을 고쳐야 하면 CT에 요청 → INT가 하거나 CT가 승인.
2. 분야별 이벤트는 **자기 영역 안에 전용 처리기**로 등록해요(`document.addEventListener('click', e => { const t = e.target.closest('#내-요소'); if (!t) return; … })`). 공용 처리기에 분기를 더하지 않아요. AUC는 이 방식으로 #4·#6과의 충돌을 없앴어요.
3. CSS는 영역 접두어를 써요(`.au-` `.ck-` `.pm-` `.z-` 등). 공통 클래스의 모양을 바꾸는 건 INT.
4. 공통 함수(`bankLim` `taxPct` `wm` `vcard` 등)의 **동작**을 바꾸지 않아요. 필요한 영역 전용 동작은 영역 안에 새 함수로 만들고, 공통으로 올릴지는 CT가 정해요.
5. PR 본문에 "공용 구역 변경: 있음/없음"과 바뀐 영역을 적어요.
6. 영역 PR은 `tests/e2e/<영역>_dom.py`와 단위 테스트를 같이 올려요. 스모크 `baseline.json`(페이지 수)을 바꾸면 이유를 적어요.

## 5. 단계적 분리 순서 (INTEGRATION-PLAN 5절 M2~M6을 구체화)

| 단계 | 담당 | 내용 | 종류 | 선행 |
|---|---|---|---|---|
| S1 | INT | 영역 경계 주석 `/* ==AREA:<소유>:<이름> START== */` … `END` 추가 + 단위 테스트로 "표시가 짝이 맞고, 모든 최상위 함수가 어느 영역에 속하는지" 검사 | 구조(주석만) | #4·#5·#6 병합 |
| S2 | INT | 공용 click 처리기의 분야별 분기를 각 영역 전용 처리기로 옮김(`aus-save`·`aus-clear`·`ar-apply` → AUC, `data-pm` → MAP, `data-mode` → 공통 UI, `data-rs` → HOME) | 구조 | S1 |
| S3 | AUC | `AUC` 구간 → `lib/auction-core.js`, 테스트를 require 방식으로 | 구조 | #5 병합 |
| S4 | INT | 공통 도우미(`$` `$$` `esc` `store` `won` `wm` `parseWon`) → `lib/common.js`(index.html보다 먼저 불러옴) | 구조 | S1 |
| S5a | INT | `annuity`·`bankLim`·`taxPct`를 `lib/finance-core.js` 어댑터로 **옮기기만**(계산 결과 동일 — 기존 호출부 결과 비교 테스트) | 구조 | **CT 승인**, #12·#19 병합 |
| S5b | INT (+ 영역 확인) | 규제 기한 연결(`loanLimitRegulation`, DEV-004)처럼 **계산 규칙을 바꾸는 변경**은 S5a와 다른 PR | 기능 | S5a |
| 보류 | AUC | 경락대출 상한 판정 기준 변경(QA P1-4) — **공식 근거 확인 전 보류(CT-013)** | 기능 | 공식 근거 |
| S6 | INT | 공통 화면 조각(`vcard` `vfold` `ladder` `cmpBars` `sel` `fld`) → `lib/ui-core.js` + 디자인 시스템 문서(PR #10)와 맞추기 | 구조 | S4 |
| S7 | 각 개발실 | 영역 화면 함수 → `lib/<영역>-ui.js` 한 영역씩 (AUC → HOME → MAP → REDEV 순서 제안) | 구조 | S2·S6 |
| S8 | INT + MAP | 공통 데이터 어댑터 `lib/shared-data.js`(MAP-001 v0.2 확정 뒤, 매니페스트 없으면 기존 파일 그대로) | 기능(화면 영향 0) | #9 확정 |
| 보류 | INT | CSS 파일 분리, 번들러 도입 | | 필요해질 때 |

### 구조 이동 PR의 통과 기준
- 화면 동작이 그대로: `smoke.py`(페이지 수 `baseline.json` 동일), `features.py`, 모든 `*_dom.py`, 단위 테스트가 이동 전과 같은 결과
- `git diff --color-moved=zebra`로 보면 대부분 "옮김"으로 표시되고 새 로직이 없음
- 한 PR에 한 단계, 진행 중인 해당 영역 PR이 없을 때(있으면 그 PR을 먼저 병합)

## 6. 결정 기록
| # | 결정 | 출처 |
|---|---|---|
| 1 | 정비사업 전용 영역 = 정비사업 개발실 | CT-013 |
| 2 | 지도 엔진·좌표·공간 데이터 = 탐색·지도, 정비사업 의미 해석·사업성 = 정비사업 | CT-013 |
| 3 | `jg-mode` = 공통 UI 설정 | CT-013 |
| 4 | `invest.json` = 호환 유지하며 단계적 분리(3절 순서) | CT-013 |
| 5 | `bankLim` 구조 이동(S5a)과 계산 규칙 변경(S5b)은 별도 PR, 경락대출 상한 변경은 공식 근거 전 보류 | CT-013 |

남은 결정: 공통 index.html 작업 순서(S1·S2, U1·U2 수정, 규제 안내 연결, 개인정보 삭제) — CT 승인 필요.
