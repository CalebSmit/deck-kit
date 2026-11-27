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
  compare: 'blinds', steps: 'wipe', list: 'wipe', grid: 'wipe', table: 'wipe', quote: 'fade', image: 'fade', end: 'ink', boring: 'cut',
  swarm: 'iris', dots: 'wipe', tower: 'ink', range: 'wipe' };
const DEFAULT_BG = { title: 'aurora', section: 'grid', statement: 'contour', number: 'halftone', bars: 'plain', line: 'plain',
  compare: 'plain', steps: 'field', list: 'plain', grid: 'plain', table: 'plain', quote: 'rays', image: 'plain', end: 'aurora', boring: 'none',
  swarm: 'plain', dots: 'plain', tower: 'plain', range: 'plain' };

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

  /* A football field: each method's range as a floating bar on one shared
     scale, growing out from its midpoint; the concluded value is a line
     drawn down through all of them on the next step. */
  range(S, d, root) {
    const pad = root.appendChild(h('div', 'pad'));
    kickerEl(S, pad, d);
    titleEl(S, pad, d.title, { hl: d.highlight });
    const items = d.items || [], mk = d.marker;
    const vals = items.flatMap(i => [+i.low, +i.high]).concat(mk ? [+mk.value] : []);
    let lo = Math.min(...vals), hi = Math.max(...vals);
    const span0 = hi - lo || Math.abs(hi) || 1;
    lo -= span0 * .12; hi += span0 * .12;
    const step = Math.pow(10, Math.floor(Math.log10((hi - lo) / 4)));
    const tk = [1, 2, 2.5, 5, 10].map(m => m * step).find(s => (hi - lo) / s <= 6);
    lo = Math.floor(lo / tk) * tk; hi = Math.ceil(hi / tk) * tk;
    if (vals.every(v => v >= 0) && lo < 0) lo = 0;
    const pct = v => 100 * (v - lo) / (hi - lo || 1);
    const fmt = v => (d.prefix || '') + v + (d.suffix || '');
    const anyHl = items.some(i => i.highlight);
    const wrap = pad.appendChild(h('div', 'grow ff-wrap'));
    const ff = wrap.appendChild(h('div', 'ff'));
    items.forEach((it, i) => {
      const lab = ff.appendChild(h('div', 'ff-lab', it.label));
      anim(S, lab, { k: 'fade', d: .2 + i * .1, u: .6 });
      const tr = ff.appendChild(h('div', 'ff-track'));
      const a = pct(+it.low), b = pct(+it.high);
      const bar = tr.appendChild(h('div', 'ff-bar' + (anyHl && !it.highlight ? ' dull' : '')));
      Object.assign(bar.style, { left: a + '%', width: Math.max(.4, b - a) + '%' });
      anim(S, bar, { k: 'grow-x', d: .4 + i * .14, u: 1, e: 'io3' });
      const l1 = tr.appendChild(h('div', 'ff-v lo', fmt(it.low))); l1.style.right = `calc(${100 - a}% + 16px)`;
      const l2 = tr.appendChild(h('div', 'ff-v hi', fmt(it.high))); l2.style.left = `calc(${b}% + 16px)`;
      anim(S, l1, { k: 'fade', d: .9 + i * .14, u: .6 }); anim(S, l2, { k: 'fade', d: .9 + i * .14, u: .6 });
    });
    const axis = ff.appendChild(h('div', 'ff-axis')); axis.style.gridColumn = '2';
    for (let v = lo; v <= hi + 1e-9; v += tk) {
      const t = axis.appendChild(h('div', 'ff-tick', fmt(+v.toFixed(6)))); t.style.left = pct(v) + '%';
    }
    anim(S, axis, { k: 'fade', d: .3, u: .8 });
    const ov = ff.appendChild(h('div', 'ff-over'));
    if (mk) {
      const line = ov.appendChild(h('div', 'ff-mark')); line.style.left = pct(+mk.value) + '%';
      const ml = ov.appendChild(h('div', 'ff-mlab')); ml.style.left = pct(+mk.value) + '%';
      ml.appendChild(h('b', null, fmt(mk.value))); if (mk.label) ml.appendChild(h('span', null, mk.label));
      anim(S, line, { k: 'grow-y', b: 1, d: .05, u: .8, e: 'io3' });
      anim(S, ml, { k: 'rise', b: 1, d: .5, u: .7, dy: 16 });
      S.beats = 2;
    }
    if (d.callout) {
      const c = wrap.appendChild(h('div', 'callout ff-call', d.callout));
      anim(S, c, { k: 'rise', b: mk ? 1 : 1, d: mk ? .9 : .2 }); S.beats = 2;
    }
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

/* ---------- scenes: particles and 3D, on their own canvas (#scene) ----------
   Drawn between the background and the stage. Like everything else, a scene
   frame is a function of (step, seconds into it) plus the slide's clock for
   slow ambient motion, so print and screenshots get the finished picture. */
const SC = { gl: null, pts: null, mesh: null, maxPt: 64, used: false };
let VIEW = { s: 1, ox: 0, oy: 0, W: W0, H: H0, dpr: 1 };
const MOUSE = { x: -1e4, y: -1e4, on: 0 };   // in stage px

const PTS_VERT = `attribute vec2 aFrom, aTo; attribute float aSeed, aLit;
uniform float uP, uT, uLit, uSwirl, uSize, uScale, uDpr, uMaxPt; uniform vec2 uOff, uRes, uCenter, uM;
varying float vLit, vSeed, vK;
void main(){
  float k = clamp(uP*1.55 - aSeed*.55, 0., 1.); k = k*k*(3. - 2.*k);
  vec2 f = aFrom - uCenter; float a = uT*(.16 + aSeed*.22)*uSwirl;
  f = mat2(cos(a), sin(a), -sin(a), cos(a))*f + uCenter;
  vec2 to = aTo + vec2(sin(uT*1.3 + aSeed*40.), cos(uT*1.1 + aSeed*31.))*1.6*uSwirl;
  vec2 d = to - f;
  vec2 p = mix(f, to, k) + vec2(-d.y, d.x)*sin(k*3.14159)*.22*(aSeed - .5);
  vec2 dm = p - uM; float r = length(dm);                       // the cursor pushes particles aside
  p += uSwirl*normalize(dm + 1e-4)*max(0., 150. - r)*.55*k;
  vec2 w = (p*uScale + uOff)*uDpr;
  gl_Position = vec4(w.x/uRes.x*2. - 1., 1. - w.y/uRes.y*2., 0., 1.);
  gl_PointSize = min(uMaxPt, uSize*uScale*uDpr*(1. + (1. - k)*.6*uSwirl));
  vLit = clamp((uLit - aLit)*40., 0., 1.); vSeed = aSeed; vK = k;
}`;
const PTS_FRAG = `precision highp float; varying float vLit, vSeed, vK;
uniform vec3 uC1, uC2, uC3; uniform float uA1, uSwirl;
void main(){
  float d = length(gl_PointCoord - .5);
  float a = smoothstep(.5, .32, d);
  vec3 c = uSwirl > .5 ? mix(uC2, uC3, step(.78, vSeed)) : mix(uC1, uC2, vLit);
  float al = uSwirl > .5 ? a*(.55 + .45*vK) : a*mix(uA1, 1., vLit);
  gl_FragColor = vec4(c*al, al);
}`;
const MESH_VERT = `attribute vec3 aPos, aNor, aCol; attribute vec2 aUV; attribute float aWin;
uniform mat4 uVP; varying vec3 vN, vC, vW; varying vec2 vUV; varying float vWin;
void main(){ vN = aNor; vC = aCol; vW = aPos; vUV = aUV; vWin = aWin; gl_Position = uVP*vec4(aPos, 1.); }`;
const MESH_FRAG = `precision highp float; varying vec3 vN, vC, vW; varying vec2 vUV; varying float vWin;
uniform vec3 uBg, uEye; uniform float uT, uLine;
float hash(vec2 p){ p = fract(p*vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x*p.y); }
void main(){
  if (uLine > .5) {                                     // grid and outlines: vWin is the alpha
    float fade = 1. - smoothstep(6., 15., length(vW.xz));
    float a = vWin*fade; gl_FragColor = vec4(vC*a, a); return; }
  vec3 L = normalize(vec3(-.45, .85, .55));
  vec3 c = vC*(.36 + .64*max(dot(normalize(vN), L), 0.));
  if (vWin > .5) {                                      // lit windows, a few changing slowly
    vec2 g = vUV*vec2(3.2, 4.2); vec2 cell = floor(g), f = fract(g);
    float inside = step(.2, f.x)*step(f.x, .8)*step(.28, f.y)*step(f.y, .72);
    float on = step(.45, hash(cell + floor(uT*.12 + hash(cell)*9.)));
    vec3 wc = mix(vC*1.5, vec3(1.), .3);
    c = mix(c, wc, inside*on*.6); c *= 1. - inside*(1. - on)*.25; }
  float fog = clamp(length(vW - uEye)/42., 0., 1.);
  c = mix(c, uBg, fog*fog*.55);
  gl_FragColor = vec4(c, 1.);
}`;

function compile(gl, vs, fs) {
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('shader: ' + gl.getShaderInfoLog(s)); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, vs)); gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(pr);
  if (!gl.getProgramParameter(pr, gl.LINK_STATUS)) throw new Error('link: ' + gl.getProgramInfoLog(pr));
  const A = {}, U = {};
  for (let i = 0; i < gl.getProgramParameter(pr, gl.ACTIVE_ATTRIBUTES); i++) { const a = gl.getActiveAttrib(pr, i); A[a.name] = gl.getAttribLocation(pr, a.name); }
  for (let i = 0; i < gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS); i++) { const u = gl.getActiveUniform(pr, i); U[u.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(pr, u.name); }
  return { pr, A, U };
}
function initScene() {
  try {
    const gl = document.getElementById('scene').getContext('webgl', { antialias: true, alpha: true, premultipliedAlpha: true, preserveDrawingBuffer: STILL });
    if (!gl) return;
    SC.gl = gl; SC.pts = compile(gl, PTS_VERT, PTS_FRAG); SC.mesh = compile(gl, MESH_VERT, MESH_FRAG);
    SC.maxPt = gl.getParameter(gl.ALIASED_POINT_SIZE_RANGE)[1] || 64;
    SC.buf = gl.createBuffer();
  } catch (e) { console.warn(e); SC.gl = null; }
}
function sceneBegin(w, hh) {
  const gl = SC.gl, c = gl.canvas;
  if (c.width !== w || c.height !== hh) { c.width = w; c.height = hh; }
  gl.viewport(0, 0, w, hh); gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
  for (let i = 0; i < 8; i++) gl.disableVertexAttribArray(i);
  SC.used = true;
}
function sceneClear() { if (!SC.gl || !SC.used) return; const gl = SC.gl; gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT); SC.used = false; }
function attribs(gl, A, layout, stride) {
  let off = 0;
  for (const [name, n] of layout) { const loc = A[name];
    if (loc != null && loc >= 0) { gl.enableVertexAttribArray(loc); gl.vertexAttribPointer(loc, n, gl.FLOAT, false, stride * 4, off * 4); }
    off += n; }
}

/* Particles: a Float32Array of [fromX, fromY, toX, toY, seed, litOrder] in stage px. */
function drawPoints(P, o, view) {
  const gl = SC.gl, { pr, A, U } = SC.pts;
  gl.useProgram(pr);
  if (!P.buf) { P.buf = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, P.buf); gl.bufferData(gl.ARRAY_BUFFER, P.data, gl.STATIC_DRAW); }
  else gl.bindBuffer(gl.ARRAY_BUFFER, P.buf);
  attribs(gl, A, [['aFrom', 2], ['aTo', 2], ['aSeed', 1], ['aLit', 1]], 6);
  gl.uniform1f(U.uP, o.p); gl.uniform1f(U.uT, o.t); gl.uniform1f(U.uLit, o.lit); gl.uniform1f(U.uSwirl, o.swirl);
  gl.uniform1f(U.uSize, o.size); gl.uniform1f(U.uScale, view.s); gl.uniform1f(U.uDpr, view.dpr); gl.uniform1f(U.uMaxPt, SC.maxPt);
  gl.uniform2f(U.uOff, view.ox, view.oy); gl.uniform2f(U.uRes, gl.canvas.width, gl.canvas.height);
  gl.uniform2f(U.uCenter, 960, 500); gl.uniform2f(U.uM, MOUSE.x, MOUSE.y);
  gl.uniform3fv(U.uC1, hex2rgb(o.c1)); gl.uniform3fv(U.uC2, hex2rgb(o.c2)); gl.uniform3fv(U.uC3, hex2rgb(o.c3 || o.c2));
  gl.uniform1f(U.uA1, o.a1 ?? 1);
  gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.drawArrays(gl.POINTS, 0, P.n);
}
/* The headline figure, drawn once to an offscreen canvas and sampled for particle targets. */
function textTargets(text, n, r) {
  const c = document.createElement('canvas'); c.width = W0; c.height = H0;
  const x = c.getContext('2d', { willReadFrequently: true });
  let size = 470;
  const font = s => `${DISPLAY[1]} ${s}px ${DISPLAY[0]}`;
  x.font = font(size);
  while (x.measureText(text).width > 1560 && size > 120) { size -= 10; x.font = font(size); }
  x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillStyle = '#fff'; x.fillText(text, 960, 480);
  const img = x.getImageData(0, 0, W0, H0).data, pts = [];
  for (let y = 0; y < H0; y += 3) for (let xx = 0; xx < W0; xx += 3) if (img[(y * W0 + xx) * 4 + 3] > 150) pts.push(xx, y);
  const out = [];
  const m = pts.length / 2 || 1;
  for (let i = 0; i < n; i++) { const j = Math.floor(r() * m); out.push(pts[j * 2] + (r() - .5) * 2.4, pts[j * 2 + 1] + (r() - .5) * 2.4); }
  return { pts: out, size };
}

/* 3D: column-major matrices, just enough for a camera. */
const M4 = {
  persp(fy, asp, n, f) { const t = 1 / Math.tan(fy / 2); return [t / asp, 0, 0, 0, 0, t, 0, 0, 0, 0, (f + n) / (n - f), -1, 0, 0, 2 * f * n / (n - f), 0]; },
  look(e, c, u) {
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], nrm = a => { const l = Math.hypot(...a) || 1; return a.map(v => v / l); };
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const z = nrm(sub(e, c)), x = nrm(cross(u, z)), y = cross(z, x);
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, -dot(x, e), -dot(y, e), -dot(z, e), 1];
  },
  mul(a, b) { const o = new Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { let s = 0; for (let k = 0; k < 4; k++) s += a[k * 4 + j] * b[i * 4 + k]; o[i * 4 + j] = s; } return o; },
  shift(x, y) { return [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, y, 0, 1]; },
  project(m, p) { const x = m[0] * p[0] + m[4] * p[1] + m[8] * p[2] + m[12], y = m[1] * p[0] + m[5] * p[1] + m[9] * p[2] + m[13],
    w = m[3] * p[0] + m[7] * p[1] + m[11] * p[2] + m[15]; return [x / w, y / w]; },
};
/* clip space -> stage px, so DOM labels sit on 3D points */
function clipToStage(c, view) { return [((c[0] * .5 + .5) * view.W - view.ox) / view.s, ((.5 - c[1] * .5) * view.H - view.oy) / view.s]; }

function drawTowers(o, view) {
  const gl = SC.gl, { pr, A, U } = SC.mesh;
  gl.useProgram(pr);
  const n = o.h.length, w = 1.3, gap = .75, tot = n * w + (n - 1) * gap;
  const V = [], L = [];
  const quad = (p, nor, col, uvs, win) => { for (const i of [0, 1, 2, 0, 2, 3]) V.push(...p[i], ...nor, ...col, ...uvs[i], win); };
  const xs = [];
  for (let i = 0; i < n; i++) {
    const x0 = -tot / 2 + i * (w + gap), x1 = x0 + w, z0 = -w / 2, z1 = w / 2, hh = Math.max(.002, o.h[i]), col = o.col[i];
    xs.push((x0 + x1) / 2);
    const u0 = i * 7.3;
    quad([[x0, 0, z1], [x1, 0, z1], [x1, hh, z1], [x0, hh, z1]], [0, 0, 1], col, [[u0, 0], [u0 + w, 0], [u0 + w, hh], [u0, hh]], 1);
    quad([[x1, 0, z0], [x0, 0, z0], [x0, hh, z0], [x1, hh, z0]], [0, 0, -1], col, [[u0, 0], [u0 + w, 0], [u0 + w, hh], [u0, hh]], 1);
    quad([[x0, 0, z0], [x0, 0, z1], [x0, hh, z1], [x0, hh, z0]], [-1, 0, 0], col, [[u0 + 3, 0], [u0 + 4, 0], [u0 + 4, hh], [u0 + 3, hh]], 1);
    quad([[x1, 0, z1], [x1, 0, z0], [x1, hh, z0], [x1, hh, z1]], [1, 0, 0], col, [[u0 + 5, 0], [u0 + 6, 0], [u0 + 6, hh], [u0 + 5, hh]], 1);
    quad([[x0, hh, z1], [x1, hh, z1], [x1, hh, z0], [x0, hh, z0]], [0, 1, 0], col.map(v => Math.min(1, v * 1.15)), [[0, 0], [1, 0], [1, 1], [0, 1]], 0);
    const ec = o.edge[i], ea = o.edgeA[i];   // outlines at the corners and the roof
    for (const [a, b] of [[[x0, 0, z1], [x0, hh, z1]], [[x1, 0, z1], [x1, hh, z1]], [[x1, 0, z0], [x1, hh, z0]], [[x0, 0, z0], [x0, hh, z0]],
      [[x0, hh, z1], [x1, hh, z1]], [[x1, hh, z1], [x1, hh, z0]], [[x1, hh, z0], [x0, hh, z0]], [[x0, hh, z0], [x0, hh, z1]]])
      L.push(...a, 0, 1, 0, ...ec, 0, 0, ea, ...b, 0, 1, 0, ...ec, 0, 0, ea);
  }
  for (let g = -14; g <= 14; g++) {   // the ground grid
    L.push(g, 0, -14, 0, 1, 0, ...o.grid, 0, 0, .14, g, 0, 14, 0, 1, 0, ...o.grid, 0, 0, .14);
    L.push(-14, 0, g, 0, 1, 0, ...o.grid, 0, 0, .14, 14, 0, g, 0, 1, 0, ...o.grid, 0, 0, .14);
  }
  const W = gl.canvas.width, H = gl.canvas.height, asp = W / H;
  const top = Math.max(...o.hmax);
  const tgt = [0, top * .42, 0];
  const ang = o.ang, el = .3, R = o.R;
  const eye = [tgt[0] + R * Math.cos(el) * Math.sin(ang), tgt[1] + R * Math.sin(el), tgt[2] + R * Math.cos(el) * Math.cos(ang)];
  // fit the whole row in view whatever the window's shape, then nudge it below the title
  const fov = 2 * Math.atan(Math.max(.29, (tot * .56) / (R * Math.max(.9, asp))));
  const VP = M4.mul(M4.shift(-.02, -.22), M4.mul(M4.persp(fov, asp, .1, 100), M4.look(eye, tgt, [0, 1, 0])));
  gl.uniformMatrix4fv(U.uVP, false, new Float32Array(VP));
  gl.uniform3fv(U.uBg, hex2rgb(o.bg)); gl.uniform3fv(U.uEye, eye); gl.uniform1f(U.uT, o.t);
  gl.bindBuffer(gl.ARRAY_BUFFER, SC.buf);
  const lay = [['aPos', 3], ['aNor', 3], ['aCol', 3], ['aUV', 2], ['aWin', 1]];
  gl.enable(gl.DEPTH_TEST); gl.depthFunc(gl.LEQUAL);
  // grid and outlines first with depth writes off, so the towers cover the grid behind them
  gl.enable(gl.BLEND); gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
  gl.uniform1f(U.uLine, 1);
  const gridN = 29 * 4;
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(L.slice(L.length - gridN * 12)), gl.DYNAMIC_DRAW);
  attribs(gl, A, lay, 12); gl.depthMask(false); gl.drawArrays(gl.LINES, 0, gridN); gl.depthMask(true);
  gl.uniform1f(U.uLine, 0); gl.disable(gl.BLEND);
  gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1, 1);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(V), gl.DYNAMIC_DRAW);
  attribs(gl, A, lay, 12); gl.drawArrays(gl.TRIANGLES, 0, V.length / 12);
  gl.disable(gl.POLYGON_OFFSET_FILL);
  gl.uniform1f(U.uLine, 1); gl.enable(gl.BLEND);
  const edges = L.length / 12 - gridN;
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array(L.slice(0, edges * 12)), gl.DYNAMIC_DRAW);
  attribs(gl, A, lay, 12); gl.drawArrays(gl.LINES, 0, edges);
  gl.disable(gl.DEPTH_TEST);
  return { VP, xs };
}

const fgOf = tone => ({ dark: TH.paper, light: TH.ink, accent: TH.ink, boring: '#000' }[tone]);
const mix3 = (a, b, t) => a.map((v, i) => lerp(v, b[i], t));
function absText(root, cls, text, top) {
  const e = root.appendChild(h('div', cls, text));
  Object.assign(e.style, { position: 'absolute', left: '128px', right: '128px', top: top + 'px', textAlign: 'center', margin: '0 auto' });
  return e;
}

/* Spectacle slides. Without WebGL each falls back to its plain cousin
   (swarm -> number, dots -> number, tower -> bars), so a deck never breaks. */
Object.assign(TYPES, {
  swarm(S, d, root) {
    if (!SC.gl) return TYPES.number(S, d, root);
    const tone = S.tone;
    if (d.kicker) { const k = absText(root, 'kicker', d.kicker, 150); anim(S, k, { k: 'rise', d: .1, u: .7, dy: 20 }); }
    root.appendChild(h('div', 'sr', d.value));
    const lab = absText(root, 'swarm-label', d.label, 780); lab.style.maxWidth = '1400px';
    anim(S, lab, { k: 'rise', d: 2.5, u: .9 });
    if (d.context) { const c = absText(root, 'body muted', d.context, 900); c.style.maxWidth = '1200px'; c.style.fontSize = '32px';
      anim(S, c, { k: 'rise', b: 1, d: .05 }); S.beats = 2; }
    const r = rng(11), N = 5600, T = textTargets(String(d.value), N, r), data = new Float32Array(N * 6);
    for (let i = 0; i < N; i++) {
      const a = r() * Math.PI * 2, rad = 240 + Math.pow(r(), .55) * 1200;
      data.set([960 + Math.cos(a) * rad, 500 + Math.sin(a) * rad * .5, T.pts[i * 2], T.pts[i * 2 + 1], r(), 9], i * 6);
    }
    const P = { data, n: N }, tc = toneColors(tone);
    S.scene = { draw(view, look) {
      drawPoints(P, { p: clamp((look(0) - .4) / 2.4), t: S.clock, lit: 0, swirl: 1, size: 4.4, c1: tc[1], c2: tc[1], c3: tc[2] }, view);
    } };
    sourceEl(S, root, d);
  },

  dots(S, d, root) {
    const total = d.total || 100, count = d.count;
    if (!SC.gl) return TYPES.number(S, { value: `${count}/${total}`, label: d.label, kicker: d.kicker, context: d.context, source: d.source }, root);
    const pad = root.appendChild(h('div', 'pad mid')); pad.style.right = '1000px';
    kickerEl(S, pad, d);
    const v = pad.appendChild(h('div', 'display dots-v'));
    const num = v.appendChild(h('span', null, String(count)));
    const of = v.appendChild(h('span', 'dots-of', ` in ${total}`));
    const r1 = anim(S, num, { k: 'count', d: 1.6, u: 1.6, e: 'lin' }); r1.num = parseNum(String(count)); r1.text = String(count);
    anim(S, of, { k: 'fade', d: 1.6, u: .8 });
    const l = pad.appendChild(h('p', 'body', d.label)); l.style.fontSize = '42px'; l.style.marginTop = '30px';
    l.style.fontFamily = 'var(--display)'; l.style.fontWeight = 'var(--display-weight)'; l.style.lineHeight = '1.15';
    anim(S, l, { k: 'rise', d: .4, u: .9 });
    if (d.context) { const c = pad.appendChild(h('p', 'body muted', d.context)); c.style.marginTop = '28px'; c.style.fontSize = '30px';
      anim(S, c, { k: 'rise', b: 1, d: .05 }); S.beats = 2; }
    const X0 = 1010, X1 = 1792, Y0 = 150, Y1 = 930, rw = X1 - X0, rh = Y1 - Y0;
    const cols = Math.max(1, Math.round(Math.sqrt(total * rw / rh))), rows = Math.ceil(total / cols);
    const sp = Math.min(rw / cols, rh / rows), gx = X0 + (rw - sp * cols) / 2, gy = Y0 + (rh - sp * rows) / 2;
    const r = rng(5), data = new Float32Array(total * 6);
    for (let i = 0; i < total; i++) {
      const cx = i % cols, cy = Math.floor(i / cols), tx = gx + (cx + .5) * sp, ty = gy + (cy + .5) * sp;
      data.set([tx + 420 + r() * 600, ty + (r() - .5) * 700, tx, ty, ((cx + cy) / (cols + rows)) * .8 + r() * .2, i < count ? i / total : 9], i * 6);
    }
    const P = { data, n: total }, tone = S.tone;
    S.scene = { draw(view, look) {
      const t = look(0), lp = clamp((t - 1.6) / 1.6);
      drawPoints(P, { p: clamp((t - .15) / 1.7), t: S.clock, lit: lp > 0 ? lp * count / total + .012 : -1, swirl: 0,
        size: sp * .64, c1: fgOf(tone), c2: toneColors(tone)[1], a1: tone === 'dark' ? .2 : .26 }, view);
    } };
    sourceEl(S, root, d);
  },

  tower(S, d, root) {
    if (!SC.gl) return TYPES.bars(S, d, root);
    const pad = root.appendChild(h('div', 'pad'));
    kickerEl(S, pad, d);
    titleEl(S, pad, d.title, { hl: d.highlight });
    const items = d.items || [], max = Math.max(...items.map(i => +i.value)) || 1, anyHl = items.some(i => i.highlight);
    const fmt = v => (d.prefix || '') + v + (d.suffix || '');
    const labs = items.map(it => {
      const v = root.appendChild(h('div', 'tw-val', fmt(it.value))), l = root.appendChild(h('div', 'tw-lab', it.label));
      return { v, l, num: parseNum(fmt(it.value)) };
    });
    if (d.callout) { const c = root.appendChild(h('div', 'callout', d.callout)); c.style.right = '128px'; c.style.top = '300px';
      anim(S, c, { k: 'rise', b: 1, d: .2 }); S.beats = 2; }
    const HM = 5.4;
    S.scene = { draw(view, look) {
      const t = look(0), dim = d.callout ? EASE.out3(clamp(look(1) / .7)) : 0;
      const tc = toneColors(S.tone), bg = hex2rgb(tc[0]), ac = hex2rgb(tc[1]), fg = hex2rgb(fgOf(S.tone));
      const ks = items.map((_, i) => EASE.io3(clamp((t - .35 - i * .14) / 1.5)));
      const hl = it => it.highlight || !anyHl;
      const res = drawTowers({
        h: items.map((it, i) => HM * it.value / max * ks[i]), hmax: [HM], t: S.clock, bg: tc[0], grid: fg,
        col: items.map(it => hl(it) ? ac : mix3(mix3(bg, fg, .2), bg, dim * .5)),
        edge: items.map(it => hl(it) ? mix3(ac, [1, 1, 1], .35) : fg),
        edgeA: items.map(it => hl(it) ? .9 : .2 * (1 - dim * .6)),
        ang: -.6 + Math.sin(S.clock * .07) * .12 + (MOUSE.on ? (MOUSE.x / W0 - .5) * .3 : 0),
        R: lerp(24, 19, EASE.out3(clamp(t / 3.4))),
      }, view);
      items.forEach((it, i) => {
        const hh = HM * it.value / max * ks[i], L2 = labs[i];
        const [vx, vy] = clipToStage(M4.project(res.VP, [res.xs[i], hh + .3, 0]), view);
        const [lx, ly] = clipToStage(M4.project(res.VP, [res.xs[i], 0, 2.6]), view);
        Object.assign(L2.v.style, { left: vx + 'px', top: vy + 'px', opacity: clamp(ks[i] * 3) * (hl(it) ? 1 : 1 - dim * .55) });
        Object.assign(L2.l.style, { left: lx + "px", top: Math.min(ly, 990) + "px", opacity: clamp(t / .6) * (hl(it) ? 1 : 1 - dim * .4) });
        L2.v.textContent = ks[i] >= 1 || !L2.num ? fmt(it.value) : fmtNum(L2.num, L2.num.n * ks[i]);
        L2.v.classList.toggle('on', !!hl(it) && anyHl);
      });
    } };
    sourceEl(S, root, d);
  },
});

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
  S.root.querySelectorAll('h1,h2,p,li,div.v,div.val,div.lab,.callout,.kicker,blockquote,.by,.source,h4,text,.swarm-label,.dots-v').forEach(el => {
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
uniform vec3 C0, C1, C2; uniform vec2 M; ${GLSL_NOISE}
void main(){
  vec2 uv = v, p = vec2(uv.x*R.x/R.y, uv.y);
  vec3 c = C0; float glow = 1. - length(uv - vec2(.25, .85))*.9;
  c = mix(c, mix(C0, C1, .5), clamp(glow, 0., 1.)*.06);
  c = mix(c, C1, .055*exp(-length((uv - M)*vec2(R.x/R.y, 1.))*3.2));   // a soft light follows the cursor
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
  if (U.M) gl.uniform2f(U.M, MOUSE.on ? (MOUSE.x * VIEW.s + VIEW.ox) / VIEW.W : -9, MOUSE.on ? 1 - (MOUSE.y * VIEW.s + VIEW.oy) / VIEW.H : -9);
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
function drawScene(S, look, view = VIEW) {
  if (!S.scene || !SC.gl) { sceneClear(); return; }
  sceneBegin(Math.round(view.W * view.dpr), Math.round(view.H * view.dpr));
  S.scene.draw(view, look);
}
/* A still of a slide: its scene (if any) over its background, as CSS background layers. */
function stillLayers(S, w = 1920, hh = 1080) {
  const bg = bgStill(S, w, hh);
  if (!S.scene || !SC.gl) return bg ? `url(${bg})` : '';
  drawScene(S, () => 1e9, { s: w / W0, ox: 0, oy: 0, W: w, H: hh, dpr: 1 });
  const sc = SC.gl.canvas.toDataURL('image/png');
  return `url(${sc}), url(${bg})`;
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
  VIEW = { s, ox: (W - W0 * s) / 2, oy: (H - H0 * s) / 2, W, H, dpr: Math.min(devicePixelRatio || 1, 2) };
  stage.style.transform = `translate(${VIEW.ox}px, ${VIEW.oy}px) scale(${s})`;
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
  drawScene(S, look);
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
    for (const r of S.anims) apply(r, 1e9, S, () => 1e9);
    th.style.backgroundImage = stillLayers(S, 960, 540);
    const c = S.root.cloneNode(true); c.classList.add('on'); c.style.background = 'transparent';
    th.appendChild(c);
    th.appendChild(h('i', null, String(i + 1)));
    requestAnimationFrame(() => { c.style.transform = `scale(${th.clientWidth / W0})`; });
    th.onclick = () => { overview(false); go(i, -1, 0); };
  });
  layout();   // stills drew labels for a 16:9 still; put the live ones back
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
  addEventListener('mousemove', e => { MOUSE.x = (e.clientX - VIEW.ox) / VIEW.s; MOUSE.y = (e.clientY - VIEW.oy) / VIEW.s; MOUSE.on = 1; });
  document.addEventListener('mouseleave', () => { MOUSE.on = 0; MOUSE.x = MOUSE.y = -1e4; });
  let idle; addEventListener('mousemove', () => { document.body.classList.remove('idle'); clearTimeout(idle);
    idle = setTimeout(() => document.body.classList.add('idle'), 2200); });
  addEventListener('contextmenu', e => { e.preventDefault(); prev(); });
}

/* ---------- stills: ?print, ?shot=N[.B], ?audit ---------- */
function printMode() {
  document.documentElement.classList.add('print');
  stage.style.transform = 'none';   // on paper the stage is its true 1920x1080, not scaled to a window
  SLIDES.forEach((S, i) => {
    S.root.classList.add('on');
    for (const r of S.anims) apply(r, 1e9, S, () => 1e9);
    S.root.style.backgroundImage = stillLayers(S);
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
  const at = Q.get('at');   // ?shot=4&at=0.8: that step, 0.8 s in (for checking motion)
  const look = x => (x < b ? 1e9 : x > b ? -1e9 : at != null ? +at : 1e9);
  S.clock = at != null ? +at : 6;
  if (S.type === 'boring' && !m[2]) for (const r of S.anims) apply(r, -1e9, S, () => -1e9);
  else for (const r of S.anims) apply(r, look(r.b), S, look);
  drawBg(S, S.clock, innerWidth, innerHeight);
  drawScene(S, look);
  document.title = 'ready';
}
function auditMode() {
  // beats, notes and a plain-text title per slide: the PowerPoint export needs them
  const out = { slides: SLIDES.length, webgl: !!BG, problems: [],
    info: SLIDES.map(S => ({ beats: S.beats, notes: Array.from({ length: S.beats }, (_, b) => notesText(S, b)),
      title: String(S.d.title || S.d.text || S.d.value || S.d.quote || S.type) })) };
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
    initGL(); initScene(); layout();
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
