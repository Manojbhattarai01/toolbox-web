// #5 PDF & Image Compressor: presets or target size, before/after sizes, originals untouched.
import { h, btn, iconBtn, seg, field, select, check, dropzone, decodeImage, canvasToBlob, hasAlpha, lib, openPdf, renderPage, zipBlobs,
  outputBar, saveOutput, busy, toast, fmtBytes, baseName, errMsg, isPdf, isImage, extFor, store } from '../lib.js';

const LEVELS = {
  low: { q: 0.86, max: 4000, dpi: 150, label: 'Light' },
  medium: { q: 0.72, max: 2560, dpi: 120, label: 'Balanced' },
  high: { q: 0.55, max: 1600, dpi: 90, label: 'Strong' },
};

export function mount(root, ctx) {
  let level = store.get('cmpLevel', 'medium'), fmt = store.get('cmpFmt', 'auto'), keepText = store.get('cmpKeepText', false);
  const target = h('input', { type: 'number', min: 10, step: 10, placeholder: 'Optional', inputmode: 'numeric', 'aria-label': 'Target size in KB' });
  const list = h('ul', { class: 'list' });
  const results = h('div', { class: 'panel', hidden: true }, h('h3', {}, 'Results'), list);
  const done = [];

  root.append(
    dropzone({ title: 'Choose images or PDFs', text: 'JPG, PNG, WebP, HEIC or PDF. Your originals are never changed.', accept: 'image/*,application/pdf', multiple: true, ic: 'compress', onFiles: run }),
    h('div', { class: 'panel' }, h('h3', {}, 'Compression'),
      seg(Object.entries(LEVELS).map(([k, v]) => [k, v.label]), level, (v) => { level = v; store.set('cmpLevel', v); }, 'full'),
      h('div', { class: 'fields' },
        field('Target size per image (KB)', target),
        field('Image format', select([['auto', 'Automatic'], ['image/jpeg', 'JPG'], ['image/webp', 'WebP']], fmt, (v) => { fmt = v; store.set('cmpFmt', v); }))),
      check('PDFs: keep text selectable (smaller savings)', keepText, (v) => { keepText = v; store.set('cmpKeepText', v); }),
      h('p', { class: 'hint' }, ctx.pro() ? 'Pro: compress many files at once.' : 'Free: one file at a time. Turn on Pro in Settings for batch compression.')),
    results);

  async function run(files) {
    if (files.length > 1 && !ctx.pro()) { toast('Batch is a Pro feature — compressing the first file'); files = files.slice(0, 1); }
    const b = busy('Compressing…');
    for (const [i, f] of files.entries()) {
      b.set(`Compressing ${f.name}`, i / files.length);
      try {
        const out = isPdf(f) ? await pdf(f, (p) => b.set(null, (i + p) / files.length)) : isImage(f) ? await image(f) : null;
        if (!out) { toast(`${f.name}: unsupported file`); continue; }
        addRow(f, out);
      } catch (e) { toast(`${f.name}: ${errMsg(e)}`, 4000); }
    }
    b.done();
  }

  async function image(f) {
    const L = LEVELS[level], c = await decodeImage(f, L.max);
    const type = fmt === 'auto' ? (hasAlpha(c) ? 'image/webp' : 'image/jpeg') : fmt;
    const kb = +target.value;
    if (kb > 0) {
      let lo = 0.2, hi = 0.95, best = await canvasToBlob(c, type, lo);
      for (let k = 0; k < 7; k++) {
        const mid = (lo + hi) / 2, bl = await canvasToBlob(c, type, mid);
        if (bl.size <= kb * 1024) { best = bl; lo = mid; } else hi = mid;
      }
      return { blob: best, name: `${baseName(f.name)}-compressed.${extFor(type)}` };
    }
    return { blob: await canvasToBlob(c, type, L.q), name: `${baseName(f.name)}-compressed.${extFor(type)}` };
  }

  async function pdf(f, prog) {
    const bytes = new Uint8Array(await f.arrayBuffer());
    const { PDFDocument } = await lib('pdflib');
    // 1) lossless re-save (object streams)
    const src = await PDFDocument.load(bytes, { ignoreEncryption: true });
    let best = new Blob([await src.save({ useObjectStreams: true })], { type: 'application/pdf' });
    // 2) re-render pages as images (much smaller for scans and photos)
    if (!keepText) {
      const L = LEVELS[level], doc = await openPdf(bytes), out = await PDFDocument.create();
      for (let n = 1; n <= doc.numPages; n++) {
        prog((n - 1) / doc.numPages);
        const page = await doc.getPage(n), vp = page.getViewport({ scale: 1 });
        const c = await renderPage(doc, n, Math.round(vp.width * L.dpi / 72));
        const jpg = await out.embedJpg(new Uint8Array(await (await canvasToBlob(c, 'image/jpeg', L.q)).arrayBuffer()));
        out.addPage([vp.width, vp.height]).drawImage(jpg, { x: 0, y: 0, width: vp.width, height: vp.height });
      }
      doc.destroy();
      const r = new Blob([await out.save()], { type: 'application/pdf' });
      if (r.size < best.size) best = r;
    }
    return { blob: best, name: `${baseName(f.name)}-compressed.pdf` };
  }

  function addRow(f, { blob, name }) {
    const saved = 1 - blob.size / f.size, better = saved > 0.01;
    results.hidden = false;
    if (better) done.push({ name, blob });
    list.prepend(h('li', { class: 'item' },
      h('div', { class: 'meta' }, h('b', {}, f.name),
        h('div', { class: 'stat' }, h('span', { class: 'from' }, fmtBytes(f.size)), '→', h('span', { class: 'to' }, fmtBytes(better ? blob.size : f.size)),
          better ? h('span', { class: 'badge' }, `−${Math.round(saved * 100)}%`) : h('small', {}, 'Already optimized'))),
      better ? iconBtn('download', 'Save ' + name, () => saveOutput(blob, name, 'compress')) : null));
    if (done.length > 1 && !results.querySelector('.save-all')) {
      const bar = outputBar(() => zipBlobs(done), 'Compressed files.zip', 'compress');
      bar.classList.add('save-all');
      results.append(bar);
    }
  }
}
