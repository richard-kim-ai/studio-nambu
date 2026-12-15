// LED 3D 시뮬 견적 — 데스크톱 앱 (Electron)
// 웹과 같은 화면(app/)을 app://sim/ 주소로 열고, three.js는 앱에 넣어 둔 것을 써서 인터넷 없이도 3D가 열린다.
const { app, BrowserWindow, Menu, protocol, net, shell, session } = require('electron');
const path = require('path');
const { pathToFileURL } = require('url');

const SMOKE = process.env.SIM_SMOKE; // 자동 점검용: 화면을 열어 합계를 읽고 캡처한 뒤 종료
const packaged = app.isPackaged;
const APP_DIR = packaged ? path.join(process.resourcesPath, 'app') : path.join(__dirname, '..', 'app');
const THREE_DIR = packaged ? path.join(process.resourcesPath, 'vendor', 'three') : path.join(__dirname, 'node_modules', 'three');
const ORIGIN = 'app://sim/';
const CDN = 'https://cdn.jsdelivr.net/npm/three@0.160.0/';

protocol.registerSchemesAsPrivileged([{ scheme: 'app', privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true } }]);
// 화면 없는 점검 환경용 소프트웨어 렌더링 (macOS는 기본 렌더러를 쓴다)
if (SMOKE && process.platform !== 'darwin') { app.commandLine.appendSwitch('use-angle', 'swiftshader'); app.commandLine.appendSwitch('enable-unsafe-swiftshader'); }

// app://sim/<경로> → app/ 폴더, app://sim/vendor/three/<경로> → three.js 폴더. 폴더 밖으로는 나가지 못한다.
function resolveFile(url) {
  const u = new URL(url);
  if (u.host !== 'sim') return null;
  let p = decodeURIComponent(u.pathname);
  const V = '/vendor/three/';
  const [root, rel] = p.startsWith(V) ? [THREE_DIR, p.slice(V.length)] : [APP_DIR, p.replace(/^\/+/, '') || 'home.html'];
  const file = path.resolve(root, rel);
  return file === root || file.startsWith(root + path.sep) ? file : null;
}

function createWindow() {
  const win = new BrowserWindow({
    width: 1440, height: 900, minWidth: 960, minHeight: 600, backgroundColor: '#0a0c0f', show: !SMOKE,
    webPreferences: { contextIsolation: true, nodeIntegration: false, sandbox: true },
  });
  // 앱 화면 밖으로는 이동하지 않는다. 바깥 링크는 기본 브라우저로 연다.
  win.webContents.on('will-navigate', (e, url) => { if (!url.startsWith(ORIGIN)) { e.preventDefault(); if (/^https:/.test(url)) shell.openExternal(url); } });
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:/.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.loadURL(ORIGIN + 'home.html');
  return win;
}

function buildMenu() {
  const go = page => () => { const w = BrowserWindow.getFocusedWindow() || BrowserWindow.getAllWindows()[0]; if (w) w.loadURL(ORIGIN + page); };
  const mac = process.platform === 'darwin';
  Menu.setApplicationMenu(Menu.buildFromTemplate([
    ...(mac ? [{ role: 'appMenu' }] : []),
    { label: '파일', submenu: [
      { label: '현장 목록', accelerator: 'CmdOrCtrl+L', click: go('home.html') },
      { label: '새 현장 만들기', accelerator: 'CmdOrCtrl+N', click: go('new.html') },
      { type: 'separator' },
      mac ? { role: 'close', label: '창 닫기' } : { role: 'quit', label: '끝내기' },
    ] },
    { label: '편집', submenu: [{ role: 'undo', label: '실행 취소' }, { role: 'redo', label: '다시 실행' }, { type: 'separator' }, { role: 'cut', label: '잘라내기' }, { role: 'copy', label: '복사' }, { role: 'paste', label: '붙여넣기' }, { role: 'selectAll', label: '모두 선택' }] },
    { label: '보기', submenu: [{ role: 'reload', label: '새로 고침' }, { role: 'togglefullscreen', label: '전체 화면' }, { type: 'separator' }, { role: 'zoomIn', label: '확대' }, { role: 'zoomOut', label: '축소' }, { role: 'resetZoom', label: '원래 크기' }] },
  ]));
}

app.whenReady().then(async () => {
  protocol.handle('app', req => { const f = resolveFile(req.url); return f ? net.fetch(pathToFileURL(f).toString()) : new Response('not found', { status: 404 }); });
  // 화면이 CDN에서 찾는 three.js를 앱 안의 사본으로 돌린다 (오프라인 동작)
  session.defaultSession.webRequest.onBeforeRequest({ urls: [CDN + '*'] }, (d, cb) => cb({ redirectURL: ORIGIN + 'vendor/three/' + d.url.slice(CDN.length) }));
  buildMenu();
  const win = createWindow();
  if (SMOKE) {
    const fs = require('fs');
    try {
      const wait = ms => new Promise(r => setTimeout(r, ms));
      await new Promise(r => win.webContents.once('did-finish-load', r)); await wait(1500);
      const home = await win.webContents.executeJavaScript(`[...document.querySelectorAll('#samples .t')].map(e=>e.textContent)`);
      await win.loadURL(ORIGIN + 'index.html?spec=seocho'); await wait(8000);
      const r = await win.webContents.executeJavaScript(`({total:document.querySelector('#ptotal').textContent,title:document.title,load:(document.querySelector('#load')||{}).textContent||'',canvas:!!document.querySelector('#view canvas')})`);
      win.showInactive(); await wait(1500);
      fs.writeFileSync(SMOKE, (await win.webContents.capturePage()).toPNG());
      // 직접 만든 현장 열기(?local=): 예시 사양을 내 현장으로 저장해 열어 보고, 끝나면 지운다
      await win.webContents.executeJavaScript(`fetch('specs/seocho.json').then(r=>r.text()).then(t=>localStorage.setItem('sim-spec:smoke-local',t))`);
      await win.loadURL(ORIGIN + 'index.html?local=smoke-local'); await wait(8000);
      const local = await win.webContents.executeJavaScript(`(()=>{const o={total:document.querySelector('#ptotal').textContent,load:(document.querySelector('#load')||{}).textContent||'',edit:!document.querySelector('#editLink').hidden};localStorage.removeItem('sim-spec:smoke-local');return o})()`);
      console.log('SMOKE ' + JSON.stringify({ home, ...r, local, packaged }));
    } catch (e) { console.log('SMOKE-ERROR ' + (e && e.stack || e)); process.exitCode = 1; }
    app.quit();
  }
});
app.on('window-all-closed', () => { if (process.platform !== 'darwin' || SMOKE) app.quit(); });
app.on('activate', () => { if (!BrowserWindow.getAllWindows().length) createWindow(); });
