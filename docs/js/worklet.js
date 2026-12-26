import { Engine } from './engine.js';
registerProcessor('cards', class extends AudioWorkletProcessor {
  constructor() {
    super(); const e = this.e = new Engine(sampleRate); this.n = 0; this.keys = new Map();
    this.port.onmessage = ({ data: m }) => {
      if (m.t === 'voice') e.setVoice(m.i, m.wave, m.p);
      else if (m.t === 'p') { if (e.voices[m.i]) e.voices[m.i].p = m.p; }
      else if (m.t === 'song') e.song = m.song;
      else if (m.t === 'on') { this.off(m.key); this.keys.set(m.key, [e.noteOn(m.v, m.n, m.vel), m.n]); }
      else if (m.t === 'off') this.off(m.key);
      else if (m.t === 'play') e.play(m.on, m.whole, m.pos);
      else if (m.t === 'master') e.master = m.x;
    };
  }
  off(key) { const k = this.keys.get(key); if (k) { this.e.noteOff(...k); this.keys.delete(key); } }
  process(_, [out]) {
    this.e.render(out[0], out[1] || new Float32Array(out[0].length));
    if (++this.n % 8 === 0) this.port.postMessage({
      step: this.e.playing ? this.e.step : -1, pos: this.e.pos, playing: this.e.playing,
      cards: this.e.cards.map(c => [c.on ? c.voice : -1, c.seg, c.env * (c.vel || 0)]),
    });
    return true;
  }
});
// Passes on what the microphone hears.
registerProcessor('ear', class extends AudioWorkletProcessor {
  process([input]) { if (input[0]) this.port.postMessage(input[0].slice()); return true; }
});
