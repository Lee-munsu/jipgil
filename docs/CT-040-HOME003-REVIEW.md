# CT-040 HOME-DEV-003 검토
2026-11-30. PR25 head 63b7fe8dee3acefa1f0d283322deda974db1e4b4, base dev/home/HOME-DEV-002, non-draft/unmerged, 본문 및 PR21 댓글 7269719259 직접 확인. 구현 조건부 수용. 코드/법률 원문/테스트 독립 검증 없음.
## 결정
동일 계약 명시 선택, 새/변경/갱신 10항목 초기화, 잔금일 재확인, at null/migratedAt 분리, 미래 스키마 읽기 전용 수용. rev3 네 항목 승인(실질 확인 기준 변경), 나머지 유지 조건부. 신탁법31 링크 수정은 원문 정확성 증명 아님, HOME 공식 조문/권한/예외 및 HUG 시행일/국세 시행령97 확인. HOME005 동탄/기흥/구리 추가 근거와 기존 경기12/15 문구 대조, 기간/대상/경계/중첩 구분, 숫자 단순 치환 금지. INT loanrules 소유.
homeClear 읽기 실패 ok 반환 P0(CT037 동일), 삭제/읽기/검증 실패 및 잘못된 scope 명시 실패/unknown, 빈 목록 기본 삭제 금지. 공통 storage-core가 키 삭제 및 재확인 단일 소유, registerReset 훅은 해당 분야 메모리/화면 초기화, 재생성/중복 삭제 금지, 계약 초기화 별도 API. CT036 registerReset 규격 유지, INT/HOME/AUC 맞춤 및 QA/SEC 슬롯5 전 검증. 구버전 탭 닫기 안내+다른 탭 감지/recheck, 완전 삭제 보장 금지. 미래 스키마 계약 초기화 거부와 명시 전체 개인정보 삭제 구분.
homeResetState ownership HOME 등록 승인, 최신 #22 fd3ce09에 jg-ck2.bak 이미 등록 보고, 중복 추가 금지 확인만. 신규 이름/키 같은 통합 변경에 등록, 시험본만 수정한 167/167은 최종 통과 아님.
#4→#6→#21→#25 의존 순서 유지, 지금 fast-forward/병합 금지. INT 최신 main 및 exact SHA trial, 중간 위험 버전 자동배포 방지, 통합 후보 방식 검토 후 사용자 승인. #25 index 변경은 이미 분야 브랜치에 존재, 공통 index 슬롯 승인 아님. QA 39/39 5TZ, DOM36/36 보고 수용, 360px/실기기/최신 #20/#22 포함 trial, 구버전 탭/저장 실패/법률 문구/rev/ownership 재검증. 기존 KNOWN1 유지.
보고 10/14 접수. 후속 CT036/037/038과 통합, 업무배분 때 발행. 코드/설정/병합/배포 변경 없음.
