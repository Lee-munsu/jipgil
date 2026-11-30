# CT-036 INT CT-021 결과 검토
2026-11-30. 사용자 전달 보고, GitHub PR 및 최근 Actions 직접 대조. #11 6aa50a2a7d84a3bc5c1f1cf0039b63724bbee558, #12 df73a3c1aabd5d057a8c05a9c079fc5d9ffb397f, #14 cea57f720c52e824dc93a2c12cbd3c1542fbda2f, #19 f503c16ec31f6c480af1d0ae4ae775ff4bc3aaf4, #22 fd3ce09c20205bcab6e911b21b1443be784c96aa 일치, 모두 미병합. Actions success 46360688092/46360700959/46360707074; failure 46332006669/46358804617. 개별 job 로그/코드/법률/테스트 독립 재검증 없음.
## 결정
INT 구현 보고 조건부 수용, 슬롯0 구현 완료/독립 QA 대기. 슬롯1 U2는 독립 QA 및 CT 슬롯 해제 후 착수; 지금 index 변경 승인 아님. #8→#11 기존 순서 유지, QA와 최신 main trial 및 자동배포 영향 확인 후 사용자 병합 승인, main CI 및 보호 별도. #19 partial/unknown 보류 유지 승인; verified 보도자료는 발표 근거로만, 최종 시행규정/대상/예외 확인 없이 실제 한도 확정 금지. HOME005 추가 근거와 대조, CT027 적용. ownership 경고 유지 승인, S1 이후 필수 전환 별도 승인. 206개는 보고된 특정 시험 병합 기준, 최신 #20 등 포함 SHA 재확인.
## QA 후속 후보
#11 실제 실패/0건/positive counts/unknown --only/누락 baseline/semantic oracle 및 todo가 실제 실패를 숨기지 않는지; #12 null/역전/string/직접 입력 구분; #19 기간과 실질 규칙 및 hold; #14 독립 이름 추출/최신 trial; #22 10키/선택 삭제/훅/재생성/다른 탭/실패 표시, 실제 화면 연결 별도. 보고 trial #22 dc7861e는 최종 fd3ce09와 다르므로 최신 exact SHA 조합으로 재검증. #17 병합 후 Worker todo 제거 및 KST 경계 회귀. 기존 REDEV KNOWN1 미해결. #12/#19 로컬만, trial CI 필요.
## 운영
보고 6/14 접수(기존 5+INT), 8 대기. 신규 업무배분 요청 전 지시 발행 없음. CT033 queue에 위 delta 반영 예정. 사용자 병합/배포/설정 승인 없음. 코드/테스트/설정 변경 없음.
