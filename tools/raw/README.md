# 구역 지도 원본 자료

구역 지도(data/zones/)를 다시 만들 때 쓰는 원본이에요. 새 자료가 나오면 같은 이름 규칙으로 바꿔 넣고 다시 실행하세요.

| 파일 | 내용 | 출처 | 갱신 |
|---|---|---|---|
| shp/LSMD_CONT_UD602_<시도코드>_202611.zip | 정비구역 실제 경계(시도별) | 국토교통부 연속주제도 도시및주거환경정비 정비구역 (data.go.kr 15146864) | 수시 |
| molit_national_20260518.csv | 전국 정비구역 단계 (UTF-8로 변환) | 국토교통부 전국 도시정비사업 통합 데이터 (data.go.kr 15160169) | 연 1회 |
| seoul_status_202606.xlsx | 서울 정비구역 단계 | 서울시 정비사업 추진현황 (data.seoul.go.kr OA-22856) | 분기 |
| anyang_status_20250430.csv | 안양시 정비구역 단계·위도·경도 (UTF-8로 변환) | 경기도 안양시 정비사업 현황 (data.go.kr 15150142) | 수시 |
| gyeonggi_status_20250930.csv | 경기도 24개 시 정비사업 현황 534곳 (주소·면적, 좌표 없음. 기준일은 파일 내 최신 일자로 추정) | 경기도 | 수시 |
| bucheon_status_20260630.xlsx | 부천시 재개발·재건축 추진현황 (주소·면적) | 부천시 | 수시 |
| namyangju_status_20250930.csv | 남양주시 정비사업 현황 | 남양주시 | 수시 |
| icheon_status_20250919.csv | 이천시 정비사업 현황 | 이천시 | 수시 |
| goyang_{a,b,c}_status_20250908.csv | 고양시 단계 목록(이름·단계만) | 고양시 | 수시 |

다시 만들기:

```
git clone --depth 1 https://github.com/southkorea/southkorea-maps /tmp/skmaps
mkdir -p /tmp/shp && for z in tools/raw/shp/*.zip; do unzip -o -q -O cp949 "$z" -d /tmp/shp; done
python3 tools/zones_build.py --geo /tmp/skmaps/kostat/2013/json --shp /tmp/shp/*.shp \
  --csv tools/raw/molit_national_20260518.csv --xlsx tools/raw/seoul_status_202606.xlsx \
  --points tools/raw/anyang_status_20250430.csv \
  --addr tools/raw/gyeonggi_status_20250930.csv tools/raw/bucheon_status_20260630.xlsx tools/raw/namyangju_status_20250930.csv \
  tools/raw/icheon_status_20250919.csv tools/raw/goyang_a_status_20250908.csv tools/raw/goyang_b_status_20250908.csv tools/raw/goyang_c_status_20250908.csv
```

`--addr`은 좌표 없이 주소·면적만 있는 목록용이에요. 이름이 맞으면 바로 연결하고, 이름 없는 경계는 면적(±6%, 주소의 동이 맞으면 ±10%)으로 연결하고(헷갈리면 건너뜀), 경계가 없으면 주소의 동 위치에 점으로 찍어요(한 동에 5곳 이상 몰리면 주소를 믿기 어려워 뺌).

위도·경도가 있는 다른 시군 목록도 `--points`에 이어서 넣으면 돼요(열 이름 자동 인식, 파일 이름에 날짜 8자리를 넣으면 기준일로 표시). 준공·이전고시된 곳은 자동으로 빠져요.
