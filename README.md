# 어디쯤 (카카오맵 버전)

각자 갈 수 있는 곳을 칠하면, 가장 많이 겹치는 곳을 보여주는 약속 장소 조율 앱입니다.

열어보기: https://jinyoun1.github.io/eodijjeum/

> 시험 중인 버전입니다. 친구 4명의 응답은 예시이고, 내가 칠한 내용은 이 브라우저에만 저장됩니다.

## 내 컴퓨터에서 실행하기

1. **카카오 앱 만들기**: https://developers.kakao.com 에 로그인해 앱을 하나 만듭니다.
2. **카카오맵 켜기**: 앱 설정에서 카카오맵 사용 설정을 켭니다.
3. **도메인 등록**: [앱] > [플랫폼 키]에서 JavaScript 키를 열고, JavaScript SDK 도메인에 `http://localhost:5173` 을 추가합니다.
4. **키 넣기**: 같은 화면의 JavaScript 키를 복사해 `config.js`의 따옴표 안에 넣습니다.
5. **실행**: 이 폴더에서 아래 명령을 실행하고 http://localhost:5173 을 엽니다.

```
npx serve -l 5173
```

Node.js가 없다면 `python -m http.server 5173` 도 됩니다. `index.html`을 더블클릭해서 열면 동작하지 않습니다.

메뉴 이름은 카카오 쪽에서 바뀔 수 있습니다.

## 지도가 안 나올 때

- 주소가 등록한 도메인과 글자까지 같은지 확인합니다. `localhost`와 `127.0.0.1`은 서로 다른 주소입니다.
- REST API 키가 아니라 **JavaScript 키**인지 확인합니다.
- 카카오맵 사용 설정이 켜져 있는지 확인합니다.

## 키 관리

JavaScript 키는 웹 페이지에 그대로 드러나는 키라서, 등록한 도메인에서만 쓰이도록 제한하는 것이 보호 수단입니다. 도메인 목록에는 실제로 쓰는 주소만 두세요 (`http://localhost:5173`, `https://jinyoun1.github.io`). REST API 키와 어드민 키는 이 폴더에 넣지 마세요.

## 파일

| 파일 | 내용 |
|---|---|
| `SPEC.md` | 정해진 것, 만들지 않기로 한 것, 다음 할 일 |
| `app.js` | 앱 전체 동작 |
| `style.css`, `index.html` | 화면 |
| `config.js` | 카카오 JavaScript 키 |
| `data/spots.json` | 역과 동네의 이름·위치·칸 (© OpenStreetMap 기여자, ODbL), 구간·환승 시간 (1~9호선: 서울 열린데이터광장 시간표, 그 외와 환승: https://github.com/vuski/seoulsubway), 서울과 동네 경계 (통계청), 동네 중심 (소상공인시장진흥공단 상가 정보로 계산) |

## 고친 뒤에

`app.js`, `style.css`, `config.js`를 바꾸면 `index.html`에 있는 `?v=` 숫자를 하나 올립니다. 그래야 브라우저가 예전 파일 대신 새 파일을 받습니다.

## 서버 (친구 응답 합치기, 이동 시간)

`server/`는 Cloudflare Workers와 D1(무료)로 도는 작은 서버입니다. `api.js`의 주소가 비어 있으면 앱은 예시 친구들이 나오는 미리보기로 동작합니다.

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/jinyoun1/eodijjeum/tree/main/server)

1. 위 버튼을 누르고 Cloudflare와 GitHub에 로그인합니다. 이름과 DB는 그대로 둡니다.
2. `KAKAO_REST_KEY`에 카카오디벨로퍼스의 **REST API 키**를 넣습니다. 나중에 넣으려면 그대로 두세요.
3. 배포가 끝나면 나오는 `https://....workers.dev` 주소를 `api.js`에 적습니다.

REST API 키는 Cloudflare에만 넣습니다. 이 저장소, `config.js`, 채팅에는 절대 적지 마세요.

내 컴퓨터에서 돌려보기: `server` 폴더에서 `npm install` 뒤 `npm run dev`.
