# 데스크톱 앱 (Electron)

`app/`의 화면(시작 화면, 새 현장 만들기, 3D 시뮬레이션)을 그대로 Windows·macOS 앱으로 엽니다. 화면 코드는 웹과 같고, 이 폴더에는 포장에 필요한 것만 있습니다.

- 화면은 `app://sim/` 주소로 열립니다. `app/` 폴더 밖의 파일은 읽지 못합니다.
- three.js를 앱에 넣어 두고, 화면이 CDN에서 찾는 주소를 앱 안의 사본으로 돌립니다. 인터넷 없이도 3D가 열립니다(글꼴만 기본 글꼴로 바뀜).
- 내 현장과 금액은 앱의 저장소(사용자 데이터 폴더)에 남습니다.
- 메뉴: 파일(현장 목록 Ctrl+L, 새 현장 Ctrl+N), 편집, 보기.

## 실행

```
cd desktop
npm install
npm start
```

## 점검

```
npm run smoke          # 시작 화면과 서초 3D를 열어 합계 284,027,850원 확인. 화면 없는 서버는 xvfb-run -a npm run smoke
```

## 설치 파일 만들기

```
npm run dist           # 지금 쓰는 운영체제용 설치 파일을 dist/에 만듭니다 (Windows: .exe, macOS: .dmg)
```

GitHub의 Actions 탭에서 `desktop-build`를 실행하면 Windows와 macOS 설치 파일을 한 번에 만들어 내려받을 수 있습니다.

아직 코드 서명을 하지 않아서 설치할 때 Windows SmartScreen, macOS Gatekeeper 경고가 뜹니다. 서명과 자동 업데이트는 판매 준비 단계에서 붙입니다.
