// The check in a real Chrome, muted, with a pretend microphone and pretend fingers: node tools/browser.mjs [folder for pictures]
import { spawn } from 'node:child_process'; import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'; import { tmpdir } from 'node:os'; import { join } from 'node:path';
import { createServer } from 'node:net';
const free = () => new Promise(r => { const s = createServer().listen(0, '127.0.0.1', () => { const { port } = s.address(); s.close(() => r(port)); }); });
const web = await free(), port = await free(), dir = mkdtempSync(join(tmpdir(), 'air-')), root = new URL('../docs', import.meta.url).pathname, pics = process.argv[2];
const wait = ms => new Promise(r => setTimeout(r, ms));
const server = spawn('python3', ['-m', 'http.server', String(web), '--bind', '127.0.0.1', '--directory', root], { stdio: 'ignore' });
const chrome = spawn(process.env.CHROME ?? '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', ['--headless=new', '--mute-audio', '--no-first-run', '--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--user-data-dir=${dir}`, `--remote-debugging-port=${port}`, 'about:blank'], { stdio: 'ignore' });
let bad = 0; const ok = (c, t) => { console.log((c ? 'ok   ' : 'FAIL ') + t); if (!c) bad++; };
try {
  let tab; for (let i = 0; i < 50 && !tab; i++) { await wait(200); tab = await fetch(`http://127.0.0.1:${port}/json`).then(r => r.json()).then(l => l.find(t => t.type === 'page'), () => null); }
  const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise(r => { ws.onopen = r; });
  let id = 0; const open = new Map(), errors = [];
  ws.onmessage = e => { const m = JSON.parse(e.data); if (m.id) { open.get(m.id)(m); open.delete(m.id); } else if (m.method === 'Runtime.exceptionThrown') errors.push(m.params.exceptionDetails.exception?.description); };
  const cdp = (method, params = {}) => new Promise(r => { open.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  const run = async x => (await cdp('Runtime.evaluate', { expression: x, awaitPromise: true, returnByValue: true })).result.result?.value;
  await cdp('Runtime.enable'); await cdp('Page.enable');
  await cdp('Page.addScriptToEvaluateOnNewDocument', { source: "const c = AudioContext.prototype.createAnalyser; AudioContext.prototype.createAnalyser = function(){ window.ctx = this; return window.an = c.call(this); }; const u = URL.createObjectURL; URL.createObjectURL = b => { window.blob = b; return 'data:,'; }; HTMLAnchorElement.prototype.click = function(){ window.file = this.download; };" });
  const size = (w, h, mobile = false) => cdp('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: mobile ? 3 : 1, mobile });
  const go = async h => { await cdp('Page.navigate', { url: 'about:blank' }); await cdp('Page.navigate', { url: `http://127.0.0.1:${web}/${h}` }); await wait(900); };
  const pt = async (x, y) => run(`(() => { const r = document.getElementById('screen').getBoundingClientRect(); return [r.left + ${x} / 640 * r.width, r.top + ${y} / 400 * r.height]; })()`);
  const mouse = async (type, x, y) => { [x, y] = await pt(x, y); await cdp('Input.dispatchMouseEvent', { type, x, y, button: 'left', buttons: type === 'mouseReleased' ? 0 : 1, clickCount: 1 }); };
  const click = async (x, y) => { await mouse('mousePressed', x, y); await mouse('mouseReleased', x, y); await wait(60); };
  const key = async (key, code, modifiers = 0, hold = 0) => { await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key, code, modifiers }); await wait(hold); await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key, code, modifiers }); };
  const loud = () => run("(() => { if (!window.an) return 0; const d = new Float32Array(an.fftSize); an.getFloatTimeDomainData(d); return Math.max(...d.map(Math.abs)); })()");
  const saved = async f => { await wait(900); return run(`(() => { const d = JSON.parse(localStorage.getItem('16k-of-air:1')); return ${f}; })()`); };
  const pic = async n => { if (pics) writeFileSync(join(pics, n + '.png'), Buffer.from((await cdp('Page.captureScreenshot')).result.data, 'base64')); };

  await size(1280, 860); await go('#1');
  await cdp('Input.dispatchKeyEvent', { type: 'keyDown', key: 'a', code: 'KeyA' }); await wait(700); ok(await loud() > 0.03, 'a key plays');
  await cdp('Input.dispatchKeyEvent', { type: 'keyUp', key: 'a', code: 'KeyA' }); await wait(1800); ok(await loud() < 0.002, 'and stops');
  await click(570, 249); await wait(150); await pic('mic'); await wait(4500);
  ok(await saved("d.voices.length === 13 && d.voices[12].name === 'TAKE 1' && d.voices[12].p.mode === 'sample' && d.sel === 12"), 'the microphone makes a voice'); await pic('take');
  await click(570, 269); ok(await run("file === 'my-song.16k' && blob.text().then(t => JSON.parse(t).voices.length === 13)"), 'the project saves');
  await run("window.proj = blob, 1"); await click(570, 329); await click(570, 329); ok(await saved('d.voices.length === 12'), 'start over');
  await run("(() => { const t = new DataTransfer(); t.items.add(new File([proj], 'x.16k')); dispatchEvent(new DragEvent('drop', { dataTransfer: t })); })()"); ok(await saved('d.voices.length === 13'), 'and the project opens again');
  await click(60, 62); await key('5', 'Digit5'); await wait(80);
  const was = await saved('d.voices[0].p.attack'); await mouse('mousePressed', 30, 74); await mouse('mouseMoved', 150, 74); await mouse('mouseReleased', 150, 74);
  const now = await saved('d.voices[0].p.attack'); await click(464, 12); const undone = await saved('d.voices[0].p.attack'); ok(now !== was && undone === was, `one undo puts a slider back: ${was} ${now.toFixed(3)} ${undone}`);
  await key(' ', 'Space'); let top = 0; for (let i = 0; i < 12; i++) { await wait(150); top = Math.max(top, await loud()); } ok(top > 0.1, 'the song plays'); await key(' ', 'Space');

  await size(844, 390, true); await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 5 }); await go('#4'); await click(60, 330);
  const touch = async (type, list) => cdp('Input.dispatchTouchEvent', { type, touchPoints: await Promise.all(list.map(async ([x, y, i]) => { const [a, b] = await pt(x, y); return { x: a, y: b, id: i }; })) });
  await touch('touchStart', [[325, 385, 0]]); await touch('touchStart', [[325, 385, 0], [353, 385, 1]]); await wait(900); await pic('phone');
  ok(await loud() > 0.03, 'fingers play'); await touch('touchEnd', []); await wait(2200); ok(await loud() < 0.002, 'nothing is left ringing');
  ok(await run('document.documentElement.scrollWidth <= innerWidth && document.getElementById("screen").getBoundingClientRect().height <= innerHeight + 1'), 'it fits a phone on its side');
  await size(390, 844, true); await wait(200); await pic('upright'); ok(await run('document.documentElement.scrollWidth <= innerWidth'), 'and upright');
  ok(!errors.length, 'no errors ' + errors.join(' '));
} finally { chrome.kill(); server.kill(); await wait(300); rmSync(dir, { recursive: true, force: true, maxRetries: 5 }); }
process.exit(bad ? 1 : 0);
