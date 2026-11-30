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
