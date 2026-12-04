// #1 Document Scanner: live camera with edge detection + auto-capture, import, 4-corner crop
// with loupe, perspective correction, scan filters, multi-page, PDF or JPG export.
import { h, btn, iconBtn, seg, select, field, pickFiles, decodeImage, toCanvas, imgData, dataToCanvas, work, openCamera, stopStream, camErr,
  canvasToBlob, lib, addImagePage, zipBlobs, outputBar, busy, toast, stamp, store, sortable, errMsg, check } from '../lib.js';
import { icon } from '../icons.js';

const FULL = [[0.03, 0.03], [0.97, 0.03], [0.97, 0.97], [0.03, 0.97]];
const FILTERS = [['original', 'Original'], ['enhance', 'Magic color'], ['gray', 'Grayscale'], ['bw', 'B&W']];
const MAX = 2600;

export function mount(root, ctx) {
  const pages = [];            // { src: canvas, quad, filter, out: canvas, thumb: canvas, key }
  let stream = null, loopT = 0, keySeq = 0;

  const main = h('div', { style: { display: 'contents' } });
  root.append(main);

  /* ---------- helpers ---------- */
  async function detect(c) {
    const s = toCanvas(c, 420), { data, w, h: hh } = imgData(s);
    try { return (await work('detect', { data, w, h: hh }, [data.buffer])) || null; } catch { return null; }
  }
  async function process(p) {
    const { data, w, h: hh } = imgData(p.src);
    const res = await work('warp', { data, w, h: hh, quad: p.quad, filter: p.filter, maxOut: MAX }, [data.buffer]);
    p.out = dataToCanvas(res);
    p.thumb = toCanvas(p.out, 260);
  }
  async function addFromCanvas(c, review) {
    const quad = (await detect(c)) || FULL;
    const p = { src: c, quad, filter: store.get('scanFilter', 'enhance'), key: String(++keySeq) };
    await process(p);
    pages.push(p);
    return p;
  }
  function rotateCanvas(c, dir) {
    const r = document.createElement('canvas'); r.width = c.height; r.height = c.width;
    const x = r.getContext('2d');
    x.translate(r.width / 2, r.height / 2); x.rotate(dir * Math.PI / 2); x.drawImage(c, -c.width / 2, -c.height / 2);
    return r;
  }
  function rotateQuad(q, dir) {
    const [tl, tr, br, bl] = q;
    if (dir > 0) { const f = ([x, y]) => [1 - y, x]; return [f(bl), f(tl), f(tr), f(br)]; }
    const f = ([x, y]) => [y, 1 - x]; return [f(tr), f(br), f(bl), f(tl)];
  }

  async function importPhotos(capture) {
    const files = await pickFiles({ accept: 'image/*', multiple: !capture, capture: capture ? 'environment' : undefined });
    if (!files.length) return;
    const b = busy('Finding page edges…');
    try {
      let last;
      for (const [i, f] of files.entries()) {
        b.set(`Processing ${i + 1} of ${files.length}…`, i / files.length);
        last = await addFromCanvas(await decodeImage(f, MAX));
      }
      b.done();
      files.length === 1 ? showCrop(last) : showPages();
    } catch (e) { b.done(); toast(errMsg(e)); showPages(); }
  }

  /* ---------- Start ---------- */
  function showStart() {
    stopCam();
    main.replaceChildren(
      h('div', { class: 'drop' },
        h('div', { class: 'big-ic', html: icon('scanner') }),
        h('h2', {}, 'Scan a document'),
        h('p', {}, 'Point at a page — edges are found and straightened for you. Add as many pages as you need, then save one PDF.'),
        h('div', { class: 'row', style: { justifyContent: 'center' } },
          btn('Scan with camera', { icon: 'camera', kind: 'filled', cls: 'lg', onclick: showCamera }),
          btn('Import photos', { icon: 'image', kind: 'tonal', cls: 'lg', onclick: () => importPhotos(false) })),
        h('p', { style: { fontSize: '13px' } }, 'Camera images stay on this device.')),
      tipsPanel());
  }
  const tipsPanel = () => h('div', { class: 'panel' }, h('h3', {}, 'For the cleanest scan'),
    h('p', { class: 'hint' }, 'Place the page on a darker surface, fill most of the frame, and avoid strong shadows. “Magic color” evens out lighting and whitens the paper.'));

  /* ---------- Live camera ---------- */
  async function showCamera() {
    const video = h('video', { autoplay: true, playsinline: true, muted: true });
    const ov = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ov.setAttribute('class', 'ov'); ov.setAttribute('viewBox', '0 0 100 100'); ov.setAttribute('preserveAspectRatio', 'none');
    const poly = document.createElementNS('http://www.w3.org/2000/svg', 'polygon');
    poly.setAttribute('fill', 'rgba(26,115,232,.18)'); poly.setAttribute('stroke', '#4f9bff'); poly.setAttribute('stroke-width', '0.8');
    poly.setAttribute('vector-effect', 'non-scaling-stroke'); poly.style.strokeWidth = '3px';
    ov.append(poly);
    const status = h('p', { class: 'hint', style: { textAlign: 'center' } }, 'Starting camera…');
    const count = h('span', {}, pages.length ? `Done (${pages.length})` : 'Done');
    let auto = store.get('scanAuto', true);
    const stage = h('div', { class: 'stage cam' }, video, ov);
    main.replaceChildren(
      h('div', { class: 'panel', style: { padding: '8px' } }, stage,
        h('div', { class: 'cam-bar' },
          check('Auto capture', auto, (v) => { auto = v; store.set('scanAuto', v); }),
          h('button', { class: 'shutter', 'aria-label': 'Capture page', onclick: () => shoot() }),
          h('button', { class: 'btn tonal', onclick: () => (pages.length ? showPages() : showStart()) }, count)),
        status));
    try { stream = await openCamera(video); }
    catch (e) {
      status.textContent = camErr(e);
      main.append(h('div', { class: 'row', style: { justifyContent: 'center' } },
        btn('Take photo instead', { icon: 'camera', kind: 'filled', onclick: () => importPhotos(true) }),
        btn('Import photos', { icon: 'image', onclick: () => importPhotos(false) })));
      return;
    }
    status.textContent = 'Hold steady over the page';
    let lastQuad = null, stableSince = 0, busyDetect = false, shooting = false;
    const small = document.createElement('canvas');
    const tick = async () => {
      if (!stream || busyDetect || shooting || !video.videoWidth) return;
      busyDetect = true;
      const s = Math.min(1, 360 / video.videoWidth);
      small.width = Math.round(video.videoWidth * s); small.height = Math.round(video.videoHeight * s);
      small.getContext('2d').drawImage(video, 0, 0, small.width, small.height);
      const { data, w, h: hh } = imgData(small);
      let q = null;
      try { q = await work('detect', { data, w, h: hh }, [data.buffer]); } catch {}
      busyDetect = false;
      if (!stream) return;
      // video uses object-fit: cover — map normalized frame coords to the visible box
      const vr = video.getBoundingClientRect(), fa = video.videoWidth / video.videoHeight, ba = vr.width / vr.height;
      const sx = fa > ba ? fa / ba : 1, sy = fa > ba ? 1 : ba / fa;
      const map = ([x, y]) => [((x - 0.5) * sx + 0.5) * 100, ((y - 0.5) * sy + 0.5) * 100];
      poly.setAttribute('points', q ? q.map(map).map((p) => p.join(',')).join(' ') : '');
      if (q && lastQuad && q.every((p, i) => Math.hypot(p[0] - lastQuad[i][0], p[1] - lastQuad[i][1]) < 0.025)) {
        if (!stableSince) stableSince = Date.now();
        const left = 1400 - (Date.now() - stableSince);
        status.textContent = auto ? (left > 0 ? 'Hold still…' : 'Capturing') : 'Page found — tap the shutter';
        if (auto && left <= 0) { stableSince = 0; shoot(q); }
      } else { stableSince = 0; status.textContent = q ? 'Page found' : 'Looking for a page…'; }
      lastQuad = q;
    };
    loopT = setInterval(tick, 260);
    async function shoot() {
      if (shooting || !video.videoWidth) return;
      shooting = true;
      stage.animate?.([{ filter: 'brightness(2)' }, { filter: 'none' }], 250);
      try {
        const c = toCanvas(video, MAX);
        await addFromCanvas(c);
        count.textContent = `Done (${pages.length})`;
        status.textContent = `Page ${pages.length} captured — next page or tap Done`;
        navigator.vibrate?.(30);
      } catch (e) { toast(errMsg(e)); }
      await new Promise((r) => setTimeout(r, 900));
      lastQuad = null; shooting = false;
    }
  }
  function stopCam() { clearInterval(loopT); loopT = 0; stopStream(stream); stream = null; }

  /* ---------- Crop + filter editor ---------- */
  function showCrop(p) {
    stopCam();
    let quad = p.quad.map((c) => c.slice()), filter = p.filter, src = p.src, previewT;
    const disp = h('canvas');
    const ov = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    ov.setAttribute('class', 'ov'); ov.setAttribute('viewBox', '0 0 100 100'); ov.setAttribute('preserveAspectRatio', 'none');
    ov.innerHTML = '<path fill="rgba(0,0,0,.45)" fill-rule="evenodd"/><polygon fill="none" stroke="#4f9bff" vector-effect="non-scaling-stroke" style="stroke-width:2.5px"/>';
    const loupe = h('div', { class: 'loupe' });
    const wrap = h('div', { class: 'crop-wrap' }, disp, ov, loupe);
    const handles = [0, 1, 2, 3].map((i) => h('div', { class: 'handle', role: 'slider', 'aria-label': ['Top left', 'Top right', 'Bottom right', 'Bottom left'][i] + ' corner', tabindex: 0 }));
    wrap.append(...handles);
    let loupeUrl = '';
    function drawSrc() {
      const d = toCanvas(src, 1400);
      disp.width = d.width; disp.height = d.height; disp.getContext('2d').drawImage(d, 0, 0);
      loupeUrl = disp.toDataURL('image/jpeg', 0.85);
    }
    function drawQuad() {
      const pts = quad.map(([x, y]) => `${x * 100},${y * 100}`).join(' ');
      ov.querySelector('polygon').setAttribute('points', pts);
      ov.querySelector('path').setAttribute('d', `M0 0H100V100H0Z M${quad.map(([x, y]) => `${x * 100} ${y * 100}`).join(' L')}Z`);
      handles.forEach((hd, i) => { hd.style.left = quad[i][0] * 100 + '%'; hd.style.top = quad[i][1] * 100 + '%'; });
    }
    handles.forEach((hd, i) => {
      hd.addEventListener('pointerdown', (e) => {
        e.preventDefault(); hd.setPointerCapture(e.pointerId);
        const move = (ev) => {
          const r = wrap.getBoundingClientRect();
          const x = Math.min(1, Math.max(0, (ev.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (ev.clientY - r.top) / r.height));
          quad[i] = [x, y]; drawQuad();
          loupe.style.display = 'block';
          loupe.style.left = x < 0.5 ? 'auto' : '8px'; loupe.style.right = x < 0.5 ? '8px' : 'auto';
          loupe.style.backgroundImage = `url(${loupeUrl})`;
          loupe.style.backgroundSize = `${r.width * 2.5}px ${r.height * 2.5}px`;
          loupe.style.backgroundPosition = `${55 - x * r.width * 2.5}px ${55 - y * r.height * 2.5}px`;
        };
        const up = () => { loupe.style.display = 'none'; hd.removeEventListener('pointermove', move); hd.removeEventListener('pointerup', up); hd.removeEventListener('pointercancel', up); schedulePreviews(); };
        hd.addEventListener('pointermove', move); hd.addEventListener('pointerup', up); hd.addEventListener('pointercancel', up);
      });
      hd.addEventListener('keydown', (e) => {
        const d = { ArrowLeft: [-0.01, 0], ArrowRight: [0.01, 0], ArrowUp: [0, -0.01], ArrowDown: [0, 0.01] }[e.key];
        if (!d) return; e.preventDefault();
        quad[i] = [Math.min(1, Math.max(0, quad[i][0] + d[0])), Math.min(1, Math.max(0, quad[i][1] + d[1]))]; drawQuad(); schedulePreviews();
      });
    });

    const fbtns = FILTERS.map(([v, label]) => {
      const c = h('canvas', { width: 72, height: 72 });
      const b = h('button', { type: 'button', 'aria-pressed': v === filter, onclick: () => { filter = v; fbtns.forEach((x) => x.b.setAttribute('aria-pressed', x.v === v)); } }, c, label);
      return { v, b, c };
    });
    function schedulePreviews() {
      clearTimeout(previewT);
      previewT = setTimeout(async () => {
        const small = toCanvas(src, 300);
        for (const f of fbtns) {
          const { data, w, h: hh } = imgData(small);
          try {
            const res = await work('warp', { data, w, h: hh, quad, filter: f.v, maxOut: 160 }, [data.buffer]);
            const pc = dataToCanvas(res), x = f.c.getContext('2d');
            const s = Math.max(72 / pc.width, 72 / pc.height);
            x.fillStyle = '#fff'; x.fillRect(0, 0, 72, 72);
            x.drawImage(pc, (72 - pc.width * s) / 2, (72 - pc.height * s) / 2, pc.width * s, pc.height * s);
          } catch {}
        }
      }, 250);
    }
    const isNew = !pages.includes(p);
    main.replaceChildren(
      h('div', { class: 'panel' },
        h('div', { class: 'row between' }, h('h3', {}, 'Adjust corners'), h('span', { class: 'hint' }, `Page ${pages.indexOf(p) + 1} of ${pages.length}`)),
        h('div', { class: 'stage', style: { padding: '14px' } }, wrap),
        h('div', { class: 'row', style: { justifyContent: 'center' } },
          btn('Auto', { icon: 'wand', kind: 'outline', onclick: async () => { const q = await detect(src); if (q) { quad = q; drawQuad(); schedulePreviews(); } else toast('No clear edges found — drag the corners'); } }),
          btn('Full', { icon: 'crop', kind: 'outline', onclick: () => { quad = [[0, 0], [1, 0], [1, 1], [0, 1]]; drawQuad(); schedulePreviews(); } }),
          iconBtn('undo', 'Rotate left', () => rot(-1)),
          iconBtn('rotate', 'Rotate right', () => rot(1)))),
      h('div', { class: 'panel' }, h('h3', {}, 'Filter'), h('div', { class: 'filters' }, fbtns.map((f) => f.b))),
      h('div', { class: 'row between' },
        btn('Delete page', { icon: 'trash', kind: 'text', cls: 'danger', onclick: () => { pages.splice(pages.indexOf(p), 1); pages.length ? showPages() : showStart(); } }),
        btn('Done', { icon: 'check', kind: 'filled', cls: 'lg', onclick: apply })));
    function rot(dir) { src = rotateCanvas(src, dir); quad = rotateQuad(quad, dir); drawSrc(); drawQuad(); schedulePreviews(); }
    async function apply() {
      const b = busy('Straightening page…');
      try {
        p.src = src; p.quad = quad; p.filter = filter; store.set('scanFilter', filter);
        await process(p);
      } catch (e) { toast(errMsg(e)); }
      b.done(); showPages();
    }
    drawSrc(); drawQuad(); schedulePreviews();
    void isNew;
  }

  /* ---------- Pages + export ---------- */
  function showPages() {
    stopCam();
    if (!pages.length) return showStart();
    let format = store.get('scanFormat', 'pdf'), size = store.get('scanSize', 'a4');
    const name = h('input', { value: `Scan ${stamp()}`, 'aria-label': 'File name' });
    const strip = h('div', { class: 'pages' });
    pages.forEach((p, i) => {
      const t = h('div', { class: 'pg', 'data-key': p.key, role: 'button', tabindex: 0, title: 'Edit page', onclick: (e) => { if (!e.target.closest('[data-drag]')) showCrop(p); } },
        h('span', { class: 'dh', 'data-drag': '', 'aria-label': 'Drag to reorder', html: icon('drag') }),
        p.thumb, h('span', { class: 'n' }, `Page ${i + 1}`));
      strip.append(t);
    });
    sortable(strip, (keys) => {
      const order = keys.map((k) => pages.find((p) => p.key === k));
      pages.splice(0, pages.length, ...order); showPages();
    });
    const sizeField = field('Page size', select([['a4', 'A4'], ['letter', 'Letter'], ['auto', 'Fit image']], size, (v) => { size = v; store.set('scanSize', v); }));
    const ext = () => (format === 'pdf' ? 'pdf' : pages.length > 1 ? 'zip' : 'jpg');
    const fileName = () => `${(name.value.trim() || 'Scan').replace(/[^\p{L}\p{N} ._-]+/gu, '')}.${ext()}`;
    async function build() {
      const b = busy('Building your file…');
      try {
        if (format === 'pdf') {
          const { PDFDocument } = await lib('pdflib');
          const pdf = await PDFDocument.create();
          for (const [i, p] of pages.entries()) { b.set(`Adding page ${i + 1} of ${pages.length}…`, i / pages.length); await addImagePage(pdf, p.out, { size, quality: 0.88 }); }
          pdf.setTitle(name.value.trim() || 'Scan'); pdf.setProducer('Toolbox');
          return new Blob([await pdf.save()], { type: 'application/pdf' });
        }
        const blobs = await Promise.all(pages.map((p) => canvasToBlob(p.out, 'image/jpeg', 0.9)));
        if (blobs.length === 1) return blobs[0];
        const base = name.value.trim() || 'Scan';
        return zipBlobs(blobs.map((blob, i) => ({ name: `${base} - page ${i + 1}.jpg`, blob })));
      } finally { b.done(); }
    }
    main.replaceChildren(
      h('div', { class: 'panel' },
        h('div', { class: 'row between' }, h('h3', {}, `${pages.length} page${pages.length > 1 ? 's' : ''}`), h('span', { class: 'hint' }, 'Tap to edit · drag to reorder')),
        strip,
        h('div', { class: 'row' },
          btn('Scan more', { icon: 'camera', onclick: showCamera }),
          btn('Import', { icon: 'image', kind: 'outline', onclick: () => importPhotos(false) }))),
      h('div', { class: 'panel' }, h('h3', {}, 'Save'),
        field('File name', name),
        h('div', { class: 'fields' },
          field('Format', seg([['pdf', 'PDF'], ['jpg', 'JPG']], format, (v) => { format = v; store.set('scanFormat', v); sizeField.hidden = v !== 'pdf'; }, 'full')),
          sizeField),
        outputBar(build, fileName, 'scanner')),
    );
    sizeField.hidden = format !== 'pdf';
  }

  showStart();
  return () => stopCam();
}
