# 3D 시뮬 견적 프로그램 — 엔진 (0단계)

장면 스펙(JSON) 하나로 3D 시뮬레이션과 견적 패널을 만드는 엔진입니다. 손으로 만든 `seocho/` 페이지의 치수·수량·금액 상수를 스펙 입력으로 바꾼 것입니다.

- 시작: `app/home.html` (현장 목록). 3D 화면은 `app/?spec=seocho`, `app/?spec=nambu`처럼 직접 열 수도 있습니다(`app/specs/<이름>.json`을 읽음). 로컬에서는 `python3 -m http.server` 후 `http://localhost:8000/app/home.html`
- 새 현장: `app/new.html`에서 견적 엑셀을 넣고 확인하면 3D가 열립니다. 3단계에서 도면(DXF)을 넣으면 열·단, 천장 띠 간격, 45° 코너 여부를 도면에서 채웁니다. 벡터 PDF 도면은 `python3 tools/pdf_to_dxf.py 도면.pdf`로 DXF로 바꿔 넣습니다(PDF 직접 읽기와 이미지·DWG 판독은 이후 작업). 4단계에서 공간 폭·천장 높이·앞뒤 여유를 적을 수 있고, 비우면 가정값을 씁니다. 공간이 LED 볼륨보다 작으면 경고합니다. 천장 설치 높이는 아직 가정값입니다.
- 검사: `node --test app/test/spec.test.mjs`

## 파일

| 파일 | 역할 |
| --- | --- |
| `spec.js` | 스펙 검증(`validate`)과 계산(`derive`): 3D 치수, 면별 캐비닛 수, 견적 행·합계·부가세, 배치 기준 문구. DOM·three.js 의존이 없어 Node와 브라우저에서 같이 씀 |
| `catalog.js` | 장비 사전: 장비별 이름·단위·기본 수량과, 수량만으로 자리를 정하는 자동 배치 규칙(`autoPlace`) |
| `quote-import.js` | 견적서 읽기: `.xlsx`(외부 라이브러리 없이 직접 읽음)·붙여넣기·CSV → 품목, LED 면, 캐비닛 규격, 부가세 표기 인식(`extractQuote`), 수량에서 열×단 추정(`suggestGrid`), 스펙 초안 생성(`buildSpec`) |
| `plan-import.js` | 도면 읽기: DXF(LINE·LWPOLYLINE·POLYLINE·INSERT)에서 캐비닛 격자 찾기(`findGrids`, 선으로만 그린 칸과 띠 반복 포함), 견적 품목과 맞추기(`matchFaces`: 회전된 도면, 45° 코너, 좌·우 한 쌍, 천장 띠 간격) |
| `home.html` | 시작 화면: 새 현장 만들기, 내 현장 목록(3D 열기·사양 파일 내보내기·삭제), 사양 파일 열기, 예시 현장(서초·남부·곡면 벽 가상 현장) |
| `new.html` | 새 현장 만들기(확인·수정 화면): 견적서 넣기 → 품목 확인 → LED 치수 확인 → 3D 열기 또는 사양 파일 저장. 스펙은 브라우저 저장소에 두고 `index.html?local=<이름>`으로 엽니다 |
| `edit.html` | 현장 수정(`edit.html?local=<이름>`): 제목·부가세, 공간 크기, LED 면의 열·단, 견적 행(추가·삭제), 조명·특수효과 장비 수량과 단가, 카메라 대수(0~8)와 송출 장비 유무를 고치고 저장. 아래 막대에 합계와 오류를 바로 보여 줍니다 |
| `index.html?share=<id>` | 고객 공유 링크 보기(서버 필요, `../server`). 읽기 전용이며 금액을 숨긴 링크는 금액 칸과 합계가 보이지 않습니다. 시작 화면의 "고객 공유 링크"는 서버 주소로 열었을 때만 나타납니다 |
| `specs/seocho.json` | 서초 스튜디오 장면 스펙 (도면 6종 + 서초스튜디오 LED 견적서 2026-12-14) |
| `specs/nambu.json` | 스튜디오 남부 장면 스펙 (손으로 만든 남부 시뮬레이터의 치수·금액) |
| `index.html` | 스펙을 읽어 그리는 3D 뷰어 + 견적 패널 |
| `test/spec.test.mjs` | 서초(298개, 284,027,850원, 도면 치수)와 남부(직선부·곡면 치수, 162,862,000원) 검증 |

## 장면 스펙 v0

- `room`: 스튜디오 폭·층고·오픈면 앞 깊이·볼륨 뒤 여유(mm). 도면에 없으면 `"source": "assumed"`.
- `led[]`: LED 면. 벽은 두 형식 중 하나로 적습니다.
  - 캐비닛 수 형식: `kind: "wall"` 3개(`wall`: `back`·`left`·`right`)에 `cabinet_mm`, `cols`, `rows`. 뒤벽은 `corner: {"type": "cabinet_45", "cols": 1}`로 양 끝 45° 코너 캐비닛을 둘 수 있음 (서초).
  - 벽 구성: 뒤벽(`wall: "back"`)은 필수, 측면(`left`·`right`)은 선택입니다. 둘 다 있으면 ㄷ자, 한쪽만 있으면 ㄱ자, 없으면 일자. 45° 코너는 ㄷ자에서만 씁니다. 일자는 장비 배치 기준 깊이를 바닥 LED 깊이(없으면 3m)로 둡니다.
  - 크기 형식: `kind: "wall_run"` 1개에 `volume_mm`(볼륨 폭·깊이), `height_mm`, `bottom_mm`(바닥에서 띄운 높이), `seam_mm`(이음 간격). `corner: {"type": "flex_arc", "radius_mm": …, "id": "flex"}`로 곡면 코너 (남부).
  - 곡면(원형) 형식: `kind: "wall_arc"` 1개에 `cabinet_mm`, `cols`, `rows`, `radius_mm`(반지름). 원호를 따라 캐비닛을 세우며 전개 길이(`cols` × 캐비닛 폭)가 반원(π × 반지름)을 넘을 수 없습니다. 측면벽·코너와 함께 쓰지 않고, 바닥·천장은 직사각형 그대로입니다. 예: `specs/round.json`(가상 현장). 수정 화면에서 일자 구성의 전면을 곡면으로 바꿀 수 있습니다
  - 천장: `ceiling_strips`(캐비닛 띠 반복) 또는 `ceiling_blocks`(`size_mm`, `grid`, `centers_mm`, `height_mm`).
  - 바닥: `cabinet_mm`·`cols`·`rows` 또는 `size_mm`·`seam_mm`. `center_z_mm`이 없으면 오픈면에 맞춤.
- `quote[]`: 견적 행. `maps_to`가 LED 면(또는 코너) id면 그 면의 켜기/끄기와 이어짐. `qty`가 없으면 수량은 그 면의 캐비닛 수로 계산되고(수량 × `unit_price`), `qty`를 적으면 그 값(예: 1식). `unit_price: null`은 금액 미정.
- `fixtures[]`: 조명·특수효과·촬영·송출 장비의 규격 표기와 금액(`key`: `mh`·`par`·`bar`·`cob`·`dome`·`panel`·`haze`·`fog`·`cam`·`tx`). 없으면 "견적 외 제안 옵션"으로 표시. `positions_mm`에 `[x, y, z]`(mm, 볼륨 중심이 원점, 뒤벽 쪽이 −z, y는 바닥에서 높이) 목록을 적으면 그 자리에 그 개수만큼 놓습니다(`mh`·`par`·`bar`·`cob`·`dome`·`panel`(스탠드 위치)·`haze`·`fog`). `par`는 `targets_mm`으로 비추는 곳도 정합니다. 없으면 공통 배치를 씁니다. `qty`(정수)를 적으면 장비 사전의 규칙으로 그 수만큼 자동 배치하고 수량 표기도 따라갑니다(0이면 놓지 않음). `unit_price`를 함께 적으면 금액은 `qty × unit_price`, 아니면 `price`(일식 금액)를 씁니다.
- `room.finish`: `"studio_black"`(기본, 무광 블랙 스튜디오) 또는 `"wood_marble"`(대리석 무대·카펫 로비·목재 벽과 천장).
- `furniture[]`: `{"type": "bench_u", "gap_mm": {"side", "back"}, "corner_mm", "front_inset_mm"}` 벽에서 띄운 U자 벤치.
- `rig`: `truss_z_mm`(트러스 위치), `pipe_x_mm`(측면 파이프 위치), `lobby_shift_mm`(로비 촬영·송출 장비를 앞뒤로 옮기는 거리).
- `views[]`: `{key, label, position_mm, target_mm}` 시점 버튼. 첫 항목이 첫 화면입니다.
- `vat`: `included` 또는 `excluded`.

좌표는 볼륨 중심이 원점입니다(뒤벽 z = -깊이/2, 오픈면 z = +깊이/2).

## 아직 안 된 것 (다음 작업)

- 조명·카메라·송출 장비는 공간 크기에 맞춰 자리를 옮깁니다(볼륨 안쪽 좌표는 비율로, 측면 파이프·로비 장비는 벽에서의 거리 유지). 스펙에 `positions_mm`이 있으면 그 좌표와 개수를 그대로 씁니다. 좌표 없이 `qty`만 적으면 장비 사전(`catalog.js`)의 규칙으로 자동 배치합니다. 촬영·송출 장비(카메라 8대 구성)는 아직 고정이고, LED 바는 1m 간격이라 수량이 많으면 볼륨 폭을 넘을 수 있습니다. 폭 6m 이하의 작은 공간에서는 로비 장비가 서로 가깝게 놓입니다.
- 남부(`?spec=nambu`)는 LED 볼륨(곡면 코너, 벽 하단 950mm, 천장 2블록, 바닥), 견적 20행·합계, 대리석·목재 마감, U자 벤치, 조명·특수효과 장비 위치, 시점 버튼이 기존 남부 시뮬레이터와 같습니다. 아직 다른 점: 로비의 슬라이더 카메라가 원본보다 12cm 뒤에 있고, 현장 사진 비교 패널은 없습니다.
- `room.outline` 윤곽선 표현(L자·원형), 가구(벤치), 공간 마감 종류.
- 입력 추출기(`tools/`)를 스펙 출력으로 연결, 확인·수정 화면.
- three.js는 아직 CDN에서 불러옵니다. 데스크톱 앱 단계에서 번들에 포함합니다.
