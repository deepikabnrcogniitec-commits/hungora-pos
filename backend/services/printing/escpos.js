/** Minimal ESC/POS document builder. Thermal printers rarely have a rupee glyph, so amounts print as "Rs". */
const ESC = 0x1b;
const GS = 0x1d;
const ascii = (s) => String(s ?? '').replace(/₹/g, 'Rs ').replace(/[–—]/g, '-').replace(/[‘’]/g, "'").replace(/[“”]/g, '"').replace(/·/g, '-').normalize('NFKD').replace(/[^\x20-\x7e]/g, '');

const wrap = (s, w) => {
  const out = [];
  let line = '';
  for (const word of ascii(s).split(' ')) {
    if ((line ? `${line} ` : '').length + word.length > w) {
      if (line) out.push(line);
      line = word;
      while (line.length > w) { out.push(line.slice(0, w)); line = line.slice(w); }
    } else line = line ? `${line} ${word}` : word;
  }
  if (line) out.push(line);
  return out.length ? out : [''];
};

class Doc {
  constructor(paperWidth = 80) {
    this.width = paperWidth === 58 ? 32 : 48;
    this.parts = [Buffer.from([ESC, 0x40])];
  }

  raw(...bytes) { this.parts.push(Buffer.from(bytes)); return this; }
  align(a) { return this.raw(ESC, 0x61, { left: 0, center: 1, right: 2 }[a]); }
  bold(on) { return this.raw(ESC, 0x45, on ? 1 : 0); }
  size(w, h) { return this.raw(GS, 0x21, ((w - 1) << 4) | (h - 1)); }
  line(s = '') { this.parts.push(Buffer.from(`${ascii(s)}\n`, 'latin1')); return this; }
  text(s, w = this.width) { wrap(s, w).forEach((l) => this.line(l)); return this; }
  rule(ch = '-') { return this.line(ch.repeat(this.width)); }
  feed(n = 1) { return this.raw(ESC, 0x64, n); }

  /** Left text and right text on one row; long left text wraps under itself. */
  pair(left, right) {
    const r = ascii(right);
    const lines = wrap(left, this.width - r.length - 1);
    this.line(lines[0].padEnd(this.width - r.length) + r);
    lines.slice(1).forEach((l) => this.line(l));
    return this;
  }

  /** columns: [{ text, width, align }] with the first column wrapping. */
  row(cols) {
    const [first, ...rest] = cols;
    const lines = wrap(first.text, first.width);
    const tail = rest.map((c) => (c.align === 'right' ? ascii(c.text).padStart(c.width) : ascii(c.text).padEnd(c.width))).join('');
    this.line(lines[0].padEnd(first.width) + tail);
    lines.slice(1).forEach((l) => this.line(l));
    return this;
  }

  qr(data) {
    const d = Buffer.from(data, 'utf8');
    this.raw(GS, 0x28, 0x6b, 4, 0, 49, 65, 50, 0);
    this.raw(GS, 0x28, 0x6b, 3, 0, 49, 67, 6);
    this.raw(GS, 0x28, 0x6b, 3, 0, 49, 69, 49);
    const n = d.length + 3;
    this.parts.push(Buffer.concat([Buffer.from([GS, 0x28, 0x6b, n & 0xff, n >> 8, 49, 80, 48]), d]));
    return this.raw(GS, 0x28, 0x6b, 3, 0, 49, 81, 48);
  }

  cut() { return this.feed(4).raw(GS, 0x56, 66, 0); }
  build() { return Buffer.concat(this.parts); }
}

module.exports = { Doc, ascii, wrap };
