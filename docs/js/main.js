import { Screen, W, H, INK } from './screen.js';
import { Engine, SEGS, SEG, CARDS, STEPS, WAVE, defaults, cutoff, cardClock, CLOCK } from './engine.js';
import { HARMS, analyse, blank, compute, readVoice, squeeze, wavFile } from './voice.js';
import { Take, pack, unpack } from './project.js';
import { makeSong, makeVoices, emptyPattern } from './factory.js';

const S = new Screen(document.getElementById('screen')), KEY = '16k-of-air:1', MAXV = 24;
const NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const noteName = n => NAMES[n % 12] + (Math.floor(n / 12) - 1), clamp = (x, a, b) => Math.max(a, Math.min(b, x));

// ---- what is on the desk
let voices, song, sel = 0, card = 0, page = 0;
const ui = { harm: 0, seg: 0, all: false, oct: 0, tilt: 0.62, mark: 0, chain: 0, whole: true, master: 0.8, dirty: new Set(), clip: null, pclip: null, reset: 0, msg: '', until: 0 };
let live = { step: -1, pos: 0, playing: false, cards: Array.from({ length: CARDS }, () => [-1, 0, 0]) };
const say = (m, s = 3) => { ui.msg = m; ui.until = performance.now() + s * 1000; };

function factory() { voices = makeVoices(); song = makeSong(); sel = 0; card = 5; ui.master = 0.8; }
const take = d => { ({ voices, song, sel } = d); ui.master = d.master; card = Math.max(0, song.cards.indexOf(sel)); };
try { take(unpack(localStorage.getItem(KEY))); } catch { factory(); }
let saving;
const save = () => { clearTimeout(saving); saving = setTimeout(() => {
  try { localStorage.setItem(KEY, pack({ voices, song, sel, master: ui.master })); } catch { say('THE BROWSER DID NOT LET ME SAVE'); }
}, 700); };

// ---- undo: a voice as it was before each stroke, or the song
const past = [];
const keep = what => { past.push(what === 'song' ? { song: structuredClone(song) } : { i: sel, v: { ...voices[sel], wave: voices[sel].wave.slice(), harm: voices[sel].harm?.slice() ?? null, p: { ...voices[sel].p } } }); if (past.length > 40) past.shift(); };
const undo = () => { const u = past.pop(); if (!u) return say('NOTHING TO UNDO'); if (u.song) { song = u.song; pushSong(); } else if (voices[u.i]) { voices[u.i] = { ...u.v, rev: voices[u.i].rev + 1 }; sel = u.i; pushVoice(sel); } save(); };

// ---- sound
let ctx, node, gain, scope, starting;
const post = m => node?.port.postMessage(m);
const pushVoice = i => post({ t: 'voice', i, wave: voices[i].wave, p: voices[i].p });
const pushSong = () => post({ t: 'song', song });
const pushAll = () => { voices.forEach((_, i) => pushVoice(i)); pushSong(); post({ t: 'master', x: ui.master }); };
function wake() {
  if (ctx) { if (ctx.state !== 'running') ctx.resume(); return starting; }
  ctx = new (window.AudioContext || window.webkitAudioContext)({ latencyHint: 'interactive' });
  ctx.resume();
  return starting = ctx.audioWorklet.addModule(new URL('./worklet.js', import.meta.url)).then(() => {
    node = new AudioWorkletNode(ctx, 'cards', { numberOfInputs: 0, outputChannelCount: [2] });
    scope = ctx.createAnalyser(); scope.fftSize = 1024; node.connect(scope); scope.connect(ctx.destination);
    node.port.onmessage = e => { live = e.data; }; pushAll();
  }).catch(() => say('THIS BROWSER CANNOT START THE SOUND', 9));
}
S.wake = wake;
const play = async on => { await wake(); if (on === undefined) on = !live.playing; live.playing = on; post({ t: 'play', on, whole: ui.whole, pos: ui.whole ? ui.chain : 0 }); };
const held = new Map();
const press = async (key, n, vel = 0.9) => { held.set(key, n); await wake(); if (held.has(key)) post({ t: 'on', key, v: sel, n, vel }); };
const lift = key => { held.delete(key); post({ t: 'off', key }); };
const touch = v => { v.rev++; pushVoice(voices.indexOf(v)); save(); };
const params = () => { post({ t: 'p', i: sel, p: voices[sel].p }); save(); };

// ---- files
async function open(files) {
  for (const f of files) {
    if (/\.(16k|json)$/i.test(f.name)) {
      try { const d = unpack(await f.text()); await play(false); take(d); past.length = 0; ui.chain = 0; pushAll(); save(); say('PROJECT OPENED'); } catch { say('THIS IS NOT A 16K OF AIR PROJECT'); }
      continue;
    }
    if (voices.length >= MAXV) { say('ALL 24 PLACES ARE TAKEN. DELETE ONE FIRST'); break; }
    try {
      const buf = await f.arrayBuffer(); let v = readVoice(buf, f.name);
      if (!v) {
        const a = await new OfflineAudioContext(1, 1, 48000).decodeAudioData(buf), d = new Float32Array(a.length);
        for (let c = 0; c < a.numberOfChannels; c++) a.getChannelData(c).forEach((x, i) => { d[i] += x / a.numberOfChannels; });
        const s = squeeze(d, a.sampleRate); v = { wave: s.wave, p: { ...defaults(), mode: 'sample', base: s.base, loop: false, attack: 0, filter: 120 } };
      }
      voices.push({ ...v, name: f.name.replace(/\.[^.]*$/, '').toUpperCase().replace(/[^A-Z0-9 .#+-]/g, ' ').slice(0, 14) || 'SOUND', harm: null, rev: 0 });
      sel = voices.length - 1; pushVoice(sel); save(); say(voices[sel].name + ' OPENED. PLAY IT WITH THE KEYS');
    } catch (e) { say(e?.message?.startsWith('THE SOUND') ? e.message : 'I CANNOT READ ' + f.name.slice(0, 40)); }
  }
}
const picker = document.getElementById('file'); picker.onchange = () => { open([...picker.files]); picker.value = ''; };
addEventListener('dragover', e => e.preventDefault()); addEventListener('drop', e => { e.preventDefault(); if (e.dataTransfer.files.length) { page = 0; open([...e.dataTransfer.files]); } });
const give = (data, name) => { const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob([data])); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 9000); };
const plain = s => s.toLowerCase().replace(/[^a-z0-9]+/g, '-');
// ---- the microphone
let mic = null;
async function record() {
  if (voices.length >= MAXV) return say('ALL 24 PLACES ARE TAKEN. DELETE ONE FIRST');
  if (live.playing) play(false);
  await wake(); const me = mic = { take: new Take(ctx.sampleRate), ready: false };
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: false } });
    if (mic !== me) { stream.getTracks().forEach(t => t.stop()); return; }
    const src = ctx.createMediaStreamSource(stream), ear = new AudioWorkletNode(ctx, 'ear'), mute = ctx.createGain(); mute.gain.value = 0;
    src.connect(ear); ear.connect(mute); mute.connect(ctx.destination); me.ready = true;
    me.stop = () => { ear.port.onmessage = null; src.disconnect(); ear.disconnect(); mute.disconnect(); stream.getTracks().forEach(t => t.stop()); if (mic === me) mic = null; };
    ear.port.onmessage = ({ data }) => {
      if (!me.take.add(data)) return; me.stop();
      try {
        const s = squeeze(me.take.data(), ctx.sampleRate); let n = 1; while (voices.some(v => v.name === 'TAKE ' + n)) n++;
        voices.push({ name: 'TAKE ' + n, wave: s.wave, harm: null, rev: 0, p: { ...defaults(), mode: 'sample', base: s.base, loop: false, attack: 0, filter: 120 } });
        sel = voices.length - 1; pushVoice(sel); save(); say('GOT IT. PLAY IT WITH THE KEYS', 5);
      } catch { say('THAT WAS TOO QUIET. TRY AGAIN'); }
    };
  } catch { if (mic === me) mic = null; say('NO MICROPHONE, OR IT WAS NOT ALLOWED', 5); }
}
const endMic = () => { mic?.stop?.(); mic = null; };
function micBox() {
  S.zone(0, 0, W, H, () => {}); const x = 160, y = 110, w = 320, h = 112, t = mic.take; S.rect(x - 4, y - 4, w + 8, h + 8, 0); S.rect(x, y, w, h, 1); S.frame(x, y, w, h, 4);
  S.text(!mic.ready ? 'WAITING FOR THE MICROPHONE' : t.on ? 'RECORDING' : t.heard < t.sr * 0.3 ? 'LISTENING TO THE ROOM' : 'NOW MAKE A SOUND', x + 16, y + 16, t.on ? 5 : 4);
  S.text('IT STARTS AND STOPS BY ITSELF. UP TO 1.8 SECONDS', x + 16, y + 32, 3);
  S.rect(x + 16, y + 50, w - 32, 10, 0); S.rect(x + 16, y + 50, (w - 32) * Math.min(1, Math.sqrt(t.peak)), 10, t.on ? 5 : 3);
  S.rect(x + 16, y + 64, (w - 32) * Math.min(1, t.length / (t.sr * 1.8)), 3, 4);
  S.button('CANCEL', x + 16, y + 82, 80, endMic);
}
function exportSong() {
  say('WRITING THE SONG...', 20);
  setTimeout(() => {
    const sr = 44100, e = new Engine(sr); voices.forEach((v, i) => e.setVoice(i, v.wave, v.p));
    e.song = song; e.master = ui.master; e.once = true; e.play(true, true);
    const n = Math.round((song.chain.length * 240 / song.bpm + 2.5) * sr), L = new Float32Array(n), R = new Float32Array(n); e.render(L, R);
    give(wavFile(L, R, sr), '16k-of-air.wav'); say('SAVED 16K-OF-AIR.WAV');
  }, 60);
}

// ---- pictures of a voice, redrawn only when it changes
const cache = new Map();
function picture(key, w, h, draw) {
  let c = cache.get(key); if (c) return c;
  if (cache.size > 90) cache.clear();
  c = document.createElement('canvas'); c.width = w; c.height = h; draw(c.getContext('2d')); cache.set(key, c); return c;
}
let ids = new WeakMap(), nid = 0; const id = v => { if (!ids.has(v)) ids.set(v, ++nid); return ids.get(v) + ':' + v.rev; };
const shape = (v, w, h, c) => picture(`s${id(v)}:${w}:${h}:${c}`, w, h, g => {
  g.fillStyle = INK[c];
  for (let x = 0; x < w; x++) { let lo = 0, hi = 0; for (let i = Math.floor(x / w * WAVE), e = Math.floor((x + 1) / w * WAVE); i < e; i += 3) { const q = v.wave[i]; if (q < lo) lo = q; if (q > hi) hi = q; } const a = Math.round((1 - hi / 128) * h / 2), b = Math.round((1 - lo / 128) * h / 2); g.fillRect(x, a, 1, Math.max(1, b - a)); }
});
// The voice as land: 128 slices, the first at the front, near slices hiding far ones.
const place = (w, h, tilt, s, i, y) => { const d = s / 127, sx = (1 - tilt * 0.36) * w, x = d * (w - sx) + i / 127 * sx, base = h * 0.8 - d * h * (0.28 + tilt * 0.42); return [x, base - y / 128 * h * (0.27 - tilt * 0.1)]; };
const land = (v, w, h, tilt, rows) => picture(`l${id(v)}:${w}:${h}:${tilt}:${v.p.from}:${v.p.to}:${v.p.loop}`, w, h, g => {
  const top = new Float32Array(w).fill(1e9), low = new Float32Array(w).fill(-1);
  for (let r = 0; r < rows; r++) {
    const s = Math.round(r * 127 / (rows - 1)), far = s / 127, lit = v.p.loop && s >= Math.min(v.p.from, v.p.to) && s <= Math.max(v.p.from, v.p.to);
    let py = null; const x0 = Math.ceil(place(w, h, tilt, s, 0, 0)[0]), x1 = Math.floor(place(w, h, tilt, s, 127, 0)[0]);
    for (let x = x0; x <= x1 && x < w; x++) {
      const f = (x - x0) / Math.max(1, x1 - x0) * 127, k = Math.floor(f), q = v.wave[s * SEG + k] * (1 - f + k) + (v.wave[s * SEG + Math.min(127, k + 1)]) * (f - k);
      const y = Math.round(place(w, h, tilt, s, 0, q)[1]), a = py === null ? y : Math.min(y, py + Math.sign(y - py)), b = py === null ? y : Math.max(y, py + Math.sign(y - py));
      g.fillStyle = INK[q > 50 && far < 0.75 ? 4 : lit || far < 0.35 ? 3 : 2];
      for (let j = a; j <= b; j++) if (j < top[x] || j > low[x]) if (j >= 0 && j < h) g.fillRect(x, j, 1, 1);
      if (a < top[x]) top[x] = a; if (b > low[x]) low[x] = b; py = y;
    }
  }
});
const playingSegs = i => live.cards.filter(c => c[0] === i).map(c => c[1]);
function drawLand(v, x, y, w, h, tilt, rows) {
  S.g.drawImage(land(v, w, h, tilt, rows), x, y);
  for (const s of new Set(playingSegs(voices.indexOf(v)))) { let p; for (let i = 0; i < SEG; i += 2) { const q = place(w, h, tilt, s, i, v.wave[s * SEG + i]); if (p) S.line(x + p[0], y + p[1], x + q[0], y + q[1], 5); p = q; } }
}
// All 128 segments in a strip. Drag to choose one.
function strip(v, x, y, w, h, hint, fn) {
  S.rect(x, y, w, h, 1); S.g.drawImage(shape(v, w, h - 2, 2), x, y + 1);
  for (const s of playingSegs(voices.indexOf(v))) S.rect(x + s / 128 * w, y, 2, h, 5);
  S.zone(x, y, w, h, e => { if (e.down) fn(clamp(Math.floor((e.x - x) / w * 128), 0, 127), e); }, { drag: true, hint });
}

// ---- pages
const needHarm = v => { if (!v.harm) { v.harm = analyse(v.wave); say('TAKEN APART INTO 32 HARMONICS. YOUR FIRST STROKE REBUILDS IT', 5); } };
const rebuild = v => { v.wave = compute(v.harm); touch(v); };
const pick = i => { sel = i; const c = song.cards.indexOf(i); if (c >= 0) card = c; save(); };

function voicesPage() {
  S.text('THE SHELF', 12, 40, 3); S.text(`${voices.length} OF ${MAXV}`, 338, 40, 2);
  voices.forEach((v, i) => {
    const x = 12 + (i % 2) * 188, y = 54 + Math.floor(i / 2) * 22, on = i === sel, over = S.isOver(x, y, 184, 20);
    S.rect(x, y, 184, 20, on ? 4 : over ? 2 : 1); S.g.drawImage(shape(v, 72, 14, on ? 0 : 3), x + 106, y + 3); S.text(v.name, x + 6, y + 7, on ? 0 : 4);
    if (playingSegs(i).length) S.rect(x, y, 3, 20, 5);
    S.zone(x, y, 184, 20, () => { pick(i); }, { hint: 'CHOOSE THIS VOICE, THEN PLAY IT WITH THE KEYS BELOW' });
  });
  S.text('THE EIGHT CARDS', 404, 40, 3);
  song.cards.forEach((c, i) => {
    const y = 54 + i * 22, on = i === card; S.rect(404, y, 224, 20, on ? 2 : 1); S.text(i + 1, 411, y + 7, on ? 5 : 3); S.text(voices[c]?.name || '-', 426, y + 7, 4);
    S.zone(404, y, 160, 20, () => { card = i; sel = song.cards[i]; }, { hint: 'CHOOSE CARD ' + (i + 1) });
    S.button('PUT', 588, y + 3, 36, () => { keep('song'); song.cards[i] = sel; card = i; pushSong(); save(); say(`${voices[sel].name} IS NOW IN CARD ${i + 1}`); }, { off: c === sel, h: 14, hint: `PUT ${voices[sel].name} IN CARD ${i + 1}` });
  });
  const y = 242, inUse = song.cards.includes(sel);
  const L = 404, R = 519, bw = 109, full = () => voices.length >= MAXV && (say('ALL 24 PLACES ARE TAKEN. DELETE ONE FIRST'), true);
  S.button('OPEN A FILE', L, y, bw, () => picker.click(), { hint: 'A SOUND, .VC, .VCD OR A .16K PROJECT. OR DROP IT ANYWHERE' });
  S.button('RECORD', R, y, bw, record, { hint: 'SAMPLE SOMETHING WITH THE MICROPHONE' });
  S.button('SAVE VOICE', L, y + 20, bw, () => give(voices[sel].wave, plain(voices[sel].name) + '.vcd'), { hint: 'THE 16,384 BYTES OF THIS VOICE, AS .VCD' });
  S.button('SAVE PROJECT', R, y + 20, bw, () => give(pack({ voices, song, sel, master: ui.master }), 'my-song.16k'), { hint: 'EVERY VOICE AND THE SONG IN ONE FILE' });
  S.button('BLANK VOICE', L, y + 40, bw, () => { if (full()) return; voices.push(blank()); sel = voices.length - 1; voices[sel].harm = new Float32Array(HARMS * SEGS); pushVoice(sel); save(); page = 1; }, { hint: 'START FROM SILENCE AND DRAW' });
  S.button('COPY VOICE', R, y + 40, bw, () => { if (full()) return; const v = voices[sel]; voices.push({ name: v.name.slice(0, 12) + ' 2', wave: v.wave.slice(), harm: v.harm?.slice() ?? null, p: { ...v.p }, rev: 0 }); sel = voices.length - 1; pushVoice(sel); save(); });
  S.button('RENAME', L, y + 60, bw, () => { const n = prompt('Name', voices[sel].name); if (n?.trim()) { voices[sel].name = n.toUpperCase().slice(0, 14); save(); } });
  S.button('DELETE', R, y + 60, bw, () => {
    voices.splice(sel, 1); past.length = 0; song.cards = song.cards.map(c => c > sel ? c - 1 : c); sel = Math.min(sel, voices.length - 1); live.playing && play(false); pushAll(); save();
  }, { off: inUse || voices.length < 2, hint: 'CANNOT BE UNDONE' });
  S.button('MIDI KEYBOARD', L, y + 80, bw, midi, { hint: 'THE BROWSER WILL ASK FIRST' });
  S.button(ui.reset > performance.now() ? 'SURE? AGAIN' : 'START OVER', R, y + 80, bw, () => { if (ui.reset > performance.now()) { play(false); factory(); past.length = 0; pushAll(); save(); ui.reset = 0; say('AS IT CAME'); } else ui.reset = performance.now() + 3000; }, { hint: 'THROWS AWAY YOUR VOICES AND YOUR SONG' });
}

function harmPage() {
  const v = voices[sel]; needHarm(v); const X = 12, Y = 54, w = 384, h = 146;
  S.text(`HARMONIC ${ui.harm + 1} OVER TIME`, X, 40, 3); S.text(`SEGMENT ${ui.seg + 1}`, X + w - 66, 40, 2);
  S.rect(X, Y, w, h, 1); for (let i = 1; i < 8; i++) S.rect(X + i * 48, Y, 1, h, 0);
  const at = (k, s) => Math.sqrt(v.harm[k * SEGS + s]);
  for (let k = 0; k < HARMS; k++) if (k !== ui.harm) for (let s = 0; s < SEGS; s += 1) { const a = at(k, s); if (a > 0.02) S.rect(X + s * 3, Y + h - 1 - a * (h - 3), 2, 1, 2); }
  for (let s = 0; s < SEGS; s++) { const a = at(ui.harm, s) * (h - 3); S.rect(X + s * 3, Y + h - a, 3, a, 3); S.rect(X + s * 3, Y + h - 1 - a, 3, 2, 4); }
  S.rect(X + ui.seg * 3, Y, 1, h, 2); for (const s of playingSegs(sel)) S.rect(X + s * 3, Y, 2, h, 5);
  const val = (y, y0, hh) => clamp((y0 + hh - y) / (hh - 3), 0, 1) ** 2;
  S.zone(X, Y, w, h, e => {
    if (e.first) keep(); if (!e.down) return rebuild(v);
    const a = clamp(Math.floor((e.px - X) / 3), 0, 127), b = clamp(Math.floor((e.x - X) / 3), 0, 127), n = Math.abs(b - a);
    for (let i = 0; i <= n; i++) v.harm[ui.harm * SEGS + a + Math.sign(b - a) * i] = val(e.py + (e.y - e.py) * (n ? i / n : 1), Y, h);
    ui.seg = b;
  }, { drag: true, hint: 'DRAW HOW LOUD THIS HARMONIC IS FROM START TO END' });
  const FY = 218, fh = 88; S.text('ALL 32 HARMONICS', X, FY - 11, 3);
  for (let k = 0; k < HARMS; k++) { const a = at(k, ui.seg) * (fh - 3), on = k === ui.harm; S.rect(X + k * 12, FY, 11, fh, 1); S.rect(X + k * 12, FY + fh - a, 11, a, on ? 4 : 3); if (on) S.rect(X + k * 12, FY + fh + 2, 11, 2, 5); }
  S.zone(X, FY, w, fh, e => {
    if (e.first) keep(); if (!e.down) return rebuild(v);
    const k = clamp(Math.floor((e.x - X) / 12), 0, 31), t = val(e.y, FY, fh), o = k * SEGS, was = v.harm[o + ui.seg]; ui.harm = k;
    if (!ui.all) v.harm[o + ui.seg] = t; else if (was < 1e-4) v.harm.fill(t, o, o + SEGS); else for (let s = 0; s < SEGS; s++) v.harm[o + s] = Math.min(1, v.harm[o + s] * Math.max(t, 2e-4) / was);
  }, { drag: true, hint: ui.all ? 'RAISES OR LOWERS A HARMONIC FOR THE WHOLE SOUND' : 'CHANGES THIS SEGMENT ONLY' });
  strip(v, X, 314, w, 22, 'CHOOSE A SEGMENT', s => { ui.seg = s; });
  S.text(v.name, 412, 40, 3); drawLand(v, 412, 54, 216, 176, 0.62, 44);
  const act = (l, x, y, wd, fn, hint, on) => S.button(l, x, y, wd, () => { keep(); fn(); rebuild(v); }, { hint, on });
  S.button(ui.all ? 'BARS: WHOLE SOUND' : 'BARS: ONE SEGMENT', 412, 240, 216, () => { ui.all = !ui.all; }, { hint: 'WHAT THE 32 BARS CHANGE' });
  act('SMOOTH', 412, 260, 105, () => { const o = ui.harm * SEGS, c = v.harm.slice(o, o + SEGS); for (let r = 0; r < 4; r++) { const d = c.slice(); for (let s = 0; s < SEGS; s++) c[s] = (d[Math.max(0, s - 1)] + 2 * d[s] + d[Math.min(127, s + 1)]) / 4; } v.harm.set(c, o); }, 'SMOOTHS THIS HARMONIC');
  act('CLEAR THIS', 523, 260, 105, () => v.harm.fill(0, ui.harm * SEGS, (ui.harm + 1) * SEGS), 'SILENCES THIS HARMONIC');
  act('DARKER', 412, 280, 105, () => { for (let i = 0; i < v.harm.length; i++) v.harm[i] *= 0.88 ** Math.floor(i / SEGS); }, 'LESS OF THE HIGH ONES');
  act('BRIGHTER', 523, 280, 105, () => { for (let i = 0; i < v.harm.length; i++) v.harm[i] = Math.min(1, v.harm[i] * 1.12 ** Math.floor(i / SEGS)); }, 'MORE OF THE HIGH ONES');
  act('FADE OUT', 412, 300, 105, () => { for (let k = 0; k < HARMS; k++) for (let s = 0; s < SEGS; s++) v.harm[k * SEGS + s] *= Math.exp(-s / 127 * (0.6 + k * 0.3)); }, 'HIGH HARMONICS DIE FIRST, LIKE A STRING');
  act('CLEAR ALL', 523, 300, 105, () => v.harm.fill(0), 'SILENCE. START AGAIN');
}

function wavePage() {
  const v = voices[sel], X = 12, Y = 54, w = 512, h = 220, o = ui.seg * SEG, half = h / 2;
  S.text(`SEGMENT ${ui.seg + 1} OF 128`, X, 40, 3); S.rect(X, Y, w, h, 1); S.rect(X, Y + half, w, 1, 2); for (let i = 1; i < 8; i++) S.rect(X + i * 64, Y, 1, h, 0);
  const yy = q => Y + half - q / 128 * (half - 2);
  if (ui.mark !== ui.seg) for (let i = 1; i < SEG; i++) S.line(X + i * 4 - 4, yy(v.wave[ui.mark * SEG + i - 1]), X + i * 4, yy(v.wave[ui.mark * SEG + i]), 2);
  for (let i = 0; i < SEG; i++) { const y = yy(v.wave[o + i]); S.rect(X + i * 4, y - 1, 4, 2, 4); if (i) { const z = yy(v.wave[o + i - 1]); S.rect(X + i * 4, Math.min(y, z), 1, Math.abs(y - z), 3); } }
  S.zone(X, Y, w, h, e => {
    if (e.first) { keep(); v.harm = null; } if (!e.down) return touch(v);
    const a = clamp(Math.floor((e.px - X) / 4), 0, 127), b = clamp(Math.floor((e.x - X) / 4), 0, 127), n = Math.abs(b - a);
    for (let i = 0; i <= n; i++) { const y = e.py + (e.y - e.py) * (n ? i / n : 1), q = clamp(Math.round((Y + half - y) / (half - 2) * 128), -128, 127), k = a + Math.sign(b - a) * i; if (ui.all) for (let s = 0; s < SEGS; s++) v.wave[s * SEG + k] = q; else v.wave[o + k] = q; }
    v.rev++; pushVoice(sel);
  }, { drag: true, hint: ui.all ? 'DRAWS IN ALL 128 SEGMENTS AT ONCE' : 'DRAW THE WAVE. EACH STEP IS ONE BYTE' });
  strip(v, X, 284, w, 36, 'CHOOSE A SEGMENT', s => { ui.seg = s; });
  S.rect(X + ui.seg * 4, 280, 4, 44, 4); S.rect(X + ui.mark * 4, 324, 4, 4, 3);
  const act = (l, i, fn, hint) => S.button(l, 536, 54 + i * 20, 92, () => { keep(); v.harm = null; fn(); touch(v); }, { hint });
  const segs = fn => { for (let s = ui.all ? 0 : ui.seg; s < (ui.all ? SEGS : ui.seg + 1); s++) fn(v.wave.subarray(s * SEG, s * SEG + SEG), s); };
  S.button(ui.all ? 'ALL SEGMENTS' : 'ONE SEGMENT', 536, 54, 92, () => { ui.all = !ui.all; }, { on: ui.all, hint: 'WHAT THE PEN AND THE BUTTONS CHANGE' });
  act('SMOOTH', 1, () => segs(a => { const d = a.slice(); for (let i = 0; i < SEG; i++) a[i] = Math.round((d[(i + 127) & 127] + 2 * d[i] + d[(i + 1) & 127]) / 4); }));
  act('UPSIDE DOWN', 2, () => segs(a => a.forEach((q, i) => { a[i] = Math.min(127, -q); })));
  act('BACKWARDS', 3, () => ui.all ? v.wave.reverse() : segs(a => a.reverse()), ui.all ? 'THE WHOLE SOUND IN REVERSE' : '');
  act('LOUDER', 4, () => { let p = 1; segs(a => a.forEach(q => { p = Math.max(p, Math.abs(q)); })); segs(a => a.forEach((q, i) => { a[i] = clamp(Math.round(q * 127 / p), -128, 127); })); }, 'UP TO THE FULL 8 BITS');
  act('FEWER BITS', 5, () => segs(a => a.forEach((q, i) => { a[i] = clamp(Math.round(q / 24) * 24, -128, 127); })), 'ROUGH STEPS');
  S.button('COPY', 536, 178, 44, () => { ui.clip = v.wave.slice(o, o + SEG); say('SEGMENT COPIED'); });
  S.button('PASTE', 584, 178, 44, () => { keep(); v.harm = null; segs(a => a.set(ui.clip)); touch(v); }, { off: !ui.clip });
  S.button('MARK HERE', 536, 208, 92, () => { ui.mark = ui.seg; say('NOW GO TO ANOTHER SEGMENT AND PRESS MERGE'); }, { hint: 'REMEMBERS THIS SEGMENT FOR MERGE' });
  S.button('MERGE', 536, 228, 92, () => {
    keep(); v.harm = null; const a = Math.min(ui.mark, ui.seg), b = Math.max(ui.mark, ui.seg), A = v.wave.slice(a * SEG, a * SEG + SEG), B = v.wave.slice(b * SEG, b * SEG + SEG);
    for (let s = a + 1; s < b; s++) for (let i = 0; i < SEG; i++) v.wave[s * SEG + i] = Math.round(A[i] + (B[i] - A[i]) * (s - a) / (b - a)); touch(v);
  }, { off: Math.abs(ui.mark - ui.seg) < 2, hint: `TURNS SEGMENT ${ui.mark + 1} SLOWLY INTO ${ui.seg + 1}` });
}

function landPage() {
  const v = voices[sel]; drawLand(v, 12, 34, 616, 300, ui.tilt, 96);
  S.text(v.name, 12, 40, 4, 2); S.text('16,384 BYTES', 12, 60, 2);
  S.text('START', 12, 326, 2); S.text('END', 611, 44, 2);
  let from = ui.tilt; S.zone(12, 30, 616, 310, e => { if (e.first) ui.t0 = from; if (e.moved) ui.tilt = Math.round(clamp(ui.t0 - (e.y - e.y0) / 260, 0, 1) * 24) / 24; }, { drag: true, hint: 'DRAG UP AND DOWN TO TILT. HOLD A KEY TO SEE IT READ' });
}

function cardPage() {
  const v = voices[sel], p = v.p, set = (k, x) => { p[k] = x; params(); }, col = [12, 222, 432], w = 184, row = i => 60 + i * 34;
  S.text(v.name, 12, 40, 4); S.text(p.mode === 'cycle' ? 'EACH SEGMENT IS ONE TURN OF THE WAVE' : 'PLAYED STRAIGHT THROUGH, LIKE A RECORDING', 12 + v.name.length * 6 + 12, 40, 2);
  const knob = (l, t, x, y, w, v, set, o) => S.slider(l, t, x, y, w, v, set, { ...o, before: keep });
  const lg = (x, a, b) => a * (b / a) ** x, un = (x, a, b) => clamp(Math.log(Math.max(x, a) / a) / Math.log(b / a), 0, 1), t = x => x < 0.1 ? Math.round(x * 1000) + ' MS' : x.toFixed(2) + ' S';
  const k = cardClock((p.mode === 'cycle' ? CLOCK / 2 : p.base) * 2 ** (p.tune / 12)), fc = cutoff(k.oct, p.filter);
  knob('ATTACK', t(p.attack), col[0], row(0), w, p.attack < 0.002 ? 0 : un(p.attack, 0.002, 3), x => set('attack', x ? lg(x, 0.002, 3) : 0));
  knob('RELEASE', t(p.release), col[0], row(1), w, un(p.release, 0.01, 6), x => set('release', lg(x, 0.01, 6)));
  knob('LEVEL', Math.floor(p.level * 255) + '', col[0], row(2), w, p.level, x => set('level', x), { hint: '8 BITS: 0 TO 255' });
  knob('FILTER', fc >= 13999 ? '14 KHZ, OPEN' : Math.round(fc) + ' HZ', col[1], row(0), w, p.filter / 255, x => set('filter', Math.round(x * 255)), { step: 0.01, hint: 'AT MIDDLE C. IT CLIMBS WITH EACH OCTAVE YOU PLAY' });
  knob('TUNE', (p.tune > 0 ? '+' : '') + p.tune.toFixed(1), col[1], row(1), w, (p.tune + 24) / 48, x => set('tune', Math.round((x * 48 - 24) * 2) / 2), { hint: 'IN SEMITONES' });
  if (p.mode === 'cycle') knob('TIME TO CROSS IT', t(p.sweep), col[1], row(2), w, un(p.sweep, 0.05, 20), x => set('sweep', lg(x, 0.05, 20)), { hint: 'HOW LONG THE 128 SEGMENTS TAKE' });
  else knob('SPEED', Math.round(p.base) + ' HZ', col[1], row(2), w, un(p.base, 4000, 33000), x => set('base', Math.round(lg(x, 4000, 33000))), { hint: 'BYTES A SECOND AT MIDDLE C' });
  knob('VIBRATO', p.vibD ? Math.round(p.vibD) + ' CENTS' : 'OFF', col[2], row(0), w, p.vibD / 100, x => set('vibD', Math.round(x * 100)));
  knob('VIBRATO SPEED', p.vibS.toFixed(1) + ' HZ', col[2], row(1), w, (p.vibS - 1) / 9, x => set('vibS', 1 + x * 9));
  knob('LEFT - RIGHT', p.pan ? (p.pan < 0 ? 'L ' : 'R ') + Math.round(Math.abs(p.pan) * 100) : 'MIDDLE', col[2], row(2), w, (p.pan + 1) / 2, x => { x = x * 2 - 1; set('pan', Math.abs(x) < 0.06 ? 0 : x); });
  S.button(p.mode === 'cycle' ? 'READ AS: CYCLES' : 'READ AS: RECORDING', col[0], 166, w, () => { keep(); set('mode', p.mode === 'cycle' ? 'sample' : 'cycle'); }, { hint: 'TWO WAYS TO READ THE SAME 16K' });
  S.button(p.loop ? 'LOOP: ON' : 'LOOP: OFF', col[1], 166, w, () => { keep(); set('loop', !p.loop); v.rev++; }, { on: p.loop });
  knob('ROOM', Math.round(p.room * 100) + '', col[2], 162, w, p.room, x => set('room', x), { hint: 'A SMALL REVERB. THE OLD MACHINES HAD NONE' });
  strip(v, 12, 196, 604, 48, p.loop ? 'DRAG TO CHOOSE THE PART THAT REPEATS' : 'TURN LOOP ON TO REPEAT A PART', (s, e) => { if (!p.loop) return; if (e.first) { keep(); ui.a = s; } if (e.moved) { p.from = Math.min(ui.a, s); p.to = Math.max(ui.a, s); params(); } });
  if (p.loop) { const a = Math.min(p.from, p.to), b = Math.max(p.from, p.to), x0 = 12 + a / 128 * 604, x1 = 12 + (b + 1) / 128 * 604; S.rect(x0, 192, x1 - x0, 2, 4); S.rect(x0, 246, x1 - x0, 2, 4); S.rect(x0, 192, 1, 56, 4); S.rect(x1 - 1, 192, 1, 56, 4); S.text(`${a + 1} TO ${b + 1}`, clamp((x0 + x1) / 2 - 27, 12, 560), 252, 3); }
  S.rect(12, 268, 616, 66, 1); S.rect(12, 301, 616, 1, 2);
  if (scope) { const d = new Float32Array(1024); scope.getFloatTimeDomainData(d); let z = 0; while (z < 400 && !(d[z] <= 0 && d[z + 1] > 0)) z++; let q; for (let i = 0; i < 616; i++) { const y = 301 - clamp(d[z + i] || 0, -1, 1) * 32; if (q !== undefined) S.rect(12 + i, Math.min(q, y), 1, Math.abs(q - y) + 1, 4); q = y; } }
}

const last = [60, 60, 62, 62, 38, 65, 62, 74];
function patternPage() {
  const now = live.playing && ui.whole ? song.chain[live.pos] : song.pat, pat = song.pats[now], X = 124, Y = 52, cw = 31, rh = 25;
  for (let s = 0; s < STEPS; s++) S.text(s + 1, X + s * cw + 2, 40, s % 4 ? 2 : 4);
  for (let t = 0; t < CARDS; t++) {
    const y = Y + t * rh, on = t === card, mute = song.mute[t];
    S.rect(12, y, 90, rh - 2, on ? 2 : 1); S.text(voices[song.cards[t]].name.slice(0, 12), 17, y + 8, mute ? 2 : 4); S.rect(12, y, 2, (rh - 2) * live.cards[t][2], 5);
    S.zone(12, y, 90, rh - 2, () => { card = t; sel = song.cards[t]; }, { hint: 'CARD ' + (t + 1) + '. THE KEYS NOW PLAY THIS VOICE' });
    S.button('M', 104, y, 17, () => { song.mute[t] = !mute; pushSong(); save(); }, { on: mute, h: rh - 2, hint: 'MUTE' });
    for (let s = 0; s < STEPS; s++) S.rect(X + s * cw, y, cw - 1, rh - 2, live.playing && s === live.step ? 2 : 1);
    pat[t].forEach((n, s) => {
      if (!n) return; let len = n.l; for (let k = s + 1; k < s + n.l && k < STEPS; k++) if (pat[t][k]) { len = k - s; break; }
      const x = X + s * cw, wd = Math.min(len, STEPS - s) * cw - 1, hot = live.playing && live.step >= s && live.step < s + len;
      S.rect(x, y, wd, rh - 2, mute ? 2 : hot ? 5 : n.v > 0.7 ? 4 : 3); S.text(noteName(n.n), x + 3, y + 3, 0); S.rect(x + 3, y + rh - 7, (Math.min(wd, 30) - 6) * n.v, 2, 0);
    });
  }
  S.zone(X, Y, STEPS * cw, CARDS * rh, e => {
    if (e.first) {
      const t = clamp(Math.floor((e.y - Y) / rh), 0, 7), s = clamp(Math.floor((e.x - X) / cw), 0, 15); card = t; sel = song.cards[t];
      let at = s; while (at >= 0 && !(pat[t][at] && at + pat[t][at].l > s)) at--;
      keep('song'); if (now !== song.pat) song.pat = now;
      if (at < 0) { pat[t][s] = { n: last[t], l: 1, v: 0.9 }; ui.edit = { t, s, fresh: true, n0: last[t], l0: 1 }; press('pen', last[t]); } else ui.edit = { t, s: at, n0: pat[t][at].n, l0: pat[t][at].l };
      pushSong(); return;
    }
    const q = ui.edit, n = q && song.pats[song.pat][q.t][q.s]; if (!n) return;
    if (e.moved && e.down) {
      const m = clamp(q.n0 + Math.round((e.y0 - e.y) / 5), 24, 96), l = clamp(q.l0 + Math.round((e.x - e.x0) / cw), 1, STEPS - q.s);
      if (m !== n.n) { n.n = last[q.t] = m; press('pen', m); } if (l !== n.l) n.l = l; say(noteName(n.n) + `, ${n.l} ${n.l > 1 ? 'STEPS' : 'STEP'}`); pushSong();
    }
    if (!e.down) { lift('pen'); if (!e.moved && !q.fresh) { last[q.t] = n.n; song.pats[song.pat][q.t][q.s] = null; } pushSong(); save(); ui.edit = null; }
  }, { drag: true, hint: 'CLICK: ADD OR REMOVE. DRAG UP: HIGHER. DRAG RIGHT: LONGER. WHEEL: HOW HARD', wheel: d => {
    const n = pat[Math.floor((S.pen.y - Y) / rh)]?.[Math.floor((S.pen.x - X) / cw)]; if (n) { n.v = clamp(Math.round((n.v + d * 0.05) * 100) / 100, 0.1, 1); pushSong(); save(); } } });
  const y = 260; S.text('PATTERN', 12, y + 4, 3);
  for (let i = 0; i < 8; i++) S.button('ABCDEFGH'[i], 64 + i * 21, y, 19, () => { song.pat = i; if (ui.whole && live.playing) { ui.whole = false; play(true); } pushSong(); save(); }, { on: i === now, hint: 'SHOW THIS PATTERN' });
  S.button('COPY', 240, y, 40, () => { ui.pclip = structuredClone(pat); say('PATTERN COPIED'); });
  S.button('PASTE', 284, y, 40, () => { keep('song'); song.pats[now] = structuredClone(ui.pclip); pushSong(); save(); }, { off: !ui.pclip });
  S.button('CLEAR', 328, y, 40, () => { keep('song'); song.pats[now] = emptyPattern(); pushSong(); save(); });
  S.slider('TEMPO', song.bpm + '', 386, y - 2, 110, (song.bpm - 50) / 150, x => { song.bpm = Math.round(50 + x * 150); pushSong(); save(); }, { step: 1 / 150, before: () => keep('song') });
  S.slider('SWING', Math.round(song.swing * 200) + '%', 514, y - 2, 114, song.swing / 0.4, x => { song.swing = Math.round(x * 40) / 100; pushSong(); save(); }, { before: () => keep('song') });
  const c = 292; S.text('SONG', 12, c + 4, 3);
  song.chain.forEach((p, i) => { const on = live.playing && ui.whole ? live.pos === i : ui.chain === i; S.button('ABCDEFGH'[p], 64 + i * 21, c, 19, () => { if (ui.chain === i && !live.playing) { keep('song'); song.chain[i] = (p + 1) % 8; } ui.chain = i; song.pat = song.chain[i]; pushSong(); save(); if (live.playing && ui.whole) play(true); }, { on, hint: 'CLICK TO GO HERE. CLICK AGAIN FOR ANOTHER PATTERN' }); });
  S.button('+', 64, c + 20, 30, () => { keep('song'); song.chain.push(song.pat); ui.chain = song.chain.length - 1; pushSong(); save(); }, { off: song.chain.length >= 26, hint: 'ADD THIS PATTERN TO THE END' });
  S.button('-', 98, c + 20, 30, () => { keep('song'); song.chain.pop(); ui.chain = Math.min(ui.chain, song.chain.length - 1); pushSong(); save(); }, { off: song.chain.length < 2 || live.playing, hint: 'REMOVE THE LAST ONE' });
  S.button(ui.whole ? 'PLAYS THE SONG' : 'PLAYS ONE PATTERN', 240, c + 20, 128, () => { ui.whole = !ui.whole; if (live.playing) play(true); }, { on: ui.whole });
  S.button('SAVE THE SONG AS WAV', 386, c + 20, 242, exportSong);
}

const PAGES = [['VOICES', voicesPage], ['HARMONICS', harmPage], ['WAVE', wavePage], ['LAND', landPage], ['CARD', cardPage], ['PATTERN', patternPage]];
const LOW = 36, WHITES = 35, isBlack = n => [1, 3, 6, 8, 10].includes(n % 12);
function keyboard() {
  const x = 124, y = 356, w = 14, h = 40, whites = []; for (let n = LOW; whites.length < WHITES; n++) if (!isBlack(n)) whites.push(n);
  const on = new Set(held.values());
  whites.forEach((n, i) => { S.rect(x + i * w, y, w - 1, h, on.has(n) ? 5 : 3); if (n % 12 === 0) S.text('C', x + i * w + 4, y + 30, n === 60 ? 0 : 2); });
  const blacks = []; whites.forEach((n, i) => { if (isBlack(n + 1)) blacks.push([n + 1, x + i * w + 9]); });
  for (const [n, bx] of blacks) S.rect(bx, y, 9, 24, on.has(n) ? 5 : 0);
  S.zone(x, y, WHITES * w, h, e => {
    const key = 'pen' + e.id; if (!e.down) return lift(key);
    const b = e.y < y + 24 && blacks.find(([, bx]) => e.x >= bx && e.x < bx + 9), n = b ? b[0] : whites[clamp(Math.floor((e.x - x) / w), 0, WHITES - 1)];
    if (held.get(key) !== n) press(key, n, clamp(0.45 + (e.y - y) / h * 0.6, 0.4, 1));
  }, { drag: true, hint: 'OR THE KEYS A TO L. Z AND X CHANGE THE OCTAVE. LOWER DOWN IS LOUDER' });
}
function draw() {
  S.begin();
  PAGES.forEach(([n], i) => S.button(`${i + 1} ${n}`, [4, 68, 150, 208, 266, 324][i], 4, [62, 80, 56, 56, 56, 70][i], () => { page = i; }, { on: i === page, h: 17 }));
  S.button('UNDO', 444, 4, 40, undo, { h: 17, off: !past.length }); S.button(live.playing ? 'STOP' : 'PLAY', 488, 4, 52, () => play(), { h: 17, on: live.playing, hot: true, hint: 'OR THE SPACE BAR' });
  S.rect(546, 10, 86, 5, 1); S.rect(546, 10, 86 * ui.master, 5, 3); S.zone(543, 2, 92, 20, e => { if (e.down) { ui.master = clamp((e.x - 546) / 86, 0, 1); post({ t: 'master', x: ui.master }); save(); } }, { drag: true, hint: 'VOLUME' });
  S.rect(0, 25, W, 1, 2); PAGES[page][1]();
  S.rect(0, 341, W, 1, 2);
  live.cards.forEach((c, i) => { const x = 12 + i * 13; S.rect(x, 356, 11, 40, 1); const h = Math.round(c[2] * 40); S.rect(x, 396 - h, 11, h, 3); if (h > 1) S.rect(x, 396 - h, 11, 2, 5); S.text(i + 1, x + 3, 359, h > 32 ? 0 : 2); });
  const msg = ui.until > performance.now() ? ui.msg : S.hint || (ctx ? voices[sel].name : 'PRESS PLAY, OR A KEY FROM A TO L'); S.text(msg, 12, 345, ui.until > performance.now() ? 5 : 3);
  keyboard(); if (mic) micBox(); S.end();
}
S.refresh = draw;
function frame() { draw(); requestAnimationFrame(frame); }

// ---- keys
const ROW = 'awsedftgyhujkolp';
addEventListener('keydown', e => {
  const k = e.key.toLowerCase(); if ((e.metaKey || e.ctrlKey) && k === 'z') { e.preventDefault(); return undo(); }
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  if (mic) { if (k === 'escape') endMic(); return; }
  if (k === ' ') { e.preventDefault(); if (!e.repeat) play(); } else if (k >= '1' && k <= '6') page = +k - 1;
  else if (k === 'z' || k === 'x') { ui.oct = clamp(ui.oct + (k === 'x' ? 1 : -1), -2, 2); say('OCTAVE ' + (4 + ui.oct)); }
  else if (k === 'arrowdown' || k === 'arrowup') { e.preventDefault(); pick((sel + (k === 'arrowdown' ? 1 : voices.length - 1)) % voices.length); }
  else if ((k === 'arrowleft' || k === 'arrowright') && (page === 1 || page === 2)) { ui.seg = clamp(ui.seg + (k === 'arrowright' ? 1 : -1), 0, 127); }
  else if (ROW.includes(k) && !e.repeat) press(e.code, 60 + ui.oct * 12 + ROW.indexOf(k));
});
addEventListener('keyup', e => { if (held.has(e.code)) lift(e.code); });
addEventListener('blur', () => { for (const k of [...held.keys()]) lift(k); });
async function midi() {
  await wake();
  try { const m = await navigator.requestMIDIAccess(), hook = () => { let n = 0; for (const i of m.inputs.values()) { n++; i.onmidimessage = ({ data: [st, a, b] }) => { const c = st & 0xf0; if (c === 0x90 && b) press('m' + a, a, b / 127); else if (c === 0x80 || c === 0x90) lift('m' + a); }; } return n; }; m.onstatechange = hook; const n = hook(); say(n ? `LISTENING TO ${n} MIDI INPUT${n > 1 ? 'S' : ''}` : 'NO KEYBOARD YET. PLUG ONE IN'); } catch { say('NO MIDI IN THIS BROWSER, OR IT WAS NOT ALLOWED'); }
}
// Whole-number scaling when there is room, so pixels stay square.
const fit = () => {
  const small = innerWidth < 760 || innerHeight < 500; document.body.classList.toggle('small', small);
  const r = devicePixelRatio || 1, k = Math.min((innerWidth - (small ? 0 : 60)) / W, (innerHeight - (small ? 0 : 96)) / H), q = Math.floor(k * r) / r, z = !small && q >= 1 && q / k > 0.72 ? q : k;
  S.cv.style.width = W * z + 'px'; S.cv.style.height = H * z + 'px';
};
addEventListener('resize', fit); fit();
if (/^#[1-6]$/.test(location.hash)) page = +location.hash[1] - 1;
requestAnimationFrame(frame);
