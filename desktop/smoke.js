// 자동 점검: 앱을 띄워 시작 화면과 서초 3D를 열고, 합계가 284,027,850원인지 확인한다.
// 같은 사양을 '내 현장'으로 저장해 여는 경로(index.html?local=)도 같은 합계인지 본다.
//   node smoke.js [실행 파일 경로]   (화면이 없는 서버에서는 xvfb-run -a node smoke.js)
const { spawnSync } = require('child_process');
const path = require('path'), os = require('os');
const exe = process.argv[2] || require('electron');
const shot = path.join(os.tmpdir(), 'led-sim-smoke.png');
const args = [...(process.argv[2] ? [] : [__dirname]), ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [])];
const r = spawnSync(exe, args, { env: { ...process.env, SIM_SMOKE: shot }, encoding: 'utf8', timeout: 120000 });
const line = (r.stdout || '').split('\n').find(l => l.startsWith('SMOKE'));
console.log(line || r.stdout + r.stderr);
const r0 = line && line.startsWith('SMOKE {') ? JSON.parse(line.slice(6)) : null;
const ok = r0 && r0.total === '284,027,850원' && r0.local && r0.local.total === '284,027,850원' && r0.local.edit;
// 그래픽 장치가 없는 macOS 빌드 서버에서는 WebGL이 켜지지 않는다. 그때는 앱 실행·시작 화면·스펙 읽기까지만 확인한다.
const limited = !ok && r0 && process.platform === 'darwin' && /WebGL/.test(r0.load) && r0.home.length >= 2 && /서초/.test(r0.title) && r0.local && /WebGL/.test(r0.local.load);
console.log(ok ? `통과 (화면 캡처: ${shot})` : limited ? '제한 통과: 이 기기에 WebGL이 없어 3D와 합계 확인은 건너뜀 (앱 실행·시작 화면·스펙 읽기 확인)' : '실패');
process.exit(ok || limited ? 0 : 1);
