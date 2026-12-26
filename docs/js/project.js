// The whole desk as text: in the browser's storage, or in a file you keep.
import { CARDS, STEPS, WAVE, defaults } from './engine.js';

const b64 = a => { let s = ''; const u = new Uint8Array(a.buffer, a.byteOffset, a.byteLength); for (let i = 0; i < u.length; i += 8192) s += String.fromCharCode(...u.subarray(i, i + 8192)); return btoa(s); };
const un64 = s => Uint8Array.from(atob(s), c => c.charCodeAt(0));

export const pack = d => JSON.stringify({ kind: '16k-of-air', version: 1, sel: d.sel, master: d.master, song: d.song,
  voices: d.voices.map(v => ({ name: v.name, p: v.p, wave: b64(v.wave), harm: v.harm && b64(Uint8Array.from(v.harm, x => Math.round(Math.sqrt(x) * 255))) })) });

// Files come from anywhere, so every number is checked and held in range. Throws if it is not ours.
export function unpack(text) {
  const d = JSON.parse(text), num = (x, lo, hi, or) => Number.isFinite(x) ? Math.max(lo, Math.min(hi, x)) : or, int = (...a) => Math.round(num(...a));
  const range = { base: [1000, 48000], tune: [-24, 24], attack: [0, 3], release: [0.01, 6], level: [0, 1], filter: [0, 255], from: [0, 127], to: [0, 127], sweep: [0.05, 20], vibD: [0, 100], vibS: [1, 10], pan: [-1, 1], room: [0, 1] };
  if (!d.voices.length || d.voices.length > 24 || d.song.pats.length !== 8) throw new Error('not a project');
  const voices = d.voices.map(v => {
    const wave = new Int8Array(un64(v.wave).buffer), harm = v.harm ? Float32Array.from(un64(v.harm), x => (x / 255) ** 2) : null, p = defaults();
    if (wave.length !== WAVE || harm && harm.length !== 4096) throw new Error('not a voice');
    for (const k in range) p[k] = num(v.p?.[k], ...range[k], p[k]);
    for (const k of ['filter', 'from', 'to']) p[k] = Math.round(p[k]);
    p.mode = v.p?.mode === 'sample' ? 'sample' : 'cycle'; p.loop = !!v.p?.loop;
    return { name: String(v.name).toUpperCase().slice(0, 14) || 'SOUND', wave, harm, p, rev: 0 };
  });
  const s = d.song, each = (n, f) => Array.from({ length: n }, (_, i) => f(i));
  const chain = (Array.isArray(s.chain) ? s.chain : []).slice(0, 26).map(x => int(x, 0, 7, 0));
  return { voices, sel: int(d.sel, 0, voices.length - 1, 0), master: num(d.master, 0, 1, 0.8), song: {
    bpm: int(s.bpm, 50, 200, 104), swing: num(s.swing, 0, 0.4, 0), pat: int(s.pat, 0, 7, 0), chain: chain.length ? chain : [0],
    mute: each(CARDS, i => !!s.mute?.[i]), cards: each(CARDS, i => int(s.cards?.[i], 0, voices.length - 1, 0)),
    pats: s.pats.map(p => each(CARDS, t => each(STEPS, i => { const n = p?.[t]?.[i]; return n ? { n: int(n.n, 24, 96, 60), l: int(n.l, 1, STEPS, 1), v: num(n.v, 0.1, 1, 0.9) } : null; }))),
  } };
}

// Waits for a sound, keeps it with the 15 ms before it, and stops when it is over or the 16K are full.
export class Take {
  constructor(sr) { this.sr = sr; this.pre = new Float32Array(Math.round(sr * 0.015)); this.buf = []; this.on = false; this.peak = 0; this.floor = 0.004; this.heard = 0; this.quiet = 0; this.length = 0; }
  add(block) {                            // true when the take is complete
    let pk = 0; for (const x of block) pk = Math.max(pk, Math.abs(x)); this.peak = Math.max(pk, this.peak * 0.9); this.heard += block.length;
    if (!this.on) {
      // The first moments measure the room. After that, a sound must stand clear of it.
      if (this.heard > this.sr * 0.3 && pk > Math.max(0.02, this.floor * 4)) { this.on = true; this.buf.push(this.pre); this.length = this.pre.length; }
      else { this.floor = Math.max(pk, this.floor * 0.995); const all = new Float32Array(this.pre.length + block.length); all.set(this.pre); all.set(block, this.pre.length); this.pre = all.slice(-this.pre.length); return false; }
    }
    this.buf.push(block); this.length += block.length; this.top = Math.max(this.top || 0, pk);
    this.quiet = pk < Math.max(this.floor * 1.5, this.top * 0.03) ? this.quiet + block.length : 0;
    return this.quiet > this.sr * 0.25 || this.length >= this.sr * 1.8;
  }
  data() { const d = new Float32Array(this.length); let i = 0; for (const b of this.buf) { d.set(b, i); i += b.length; } return d.slice(0, this.length - Math.max(0, this.quiet - Math.round(this.sr * 0.03))); }
}
