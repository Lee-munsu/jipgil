# 경매 계산 순수 모듈 분리 계획 (AUC-DEV-003 · 검토안)

- 작성: 경매·공매 개발실, 2026-11-30. 기준 커밋: PR #20 (`dev/auction/AUC-DEV-002`).
- 상태: **계획만**. 코드 이동은 PR #5 병합 뒤, CT 승인을 받고 별도 PR(`dev/auction/AUC-DEV-00x`)로 해요.
- 관련: `docs/CODE-OWNERSHIP.md`(PR #14) 분리 단계, `lib/storage-core.js`(PR #22) 개인정보 삭제.

## 1. 지금 구조

| 구간 | 위치(index.html) | 성격 |
|---|---|---|
| `AUC` 순수 계산 (`/* ==AUCALC-START== */` ~ `END`) | 773~976행 | DOM·`D`·`R`·`store` 미사용. 테스트는 이 구간을 잘라 `new Function`으로 실행 |
| 화면 함수 `auGuide`·`auTrend`·`auRule`·`auBid`·`auBidRun`·`auRight`·`auRightRun`·`auTenantIn`·`auBranch`·`auStat`·`auLocal`·`auCourts`·`myRate`·`myCourt`·`auRate`·`smallTier` | 977~1190행 | `D.inv.auction`, `R.u`, `store`, 공통 `bankLim`·`taxPct`·`marketPrice`·`fld`·`sel`·`esc`·`wm`·`srcHtml` 사용 |
| 문구 표 `AR_NOTE`·`AR_ERR`·`AR_ERRID`·`AR_HOLD`·`AR_NEXT` | 1105~1116행 | 데이터 성격(문구) |
| 경매 전용 처리기 | `data-aumode`, `#arc` input, `#ar-apply` | 이미 분리 |
| 공용 처리기 안 경매 분기 | 공용 click의 `aus-save`/`aus-clear`·`ar-apply`, 공용 input의 `auf`/`arf` | **공통 영역 → CT 요청 필요** |

## 2. 단계

| 단계 | 내용 | 공통 영향 | 선행 조건 |
|---|---|---|---|
| A1 | `AUC` 구간을 `lib/auction-core.js`로 옮김(UMD: 브라우저 `window.AUC`, Node `require`). index.html은 `<script src>` 한 줄 + 구간 삭제 | `<head>` 스크립트 한 줄(공통) → CT 요청 | #5 병합, #11 테스트 병합 |
| A2 | 테스트를 잘라 오기 대신 모듈 직접 `import`로 바꿈. 잘라 오기 테스트는 한 번 병행 후 삭제 | 없음 | A1 |
| A3 | 문구 표(`AR_*`)를 `lib/auction-text.js` 또는 `data/auction-text.json`으로 | 없음 | A1 |
| A4 | 화면 함수를 `lib/auction-ui.js`로. 공통 함수는 인자(`deps = {bankLim, taxPct, fld, sel, esc, wm, srcHtml, store}`)로 받아 숨은 전역 의존을 없앰 | 없음(호출만) | A3 |
| A5 | 공용 처리기 안 경매 분기 4곳을 경매 전용 처리기로 이전, `#ar-apply` 이중 처리를 한 곳으로 | 공용 click·input 수정 → CT 승인, #4·#6 병합 뒤 | #4·#6 병합 |

- 각 단계마다 auction-calc(5개 시간대)와 auction_dom 결과가 이동 전과 같아야 해요. 화면 문구·숫자는 바뀌면 안 돼요.
- 순서 이유: A1·A2는 계산만 옮겨 위험이 가장 작아요. A5만 공통 영역을 건드려 마지막에 해요.

## 3. 개인정보 삭제 훅 (준비 완료, 화면 연결 전)

- 경매가 기기에 저장하는 값: `jg-aurate`(내가 확인한 낙찰가율)뿐. `jg-mode`는 공통 설정. 권리분석·계산기 입력은 저장하지 않아요.
- `auOnStorageCleared(removed)`(index.html 경매 영역): 공통 `JGStorage.clearKeys()` 뒤에 공통 쪽이 부르면 `#auf`·`#arf`·`#arc` 입력칸을 처음 값으로 되돌리고, `R.auApply`·`R.auSig`를 비우고 다시 계산해요. 비운 항목 목록을 돌려줘요.
- 연결(공통 담당, CT 승인 뒤): 삭제 버튼 처리기에서 `const r = JGStorage.clearKeys(localStorage); if (typeof auOnStorageCleared === 'function') auOnStorageCleared(r.removed);`
- 남는 것: `jg-aurate`가 반영된 지역 타일 글자는 공통 화면 다시 그리기 때 새로 그려져요.

## 4. 금액 역할과 비용 구조 (CT-022, 재산정 구조 검토)

| 금액 | 경매 화면에서 쓰는 곳 | 확정 여부 |
|---|---|---|
| 감정가 | 최저매각가격 계산 | 매각물건명세서 값 |
| 낙찰가(입찰가) | 총비용, 취득세 과세표준의 일부 | 사용자 입력 |
| 시세 | 안전마진·최대 입찰가 기준 | 사용자 입력(가정) |
| 금융기관 담보 인정가액 | 대출 참고값(LTV) — **넣었을 때만** | 미입력이면 대출 가능액 미확정(계산 안 함) |

- 총비용 `AUC.costBreak` = 입찰가 + 취득세 + 명도 + 수리 + 인수금액. 인수금액은 현금 비용에 한 번, 과세표준(입찰가+인수금액)에 한 번 들어가고, 명도·수리비는 과세표준에 넣지 않아요. 테스트로 고정.
- 최대 입찰가 `AUC.maxBidT`는 같은 비용 구조로 `총비용 = 시세×(1−마진)`을 이분법으로 풀어요.
- 미확정: 법정 포함비용(중개·법무 수수료 등) 과세표준 포함 범위, 감면·중과, 인수채무 인정 범위 → 주거·금융(03) 검증 결과 후 반영.
