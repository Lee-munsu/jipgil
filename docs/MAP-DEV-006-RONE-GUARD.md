# MAP-DEV-006 — R-ONE 수집 방어 (tools/reb_weekly.py)

가짜 응답으로만 시험했어요. 실제 수집·인증키·prices.json 적용은 하지 않았어요.

| 구멍 (MAP-DEV-005 확인) | 지금 동작 |
|---|---|
| 1페이지만 수신, 전체 건수 미확인 | `fetch_all`이 모든 쪽을 받고 `list_total_count`와 비교. 모자라면 partial, 전체 건수를 못 받으면 경고 |
| 키 없는 5행 샘플 통과 | 지역 커버리지(시도 17·서울 25구) 부족이면 `incomplete` + "지역 일부 없음" |
| 주 누락을 주간 변동으로 계산 | 바로 앞주(7일 전)가 있을 때만 계산, 아니면 null + 사유 |
| 미래 주 수용 | 오늘(한국 시간)보다 미래인 주는 제외하고 경고 |
| 이상치 반영 | 주간 변동 절댓값이 3%(`OUTLIER_PCT`)를 넘으면 값을 비우고 경고 |
| 지수·변동률 혼재 시 덮어쓰기 | 같은 주 행을 모두 보관. 지수를 우선 쓰고 공식 변동률과 0.1%p 넘게 다르면 경고. 항목·값이 여럿이면 비움 |
| 오류 코드+일부 행 | `partial` 표시, 결과 `incomplete` |
| `--confirm-week`만 확인 | `apply`는 `--confirm-rone-week`(결과의 R-ONE 주)도 필요. 매매·전세 주가 다르거나 incomplete면 거부(`--allow-incomplete`로만 우회) |

## 가정 (실제 응답으로 확인 전)
- 주 ID 형식: `YYYYWW`(ISO 주 번호)와 `YYYYMMDD` 둘 다 해석. 다른 형식이면 해당 행을 제외하고 incomplete.
- `list_total_count` 위치: 기존 시험 응답 모양(head 안)을 따름.
- 이상치 기준 3%는 임시값. R-ONE 실제 분포 확인 뒤 CT가 조정.
