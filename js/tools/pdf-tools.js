// #4 PDF Merger & Splitter: merge PDFs + images with drag reorder; split, extract, remove and reorder pages.
import { h, btn, iconBtn, tabs, field, select, dropzone, pickFiles, lib, openPdf, renderPage, decodeImage, toCanvas, addImagePage,
  zipBlobs, outputBar, busy, toast, fmtBytes, baseName, errMsg, sortable, isPdf, isImage, stamp, store } from '../lib.js';
import { icon } from '../icons.js';

export function mount(root) {
  let mode = store.get('pdfMode', 'merge');
  const area = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px' } });
  root.append(tabs([['merge', 'Merge'], ['split', 'Split & pages']], mode, (v) => { mode = v; store.set('pdfMode', v); draw(); }), area);
  const draw = () => area.replaceChildren(mode === 'merge' ? merge() : split());
  draw();
}

function resultPanel() {
  const el = h('div', { class: 'panel', hidden: true });
  el.show = (blob, name, tool, note) => {
    el.hidden = false;
    el.replaceChildren(h('div', { class: 'row between' }, h('h3', {}, 'Ready'), h('span', { class: 'badge' }, fmtBytes(blob.size))),
      h('p', { class: 'hint' }, name + (note ? ' · ' + note : '')), outputBar(blob, name, tool));
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
  };
  return el;
}
function pdfErr(e) {
  return /password/i.test(errMsg(e)) || e?.name === 'PasswordException' ? 'This PDF is password-protected. Remove the password first.' : errMsg(e);
}

/* ---------------- Merge ---------------- */
function merge() {
  const items = []; let seq = 0, imgSize = 'a4';
  const list = h('ul', { class: 'list' });
  const out = resultPanel();
  const name = h('input', { value: `Merged ${stamp()}`, 'aria-label': 'File name' });
  const actions = h('div', { class: 'panel', hidden: true },
    h('div', { class: 'fields' }, field('File name', name),
      field('Image page size', select([['a4', 'A4'], ['letter', 'Letter'], ['auto', 'Fit image']], imgSize, (v) => (imgSize = v)))),
    btn('Merge into one PDF', { icon: 'merge', kind: 'filled', cls: 'lg', onclick: run }));
  sortable(list, (keys) => { const o = keys.map((k) => items.find((i) => i.key === k)); items.splice(0, items.length, ...o); });

  async function add(files) {
    const b = busy('Reading files…');
    for (const [n, f] of files.entries()) {
      b.set(`Reading ${f.name}`, n / files.length);
      try {
        if (isPdf(f)) {
          const bytes = new Uint8Array(await f.arrayBuffer());
          const doc = await openPdf(bytes);
          const thumb = await renderPage(doc, 1, 120);
          items.push({ key: String(++seq), file: f, kind: 'pdf', bytes, pages: doc.numPages, thumb });
          doc.destroy();
        } else if (isImage(f)) {
          items.push({ key: String(++seq), file: f, kind: 'image', pages: 1, thumb: toCanvas(await decodeImage(f, 240)) });
        } else toast(`${f.name} is not a PDF or image`);
      } catch (e) { toast(`${f.name}: ${pdfErr(e)}`, 4000); }
    }
    b.done(); render();
  }
  function render() {
    list.replaceChildren(...items.map((it) => h('li', { class: 'item', 'data-key': it.key },
      h('span', { class: 'icon-btn sm', 'data-drag': '', 'aria-label': 'Drag to reorder', html: icon('drag') }),
      h('span', { class: 'thumb' }, it.thumb),
      h('div', { class: 'meta' }, h('b', {}, it.file.name), h('small', {}, `${it.kind === 'pdf' ? it.pages + ' page' + (it.pages > 1 ? 's' : '') : 'Image'} · ${fmtBytes(it.file.size)}`)),
      iconBtn('close', 'Remove', () => { items.splice(items.indexOf(it), 1); render(); }))));
    const total = items.reduce((s, i) => s + i.pages, 0);
    actions.hidden = items.length < 1;
    listPanel.hidden = !items.length;
    head.textContent = items.length ? `${items.length} file${items.length > 1 ? 's' : ''} · ${total} pages` : '';
  }
  const head = h('h3');
  let listPanel;
  async function run() {
    if (items.length < 2) { toast('Add at least two files to merge'); return; }
    const b = busy('Merging…');
    try {
      const { PDFDocument } = await lib('pdflib');
      const pdf = await PDFDocument.create();
      for (const [n, it] of items.entries()) {
        b.set(`Adding ${it.file.name}`, n / items.length);
        if (it.kind === 'pdf') {
          const src = await PDFDocument.load(it.bytes, { ignoreEncryption: true });
          for (const p of await pdf.copyPages(src, src.getPageIndices())) pdf.addPage(p);
        } else await addImagePage(pdf, await decodeImage(it.file, 3000), { size: imgSize });
      }
      const blob = new Blob([await pdf.save()], { type: 'application/pdf' });
      out.show(blob, `${(name.value.trim() || 'Merged').replace(/[^\p{L}\p{N} ._-]+/gu, '')}.pdf`, 'pdf-tools', `${pdf.getPageCount()} pages`);
    } catch (e) { toast(pdfErr(e), 4000); } finally { b.done(); }
  }
  return h('div', { style: { display: 'contents' } },
    dropzone({ title: 'Add PDFs or images', text: 'Drag to set the order. Images become pages.', accept: 'application/pdf,image/*', multiple: true, ic: 'merge', onFiles: add }),
    listPanel = h('div', { class: 'panel', hidden: true }, h('div', { class: 'row between' }, head, h('span', { class: 'hint' }, 'Drag ⋮⋮ to reorder')), list,
      btn('Add more', { icon: 'plus', kind: 'outline', onclick: async () => { const f = await pickFiles({ accept: 'application/pdf,image/*', multiple: true }); if (f.length) add(f); } })),
    actions, out);
}

/* ---------------- Split / pages ---------------- */
function split() {
  const wrap = h('div', { style: { display: 'contents' } });
  wrap.append(dropzone({ title: 'Choose a PDF', text: 'Pick pages to extract, remove or reorder, or split every page into its own file.', accept: 'application/pdf', ic: 'split', onFiles: (f) => open(f[0]) }));
  let io;
  async function open(file) {
    if (!isPdf(file)) { toast('Please choose a PDF'); return; }
    const b = busy('Opening PDF…');
    let bytes, doc;
    try { bytes = new Uint8Array(await file.arrayBuffer()); doc = await openPdf(bytes); }
    catch (e) { b.done(); toast(pdfErr(e), 4000); return; }
    b.done();
    const n = doc.numPages;
    let order = [...Array(n).keys()];
    const sel = new Set();
    const grid = h('div', { class: 'pages' });
    const range = h('input', { placeholder: 'e.g. 1-3, 5', 'aria-label': 'Page range', inputmode: 'numeric' });
    const count = h('span', { class: 'hint' });
    const out = resultPanel();
    io?.disconnect();
    io = new IntersectionObserver((ents) => ents.forEach(async (en) => {
      if (!en.isIntersecting) return;
      const t = en.target; io.unobserve(t);
      try { const c = await renderPage(doc, +t.dataset.key + 1, 150); t.querySelector('.ph').replaceWith(c); } catch {}
    }), { rootMargin: '300px' });
    const tiles = order.map((i) => {
      const t = h('div', { class: 'pg', 'data-key': i, role: 'checkbox', 'aria-checked': 'false', tabindex: 0 },
        h('span', { class: 'dh', 'data-drag': '', 'aria-label': 'Drag to reorder', html: icon('drag') }),
        h('div', { class: 'ph', style: { width: '100%', aspectRatio: '0.72', background: '#fff', borderRadius: '6px' } }),
        h('span', { class: 'n' }, `Page ${i + 1}`), h('span', { class: 'tick', html: icon('check') }));
      t.addEventListener('click', (e) => { if (e.target.closest('[data-drag]')) return; toggle(i); });
      t.addEventListener('keydown', (e) => { if (e.key === ' ' || e.key === 'Enter') { e.preventDefault(); toggle(i); } });
      io.observe(t);
      return t;
    });
    grid.append(...tiles);
    sortable(grid, (keys) => { order = keys.map(Number); });
    function toggle(i) { sel.has(i) ? sel.delete(i) : sel.add(i); sync(true); }
    function sync(writeRange) {
      tiles.forEach((t, i) => { t.classList.toggle('sel', sel.has(i)); t.setAttribute('aria-checked', sel.has(i)); });
      if (writeRange) range.value = toRanges([...sel].sort((a, b) => a - b));
      count.textContent = sel.size ? `${sel.size} selected` : 'Tap pages to select';
      for (const bt of needSel) bt.disabled = !sel.size;
    }
    range.addEventListener('input', () => { sel.clear(); for (const i of parseRanges(range.value, n)) sel.add(i); sync(false); });

    async function build(pageIdx, label) {
      const { PDFDocument } = await lib('pdflib');
      const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
      const pdf = await PDFDocument.create();
      for (const p of await pdf.copyPages(src, pageIdx)) pdf.addPage(p);
      return new Blob([await pdf.save()], { type: 'application/pdf' });
    }
    const base = baseName(file.name);
    const act = (fn) => async () => { const b = busy('Creating PDF…'); try { await fn(); } catch (e) { toast(pdfErr(e), 4000); } finally { b.done(); } };
    const selected = () => order.filter((i) => sel.has(i));
    const needSel = [
      btn('Extract selected', { icon: 'file', kind: 'filled', onclick: act(async () => out.show(await build(selected()), `${base} (pages ${toRanges(selected().slice().sort((a, b) => a - b))}).pdf`, 'pdf-tools', `${sel.size} pages`)) }),
      btn('Remove selected', { icon: 'trash', kind: 'tonal', onclick: act(async () => {
        const keep = order.filter((i) => !sel.has(i));
        if (!keep.length) { toast('That would remove every page'); return; }
        out.show(await build(keep), `${base} (edited).pdf`, 'pdf-tools', `${keep.length} pages left`);
      }) }),
    ];
    wrap.replaceChildren(
      h('div', { class: 'panel' },
        h('div', { class: 'row between' }, h('h3', {}, `${file.name}`), h('span', { class: 'badge' }, `${n} pages`)),
        h('div', { class: 'row' }, h('label', { class: 'field grow' }, 'Select pages', range),
          btn('All', { kind: 'outline', onclick: () => { order.forEach((i) => sel.add(i)); sync(true); } }),
          btn('None', { kind: 'outline', onclick: () => { sel.clear(); sync(true); } })),
        h('div', { class: 'row between' }, count, h('span', { class: 'hint' }, 'Drag ⋮⋮ to reorder')),
        grid),
      h('div', { class: 'panel' }, h('h3', {}, 'Create'),
        h('div', { class: 'row' }, ...needSel,
          btn('Save in new order', { icon: 'layers', kind: 'outline', onclick: act(async () => out.show(await build(order), `${base} (reordered).pdf`, 'pdf-tools')) }),
          btn('Split every page', { icon: 'split', kind: 'outline', onclick: act(async () => {
            const pick = sel.size ? selected() : order;
            const files = [];
            for (const i of pick) files.push({ name: `${base} - page ${i + 1}.pdf`, blob: await build([i]) });
            out.show(await zipBlobs(files), `${base} (split).zip`, 'pdf-tools', `${files.length} files`);
          }) }),
          btn('Other PDF', { kind: 'text', onclick: () => { io?.disconnect(); doc.destroy(); wrap.replaceChildren(); wrap.append(dropzone({ title: 'Choose a PDF', accept: 'application/pdf', ic: 'split', onFiles: (f) => open(f[0]) })); } }))),
      out);
    sync(true);
  }
  return wrap;
}

export function parseRanges(s, n) {
  const out = [];
  for (const raw of s.split(/[,;]+/)) {
    const part = raw.trim();
    const m = part.match(/^(\d+)(?:\s*-\s*(\d+)?)?$/);
    if (!m) continue;
    let a = +m[1], b = m[2] ? +m[2] : part.includes('-') ? n : a;
    if (a > b) [a, b] = [b, a];
    for (let i = Math.max(1, a); i <= Math.min(n, b); i++) if (!out.includes(i - 1)) out.push(i - 1);
  }
  return out;
}
export function toRanges(idx) {
  const r = [];
  for (let i = 0; i < idx.length; i++) {
    let j = i; while (j + 1 < idx.length && idx[j + 1] === idx[j] + 1) j++;
    r.push(j > i ? `${idx[i] + 1}-${idx[j] + 1}` : `${idx[i] + 1}`); i = j;
  }
  return r.join(', ');
}
