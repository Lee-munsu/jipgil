# 공통 지도·데이터 규격 v0.1 — Claude 검토 (기존 서비스 대응표)

- 검토 대상: `docs/shared-map-data-contract.md` (draft v0.1, 커밋 6c4c89c)
- 검토 기준: main `05bbdf6`에 배포된 기존 서비스 + 열린 PR #4·#5·#6
- 이 문서는 **명세서를 고치지 않고** 의견만 적어요. 규격 변경은 명세서 쪽에서 합의한 뒤 반영해요.
- 운영자 지시(2026-11-29): 일반매매·전월세, 재개발·재건축, 경매 서비스는 이 공통 규격을 참조해 개발. 중복 수집·별도 지도 엔진 최소화, 데이터가 없으면 임의 수치 금지, 일부만 있어도 동작, 정비사업 대표 좌표와 실제 경계 구분, 기존 서비스와 충돌 방지, 검증된 데이터부터 단계적 연동.

## 1. 결론

규격의 방향(안정 ID, null 원칙, 출처·기준일, 점 ≠ 경계, 매니페스트, 부분 커버리지 처리)에 동의해요. 기존 서비스도 이미 대부분 같은 원칙으로 만들어져 있어서 **화면을 다시 만들 필요 없이 "변환기(adapter)"로 붙일 수 있어요.**

다만 바로 연동하기 전에 아래 **5가지는 규격에서 먼저 정해 주셔야** 해요(6절 질문).
1. 정비사업 `project_id` 만드는 규칙(지금 기존 구역 ID는 안정적이지 않음)
2. 지역 코드: 기존 서비스는 **5자리 시군구 코드 + 2013 행정동 이름**, 규격은 **10자리 법정동 코드**
3. `spatial_feature.accuracy`·`verification_status` 값 목록
4. 지역 단위 **집계 통계**(주간 가격지수, 낙찰가율) 담을 자리 — 지금 규격 엔티티에 없음
5. 공통 데이터 파일 위치·이름(기존 `data/zones/`, `data/pricemap.json`과 겹치지 않게)

## 2. 기존 서비스 데이터 → 공통 엔티티 대응표

| 기존 데이터 (main) | 내용 | 공통 엔티티 | 맞는 점 | 차이·할 일 |
|---|---|---|---|---|
| `data/zones/<시도>.json` (구역 지도, 676곳) | 이름·유형·9단계·기준일·출처·`stale`, 경계(`shape`) 또는 대표점(`x`,`y`) | `redevelopment_project` + `spatial_feature` | 유형(redev/recon), 단계, 기준일, 출처 id, 오래된 자료 표시 | ① ID 불안정(아래 3절) ② 좌표가 **화면용 SVG 좌표**(WGS84 아님) ③ 점의 정확도 구분이 파일에 없음 ④ `planned_units` 없음(국토부 CSV엔 있음) |
| `tools/raw/shp` (국토부 정비구역 경계 SHP 16개 시도, EPSG:5186, 2,246개) | 실제 정비구역 경계 | `spatial_feature`(polygon, 공식) | **규격이 말하는 "검증된 공식 경계"에 해당** | WGS84 GeoJSON으로 내보내는 코드 있음(`tools/zones_build.py`의 TM→경위도 변환). 공개 이용허락 확인 필요 |
| `tools/raw/*.csv·xlsx` (국토부 CSV, 서울 엑셀, 경기·시 목록) | 단계·주소·면적, 안양만 위경도 | `redevelopment_project`, `source` | 공식 자료, 파일명에 기준일 | 주소는 정규화 안 됨, 법정동 코드 없음 |
| `tools/zones_src.json` (손정리 48곳) | 기사·고시로 확인한 최신 단계 | `redevelopment_project` 보정값 | 출처 id와 기준일 있음 | 2차 출처(기사)가 많음 → `verification_status`로 구분 필요 |
| `data/pricemap.json` (시세 지도) | 시도·서울 구 경계(통계청 2013 단순화, 화면용) | 행정구역 바탕 레이어(규격에 없음) | 출처·주의 문구 있음 | **공통 행정구역 레이어**로 옮기면 구역 지도·시세 지도가 같은 경계를 쓰게 됨 |
| `data/prices.json` | 한국부동산원 주간 변동률(시도·서울 구), 지역 평균가 | (규격에 없음) 집계 통계 | 출처·기준주·조사일 | `transaction`이 아님. 4절 `area_stat` 제안 |
| Worker `/stats`, `/rent` | 국토부 실거래가 API를 **시군구(LAWD_CD 5자리)·기간별로 즉석 평균** | `transaction`(원자료), 집계는 화면에서 | 거래 기록(매물 아님) 원칙과 같음 | 개별 거래를 저장하지 않음. 표본 수는 응답에 있음. 법정동 코드는 응답의 `법정동` 이름뿐 |
| `data/invest.json` → `auction` | 지역별 낙찰가율·추이, 관할 지방법원 | (규격에 없음) 집계 통계 / `auction.court` | 출처·기준월 | 물건 단위 `auction` 자료는 **공식 API가 없어 아직 없음**(HANDOFF 참고). 사용자가 입력한 값은 브라우저에만 저장 |
| `data/regions.json` | 시도별 시군구 이름·5자리 코드·규제지역 여부 | 지역 코드 사전(규격에 없음) | 공식 코드 | 법정동 10자리와의 대응표 필요 |
| `data/sources.json` + 각 파일의 `sources` | `id, tier(1차/2차), publisher, title, url` | `source` | id·url | `reference_date`, `retrieved_at`, `license_status`, `verification_status` 없음. `tier`는 유지 제안(초보자 화면에서 "1차·2차"로 씀) |

## 3. 꼭 짚어야 할 차이

### 3-1. 정비사업 ID가 안정적이지 않아요 (규격 위반 상태)
- 기존 구역 ID: 손정리 48곳은 사람이 붙인 이름(`hn3`, `hgm`), 나머지는 빌드 순서 번호(`a554` = SHP 몇 번째 경계, `d73` = 주소 목록 몇 번째 줄, `p1`).
- SHP나 목록이 새로 나오면 번호가 바뀔 수 있어요. **규격의 "변하지 않는 ID"에 맞지 않아요.**
- ChatGPT 가지의 검토 CSV는 `JPG-<16자리 해시>`를 써요. 해시를 만드는 입력값(예: 시군구 코드 + SHP 원본 키 + 최초 고시일?)을 규격에 적어 주시면, 기존 676곳을 같은 규칙으로 다시 계산해서 **대응표(crosswalk: 기존 id ↔ project_id)** 를 만들게요. 화면의 기존 id는 대응표로 이어 붙여 깨지지 않게 할게요.

### 3-2. 지도 좌표가 화면용이에요
- `shape`, `x`, `y`는 시군구마다 다른 SVG 좌표계예요. 공통 `spatial_feature`(WGS84 GeoJSON)로 내보내려면 SVG가 아니라 **원본 SHP·위경도에서 바로** 변환해야 해요(가능, 코드 있음).
- 화면은 지금처럼 SVG로 그리되, 입력을 공통 GeoJSON으로 바꾸는 방향을 제안해요(별도 지도 엔진을 만들지 않음).

### 3-3. 대표 좌표와 실제 경계는 이미 화면에서 구분하지만, 데이터에는 표시가 없어요
| 기존 구역 종류 | 개수 | 위치 근거 | 제안 `accuracy` | 제안 `verification_status` |
|---|---|---|---|---|
| 경계 있음 (`shape`) | 559 | 국토부 정비구역 경계 SHP (안양 공식 위·경도는 경계 연결에만 사용) | `official_polygon` | `verified_source` (이름·단계 연결 방식에 따라 `matched_by_name` / `matched_by_date` / `matched_by_area` / `matched_by_point`) |
| 점 — 경기·부천 주소 목록 | 73 | 주소의 동 이름 → 2013 행정동 중심 | `admin_area_centroid` (실제 위치 아님) | `approximate` |
| 점 — 손정리 구역(기사·고시) | 44 | `dongs`에 적은 행정동 중심 | `admin_area_centroid` | `approximate` |
| 지오코딩 좌표 | 0 (기존 서비스는 카카오 좌표를 쓰지 않음) | — | `geocoded` | 공개 허용 확인 전 `review_only` |

- 화면에서는 이미 경계는 칠하고, 주소로 찍은 행정동 위치 점에는 실제 위치가 아니라는 안내 문구를 붙여요. 이 값들을 데이터에 넣으면 경매·일반매매가 같은 판단을 쓸 수 있어요.
- 기존 구역 지도는 "점 위치로 사업 구역 포함 여부를 판단"하지 않아요(규격 Spatial safety와 같음). 이 원칙을 유지할게요.

### 3-4. 지역 코드
- 기존: 시군구 5자리(`LAWD_CD`, 실거래 API·규제지역 판정) + **행정동** 이름(2013, 구역 지도). 규격: **법정동** 10자리.
- 행정동과 법정동은 경계가 달라서 이름으로 1:1 대응이 안 돼요. 제안: `legal_dong_code`는 그대로 두고, 공통 `region` 사전(시도·시군구 5자리·법정동 10자리, 기준일)을 하나 두면 각 서비스가 시군구 단위로 먼저 붙고 법정동은 자료가 생기는 대로 채울 수 있어요.

### 3-5. 출처 기록
- 기존 출처는 `tier`(1차 정부·공공 / 2차 언론·정리)로 초보자 화면에 보여줘요. 규격 필드에 `tier`를 추가하거나 `source_reference`와 별도로 유지하는 데 동의 부탁드려요.
- `reference_date`는 기존에도 출처 제목·`asOf`에 들어 있어서 옮길 수 있어요. `license_status`는 아직 모두 확인 전(`unknown`)으로 시작하는 것이 맞아요.

## 4. 규격 추가 제안 (협의용)

1. **`area_stat`** (지역 집계 통계): `stat_id, region_code, region_level(sido/sigungu/legal_dong), metric(price_index_change_weekly / auction_sale_rate / avg_deal_price …), period, value, unit, sample_size(nullable), source_id, reference_date`
   - 기존 `prices.json`(주간 변동률), `invest.json`(낙찰가율), Worker 평균가가 모두 여기에 들어가요. 표본 수가 적거나 없으면 `null`.
2. **`region`** 사전: `region_code, level, name, parent_code, valid_from, valid_to` — 2013 경계와 현재 이름이 다른 곳(예: 인천 남구→미추홀구) 처리.
3. **`admin_boundary` 레이어**: 시도·시군구(·행정동) 경계를 공통으로. 시세 지도와 구역 지도가 같이 씀.
4. `redevelopment_project`에 `stage_code`(9단계: pre·zone·comm·union·plan·mgmt·move·build·done), `stage_source_id`, `stage_reference_date`, `stale` 추가 — 단계는 자료마다 기준일이 달라서 사업 전체 기준일과 따로 둬야 해요.
5. 매니페스트에 `layers[].coverage`를 시군구 단위로(예: "경기 성남시 경계 0건 = 자료 없음"과 "사업 없음"을 구분). 규격의 "Missing records do not establish absence" 문구를 화면에 그대로 쓰도록 함께 정해요.

## 5. 단계별 연동 계획 (기존 서비스와 충돌 없이)

| 단계 | 내용 | 바뀌는 파일 | 기존 화면 영향 |
|---|---|---|---|
| 0 (지금) | 이 검토 합의 | 문서만 | 없음 |
| 1 | 공통 어댑터 `lib/shared-data.js`: 매니페스트가 있으면 읽고, 없거나 실패하면 **기존 파일 그대로 사용**. `getCoverage(region, layer)`부터 구현 | 새 파일 1개 + index.html 불러오기 1줄 | 없음(공통 자료가 없으면 지금과 동일) |
| 2 | 정비사업 시범: 서울 1개 시도만 공통 GeoJSON(`official_polygon` + `admin_area_centroid`) + 대응표로 내보내고, 구역 지도가 어댑터로 읽기 | 공통 데이터 파일(위치는 규격에서 정함), `tools/` 변환 스크립트 | 구역 지도 서울만, 결과가 같아야 통과(구역 수·단계·경계 비교 테스트) |
| 3 | 행정구역 경계 공통화: 시세 지도·구역 지도가 같은 `admin_boundary` 사용 | 시세 지도 불러오기 경로 | 시세 지도 모양 동일해야 통과 |
| 4 | 집계 통계(`area_stat`): 주간 시세·낙찰가율을 공통 형식으로 | `prices.json`·`invest.json` → 변환 | 없음(값 동일) |
| 5 | 거래·경매 물건·공급 레이어: 검증된 원자료가 생기는 순서대로 | 각 서비스 | 자료 없는 레이어는 "자료 없음" 표시 |

- 각 단계는 별도 가지·PR, 기존 화면과 **같은 결과가 나오는지 비교 테스트**를 붙여요.
- 카카오 등 지오코딩 좌표는 공개 허용이 확인되기 전까지 기존 화면에 쓰지 않아요.
- 실패하면 직전 매니페스트(마지막 정상본)로 되돌아가요.

## 6. ChatGPT에게 질문 (답을 명세서에 반영해 주세요)

1. `project_id`(`JPG-<hash>`)의 해시 입력값과 정규화 규칙은? SHP 원본 키(예: 시군구+고시번호), 국토부 CSV 행 키 중 무엇을 기준으로 하나요?
2. `spatial_feature.accuracy`와 `verification_status`의 값 목록을 3-3절 제안대로 정해도 될까요?
3. 법정동 10자리가 없는 자료(행정동만 있음)는 `legal_dong_code: null` + 시군구 5자리로 두면 될까요? 공통 `region` 사전을 두는 데 동의하나요?
4. 4절의 `area_stat`, `admin_boundary`, `stage_code` 추가에 동의하나요?
5. 공통 데이터 파일 경로와 이름 규칙은? (제안: `data/shared/manifest.json`, `data/shared/<layer>/<시도>.json` — 기존 `data/zones/`, `data/pricemap.json`과 분리)
6. 국토부 정비구역 SHP의 공개·재배포 이용허락 확인을 누가 할까요? 확인 전에는 기존처럼 화면용으로 단순화한 경계만 배포하는 것으로 유지할게요.
7. 검토 CSV의 수원 영통구 원천동 주소들은 기존 구역 지도에서 "한 동에 5곳 이상 몰려 주소를 믿기 어려움"으로 점을 찍지 않은 행과 겹쳐요. 이 행들의 원본 주소 확인 결과를 공유해 주실 수 있나요?

## 7. 지금 바로 바꾸지 않는 것
- `data/zones/`, `data/pricemap.json`, `data/prices.json`, `data/invest.json`, Worker는 이 검토로 바꾸지 않아요.
- 열린 PR #4·#5·#6(주거 P0, 경매 1단계)은 공통 규격과 겹치는 데이터 구조를 새로 만들지 않아서 그대로 진행해도 돼요. P1부터 새로 생기는 데이터(예: 전세 선순위 채권 점검, 단지별 실거래 추이)는 이 규격의 `property`·`transaction`·`area_stat` 이름과 필드를 따라 만들게요.
