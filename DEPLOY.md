# 집길 배포 안내

집길을 인터넷에 올리고, 국토교통부 실거래가로 구·시별 평형·연식 매매·전월세 평균을 보여주는 방법이에요.
계정 3개(공공데이터포털, GitHub, Cloudflare)가 필요하고 모두 무료예요.

## 구조

```
index.html          화면
data/*.json         정책·시세·용어 데이터 (3일마다 업데이트)
data/config.json    실거래가 서버 주소 (apiBase)
worker/             실거래가 서버 (Cloudflare Worker)
  src/index.js      API 호출 → 평형·연식별 평균 계산
  wrangler.toml     서버 설정
  test.mjs          로컬 테스트 (node worker/test.mjs)
```

- 사이트(정적 페이지): Cloudflare Pages 또는 GitHub Pages
- 서버(Worker): 브라우저가 공공데이터포털을 직접 부를 수 없고(인증키 노출·CORS 문제), 그래서 중간에 작은 서버를 둬요. 같은 지역은 12시간 동안 캐시해요.

## 1. 공공데이터포털 인증키 받기

1. data.go.kr에 가입하고 로그인해요.
2. "국토교통부_아파트 매매 실거래가 자료"를 검색해 **활용신청**을 해요. (실거래가 "상세 자료"가 아니라 기본 자료면 충분해요.)
   - 전·월세 평균도 보려면 **"국토교통부_아파트 전월세 실거래가 자료"**도 같은 방법으로 활용신청해요. 인증키는 같은 키를 그대로 써요.
3. 마이페이지 → 데이터활용 → 인증키에서 **일반 인증키(Decoding)**를 복사해요.
4. 승인 직후에는 키가 바로 작동하지 않을 수 있어요. 오류가 나면 조금 기다렸다가 다시 시도해요.

> 인증키는 비밀번호처럼 다뤄요. GitHub나 코드에 그대로 올리지 마세요.

## 2. GitHub에 올리기

1. github.com에서 새 저장소(예: `jipgil`)를 만들어요.
2. "Add file → Upload files"로 이 폴더의 파일을 모두 올려요. (`index.html`, `data/`, `worker/`, `DEPLOY.md`)

## 3. 실거래가 서버(Worker) 만들기

1. cloudflare.com에 가입하고 **Workers & Pages → Create → Worker**를 눌러요.
2. 이름을 `jipgil-api`로 정하고 만든 뒤, **Edit code**에서 `worker/src/index.js` 내용을 통째로 붙여넣고 **Deploy**해요.
3. Worker의 **Settings → Variables and Secrets**에서 **Secret**으로 추가해요.
   - 이름: `DATA_GO_KR_KEY`
   - 값: 1단계에서 복사한 인증키
4. 주소(예: `https://jipgil-api.아이디.workers.dev`)를 복사해요.
5. 브라우저에서 `주소/stats?lawd=11440&months=3`를 열어 JSON이 나오면 성공이에요. (11440 = 서울 마포구)
6. 전월세는 `주소/rent?lawd=11440&months=3`로 확인해요.

## 4. 사이트에 서버 주소 연결

GitHub에서 `data/config.json`을 열어 연필 아이콘으로 수정해요.

```json
{"apiBase":"https://jipgil-api.아이디.workers.dev"}
```

## 5. 사이트 배포 (Cloudflare Pages 추천)

1. Cloudflare **Workers & Pages → Create → Pages → Connect to Git**에서 저장소를 골라요.
2. 빌드 설정은 비워 둬요. (Framework: None, Build command 없음, Output directory `/`)
3. 배포가 끝나면 `https://jipgil.pages.dev` 같은 주소가 생겨요.
4. 보안을 위해 Worker 설정의 `ALLOW_ORIGIN`을 이 주소로 바꿔요.

GitHub에 파일을 고쳐 올리면(커밋) 사이트가 자동으로 다시 배포돼요.

## 아직 채워야 하는 지역코드

`data/regions.json`에서 `code`가 `null`인 곳은 2026년 행정구역 개편으로 새 5자리 시군구 코드를 아직 확인하지 못했어요.
행정표준코드관리시스템(code.go.kr)의 법정동코드 앞 5자리로 채우면 그 지역도 실거래가 표가 나와요.

- 경기: 부천시 원미·소사·오정구, 화성시 만세·효행·병점·동탄구
- 인천: 제물포구, 영종구, 서해구, 검단구
- 광주(전남광주통합특별시): 동·서·남·북·광산구

## 데이터 사용 시 주의

- 실거래가는 계약 후 30일 안에 신고돼서 최근 달은 거래 수가 적게 잡혀요.
- 평균은 거래된 집들의 평균이라 단지별 시세와 달라요.
- 실거래가 공개시스템(rt.molit.go.kr) 화면을 자동으로 긁어오는 건 이용약관 위반이에요. 반드시 공공데이터포털 API를 써요.
