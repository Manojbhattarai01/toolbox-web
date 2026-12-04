// #9 QR & Barcode Studio: live camera / image scanning (QR + 1D/2D barcodes where supported) and QR generation.
import { h, btn, tabs, seg, select, slider, field, pickFiles, decodeImage, toCanvas, lib, openCamera, stopStream, camErr, copyText,
  canvasToBlob, outputBar, toast, errMsg, store, timeAgo, iconBtn } from '../lib.js';
import { icon } from '../icons.js';

export function mount(root) {
  let mode = store.get('qrMode', 'scan'), stopScan = () => {};
  const area = h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px' } });
  root.append(tabs([['scan', 'Scan'], ['create', 'Create']], mode, (v) => { mode = v; store.set('qrMode', v); draw(); }), area);
  function draw() { stopScan(); stopScan = () => {}; area.replaceChildren(); mode === 'scan' ? (stopScan = scanView(area)) : createView(area); }
  draw();
  return () => stopScan();
}

/* ---------------- Scan ---------------- */
function scanView(area) {
  let stream = null, raf = 0, detector = null, last = 0;
  const video = h('video', { playsinline: true, muted: true, autoplay: true });
  const frame = h('div', { class: 'stage', style: { aspectRatio: '1', maxHeight: '60vh', background: '#000' } }, video,
    h('div', { style: { position: 'absolute', inset: '18%', border: '3px solid rgba(255,255,255,.85)', borderRadius: '24px', boxShadow: '0 0 0 2000px rgba(0,0,0,.25)', pointerEvents: 'none' } }));
  const status = h('p', { class: 'hint', style: { textAlign: 'center' } }, 'Point the camera at a QR code or barcode.');
  const camPanel = h('div', { class: 'panel', hidden: true }, frame, status);
  const result = h('div', { class: 'panel', hidden: true });
  const histPanel = h('div', { class: 'panel' });
  const startPanel = h('div', { class: 'drop' }, h('div', { class: 'big-ic', html: icon('qr') }), h('h2', {}, 'Scan a code'),
    h('p', {}, 'QR codes, and barcodes on supported browsers. Nothing is sent anywhere.'),
    h('div', { class: 'row', style: { justifyContent: 'center' } },
      btn('Start camera', { icon: 'camera', kind: 'filled', cls: 'lg', onclick: start }),
      btn('Scan an image', { icon: 'image', kind: 'tonal', cls: 'lg', onclick: fromImage })));
  area.append(startPanel, camPanel, result, histPanel);
  drawHistory();

  async function getDetector() {
    if (detector !== null) return detector;
    detector = false;
    try { if ('BarcodeDetector' in window) { const f = await window.BarcodeDetector.getSupportedFormats(); if (f.length) detector = new window.BarcodeDetector({ formats: f }); } } catch {}
    if (!detector) await lib('jsqr');
    return detector;
  }
  async function decode(src) {
    const d = await getDetector();
    if (d) { const r = await d.detect(src).catch(() => []); if (r[0]) return { text: r[0].rawValue, format: r[0].format }; }
    const c = src instanceof HTMLCanvasElement ? toCanvas(src, 900) : toCanvas(src, 720);
    const img = c.getContext('2d').getImageData(0, 0, c.width, c.height);
    const q = window.jsQR?.(img.data, c.width, c.height, { inversionAttempts: 'attemptBoth' });
    return q ? { text: q.data, format: 'qr_code' } : null;
  }
  async function start() {
    startPanel.hidden = true; camPanel.hidden = false; result.hidden = true;
    try { stream = await openCamera(video); }
    catch (e) { status.textContent = camErr(e); startPanel.hidden = false; camPanel.hidden = true; toast(camErr(e), 4500); return; }
    await getDetector();
    const loop = async (t) => {
      if (!stream) return;
      if (t - last > 140 && video.videoWidth) {
        last = t;
        const r = await decode(video).catch(() => null);
        if (r && stream) { navigator.vibrate?.(40); stop(); show(r); return; }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
  }
  function stop() { cancelAnimationFrame(raf); stopStream(stream); stream = null; camPanel.hidden = true; }
  async function fromImage() {
    const f = await pickFiles({ accept: 'image/*' }); if (!f[0]) return;
    try { const r = await decode(await decodeImage(f[0], 1600)); r ? show(r) : toast('No code found in that image'); }
    catch (e) { toast(errMsg(e)); }
  }
  function show(r) {
    const hist = [{ ...r, time: Date.now() }, ...store.get('qrHist', []).filter((x) => x.text !== r.text)].slice(0, 20);
    store.set('qrHist', hist); drawHistory();
    result.hidden = false; startPanel.hidden = true;
    result.replaceChildren(...resultView(r), h('div', { class: 'row' },
      btn('Scan again', { icon: 'camera', kind: 'tonal', onclick: start }),
      btn('Scan an image', { icon: 'image', kind: 'text', onclick: fromImage })));
    result.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }
  function drawHistory() {
    const hist = store.get('qrHist', []);
    histPanel.hidden = !hist.length;
    histPanel.replaceChildren(h('div', { class: 'row between' }, h('h3', {}, 'Recent scans'), btn('Clear', { kind: 'text', onclick: () => { store.set('qrHist', []); drawHistory(); } })),
      h('ul', { class: 'list' }, hist.map((x) => h('li', { class: 'item', role: 'button', tabindex: 0, style: { cursor: 'pointer' }, onclick: () => show(x) },
        h('div', { class: 'meta' }, h('b', {}, x.text), h('small', {}, `${fmtName(x.format)} · ${timeAgo(x.time)}`)),
        iconBtn('copy', 'Copy', (e) => { e.stopPropagation(); copyText(x.text); })))));
  }
  return stop;
}
const fmtName = (f) => (f || 'code').replace(/_/g, ' ').replace(/\b\w/g, (c) => c.toUpperCase()).replace('Qr Code', 'QR code');

function unescapeWifi(s) { return s.replace(/\\([\\;,:"])/g, '$1'); }
function resultView({ text, format }) {
  const out = [h('div', { class: 'row between' }, h('h3', {}, 'Found ' + fmtName(format)), h('span', { class: 'badge' }, kind(text)))];
  if (/^WIFI:/i.test(text)) {
    const get = (k) => { const m = text.match(new RegExp(`[:;]${k}:((?:\\\\.|[^;])*)`, 'i')); return m ? unescapeWifi(m[1]) : ''; };
    const ssid = get('S'), pass = get('P'), type = get('T') || 'Open';
    out.push(h('dl', { class: 'kv' }, h('dt', {}, 'Network'), h('dd', {}, ssid), h('dt', {}, 'Security'), h('dd', {}, type), h('dt', {}, 'Password'), h('dd', {}, pass || '—')),
      h('div', { class: 'row' }, pass ? btn('Copy password', { icon: 'copy', kind: 'filled', onclick: () => copyText(pass) }) : null, btn('Copy network name', { kind: 'outline', onclick: () => copyText(ssid) })));
    return out;
  }
  out.push(h('div', { class: 'result' }, text));
  const row = h('div', { class: 'row' }, btn('Copy', { icon: 'copy', kind: 'filled', onclick: () => copyText(text) }));
  if (/^https?:\/\//i.test(text)) row.append(h('a', { class: 'btn tonal', href: text, target: '_blank', rel: 'noopener noreferrer', html: icon('link') }, 'Open link'));
  else if (/^(mailto:|tel:|sms:|smsto:|geo:)/i.test(text)) row.append(h('a', { class: 'btn tonal', href: text.replace(/^smsto:/i, 'sms:'), html: icon('link') }, 'Open'));
  if (navigator.share) row.append(btn('Share', { icon: 'share', kind: 'outline', onclick: () => navigator.share({ text }).catch(() => {}) }));
  out.push(row);
  if (/^https?:\/\//i.test(text)) out.push(h('p', { class: 'hint' }, 'Check the address before opening links from unknown codes.'));
  return out;
}
function kind(t) {
  if (/^https?:\/\//i.test(t)) return 'Link';
  if (/^WIFI:/i.test(t)) return 'Wi-Fi';
  if (/^BEGIN:VCARD/i.test(t) || /^MECARD:/i.test(t)) return 'Contact';
  if (/^mailto:|^MATMSG:/i.test(t)) return 'Email';
  if (/^tel:/i.test(t)) return 'Phone';
  if (/^\d{8,14}$/.test(t)) return 'Product';
  return 'Text';
}

/* ---------------- Create ---------------- */
function createView(area) {
  const s = Object.assign({ type: 'url', ec: 'M', fg: '#000000', bg: '#ffffff', size: 1024, margin: 4 }, store.get('qrPrefs', {}));
  const v = store.get('qrFields', { url: 'https://', text: '', ssid: '', pass: '', sec: 'WPA', hidden: false, first: '', last: '', phone: '', email: '', org: '', to: '', subject: '', body: '', tel: '' });
  const canvas = h('canvas', { 'aria-label': 'QR code preview' });
  const err = h('p', { class: 'hint' });
  const fieldsBox = h('div', { class: 'fields' });
  const inp = (k, label, attrs = {}) => {
    const i = attrs.tag === 'textarea' ? h('textarea', { rows: 3 }) : h('input', { type: attrs.type || 'text', inputmode: attrs.inputmode, autocomplete: 'off' });
    i.value = v[k] || ''; i.addEventListener('input', () => { v[k] = i.value; store.set('qrFields', v); draw(); });
    return field(label, i);
  };
  const FORMS = {
    url: () => [inp('url', 'Website address', { type: 'url', inputmode: 'url' })],
    text: () => [inp('text', 'Text', { tag: 'textarea' })],
    wifi: () => [inp('ssid', 'Network name (SSID)'), inp('pass', 'Password'),
      field('Security', select([['WPA', 'WPA / WPA2 / WPA3'], ['WEP', 'WEP'], ['nopass', 'None']], v.sec, (x) => { v.sec = x; store.set('qrFields', v); draw(); }))],
    contact: () => [inp('first', 'First name'), inp('last', 'Last name'), inp('phone', 'Phone', { type: 'tel', inputmode: 'tel' }), inp('email', 'Email', { type: 'email' }), inp('org', 'Company')],
    email: () => [inp('to', 'To', { type: 'email' }), inp('subject', 'Subject'), inp('body', 'Message', { tag: 'textarea' })],
    phone: () => [inp('tel', 'Phone number', { type: 'tel', inputmode: 'tel' })],
  };
  const esc = (x) => (x || '').replace(/([\\;,:"])/g, '\\$1');
  function payload() {
    switch (s.type) {
      case 'url': return v.url.trim() === 'https://' ? '' : v.url.trim();
      case 'text': return v.text;
      case 'wifi': return v.ssid ? `WIFI:T:${v.sec};S:${esc(v.ssid)};${v.sec !== 'nopass' ? `P:${esc(v.pass)};` : ''};` : '';
      case 'contact': return (v.first || v.last || v.phone || v.email) ? ['BEGIN:VCARD', 'VERSION:3.0', `N:${v.last};${v.first};;;`, `FN:${`${v.first} ${v.last}`.trim()}`,
        v.org && `ORG:${v.org}`, v.phone && `TEL;TYPE=CELL:${v.phone}`, v.email && `EMAIL:${v.email}`, 'END:VCARD'].filter(Boolean).join('\n') : '';
      case 'email': return v.to ? `mailto:${v.to}?subject=${encodeURIComponent(v.subject || '')}&body=${encodeURIComponent(v.body || '')}` : '';
      case 'phone': return v.tel ? `tel:${v.tel.replace(/\s+/g, '')}` : '';
    }
    return '';
  }
  let qrlib = null, cur = '';
  async function draw() {
    const data = payload(); cur = data;
    if (!qrlib) { try { qrlib = await lib('qrgen'); qrlib.stringToBytes = qrlib.stringToBytesFuncs['UTF-8']; } catch (e) { err.textContent = errMsg(e); return; } }
    if (cur !== data) return;
    const x = canvas.getContext('2d');
    if (!data) { canvas.width = canvas.height = 300; x.fillStyle = s.bg; x.fillRect(0, 0, 300, 300); x.fillStyle = '#999'; x.font = '16px system-ui'; x.textAlign = 'center'; x.fillText('Fill in the details', 150, 150); err.textContent = ''; return; }
    try {
      const q = qrlib(0, s.ec); q.addData(data, 'Byte'); q.make();
      const n = q.getModuleCount(), m = s.margin, cell = Math.max(1, Math.floor(s.size / (n + m * 2)));
      canvas.width = canvas.height = cell * (n + m * 2);
      x.fillStyle = s.bg; x.fillRect(0, 0, canvas.width, canvas.height); x.fillStyle = s.fg;
      for (let r = 0; r < n; r++) for (let c = 0; c < n; c++) if (q.isDark(r, c)) x.fillRect((c + m) * cell, (r + m) * cell, cell, cell);
      err.textContent = `${n}×${n} modules · ${canvas.width}px`;
    } catch { err.textContent = 'Too much data for one QR code — shorten it or use a lower error-correction level.'; }
  }
  const typeSeg = seg([['url', 'Link'], ['text', 'Text'], ['wifi', 'Wi-Fi'], ['contact', 'Contact'], ['email', 'Email'], ['phone', 'Phone']], s.type,
    (t) => { s.type = t; save(); fieldsBox.replaceChildren(...FORMS[t]()); draw(); }, 'full');
  const save = () => store.set('qrPrefs', s);
  const fg = h('input', { type: 'color', value: s.fg, oninput: () => { s.fg = fg.value; save(); draw(); } });
  const bg = h('input', { type: 'color', value: s.bg, oninput: () => { s.bg = bg.value; save(); draw(); } });
  fieldsBox.append(...FORMS[s.type]());
  area.append(
    h('div', { class: 'cols' },
      h('div', { class: 'panel' }, h('h3', {}, 'Content'), typeSeg, fieldsBox,
        h('details', {}, h('summary', { style: { cursor: 'pointer', fontWeight: 600, minHeight: '44px', display: 'flex', alignItems: 'center' } }, 'Style & error correction'),
          h('div', { style: { display: 'flex', flexDirection: 'column', gap: '12px', paddingTop: '8px' } },
            field('Error correction', seg([['L', 'L 7%'], ['M', 'M 15%'], ['Q', 'Q 25%'], ['H', 'H 30%']], s.ec, (x) => { s.ec = x; save(); draw(); }, 'full')),
            h('div', { class: 'row' }, field('Code', fg), field('Background', bg)),
            slider('Export size', { min: 256, max: 2048, step: 64, value: s.size, fmt: (x) => x + ' px', oninput: (x) => { s.size = x; save(); draw(); } }),
            slider('Quiet zone', { min: 0, max: 8, value: s.margin, oninput: (x) => { s.margin = x; save(); draw(); } })))),
      h('div', { class: 'panel' }, h('div', { class: 'qr-box' }, canvas), err,
        outputBar(() => { if (!payload()) { toast('Fill in the details first'); throw new Error('empty'); } return canvasToBlob(canvas, 'image/png'); },
          () => `QR ${s.type}.png`, 'qr', [btn('Copy content', { icon: 'copy', kind: 'outline', onclick: () => payload() && copyText(payload()) })]))));
  draw();
}
