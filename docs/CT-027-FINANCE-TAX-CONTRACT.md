# CT-027 공통 금융·세금 계산 계약 (설계 승인, 구현 전)
2026-11-30. CT-017/023 및 HOME005/AUC005 기반. PR12 lib/finance-core.js 정적 확인. 기존 순수 함수와 원/개월/연%/%p 규격 유지. 신규 API 이름은 제안이며 구현·병합 승인 아님.
## 1. 공통 입력 및 결과
금액은 정수 원, UI 만원 변환은 경계에서 한 번만. 소수 만원은 원 단위 정확성 확인, 안전 정수 및 범위 검사. 공백/null은 unknown, 명시적 0은 필드별 허용. 지수/hex/boolean/잘못된 쉼표 거부. UI 숫자 문자열 파싱과 데이터 JSON 숫자 검증 분리. 기간 개월, 날짜 KST YYYY-MM-DD, 금리 연%, 차이 pp. 기존 paymentRatePct/scenarioBumpPp/dsrStressAddOnPp 분리 유지. 범위 제한은 프로그램 안전 기준이지 법률 기준 아님.
결과 status estimate/hold/invalid; amountWon nullable, reasons[], assumptions[], sourceRefs[], asOf, ruleVersion. 부분 계산은 별도 표시, hold를 0 또는 승인으로 표시 금지.
## 2. 대출
purchasePriceWon, bidPriceWon, appraisalValueWon, marketValueWon, lenderRecognizedValueWon, regulatoryPriceWon 별도. 각 값 source/asOf/verification 기록. ltvBasisWon과 capBasisWon은 확인된 상품/규칙으로만 선택. 경매에 min(bid,appraisal) 또는 낙찰가 기준 규제 상한 일반화 금지.
각 제약 LTV/DSR/productCap/regulatoryCap은 applicability applicable/not_applicable/unknown, limitWon, evidence. applicable이면 유효 숫자 필수, not_applicable은 근거 필수, unknown이면 최종 한도 hold. 기존 estimateLoanLimit capWon null을 Infinity로 처리하므로 새 adapter에서 unknown 차단, 명시적 비적용만 전달. 기존 priceWon 호환 경로는 검증된 LTV 기준만 전달. 기존 연간 상환액 미입력 hold, 총대출 잔액/신용대출 잔액/연간 원리금 구분. DSR40 및 스트레스 가산은 적용 대상/예외/상품 확인 전 자동 확정 금지. 원리금균등 추정과 실제 심사 구분. 한도는 원 단위 내림, 동률 제약 모두 기록 권고. 실제 승인액 아님.
## 3. 규제
기간 검증과 실질 규칙 검증 별도. effectiveFrom/validUntil/deadlineType/region/property/product/eligibility/exceptions/source/verifiedAt. null 종료일은 근거 있는 무기한만; 임시 규칙 null 금지. 누락/만료/역전/미검증 hold. PR12 regulationStatus는 현재 verified+no-expiry 허용하므로 PR19 규격 adapter에서 추가 차단. validateFinanceData operational은 구조/라이선스 수준이며 개별 규칙 자동 적용 허가 아님. 날짜 경계 및 중복 규칙 충돌 테스트.
## 4. 취득세 및 현금흐름
acquisitionTaxBaseWon = 실제 취득대가 + 법적으로 포함되는 인수채무/비용(확인된 항목만, 중복 제거). 각 cost item id/category/amountWon/taxBaseApplicability/paymentTiming/source/status. 배당으로 소멸한 채무 제외; 입찰보증금은 낙찰가 일부, 잔금=낙찰가-기납부액. 대출 원금은 조달, 이자는 비용. 세율은 과세표준 변경 후 재판정. 일반 주택 유상취득 가정 6억 이하 1%, 6~9억 구간 (억 단위 가격×2/3−3)%, 9억 초과 3%; 중과/감면/부가세목/법정 절사 별도 검증, 미확인 시 총세액 hold. 예시 5.8억+확인된 인수 0.5억=6.3억, 일반 본세 가정 1.2%=756만원. 실제 신고액 아님.
출력 taxBaseWon, acquisitionTaxWon, ancillaryTaxesWon, totalAcquisitionCostWon, cashDueAtClosingWon, equityRequiredWon, financingWon 별도. unknown 비용을 0으로 간주하지 않음. 장기 이자와 즉시 필요 현금 분리. 동일 비용 ID 중복 금지.
## 5. 책임
INT 공통 finance/tax 순수 함수 및 adapter/규제 상태/단위, HOME 법률·상품 근거 및 주거 입력, AUC 낙찰·인수·배당 사실 및 경매 입력, REDEV 권리가액/분담금/기간별 비용, MAP 지역 사실. QA 독립 기대값 및 경계 검증, SEC 개인정보/외부 의존성, IP 이용권리. 공통 index CT-017 슬롯 유지. 기존 PR12/19/20/16 보존, 신규 공통 변경은 INT 단일 소유. 도메인 독립 fixture 병행 가능.
## 6. 검증
CT-023 경계 사례 재사용: 6/9/15/25억 및 직전/직후, unknown vs 0, 상품 상한 미적용 vs 미확인, 낙찰14억 시세16억, 인수채무 0.5억 포함/소멸, 보증금 중복, 대출 원금 비용 제외, KST 만료일, 문자열/지수/hex, 원 단위 안전 정수, 기존 상환 일정 회귀. 공식 규칙 미확정 fixture는 가정으로 표시. QA exact SHA 및 최신 main 시험 통합 후 사용자 승인.
## 7. 제한
정적 설계만. 실제 법령 재검증/테스트/코드 수정 없음. HOME005 잔여 DSR/경락 상품 적용/세금 세부 조건 미확정. 새 API 이름 및 상태는 제안, INT 구현 검토 후 확정. 기존 배정에 delta로 추가하며 업무배분 요청 전 신규 지시 전달하지 않음.
