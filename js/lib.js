// Shared helpers: DOM, storage, libraries, files, workers, UI pieces.
import { icon } from './icons.js';

export const $ = (s, r = document) => r.querySelector(s);
export const $$ = (s, r = document) => [...r.querySelectorAll(s)];

/** Tiny element builder. Strings become text nodes (safe for user data). */
export function h(tag, props = {}, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props || {})) {
    if (v == null || v === false) continue;
    if (k.startsWith('on') && typeof v === 'function') el.addEventListener(k.slice(2).toLowerCase(), v);
    else if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k === 'style' && typeof v === 'object') Object.assign(el.style, v);
    else if (typeof v !== 'string' && k in el) el[k] = v;
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids.flat(Infinity)) {
    if (c == null || c === false) continue;
    el.append(c instanceof Node ? c : document.createTextNode(String(c)));
  }
  return el;
}

export const store = {
  get(k, d) { try { const v = localStorage.getItem('tb.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('tb.' + k, JSON.stringify(v)); } catch {} },
};

export const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export function fmtBytes(n) {
  if (n < 1024) return n + ' B';
  if (n < 1048576) return (n / 1024).toFixed(n < 10240 ? 1 : 0) + ' KB';
  return (n / 1048576).toFixed(1) + ' MB';
}
export function baseName(name) { return (name || 'file').replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N} ._-]+/gu, '').trim() || 'file'; }
export function stamp() {
  const d = new Date(), p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}`;
}
export function timeAgo(t) {
  const s = (Date.now() - t) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return new Date(t).toLocaleDateString();
}

/* ---------- Libraries (loaded on demand, cached by the service worker) ---------- */
const CDN = 'https://cdn.jsdelivr.net/npm/';
export const LIBS = {
  pdflib: [CDN + 'pdf-lib@1.17.1/dist/pdf-lib.min.js', () => window.PDFLib],
  pdfjs: [CDN + 'pdfjs-dist@3.11.174/build/pdf.min.js', () => {
    const p = window.pdfjsLib;
    p.GlobalWorkerOptions.workerSrc = CDN + 'pdfjs-dist@3.11.174/build/pdf.worker.min.js';
    return p;
  }],
  tesseract: [CDN + 'tesseract.js@5.1.1/dist/tesseract.min.js', () => window.Tesseract],
  jsqr: [CDN + 'jsqr@1.4.0/dist/jsQR.js', () => window.jsQR],
  qrgen: [CDN + 'qrcode-generator@1.4.4/qrcode.js', () => window.qrcode],
  heic: [CDN + 'heic2any@0.0.4/dist/heic2any.min.js', () => window.heic2any],
  jszip: [CDN + 'jszip@3.10.1/dist/jszip.min.js', () => window.JSZip],
};
export const BG_REMOVAL_URL = CDN + '@imgly/background-removal@1.4.5/+esm';
const loaded = new Map();
export function loadScript(src) {
  if (!loaded.has(src)) loaded.set(src, new Promise((res, rej) => {
    const s = document.createElement('script');
    s.src = src; s.async = true; s.crossOrigin = 'anonymous';
    s.onload = res;
    s.onerror = () => { loaded.delete(src); rej(new Error('Could not load a component. Connect once to download it, then it works offline.')); };
    document.head.append(s);
  }));
  return loaded.get(src);
}
export async function lib(name) {
  const [src, get] = LIBS[name];
  await loadScript(src);
  return get();
}

/* ---------- Files ---------- */
export function pickFiles({ accept = '*/*', multiple = false, capture } = {}) {
  return new Promise((res) => {
    const i = h('input', { type: 'file', accept, style: { display: 'none' } });
    if (multiple) i.multiple = true;
    if (capture) i.setAttribute('capture', capture);
    i.addEventListener('change', () => { res([...i.files]); i.remove(); });
    i.addEventListener('cancel', () => { res([]); i.remove(); });
    document.body.append(i);
    i.click();
  });
}
export const isHeic = (f) => /hei[cf]/i.test(f.type) || /\.hei[cf]$/i.test(f.name || '');
export const isPdf = (f) => f.type === 'application/pdf' || /\.pdf$/i.test(f.name || '');
export const isImage = (f) => (f.type || '').startsWith('image/') || /\.(jpe?g|png|webp|gif|bmp|hei[cf]|avif)$/i.test(f.name || '');

function loadImgEl(blob) {
  return new Promise((res, rej) => {
    const u = URL.createObjectURL(blob), im = new Image();
    im.onload = () => { res(im); setTimeout(() => URL.revokeObjectURL(u), 1000); };
    im.onerror = () => { URL.revokeObjectURL(u); rej(new Error('This image format is not supported here.')); };
    im.src = u;
  });
}
/** Decode any image (incl. HEIC) into a canvas, honoring EXIF orientation, optionally capped. */
export async function decodeImage(file, maxDim = 0) {
  let blob = file, src;
  if (isHeic(file)) {
    try { src = await createImageBitmap(file); }
    catch {
      const heic2any = await lib('heic');
      blob = await heic2any({ blob: file, toType: 'image/jpeg', quality: 0.95 });
      if (Array.isArray(blob)) blob = blob[0];
    }
  }
  if (!src) {
    try { src = await createImageBitmap(blob, { imageOrientation: 'from-image' }); }
    catch { src = await loadImgEl(blob); }
  }
  return toCanvas(src, maxDim);
}
export function toCanvas(src, maxDim = 0) {
  const w0 = src.width || src.naturalWidth || src.videoWidth, h0 = src.height || src.naturalHeight || src.videoHeight;
  const s = maxDim && Math.max(w0, h0) > maxDim ? maxDim / Math.max(w0, h0) : 1;
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(w0 * s)); c.height = Math.max(1, Math.round(h0 * s));
  const x = c.getContext('2d');
  x.imageSmoothingQuality = 'high';
  x.drawImage(src, 0, 0, c.width, c.height);
  src.close?.();
  return c;
}
export function canvasToBlob(c, type = 'image/jpeg', q = 0.92) {
  return new Promise((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('Could not encode image'))), type, q));
}
export const extFor = (type) => ({ 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp', 'application/pdf': 'pdf', 'text/plain': 'txt', 'application/zip': 'zip' }[type] || 'bin');
export function hasAlpha(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data;
  for (let i = 3; i < d.length; i += 16) if (d[i] < 250) return true;
  return false;
}
export async function zipBlobs(items) {
  const JSZip = await lib('jszip');
  const z = new JSZip(), used = new Set();
  for (const { name, blob } of items) {
    let n = name, k = 1;
    while (used.has(n)) n = name.replace(/(\.[^.]+)?$/, `-${++k}$1`);
    used.add(n); z.file(n, blob);
  }
  return z.generateAsync({ type: 'blob', mimeType: 'application/zip' });
}

/* ---------- Recent files (IndexedDB) ---------- */
let dbp;
function db() {
  return dbp ||= new Promise((res, rej) => {
    const r = indexedDB.open('toolbox', 1);
    r.onupgradeneeded = () => r.result.createObjectStore('files', { keyPath: 'id', autoIncrement: true });
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
}
async function tx(mode, fn) {
  const d = await db();
  return new Promise((res, rej) => {
    const t = d.transaction('files', mode), req = fn(t.objectStore('files'));
    t.oncomplete = () => res(req?.result);
    t.onerror = () => rej(t.error);
  });
}
export const recents = {
  add: (r) => tx('readwrite', (s) => s.add(r)),
  all: async () => ((await tx('readonly', (s) => s.getAll())) || []).sort((a, b) => b.time - a.time),
  del: (id) => tx('readwrite', (s) => s.delete(id)),
  clear: () => tx('readwrite', (s) => s.clear()),
  async trim(max = 40, days = 30) {
    const all = await recents.all(), cutoff = Date.now() - days * 864e5;
    for (const [i, r] of all.entries()) if (i >= max || r.time < cutoff) await recents.del(r.id);
  },
};

/* ---------- Output: download / share ---------- */
export function download(blob, name) {
  const u = URL.createObjectURL(blob);
  const a = h('a', { href: u, download: name, style: { display: 'none' } });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(u), 8000);
}
export async function shareFile(blob, name) {
  try {
    const f = new File([blob], name, { type: blob.type });
    if (navigator.canShare?.({ files: [f] })) { await navigator.share({ files: [f], title: name }); return true; }
  } catch (e) { if (e.name === 'AbortError') return true; }
  return false;
}
/** Save to device + Recent Files. Never touches the source file. */
export async function saveOutput(blob, name, tool) {
  download(blob, name);
  try { await recents.add({ name, tool, size: blob.size, type: blob.type, time: Date.now(), blob }); recents.trim(); } catch {}
  toast('Saved ' + name);
}
export async function copyText(t) {
  try { await navigator.clipboard.writeText(t); toast('Copied'); }
  catch {
    const ta = h('textarea', { style: { position: 'fixed', opacity: 0 } }); ta.value = t;
    document.body.append(ta); ta.select(); document.execCommand('copy'); ta.remove(); toast('Copied');
  }
}

/* ---------- UI pieces ---------- */
let toastT;
export function toast(msg, ms = 2600) {
  const t = $('#toast'); t.textContent = msg; t.classList.add('on');
  clearTimeout(toastT); toastT = setTimeout(() => t.classList.remove('on'), ms);
}
export function btn(label, { icon: ic, kind = 'tonal', onclick, cls = '', title, disabled } = {}) {
  const b = h('button', { class: `btn ${kind} ${cls}`, type: 'button', title, onclick, disabled });
  if (ic) b.insertAdjacentHTML('beforeend', icon(ic));
  if (label) b.append(label);
  return b;
}
export function iconBtn(ic, label, onclick, cls = '') {
  return h('button', { class: 'icon-btn ' + cls, type: 'button', 'aria-label': label, title: label, onclick, html: icon(ic) });
}
export function seg(options, value, onChange, cls = '') {
  const el = h('div', { class: 'seg ' + cls, role: 'group' });
  const set = (v) => { value = v; for (const b of el.children) b.setAttribute('aria-pressed', b.dataset.v === String(v)); };
  for (const [v, label] of options) el.append(h('button', { type: 'button', 'data-v': v, onclick: () => { set(v); onChange(v); } }, label));
  set(value);
  el.set = set;
  return el;
}
export function tabs(options, value, onChange) {
  const el = seg(options, value, onChange);
  el.className = 'tabs';
  return el;
}
export function slider(label, { min, max, step = 1, value, fmt = (v) => v, oninput }) {
  const out = h('output', {}, fmt(value));
  const inp = h('input', { type: 'range', min, max, step, value: String(value), 'aria-label': label });
  inp.addEventListener('input', () => { out.textContent = fmt(+inp.value); oninput?.(+inp.value); });
  const wrap = h('label', { class: 'field' }, h('span', { class: 'range-l' }, label, out), inp);
  wrap.input = inp;
  return wrap;
}
export function field(label, input) { return h('label', { class: 'field' }, label, input); }
export function select(options, value, onchange) {
  const s = h('select', { onchange: () => onchange?.(s.value) }, options.map(([v, l]) => h('option', { value: v }, l)));
  s.value = value; return s;
}
export function check(label, checked, onchange) {
  const i = h('input', { type: 'checkbox', checked, onchange: () => onchange(i.checked) });
  return h('label', { class: 'check' }, i, label);
}

/** Drop zone with file picker, optional camera capture, drag & drop. */
export function dropzone({ title, text, accept, multiple, onFiles, cameraLabel, ic = 'image' }) {
  const el = h('div', { class: 'drop' },
    h('div', { class: 'big-ic', html: icon(ic) }),
    h('h2', {}, title), text ? h('p', {}, text) : null,
  );
  const row = h('div', { class: 'row', style: { justifyContent: 'center' } });
  if (cameraLabel) row.append(btn(cameraLabel, { icon: 'camera', kind: 'filled', onclick: async () => {
    const f = await pickFiles({ accept: 'image/*', capture: 'environment' }); if (f.length) onFiles(f);
  } }));
  row.append(btn(multiple ? 'Choose files' : 'Choose file', { icon: 'file', kind: cameraLabel ? 'tonal' : 'filled', onclick: async () => {
    const f = await pickFiles({ accept, multiple }); if (f.length) onFiles(f);
  } }));
  el.append(row);
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => {
    e.preventDefault(); el.classList.remove('over');
    const f = [...e.dataTransfer.files]; if (f.length) onFiles(multiple ? f : f.slice(0, 1));
  });
  return el;
}

/** Save + Share buttons for a finished output. */
export function outputBar(getBlob, name, tool, extra = []) {
  const row = h('div', { class: 'row' });
  const resolve = async () => (typeof getBlob === 'function' ? await getBlob() : getBlob);
  row.append(btn('Save', { icon: 'download', kind: 'filled', onclick: async () => saveOutput(await resolve(), typeof name === 'function' ? name() : name, tool) }));
  if (navigator.canShare) row.append(btn('Share', { icon: 'share', kind: 'tonal', onclick: async () => {
    const b = await resolve(), n = typeof name === 'function' ? name() : name;
    if (!(await shareFile(b, n))) toast('Sharing files is not supported here — use Save');
  } }));
  row.append(...extra);
  return row;
}

/** Blocking progress overlay for heavy work. */
export function busy(text = 'Working…') {
  const bar = h('i'), label = h('div', {}, text);
  const el = h('div', { class: 'busy', role: 'alert', 'aria-busy': 'true' },
    h('div', { class: 'busy-card' }, h('div', { class: 'spin' }), label, h('div', { class: 'bar' }, bar)));
  document.body.append(el);
  return {
    set(t, frac) { if (t) label.textContent = t; if (frac != null) bar.style.width = Math.round(clamp(frac, 0, 1) * 100) + '%'; },
    done() { el.remove(); },
  };
}
export function errMsg(e) { return (e && (e.message || e.toString())) || 'Something went wrong'; }

/** Modal bottom sheet. Returns { el, body, close }. */
export function sheet(title, build, footer) {
  const body = h('div', { class: 'sheet-b' });
  const d = h('dialog', { class: 'sheet' });
  const close = () => { d.close(); };
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', (e) => { if (e.target === d) close(); });
  d.append(h('div', { class: 'sheet-in' },
    h('div', { class: 'sheet-h' }, h('h2', {}, title), iconBtn('close', 'Close', close)),
    body, footer ? h('div', { class: 'sheet-f' }, footer) : null));
  document.body.append(d);
  build?.(body, close);
  d.showModal();
  return { el: d, body, close };
}

/** Pointer-based reordering for lists and grids (works with touch). Items need data-key, handles data-drag. */
export function sortable(list, onChange) {
  list.addEventListener('pointerdown', (e) => {
    const hnd = e.target.closest('[data-drag]');
    if (!hnd || !list.contains(hnd)) return;
    const item = hnd.closest('[data-key]');
    if (!item || item.parentNode !== list) return;
    e.preventDefault(); e.stopPropagation();
    hnd.setPointerCapture(e.pointerId);
    item.classList.add('dragging');
    const move = (ev) => {
      if (ev.clientY < 70) scrollBy(0, -12); else if (ev.clientY > innerHeight - 70) scrollBy(0, 12);
      const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('[data-key]');
      if (!el || el === item || el.parentNode !== list) return;
      const r = el.getBoundingClientRect(), cy = r.top + r.height / 2;
      const after = ev.clientY - cy > r.height / 4 || (Math.abs(ev.clientY - cy) <= r.height / 4 && ev.clientX > r.left + r.width / 2);
      list.insertBefore(item, after ? el.nextSibling : el);
    };
    const up = () => {
      hnd.removeEventListener('pointermove', move); hnd.removeEventListener('pointerup', up); hnd.removeEventListener('pointercancel', up);
      item.classList.remove('dragging');
      onChange([...list.children].filter((x) => x.dataset.key != null).map((x) => x.dataset.key));
    };
    hnd.addEventListener('pointermove', move); hnd.addEventListener('pointerup', up); hnd.addEventListener('pointercancel', up);
  });
}

/* ---------- Camera ---------- */
export async function openCamera(video, facing = 'environment') {
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('Live camera needs HTTPS and a supported browser. Use “Take photo” instead.');
  const s = await navigator.mediaDevices.getUserMedia({ video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } }, audio: false });
  video.setAttribute('playsinline', ''); video.muted = true; video.srcObject = s;
  await video.play();
  return s;
}
export const stopStream = (s) => s?.getTracks().forEach((t) => t.stop());
export function camErr(e) {
  if (e?.name === 'NotAllowedError') return 'Camera permission was blocked. Allow it in your browser’s site settings, or use “Take photo”.';
  if (e?.name === 'NotFoundError') return 'No camera found on this device.';
  return errMsg(e);
}

/* ---------- Image worker (heavy pixel work off the UI thread) ---------- */
let worker, seq = 0;
const pend = new Map();
export function work(type, payload, transfer = []) {
  if (!worker) {
    worker = new Worker(new URL('./image-worker.js', import.meta.url));
    worker.onmessage = (e) => {
      const { id, ok, res, err } = e.data, p = pend.get(id);
      pend.delete(id); ok ? p.res(res) : p.rej(new Error(err));
    };
    worker.onerror = (e) => { for (const p of pend.values()) p.rej(new Error(e.message || 'Worker error')); pend.clear(); };
  }
  const id = ++seq;
  return new Promise((res, rej) => { pend.set(id, { res, rej }); worker.postMessage({ id, type, payload }, transfer); });
}
export function imgData(c) { const d = c.getContext('2d').getImageData(0, 0, c.width, c.height); return { data: d.data, w: c.width, h: c.height }; }
export function dataToCanvas({ data, width, height }) {
  const c = document.createElement('canvas'); c.width = width; c.height = height;
  c.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
  return c;
}

/* ---------- PDF helpers ---------- */
export async function openPdf(bytes) {
  const pdfjs = await lib('pdfjs');
  return pdfjs.getDocument({ data: bytes.slice(0), isEvalSupported: false }).promise;
}
export async function renderPage(doc, n, width) {
  const page = await doc.getPage(n);
  const vp1 = page.getViewport({ scale: 1 });
  const vp = page.getViewport({ scale: width / vp1.width });
  const c = document.createElement('canvas');
  c.width = Math.round(vp.width); c.height = Math.round(vp.height);
  const x = c.getContext('2d'); x.fillStyle = '#fff'; x.fillRect(0, 0, c.width, c.height);
  await page.render({ canvasContext: x, viewport: vp }).promise;
  page.cleanup();
  return c;
}
/** Embed an image file/canvas as a PDF page (JPEG for photos, PNG when transparent). */
export async function addImagePage(pdf, canvas, { size = 'auto', quality = 0.9 } = {}) {
  const alpha = hasAlpha(canvas);
  const blob = await canvasToBlob(canvas, alpha ? 'image/png' : 'image/jpeg', quality);
  const bytes = new Uint8Array(await blob.arrayBuffer());
  const img = alpha ? await pdf.embedPng(bytes) : await pdf.embedJpg(bytes);
  const sizes = { a4: [595.28, 841.89], letter: [612, 792] };
  if (size === 'auto') {
    const k = 842 / Math.max(canvas.width, canvas.height); // long side = A4 height
    const W = canvas.width * k, H = canvas.height * k;
    pdf.addPage([W, H]).drawImage(img, { x: 0, y: 0, width: W, height: H });
  } else {
    let [W, H] = sizes[size];
    if (canvas.width > canvas.height) [W, H] = [H, W];
    const m = 18, k = Math.min((W - 2 * m) / canvas.width, (H - 2 * m) / canvas.height);
    const w = canvas.width * k, hh = canvas.height * k;
    pdf.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: (H - hh) / 2, width: w, height: hh });
  }
}
