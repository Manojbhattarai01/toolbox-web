// #3 Image to Text: on-device OCR (Tesseract, language packs cached after first use).
import { h, btn, select, field, check, dropzone, decodeImage, toCanvas, lib, copyText, outputBar, busy, toast, baseName, errMsg, store, isImage, pickFiles } from '../lib.js';

const LANGS = [['eng', 'English'], ['ara', 'Arabic'], ['hin', 'Hindi'], ['nep', 'Nepali'], ['urd', 'Urdu'], ['fra', 'French'], ['spa', 'Spanish'],
  ['deu', 'German'], ['por', 'Portuguese'], ['ita', 'Italian'], ['rus', 'Russian'], ['tur', 'Turkish'], ['chi_sim', 'Chinese (Simplified)'], ['jpn', 'Japanese'], ['kor', 'Korean'], ['tgl', 'Filipino']];
let workerP = null, workerLang = '';

export function mount(root) {
  let lang = store.get('ocrLang', 'eng'), lang2 = store.get('ocrLang2', ''), clean = store.get('ocrClean', true), file = null;
  const preview = h('div', { class: 'stage', style: { minHeight: '120px' } });
  const text = h('textarea', { class: 'big', placeholder: 'Recognized text appears here. You can edit it.', 'aria-label': 'Recognized text', spellcheck: false });
  const info = h('p', { class: 'hint' });
  const drop = dropzone({ title: 'Choose an image with text', text: 'Photos, scans or screenshots. You can also paste an image.', accept: 'image/*', cameraLabel: 'Take photo', ic: 'text', onFiles: (f) => run(f[0]) });
  const result = h('div', { class: 'cols', hidden: true },
    h('div', { class: 'panel', style: { padding: '8px' } }, preview),
    h('div', { class: 'panel' },
      h('div', { class: 'row between' }, h('h3', {}, 'Text'), info),
      text,
      h('div', { class: 'row' },
        btn('Copy all', { icon: 'copy', kind: 'filled', onclick: () => text.value.trim() ? copyText(text.value) : toast('No text yet') }),
        btn('Select all', { kind: 'outline', onclick: () => { text.focus(); text.select(); } })),
      outputBar(() => new Blob([text.value], { type: 'text/plain' }), () => `${baseName(file?.name || 'text')}.txt`, 'ocr'),
      btn('Another image', { icon: 'image', kind: 'text', onclick: async () => { const f = await pickFiles({ accept: 'image/*' }); if (f[0]) run(f[0]); } })));

  root.append(
    h('div', { class: 'panel' },
      h('div', { class: 'fields' },
        field('Language', select(LANGS, lang, (v) => { lang = v; store.set('ocrLang', v); if (file) run(file); })),
        field('Second language (optional)', select([['', 'None'], ...LANGS], lang2, (v) => { lang2 = v; store.set('ocrLang2', v); if (file) run(file); }))),
      check('Clean up image first (better for photos)', clean, (v) => { clean = v; store.set('ocrClean', v); })),
    drop, result);

  async function getWorker(l, b) {
    if (workerP && workerLang === l) return workerP;
    if (workerP) { (await workerP.catch(() => null))?.terminate(); }
    workerLang = l;
    const T = await lib('tesseract');
    workerP = T.createWorker(l, 1, {
      logger: (m) => {
        if (!b) return;
        const label = { 'loading tesseract core': 'Loading engine…', 'loading language traineddata': 'Getting language pack (first time only)…', 'recognizing text': 'Reading text…' }[m.status];
        if (label) b.set(label, m.progress);
      },
    });
    workerP.catch(() => { workerP = null; });
    return workerP;
  }

  async function run(f) {
    if (!isImage(f)) { toast('Please choose an image'); return; }
    file = f;
    const b = busy('Preparing…');
    try {
      let c = await decodeImage(f, 3000);
      preview.replaceChildren(toCanvas(c, 1200));
      if (clean) c = cleanup(c);
      const l = [lang, lang2].filter(Boolean).filter((x, i, a) => a.indexOf(x) === i).join('+');
      const w = await getWorker(l, b);
      const { data } = await w.recognize(c);
      text.value = (data.text || '').replace(/\n{3,}/g, '\n\n').trim();
      const words = text.value ? text.value.split(/\s+/).length : 0;
      info.textContent = words ? `${words} words · ${Math.round(data.confidence || 0)}% confidence` : 'No text found';
      drop.hidden = true; result.hidden = false;
    } catch (e) { toast(errMsg(e), 4000); }
    finally { b.done(); }
  }

  const onPaste = (e) => { const f = [...(e.clipboardData?.files || [])].find(isImage); if (f) run(f); };
  document.addEventListener('paste', onPaste);
  return () => document.removeEventListener('paste', onPaste);
}

/** Grayscale + upscale small images + gentle contrast: helps OCR on phone photos. */
function cleanup(src) {
  const s = src.width < 1600 ? Math.min(2.5, 1600 / src.width) : 1;
  const c = h('canvas', { width: Math.round(src.width * s), height: Math.round(src.height * s) });
  const x = c.getContext('2d'); x.imageSmoothingQuality = 'high'; x.drawImage(src, 0, 0, c.width, c.height);
  const d = x.getImageData(0, 0, c.width, c.height), p = d.data;
  for (let i = 0; i < p.length; i += 4) {
    let v = p[i] * 0.299 + p[i + 1] * 0.587 + p[i + 2] * 0.114;
    v = (v - 128) * 1.3 + 140;
    p[i] = p[i + 1] = p[i + 2] = v;
  }
  x.putImageData(d, 0, 0);
  return c;
}
