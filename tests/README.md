# 집길 테스트 안내

| 종류 | 파일 | 외부 API | PR 자동 실행 | 병합 차단 |
|---|---|---|---|---|
| Node 단위 (UTC·Asia/Seoul) | `tests/*.test.mjs` | 없음 | ✅ `jipgil-tests.yml` unit | ✅ |
| 화면 스모크 | `tests/e2e/smoke.py` | 없음(차단) | ✅ e2e | ✅ |
| 기능 회귀 | `tests/e2e/features.py` | 없음(가짜 응답) | ✅ e2e | ✅ |
| 영역별 화면 | `tests/e2e/*_dom.py` (경매 `auction_dom`·체크리스트 `checklist_dom` 등, 각 PR이 추가) | 없음 | ✅ e2e | ✅ |
| 실제 API 연결 | `tests/live/worker_live.py` | 실거래가 서버 | ❌ 수동 `jipgil-live-api.yml` | ❌ |
| 공공데이터·카카오 키 시험(기존) | `jipgil-public-data-smoke.yml`, `jipgil-kakao-smoke.yml` | 있음(비밀키) | ❌ 수동 | ❌ |

## 로컬 실행

```bash
node --test tests/*.test.mjs                 # Node 22: 'tests/'가 아니라 'tests/*.test.mjs'
TZ=Asia/Seoul node --test tests/*.test.mjs
pip install playwright==1.63.0 && python -m playwright install chromium
python -m http.server 8765 &
python tests/e2e/smoke.py --quick            # 빠르게(11화면), 전체는 옵션 없이(44화면, 약 9분)
python tests/e2e/features.py                 # 약 4분
python tests/live/worker_live.py             # 실제 서버, 네트워크 필요
```

## 무엇을 검증하고, 무엇은 못 하나요

### 단위 테스트 (`*.test.mjs`)
- `data-integrity`: 모든 JSON 문법, index.html 스크립트 문법, 시작 때 불러오는 자료 파일 존재, **출처 id가 모두 실제로 있는지**(없으면 화면에서 조용히 빠짐), 지역 코드 형식, 주간 변동률 범위, 시세 지도·시세 자료의 지역 이름 일치, 구역 지도 시도 파일 존재, 서버 주소에 키가 없는지.
- `worker`: 실거래가 서버의 XML 읽기·평균·상위 단지·월세 비중을 가짜 XML로 **숫자까지** 확인. 화면용 가짜 응답(`fixtures/`)이 서버 응답 모양과 같은지(계약 테스트). 기존 `worker/test.mjs`는 `console.assert`라 실패해도 종료 코드가 0이에요 — 이 파일로 대체를 권장.
- `home-core`·`home-safety`(PR #4·#6), `auction-calc`(PR #5): 각 PR의 순수 계산 함수.

### 화면 스모크 (`smoke.py`)
- 시나리오 11개: 매매(서울·경기·그 외 도), 전세, **월세(일반·청년)**, 결혼, 출산, 청약 준비, 재개발, 경매.
- 경로가 의도대로인지 **저장된 답(goal·지역·나이 등)으로 확인**하고, 결과 글자에 그 경로의 낱말(월세 → "월세 지원")이 있는지 봐요.
- 모든 페이지: JS 오류, 가로 넘침, NaN·undefined·Infinity·[object 표시, 페이지 수(`baseline.json`과 비교).
- 못 하는 것: 계산 숫자 정확성, 문구 내용, 법률 판단.

### 기능 회귀 (`features.py`)
- **대출 한도**: 화면 숫자를 `data/loanrules.json`으로 따로 계산한 값과 비교(규제지역·지방, 7가지 입력. LTV·상한·DSR이 각각 한도를 정하는 경우 포함).
- **전세가율** 75%, **경매 최저가·입찰보증금**(감정 5억·1회 유찰·20%).
- **극단값**: 매매·전세·월세·경매·재개발 계산기 칸마다 0, -1, 1e12, 소수, 빈칸 → NaN·오류 없음.
- **지도**: 시세 지도(서울 구 → 누르기 → 전세·전국 전환, 파일 없을 때), 구역 지도(시도를 고를 때 그 파일만 불러옴, 시군구 칩 수 = 자료, 구역 상세, 파일 없을 때).
- **실거래가 서버 응답 처리**: 가짜 응답으로 카드 숫자 표시, 502 오류·0건일 때 화면 유지.
- **저장값**: 테마 유지, "지난번 결과 다시 보기", 체크리스트 체크 복원, 깨진·예전 형식 값 7종 × 8개 키에서도 열림.
- **체크리스트 버전**: 지금은 `PENDING`. 버전 키(예: `jg-ck2`)가 생기면 예전 체크가 지워지는지 자동 검사.
- **하단 메뉴 이동**.
- 이미 보고된 문제는 `KNOWN`으로 표시(실패로 세지 않음). 고쳐지면 `FIXED?`가 떠요 → 일반 검사로 바꿔 주세요.
- 이 테스트가 실제로 잡는지 **고의로 코드를 망가뜨려 확인**했어요(LTV 계산, 경매 최저가, 전세가율, 서버 응답 칸, 테마 저장, 구역 파일, 체크리스트 복원, 금액 NaN — 8개 모두 FAIL로 잡힘).

### 영역 화면 테스트 (`tests/e2e/*_dom.py`)
- 이름이 `_dom.py`로 끝나면 CI가 모두 실행해요. **0개면 CI 실패**(이름 실수로 아무것도 안 돈 것을 통과로 보지 않게). 앞쪽 파일이 실패해도 뒤 파일까지 돌린 뒤 실패로 끝나요.
- `common_ui_dom.py`(INT): 테마 전환·저장, 용어 시트 열기/Esc 닫기/초점 복귀, 결과 쪽 나누기(한 쪽만 보임·쪽마다 이동 버튼·하단 메뉴), 360px 가로 넘침, NaN 표시, 스크립트 오류. 고의 고장(초점 복귀 제거) → FAIL 확인.
- 영역별 파일은 각 개발실 소유(`auction_dom.py` AUC, `checklist_dom.py` HOME).

### CI 작업 흐름 자체 시험 (`tests/ci-workflow.test.mjs`)
- 작업 흐름의 'Area DOM tests' 단계 내용을 그대로 꺼내 같은 셸로 실행: 앞 실패·뒤 실패·예외·0개 → 실패, 모두 통과 → 통과. `all` 묶음이 unit·e2e 둘 다 success를 요구하는지도 확인. 작업 흐름을 고쳐 이 규칙이 깨지면 단위 테스트가 실패해요.

### 아직 못 하는 것 (사람 확인)
실제 휴대폰·Safari·Firefox, 스크린리더, 배포 사이트(외부 글꼴·실제 서버 포함), 출처 링크 열람, 법률·세금 판단의 옳고 그름.

## 테스트를 바꿀 때
- 페이지 수가 일부러 바뀌는 PR: `python tests/e2e/smoke.py --quick --update-baseline` 후 `baseline.json`을 같은 PR에 넣기.
- 서버 응답 칸을 바꾸는 PR: `tests/fixtures/worker-*.json`도 같이 바꾸기(단위 테스트가 알려줘요).
- 새 계산기: `features.py`의 `t_calculator_extremes` 목록에 칸 추가.
