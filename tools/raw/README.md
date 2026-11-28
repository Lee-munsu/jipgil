# 구역 지도 원본 자료

구역 지도(data/zones/)를 다시 만들 때 쓰는 원본이에요. 새 자료가 나오면 같은 이름 규칙으로 바꿔 넣고 다시 실행하세요.

| 파일 | 내용 | 출처 | 갱신 |
|---|---|---|---|
| shp/LSMD_CONT_UD602_<시도코드>_202611.zip | 정비구역 실제 경계(시도별) | 국토교통부 연속주제도 도시및주거환경정비 정비구역 (data.go.kr 15146864) | 수시 |
| molit_national_20260518.csv | 전국 정비구역 단계 (UTF-8로 변환) | 국토교통부 전국 도시정비사업 통합 데이터 (data.go.kr 15160169) | 연 1회 |
| seoul_status_202606.xlsx | 서울 정비구역 단계 | 서울시 정비사업 추진현황 (data.seoul.go.kr OA-22856) | 분기 |
| anyang_status_20250430.csv | 안양시 정비구역 단계·위도·경도 (UTF-8로 변환) | 경기도 안양시 정비사업 현황 (data.go.kr 15150142) | 수시 |

다시 만들기:

```
git clone --depth 1 https://github.com/southkorea/southkorea-maps /tmp/skmaps
mkdir -p /tmp/shp && for z in tools/raw/shp/*.zip; do unzip -o -q -O cp949 "$z" -d /tmp/shp; done
python3 tools/zones_build.py --geo /tmp/skmaps/kostat/2013/json --shp /tmp/shp/*.shp \
  --csv tools/raw/molit_national_20260518.csv --xlsx tools/raw/seoul_status_202606.xlsx \
  --points tools/raw/anyang_status_20250430.csv
```

위도·경도가 있는 다른 시군 목록도 `--points`에 이어서 넣으면 돼요(열 이름 자동 인식, 파일 이름에 날짜 8자리를 넣으면 기준일로 표시). 준공·이전고시된 곳은 자동으로 빠져요.
