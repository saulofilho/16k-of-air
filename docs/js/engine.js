// Eight voice cards. Each one is a small sampler of its own: 16,384 bytes of
// 8-bit wave, a clock that runs faster for higher notes, an 8-bit envelope,
// an 8-bit volume and a 4-pole low-pass filter.
//
// The clock and filter numbers follow the CMI-01A card as documented by MAME
// (see THIRD-PARTY.md). The code here is written for this study.

export const SEGS = 128, SEG = 128, WAVE = SEGS * SEG, CARDS = 8, STEPS = 16;
export const CLOCK = 34291712 / 512;      // 66976 Hz: 128 samples of the C above middle C

// The card can only play 1024 speeds in each octave. The octave also moves the filter.
export function cardClock(hz) {
  let oct = Math.floor(Math.log2(hz / CLOCK)) + 8;
  let p = Math.round((hz / (CLOCK * 2 ** (oct - 8)) - 1) * 1024);
  if (p > 1023) { p = 0; oct++; }
  oct = Math.max(0, Math.min(11, oct));
  return { hz: CLOCK * 2 ** (oct - 8) * (1 + p / 1024), oct };
}
export const cutoff = (oct, latch) => Math.min(14000, 6410 * 1.02162 ** (oct * 32 + latch - 256));

// Two fixed-Q second-order stages, warped to be right at the cutoff.
export function filterCoefs(fc, fs) {
  const f0 = fc * 0.916, zc = 2 * Math.PI * f0 / Math.tan(Math.PI * f0 / fs);
  const stage = (a, w) => {
    const x = zc * zc / (w * w), y = a / w * zc, k = x + y + 1;
    return [1 / k, (2 - 2 * x) / k, (x - y + 1) / k];
  };
  const w = 2 * Math.PI * fc;
  return [...stage(1.81659021245849, w), ...stage(1.48323969741913, w * 1.22474487139159)];
}

export const defaults = () => ({
  mode: 'cycle',      // cycle: one segment is one period. sample: play straight through
  base: 16744,        // sample mode: clock for middle C
  tune: 0, attack: 0.01, release: 0.2, level: 0.8, filter: 60,
  loop: true, from: 0, to: 127, sweep: 2, vibD: 0, vibS: 5, pan: 0, room: 0.15,
});

class Card {
  constructor() {
    this.on = false; this.held = false; this.env = 0; this.voice = -1; this.note = 60;
    this.z = new Float64Array(4); this.k = [1, 0, 0, 1, 0, 0]; this.age = 0; this.track = false;
    this.seg = 0; this.lsb = 0; this.frac = 0; this.cur = 0; this.t = 0; this.oct = -1; this.latch = -1;
  }
}

export class Engine {
  constructor(sr) {
    this.sr = sr; this.fs = sr * 2;
    this.voices = []; this.cards = Array.from({ length: CARDS }, () => new Card());
    this.song = null; this.playing = false; this.whole = false;
    this.pos = 0; this.step = -1; this.wait = 0; this.count = 0; this.master = 0.8;
    this.offs = new Array(CARDS).fill(0); this.stamp = 0; this.ended = false; this.once = false;
    this.hL = new Float64Array(8); this.hR = new Float64Array(8); this.hi = 0;
    this.room = [1557, 1949, 2389, 2917].map(n => ({ b: new Float32Array(Math.round(n * sr / 44100)), i: 0, lp: 0 }));
  }
  setVoice(i, wave, p) { this.voices[i] = { wave, p }; }

  noteOn(voice, note, vel = 1, index = -1) {
    const v = this.voices[voice]; if (!v) return -1;
    const track = index >= 0;
    if (!track) {                         // live playing borrows whatever card is free
      let best = Infinity;
      this.cards.forEach((c, i) => {
        const cost = (c.on ? 1e9 : 0) + (c.track && c.held ? 1e9 : 0) + c.age - i * 1e-3;
        if (cost < best) { best = cost; index = i; }
      });
    }
    const c = this.cards[index];
    c.on = c.held = true; c.track = track; c.voice = voice; c.note = note; c.vel = vel;
    c.age = ++this.stamp; c.seg = 0; c.lsb = 0; c.frac = 0; c.t = 0; c.env = v.p.attack < 0.002 ? 1 : 0;
    c.cur = v.wave[0]; c.oct = -1; c.dir = 1;
    this.tune(c, v.p);
    return index;
  }
  noteOff(index, note) {
    const c = this.cards[index]; if (c && c.on && (note === undefined || c.note === note)) c.held = false;
  }
  silence() { for (const c of this.cards) c.held = false; this.offs.fill(0); }

  tune(c, p) {
    const vib = p.vibD ? p.vibD / 100 * Math.sin(2 * Math.PI * p.vibS * c.t) * Math.min(1, c.t * 2) : 0;
    const semis = c.note - 60 + p.tune + vib;
    const k = cardClock((p.mode === 'cycle' ? CLOCK / 2 : p.base) * 2 ** (semis / 12));
    c.inc = k.hz / this.fs;
    if (k.oct !== c.oct || p.filter !== c.latch) {
      c.oct = k.oct; c.latch = p.filter;
      c.k = filterCoefs(cutoff(k.oct, p.filter), this.fs);
    }
  }

  // Next byte of the wave. Segments only change at their end, as on the card.
  next(c, v) {
    if (++c.lsb === SEG) {
      c.lsb = 0; const p = v.p;
      const a = Math.min(p.from, p.to), b = Math.max(p.from, p.to);
      if (p.mode === 'sample') {
        c.seg++;
        if (p.loop && c.seg > b) c.seg = a;
        else if (c.seg >= SEGS) { c.on = false; c.cur = 0; c.seg = 127; return; }
      } else {
        let s = Math.floor(c.t / Math.max(0.02, p.sweep) * SEGS);
        if (p.loop && s > b) {            // back and forth, so there is no jump
          const n = b - a; s = n ? (s - b) % (2 * n) : 0; s = s <= n ? b - s : a + s - n;
        }
        c.seg = Math.min(127, s);
      }
    }
    c.cur = v.wave[c.seg * SEG + c.lsb];
  }

  tick() {                                // one step of the pattern
    const s = this.song; if (!s) return;
    this.step++;
    if (this.step >= STEPS) {
      this.step = 0;
      if (this.whole) {
        this.pos++;
        if (this.pos >= s.chain.length) { this.pos = 0; if (this.once) { this.ended = true; this.playing = false; this.silence(); return; } }
      }
    }
    const pat = s.pats[this.whole ? s.chain[this.pos] : s.pat];
    for (let t = 0; t < CARDS; t++) {
      if (this.offs[t] > 0 && --this.offs[t] === 0) this.noteOff(t);
      const n = pat[t][this.step];
      if (n && !s.mute[t]) { this.noteOn(s.cards[t], n.n, n.v, t); this.offs[t] = n.l; }
    }
    const base = 60 / s.bpm / 4 * this.sr;
    this.wait += base * (this.step % 2 ? 1 - s.swing : 1 + s.swing);
  }
  play(on, whole = false, pos = 0) {
    this.playing = on; this.whole = whole; this.pos = pos; this.step = -1; this.wait = 0; this.ended = false;
    this.silence();
  }

  render(L, R) {
    const n = L.length, dt = 1 / this.fs;
    for (let i = 0; i < n; i++) {
      if (this.playing) { while (this.playing && this.wait <= 0) this.tick(); this.wait--; }
      const slow = (this.count++ & 63) === 0;
      let send = 0;
      for (let o = 0; o < 2; o++) {
        let l = 0, r = 0;
        for (const c of this.cards) {
          if (!c.on && c.env === 0) continue;
          const v = this.voices[c.voice]; if (!v) continue;
          const p = v.p;
          if (slow && !o) this.tune(c, p);
          c.t += dt;
          // The converter holds each byte. Average what it held during this instant.
          let left = c.inc, sum = 0;
          while (left > 0) {
            const take = Math.min(1 - c.frac, left);
            sum += c.cur * take; c.frac += take; left -= take;
            if (c.frac >= 1 - 1e-12) { c.frac = 0; if (c.on) this.next(c, v); }
          }
          if (!c.on) { c.held = false; c.env = Math.max(0, c.env - dt / 0.004); }
          else if (c.held) c.env = Math.min(1, c.env + dt / Math.max(0.001, p.attack));
          else {
            c.env -= dt * (c.env * 4 + 0.15) / Math.max(0.005, p.release);
            if (c.env <= 0) { c.env = 0; c.on = false; }
          }
          const amp = Math.floor(c.env * 255) * Math.floor(p.level * c.vel * 255) / 65025;
          const x = sum / c.inc / 128 * amp, k = c.k, z = c.z;
          const y1 = k[0] * x + z[0]; z[0] = 2 * k[0] * x - k[1] * y1 + z[1]; z[1] = k[0] * x - k[2] * y1;
          const y = k[3] * y1 + z[2]; z[2] = 2 * k[3] * y1 - k[4] * y + z[3]; z[3] = k[3] * y1 - k[5] * y;
          c.out = y;
          l += y * Math.min(1, 1 - p.pan); r += y * Math.min(1, 1 + p.pan);
          send += y * p.room * 0.5;
        }
        const h = this.hi = (this.hi + 1) & 7;
        this.hL[h] = l; this.hR[h] = r;
      }
      const h = this.hi, half = b => (16 * b[(h - 3) & 7] + 9 * (b[(h - 2) & 7] + b[(h - 4) & 7]) - b[h] - b[(h - 6) & 7]) / 32;
      // A small room. The one thing here the old cards did not have.
      const q = this.room.map(d => d.b[d.i]), s = (q[0] + q[1] + q[2] + q[3]) / 2;
      for (let j = 0; j < 4; j++) {
        const d = this.room[j]; d.lp += (q[j] - s - d.lp) * 0.45;
        d.b[d.i] = send * (j & 1 ? -1 : 1) + d.lp * 0.86; if (++d.i === d.b.length) d.i = 0;
      }
      const sat = x => Math.tanh(x * this.master * 0.62);
      L[i] = sat(half(this.hL) + q[0] + q[2]); R[i] = sat(half(this.hR) + q[1] + q[3]);
    }
  }
}
