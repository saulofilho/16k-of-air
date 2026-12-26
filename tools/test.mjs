import assert from 'node:assert/strict';
import { readFileSync, writeFileSync } from 'node:fs';
import { Engine, WAVE, CLOCK, cardClock, cutoff, defaults } from '../docs/js/engine.js';
import { analyse, compute, readVoice, squeeze, wavFile, HARMS } from '../docs/js/voice.js';
import { makeVoices, makeSong } from '../docs/js/factory.js';
import { Take, pack, unpack } from '../docs/js/project.js';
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

const box = { voices: v, song: makeSong(), sel: 3, master: 0.5 }, back = unpack(pack(box));
assert.deepEqual(back.song, box.song); assert.deepEqual(back.voices[7].wave, v[7].wave); assert.deepEqual(back.voices.map(x => x.p), v.map(x => x.p)); assert.equal(back.sel, 3);
const bad = JSON.parse(pack(box)); bad.voices[0].p.sweep = 'x'; bad.voices[0].p.filter = 1e9; bad.song.cards[2] = 99; bad.song.pats[0][0][0] = { n: 1e6 }; bad.song.chain = [];
const fixed = unpack(JSON.stringify(bad)); assert.equal(fixed.voices[0].p.sweep, 2); assert.equal(fixed.voices[0].p.filter, 255); assert.equal(fixed.song.cards[2], 11); assert.deepEqual(fixed.song.pats[0][0][0], { n: 96, l: 1, v: 0.9 });
assert.throws(() => unpack('{"a":1}')); assert.throws(() => unpack('null')); ok('a project comes back the same, and a broken one is repaired or refused');

const hear = (sound, noise) => { const t = new Take(SR); let i = 0; for (; i < SR * 6; i += 128) { const b = Float32Array.from({ length: 128 }, (_, j) => (Math.random() * 2 - 1) * noise + sound((i + j) / SR - 1)); if (t.add(b)) return { t, at: i / SR, n: t.data().length / SR }; } return null; };
const knock = hear(t => t > 0 ? 0.6 * Math.sin(t * 2000) * Math.exp(-t * 20) : 0, 0.002), hum = hear(t => t > 0 ? 0.4 * Math.sin(t * 1500) : 0, 0.002);
assert(knock.n > 0.1 && knock.n < 0.5); assert(Math.abs(hum.n - 1.8) < 0.02); assert.equal(hear(() => 0, 0.01), null); assert(squeeze(knock.t.data(), SR).base > 9000); ok('the recorder waits, keeps the start, and stops by itself');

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
