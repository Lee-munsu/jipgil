# 전국 정비사업 데이터 파이프라인
운영 main과 분리된 초기 개발 단계입니다.

## 입력
공식 지자체 자료에서 확인한 주소만 사용합니다. CSV 필수 열:
project_id,address,address_source
선택 열: latitude,longitude,coordinate_source
project_id는 기존 사업의 안정적인 ID를 유지합니다.

## 실행
Python 3.10 이상, 외부 패키지 불필요.
환경변수 KAKAO_REST_API_KEY를 설정한 뒤:
python scripts/jipgil_geocode.py input.csv review.csv

출력은 검토용입니다. 카카오 이용약관상 저장 및 공개 허용 범위를 확인하기 전에는 결과를 공개 저장소에 커밋하거나 배포하지 않습니다.
공식 주소가 없는 행, 검색 결과가 여러 개인 행은 검토 대상으로 남깁니다.
기존 좌표는 변경하지 않습니다. 전국 원본에는 상세 주소가 없어 별도 수집이 필요합니다.
자동 수집 및 운영 배포는 아직 활성화하지 않습니다.
