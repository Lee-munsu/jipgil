# CT-028 공통 데이터·출처 관리 규격
2026-11-30. CT-017/018/023/025/026/027 및 PR9 docs/shared-map-data-contract.md v0.2 기반. 기존 ID/region/spatial/manifest/adapter 규격 유지. 아래는 확장 설계이며 구현 또는 배포 승인 아님.
## 1. 독립 상태
각 데이터 레코드/필드에 source_id, source_reference, reference_date, retrieved_at, verification_status를 유지. 별도 freshness_status(current/stale/unknown), coverage(complete/partial/unavailable/unknown), license_status(allowed/restricted/unverified), security_review_status(reviewed/pending/blocked)를 제안. reviewed는 절대 안전 보증 아님. 공식 출처만으로 정확성·권리·최신성을 추정하지 않음. null과 0 구분, 0은 해당 범위의 완전한 집계 확인 시만. UI 기존 5상태 유지, stale 별도. 사용자 입력/가정/공식/기사/파생값 구분.
## 2. 출처 및 이용권리
source registry: source_id, publisher, source_url, dataset/table/endpoint identifier, reference, published_at, retrieved_at, verified_at, license evidence URL/version/date, attribution, permitted purposes, commercial_use, modification, storage, redistribution, restrictions, review owner. 권리 항목 allowed/denied/conditional/unknown, 조건 충족 근거 별도. 공개 목적별 승인, 미확인 권리는 신규 공개 및 파생물 공개 차단. 기존 공개 데이터는 IP/MAP 감사 대상으로 별도 분류, 자동 삭제하지 않음. 출처 URL에 키/토큰/개인정보 금지. 공개 문서에는 민감한 보안/권리 전략 금지.
## 3. 데이터 갱신 및 공개
수집 → 원본 검증 → 정규화 → 권리/보안 확인 → 스키마/완전성/단위/기간 검사 → 후보 release → QA → CT 승인 → manifest 전환. 원본 보관도 이용권리 범위 내. 실패 시 마지막 허용된 정상 버전 유지 및 stale 표시; 권리 철회/보안 차단 시 이전 버전도 공개 금지. rollback은 권리 유효성 재검증. manifest immutable release, checksum, count, coverage per layer/region, reference period, schema version, source refs, generated_at. 비밀키는 환경변수/Secrets만. 운영 자동 갱신은 별도 승인된 정책 범위 내.
## 4. MAP 특수 규칙
R-ONE 매매/전세 실제 관측 주차 각각 확인, 동일 주차 비교 전 일치 검증, 페이지 완전성/누락 검사, 셀별 출처와 관측일, 기사 대체 자동 혼합 금지. 전세 표 ID/실제 인증/이용조건 미확정. prices.json MAP 단일 작성자. RTMS 계약월 KST, endpoint/단위/건수/취소 제외/평균 산식/페이지 완전성/조회기간 명시. 공식 단위 미확정이면 금액 자동 표시 보류. 보증금/월세 누락은 0 아님. 캐시 stale 및 부분 결과 명시. 16 미확인 지역코드 추측 금지. 역사적 행정구역은 code_system+validity+boundary vintage+crosswalk evidence, 현재 코드 소급 금지. 좌표는 WGS84 lon/lat, point와 polygon 구분; 위치 일치가 법적 자격 확정 아님. Kakao 파생 좌표 공개는 권리 확인 전 보류.
## 5. 규제/금융/정비사업/경매
법령/고시의 시행기간, 실질 규칙 검증, 적용 대상 및 예외 독립. 발표와 시행규정 구분. CT-027 금융 계약 유지. 역사적 규칙은 당시 근거와 경과규정 연결. stage/권리 판단은 공식 날짜와 출처 없으면 assumption/hold. 법률 판정은 전문 부서 책임, MAP 공간 데이터는 사실 근거만 제공.
## 6. region_profile
기존 region/area_stat/admin_boundary/zone/supply/poi 참조 조합 view. 원본 복제 금지, 안정 ID 및 split/merge lineage, 중복 프로젝트 제거, 각 레이어 coverage/source/period/version 표시. 서울25 파일럿 독립 개발 유지. 미확인 레이어는 없음이 아니라 미확인. 사용자 금융정보/관심 지역 등 개인 저장값은 공개 데이터/URL/로그/분석 이벤트와 분리.
## 7. 책임
MAP 출처·수집·정확성·갱신·prices.json; IP 이용권리 판정; SEC 수집/저장/전송 및 의존성 안전성; INT 공통 adapter/manifest/schema/CI; HOME/REDEV/AUC 전문 규칙; QA 독립 검증; UX 상태 표시; BIZ 공개 콘텐츠 요구사항; CT 승인 및 사용자 최종 배포 승인. 기존 CT-017 공통 index 순서 유지. MAP의 기존 license audit 자료 확보 역할 유지, 법적 승인 IP로 분리.
## 8. 검증 및 제한
누락/0, 오래된 공식값, 미확인 권리, 권리 철회 rollback, 주차 불일치, 페이지 누락, 잘못된 단위, 역사 코드 분할, point/polygon, manifest checksum/버전/손상, 중복 ID, 출처 누락, 개인정보 URL 유출을 독립 테스트. 기존 PR9/17/18 보존. 신규 상태명/필드명은 제안이며 기존 snake_case 호환 검토 필요. 실제 API 호출, 권리 재검증, 테스트, 코드/운영 데이터 변경 없음. 기존 업무에 delta로 반영; 업무배분 요청 전 별도 지시 발송하지 않음.
