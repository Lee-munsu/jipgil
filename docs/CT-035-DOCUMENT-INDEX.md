# 집길 문서 색인 — CT-035
2026-11-30. CT branch chatgpt/control-tower-ux docs directory 직접 조회 기준. 모든 문서는 main 병합/출시 승인 전 검토 기록이며, 상태는 문서별로 확인.
## CT 브랜치 실제 확인 문서
| 문서 | 역할 | 상태 |
|---|---|---|
| [MASTER_PLAN.md](MASTER_PLAN.md) | 최상위 제품·사업 방향 v0.4 / CT030 | 초안 |
| [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md) | UX v0.3 / CT015 | 설계 |
| [CT-016-MERGE-PLAN.md](CT-016-MERGE-PLAN.md) | 병합 순서 | 계획 |
| [CT-017-OWNERSHIP-DECISIONS.md](CT-017-OWNERSHIP-DECISIONS.md) | 코드 소유권 | 정책 |
| [CT-018-REGION-ROADMAP.md](CT-018-REGION-ROADMAP.md) | 지역 개발 | 계획 |
| [CT-019-WORK-QUEUE.md](CT-019-WORK-QUEUE.md) | 기존 업무 대기열 | 역사/CT033 보완 |
| [CT-023-EVIDENCE-ACCEPTANCE.md](CT-023-EVIDENCE-ACCEPTANCE.md) | 근거·검증 | 규격 |
| [CT-024-CI-STATIC-REVIEW.md](CT-024-CI-STATIC-REVIEW.md) | CI 정적 검토 | 시점 기록 |
| [CT-025-SECURITY-OFFICE.md](CT-025-SECURITY-OFFICE.md) | 보안실 | 정책 |
| [CT-026-IP-BIZ-OFFICES.md](CT-026-IP-BIZ-OFFICES.md) | IP/BIZ | 정책 |
| [CT-027-FINANCE-TAX-CONTRACT.md](CT-027-FINANCE-TAX-CONTRACT.md) | 금융·세금 | 설계 |
| [CT-028-DATA-PROVENANCE-CONTRACT.md](CT-028-DATA-PROVENANCE-CONTRACT.md) | 데이터·권리 | 설계 |
| [CT-029-RELEASE-GATES.md](CT-029-RELEASE-GATES.md) | 출시 승인 | 정책 |
| [CT-031-PR-SNAPSHOT.md](CT-031-PR-SNAPSHOT.md) | PR/CI | 시점 기록 |
| [CT-032-LIVE-DEV-GAP.md](CT-032-LIVE-DEV-GAP.md) | 운영 차이 | 부분 완료 |
| [CT-033-QUEUE-DEPENDENCIES.md](CT-033-QUEUE-DEPENDENCIES.md) | 현재 대기열 보완 | 계획 |
| [CT-034-USER-APPROVAL-REGISTER.md](CT-034-USER-APPROVAL-REGISTER.md) | 사용자 승인 | 대기 |
## 외부 브랜치 참고 경로 (이전 CT 확인 기준, 이번 재조회 없음)
PR #1/#2 협업 HANDOFF/AI-COLLABORATION; #8/#11 INTEGRATION-PLAN, tests/README; #9 docs/shared-map-data-contract.md, docs/CT-021-MAP-followup.md; #12/#19 docs/FINANCE-DATA-SPEC.md; #14 docs/CODE-OWNERSHIP.md; #17/#18 Worker/R-ONE; #20 docs/AUCTION-CORE-PLAN.md; #22 docs/DEV-ENV-CT013.md; #23 docs/MAP-DEV-003-LIVE-CHECK.md, docs/MAP-REGION-PROFILE.md; #24 docs/ux/UX-003-baseline-criteria.md. SEC001 audit/security/SEC-001 baseline/inventory/roadmap; IP001/BIZ001 산출물 미접수, 존재 단정 금지. PR URL https://github.com/Lee-munsu/jipgil/pull/{number}. 보고 접수 시 exact SHA 및 링크 갱신.
## 문서 관리
MASTER_PLAN 제품 방향, 세부 규격은 해당 담당 문서, 실제 법률/데이터는 공식 근거 및 적용일 우선. 충돌 시 CT 판단 전 확정 적용 금지. 새 문서에는 ID/담당/상태/기준일/대상 SHA/근거/미확인/후속 조건/승인 여부. 시점 기록은 덮어쓰지 않고 후속 기록 연결. 변경은 기존 문서 보완 우선, 중복 문서 최소화. 문서 작성/검증/병합/배포 상태 분리. 공개 저장소에는 비밀값, 개인정보, 악용 가능한 취약점, 민감 사업 전략 금지. 제한 자료 위치/권한 별도 승인 필요.
## 인수인계
공통: MASTER_PLAN, CT017, CT033, CT029 및 담당 업무 문서만 먼저 읽고 필요한 근거 추가. INT CT016/024/027/028; QA CT023/024/029; UX DESIGN_SYSTEM/CT018; MAP CT018/028; HOME/AUC/REDEV CT023/027 및 해당 근거; SEC CT025/029; IP CT026/028; BIZ CT026/029. 신규 대화에는 업무번호, 최신 SHA, 범위, 완료 기준, 금지 사항, 보고 경로 제공. CT 중앙 보고, 사용자 업무배분 시만 신규 지시.
## 제한
CT 브랜치 기존 17개 문서 이름 확인, 이 색인 추가 후 18개. 다른 브랜치 전체 목록/내용 재검증 없음. CT035 색인 작성만, 이동/삭제/병합/코드 변경 없음.

## CT-057 갱신 (2026-11-30)
위 CT035 초기 목록은 역사 기록. 현재 디렉터리 40개 파일 직접 확인(아래 갱신 기록 포함 동일 파일 수). 기존 외부 IP/BIZ 미접수 문구는 CT053/054로 대체. 최신 결정은 아래 후속 문서 우선, 기존 규격은 명시 변경 부분만 대체.
| 문서 | 역할 / 상태 |
|---|---|
| [CT-036-INT-REVIEW.md](CT-036-INT-REVIEW.md) | 통합/CI/소유권 검토; 046/047 보완 |
| [CT-037-QA004-REVIEW.md](CT-037-QA004-REVIEW.md) | P0 위험 시점 기록; 046/047 삭제 모듈 보완 |
| [CT-038-UX003-REVIEW.md](CT-038-UX003-REVIEW.md) | UX 기준/슬롯/QA 설계 |
| [CT-039-MAP003-REVIEW.md](CT-039-MAP003-REVIEW.md) | 지역 카드/운영 API; 048/055 보완 |
| [CT-040-HOME003-REVIEW.md](CT-040-HOME003-REVIEW.md) | 계약/개인정보; 046/049 보완 |
| [CT-041-REDEV003-REVIEW.md](CT-041-REDEV003-REVIEW.md) | 정비사업 안전성; 050 보완 |
| [CT-042-AUC003-REVIEW.md](CT-042-AUC003-REVIEW.md) | 경매 안전성; 051 보완 |
| [CT-043-IP001-INTERIM.md](CT-043-IP001-INTERIM.md) | 권리 초기 감사; 053/055 보완 |
| [CT-044-BIZ001-INTERIM.md](CT-044-BIZ001-INTERIM.md) | 사업 가설; 054 보완 |
| [CT-045-WORK-ALLOCATION.md](CT-045-WORK-ALLOCATION.md) | 초기 배분; 역사 |
| [CT-045-R1-USAGE-PLAN.md](CT-045-R1-USAGE-PLAN.md) | Claude 축소 배분; 055 후속 |
| [CT-046-INT006-REVIEW.md](CT-046-INT006-REVIEW.md) | 삭제 모듈 계약 및 통합 조건 |
| [CT-047-QA005-REVIEW.md](CT-047-QA005-REVIEW.md) | 독립 QA 범위 및 잔여 |
| [CT-048-MAP006-REVIEW.md](CT-048-MAP006-REVIEW.md) | 데이터 근거/권리 P0 |
| [CT-049-HOME006-REVIEW.md](CT-049-HOME006-REVIEW.md) | 금융/세금 근거 및 HOLD |
| [CT-050-REDEV006-REVIEW.md](CT-050-REDEV006-REVIEW.md) | 정비 법률 상태 및 QA |
| [CT-051-AUC006-REVIEW.md](CT-051-AUC006-REVIEW.md) | 경매 판례 및 QA |
| [CT-052-SEC002-REVIEW.md](CT-052-SEC002-REVIEW.md) | 보안 정적 감사 및 잔여 |
| [CT-053-IP001-REVIEW.md](CT-053-IP001-REVIEW.md) | 권리 감사 및 대체 원천 |
| [CT-054-BIZ001-REVIEW.md](CT-054-BIZ001-REVIEW.md) | 사업 가설 및 G7 pending |
| [CT-055-RIGHTS-RESPONSE.md](CT-055-RIGHTS-RESPONSE.md) | 최신 권리 대응 및 업무배분 |
| [CT-056-MERGE-GATES.md](CT-056-MERGE-GATES.md) | 최신 #8/#11 병합 조건 |
| [CT-035-DOCUMENT-INDEX.md](CT-035-DOCUMENT-INDEX.md) | 현행 색인 |
## 최신 담당별 읽기 순서
공통 MASTER_PLAN, CT017/023/028/029/055/056. INT CT027/036/046/056; QA CT024/037/047/056; UX DESIGN_SYSTEM/038; MAP CT018/039/048/055; HOME CT027/040/049; REDEV CT041/050; AUC CT042/051; SEC CT025/052; IP CT026/053/055; BIZ CT026/044/054. 개발실 각 도메인 규격과 INT 소유권/슬롯 준수. CT055-R1 최신 배분, Claude 신규 업무 충전까지 대기. CT034 승인대기열은 CT058 예정.
## 외부 근거 연결 (이전 직접 확인 재사용)
- [MAP006](https://github.com/Lee-munsu/jipgil/blob/chatgpt/map-integration-v02/docs/CT-045-MAP-006.md)
- [HOME006](https://github.com/Lee-munsu/jipgil/issues/3#issuecomment-7271747178)
- [REDEV006](https://github.com/Lee-munsu/jipgil/pull/26#issuecomment-7272745815)
- [AUC006](https://github.com/Lee-munsu/jipgil/pull/20#issuecomment-7272738396)
- [SEC002](https://github.com/Lee-munsu/jipgil/tree/audit/security/SEC-002/docs/security) 5개 문서 존재 확인 CT052
- [IP001](https://github.com/Lee-munsu/jipgil/tree/audit/ip/IP-001/docs/ip) 3개 문서 존재 확인 CT053
- [BIZ001](https://github.com/Lee-munsu/jipgil/tree/audit/biz/BIZ-001/docs/biz) 3개 문서 존재 확인 CT054
외부 브랜치 전체 재조회/본문 전수 검증 없음. CT056 main05bbdf6, #8 9b5b81c, #11 6aa50a2 기준, 최신 상태는 병합 직전 재조회. 색인 갱신만, 코드/설정/배포/병합 없음.

## CT-076 갱신 (2026-12-01)
디렉터리 직접 조회 47개 파일(CT057 대비 +7). DESIGN_SYSTEM v0.4 참조(CT063). 기존 역사 기록 유지.
| 신규 문서 | 역할 |
|---|---|
| [CT-058-PREVIEW-CHECK.md](CT-058-PREVIEW-CHECK.md) | 테스트 기록 |
| [CT-058-PREVIEW-RESULT.md](CT-058-PREVIEW-RESULT.md) | 자동배포/Preview 제한 시점 증거 |
| [CT-059-UNKNOWN-REGISTER.md](CT-059-UNKNOWN-REGISTER.md) | 미확인 관리 |
| [CT-060-ROI-CONTRACT.md](CT-060-ROI-CONTRACT.md) | 공통 ROI 설계 |
| [CT-061-SEO-PRIVACY.md](CT-061-SEO-PRIVACY.md) | 공개/개인정보 설계 |
| [CT-062-RELEASE-ROADMAP.md](CT-062-RELEASE-ROADMAP.md) | 조건 기반 출시 계획 |
| [CT-071-R1-CONSOLIDATED-REVIEW.md](CT-071-R1-CONSOLIDATED-REVIEW.md) | 7개 부서 부분 승인 통합 |
최신 공통 읽기 순서에 CT059/071 추가. INT/QA CT060/061/056/047, UX DESIGN_SYSTEM v0.4/061, BIZ CT062/071 추가. CT072 후속 배분은 대화 기록, CT073 운영 조회 보류, CT074 PR 재조회, CT075 QA 관리 설계는 대화 기록(개별 파일 존재 단정 금지). CT071의 85건은 후보 단순합이며 상세 및 실행 미완료. GPT 대체 개발은 기존 소유권/슬롯/승인 준수. 외부 브랜치 전수 재검증 없음. 문서 색인만 갱신.
