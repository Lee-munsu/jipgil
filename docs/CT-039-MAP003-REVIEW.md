# CT-039 MAP-DEV-003 검토
2026-11-30. PR17 071cd6c0642715ca18964bb22336e5179d35f85e, PR18 4d2b5ff5fa72d0d0a0c4f1617574cd4861424494, PR23 dfe8fc0c1977ce0e605f4e3108376fa69ddf8ed5 직접 조회, 모두 draft/unmerged. PR23 base PR18. MAP-REGION-PROFILE 및 LIVE-CHECK 문서 직접 확인. 구현 보고 조건부 수용, 운영 검증 부분 완료. 코드/fixture/테스트 재실행 없음.
## 결정
1 공식 단위 미확인 금액 자동 표시 보류 원칙 CT028 유지. 신규 카드 숨김 수용. 기존 공개 화면도 공식 확인 우선, 미확인 지속 시 금액 숨김/확인중 최소 안전 패치 후보 P0, CT/사용자 별도 승인 및 QA; 지금 운영 변경 없음. 건수도 completeness/누락/기간 명시. RTMS 공식 단위 및 집계 근거 GPT02.
2 PR17 CT037 보호 조건 유지: 실제 binding, 분산 총량/비용, 3/6 호환 검토, SEC/QA, 최신 trial, 사용자 병합/배포 승인 별도. api 필드 확인 위해 선배포 금지. incompleteCount 의미/분모/누락 검증, KST/cache v3 회귀.
3 INT #11 6aa50a2 수정 보고 이미 접수, 중복 개발 금지. 최신 trial 및 PR17 병합 뒤 todo 제거.
4 QA 실제 운영 읽기 제한된 정상 흐름, 360/390/1280 light/dark, fixture와 실제 응답 시각 구분, 18칸/머리글/오류/stale/complete/단위/신고 지연, 실제 기기 별도. 14:03 보고 668/2462, 1110/1352 QA004와 일치, 원천/원문 바이트/배포 SHA 미확인.
5 규제 validity만으로 보류 해제 금지. #19 rule/공식 출처/대상/지역/물건/예외/기간 모두 확인. 25곳 코드 공식 검증 보고는 원문 독립 확인 필요.
6 prefill 지역만 제안값, 사용자 수정, 기존 경로 유지, rent 세부 유형 선택, pending code 연결 금지. INT S8 계약 검토, getAreaStats/getCoverage 제안 이름 미확정. 카드 직접 호출 금지, 실제 네트워크 중복 검증. CT038 A-H/12 fixture 적용. stale 14/31/120/62일은 제안값, 데이터별 갱신 기준 승인 전 확정 금지. origin/coverage/verification/rights 분리, 기사와 공식 주차 및 셀 출처 분리, 테스트 자료 운영 빌드 차단(라벨만으로 부족). 등록 157건은 partial, 강북 null. 법원 위키 참고만, GPT05 공식 대조. 공간 교차는 WGS84/경계 버전/중복/점과 면 구분, 법적 판정 금지.
7 PR23 독립 QA 가능, PR18 P0 apply 차단 유지. PR23 최종 병합 전 base 수정/분리 또는 PR18 해결 후 재검증, INT 결정. R-ONE 키/전세 ID/실응답/권리 GPT02/IP, 실제 apply 사용자 별도 승인.
## 운영
보고 9/14 접수. CT032 부분 완료 유지. 후속 대기열 CT037/038과 중복 제거, 업무배분 요청 시 발행. 코드/설정/배포/데이터 변경 및 추가 운영 호출 없음.
