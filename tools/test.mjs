import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { Engine, WAVE, CLOCK, cardClock, cutoff, defaults } from '../docs/js/engine.js';
import { analyse, compute, readVoice, squeeze, wavFile, HARMS } from '../docs/js/voice.js';
import { makeVoices, makeSong } from '../docs/js/factory.js';
const SR = 48000, ok = m => console.log('ok  ' + m);

// Clock: C is exact, every other note is within two cents (1024 speeds an octave).
for (let n = 24; n <= 96; n++) { const hz = CLOCK / 2 * 2 ** ((n - 60) / 12); assert(Math.abs(1200 * Math.log2(cardClock(hz).hz / hz)) < 1); }
assert.equal(cardClock(CLOCK).hz, CLOCK); assert(Math.abs(CLOCK / 128 - 523.25) < 0.01); ok('notes are in tune to within a cent');
assert(cutoff(7, 20) < cutoff(8, 20) && cutoff(9, 255) === 14000); ok('the filter follows the octave');

const level = (buf, f) => { let a = 0, b = 0; buf.forEach((x, i) => { a += x * Math.sin(2 * Math.PI * f * i / SR); b += x * Math.cos(2 * Math.PI * f * i / SR); }); return 2 * Math.hypot(a, b) / buf.length; };
const run = (e, s) => { const L = new Float32Array(Math.round(s * SR)), R = L.slice(); e.render(L, R); return [L, R]; };
const sine = new Float32Array(HARMS * 128); sine.fill(1, 0, 128);
const tone = (filter, note = 60) => { const e = new Engine(SR); e.setVoice(0, compute(sine), { ...defaults(), attack: 0, filter, room: 0 }); e.noteOn(0, note); return run(e, 1)[0]; };
const mid = tone(255); assert(level(mid, 261.6256) > 20 * level(mid, 523.25)); ok('one harmonic plays as one clean tone');
const low = tone(255, 36), dull = tone(0, 36), img = 65.406 * 127;
assert(level(low, img) > 3 * level(dull, img)); ok('a low note leaves converter images, and the filter removes them');

const v = makeVoices(); assert.equal(v.length, 12);
for (const x of v) { assert.equal(x.wave.length, WAVE); assert(Math.max(...x.wave) > 90 || Math.min(...x.wave) < -90, x.name); }
const h = analyse(v[0].wave); let err = 0; h.forEach((x, i) => err = Math.max(err, Math.abs(x - v[0].harm[i]))); assert(err < 0.03); ok('taking a voice apart finds the harmonics it was made of');
assert.deepEqual(readVoice(v[0].wave.buffer.slice(0), 'A.VCD').wave, v[0].wave); assert.equal(readVoice(new ArrayBuffer(50), 'a.wav'), null);
const sq = squeeze(Float32Array.from({ length: 96000 }, (_, i) => Math.sin(i / 10)), SR); assert(sq.base >= 9000 && Math.max(...sq.wave) >= 120); ok('files open');

for (const [i, x] of v.entries()) {
  const e = new Engine(SR); v.forEach((y, j) => e.setVoice(j, y.wave, y.p)); e.noteOn(i, 60); const [a] = run(e, 0.8); e.silence(); const [b] = run(e, 5);
  const pk = a.reduce((m, s) => Math.max(m, Math.abs(s)), 0); assert(pk > 0.08 && pk < 1, x.name + pk); assert(b.slice(-4800).every(s => Math.abs(s) < 1e-3), x.name + ' rings');
}
ok('all twelve voices sound and stop');

const e = new Engine(SR); v.forEach((y, j) => e.setVoice(j, y.wave, y.p)); e.song = makeSong(); e.once = true; e.play(true, true);
const t0 = performance.now(); let secs = 8 * 4 * 60 / 104; const [L, R] = run(e, secs + 1.5), ms = performance.now() - t0;
const pk = L.reduce((m, s) => Math.max(m, Math.abs(s)), 0), rms = Math.sqrt(L.reduce((m, s) => m + s * s, 0) / L.length);
assert(e.ended && L.every(Number.isFinite) && pk < 0.99); ok(`song: peak ${pk.toFixed(2)} rms ${rms.toFixed(3)}, ${(secs * 1000 / ms).toFixed(0)}x faster than real time`);
if (process.argv[2]) writeFileSync(process.argv[2], Buffer.from(wavFile(L, R, SR)));
for (const f of process.argv.slice(3)) { const b = readFileSync(f), r = readVoice(b.buffer.slice(b.byteOffset, b.byteOffset + b.length), f); console.log(f.split('/').pop(), r && [r.wave.length, Math.round(r.p.base), Math.min(...r.wave), Math.max(...r.wave)]); }
