/* deck-kit player. Reads window.DECK (written by build.py from deck.json),
   builds every slide as DOM inside a 1920x1080 stage, and plays it.

   The one rule that keeps it reliable: what is on screen is a pure function
   of (slide, beat, seconds into the beat). Nothing accumulates frame to
   frame. That is why Back, jumping by URL, the overview, printing and the
   headless screenshots all show exactly the same thing. */
(() => {
'use strict';

const DECK = window.DECK;
const W0 = 1920, H0 = 1080;
const Q = new URLSearchParams(location.search);
const MODE = Q.has('print') ? 'print' : Q.has('shot') ? 'shot' : Q.has('audit') ? 'audit' : 'play';
const STILL = MODE !== 'play';
const REDUCED = matchMedia('(prefers-reduced-motion: reduce)').matches;

/* ---------- small helpers ---------- */
const clamp = (x, a = 0, b = 1) => (x < a ? a : x > b ? b : x);
const lerp = (a, b, t) => a + (b - a) * t;
const EASE = {
  lin: t => t,
  out3: t => 1 - Math.pow(1 - t, 3),
  out4: t => 1 - Math.pow(1 - t, 4),
  io3: t => (t < .5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2),
  in3: t => t * t * t,
  back: t => { const c = 1.6; return 1 + (c + 1) * Math.pow(t - 1, 3) + c * Math.pow(t - 1, 2); },
};
function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return ((s >>> 0) % 100000) / 100000; }; }
function h(tag, cls, text) {
  const el = document.createElement(tag);
  if (cls) el.className = cls;
  if (text != null) el.textContent = text;   // deck text is always text, never markup
  return el;
}
function svg(tag, attrs) {
  const el = document.createElementNS('http://www.w3.org/2000/svg', tag);
  for (const k in attrs || {}) el.setAttribute(k, attrs[k]);
  return el;
}
const hex2rgb = c => { c = c.replace('#', ''); if (c.length === 3) c = c.split('').map(x => x + x).join('');
  const n = parseInt(c, 16); return [(n >> 16 & 255) / 255, (n >> 8 & 255) / 255, (n & 255) / 255]; };
const rgb2hex = a => '#' + a.map(v => Math.round(clamp(v) * 255).toString(16).padStart(2, '0')).join('');
const mixc = (a, b, t) => rgb2hex(hex2rgb(a).map((v, i) => lerp(v, hex2rgb(b)[i], t)));

/* Numbers: "$4.2M" counts up as "$" + 0.0..4.2 + "M", keeping the decimals the author wrote. */
function parseNum(str) {
  const m = String(str).match(/^([^\d\-]*)(-?[\d,]*\.?\d+)(.*)$/);
  if (!m) return null;
  const raw = m[2].replace(/,/g, ''), dec = (raw.split('.')[1] || '').length;
  return { pre: m[1], n: parseFloat(raw), dec, post: m[3], comma: m[2].includes(',') };
}
function fmtNum(p, v) {
  let s = v.toFixed(p.dec);
  if (p.comma) { const [a, b] = s.split('.'); s = a.replace(/\B(?=(\d{3})+(?!\d))/g, ',') + (b ? '.' + b : ''); }
  return p.pre + s + p.post;
}

/* ---------- theme ---------- */
const TH = Object.assign({ ink: '#0c0e11', paper: '#f2eee6', accent: '#3fe0ad', accent2: '#7aa7ff', display: 'serif' }, DECK.theme || {});
TH.accentL = TH.accentOnLight || mixc(TH.accent, TH.ink, .48);
TH.accent2L = TH.accent2OnLight || mixc(TH.accent2, TH.ink, .42);
const DISPLAY = {
  serif: ["'Newsreader', Georgia, serif", 400, '-0.015em'],
  grotesk: ["'Space Grotesk', 'Inter', sans-serif", 500, '-0.03em'],
  sans: ["'Inter', system-ui, sans-serif", 600, '-0.035em'],
}[TH.display] || DISPLAY_FALLBACK();
function DISPLAY_FALLBACK() { return ["'Newsreader', Georgia, serif", 400, '-0.015em']; }
const rs = document.documentElement.style;
rs.setProperty('--ink', TH.ink); rs.setProperty('--paper', TH.paper);
rs.setProperty('--accent', TH.accent); rs.setProperty('--accent2', TH.accent2);
rs.setProperty('--accent-l', TH.accentL); rs.setProperty('--accent2-l', TH.accent2L);
rs.setProperty('--display', DISPLAY[0]); rs.setProperty('--display-weight', DISPLAY[1]);
rs.setProperty('--display-track', DISPLAY[2]);
const toneColors = tone => ({
  dark: [TH.ink, TH.accent, TH.accent2, 0],
  light: [TH.paper, TH.accentL, TH.accent2L, 1],
  accent: [TH.accent, TH.ink, TH.paper, 1],
  boring: ['#ffffff', '#ffffff', '#ffffff', 1],
}[tone]);

/* ---------- animation records ----------
   A record says: on beat b, after d seconds, animate this element of kind k
   over u seconds. apply() turns (record, seconds into its beat) into styles. */
function anim(S, el, o) {
  const r = Object.assign({ el, b: 0, d: 0, u: .9, k: 'rise', e: 'out4', st: 0 }, o);
  if (r.k === 'letters' || r.k === 'words') r.parts = [...el.querySelectorAll(r.k === 'letters' ? '.ch' : '.wd')];
  r.end = r.d + r.u + (r.parts ? r.st * Math.max(0, r.parts.length - 1) : 0);
  S.anims.push(r);
  return r;
}
function prog(r, tl) { return EASE[r.e](clamp((tl - r.d) / r.u)); }
function apply(r, tl, S, look) {
  const el = r.el;
  switch (r.k) {
    case 'none': return;
    case 'fade': el.style.opacity = prog(r, tl) * dimOf(r, look); return;
    case 'rise': { const p = prog(r, tl); el.style.opacity = p * dimOf(r, look); el.style.transform = `translateY(${(1 - p) * (r.dy || 46)}px)`; return; }
    case 'left': { const p = prog(r, tl); el.style.opacity = p; el.style.transform = `translateX(${(1 - p) * -64}px)`; return; }
    case 'pop': { const p = prog(r, tl); el.style.opacity = clamp(p * 2); el.style.transform = `scale(${lerp(.4, 1, p)})`; return; }
    case 'grow-x': { const p = prog(r, tl); el.style.transform = `scaleX(${p})`; return; }
    case 'grow-y': { const p = prog(r, tl); el.style.transform = `scaleY(${p})`; el.style.opacity = p > 0 ? 1 : 0; return; }
    case 'draw': { const p = prog(r, tl); el.style.strokeDashoffset = 1 - p; el.style.opacity = p > 0 ? 1 : 0; return; }
    case 'count': { const p = prog(r, tl); el.style.opacity = clamp(p * 4) * dimOf(r, look);
      el.textContent = p >= 1 ? r.text : fmtNum(r.num, r.num.n * p); return; }
    case 'dim': { const p = prog(r, tl); el.style.opacity = 1 - (1 - (r.to ?? .3)) * p; return; }
    case 'letters': case 'words': {
      const n = r.parts.length;
      for (let i = 0; i < n; i++) {
        const p = EASE[r.e](clamp((tl - r.d - i * r.st) / r.u)), s = r.parts[i].style;
        s.transform = r.k === 'letters' ? `translateY(${(1 - p) * 108}%) rotate(${(1 - p) * 6}deg)` : `translateY(${(1 - p) * 0.5}em)`;
        s.opacity = r.k === 'letters' ? (p > 0 ? 1 : 0) : p;
        if (r.k === 'words') s.filter = p < 1 ? `blur(${(1 - p) * 10}px)` : '';
      }
      return;
    }
    case 'fall': {   // the boring opener coming apart: gravity, a little spin, seeded
      const p = clamp((tl - r.d) / r.u), y = p * p * 1500;
      el.style.transform = `translate(${r.vx * p * 300}px, ${y}px) rotate(${r.vr * p * 70}deg)`;
      el.style.opacity = 1 - clamp((p - .7) / .3);
      return;
    }
    case 'drift': {  // slow push-in on photographs, from the slide's own clock
      const p = clamp(S.clock / 14);
      el.style.transform = `scale(${lerp(1.09, 1.0, EASE.out3(p))})`; return;
    }
  }
}
/* Earlier list items step back when the next one arrives, so the eye goes to the new one. */
function dimOf(r, look) {
  if (!r.dimAfter || !look) return 1;
  const t = look(r.b + 1);
  return 1 - .55 * EASE.out3(clamp(t / .5));
}

/* ---------- text ---------- */
/* Splits text into words (clipping boxes) of letters, marking the words of
   `hl` in the accent colour. "\n" in the text is a line break. */
function setLetters(el, text, hl, mode) {
  el.textContent = '';
  const lines = String(text).split('\n');
  let hlStart = -1, hlEnd = -1;
  const flat = lines.join(' ');
  if (hl) { hlStart = flat.toLowerCase().indexOf(String(hl).toLowerCase()); if (hlStart >= 0) hlEnd = hlStart + String(hl).length; }
  let pos = 0;
  lines.forEach((line, li) => {
    if (li) { el.appendChild(document.createElement('br')); }
    line.split(' ').forEach((word, wi) => {
      if (wi) { el.appendChild(document.createTextNode(' ')); pos++; }
      if (!word) return;
      const w = h('span', 'w');
      const inHl = hlStart >= 0 && pos < hlEnd && pos + word.length > hlStart;
      if (inHl) w.classList.add('hl');
      if (mode === 'words') { w.appendChild(h('span', 'wd', word)); }
      else for (const c of word) w.appendChild(h('span', 'ch', c));
      el.appendChild(w);
      pos += word.length;
    });
    pos++;
  });
  return el;
}
/* Shrinks an element's font until it fits its box. Records a warning when
   even the smallest size overflows, which build.py --check reports. */
function fit(S, el, max, min, maxH, maxW) {
  S.fits.push({ el, max, min, maxH, maxW });
}
function runFits(S) {
  for (const f of S.fits) {
    let size = f.max;
    const box = () => f.el.getBoundingClientRect();
    f.el.style.fontSize = size + 'px';
    const over = () => (f.maxH && f.el.scrollHeight > f.maxH + 2) || (f.maxW && f.el.scrollWidth > f.el.clientWidth + 2);
    let guard = 60;
    while (over() && size > f.min && guard--) { size = Math.max(f.min, Math.floor(size * .95)); f.el.style.fontSize = size + 'px'; }
    if (over()) S.warn.push(`text does not fit even at ${f.min}px: "${f.el.textContent.slice(0, 60)}"`);
    void box;
  }
}

/* ---------- slide types ---------- */
const DEFAULT_TRANSITION = { title: 'ink', section: 'split', statement: 'ink', number: 'iris', bars: 'wipe', line: 'wipe',
  compare: 'blinds', steps: 'wipe', list: 'wipe', grid: 'wipe', table: 'wipe', quote: 'fade', image: 'fade', end: 'ink', boring: 'cut' };
const DEFAULT_BG = { title: 'aurora', section: 'grid', statement: 'contour', number: 'halftone', bars: 'plain', line: 'plain',
  compare: 'plain', steps: 'field', list: 'plain', grid: 'plain', table: 'plain', quote: 'rays', image: 'plain', end: 'aurora', boring: 'none' };

function kickerEl(S, pad, d, b = 0) {
  if (!d.kicker) return;
  const k = pad.appendChild(h('div', 'kicker', d.kicker));
  anim(S, k, { k: 'rise', d: .05, u: .7, b, dy: 20 });
}
function titleEl(S, pad, text, o = {}) {
  if (!text) return null;
  const t = pad.appendChild(h('h2', 'h2'));
  setLetters(t, text, o.hl, 'words');
  anim(S, t, { k: 'words', d: o.d ?? .12, u: .8, st: .045, b: o.b || 0 });
  fit(S, t, 76, 52, 190);
  return t;
}
function sourceEl(S, root, d, b = 0) {
  if (!d.source) return;
  const s = root.appendChild(h('div', 'source', d.source));
  anim(S, s, { k: 'fade', d: 1.2, u: .8, b });
}

const TYPES = {
  boring(S, d, root) {
    root.classList.add('boring');
    const t = root.appendChild(h('div', 'bt'));
    setLetters(t, d.title || 'Click to add title', null, 'words');
    const ul = root.appendChild(h('ul'));
    (d.bullets || []).forEach(b => ul.appendChild(h('li', null, b)));
    root.appendChild(h('div', 'ft', '1'));
    const r = rng(7);
    [...t.querySelectorAll('.w'), ...ul.children, root.querySelector('.ft')].forEach((el, i) => {
      el.style.display = el.tagName === 'LI' ? 'list-item' : 'inline-block';
      anim(S, el, { k: 'fall', b: 1, d: .15 + r() * .55, u: 1.5, vx: r() - .5, vr: r() - .5 });
    });
    if (d.then) {
      const th = root.appendChild(h('div', 'then', d.then));
      th.style.color = TH.ink;
      anim(S, th, { k: 'fade', b: 1, d: .9, u: .6 });
    }
    S.beats = 2; S.autoNext = 1;   // after it falls apart, the deck moves on by itself
  },

  title(S, d, root) {
    const pad = root.appendChild(h('div', 'pad end'));
    kickerEl(S, pad, d);
    const t = pad.appendChild(h('h1', 'display'));
    setLetters(t, d.title, d.highlight);
    anim(S, t, { k: 'letters', d: .2, u: .95, st: .022 });
    fit(S, t, 176, 96, 560, 1664);
    if (d.sub) { const s = pad.appendChild(h('p', 'body muted', d.sub)); s.style.marginTop = '44px';
      anim(S, s, { k: 'rise', d: .9, u: .9 }); }
    const rule = pad.appendChild(h('div', 'rule')); anim(S, rule, { k: 'grow-x', d: .55, u: 1.1, e: 'io3' });
    if (d.meta) { const m = root.appendChild(h('div', 'source', d.meta)); m.style.opacity = ''; m.classList.add('muted');
      anim(S, m, { k: 'fade', d: 1.3, u: .8 }); }
  },

  section(S, d, root) {
    const pad = root.appendChild(h('div', 'pad mid'));
    if (d.number) { const n = pad.appendChild(h('div', 'kicker', d.number)); n.style.fontSize = '30px';
      anim(S, n, { k: 'rise', d: .1, u: .7, dy: 24 }); }
    const t = pad.appendChild(h('h1', 'display'));
    setLetters(t, d.title, d.highlight);
    anim(S, t, { k: 'letters', d: .22, u: .9, st: .03 });
    fit(S, t, 200, 110, 600, 1664);
    if (d.sub) { const s = pad.appendChild(h('p', 'body muted', d.sub)); s.style.marginTop = '40px'; anim(S, s, { k: 'rise', d: .8 }); }
  },

  statement(S, d, root) {
    const pad = root.appendChild(h('div', 'pad mid'));
    kickerEl(S, pad, d);
    const t = pad.appendChild(h('h1', 'display'));
    setLetters(t, d.text, d.highlight, 'words');
    anim(S, t, { k: 'words', d: .15, u: .9, st: .07 });
    fit(S, t, 120, 64, d.then ? 520 : 700, 1664);
    if (d.then) {
      const s = pad.appendChild(h('p', 'body', d.then)); s.style.marginTop = '56px'; s.style.fontSize = '42px';
      s.style.borderLeft = '3px solid var(--ac)'; s.style.paddingLeft = '28px';
      anim(S, s, { k: 'rise', b: 1, d: .05, u: .8 }); S.beats = 2;
    }
    if (d.by) { const b = pad.appendChild(h('div', 'by', d.by)); anim(S, b, { k: 'fade', d: 1.2 }); }
    sourceEl(S, root, d);
  },

  number(S, d, root) {
    const pad = root.appendChild(h('div', 'pad mid'));
    kickerEl(S, pad, d);
    const v = pad.appendChild(h('div', 'display', d.value));
    v.style.fontSize = '330px'; v.style.lineHeight = '.9'; v.style.color = 'var(--ac)'; v.style.whiteSpace = 'nowrap';
    const num = parseNum(d.value);
    if (num) { const r = anim(S, v, { k: 'count', d: .2, u: 1.6, e: 'out3' }); r.num = num; r.text = d.value; }
    else anim(S, v, { k: 'rise', d: .2, u: 1 });
    fit(S, v, 330, 160, 0, 1664);
    const l = pad.appendChild(h('p', 'body', d.label)); l.style.fontSize = '48px'; l.style.marginTop = '36px'; l.style.maxWidth = '1300px';
    l.style.fontFamily = 'var(--display)'; l.style.fontWeight = 'var(--display-weight)'; l.style.lineHeight = '1.12';
    anim(S, l, { k: 'rise', d: .9, u: .9 });
    if (d.context) { const c = pad.appendChild(h('p', 'body muted', d.context)); c.style.marginTop = '30px';
      anim(S, c, { k: 'rise', b: 1, d: .05 }); S.beats = 2; }
    sourceEl(S, root, d);
  },

  bars(S, d, root) {
    const pad = root.appendChild(h('div', 'pad'));
    kickerEl(S, pad, d);
    titleEl(S, pad, d.title, { hl: d.highlight });
    const area = pad.appendChild(h('div', 'grow')); area.style.position = 'relative';
    const items = d.items || [], max = Math.max(...items.map(i => +i.value)) || 1;
    const anyHl = items.some(i => i.highlight);
    const rows = d.layout === 'rows' || items.some(i => String(i.label).length > 18);
    const fmt = v => (d.prefix || '') + v + (d.suffix || '');
    const later = d.callout ? 1 : 0;
    if (rows) {
      const box = area.appendChild(h('div', 'rows')); box.style.paddingBottom = '60px';
      items.forEach((it, i) => {
        const row = box.appendChild(h('div', 'row'));
        row.appendChild(h('div', 'lab', it.label));
        const tr = row.appendChild(h('div', 'track'));
        const bar = tr.appendChild(h('div', 'bar' + (anyHl && !it.highlight ? ' dull' : '')));
        const w = 100 * (+it.value) / max; bar.style.width = `calc(${w}% - 140px * ${w / 100})`;
        const val = tr.appendChild(h('div', 'val', fmt(it.value))); val.style.left = `calc(${w}% - 140px * ${w / 100})`;
        anim(S, bar, { k: 'grow-x', d: .35 + i * .09, u: 1.1, e: 'io3' });
        const r = anim(S, val, { k: 'count', d: .55 + i * .09, u: 1.1, e: 'out3' }); r.num = parseNum(fmt(it.value)); r.text = fmt(it.value);
        anim(S, row.firstChild, { k: 'fade', d: .2 + i * .06, u: .6 });
        if (later && !it.highlight) anim(S, row, { k: 'dim', b: 1, u: .6, to: .35 });
      });
    } else {
      const box = area.appendChild(h('div', 'bars')); box.style.height = 'calc(100% - 90px)';
      items.forEach((it, i) => {
        const col = box.appendChild(h('div', 'col'));
        const val = col.appendChild(h('div', 'val', fmt(it.value)));
        const bar = col.appendChild(h('div', 'bar' + (anyHl && !it.highlight ? ' dull' : '')));
        bar.style.height = `calc((100% - 80px) * ${(+it.value) / max})`;
        col.appendChild(h('div', 'lab', it.label));
        anim(S, bar, { k: 'grow-y', d: .35 + i * .09, u: 1.1, e: 'io3' });
        const r = anim(S, val, { k: 'count', d: .6 + i * .09, u: 1, e: 'out3' }); r.num = parseNum(fmt(it.value)); r.text = fmt(it.value);
        anim(S, col.lastChild, { k: 'fade', d: .25 + i * .06, u: .6 });
        if (later && !it.highlight) anim(S, col, { k: 'dim', b: 1, u: .6, to: .35 });
      });
    }
    if (d.callout) {
      const c = area.appendChild(h('div', 'callout', d.callout)); c.style.right = '0'; c.style.top = '0';
      anim(S, c, { k: 'rise', b: 1, d: .2 }); S.beats = 2;
    }
    sourceEl(S, root, d);
  },

  line(S, d, root) {
    const pad = root.appendChild(h('div', 'pad'));
    kickerEl(S, pad, d);
    titleEl(S, pad, d.title, { hl: d.highlight });
    const area = pad.appendChild(h('div', 'grow'));
    const pts = d.points || [], vals = pts.map(p => +p.value);
    const W = 1664, H = 520, L = 0, R = W - 150, T = 30, B = H - 60;
    let lo = Math.min(...vals), hi = Math.max(...vals);
    if (d.zero !== false) lo = Math.min(0, lo);
    const span = hi - lo || 1, step = Math.pow(10, Math.floor(Math.log10(span / 4)));
    const st = [1, 2, 2.5, 5, 10].map(m => m * step).find(s => span / s <= 5);
    lo = Math.floor(lo / st) * st; hi = Math.ceil(hi / st) * st;
    const X = i => L + 70 + (R - L - 70) * (pts.length > 1 ? i / (pts.length - 1) : .5);
    const Y = v => B - (B - T) * (v - lo) / (hi - lo || 1);
    const s = area.appendChild(svg('svg', { class: 'chart', viewBox: `0 0 ${W} ${H}`, preserveAspectRatio: 'xMinYMid meet' }));
    const fmt = v => (d.prefix || '') + v + (d.suffix || '');
    for (let v = lo; v <= hi + 1e-9; v += st) {
      s.appendChild(svg('line', { class: 'grid', x1: 70, x2: R, y1: Y(v), y2: Y(v) }));
      const tk = s.appendChild(svg('text', { class: 'tick', x: 0, y: Y(v) + 7 })); tk.textContent = (d.prefix || '') + (+v.toFixed(6)) + (d.suffix || '');
    }
    const every = Math.ceil(pts.length / 12);
    pts.forEach((p, i) => { if (i % every && i !== pts.length - 1) return;
      const t = s.appendChild(svg('text', { class: 'xl', x: X(i), y: H - 8, 'text-anchor': 'middle' })); t.textContent = p.label; });
    const dpath = pts.map((p, i) => `${i ? 'L' : 'M'}${X(i).toFixed(1)},${Y(+p.value).toFixed(1)}`).join('');
    const defs = s.appendChild(svg('defs'));
    const gid = 'g' + Math.random().toString(36).slice(2, 8);
    const g = defs.appendChild(svg('linearGradient', { id: gid, x1: 0, y1: 0, x2: 0, y2: 1 }));
    g.appendChild(svg('stop', { offset: 0, 'stop-color': 'currentColor', 'stop-opacity': .26 }));
    g.appendChild(svg('stop', { offset: 1, 'stop-color': 'currentColor', 'stop-opacity': 0 }));
    const area2 = s.appendChild(svg('path', { d: `${dpath}L${X(pts.length - 1)},${B}L${X(0)},${B}Z`, fill: `url(#${gid})` }));
    area2.style.color = 'var(--ac)';
    anim(S, area2, { k: 'fade', d: 1.3, u: 1 });
    const ln = s.appendChild(svg('path', { class: 'ln', d: dpath, pathLength: 1 }));
    ln.style.strokeDasharray = 1;
    anim(S, ln, { k: 'draw', d: .35, u: 1.8, e: 'io3' });
    const li = pts.length - 1;
    const dot = s.appendChild(svg('circle', { class: 'dot', cx: X(li), cy: Y(vals[li]), r: 11 }));
    dot.style.transformOrigin = `${X(li)}px ${Y(vals[li])}px`;
    anim(S, dot, { k: 'pop', d: 2.05, u: .5, e: 'back' });
    const ev = s.appendChild(svg('text', { class: 'endv', x: X(li) + 26, y: Y(vals[li]) + 18 }));
    ev.textContent = fmt(pts[li].value);
    const r = anim(S, ev, { k: 'count', d: 2.1, u: .6 }); r.num = parseNum(fmt(pts[li].value)); r.text = fmt(pts[li].value);
    if (d.callout && pts[d.callout.at] != null) {
      const ci = d.callout.at, cx = X(ci), cy = Y(vals[ci]);
      const gl = s.appendChild(svg('line', { class: 'guide', x1: cx, x2: cx, y1: cy, y2: B }));
      anim(S, gl, { k: 'fade', b: 1, d: 0, u: .5 });
      const ring = s.appendChild(svg('circle', { class: 'ring', cx, cy, r: 26 }));
      ring.style.transformOrigin = `${cx}px ${cy}px`;
      anim(S, ring, { k: 'pop', b: 1, d: .1, u: .6, e: 'back' });
      const c = area.appendChild(h('div', 'callout', d.callout.text));
      area.style.position = 'relative';
      const leftPct = cx / W;
      if (leftPct < .55) { c.style.left = `calc(${leftPct * 100}% + 40px)`; } else { c.style.right = `calc(${(1 - leftPct) * 100}% + 40px)`; }
      c.style.top = '0';
      anim(S, c, { k: 'rise', b: 1, d: .25 }); S.beats = 2;
    }
    sourceEl(S, root, d);
  },

  compare(S, d, root) {
    const pad = root.appendChild(h('div', 'pad'));
    kickerEl(S, pad, d);
    titleEl(S, pad, d.title, { hl: d.highlight });
    const box = pad.appendChild(h('div', 'cols2 grow'));
    [d.left, null, d.right].forEach((side, si) => {
      if (!side) { const dv = box.appendChild(h('div', 'div')); anim(S, dv, { k: 'grow-y', d: .3, u: 1, e: 'io3' }); return; }
      const c = box.appendChild(h('div', si ? 'r' : 'l'));
      const hd = c.appendChild(h('h3', null, side.label)); const b = si ? 1 : 0;
      anim(S, hd, { k: 'rise', b, d: .1, u: .7, dy: 20 });
      const ul = c.appendChild(h('ul'));
      (side.points || []).forEach((p, i) => { const li = ul.appendChild(h('li', null, p)); anim(S, li, { k: 'rise', b, d: .25 + i * .1, u: .8 }); });
    });
    S.beats = 2;
    sourceEl(S, root, d);
  },

  steps(S, d, root) {
    const pad = root.appendChild(h('div', 'pad'));
    kickerEl(S, pad, d);
    titleEl(S, pad, d.title, { hl: d.highlight });
    const steps = d.steps || [], each = d.build === 'each';
    const wrap = pad.appendChild(h('div', 'grow')); wrap.style.display = 'flex'; wrap.style.alignItems = 'center';
    const box = wrap.appendChild(h('div', 'steps')); box.style.width = '100%';
    box.style.gridTemplateColumns = `repeat(${steps.length}, 1fr)`;
    const line = box.appendChild(h('div', 'line'));
    anim(S, line, { k: 'grow-x', d: .3, u: each ? .8 : 1.2 + .25 * steps.length, e: 'io3' });
    steps.forEach((st, i) => {
      const b = each ? i : 0, dl = each ? .15 : .45 + i * .28;
      const el = box.appendChild(h('div', 'st'));
      const dot = el.appendChild(h('div', 'dot', String(i + 1).padStart(2, '0')));
      anim(S, dot, { k: 'pop', b, d: dl, u: .55, e: 'back' });
      const h4 = el.appendChild(h('h4', null, st.title)); anim(S, h4, { k: 'rise', b, d: dl + .12, u: .8 });
      if (st.text) { const p = el.appendChild(h('p', null, st.text)); anim(S, p, { k: 'rise', b, d: dl + .22, u: .8, dimAfter: false }); }
    });
    S.beats = each ? steps.length : 1;
    sourceEl(S, root, d);
  },

  list(S, d, root) {
    const pad = root.appendChild(h('div', 'pad'));
    kickerEl(S, pad, d);
    titleEl(S, pad, d.title, { hl: d.highlight });
    const each = d.build !== 'all', items = d.items || [];
    const wrap = pad.appendChild(h('div', 'grow')); wrap.style.display = 'flex'; wrap.style.flexDirection = 'column'; wrap.style.justifyContent = 'center';
    const ul = wrap.appendChild(h('ul', 'list'));
    items.forEach((it, i) => {
      const o = typeof it === 'string' ? { text: it } : it;
      const li = ul.appendChild(h('li'));
      li.appendChild(h('div', 'n', String(i + 1).padStart(2, '0')));
      const t = li.appendChild(h('div', 't', o.text));
      if (o.detail) t.appendChild(h('small', null, o.detail));
      anim(S, li, { k: 'rise', b: each ? i : 0, d: each ? .1 : .3 + i * .12, u: .8, dimAfter: each && i < items.length - 1 });
    });
    S.beats = each ? items.length : 1;
    sourceEl(S, root, d);
  },

  grid(S, d, root) {
    const pad = root.appendChild(h('div', 'pad'));
    kickerEl(S, pad, d);
    titleEl(S, pad, d.title, { hl: d.highlight });
    const cells = d.cells || [], cols = cells.length === 4 ? 2 : Math.min(3, cells.length);
    const box = pad.appendChild(h('div', 'cells grow')); box.style.gridTemplateColumns = `repeat(${cols}, 1fr)`;
    cells.forEach((c, i) => {
      const el = box.appendChild(h('div', 'cell'));
      if (c.value != null) { const v = el.appendChild(h('div', 'v', c.value)); const n = parseNum(c.value);
        if (n) { const r = anim(S, v, { k: 'count', d: .4 + i * .12, u: 1.3, e: 'out3' }); r.num = n; r.text = c.value; } }
      el.appendChild(h('h4', null, c.title));
      if (c.text) el.appendChild(h('p', null, c.text));
      anim(S, el, { k: 'rise', d: .25 + i * .12, u: .9 });
    });
    sourceEl(S, root, d);
  },

  table(S, d, root) {
    const pad = root.appendChild(h('div', 'pad'));
    kickerEl(S, pad, d);
    titleEl(S, pad, d.title, { hl: d.highlight });
    const cols = d.columns || [], tmpl = `1.5fr repeat(${Math.max(1, cols.length - 1)}, 1fr)`;
    const box = pad.appendChild(h('div', 'table grow'));
    const th = box.appendChild(h('div', 'tr th')); th.style.gridTemplateColumns = tmpl;
    cols.forEach(c => th.appendChild(h('div', null, c)));
    anim(S, th, { k: 'fade', d: .2, u: .6 });
    (d.rows || []).forEach((row, i) => {
      const tr = box.appendChild(h('div', 'tr' + (d.highlightRow === i ? ' hl' : ''))); tr.style.gridTemplateColumns = tmpl;
      row.forEach(c => tr.appendChild(h('div', null, String(c))));
      anim(S, tr, { k: 'rise', d: .3 + i * .08, u: .7, dy: 24 });
    });
    sourceEl(S, root, d);
  },

  quote(S, d, root) {
    const pad = root.appendChild(h('div', 'pad mid'));
    const q = pad.appendChild(h('div', 'qmark', '“')); anim(S, q, { k: 'pop', d: .05, u: .7, e: 'back' });
    const t = pad.appendChild(h('blockquote', 'display italic')); t.style.margin = '0';
    setLetters(t, d.text, d.highlight, 'words');
    anim(S, t, { k: 'words', d: .25, u: 1, st: .06 });
    fit(S, t, 92, 56, 560, 1600);
    if (d.by) { const b = pad.appendChild(h('div', 'by', d.by)); if (d.role) { b.appendChild(document.createTextNode(' · ')); b.appendChild(h('span', null, d.role)); }
      anim(S, b, { k: 'fade', d: 1.2 }); }
  },

  image(S, d, root) {
    const full = d.fit !== 'contain';
    const box = root.appendChild(h('div', full ? 'img-full' : 'img-frame'));
    const im = box.appendChild(h('img')); im.src = d.src; im.alt = d.alt || '';
    if (full) anim(S, im, { k: 'drift' }); else anim(S, im, { k: 'fade', d: .1, u: 1 });
    if (d.caption || d.title) {
      const c = root.appendChild(h('div', 'caption'));
      if (full) c.style.color = '#fff';
      if (d.title) { const t = c.appendChild(h('div', 'h2')); t.style.margin = '0 0 14px'; setLetters(t, d.title, null, 'words');
        anim(S, t, { k: 'words', d: .4, u: .9, st: .05 }); }
      if (d.caption) { const p = c.appendChild(h('p', 'body muted', d.caption)); anim(S, p, { k: 'rise', d: .9 }); }
    }
    sourceEl(S, root, d);
  },

  end(S, d, root) {
    const pad = root.appendChild(h('div', 'pad mid'));
    kickerEl(S, pad, d);
    const t = pad.appendChild(h('h1', 'display'));
    setLetters(t, d.title || 'Questions?', d.highlight);
    anim(S, t, { k: 'letters', d: .2, u: 1, st: .03 });
    fit(S, t, 220, 110, 520, 1664);
    if (d.sub) { const s = pad.appendChild(h('p', 'body muted', d.sub)); s.style.marginTop = '44px'; anim(S, s, { k: 'rise', d: .9 }); }
    if (d.contact) { const c = root.appendChild(h('div', 'source', d.contact)); c.style.opacity = ''; c.classList.add('muted'); anim(S, c, { k: 'fade', d: 1.3 }); }
  },
};

/* ---------- build every slide ---------- */
const stage = document.getElementById('stage');
const SLIDES = [];
function buildSlides() {
  (DECK.slides || []).forEach((d, i) => {
    const type = TYPES[d.type] ? d.type : 'statement';
    const tone = d.type === 'boring' ? 'boring' : (d.tone || (i === 0 ? 'dark' : 'dark'));
    const root = h('section', `slide tone-${tone} t-${type}`);
    root.dataset.i = i;
    const S = { i, d, type, tone, root, anims: [], fits: [], warn: [], beats: 1, autoNext: -1,
      bg: d.type === 'boring' ? 'none' : (d.bg || DEFAULT_BG[type]),
      tr: d.transition || (i === 0 ? 'cut' : DEFAULT_TRANSITION[type]), clock: 0 };
    stage.appendChild(root);
    TYPES[type](S, d, root);
    const notes = d.notes == null ? [] : Array.isArray(d.notes) ? d.notes : [d.notes];
    S.notes = notes;
    S.beatEnd = [];
    for (let b = 0; b < S.beats; b++) S.beatEnd[b] = Math.max(.5, ...S.anims.filter(r => r.b === b).map(r => r.end));
    SLIDES.push(S);
  });
  // fit text with real layout: each slide is shown, invisible, while it is measured
  for (const S of SLIDES) {
    S.root.style.visibility = 'hidden'; S.root.classList.add('on');
    runFits(S);
    // audit the finished slide; the boring opener is audited before it falls apart
    for (const r of S.anims) apply(r, S.type === 'boring' && r.b > 0 ? -1e9 : 1e9, S);
    audit(S);
    S.root.classList.remove('on'); S.root.style.visibility = '';
  }
}
/* Anything drawn outside the 1920x1080 box, or within 40px of its edge, is a layout fault. */
function audit(S) {
  const sb = stage.getBoundingClientRect(), sc = sb.width / W0;
  S.root.querySelectorAll('h1,h2,p,li,div.v,div.val,div.lab,.callout,.kicker,blockquote,.by,.source,h4,text').forEach(el => {
    const b = el.getBoundingClientRect();
    if (!b.width || !b.height) return;
    const x0 = (b.left - sb.left) / sc, x1 = (b.right - sb.left) / sc, y0 = (b.top - sb.top) / sc, y1 = (b.bottom - sb.top) / sc;
    if (x0 < 40 || y0 < 30 || x1 > W0 - 40 || y1 > H0 - 30)
      S.warn.push(`"${(el.textContent || '').trim().slice(0, 50)}" runs off the slide (${Math.round(x0)},${Math.round(y0)} to ${Math.round(x1)},${Math.round(y1)})`);
  });
}

/* ---------- WebGL: backgrounds and the transition layer ---------- */
const GLSL_NOISE = `
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p+45.32); return fract(p.x*p.y); }
float noise(vec2 p){ vec2 i = floor(p), f = fract(p); vec2 u = f*f*(3.-2.*f);
  return mix(mix(hash(i), hash(i+vec2(1,0)), u.x), mix(hash(i+vec2(0,1)), hash(i+vec2(1,1)), u.x), u.y); }
float fbm(vec2 p){ float v = 0., a = .5; for (int i = 0; i < 5; i++){ v += a*noise(p); p = p*2.03 + 17.1; a *= .5; } return v; }`;
const VERT = `attribute vec2 a; varying vec2 v; void main(){ v = a*.5+.5; gl_Position = vec4(a, 0., 1.); }`;
const BG_FRAG = `precision highp float; varying vec2 v; uniform vec2 R; uniform float T, L; uniform int K;
uniform vec3 C0, C1, C2; ${GLSL_NOISE}
void main(){
  vec2 uv = v, p = vec2(uv.x*R.x/R.y, uv.y);
  vec3 c = C0; float glow = 1. - length(uv - vec2(.25, .85))*.9;
  c = mix(c, mix(C0, C1, .5), clamp(glow, 0., 1.)*.06);
  if (K == 1) {                                   // aurora: slow light over the page
    float n1 = fbm(p*1.3 + vec2(T*.025, -T*.018));
    float n2 = fbm(p*2.1 + vec2(-T*.02, T*.012) + n1*1.7);
    c = mix(c, C1, smoothstep(.48, .95, n1)*(.30 - uv.y*.06));
    c = mix(c, C2, smoothstep(.52, .98, n2)*.22);
  } else if (K == 2) {                            // grid: a floor running to the horizon
    float hz = .58;
    if (uv.y < hz) { float d = hz - uv.y; float z = .18/d;
      vec2 g = vec2((uv.x - .5)*R.x/R.y*z*3.2, z*1.6 + T*.35);
      vec2 f = abs(fract(g) - .5); float w = .012*z;
      float line = max(smoothstep(.5 - w - .02*z, .5 - w*.2, f.x), smoothstep(.5 - w - .02*z, .5 - w*.2, f.y));
      c = mix(c, C1, line*.42*smoothstep(0., .25, d)*exp(-z*.12)); }
    c = mix(c, C1, exp(-abs(uv.y - hz)*28.)*.22);
    c = mix(c, C2, smoothstep(.2, 1., fbm(p*1.5 + T*.02))*.05);
  } else if (K == 3) {                            // contour: survey lines that breathe
    float f = fbm(p*1.6 + vec2(T*.012, T*.008));
    float l = abs(fract(f*14.) - .5)*2.;
    c = mix(c, C1, smoothstep(.12, .0, l)*.16*(.5 + uv.x*.7));
  } else if (K == 4) {                            // halftone: a field of dots
    vec2 px = uv*R; float s = 26.*R.y/1080.;
    vec2 cell = floor(px/s), f = fract(px/s) - .5;
    float n = fbm(cell*.045 + vec2(T*.05, -T*.03));
    float r = smoothstep(.35, .85, n)*.42;
    c = mix(c, C1, smoothstep(r, r - .08, length(f))*.30);
  } else if (K == 5) {                            // rays: light through a high window
    vec2 o = vec2(.15*R.x/R.y, 1.25); vec2 d = p - o; float a = atan(d.x, -d.y);
    float b = pow(.5 + .5*sin(a*22. + fbm(vec2(a*3., T*.08))*5.), 5.);
    c = mix(c, C1, b*.12*smoothstep(1.9, .3, length(d)));
  } else if (K == 6) {                            // field: flowing lines
    vec2 q = p*2.2; q += vec2(fbm(q + T*.04), fbm(q + 5.2 - T*.03))*1.6;
    float l = abs(sin(q.y*9.));
    c = mix(c, C2, smoothstep(.06, 0., l)*.18*(1. - uv.y*.4));
  }
  c += (hash(uv*R + T) - .5)*.012;               // dither, so dark gradients do not band
  gl_FragColor = vec4(c, 1.);
}`;
const FX_FRAG = `precision highp float; varying vec2 v; uniform vec2 R; uniform float T, Q, G, VG, SEED; uniform int K;
uniform vec3 TC, TA; ${GLSL_NOISE}
float mask(vec2 uv, float q, out float edge){
  vec2 p = vec2(uv.x*R.x/R.y, uv.y); float a = R.x/R.y; edge = 0.;
  if (K == 0) { return q; }                                            // fade
  if (K == 1) { float n = fbm(p*2.4 + SEED)*.7 + (1. - length(uv - .5)*1.4)*.3;  // ink
    float t = 1.12 - q*1.34; edge = smoothstep(t - .045, t - .012, n)*(1. - smoothstep(t - .012, t + .012, n));
    return smoothstep(t - .012, t + .012, n); }
  if (K == 2) { float d = uv.x*.82 + (1. - uv.y)*.18; float t = q*1.14 - .06;   // wipe
    edge = smoothstep(t + .03, t, d)*smoothstep(t - .004, t + .002, d);
    return smoothstep(t + .002, t - .002, d); }
  if (K == 3) { float r = length((uv - .5)*vec2(a, 1.)); float t = q*length(vec2(a*.5, .5))*1.03;   // iris
    edge = smoothstep(t + .012, t, r)*smoothstep(t - .006, t, r); return smoothstep(t + .002, t - .002, r); }
  if (K == 4) { float row = floor(uv.y*9.); float qq = clamp(q*1.7 - row/9.*.7, 0., 1.);   // blinds
    float f = fract(uv.y*9.); return step(f, qq); }
  if (K == 5) { vec2 cell = floor(uv*vec2(32., 18.)); return step(hash(cell + SEED), q); }  // pixel
  if (K == 6) { float t = .5*(1. - q); float d = abs(uv.y - .5);   // split: shutters from top and bottom
    edge = smoothstep(t - .01, t, d)*smoothstep(t + .006, t, d); return step(t, d); }
  return 0.;
}
void main(){
  vec2 uv = v; vec4 o = vec4(0.);
  if (Q > 0.) { float e; float m = mask(uv, Q, e);
    o = vec4(TC, 1.)*m; o = mix(o, vec4(TA, 1.), clamp(e, 0., 1.)); }
  float vg = smoothstep(.45, 1.15, length((uv - .5)*vec2(1.25, 1.)))*VG;
  o = o + vec4(0., 0., 0., vg)*(1. - o.a);
  float g = hash(uv*R*.7 + fract(T*7.)*91.) - .5;
  float ga = abs(g)*G*2.;
  vec3 gc = g > 0. ? vec3(1.) : vec3(0.);
  o = vec4(gc*ga + o.rgb*(1. - ga), ga + o.a*(1. - ga));
  gl_FragColor = o;
}`;
function glLayer(canvas, frag, opts) {
  const gl = canvas.getContext('webgl', Object.assign({ antialias: false, alpha: true, premultipliedAlpha: true }, opts));
  if (!gl) return null;
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s)); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, VERT)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, frag)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(pr));
  gl.useProgram(pr);
  const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const loc = gl.getAttribLocation(pr, 'a'); gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, 2, gl.FLOAT, false, 0, 0);
  const U = {}; const n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
  for (let i = 0; i < n; i++) { const u = gl.getActiveUniform(pr, i); U[u.name] = gl.getUniformLocation(pr, u.name); }
  return { gl, U, canvas,
    size(w, hh) { if (canvas.width !== w || canvas.height !== hh) { canvas.width = w; canvas.height = hh; } gl.viewport(0, 0, w, hh); },
    draw() { gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4); } };
}
const BG_KIND = { none: 0, plain: 0, aurora: 1, grid: 2, contour: 3, halftone: 4, rays: 5, field: 6 };
const TR_KIND = { fade: 0, ink: 1, wipe: 2, iris: 3, blinds: 4, pixel: 5, split: 6 };
let BG = null, FX = null;
function initGL() {
  try {
    BG = glLayer(document.getElementById('bg'), BG_FRAG, { alpha: false, preserveDrawingBuffer: STILL });
    FX = STILL ? null : glLayer(document.getElementById('fx'), FX_FRAG);
  } catch (e) { console.warn(e); BG = FX = null; }
}
function drawBg(S, t, w, hh) {
  if (!BG) { document.body.style.background = toneColors(S.tone)[0]; return; }
  const { gl, U } = BG, c = toneColors(S.tone);
  BG.size(w, hh);
  gl.uniform2f(U.R, w, hh); gl.uniform1f(U.T, t); gl.uniform1i(U.K, BG_KIND[S.bg] ?? 0);
  gl.uniform1f(U.L, c[3]);
  gl.uniform3fv(U.C0, hex2rgb(c[0])); gl.uniform3fv(U.C1, hex2rgb(c[1])); gl.uniform3fv(U.C2, hex2rgb(c[2]));
  BG.draw();
}
function drawFx(t, q, kind, cover, rim, tone, w, hh) {
  if (!FX) return;
  const { gl, U } = FX; FX.size(w, hh);
  gl.uniform2f(U.R, w, hh); gl.uniform1f(U.T, t); gl.uniform1f(U.Q, q); gl.uniform1i(U.K, TR_KIND[kind] ?? 0);
  gl.uniform1f(U.SEED, 3.7); gl.uniform3fv(U.TC, hex2rgb(cover)); gl.uniform3fv(U.TA, hex2rgb(rim));
  const light = tone === 'light' || tone === 'accent' || tone === 'boring';
  gl.uniform1f(U.G, REDUCED || tone === 'boring' ? 0 : light ? .018 : .03);
  gl.uniform1f(U.VG, tone === 'boring' ? 0 : light ? .10 : .42);
  gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT);
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  FX.draw();
}
/* A still of a slide's background, for print and the overview. */
function bgStill(S, w = 1920, hh = 1080) {
  if (!BG) return '';
  drawBg(S, 6, w, hh);
  return BG.canvas.toDataURL('image/jpeg', .9);
}

/* ---------- the player ---------- */
const st = { i: 0, beat: 0, t0: 0, slideT0: 0, tr: null, auto: false, autoAt: 0 };
const now = () => performance.now() / 1000;
const cur = () => SLIDES[st.i];
function show(i) {
  SLIDES.forEach((S, j) => S.root.classList.toggle('on', j === i));
  const hud = document.getElementById('hud');
  hud.textContent = `${String(i + 1).padStart(2, '0')} / ${String(SLIDES.length).padStart(2, '0')}`;
  hud.style.color = getComputedStyle(SLIDES[i].root).getPropertyValue('--fg');
  hud.style.display = SLIDES[i].tone === 'boring' ? 'none' : '';
}
function setHash() { if (STILL) return; const h2 = `#${st.i + 1}${st.beat ? '.' + (st.beat + 1) : ''}`;
  if (location.hash !== h2) history.replaceState(null, '', h2); }
function next() {
  if (st.tr) { finishTransition(); return; }
  const S = cur();
  if (st.beat < S.beats - 1) { st.beat++; st.t0 = now(); setHash(); notesUpdate(); return; }
  if (st.i < SLIDES.length - 1) go(st.i + 1, 1);
}
function prev() {
  if (st.tr) { finishTransition(); }
  if (st.beat > 0) { st.beat--; st.t0 = now() - 1e6; setHash(); notesUpdate(); return; }
  if (st.i > 0) go(st.i - 1, -1);
}
function go(j, dir, beat) {
  j = clamp(j, 0, SLIDES.length - 1) | 0;
  const to = SLIDES[j];
  const kind = dir > 0 ? to.tr : 'fade';
  const dur = REDUCED ? .35 : kind === 'cut' ? 0 : dir > 0 ? 1.15 : .5;
  st.tr = { from: st.i, to: j, kind: REDUCED ? 'fade' : kind, start: now(), dur, swapped: false, dir, beat };
  if (!dur) finishTransition();
}
function swap() {
  const T = st.tr; T.swapped = true;
  st.i = T.to; const S = cur();
  if (T.beat != null) { st.beat = clamp(T.beat, 0, S.beats - 1); st.t0 = now() - 1e6; }
  else if (T.dir > 0) { st.beat = 0; st.t0 = now() + .02; }
  else { st.beat = S.beats - 1; st.t0 = now() - 1e6; }
  st.slideT0 = T.dir > 0 ? now() : now() - 30;
  show(st.i); setHash(); notesUpdate();
}
function finishTransition() { if (!st.tr) return; if (!st.tr.swapped) swap(); st.tr = null; }

function layout() {
  const W = innerWidth, H = innerHeight, s = Math.min(W / W0, H / H0);
  stage.style.transform = `translate(${(W - W0 * s) / 2}px, ${(H - H0 * s) / 2}px) scale(${s})`;
}
function frame() {
  const t = now(), S0 = cur();
  const W = innerWidth, H = innerHeight;
  let q = 0, kind = 'fade', cover = toneColors(S0.tone)[0], rim = toneColors(S0.tone)[1];
  if (st.tr) {
    const T = st.tr, p = clamp((t - T.start) / T.dur), to = SLIDES[T.to];
    kind = T.kind; cover = toneColors(to.tone)[0]; rim = toneColors(to.tone)[1];
    if (p >= .5 && !T.swapped) swap();
    q = p < .5 ? EASE.io3(p / .5) : 1 - EASE.io3((p - .5) / .5);
    if (p >= 1) st.tr = null;
  }
  const S = cur();
  S.clock = t - st.slideT0;
  const look = b => (b < st.beat ? 1e9 : b > st.beat ? -1e9 : t - st.t0);
  for (const r of S.anims) apply(r, look(r.b), S, look);
  // the boring opener moves on by itself once it has fallen apart
  if (S.autoNext >= 0 && st.beat === S.autoNext && !st.tr && t - st.t0 > S.beatEnd[S.autoNext] + .1) go(st.i + 1, 1);
  if (st.auto && !st.tr && t - st.t0 > S.beatEnd[st.beat] + (S.d.hold ?? 2.6)) next();
  const dpr = Math.min(devicePixelRatio || 1, 2);
  drawBg(S, S.clock, Math.round(W * dpr * .55), Math.round(H * dpr * .55));
  drawFx(t, q, kind, cover, rim, S.tone, Math.round(W * dpr * .75), Math.round(H * dpr * .75));
  if (notesWin && !notesWin.closed) notesTick();
  requestAnimationFrame(frame);
}

/* ---------- presenter tools ---------- */
let notesWin = null;
function notesText(S, beat) { return S.notes[beat] ?? (S.notes.length === 1 ? S.notes[0] : '') ?? ''; }
function notesUpdate() {
  const S = cur(), n = document.getElementById('notes');
  n.textContent = '';
  n.appendChild(h('b', null, `Slide ${st.i + 1}${S.beats > 1 ? ` · step ${st.beat + 1} of ${S.beats}` : ''}`));
  n.appendChild(h('p', null, notesText(S, st.beat) || '(no notes)'));
  if (notesWin && !notesWin.closed) {
    const D2 = notesWin.document, nx = st.beat < S.beats - 1 ? `step ${st.beat + 2} of this slide` : SLIDES[st.i + 1] ? `slide ${st.i + 2}: ${SLIDES[st.i + 1].d.title || SLIDES[st.i + 1].d.text || SLIDES[st.i + 1].type}` : 'end';
    D2.getElementById('pos').textContent = `Slide ${st.i + 1} of ${SLIDES.length}${S.beats > 1 ? ` · step ${st.beat + 1} of ${S.beats}` : ''}`;
    D2.getElementById('txt').textContent = notesText(S, st.beat) || '(no notes)';
    D2.getElementById('nx').textContent = 'Next: ' + nx;
  }
}
let talkStart = 0;
function notesTick() { const D2 = notesWin.document, s = Math.floor(now() - talkStart);
  D2.getElementById('clk').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
function presenter() {
  notesWin = window.open('', 'deck-notes', 'width=960,height=560');
  if (!notesWin) { toast('Pop-up blocked: press N for notes at the bottom instead'); return; }
  talkStart = now();
  const D2 = notesWin.document;
  D2.title = 'Notes: ' + (DECK.title || 'deck');
  D2.body.innerHTML = '';
  D2.body.style.cssText = 'margin:0;background:#0d0f12;color:#ece9e2;font:20px/1.5 system-ui,sans-serif;padding:28px 34px';
  for (const [id, css] of [['pos', 'font:600 13px monospace;letter-spacing:.14em;text-transform:uppercase;color:#9aa0a6'],
    ['clk', 'position:fixed;right:34px;top:24px;font:600 34px monospace;color:#3fe0ad'],
    ['txt', 'font-size:30px;line-height:1.45;margin:22px 0;max-width:880px'], ['nx', 'color:#9aa0a6;font-size:18px']]) {
    const e = D2.createElement('div'); e.id = id; e.style.cssText = css; D2.body.appendChild(e); }
  D2.addEventListener('keydown', onKey);
  notesUpdate();
}
function toast(msg) { const t = document.getElementById('toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toast.k); toast.k = setTimeout(() => t.classList.remove('on'), 2200); }
function overview(on) {
  const o = document.getElementById('over');
  if (on === undefined) on = !o.classList.contains('on');
  o.classList.toggle('on', on);
  if (!on) { o.textContent = ''; return; }
  const g = o.appendChild(h('div', 'gridv'));
  SLIDES.forEach((S, i) => {
    const th = g.appendChild(h('div', 'th' + (i === st.i ? ' cur' : '')));
    th.style.backgroundImage = `url(${bgStill(S, 640, 360)})`;
    const look = () => 1e9;
    for (const r of S.anims) apply(r, 1e9, S, look);
    const c = S.root.cloneNode(true); c.classList.add('on'); c.style.background = 'transparent';
    th.appendChild(c);
    th.appendChild(h('i', null, String(i + 1)));
    requestAnimationFrame(() => { c.style.transform = `scale(${th.clientWidth / W0})`; });
    th.onclick = () => { overview(false); go(i, -1, 0); };
  });
}
const HELP = [['→  Space  PgDn  click', 'next'], ['←  PgUp  Backspace', 'back'], ['Home / End', 'first / last slide'],
  ['F', 'full screen'], ['P', 'presenter window (notes, timer, next)'], ['N', 'notes along the bottom'], ['O', 'overview of every slide'],
  ['A', 'autoplay on / off'], ['B  or  .', 'black screen'], ['?', 'this help']];
function help(on) { const e = document.getElementById('help'); e.classList.toggle('on', on ?? !e.classList.contains('on')); }
function onKey(e) {
  if (e.metaKey || e.ctrlKey || e.altKey) return;
  const k = e.key;
  if (document.getElementById('over').classList.contains('on') && k === 'Escape') { overview(false); return; }
  if (['ArrowRight', 'ArrowDown', ' ', 'PageDown', 'Enter'].includes(k)) { e.preventDefault(); next(); }
  else if (['ArrowLeft', 'ArrowUp', 'PageUp', 'Backspace'].includes(k)) { e.preventDefault(); prev(); }
  else if (k === 'Home') go(0, -1, 0);
  else if (k === 'End') go(SLIDES.length - 1, -1);
  else if (k === 'f' || k === 'F') { document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen?.(); }
  else if (k === 'n' || k === 'N') document.getElementById('notes').classList.toggle('on');
  else if (k === 'p' || k === 'P') presenter();
  else if (k === 'o' || k === 'O') overview();
  else if (k === 'a' || k === 'A') { st.auto = !st.auto; toast(st.auto ? 'Autoplay on' : 'Autoplay off'); }
  else if (k === 'b' || k === 'B' || k === '.') document.getElementById('black').classList.toggle('on');
  else if (k === '?' || k === 'h' || k === 'H') help();
  else if (k === 'Escape') { help(false); document.getElementById('black').classList.remove('on'); }
}
function fromHash() {
  const m = location.hash.match(/^#(\d+)(?:\.(\d+))?/);
  if (!m) return null;
  return [clamp(+m[1] - 1, 0, SLIDES.length - 1), m[2] ? +m[2] - 1 : 0];
}
function chrome() {
  for (const [id, cls] of [['notes', 'ui'], ['help', 'ui'], ['black', 'ui'], ['over', 'ui'], ['toast', 'ui']]) {
    const e = document.body.appendChild(h('div', cls)); e.id = id; }
  const card = document.getElementById('help').appendChild(h('div', 'card'));
  card.appendChild(h('h2', null, 'Keys'));
  const tb = card.appendChild(h('table'));
  HELP.forEach(([a, b]) => { const tr = tb.appendChild(h('tr')); tr.appendChild(h('td', null, a)); tr.appendChild(h('td', null, b)); });
  document.getElementById('help').onclick = () => help(false);
  addEventListener('keydown', onKey);
  addEventListener('resize', layout);
  addEventListener('hashchange', () => { const p = fromHash(); if (p && (p[0] !== st.i || p[1] !== st.beat)) go(p[0], -1, p[1]); });
  stage.addEventListener('click', e => { if (e.clientX < innerWidth * .25) prev(); else next(); });
  let tx = null;
  addEventListener('touchstart', e => { tx = e.touches[0].clientX; }, { passive: true });
  addEventListener('touchend', e => { if (tx == null) return; const dx = e.changedTouches[0].clientX - tx; tx = null;
    if (Math.abs(dx) > 50) { dx < 0 ? next() : prev(); } }, { passive: true });
  let idle; addEventListener('mousemove', () => { document.body.classList.remove('idle'); clearTimeout(idle);
    idle = setTimeout(() => document.body.classList.add('idle'), 2200); });
  addEventListener('contextmenu', e => { e.preventDefault(); prev(); });
}

/* ---------- stills: ?print, ?shot=N[.B], ?audit ---------- */
function printMode() {
  document.documentElement.classList.add('print');
  stage.style.transform = 'none';   // on paper the stage is its true 1920x1080, not scaled to a window
  SLIDES.forEach((S, i) => {
    S.root.style.backgroundImage = `url(${bgStill(S)})`;
    S.root.classList.add('on');
    for (const r of S.anims) apply(r, 1e9, S, () => 1e9);
    if (S.tone !== 'boring') { const n = S.root.appendChild(h('div', 'pno', `${String(i + 1).padStart(2, '0')} / ${String(SLIDES.length).padStart(2, '0')}`)); n.style.color = 'var(--fg)'; }
  });
  if (SLIDES[0] && SLIDES[0].type === 'boring') {   // on paper the opener is just its first, untouched state
    for (const r of SLIDES[0].anims) apply(r, -1e9, SLIDES[0], () => -1e9);
  }
  document.title = 'ready';
}
function shotMode() {
  const m = String(Q.get('shot')).match(/^(\d+)(?:\.(\d+))?$/) || [0, 1];
  const i = clamp(+m[1] - 1, 0, SLIDES.length - 1), S = SLIDES[i];
  const b = m[2] ? clamp(+m[2] - 1, 0, S.beats - 1) : S.beats - 1;
  st.i = i; st.beat = b; show(i); layout();
  const look = x => (x <= b ? 1e9 : -1e9);
  if (S.type === 'boring' && !m[2]) for (const r of S.anims) apply(r, -1e9, S, () => -1e9);
  else for (const r of S.anims) apply(r, look(r.b), S, look);
  drawBg(S, 6, innerWidth, innerHeight);
  document.title = 'ready';
}
function auditMode() {
  const out = { slides: SLIDES.length, webgl: !!BG, problems: [] };
  SLIDES.forEach(S => S.warn.forEach(w => out.problems.push({ slide: S.i + 1, problem: w })));
  const pre = document.body.appendChild(h('pre')); pre.id = 'audit'; pre.textContent = JSON.stringify(out);
  document.title = 'ready';
}

/* ---------- start ---------- */
async function start() {
  try {
    const stg = h('div'); stg.id = 'hud'; stage.appendChild(stg);
    await Promise.race([document.fonts.ready, new Promise(r => setTimeout(r, 3000))]);
    await Promise.all(['Inter', 'Newsreader', 'Space Grotesk', 'JetBrains Mono'].map(f => document.fonts.load(`40px '${f}'`).catch(() => 0)));
    initGL(); layout();
    buildSlides();
    if (MODE === 'print') return printMode();
    if (MODE === 'shot') return shotMode();
    if (MODE === 'audit') return auditMode();
    chrome();
    const p = fromHash() || [0, 0];
    st.i = p[0]; st.beat = p[1]; st.t0 = p[1] ? now() - 1e6 : now() + .3; st.slideT0 = now();
    show(st.i); notesUpdate();
    if (!sessionStorageGet('deck-helped')) { toast('Press ? for keys · → to start'); sessionStorageSet('deck-helped'); }
    requestAnimationFrame(frame);
  } catch (e) {
    const d = document.body.appendChild(h('div', 'ui', 'This deck could not start.\n\n' + (e && e.stack || e))); d.id = 'err';
    document.title = 'error';
    console.error(e);
  }
}
function sessionStorageGet(k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }
function sessionStorageSet(k) { try { sessionStorage.setItem(k, '1'); } catch (e) { /* private window */ } }
window.deck = { go: (i, b) => go(i - 1, -1, (b || 1) - 1), next, prev, slides: SLIDES };
start();
})();
