// A 640 x 400 screen, a 5 x 7 font and a light pen. Everything on the page is drawn here.
export const W = 640, H = 400;
export const INK = ['#0d1114', '#1d262b', '#4a5a60', '#93a5a8', '#eaf2ec', '#ff5b22'];
const G = {
  A:'ehhvhhh',B:'uhhuhhu',C:'ehggghe',D:'uhhhhhu',E:'vgguggv',F:'vgguggg',G:'ehgnhhf',H:'hhhvhhh',I:'e44444e',J:'72222ic',K:'hikokih',L:'ggggggv',M:'hrllhhh',N:'hhpljhh',O:'ehhhhhe',P:'uhhuggg',Q:'ehhhlid',R:'uhhukih',S:'fgge11u',T:'v444444',U:'hhhhhhe',V:'hhhhha4',W:'hhhllla',X:'hha4ahh',Y:'hhha444',Z:'v1248gv',
  0:'ehjlphe',1:'4c4444e',2:'eh1248v',3:'v2421he',4:'26aiv22',5:'vgu11he',6:'68guhhe',7:'v124888',8:'ehhehhe',9:'ehhf12c',
  '.':'00000cc',',':'0000c48',':':'0cc0cc0','-':'000v000','+':'044v440','/':'01248g0','#':'aavavaa','%':'op248j3','(':'2488842',')':'8422248',"'":'c480000','!':'4444004','?':'eh12404','=':'00v0v00','>':'8421248','<':'248g842','*':'04lel40','&':'cik8lid',
};
for (const k in G) G[k] = [...G[k].replace(' ', '')].map(c => parseInt(c, 32));

export class Screen {
  constructor(canvas) {
    this.cv = canvas; canvas.width = W; canvas.height = H; this.g = canvas.getContext('2d', { alpha: false });
    this.zones = []; this.old = []; this.pen = { x: -9, y: -9, in: false }; this.grabs = new Map(); this.hint = ''; this.atlas = {};
    const at = e => { const r = canvas.getBoundingClientRect(); return [(e.clientX - r.left) / r.width * W, (e.clientY - r.top) / r.height * H]; };
    const hit = (x, y) => { for (let i = this.old.length; i--;) { const z = this.old[i]; if (x >= z.x && y >= z.y && x < z.x + z.w && y < z.y + z.h) return z; } };
    this.hit = hit;
    // Each finger holds its own thing. The page is redrawn first, so a press never meets an old button.
    canvas.addEventListener('pointerdown', e => {
      const [x, y] = at(e); Object.assign(this.pen, { x, y, in: true }); this.wake?.(); this.refresh?.();
      const z = hit(x, y); if (!z) return; e.preventDefault(); canvas.setPointerCapture(e.pointerId);
      this.grabs.set(e.pointerId, { z, x, y, px: x, py: y, moved: false }); z.fn({ x, y, x0: x, y0: y, down: true, first: true, px: x, py: y, id: e.pointerId });
    });
    canvas.addEventListener('pointermove', e => {
      const [x, y] = at(e), q = this.grabs.get(e.pointerId); Object.assign(this.pen, { x, y, in: true });
      if (q?.z.drag) { q.moved ||= Math.hypot(x - q.x, y - q.y) > 3; q.z.fn({ x, y, x0: q.x, y0: q.y, px: q.px, py: q.py, down: true, moved: q.moved, id: e.pointerId }); q.px = x; q.py = y; }
    });
    const up = e => { const q = this.grabs.get(e.pointerId); this.grabs.delete(e.pointerId); if (q?.z.drag) q.z.fn({ x: q.px, y: q.py, x0: q.x, y0: q.y, px: q.px, py: q.py, down: false, moved: q.moved, id: e.pointerId }); if (e.pointerType === 'touch') this.pen.in = false; };
    canvas.addEventListener('pointerup', up); canvas.addEventListener('pointercancel', up);
    canvas.addEventListener('pointerleave', () => { this.pen.in = false; });
    canvas.addEventListener('wheel', e => { const z = hit(...at(e)); if (z?.wheel) { e.preventDefault(); z.wheel(-Math.sign(e.deltaY)); } }, { passive: false });
  }
  begin() { this.zones = []; this.hint = ''; this.rect(0, 0, W, H, 0); this.over = this.pen.in ? this.hit(this.pen.x, this.pen.y) : null; if (this.over) this.hint = this.over.hint || ''; }
  end() {
    this.old = this.zones;
    if (!this.pen.in) return;
    const x = Math.round(this.pen.x), y = Math.round(this.pen.y), n = this.grabs.size ? 3 : 6;
    this.rect(x - n, y, n - 1, 1, 5); this.rect(x + 2, y, n - 1, 1, 5); this.rect(x, y - n, 1, n - 1, 5); this.rect(x, y + 2, 1, n - 1, 5);
  }
  zone(x, y, w, h, fn, o = {}) { this.zones.push({ x, y, w, h, fn, ...o }); }
  isOver(x, y, w, h) { const z = this.over; return !this.grabs.size && z && z.x === x && z.y === y && z.w === w && z.h === h; }
  rect(x, y, w, h, c) { this.g.fillStyle = INK[c]; this.g.fillRect(Math.round(x), Math.round(y), Math.round(w), Math.round(h)); }
  frame(x, y, w, h, c) { this.rect(x, y, w, 1, c); this.rect(x, y + h - 1, w, 1, c); this.rect(x, y, 1, h, c); this.rect(x + w - 1, y, 1, h, c); }
  line(x0, y0, x1, y1, c) {
    x0 = Math.round(x0); y0 = Math.round(y0); x1 = Math.round(x1); y1 = Math.round(y1); this.g.fillStyle = INK[c];
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0)); for (let i = 0; i <= n; i++) this.g.fillRect(Math.round(x0 + (x1 - x0) * i / (n || 1)), Math.round(y0 + (y1 - y0) * i / (n || 1)), 1, 1);
  }
  text(s, x, y, c = 4, big = 1) {
    s = String(s).toUpperCase(); x = Math.round(x); y = Math.round(y);
    for (const ch of s) {
      if (G[ch]) {
        const key = ch + c; let a = this.atlas[key];
        if (!a) { a = this.atlas[key] = document.createElement('canvas'); a.width = 5; a.height = 7; const g = a.getContext('2d'); g.fillStyle = INK[c]; G[ch].forEach((r, j) => { for (let i = 0; i < 5; i++) if (r >> (4 - i) & 1) g.fillRect(i, j, 1, 1); }); }
        this.g.imageSmoothingEnabled = false; this.g.drawImage(a, x, y, 5 * big, 7 * big);
      }
      x += 6 * big;
    }
    return x;
  }
  button(label, x, y, w, fn, { on = false, off = false, hint = '', h = 15, hot = false } = {}) {
    const over = this.isOver(x, y, w, h) && !off;
    if (on) this.rect(x, y, w, h, hot ? 5 : 4); else { this.rect(x, y, w, h, over ? 2 : 1); }
    this.text(label, x + Math.floor((w - label.length * 6 + 1) / 2), y + Math.floor((h - 7) / 2), on ? 0 : off ? 2 : 4);
    if (!off) this.zone(x, y, w, h, fn, { hint });
  }
  slider(label, shown, x, y, w, v, set, { hint = '', step = 0.02, before } = {}) {
    this.text(label, x, y, 3); this.text(shown, x + w - shown.length * 6 + 1, y, 4);
    const by = y + 11, over = this.isOver(x - 3, y - 2, w + 6, 25); this.rect(x, by, w, 7, 1); this.rect(x, by, Math.round(v * w), 7, over ? 4 : 3); this.rect(x + v * (w - 3), by - 1, 3, 9, over ? 5 : 4);
    const put = q => set(Math.max(0, Math.min(1, q)));
    this.zone(x - 3, y - 2, w + 6, 25, e => { if (e.first) before?.(); if (e.down) put((e.x - x) / w); }, { drag: true, hint, wheel: d => { const t = performance.now(); if (t - (this.rolled || 0) > 700) before?.(); this.rolled = t; put(v + d * step); } });
  }
}
