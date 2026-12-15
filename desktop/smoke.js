// 자동 점검: 앱을 띄워 시작 화면과 서초 3D를 열고, 합계가 284,027,850원인지 확인한다.
//   node smoke.js [실행 파일 경로]   (화면이 없는 서버에서는 xvfb-run -a node smoke.js)
const { spawnSync } = require('child_process');
const path = require('path'), os = require('os');
const exe = process.argv[2] || require('electron');
const shot = path.join(os.tmpdir(), 'led-sim-smoke.png');
const args = [...(process.argv[2] ? [] : [__dirname]), ...(process.getuid && process.getuid() === 0 ? ['--no-sandbox'] : [])];
const r = spawnSync(exe, args, { env: { ...process.env, SIM_SMOKE: shot }, encoding: 'utf8', timeout: 120000 });
const line = (r.stdout || '').split('\n').find(l => l.startsWith('SMOKE'));
console.log(line || r.stdout + r.stderr);
const ok = line && line.startsWith('SMOKE {') && JSON.parse(line.slice(6)).total === '284,027,850원';
console.log(ok ? `통과 (화면 캡처: ${shot})` : '실패');
process.exit(ok ? 0 : 1);
