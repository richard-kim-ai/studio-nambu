# 서버 (Cloudflare Workers + D1)

업체 로그인, 고객 공유 링크, 고객용 뷰어를 맡습니다. 웹 앱(`../app`)도 정적 파일로 함께 제공합니다.

## 하는 일

| 주소 | 설명 |
| --- | --- |
| `POST /api/auth/request` `{email}` | 메일로 1회용 로그인 링크를 보냅니다(15분, 한 번만 사용, 한 시간에 5번까지) |
| `GET /api/auth/verify?token=` | 링크를 열면 로그인됩니다. 브라우저는 시작 화면으로 돌아가고, `Accept: application/json`이면 세션을 JSON으로 받습니다(세션 30일) |
| `POST /api/auth/request` `{email, app:true}` + `POST /api/auth/poll` `{poll}` | 데스크톱 앱 로그인. 요청 응답의 `poll` 값으로 결과를 물어봅니다. 메일 링크를 브라우저에서 열면 확인만 되고, 세션은 `poll` 값을 가진 앱이 한 번만 받아 갑니다(확인 뒤 10분 안). 기다리는 동안은 202 |
| `GET /api/me`, `POST /api/auth/logout` | 내 계정, 로그아웃 |
| `POST /api/shares` `{spec, hide_prices?}` | 현장 사양으로 고객 링크를 만듭니다. 기본 7일, 금액은 기본 숨김 |
| `GET /api/shares` | 내 링크 목록(상태, 만료일, 조회 수) |
| `DELETE /api/shares/<id>` | 링크 닫기(본인 것만) |
| `POST /api/shares/<id>/extend` | 기간 연장. 한 번에 `SHARE_DAYS`일, 링크마다 `MAX_EXTENDS`(3)번, `EXTEND_PLANS`에 든 요금제만(베타 기간에는 `beta` 포함, 판매 때 `paid`만 남기면 유료 전용). 기간이 지난 링크는 지금부터 다시 열립니다 |
| `GET /api/shares/<id>` | 고객 조회. 로그인 없이 열리고, 닫혔거나 기간이 지나면 410 |
| `GET /v/<id>` | 고객에게 보내는 주소. 뷰어(`/index.html?share=<id>`)로 이동 |

- 로그인 토큰과 세션은 원문을 저장하지 않고 SHA-256 해시만 저장합니다.
- 금액을 숨긴 링크는 서버가 단가와 금액을 지운 사양만 내려보냅니다. 원본 파일 이름(`source`)은 항상 뺍니다.
- 링크 id는 128비트 난수입니다. 뷰어 주소는 검색 엔진 제외(`X-Robots-Tag: noindex`)와 `Referrer-Policy: no-referrer`를 붙입니다.
- 다른 출처 요청은 `ALLOWED_ORIGINS`(기본 `app://sim`, 데스크톱 앱)에만 허용합니다.
- 매일 03:00(한국 시간) 예약 실행으로 지난 로그인 기록과 세션, 닫히거나 기간이 지난 지 `KEEP_DAYS`(30)일이 넘은 링크를 현장 사양과 함께 지웁니다.

## 로컬에서 실행

```
cd server
npm install
cp .dev.vars.example .dev.vars     # DEV_LOGIN_LINKS=1: 메일 대신 로그인 링크를 화면에 보여 줌
npm run dev                        # http://localhost:8787
npm test                           # 로컬 D1에 대고 API 검사 8건
```

## 배포 (Cloudflare 계정이 필요합니다)

1. `npx wrangler login`
2. `npx wrangler d1 create led-sim` 결과의 `database_id`를 `wrangler.jsonc`에 넣습니다.
3. `npx wrangler d1 execute led-sim --remote --file=schema.sql`
4. 메일 발송: `npx wrangler secret put RESEND_API_KEY`, `wrangler.jsonc`의 `MAIL_FROM`에 보내는 주소를 적습니다. 설정 전에는 로그인 요청이 503으로 거절됩니다.
5. `npm run deploy`

운영에서는 `DEV_LOGIN_LINKS`를 절대 켜지 않습니다. 켜면 누구나 남의 메일로 로그인할 수 있습니다.

## 아직 없는 것

- 메일 발송은 Resend API 형식으로 작성했지만 실제 키로 보내 보지 않았습니다.
- 구독·결제, 링크 기간 연장(유료), AI 판독 대행
