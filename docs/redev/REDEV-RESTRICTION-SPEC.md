# 양도 제한 후보 판정 규격 (REDEV-DEV-005 · CT-094)

> 이 문서와 `lib/redev-core.js`의 `judgeRestriction`은 **설계 후보**예요. 법률 기대값은 GPT 정비사업 담당이 확정하고,
> 코드 결과는 `legalConfirmed:false`·`legalBasisStatus:'design-candidate'`로 표시돼요. index.html·공통 금융은 건드리지 않았어요.

## 1. 결과 상태 4종
| 상태 | 뜻 | 쓰면 안 되는 해석 |
|---|---|---|
| `unknown` | 자료·법령 이력·예외가 부족해 판정 보류 | "제한 없음" |
| `restriction_not_applicable` | 이 조항(39조 양도 제한) 대상 아님 | "입주권을 받는다" |
| `restriction_candidate` | 제한에 해당할 수 있음 | "확정" |
| `exception_review` | 예외 해당 여부를 따로 확인 | "예외 인정·거래 가능" |

## 2. 입력 규칙
- 규제 3종(`overheated`·`adjustment`·`landPermit`)은 각각 `true|false|null`. 한 값으로 다른 값을 채우지 않아요(CT-050).
  출처(`noticeId|url`)와 기간(`effectiveFrom`, `effectiveUntil` 또는 명시적 `null`)이 없거나 양수일을 덮지 못하면 null로 내려요.
- 날짜는 달력에 있는 `YYYY-MM-DD`만. 형식 오류는 `invalid-date:*` 보류.
- **최초 사업시행계획인가 신청일(`firstBizApply`)과 인가일(`bizApproval`)은 별개**예요. 인가일로 신청일을 추정하지 않아요.
  재개발은 신청일 2018-01-25 이상이면 후보, 미만이면 경과규정 확인(`transitionConfirmed` 없으면 보류), null이면 보류.
- 양수일(`acquisition`)·계약·잔금·등기 중 일부가 인가일을 가로지르거나 같은 날이면 보류.
- 이전고시 이후 양수는 보류. 신축 소유권과 조합원 지위는 별개라 자동 승계하지 않아요.
- 예외 주장(`claims`)은 정해진 목록만 확인 대상으로 표시하고, 모르는 주장·확인 안 된 과거 예외·매매 승계는 보류.

## 3. 입주권(분양 대상)은 별도
모든 결과에 `rights:{status:'hold', reasons[]}`가 있고 `approval:false`예요. 공급 수(76조), 기준일(77조), 재분양 5년(72조⑥), 분양신청 여부, 계약 해제(민법 565), 토지거래허가 거주 유예는 `notes`·`rights.reasons`로만 알려요.

## 4. ROI
`roi: null` 고정. 수익률·투자 안전성은 계산하지 않아요(기존 `investPrep.realReturn`도 null 그대로).

## 5. 날짜 상수 (서로 다른 규정이라 이름을 나눔)
| 이름 | 값 | 비고 |
|---|---|---|
| REDEV_REGIME_FIRST_APPLY | 2018-01-25 | 양도 제한 적용: 최초 신청일 기준 |
| RESALE_LIMIT_INTRODUCED | 2017-10-24 | 재분양 제한 신설 — 위와 혼용 금지 |
| RETRO_37_3_7_FROM | 2025-10-16 | 37③7 예외 소급 하한(지정일) |
| RECON_2Y_SPECIAL_DENIED_FROM | 2015-09-30 | 2017 경과 특례 불인정 |
| SPECIAL_7056_BEFORE | 2003-12-31 | 법률 7056 부칙 특례 |
출처는 GPT 정비사업 담당 댓글(CT-055·072)이며 이 구현에서 원문을 대조하지 않았어요.

## 6. 시험
`tests/redev-restriction.test.mjs` + `tests/fixtures/redev-restriction-cases.json` (R01~R20·H01~H08·경계 B1~B3). 기대값은 후보예요.

## 7. CT 확인 필요 (구현 선택 — 확정 아님)
1. **R02 재건축**: 후보 기대값은 "혼합사업이면 C(22-0018)"이지만, REDEV-008의 "재개발 단일 조합 밖으로 확대 금지"에 따라 구현은 재건축·다조합이면 보류(U)로 내려요.
2. **60일 신고 경계**: 59일 이내, 60일째는 셈법 미정이라 보류, 61일 이상은 이내 아님.
3. **재건축 2015-09-30 특례**: 이상이면 불인정 안내(E), 그 전은 다른 조건 검토로 보류(U).
4. **준공 후 이전고시 전 양도(37③3)**: "해당 예외 불인정 안내"를 `exception_review` 안의 `assessment`로 둠.

## 8. REDEV-DEV-006 (CT-120) 보완
- **법률 미확정 유지**: R02·60일 경계·2015-09-30·37③3·날짜상수 5종은 GPT REDEV010 공식 검증 전까지 `legalConfirmed:false` 후보예요. 이번 보완에서 값·판정을 바꾸지 않았어요.
- **이전고시 이후 거래(H08 보완)**: 상태는 계속 `unknown`. 신축 소유권 거래와 남은 조합원 지위는 별개라, 전제 3가지(`context.postNotice`: `residualRights` true/false, `bylawsChecked`, `specialTermsChecked`)를 `post-notice-*` 메모로 보여줘요. 전제가 모두 확인돼도 지위 승계는 판정하지 않아요(`post-notice-succession-not-judged`).
- **철거·이주**: 토지거래허가 true + 철거일이 있어도 실거주 면제로 보지 않아요(`residency-exemption-not-auto`). `residencyDeferralApproved:true`를 넣어도 상태는 변하지 않아요.
- **특수 입주권**: `context.specialRight`이면 `special-right-tax-not-generalized` 메모. 과세 판정은 하지 않아요.
- **중첩 증거 검증 추가**: `toleranceM2`는 모든 관계에서 유한 양수 필수, `overlapAreaM2` 음수·NaN 거부, 구역·규제 좌표계(CRS)가 다르면 `crs-mismatch`(변환 근거 없이 비교 안 함). 열린 기간은 `null`을 직접 써야 해요.
- 시험: `tests/redev-restriction-ext.test.mjs`(7개, 기존 R/H와 중복 없음).
