# region_profile 규격 초안 v0.1 + 지역 카드 연결 인터페이스 (MAP-DEV-003 업무 2)

작성: 탐색·지도 개발실(Claude), 2026-11-30. 근거: CT-018 R1, CT-028 §1·§4·§6, 데이터 계약 v0.2(PR #9), `docs/MAP-REGION-DETAIL.md`(PR #18).
**초안이에요.** 규격 파일(`docs/shared-map-data-contract.md`)은 ChatGPT 소유라 고치지 않았고, 공통 어댑터(S8)는 INT 담당이에요. index.html 연결은 CT-017 슬롯 8번 뒤.

## 1. 만든 것
| 파일 | 역할 |
|---|---|
| `tools/region_profile_build.py` | regions.json·prices.json·invest.json·zones/를 **읽기만** 해서 서울 25개 구 묶음 생성. `--weekly-rone`으로 R-ONE 결과 사용 |
| `tests/fixtures/region-profile-seoul.json` | 생성 결과(시험용). 저장소 자료가 바뀌면 시험이 다시 만들라고 알려 줘요 |
| `tests/fixtures/rone-weekly-TEST.json` | **가짜** R-ONE 결과(`_test`). 키 없이 공식 경로 시험용, 카드에 "테스트 자료" 표시 |
| `lib/region-card.js` | 순수 모듈: `buildCardModel`·`renderCardHTML`. DOM·저장소·네트워크 안 씀 |
| `tests/region-card.test.mjs` | 13개: 25곳 코드·null≠0·진짜 0·상위 값·기사/테스트·stale·규제 보류·pending_code·실거래 단위 보류·오류·이스케이프·진입 4개 |

## 2. 규격 (한 지역)
```json
{ "region": { "code_system": "kr_lawd", "region_code": "11440", "level": "sigungu", "name": "마포구",
              "sido": "서울", "sido_code": "11", "status": "verified | pending_code" },
  "layers": {
    "regulation": { "status", "value": {"regulated": true, "kinds": null},
                    "validity": {"from": null, "to": null, "status": "unknown"}, "reference_date", "origin", "source_ids" },
    "weekly": { "sale|jeonse": { "status", "scope": "sigungu|sido|null", "value": 0.01, "unit": "%",
                                  "period_label", "reference_date", "origin", "source_ids", "methodology" } },
    "zones": { "status", "count": 6, "coverage": "partial", "by_stage", "by_type", "stale_count",
               "match_method": "sgg_attribute", "ids": ["a420", ...], "reference_date", "origin", "source_ids" },
    "auction": { "rate": { "status": "parent", "scope": "sido", "value": 100.1, "period_label": "2026년 10월", ... },
                 "court": { "status", "value": "서울서부지방법원", "check_url", "note", ... } },
    "realtrade": { "status": "pending", "lawd", "sale": {"path": "/stats", "months": 6}, "rent": {...},
                   "unit_status": "unconfirmed", "methodology" },
    "supply|transport|school|life": { "status": "pending" } } }
```
파일 머리: `schema: "jipgil.region_profile/0.1"`, `inputs`(입력 파일별 asOf), `sources`(쓰인 출처만).

- **상태 5개**(CT-018): `verified` 확인됨 · `parent` 상위 지역 값 · `na` 해당 없음 · `insufficient` 자료 부족 · `pending` 준비 중.
- **따로 붙는 칸**(CT-028): `origin` official/article/compiled/test/derived, `coverage` complete/partial/unknown, 지난 자료(stale)는 카드가 기준일로 판단(주간 14일·규제 31일·정비 120일·낙찰가율 62일).
- 값이 없으면 `value: null`. 0은 실제 0일 때만. 정비구역 0곳은 `coverage: complete`일 때만 "0곳".
- 상위 지역 값은 **시도(앞 2자리)만**, `scope: "sido"`와 함께. 공식(R-ONE) 경로에서 구 값이 없으면 서울 공식 값만 쓰고 기사로 채우지 않아요.
- 원본을 복제하지 않고 ID·개수만 담아요(정비구역은 `ids`로 원본을 가리킴).

## 3. 서울 25개 구 현재 상태 (fixture 기준)
| 항목 | 상태 |
|---|---|
| 코드 | 25/25 공식 5자리(11xxx), 중복 없음. pending_code 0(미확인 16곳은 서울 밖) |
| 규제 | 25곳 값 있음(2026-11-27), **기간·대상 미확인 → 판정 보류** |
| 매매 주간 | 구 값 11곳(기사), 서울 값 14곳(상위 지역 값) |
| 전세 주간 | 구 값 1곳(서초, 기사), 서울 값 24곳 |
| 등록 정비구역 | 24곳 2~14곳(합계 157곳, 등록분만 센 숫자), 1곳(강북구) 등록 자료에서 못 찾음 → 자료 부족(0곳 아님) |
| 경매 낙찰가율 | 25곳 서울 전체 100.1%(2026년 10월, 기사) — 상위 지역 값 |
| 관할 법원 | 25곳 법원 이름(네플라 위키 2024-08 정리) + 공식 확인 링크 |
| 실거래 요약 | 화면에서 Worker 응답을 넣어야 채워져요. 건수·기간만, **금액은 단위 확인 전 숨김** |
| 공급·교통·교육·생활 | 준비 중 한 줄 |

## 4. 기존 4개 분석 기능 연결 인터페이스 (INT·각 분야 검토용)
카드는 버튼에 `data-feature`·`data-lawd`만 달고 동작은 붙이지 않아요. `buildCardModel(...).entries`:
```js
[{ feature: 'buy',     label: '이 지역 매매 보기',     prefill: { sido: '서울', district: '마포구', lawd: '11440' } },
 { feature: 'rent',    label: '이 지역 전·월세 보기',  prefill },
 { feature: 'redev',   label: '이 지역 정비사업 보기', prefill },
 { feature: 'auction', label: '이 지역 경매 보기',     prefill }]
```
INT 연결 제안(index.html 슬롯에서):
- 진입 = 기존 상황 버튼 흐름에 `prefill`을 **제안값**으로 넣고 사용자가 확인·수정(CT-018 C). 소득·자산은 넘기지 않아요.
- 매매·전월세(HOME): 기존 `u.sido`·`u.district`·`u.lawd` 그대로 → `liveStats`/`liveRent` 동작 동일.
- 정비사업(REDEV): 구역 지도 시작 지역 = `sido`·`district`. 카드의 `zones.ids`로 목록 강조 가능(선택).
- 경매(AUC): 관할 법원 표시는 기존 `myCourt`가 같은 invest.json을 써서 결과 동일.
- 실거래: 카드가 직접 부르지 않아요. 화면(또는 S8 어댑터)이 Worker 응답을 `opts.live.stats`로 넘겨요 → 호출량 늘지 않음.
- S8 어댑터 대응: `getAreaStats(region_code)` → `layers.weekly`·`auction.rate`, `getCoverage(layer, region_code)` → `coverage`/`status`. 그 전까지는 fixture로 mock.

## 5. 남은 일·확인 필요
- 규제 기간·대상: #19(loanrules `regulations[]`) 확정 뒤 `validity` 채우기 → 판정 보류 해제 조건 CT 결정.
- 관할 법원 근거가 위키(tier 2) → 대법원 관할 표 대조(ChatGPT 05 범위, 중복 금지).
- 정비구역 연결은 시군구 속성(sgg) 기준. 공간 교차(WGS84 변환) 뒤 `match_method: spatial`로 바꿀 예정.
- R-ONE 키·전세 표 ID·실제 응답·이용조건(ChatGPT 02). 그 전까지 공식 경로는 테스트 자료로만.
- CSS·화면 배치는 UX 기준(390px 첫 화면) 받은 뒤. 지금 모듈은 클래스 이름(`rgc-*`)만 정해 둠.
