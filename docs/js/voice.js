// What can be done to a voice: draw it with harmonics, take it apart, open and save files.
import { SEGS, SEG, WAVE, defaults } from './engine.js';
export const HARMS = 32;
const SIN = Float32Array.from({ length: SEG }, (_, i) => Math.sin(2 * Math.PI * i / SEG));
const COS = Float32Array.from({ length: SEG }, (_, i) => Math.cos(2 * Math.PI * i / SEG));
const clip8 = x => Math.max(-128, Math.min(127, Math.round(x)));

export const blank = (name = 'NEW VOICE') => ({ name, wave: new Int8Array(WAVE), harm: null, p: defaults(), rev: 0 });

// Every sine starts at zero, so neighbouring segments always meet at zero.
export function compute(harm) {
  const f = new Float32Array(WAVE); let peak = 0;
  for (let h = 0; h < HARMS; h++) for (let s = 0; s < SEGS; s++) {
    const a = harm[h * SEGS + s]; if (!a) continue;
    for (let i = 0, k = 0; i < SEG; i++, k = (k + h + 1) & 127) f[s * SEG + i] += a * SIN[k];
  }
  for (const x of f) peak = Math.max(peak, Math.abs(x));
  return Int8Array.from(f, x => peak ? clip8(x / peak * 127) : 0);
}
// Keeps the level of each harmonic and drops its phase, so the shape can change.
export function analyse(wave) {
  const harm = new Float32Array(HARMS * SEGS); let top = 0;
  for (let s = 0; s < SEGS; s++) for (let h = 0; h < HARMS; h++) {
    let a = 0, b = 0;
    for (let i = 0, k = 0; i < SEG; i++, k = (k + h + 1) & 127) { const x = wave[s * SEG + i]; a += x * SIN[k]; b += x * COS[k]; }
    const m = harm[h * SEGS + s] = Math.hypot(a, b); top = Math.max(top, m);
  }
  return top ? harm.map(x => x / top) : harm;
}

// Any sound, squeezed to 16,384 bytes. Short sounds keep a faster clock.
export function squeeze(data, rate) {
  let a = 0, b = data.length; const gate = 0.004;
  while (a < b && Math.abs(data[a]) < gate) a++;
  while (b > a && Math.abs(data[b - 1]) < gate) b--;
  if (b - a < 16) throw new Error('THE SOUND IS SILENT');
  const base = Math.max(9000, Math.min(32000, WAVE / ((b - a) / rate)));
  const step = rate / base, f = new Float32Array(WAVE); let peak = 0;
  for (let i = 0; i < WAVE; i++) {
    const x = a + i * step; let s = 0;
    if (step > 1) { const n = Math.ceil(step); for (let j = 0; j < n; j++) s += data[Math.floor(x + j)] ?? 0; s /= n; }
    else { const k = Math.floor(x), t = x - k; s = (data[k] ?? 0) * (1 - t) + (data[k + 1] ?? 0) * t; }
    f[i] = x < b ? s : 0; peak = Math.max(peak, Math.abs(f[i]));
  }
  const end = Math.min(WAVE, (b - a) / step);
  for (let i = 0; i < 400; i++) { const k = Math.floor(end) - 1 - i; if (k >= 0) f[k] *= i / 400; }
  return { wave: Int8Array.from(f, x => clip8(x / peak * 127)), base };
}

const sampled = (wave, base = 16744) => ({ wave, p: { ...defaults(), mode: 'sample', base, loop: false, attack: 0, filter: 120 } });
const int16 = (dv, at, n) => Float32Array.from({ length: n }, (_, i) => dv.getInt16(at + i * 2, true) / 32768);

// Voice files. Returns null when it is some other kind of file.
export function readVoice(buf, file) {
  const u = new Uint8Array(buf), dv = new DataView(buf), ext = file.split('.').pop().toLowerCase();
  if (u.length > 17 && String.fromCharCode(...u.slice(0, 4)) === 'QBVC') {
    const n = Math.min(dv.getUint32(13, true), (u.length - 17) >> 1), s = squeeze(int16(dv, 17, n), 44100);
    return sampled(s.wave, s.base);
  }
  if (ext === 'vcd') {
    if (u.length === WAVE) return sampled(new Int8Array(buf.slice(0)));
    const s = squeeze(int16(dv, 0, u.length >> 1), 44100); return sampled(s.wave, s.base);
  }
  if (ext === 'vc' && u.length >= 0x1500 + WAVE)
    return sampled(Int8Array.from(u.subarray(0x1500, 0x1500 + WAVE), x => x - 128));
  return null;
}

export function wavFile(L, R, sr) {
  const n = L.length, b = new DataView(new ArrayBuffer(44 + n * 4));
  const str = (o, s) => [...s].forEach((c, i) => b.setUint8(o + i, c.charCodeAt(0)));
  str(0, 'RIFF'); b.setUint32(4, 36 + n * 4, true); str(8, 'WAVEfmt '); b.setUint32(16, 16, true);
  b.setUint16(20, 1, true); b.setUint16(22, 2, true); b.setUint32(24, sr, true); b.setUint32(28, sr * 4, true);
  b.setUint16(32, 4, true); b.setUint16(34, 16, true); str(36, 'data'); b.setUint32(40, n * 4, true);
  for (let i = 0; i < n; i++) { b.setInt16(44 + i * 4, L[i] * 32767, true); b.setInt16(46 + i * 4, R[i] * 32767, true); }
  return b.buffer;
}
