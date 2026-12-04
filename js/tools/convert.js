// #6 Format Converter: HEIC/JPG/PNG/WebP/GIF/BMP → JPG/PNG/WebP, or bundle images into a PDF.
import { h, btn, iconBtn, seg, field, select, slider, dropzone, decodeImage, canvasToBlob, lib, addImagePage, zipBlobs,
  outputBar, saveOutput, busy, toast, fmtBytes, baseName, errMsg, isImage, extFor, stamp, store, sortable } from '../lib.js';
import { icon } from '../icons.js';

export function mount(root, ctx) {
  let to = store.get('cvTo', 'image/jpeg'), q = store.get('cvQ', 90), maxDim = store.get('cvMax', 0), size = store.get('cvSize', 'a4');
  const files = []; let seq = 0;
  const list = h('ul', { class: 'list' });
  const outBox = h('div', { class: 'panel', hidden: true });
  const qSlider = slider('Quality', { min: 40, max: 100, value: q, fmt: (v) => v + '%', oninput: (v) => { q = v; store.set('cvQ', v); } });
  const sizeField = field('PDF page size', select([['a4', 'A4'], ['letter', 'Letter'], ['auto', 'Fit image']], size, (v) => { size = v; store.set('cvSize', v); }));
  const sync = () => { qSlider.hidden = !(to === 'image/jpeg' || to === 'image/webp' || to === 'pdf'); sizeField.hidden = to !== 'pdf'; };
  sortable(list, (keys) => { const o = keys.map((k) => files.find((x) => x.key === k)); files.splice(0, files.length, ...o); });

  root.append(
    dropzone({ title: 'Choose images', text: 'HEIC, JPG, PNG, WebP, GIF or BMP. Orientation is kept; metadata like location is removed.', accept: 'image/*,.heic,.heif', multiple: true, ic: 'convert', onFiles: add }),
    h('div', { class: 'panel' }, h('h3', {}, 'Convert to'),
      seg([['image/jpeg', 'JPG'], ['image/png', 'PNG'], ['image/webp', 'WebP'], ['pdf', 'PDF']], to, (v) => { to = v; store.set('cvTo', v); sync(); }, 'full'),
      h('div', { class: 'fields' }, qSlider,
        field('Resize', select([['0', 'Original size'], ['3840', 'Max 3840 px'], ['2048', 'Max 2048 px'], ['1080', 'Max 1080 px']], String(maxDim), (v) => { maxDim = +v; store.set('cvMax', +v); })),
        sizeField),
      list,
      h('div', { class: 'row' }, btn('Convert', { icon: 'convert', kind: 'filled', cls: 'lg', onclick: run }),
        h('span', { class: 'hint' }, ctx.pro() ? 'Pro: convert many at once' : 'Free: one image at a time (PDF can bundle up to 3). Pro does batches.'))),
    outBox);
  sync();

  function add(fs) {
    for (const f of fs) if (isImage(f)) files.push({ key: String(++seq), f }); else toast(`${f.name} is not an image`);
    render();
  }
  function render() {
    list.replaceChildren(...files.map((x) => h('li', { class: 'item', 'data-key': x.key },
      files.length > 1 ? h('span', { class: 'icon-btn sm', 'data-drag': '', 'aria-label': 'Drag to reorder', html: icon('drag') }) : null,
      h('div', { class: 'meta' }, h('b', {}, x.f.name), h('small', {}, `${(x.f.name.split('.').pop() || '').toUpperCase()} · ${fmtBytes(x.f.size)}`)),
      iconBtn('close', 'Remove', () => { files.splice(files.indexOf(x), 1); render(); }))));
  }

  async function run() {
    if (!files.length) { toast('Add an image first'); return; }
    let work = files.map((x) => x.f);
    const limit = ctx.pro() ? Infinity : to === 'pdf' ? 3 : 1;
    if (work.length > limit) { toast(`Batch is a Pro feature — converting the first ${limit}`); work = work.slice(0, limit); }
    const b = busy('Converting…');
    try {
      if (to === 'pdf') {
        const { PDFDocument } = await lib('pdflib');
        const pdf = await PDFDocument.create();
        for (const [i, f] of work.entries()) { b.set(`Adding ${f.name}`, i / work.length); await addImagePage(pdf, await decodeImage(f, maxDim || 4000), { size, quality: q / 100 }); }
        const blob = new Blob([await pdf.save()], { type: 'application/pdf' });
        show([{ name: work.length === 1 ? `${baseName(work[0].name)}.pdf` : `Images ${stamp()}.pdf`, blob }]);
      } else {
        const out = [];
        for (const [i, f] of work.entries()) {
          b.set(`Converting ${f.name}`, i / work.length);
          const c = await decodeImage(f, maxDim);
          if (to === 'image/jpeg') { // flatten transparency on white
            const x = c.getContext('2d'); x.globalCompositeOperation = 'destination-over'; x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
          }
          out.push({ name: `${baseName(f.name)}.${extFor(to)}`, blob: await canvasToBlob(c, to, q / 100) });
        }
        show(out);
      }
    } catch (e) { toast(errMsg(e), 4000); } finally { b.done(); }
  }
  function show(out) {
    outBox.hidden = false;
    outBox.replaceChildren(h('h3', {}, 'Converted'),
      h('ul', { class: 'list' }, out.map((o) => h('li', { class: 'item' },
        h('div', { class: 'meta' }, h('b', {}, o.name), h('small', {}, fmtBytes(o.blob.size))),
        iconBtn('download', 'Save ' + o.name, () => saveOutput(o.blob, o.name, 'convert'))))),
      out.length > 1 ? outputBar(() => zipBlobs(out), 'Converted images.zip', 'convert') : outputBar(out[0].blob, out[0].name, 'convert'));
    outBox.scrollIntoView({ behavior: 'smooth', block: 'center' });
  }
}
