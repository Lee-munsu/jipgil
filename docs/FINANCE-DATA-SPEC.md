# 집길 공통 금융 데이터 규격 v0.2 (HOME-003 · DEV-004, 초안)

- 근거: Issue #3 HOME-003 설계 제안(7255065019), 컨트롤타워 승인(7255227984)
- 범위: **규격 · 순수 계산 함수(`lib/finance-core.js`) · 시험용 자료(fixture)**까지. 실제 API 연동·자료 수집·화면 변경·배포는 별도 승인 뒤에 해요.
- 기존 `data/loanrules.json`(규제: LTV·DSR·상한·스트레스)은 바꾸지 않아요. 이 규격은 **참고 금리**를 규제와 분리해서 담아요.

## 1. 단위 (모든 공통 금융 코드·자료에 적용)
| 대상 | 단위 | 이름 끝 |
|---|---|---|
| 금액 | 원(정수) | `…Won` |
| 기간 | 개월(정수) | `months` |
| 금리 | 연 % | `…Pct` |
| 금리 차이 | %p | `…Pp` |

기존 화면은 만원 단위라, 연결할 때 어댑터에서 ×10,000 해요(이번 범위 밖).

서로 다른 세 금리 값을 섞지 않아요.
- `paymentRatePct`: 실제 상환액을 계산하는 금리(자동·보수·직접 입력 중 하나)
- `scenarioBumpPp`: "금리가 1%p 오르면?" 같은 **가상 시나리오** 가산(초기 후보 +1pp, 예측 아님)
- `dsrStressAddOnPp`: 규제상 스트레스 DSR 가산(loanrules의 zones.stress)

## 2. 참고 금리 자료 `finance-rates` (schemaVersion 1)
```json
{ "schemaVersion": 1, "datasetVersion": "2026-11-27-ecos",
  "rates": [ { "id": "mortgage-new-avg", "productType": "mortgage", "label": "…", "unit": "annual_pct",
               "ratePct": 4.1, "baseMonth": "2026-10", "publishedAt": "2026-11-26", "retrievedAt": "2026-11-27",
               "validUntil": "2026-12-31", "verification_status": "verified", "sourceId": "ecos",
               "substitute": false, "substituteNote": null } ],
  "sources": { "ecos": { "publisher": "한국은행 ECOS", "url": "https://…", "license_status": "allowed", "tier": 1 } } }
```
| 필드 | 필수 | 규칙 |
|---|---|---|
| `id` | ✅ | 고유. 이름이 바뀌어도 유지 |
| `productType` | ✅ | `mortgage`, `jeonse_loan`, `auction_balance`, `relocation`(이주비), `policy_*` 등 |
| `unit` | ✅ | `annual_pct`만 |
| `ratePct` | ✅ | **숫자** 0~30, 모르면 `null`(0 금지). 문자열(`"4.2"`)은 자료 오류 → `invalid`(`data-rate-not-number`) |
| `baseMonth` | ✅ | 통계 기준월 `YYYY-MM` |
| `publishedAt` · `retrievedAt` | 권장 | 공표일·수집일 `YYYY-MM-DD` |
| `effectiveFrom` | 선택 | 이 날부터 사용(한국 날짜). 그 전이면 `not-yet`. **`validUntil`보다 늦으면 모순 → `invalid`**(검사 오류 `effectiveFrom>validUntil`) |
| `validUntil` | ✅ (v0.1.1) | 이 값을 써도 되는 마지막 날(한국 날짜). **키가 없으면 오류**(빠뜨림), 형식 오류도 오류, **금리는 `null`(기한 없음) 불가 → 검사 오류 `validUntil-null`**(`resolveRate`도 막음), 지나면 자동값 사용 중지 |
| `verification_status` | ✅ | `verified` / `unverified` / `stale` |
| `sourceId` | ✅ | `sources`에 있어야 함 |
| `substitute` · `substituteNote` | 대체 시 ✅ | 다른 유형의 금리로 대신할 때(예: 경락잔금 → 일반 주담대) 사유 필수, 화면에 "유형 불일치" 표시 |
| `sources.*.license_status` | ✅ | `allowed` / `unverified` / `restricted`. `allowed` 전에는 배포 금지 |

정책 상품 금리(`finance-policy-rates`)도 같은 형식에 `productType: policy_*`, 조건(소득·자산·대상)을 별도 필드로 둬요(P2에서 확정).

시험용 예시: `tests/fixtures/finance-rates.sample.json` (`"sample": true`, 가상 값 — 실제 금리 아님).

## 3. 금리 고르기 (`resolveRate`)
- **직접 입력(`manual`)** 금리 값은 숫자 또는 `"4.5"` 같은 10진 문자열만(화면 입력칸은 문자열). **자료(`entry.ratePct`)는 숫자만** — 문자열·불리언은 `invalid`, 범위 밖은 `invalid`(`data-rate-out-of-range`), `null`·없음만 `missing`.
- 직접 입력: `null`·빈칸·공백 → **missing(0%가 아님)**, `true/false`·`"0x5"`·`"1e1"`·범위 밖 → invalid. 명시적 `0`은 0%
- `manual`(사용자 직접 입력)이 있으면 **그대로 사용, 자동값으로 덮어쓰지 않음**. 직접 입력 모드에서 칸이 비면 missing
- `auto`: **운영 가능한 자료만** 적용 — `verification_status: verified` + 시험용 아님(`sample` 아님) + 출처 `license_status: allowed` + 기한 `active`. 아니면 `blocked`(또는 `expired`), 금리 `null`, 참고값은 `candidatePct`로만
- 보수 가산 `scenarioBumpPp`는 0~5pp, 가산 뒤 금리가 30%를 넘으면 invalid
- `conservative`: 자동 + `scenarioBumpPp`(기본 1) → `hypothetical: true`
- 미검증·대체 금리는 경고를 함께 돌려줌

## 4. 규제 기한 (P0)
- 규제 **항목마다** `validUntil`(한국 날짜)과 `verification_status`, `sourceId`를 둬요. 기한이 정말 없는 규제만 `validUntil: null`로 **명시**해요.
- `regulationStatus`: `active` · `no-expiry` · `expired` · `not-yet` · `invalid`(형식 오류) · `unknown`(**키 없음**) · `unverified`. `active`·`no-expiry`이면서 `verified`일 때만 사용 가능.
- `estimateLoanLimit`은 그 밖의 상태에서 **한도를 내지 않고 `hold`**. 기존 부채(`existingAnnualDebtServiceWon`)를 넣지 않아도 `hold`(명시적 0원과 구분). 자동 연장·자동 해제하지 않아요. 월 상환액 계산은 규제와 무관하게 계속 돼요.
- `loanrules.json`에 `regulations[]`를 넣었어요(DEV-004, 4-1절). DSR 한도 항목이 아직 미검증이라 지금 연결하면 모든 한도 판정이 `hold`가 돼요(의도된 안전장치).
- 우선 대상: 지방 스트레스 DSR 유예(2026-12-31), 토지거래허가구역(2026-12-31). loanrules.json에 필드를 넣는 일은 공통 데이터 변경이라 별도 승인 후.

### 4-1. `loanrules.json` → `regulations[]` (DEV-004)
기존 칸(`zones` `dsr` `caps` `assume`)은 그대로 두고, 규제 **항목마다** 기한·출처·검증 상태를 따로 적어요. 기존 화면은 이 목록을 아직 읽지 않아요(화면 영향 0).

| 필드 | 필수 | 규칙 |
|---|---|---|
| `id` · `title` | ✅ | 고유 id |
| `appliesTo` | ✅ | 이 규제가 걸린 판정 영역: `zones.regulated` `zones.capital` `zones.local` `dsr` `caps` `landPermit` `landPermitResidencyDeferral` … |
| `affects` | 권장 | 영향받는 판정: `loanLimit` `landPermit` `residencyDeferral` |
| `temporary` | ✅ | 한시 규제 여부(boolean). **한시면 `validUntil` 날짜 필수(null 불가)** |
| `effectiveFrom` | 권장 | 시행일(한국 날짜) |
| `validUntil` | ✅ 키 | 종료일. `null`은 **검증된 비한시 규제만**. 키 누락·형식 오류·지남 → 해당 판정 보류 |
| `validUntilKind` | 선택 | `"review"` = 실제 만료일이 아니라 **점검 기한**(검증 전 비한시 규제에 씀) |
| `verification_status` · `verifiedAt` · `verifiedBy` | ✅ | **기간 검증**(시행일·종료일을 공식 자료로 확인했는지). `verified`면 `verifiedAt` 필수. 확인 전에는 `unverified` |
| `rule` | ✅ (CT-021) | **실질 적용 규칙 검증**(수치·대상·조건). 아래 4-2절 |
| `evidence` | 권장 | `primary` · `primary-copy` · `secondary-multiple` · `secondary` |
| `sourceId` · `alsoSources` | ✅ | `sources`에 있어야 함 |
| `productScope` · `scopeNote` | 선택 | 예전 위치(호환). 새 자료는 `rule.productScope`에 적어요 |
| `scope` · `regions` · `conditions` · `overlaps` · `afterExpiry` · `note` | 선택 | 대상 범위, 지역, 조건, 중첩 지정, 만료 뒤 처리, 메모 |

함수: `regulationCheck`(항목 상태) · `regulationsFor(lr, 영역)` · `loanLimitRegulation(lr, 구역, 오늘, {product})`(한도 판정용, `estimateLoanLimit`의 `regulation`으로 넘김) · `regulationNotices`(만료=보류, 45일 안 종료=갱신 확인, 미검증=보류) · `validateRegulations`(형식 검사).
**보류는 해당 판정만**이에요. 월 상환액·이자 계산(`calculateRepayment` 등)은 규제 상태와 무관하게 계속 돼요.

### 4-2. 기간 검증과 실질 적용 규칙 검증 분리 (CT-021)
"기한이 맞다"와 "그 수치·대상이 맞다"는 다른 확인이에요. 예: 지방 스트레스 DSR은 **기간(2026-07-01~12-31)은 FSC 시행 포털로 확인**했지만, **0.75%p 수치는 6/18 예고안 기준**이라 일괄 적용하면 안 돼요(HOME-004 1항).

| `rule` 필드 | 필수 | 규칙 |
|---|---|---|
| `verification_status` | ✅ | `verified`(공식 자료로 수치·대상·조건 확인) · `partial`(일부만 확인) · `unverified` |
| `basis` | ✅ | 근거 수준: `regulation-text`(법령·고시 원문) · `official-notice`(공고·고시 사본·공식 조회) · `official-press`(정부 보도자료) · `official-draft`(예고안) · `secondary`(기사 등). **`secondary`·`official-draft`만으로는 `verified` 불가** |
| `sourceId` | ✅ | `sources`에 있어야 함 |
| `verifiedAt` · `verifiedBy` | `partial`·`verified`면 ✅ | |
| `note` | `verified`가 아니면 ✅ | **무엇이 아직 확인 안 됐는지** 적어요 |
| `productScope` | 선택 | `variable` `mixed` `periodic` `fixed` 중. 범위 밖 상품은 `product-not-covered`로 보류 |

판정: `regulationPeriodCheck`(기간) **그리고** `regulationRuleCheck`(규칙 + 상품 범위)가 모두 통과해야 사용해요. `regulationCheck`는 둘을 합쳐 `{status, usable, period, rule}`을 돌려주고, 상태는 **기간 문제가 먼저**(만료·형식 오류·기간 미확인), 기간이 통과하면 `rule-partial`·`rule-unverified`·`rule-missing`·`product-not-covered`. `regulationsFor`·`loanLimitRegulation`은 `blockingDetail: [{id, part: 'period'|'rule', status}]`로 어느 쪽 때문에 보류인지 알려 줘요. 안내(`regulationNotices`)는 기간 미확인이면 `unverified`, 기간은 맞는데 규칙이 미확인이면 `rule-partial`·`rule-unverified`(보류)를 띄워요.

2026-11-30 실제 자료 상태:
| 항목 | 기간 | 규칙 |
|---|---|---|
| 규제지역 LTV·수도권 스트레스·주담대 상한(10·15) | 확인 | verified / official-press(감독규정 원문 미대조) |
| 지방 스트레스 DSR 2단계 | 확인(HOME-004) | **partial** / official-draft |
| DSR 40% | 미확인(점검 기한 12-31) | unverified |
| 토허구역 서울·경기 37곳 | 확인(HOME-004) | **partial** / official-notice(전체 개별 고시·연장 미확인) |
| 토허구역 동탄·기흥·구리 | 미확인 | unverified |
| 실거주 유예 신청기간 | 확인(HOME-004) | **partial** / regulation-text(세부 조건 미확인) |
→ 대출 한도: 규제·수도권은 DSR 때문에, 지방은 지방 스트레스 규칙 + DSR 때문에 보류. 토허·실거주 유예 판정도 보류.

## 5. 함수 목록 (`lib/finance-core.js`)
| 함수 | 하는 일 |
|---|---|
| `calculateSchedule` | 월별 상환표(원리금균등·원금균등·만기일시). 원금은 **원 단위 정수**만(0원 허용), 마지막 달 정리, 아주 작은 금리도 안정 계산 |
| `calculateRepayment` | 첫 달·최대·마지막 상환액, 총이자, 첫해 원리금 |
| `calculateInterestCost` | N개월 동안 낸 이자·원금·남은 원금(2·5·10년 비교용) |
| `calculateRateScenarios` | 가상 금리 가산(+0, +1pp …) 비교 |
| `resolveRate` | 자동·보수·직접 입력 금리 결정 |
| `regulationStatus` | 규제 기한 상태(active / expired / no-expiry / unknown) |
| `regulationPeriodCheck` · `regulationRuleCheck` · `regulationCheck` | 기간 검증 · 실질 규칙 검증 · 둘을 합친 판정(CT-021) |
| `regulationsFor` · `loanLimitRegulation` · `regulationNotices` · `validateRegulations` | 영역별 규제 모음 · 한도 판정용 규제 상태 · 만료/갱신/보류 안내 · 형식 검사 |
| `calculateStressDSR` | 스트레스 금리로 연 원리금·DSR. 원리금균등만, 다른 방식은 `hold`. 기존 부채 미입력이면 한도 판정 `null` |
| `estimateLoanLimit` | min(LTV, 상한, DSR) 추정(원리금균등 가정). 기존 화면 `bankLim`과 같은 값인지는 **호환성 확인일 뿐 법적 정확성 검증이 아님** |
| `validateFinanceData` | 자료 형식 검사. `ok`(형식) · `operational`(시험용 아님 + 이용허락 allowed) · 오류·경고. `rates`가 배열이 아니어도 예외 없이 오류, `regulations`(선택) 항목별 검사 |
| `parseRate` · `validityStatus` · `manToWon` · `wonToMan` | 금리 값 읽기, 기한 상태(금리·규제 공통), 만원↔원 변환 |

## 6. 갱신 원칙 (실제 연동 때)
- 키는 서버(Worker Secret) 또는 Actions Secret에만. 수집 → `validateFinanceData` 통과 → 한 번에 교체(원자적 갱신)
- 실패하면 마지막 검증본을 기준일과 함께 표시, `validUntil` 지나면 자동값 중지
- 우선 출처: 한국은행 ECOS(신규취급액 월별 평균), HF 공개 API. 금감원 Finlife·은행연합회는 이용 조건 미확인 → 보류

## 7. 남은 결정 (컨트롤타워)
1. `validUntil`을 공통 규격 v0.2(MAP-001)의 `source`에 넣을지, 금융 자료에만 둘지
2. 경락잔금·이주비 대표금리: 대체(유형 불일치 표시) vs 직접 입력만
3. 원금균등·만기일시 상품의 DSR 계산 방식(지금은 원리금균등만 지원, 나머지는 계산 거부)
4. 기존 화면의 `bankLim`(만원 단위)을 이 함수로 바꾸는 시점 — 공통 UI 변경이라 별도 승인
