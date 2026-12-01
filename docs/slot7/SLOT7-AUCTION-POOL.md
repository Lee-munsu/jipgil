# 슬롯7 후보 · 경매 패치안 A 상세 (AUC-DEV-006 / CT-120)

- 계보: PR #20 `a1338ef…` → `dev/auction/AUC-DEV-005` `f0789da…` → 이 브랜치 `dev/auction/AUC-DEV-006`.
- **index.html은 수정하지 않았다.** 패치는 `docs/slot7/slot7-pool.patch`(index.html 대상 +17/−16, `git apply --check` 통과), 같은 변환을 `tests/slot7/pool-patch.mjs`가 메모리에서 수행해 시험한다.
- 슬롯 승인 후 적용: `git apply docs/slot7/slot7-pool.patch` → `tests/slot7/auction-calc.slot7.test.mjs`를 `tests/auction-calc.test.mjs`로 교체(첫 import 줄과 `applyPoolPatch( )`·경로 `../../` 2곳 제거) → `tests/e2e/auction_dom.py`를 `tests/slot7/auction_dom.slot7.py`로 교체 → 표 아래 시험 재실행.

## 1. 변경 내용 (규칙)
| 대상 | 변경 |
|---|---|
| `pool` (실제 배당할 금액, 만원) | 사용자가 별도 입력. 낙찰가×0.99 삭제. 낙찰가(`bid`)는 참고값, 계산에 안 씀 |
| 빈칸 | `null` + hold `pool` + 노트 `nopool`. sp·got·take 모두 null (확정 금지) |
| 명시적 `0` | 입력값 0 (오류 아님). sp=0, got=0, 대항력 있으면 take=보증금 전액 |
| 음수·지수·16진수·상한 초과 | 오류 `pool` (`ar-pool`에 aria-invalid·describedby) |
| `tenantSig` | `pool` 추가 → 재원이 바뀌면 인수금액 반영값이 stale |
| `nextSteps` | `bid` 대신 `pool` |
| UI | `ar-pool` 입력칸, `AR_ERRID/AR_HOLD/AR_NEXT/AR_NOTE`(nopool·half·small-nobid) 문구, 진행 "확인 k / 8"의 8번째 항목을 `pool`로 |

## 2. 종속 값 전파 (확정 금지)
`pool=null` → `sp=null`, `got=null`, `take=null` → `rightsVerdict.tenant='tenant-open'`(보류) → `nextSteps`에 `pool` → 반영 버튼 비활성(인수금액 null) → 입찰가·필요자금은 `extra` 미확정으로 `bidVerdict` 보류. 시험: `CT-120: 재원 미확인이면 종속 값 … 보류로 전파`.

## 3. 시험 이관 (13개)
| 기존 시험(번호) | 이관 |
|---|---|
| 앞선 채권 빈칸(30) · 낙찰가 없음(31) · 앞선 순위로 다 받음(32) · 낙찰가<보증금(33) · 소액 경계(34) · 2023 이전 보수(35) · 확정일자 빈칸(36) | 고정값 `T.pool='29700'` 추가, 재원 빈칸 시험은 `pool:''`·노트 `nopool` |
| 권리 종합 대항력(47) · 시기별 표(52) · 등기 전 대항요건(55) · 임차권등기(60) | `T`/`L`·개별 입력에 `pool` 추가 |
| 1/2 한도(57) · 빈칸·0·오류(62) | 재원 `7920/29700/1980`로, `pool:''` → hold `pool`(낙찰가 빈칸과 별개) |
이관 원칙: 기존의 "낙찰가×0.99" 기대값은 **사용자가 확인해 넣은 재원**으로 바꿈(예: 낙찰가 30000 → 재원 29700). 법리 기대값(990/1000/보류)은 그대로. DOM: `ar-bid` 5곳에 `ar-pool` 동반 입력.

## 4. 시험 결과 (실제 실행)
| 항목 | 결과 |
|---|---|
| 현재 index.html + 기존 시험 | 75개 중 통과 72 · todo 3 · 실패 0 (5개 시간대) — 변경 없음 |
| 패치 적용 메모리 + 이관 시험 `tests/slot7/auction-calc.slot7.test.mjs` | **82/82** × 5개 시간대(UTC·Seoul·Kiritimati·LA·Pago_Pago), todo 0 (TODO 3 해소, Q08/09/10/14 재사용, CT-120 신규 7) |
| 패치 적용 /tmp 복사본 + `auction_dom.slot7.py` | **85/85** (기존 78 + CT-120 7), 360·390·1280px 넘침·JS 오류 없음 |
| 미실행 | smoke·features, 타 PR 시험 병합(특히 #4·#6·#21 `index.html` 충돌), 실기기·Safari·스크린리더 |

## 5. 보류 유지 (법률 근거 전)
- 토지·건물 재원 분리(99다25532, 2009다101275): 모듈은 재원을 **하나의 입력**으로만 받는다. 토지만/건물만 담보 시 `sec-complex` 보류 유지. 화면 안내문 추가는 슬롯7 UI 범위.
- 복수 임차인 단수처리: `many` 보류, 배분 함수 없음. 잔여 1원 규칙은 법원 근거 미확보 → 확정 금지.
- pool의 내용(매각대금+이자+몰수금−집행비용)은 **사용자 확인 사항**이다. 모듈은 값의 정당성을 검증할 수 없다.

## 6. INT 전달: `auOnStorageCleared` 소유권 등록 변경안 (경매는 INT 파일을 수정하지 않음)
PR #22(`lib/storage-core.js`)의 `registerReset('AUC', fn)`은 **`ctx = {removed, kinds, source}` 객체**를 넘긴다. 현재 `auOnStorageCleared(removed)`는 배열을 기대해 직접 등록하면 `jg-aurate` 분기가 조용히 빠진다. 또 AUC 훅은 **AUC 소유 키(`jg-aurate`)가 지워질 때만** 불린다 — 경매 입력칸(`ar-*`)은 저장소 키가 아니라 메모리라서, 다른 키만 지울 때는 호출되지 않는다.
- 경매 쪽 변경(슬롯7, 호환형): `function auOnStorageCleared(c){const removed=Array.isArray(c)?c:c&&c.removed;` (이하 동일)
- INT 쪽 변경: `JGStorage.registerReset('AUC', auOnStorageCleared);` 한 줄(부트 시). 
- 결정 필요(INT): "전체 삭제" 때 `ar-*` 입력칸도 비울지(현재는 AUC 키가 있을 때만) → 항상 비우려면 INT가 AUC 훅을 `removed` 유무와 관계없이 호출하는 정책 필요.
- 훅 규약(재생성 금지) 준수 확인 필요: 훅 안 `auBidRun()`이 `jg-aurate`를 다시 쓰지 않는지(현재 `myRate`는 읽기만 — 검토만, 미실행).
