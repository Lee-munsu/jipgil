# 지역 상세 자료 설계 (MAP-DEV-002 업무 3)

작성: 탐색·지도 개발실(Claude), 2026-11-30. 기준 규격: `docs/shared-map-data-contract.md` v0.2(PR #9). **설계 문서예요.** index.html·`lib/shared-data.js`·공통 데이터 인터페이스는 승인 전에는 만들지 않아요.

## 1. 목표

사용자가 "내 지역"(시군구)을 고르면 한 화면에서 시세·실거래·입지·공급·정비사업을 출처·기준일과 함께 보여 줘요. 자료가 없거나 일부만 있으면 **없다고** 보여 줘요(0이나 추정값으로 채우지 않아요).

## 2. 지역 식별자

- 기준 키: v0.2 `region`(`code_system`, `region_code`, `level`, `name`, `parent_code`, `valid_from`, `valid_to`, `source_id`).
- 1차 단위: **시군구 5자리**(`kr_lawd`). Worker의 `LAWD_CD`, `regions.json`의 `code`와 같아요. 시도는 앞 2자리, 법정동은 10자리(없으면 null).
- 지금 코드가 없는 16곳(부천 3·화성 4·인천 개편 4·광주 5)은 `region_code: null` + `status: pending_code`로 두고, 이름으로 다른 자료를 연결하지 않아요(v0.2: 이름만으로 추정 금지).
- 2013 경계(시세 지도·구역 지도)와 2026 행정구역이 달라요 → `admin_boundary`에 `vintage`를 두고, 옛 코드↔새 코드는 대응표(crosswalk, 유효기간 포함)로만 이어요.
- 화면 이름(`서울`·`성북`)은 표시용이에요. 연결에는 쓰지 않아요.

## 3. 연결 구조

```
region (시군구 5자리, vintage)
 ├─ area_stat[]     주간 매매·전세 변동(R-ONE)·실거래 평균(Worker 요약) ── source_id·reference_date·methodology
 ├─ admin_boundary  경계(2013 통계청 → 이후 최신 경계), vintage
 ├─ zone[]          정비구역(data/zones → v0.2 JPG- ID, accuracy, stage_code, stage_reference_date, stale)
 ├─ supply[]        (예정) 입주·분양 물량 — 기간·단지 수·세대 수
 └─ poi[]           (예정) 역·학교 — 좌표 accuracy, 출처
```

- 모든 항목은 `{value|null, unit, reference_date, source_id, tier, methodology, coverage}`를 가져요.
- 지역 하나의 묶음은 `region_profile`(가칭)이에요. 파일: `data/shared/releases/<ver>/region_profile/<sido>.json`(v0.2 경로 규칙). 매니페스트의 `coverage`가 `complete`일 때만 "0건"이라고 말할 수 있어요.
- 정비사업 연결은 **구역 경계 ↔ 시군구 경계 공간 교차**로만 해요(구역 좌표가 지금은 SVG라 WGS84로 바꾼 뒤 — MAP-DEV-001 서울 시범). 이름 일치는 후보(`candidate`)로만 표시해요.

## 4. 지역 상세에 넣을 수 있는 항목

| 묶음 | 항목 | 자료 | 지금 가능? | 비고 |
|---|---|---|---|---|
| 시세 | 주간 매매·전세 변동 | R-ONE 주간아파트동향 | 서울 구 일부(기사) → **R-ONE 키 받으면 시도 17 + 서울 25 전부** | `tools/reb_weekly.py` |
| 시세 | 최근 N개월 평형·연식별 평균, 상위 단지 | 국토부 실거래(Worker) | **가능**(108곳) | PR #17로 호출량 보호 |
| 시세 | 전월세 평균·월세 비중 | 국토부 전월세(Worker) | **가능** | |
| 시세 | 시군구 월간 지수·장기 흐름 | R-ONE 월간동향 | 키 필요 | 같은 스크립트 확장 |
| 정비사업 | 구역 수·단계별 개수·구역 목록 | `data/zones`(SHP·서울 엑셀·국토부 CSV) | **가능**(시군구 이름 기준) | 공간 교차는 WGS84 변환 뒤 |
| 정비사업 | 구역 경계 지도 | 국토부 SHP | 가능(SVG) | 라이선스 감사 필요 |
| 경매 | 관할 법원, 지역 낙찰가율 | `invest.json` auction | 가능(시도 단위) | AUC 소유, 연결만 |
| 규제 | 규제지역·토허구역 여부 | `regions.json` regulated | 가능 | 12-31 토허 만료 갱신 필요 |
| 공급 | 입주 예정 물량 | 공공데이터(후보: 국토부·부동산원 주택공급) | **미확보** | 출처·라이선스 조사 필요 |
| 입지 | 지하철역·학교 | 공공데이터(후보: 철도 역사 정보, 학교 기본정보) | **미확보** | 카카오 좌표는 저장 불가 → 공공 좌표만 |
| 인구 | 인구·가구 | 통계청 KOSIS | **미확보** | |

## 5. 단계 (모두 승인 뒤)

1. **R-ONE 키 → 주간 시세 공식화**(데이터만, 화면 변경 없음)
2. `region_profile` 스키마 초안을 PR #9 규격 검토 문서로 제출(규격 파일은 ChatGPT 소유, 직접 수정 안 함)
3. 서울 시범: 25개 구 `region_profile` 생성 스크립트(`tools/`) — 시세·실거래 요약 링크·정비구역 개수·규제
4. `lib/shared-data.js` 어댑터의 `getAreaStats`·`getCoverage`(INT와 공동, CODE-OWNERSHIP S8)
5. 화면(지역 상세 카드)은 HOME·REDEV·AUC와 자리 협의 뒤 index.html 변경 승인을 받아요

## 6. 위험

- 자료마다 기준일이 달라요(주간·월간·분기·연 1회) → 화면에 항목별 기준일을 꼭 보여 줘요.
- 실거래 평균은 거래된 집의 평균이라 시세가 아니에요(기존 안내 문구 유지).
- 2026 행정구역 개편 지역은 옛 경계와 새 코드가 섞여요 → 대응표 없이 합치지 않아요.
