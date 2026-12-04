// #7 E-Signature & PDF Signer: draw / type / reuse signatures, drag + resize onto pages, save as a new PDF.
import { h, btn, iconBtn, tabs, seg, check, field, dropzone, lib, openPdf, renderPage, outputBar, busy, toast, baseName, errMsg, isPdf, store, sheet } from '../lib.js';
import { icon } from '../icons.js';

export function mount(root, ctx) {
  root.append(dropzone({ title: 'Choose a PDF to sign', text: 'Draw your signature with a finger, mouse or pen. The signed copy is saved as a new file.', accept: 'application/pdf', ic: 'sign', onFiles: (f) => open(f[0]) }));
  let io;

  async function open(file) {
    if (!isPdf(file)) { toast('Please choose a PDF'); return; }
    const b = busy('Opening PDF…');
    let bytes, doc;
    try { bytes = new Uint8Array(await file.arrayBuffer()); doc = await openPdf(bytes); }
    catch (e) { b.done(); toast(/password/i.test(errMsg(e)) ? 'This PDF is password-protected.' : errMsg(e)); return; }
    b.done();
    const places = [];               // { page, x, y, w, h (0..1 of page box), src (png dataURL), el }
    const docEl = h('div', { class: 'doc' });
    const pageEls = [];
    io?.disconnect();
    io = new IntersectionObserver((ents) => ents.forEach(async (en) => {
      if (!en.isIntersecting || en.target.dataset.done) return;
      en.target.dataset.done = 1;
      const width = Math.min(1600, Math.round(Math.min(900, docEl.clientWidth || 360) * Math.min(2, devicePixelRatio || 1)));
      try { const c = await renderPage(doc, +en.target.dataset.n, width); en.target.querySelector('canvas').replaceWith(c); } catch {}
    }), { rootMargin: '600px' });
    for (let n = 1; n <= doc.numPages; n++) {
      const pg = await doc.getPage(n), vp = pg.getViewport({ scale: 1 });
      const el = h('div', { class: 'docpage', 'data-n': n, style: { aspectRatio: `${vp.width} / ${vp.height}`, maxWidth: '900px' } },
        h('canvas'), h('span', { class: 'pnum' }, `${n} / ${doc.numPages}`));
      pageEls.push(el); docEl.append(el); io.observe(el);
    }

    const save = outputBar(build, () => `${baseName(file.name)} (signed).pdf`, 'sign');
    const bar = h('div', { class: 'panel', style: { position: 'sticky', top: '64px', zIndex: 5 } },
      h('div', { class: 'row' },
        btn('Signature', { icon: 'sign', kind: 'filled', onclick: () => signatureSheet((src, ratio) => place(src, ratio, 0.34)) }),
        btn('Date', { icon: 'calendar', kind: 'tonal', onclick: () => { const [src, r] = textImage(new Date().toLocaleDateString(), 'Helvetica, Arial, sans-serif'); place(src, r, 0.2); } }),
        btn('Text', { icon: 'type', kind: 'tonal', onclick: () => textSheet((t) => { const [src, r] = textImage(t, 'Helvetica, Arial, sans-serif'); place(src, r, 0.3); }) }),
        btn('Initials', { icon: 'edit', kind: 'outline', onclick: () => signatureSheet((src, ratio) => place(src, ratio, 0.14), 'Initials') })),
      h('p', { class: 'hint' }, 'Drag to move · pull the round corner to resize · scroll to any page first.'));
    root.replaceChildren(bar, docEl, h('div', { class: 'panel' }, h('h3', {}, 'Save signed copy'), save));

    function visiblePage() {
      let best = pageEls[0], area = -1;
      for (const el of pageEls) {
        const r = el.getBoundingClientRect(), a = Math.max(0, Math.min(r.bottom, innerHeight) - Math.max(r.top, 0));
        if (a > area) { area = a; best = el; }
      }
      return best;
    }
    function place(src, ratio, wFrac) {
      const pageEl = visiblePage(), pr = pageEl.getBoundingClientRect();
      const w = wFrac, hFrac = (w * pr.width / ratio) / pr.height;
      const r = pageEl.getBoundingClientRect();
      const visTop = Math.max(0, -r.top) / r.height, visBot = Math.min(r.height, innerHeight - r.top) / r.height;
      const p = { page: +pageEl.dataset.n, x: 0.5 - w / 2, y: Math.min(1 - hFrac, Math.max(0, (visTop + visBot) / 2 - hFrac / 2)), w, h: hFrac, src, ratio };
      places.push(p);
      draw(p, pageEl);
    }
    function draw(p, pageEl) {
      const el = h('div', { class: 'place' }, h('img', { src: p.src, alt: '' }), h('span', { class: 'rs', 'aria-label': 'Resize' }),
        h('button', { class: 'x', 'aria-label': 'Remove', html: icon('close'), onclick: (e) => { e.stopPropagation(); el.remove(); places.splice(places.indexOf(p), 1); } }));
      const pos = () => Object.assign(el.style, { left: p.x * 100 + '%', top: p.y * 100 + '%', width: p.w * 100 + '%', height: p.h * 100 + '%' });
      pos(); pageEl.append(el);
      el.addEventListener('pointerdown', (e) => {
        if (e.target.closest('.x')) return;
        e.preventDefault(); el.setPointerCapture(e.pointerId);
        const resize = !!e.target.closest('.rs'), r = pageEl.getBoundingClientRect();
        const sx = e.clientX, sy = e.clientY, o = { ...p };
        const move = (ev) => {
          const dx = (ev.clientX - sx) / r.width, dy = (ev.clientY - sy) / r.height;
          if (resize) {
            p.w = Math.max(0.05, Math.min(1 - p.x, o.w + dx));
            p.h = (p.w * r.width / p.ratio) / r.height;
          } else {
            p.x = Math.min(1 - p.w, Math.max(0, o.x + dx)); p.y = Math.min(1 - p.h, Math.max(0, o.y + dy));
          }
          pos();
        };
        const up = () => { el.removeEventListener('pointermove', move); el.removeEventListener('pointerup', up); el.removeEventListener('pointercancel', up); };
        el.addEventListener('pointermove', move); el.addEventListener('pointerup', up); el.addEventListener('pointercancel', up);
      });
    }

    async function build() {
      if (!places.length) { toast('Add a signature first'); throw new Error('Nothing placed'); }
      const b = busy('Signing…');
      try {
        const { PDFDocument, degrees } = await lib('pdflib');
        const pdf = await PDFDocument.load(bytes, { ignoreEncryption: true });
        const cache = new Map();
        for (const p of places) {
          if (!cache.has(p.src)) cache.set(p.src, await pdf.embedPng(p.src));
          const img = cache.get(p.src), page = pdf.getPage(p.page - 1);
          const { width: W, height: H } = page.getSize(), rot = ((page.getRotation().angle % 360) + 360) % 360;
          const map = (u, v) => rot === 90 ? [v * W, u * H] : rot === 180 ? [(1 - u) * W, v * H] : rot === 270 ? [(1 - v) * W, (1 - u) * H] : [u * W, (1 - v) * H];
          const [x, y] = map(p.x, p.y + p.h), vw = rot % 180 ? H : W, vh = rot % 180 ? W : H;
          page.drawImage(img, { x, y, width: p.w * vw, height: p.h * vh, rotate: degrees(rot) });
        }
        return new Blob([await pdf.save()], { type: 'application/pdf' });
      } finally { b.done(); }
    }
  }

  /* ---------- Signature sheet ---------- */
  function signatureSheet(onUse, title = 'Signature') {
    let mode = (store.get('sigs', []).length ? 'saved' : 'draw'), color = store.get('sigColor', '#111111'), keep = true;
    const area = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px' } });
    let pad, typed;
    const s = sheet(title, (b) => {
      b.append(tabs([['draw', 'Draw'], ['type', 'Type'], ['saved', 'Saved']], mode, (v) => { mode = v; drawMode(); }),
        h('div', { class: 'row' }, seg([['#111111', 'Black'], ['#1a3fa8', 'Blue']], color, (v) => { color = v; store.set('sigColor', v); pad?.recolor(v); typed?.refresh(); })),
        area);
      drawMode();
    }, h('div', { class: 'row' }, btn('Cancel', { kind: 'text', onclick: () => s.close() }), btn('Use', { icon: 'check', kind: 'filled', onclick: use })));
    function drawMode() {
      pad = typed = null;
      if (mode === 'draw') {
        pad = sigPad(color);
        area.replaceChildren(pad.el, h('div', { class: 'row between' },
          h('div', { class: 'row' }, btn('Undo', { icon: 'undo', kind: 'outline', onclick: () => pad.undo() }), btn('Clear', { kind: 'text', onclick: () => pad.clear() })),
          check('Save for next time', keep, (v) => (keep = v))));
        requestAnimationFrame(() => pad.fit());
      } else if (mode === 'type') {
        const inp = h('input', { placeholder: 'Your name', 'aria-label': 'Your name', value: store.get('sigName', '') });
        const fontSel = seg([['cursive', 'Script'], ['"Brush Script MT","Segoe Script",cursive', 'Brush'], ['Georgia,serif', 'Serif']], 'cursive', () => typed.refresh());
        const prev = h('div', { class: 'stage', style: { background: '#fff', minHeight: '100px' } });
        typed = { refresh() { const font = fontSel.querySelector('[aria-pressed=true]').dataset.v; const [src] = textImage(inp.value || ' ', font, color, true); prev.replaceChildren(h('img', { src, alt: '', style: { maxHeight: '90px' } })); typed.font = font; } };
        inp.addEventListener('input', () => { store.set('sigName', inp.value); typed.refresh(); });
        typed.inp = inp;
        area.replaceChildren(field('Type your name', inp), fontSel, prev, check('Save for next time', keep, (v) => (keep = v)));
        typed.refresh();
      } else {
        const sigs = store.get('sigs', []);
        area.replaceChildren(sigs.length
          ? h('div', { class: 'sig-list' }, sigs.map((src, i) => h('button', { type: 'button', 'aria-label': 'Use saved signature ' + (i + 1), onclick: () => { s.close(); onUse(src, ratioOf(src)); } }, h('img', { src, alt: '' }))))
          : h('p', { class: 'hint' }, 'No saved signatures yet. Draw one and keep “Save for next time” ticked.'),
          sigs.length ? btn('Delete saved', { kind: 'text', cls: 'danger', onclick: () => { store.set('sigs', []); drawMode(); } }) : null);
      }
    }
    async function use() {
      let src;
      if (mode === 'draw') { if (pad.empty()) { toast('Draw your signature first'); return; } src = pad.png(); }
      else if (mode === 'type') { if (!typed.inp.value.trim()) { toast('Type your name first'); return; } [src] = textImage(typed.inp.value.trim(), typed.font, color, true); }
      else { toast('Tap a saved signature'); return; }
      if (keep) {
        const max = ctx.pro() ? 8 : 1;
        const sigs = [src, ...store.get('sigs', [])].slice(0, max);
        store.set('sigs', sigs);
        if (!ctx.pro() && store.get('sigs', []).length >= 1) toast('Saved. Free keeps 1 signature; Pro keeps more.');
      }
      s.close();
      onUse(src, await ratioAsync(src));
    }
  }
  function textSheet(onUse) {
    const inp = h('input', { placeholder: 'Text to add', 'aria-label': 'Text to add' });
    const s = sheet('Add text', (b) => { b.append(field('Text', inp)); setTimeout(() => inp.focus(), 50); },
      h('div', { class: 'row' }, btn('Cancel', { kind: 'text', onclick: () => s.close() }), btn('Add', { kind: 'filled', onclick: () => { if (inp.value.trim()) { s.close(); onUse(inp.value.trim()); } } })));
  }
  return () => io?.disconnect();
}

const ratioCache = new Map();
function ratioOf(src) { return ratioCache.get(src) || 3; }
function ratioAsync(src) {
  return new Promise((res) => { const im = new Image(); im.onload = () => { const r = im.width / im.height; ratioCache.set(src, r); res(r); }; im.onerror = () => res(3); im.src = src; });
}
// warm ratio cache for saved signatures
for (const s of store.get('sigs', [])) ratioAsync(s);

/** Render text into a tight transparent PNG. Returns [dataURL, aspectRatio]. */
function textImage(text, font, color = '#111', big = false) {
  const size = big ? 120 : 64, c = document.createElement('canvas'), x = c.getContext('2d');
  x.font = `${size}px ${font}`;
  const w = Math.ceil(x.measureText(text).width) + size * 0.6, hh = Math.ceil(size * 1.5);
  c.width = Math.max(10, w); c.height = hh;
  x.font = `${size}px ${font}`; x.fillStyle = color; x.textBaseline = 'middle';
  x.fillText(text, size * 0.3, hh / 2);
  const src = c.toDataURL('image/png');
  ratioCache.set(src, c.width / c.height);
  return [src, c.width / c.height];
}

/** Smooth, speed-sensitive signature pad. */
function sigPad(color) {
  const el = h('canvas', { class: 'sigpad', 'aria-label': 'Signature pad' });
  const x = el.getContext('2d');
  let strokes = [], cur = null, dpr = 1;
  function fit() {
    dpr = Math.min(3, devicePixelRatio || 1);
    el.width = el.clientWidth * dpr; el.height = el.clientHeight * dpr; redraw();
  }
  function seg(a, b, w) {
    x.strokeStyle = color; x.lineCap = x.lineJoin = 'round'; x.lineWidth = w * dpr;
    x.beginPath(); x.moveTo(a.x * dpr, a.y * dpr);
    x.quadraticCurveTo(a.x * dpr, a.y * dpr, (a.x + b.x) / 2 * dpr, (a.y + b.y) / 2 * dpr);
    x.lineTo(b.x * dpr, b.y * dpr); x.stroke();
  }
  function redraw() {
    x.clearRect(0, 0, el.width, el.height);
    for (const s of strokes) {
      if (s.length === 1) { x.fillStyle = color; x.beginPath(); x.arc(s[0].x * dpr, s[0].y * dpr, 1.6 * dpr, 0, 7); x.fill(); }
      for (let i = 1; i < s.length; i++) seg(s[i - 1], s[i], s[i].w);
    }
  }
  const pos = (e) => { const r = el.getBoundingClientRect(); return { x: e.clientX - r.left, y: e.clientY - r.top, t: e.timeStamp }; };
  el.addEventListener('pointerdown', (e) => { e.preventDefault(); el.setPointerCapture(e.pointerId); cur = [{ ...pos(e), w: 3 }]; strokes.push(cur); redraw(); });
  el.addEventListener('pointermove', (e) => {
    if (!cur) return;
    const p = pos(e), l = cur[cur.length - 1], v = Math.hypot(p.x - l.x, p.y - l.y) / Math.max(1, p.t - l.t);
    const target = e.pressure && e.pointerType === 'pen' ? 1.2 + e.pressure * 3.5 : Math.max(1.4, Math.min(4.2, 4.4 - v * 1.4));
    p.w = l.w + (target - l.w) * 0.35;
    cur.push(p); seg(l, p, p.w);
  });
  const end = () => { cur = null; };
  el.addEventListener('pointerup', end); el.addEventListener('pointercancel', end);
  return {
    el, fit,
    undo() { strokes.pop(); redraw(); },
    clear() { strokes = []; redraw(); },
    empty: () => !strokes.length,
    recolor(c) { color = c; redraw(); },
    png() {
      const d = x.getImageData(0, 0, el.width, el.height).data;
      let x0 = el.width, y0 = el.height, x1 = 0, y1 = 0;
      for (let yy = 0; yy < el.height; yy++) for (let xx = 0; xx < el.width; xx++) if (d[(yy * el.width + xx) * 4 + 3] > 8) {
        if (xx < x0) x0 = xx; if (xx > x1) x1 = xx; if (yy < y0) y0 = yy; if (yy > y1) y1 = yy;
      }
      const pad = 8 * dpr; x0 = Math.max(0, x0 - pad); y0 = Math.max(0, y0 - pad); x1 = Math.min(el.width - 1, x1 + pad); y1 = Math.min(el.height - 1, y1 + pad);
      const c = document.createElement('canvas'); c.width = x1 - x0 + 1; c.height = y1 - y0 + 1;
      c.getContext('2d').drawImage(el, x0, y0, c.width, c.height, 0, 0, c.width, c.height);
      const src = c.toDataURL('image/png'); ratioCache.set(src, c.width / c.height);
      return src;
    },
  };
}
