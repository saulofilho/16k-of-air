// The sounds and the song that come with it. All made here, from arithmetic.
import { SEGS, WAVE, defaults, STEPS, CARDS } from './engine.js';
import { HARMS, compute } from './voice.js';

let seed = 7;
const rnd = () => { seed = (seed * 16807) % 2147483647; return seed / 1073741823.5 - 1; };
const bump = (x, c, w) => Math.exp(-(((x - c) / w) ** 2));

function drawn(name, p, fn) {
  const harm = new Float32Array(HARMS * SEGS); let top = 0;
  for (let h = 0; h < HARMS; h++) for (let s = 0; s < SEGS; s++) top = Math.max(top, harm[h * SEGS + s] = Math.max(0, fn(h + 1, s / 127)));
  for (let i = 0; i < harm.length; i++) harm[i] /= top;
  return { name, wave: compute(harm), harm, p: { ...defaults(), ...p }, rev: 0 };
}
function struck(name, base, p, fn) {
  const f = new Float32Array(WAVE); let peak = 0;
  for (let i = 0; i < WAVE; i++) { f[i] = fn(i / base, i); peak = Math.max(peak, Math.abs(f[i])); }
  const fade = i => p.loop ? 1 : Math.min(1, (WAVE - i) / 600);
  return { name, wave: Int8Array.from(f, (x, i) => Math.round(x / peak * 127 * fade(i))), harm: null, rev: 0,
    p: { ...defaults(), mode: 'sample', base, loop: false, attack: 0, filter: 120, room: 0.1, ...p } };
}
const TAU = Math.PI * 2, C = 261.625565;

export function makeVoices() {
  seed = 7;
  const lp = () => { let y = 0; return (x, a) => (y += (x - y) * a); };
  const bp = () => { let a = 0, b = 0; return (x, f, q, sr) => { const g = TAU * f / sr; a += g * (x - a / q - b); b += g * a; return a; }; };
  const bottle = bp(), bottle2 = bp(), snr = lp(), clap = bp(), hatA = lp(), wood = bp(), hit = lp();
  // Mouth shapes: ah, then oo, then ah again.
  const mouth = (h, x) => {
    const f = h * C, m = 0.5 - 0.5 * Math.cos(TAU * x);
    const f1 = 760 - 420 * m, f2 = 1180 - 420 * m;
    return (bump(f, f1, 190) + 0.6 * bump(f, f2, 220) + 0.16 * bump(f, 2700, 420) + 0.09 * bump(f, 3500, 500)) + 0.25 / h ** 1.4;
  };
  const chord = [130.81, 155.56, 196, 233.08, 261.63, 311.13, 392, 523.25, 65.41];
  return [
    drawn('PAPER CHOIR', { attack: 0.09, release: 0.45, sweep: 3.4, vibD: 14, vibS: 5.1, filter: 38, room: 0.4 }, mouth),
    drawn('DRY STRINGS', { attack: 0.07, release: 0.3, sweep: 2.6, vibD: 10, vibS: 5.6, filter: 28, room: 0.3 },
      (h, x) => (1 / h) * (0.55 + 0.45 * Math.cos(h * (0.9 + x * 2.2)) ** 2) * (h > 1 ? 1 : 0.8)),
    drawn('SLOW REED', { attack: 0.05, release: 0.25, sweep: 1.8, from: 40, filter: 16 },
      (h, x) => (h % 2 ? 1 : 0.18) / h ** (2.1 - 1.5 * Math.sin(x * Math.PI))),
    drawn('GLASS BOWL', { attack: 0, release: 0.9, sweep: 2.4, loop: false, filter: 50, room: 0.45 },
      (h, x) => ({ 1: 1, 3: 0.55, 6: 0.4, 11: 0.26, 17: 0.15 }[h] || 0) * Math.exp(-x * (1 + h * 0.45))),
    drawn('RUBBER BASS', { attack: 0.002, release: 0.12, sweep: 0.55, loop: false, filter: 44, room: 0.03, level: 0.95 },
      (h, x) => Math.exp(-x * (0.9 + h * 0.3)) / h ** 0.75 * (h % 3 ? 1 : 0.55)),
    drawn('SMALL TINE', { attack: 0, release: 0.5, sweep: 1.3, loop: false, filter: 46, room: 0.25 },
      (h, x) => ({ 1: 1, 2: 0.3, 4: 0.5, 9: 0.3, 14: 0.2 }[h] || 0) * Math.exp(-x * (1.6 + h * 0.5))),
    struck('BLOWN BOTTLE', 16744, { attack: 0.03, release: 0.18, loop: true, from: 64, to: 127, vibD: 9, filter: 52, room: 0.4 }, (t, i) => {
      const n = rnd(), a = Math.min(1, t * 14), puff = Math.exp(-t * 22) * 1.3;
      return a * (Math.sin(TAU * i / 64) + 0.2 * Math.sin(TAU * i / 32) + 0.07 * Math.sin(TAU * i * 3 / 64)) * 0.8
        + bottle(n, 540, 5, 16744) * (0.3 + puff) + bottle2(n, 1900, 2, 16744) * (0.12 + puff * 0.7);
    }),
    struck('BIG ROOM HIT', 15000, { release: 0.4, filter: 112, room: 0.5, level: 0.9 }, t => {
      let s = 0; for (const [i, f] of chord.entries()) for (const d of [-0.006, 0.005]) { const x = f * (1 + d) * (t + i * 0.0007); s += 2 * (x - Math.floor(x + 0.5)); }
      return hit(s * 0.3 + rnd() * 1.6 * Math.exp(-t * 30), 0.14 + 0.7 * Math.exp(-t * 9)) * Math.exp(-t * 3.6) * Math.min(1, t * 400)
        + 1.2 * Math.sin(TAU * (48 * t + 5 * (1 - Math.exp(-t * 26)))) * Math.exp(-t * 7);
    }),
    struck('SHOEBOX KICK', 24000, { filter: 84, room: 0.05, level: 1 }, t =>
      Math.tanh(1.7 * Math.sin(TAU * (47 * t + 5.2 * (1 - Math.exp(-t * 34))))) * Math.exp(-t * 7.5) + rnd() * 0.35 * Math.exp(-t * 190)),
    struck('GATED SNARE', 24000, { filter: 112, room: 0.35, level: 0.9 }, t => {
      const gate = t < 0.24 ? 1 : Math.exp(-(t - 0.24) * 60);
      return (Math.sin(TAU * (182 * t + 1.1 * (1 - Math.exp(-t * 60)))) * Math.exp(-t * 17) + snr(rnd(), 0.62) * (0.9 * Math.exp(-t * 14) + 0.42)) * gate;
    }),
    struck('TIN HAT', 30000, { filter: 170, room: 0.05, level: 0.45 }, t => {
      const n = rnd(), m = [3170, 4210, 5430, 6790, 8350].reduce((s, f) => s + Math.sign(Math.sin(TAU * f * t)), 0) * 0.16, x = n * 0.7 + m;
      return (x - hatA(x, 0.6)) * Math.exp(-t * 42);
    }),
    struck('KNUCKLES', 24000, { filter: 100, room: 0.25, level: 0.8 }, t => {
      const e = [0, 0.011, 0.023].reduce((s, d) => s + (t >= d ? Math.exp(-(t - d) * 230) : 0), 0) + (t > 0.03 ? 0.5 * Math.exp(-(t - 0.03) * 28) : 0);
      return clap(rnd() * e, 1350, 2.2, 24000) + wood(t < 0.001 ? 1 : 0, 640, 18, 24000) * 0.8;
    }),
  ];
}

const V = { choir: 0, strings: 1, bass: 4, bottle: 6, hit: 7, kick: 8, snare: 9, hat: 10 };
export const emptyPattern = () => Array.from({ length: CARDS }, () => new Array(STEPS).fill(null));

export function makeSong() {
  const pats = Array.from({ length: 8 }, emptyPattern);
  const put = (p, t, s, n, l = 1, v = 1) => { pats[p][t][s] = { n, l, v }; };
  const beat = (p, fill) => {
    for (const s of [0, 3, 6, 10]) put(p, 0, s, 60, 1, s ? 0.78 : 1);
    for (const s of [4, 12]) put(p, 1, s, 60, 4, 1);
    for (let s = 0; s < 16; s += 2) put(p, 2, s, 60 + (s % 4 ? 2 : 0), 1, s % 4 ? 0.95 : 0.55);
    if (fill) { put(p, 1, 14, 58, 1, 0.6); put(p, 1, 15, 55, 1, 0.8); }
  };
  // Four bars: D minor, B flat, F, C. Then the same with a tune on top.
  const bars = [[38, 65, 69], [34, 62, 65], [41, 60, 69], [36, 64, 67]];
  const tune = [
    [[0, 74, 3], [3, 77, 3], [6, 76, 2], [8, 72, 4], [13, 69, 3]],
    [[0, 70, 6], [8, 74, 2], [10, 72, 2], [12, 69, 4]],
    [[0, 72, 3], [3, 76, 3], [6, 77, 4], [11, 81, 5]],
    [[0, 79, 6], [7, 76, 2], [9, 74, 2], [11, 72, 5]],
  ];
  bars.forEach(([b, x, y], i) => {
    for (const p of [i, i + 4]) {
      beat(p, i === 3);
      for (const [s, up] of [[0, 0], [3, 0], [6, 12], [8, 0], [11, 7], [14, 12]]) put(p, 4, s, b + up, 2, up ? 0.75 : 1);
      put(p, 5, 0, x, 15, 0.7); put(p, 6, 0, y, 15, 0.55);
    }
    for (const [s, n, l] of tune[i]) put(i + 4, 7, s, n, l, 0.8);
  });
  put(0, 3, 0, 62, 6, 0.8); put(4, 3, 0, 62, 6, 0.9); put(6, 3, 14, 65, 2, 0.6);
  return { bpm: 104, swing: 0, pat: 4, pats, chain: [0, 1, 2, 3, 4, 5, 6, 7], mute: new Array(CARDS).fill(false),
    cards: [V.kick, V.snare, V.hat, V.hit, V.bass, V.choir, V.strings, V.bottle] };
}
