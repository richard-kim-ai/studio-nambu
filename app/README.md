# 3D 시뮬 견적 프로그램 — 엔진 (0단계)

장면 스펙(JSON) 하나로 3D 시뮬레이션과 견적 패널을 만드는 엔진입니다. 손으로 만든 `seocho/` 페이지의 치수·수량·금액 상수를 스펙 입력으로 바꾼 것입니다.

- 열기: `app/?spec=seocho` (`app/specs/<이름>.json`을 읽음). 로컬에서는 `python3 -m http.server` 후 `http://localhost:8000/app/?spec=seocho`
- 검사: `node --test app/test/spec.test.mjs`

## 파일

| 파일 | 역할 |
| --- | --- |
| `spec.js` | 스펙 검증(`validate`)과 계산(`derive`): 3D 치수, 면별 캐비닛 수, 견적 행·합계·부가세, 배치 기준 문구. DOM·three.js 의존이 없어 Node와 브라우저에서 같이 씀 |
| `specs/seocho.json` | 서초 스튜디오 장면 스펙 (도면 6종 + 서초스튜디오 LED 견적서 2026-12-14) |
| `index.html` | 스펙을 읽어 그리는 3D 뷰어 + 견적 패널 |
| `test/spec.test.mjs` | 서초 기준 검증: 298개, 284,027,850원, 도면 치수 |

## 장면 스펙 v0

- `room`: 스튜디오 폭·층고·오픈면 앞 깊이(mm). 도면에 없으면 `"source": "assumed"`.
- `led[]`: LED 면. `kind`는 `wall`(`wall`: `back`·`left`·`right`), `ceiling_strips`, `floor`. 면마다 `cabinet_mm`, `cols`, `rows`. 뒤벽은 `corner: {"type": "cabinet_45", "cols": 1}`로 양 끝 45° 코너 캐비닛을 둘 수 있음.
- `quote[]`: 견적 행. `maps_to`가 LED 면 id면 수량은 그 면의 캐비닛 수로 계산되고(수량 × `unit_price`), 아니면 `qty`를 직접 적음. `unit_price: null`은 금액 미정.
- `vat`: `included` 또는 `excluded`.

## 아직 안 된 것 (다음 작업)

- 조명·카메라·송출 장비는 공간 크기에 맞춰 자리를 옮깁니다(볼륨 안쪽 좌표는 비율로, 측면 파이프·로비 장비는 벽에서의 거리 유지). 다만 장비 수량은 아직 고정(무빙 헤드 18대 등)이라, 스펙의 `fixtures` 수량과 장비 사전으로 바꾸는 일이 남았습니다. 폭 6m 이하의 작은 공간에서는 로비 장비가 서로 가깝게 놓입니다.
- 남부 스튜디오(곡면 플렉시블 코너, 벤치) 재현과 `room.outline` 윤곽선 표현(L자·원형).
- 입력 추출기(`tools/`)를 스펙 출력으로 연결, 확인·수정 화면.
- three.js는 아직 CDN에서 불러옵니다. 데스크톱 앱 단계에서 번들에 포함합니다.
