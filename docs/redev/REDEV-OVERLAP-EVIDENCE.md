# 전체 구역 중첩 근거 규격 (REDEV-DEV-005 · CT-094)

역할: **MAP = 사실 증거 제공, REDEV = 법 해석**(REDEV-008 제안). REDEV는 공간 연산을 하지 않고 MAP이 준 요약을 `overlapVerdict(ev, 기준일)`로 읽어요. 실제 데이터 적용은 CT 승인 전 금지.

## 증거 요약 (`project.overlap.overheated`)
```
{ relation: 'positive-overlap'|'no-overlap'|'boundary-touch'|'within-tolerance'|'point-only'|'missing',
  overlapAreaM2, toleranceM2,
  rights: { status: 'confirmed' },                               // 데이터 이용권
  zone: { official, complete, versionFrom, versionUntil|null, crs },       // 정비구역 경계·버전
  regulation: { official, listComplete, noticeId|url, effectiveFrom, effectiveUntil|null,
                basis: 'polygon'|'admin-district', adminBoundaryAsOf, crs } }
```
## 판정
| 결과 | 조건 |
|---|---|
| `true` (후보 증거만, 확정 아님) | positive-overlap · 면적 > 오차 · 아래 공통 조건 충족 |
| `false` | no-overlap · 구역 경계 `complete` · 규제 목록 `listComplete` · 공통 조건 충족 — **셋 다 있어야 해요** |
| `null` | 그 밖 전부: 접촉·오차 이내·point-only·누락·이용권/출처 미확인·버전 기간 밖·CRS 없음 등 |

공통 조건: 공식 자료, 규제 고시 ID/URL, CRS 명시, 기준일이 구역 버전과 규제 버전 유효기간 안(`null`=열린 기간을 직접 표기), 행정구역 기준 규제는 같은 시점 이후 행정경계(`adminBoundaryAsOf` ≥ 규제 시행일. 구역 지도의 2013 경계는 부적합).

## 해석 범위 (REDEV)
- 중첩 `true`를 투기과열 후보로 쓰는 건 **재개발·단일 조합**뿐(22-0018). 재건축·복수 조합 확대는 `project-overlap-scope-unconfirmed` 보류.
- 통합 분양공고 여부는 별도(`jointResaleNotice`), 미확인이면 `joint-resale-unconfirmed`.

## 제가 정한 값 (CT 확인 필요)
오차(`toleranceM2`)는 MAP이 필수로 제공(기본값 없음), 면적 비교는 `>`(경계 같음은 보류), 면적 단위 ㎡.
