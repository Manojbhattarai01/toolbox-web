// #2 Background Remover: on-device AI segmentation (downloaded once, then cached),
// a quick colour-based mode for plain backgrounds, and erase/restore brushes for touch-ups.
import { h, btn, seg, slider, field, dropzone, decodeImage, toCanvas, imgData, work, canvasToBlob, outputBar, busy, toast,
  baseName, errMsg, BG_REMOVAL_URL } from '../lib.js';

export function mount(root, ctx) {
  root.append(dropzone({ title: 'Choose a photo', text: 'People, products, pets or objects. The cut-out is made on your device.', accept: 'image/*', cameraLabel: 'Take photo', ic: 'cutout', onFiles: (f) => start(f[0]) }));

  async function start(file) {
    let orig;
    try { orig = await decodeImage(file, 2400); } catch (e) { toast(errMsg(e)); return; }
    const W = orig.width, H = orig.height;
    const mask = h('canvas', { width: W, height: H });        // alpha = keep
    const mx = mask.getContext('2d');
    mx.fillStyle = '#fff'; mx.fillRect(0, 0, W, H);
    const view = h('canvas', { width: W, height: H });
    const vx = view.getContext('2d');
    const comp = h('canvas', { width: W, height: H }), cx = comp.getContext('2d');
    let backdrop = 'transparent', color = '#ffffff', tool = 'erase', size = 40, hasCut = false;
    const history = [];
    const stage = h('div', { class: 'stage checker', style: { padding: '0' } }, view);

    function render() {
      cx.globalCompositeOperation = 'source-over';
      cx.clearRect(0, 0, W, H); cx.drawImage(orig, 0, 0);
      cx.globalCompositeOperation = 'destination-in'; cx.drawImage(mask, 0, 0);
      cx.globalCompositeOperation = 'source-over';
      vx.clearRect(0, 0, W, H);
      if (backdrop !== 'transparent') { vx.fillStyle = backdrop === 'custom' ? color : backdrop; vx.fillRect(0, 0, W, H); }
      vx.drawImage(comp, 0, 0);
    }
    function snapshot() { history.push(mx.getImageData(0, 0, W, H)); if (history.length > 12) history.shift(); }
    function setMaskFromAlpha(alphaCanvas) {
      snapshot();
      mx.clearRect(0, 0, W, H); mx.drawImage(alphaCanvas, 0, 0, W, H);
      hasCut = true; render(); refine.hidden = false; outPanel.hidden = false;
      stage.classList.toggle('checker', backdrop === 'transparent');
    }

    async function aiRemove() {
      const b = busy('Loading the AI model (first time only)…');
      try {
        const m = await import(/* @vite-ignore */ BG_REMOVAL_URL);
        const input = await canvasToBlob(orig, 'image/png');
        const out = await m.removeBackground(input, {
          progress: (key, cur, total) => { if (total) b.set(key.startsWith('fetch') ? 'Downloading AI model…' : 'Finding the subject…', cur / total); },
          output: { format: 'image/png' },
        });
        const c = await decodeImage(out);
        // keep only alpha in the mask
        const x = c.getContext('2d'), d = x.getImageData(0, 0, c.width, c.height);
        for (let i = 0; i < d.data.length; i += 4) { d.data[i] = d.data[i + 1] = d.data[i + 2] = 255; }
        x.putImageData(d, 0, 0);
        setMaskFromAlpha(c);
        toast('Background removed');
      } catch (e) {
        toast('AI cut-out unavailable (' + errMsg(e).slice(0, 60) + '). Try Quick mode.', 4200);
      } finally { b.done(); }
    }
    async function quickRemove(tol) {
      const b = busy('Removing background…');
      try {
        const s = toCanvas(orig, 900), { data, w, h: hh } = imgData(s);
        const a = await work('flood', { data, w, h: hh, tol }, [data.buffer]);
        const ac = h('canvas', { width: w, height: hh }), ax = ac.getContext('2d'), id = ax.createImageData(w, hh);
        for (let i = 0; i < a.length; i++) { id.data[i * 4] = id.data[i * 4 + 1] = id.data[i * 4 + 2] = 255; id.data[i * 4 + 3] = a[i]; }
        ax.putImageData(id, 0, 0);
        setMaskFromAlpha(ac);
      } catch (e) { toast(errMsg(e)); } finally { b.done(); }
    }

    // brush
    let drawing = false, last = null;
    const pt = (e) => { const r = view.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
    const scale = () => W / view.getBoundingClientRect().width;
    function stroke(a, b2) {
      mx.globalCompositeOperation = tool === 'erase' ? 'destination-out' : 'source-over';
      mx.strokeStyle = '#fff'; mx.lineCap = mx.lineJoin = 'round'; mx.lineWidth = size * scale();
      mx.beginPath(); mx.moveTo(...a); mx.lineTo(...b2); mx.stroke();
      mx.globalCompositeOperation = 'source-over';
      render();
    }
    view.addEventListener('pointerdown', (e) => { if (!hasCut) return; drawing = true; view.setPointerCapture(e.pointerId); snapshot(); last = pt(e); stroke(last, last); });
    view.addEventListener('pointermove', (e) => { if (!drawing) return; const p = pt(e); stroke(last, p); last = p; });
    const end = () => { drawing = false; };
    view.addEventListener('pointerup', end); view.addEventListener('pointercancel', end);

    let tol = 28;
    const refine = h('div', { class: 'panel', hidden: true },
      h('h3', {}, 'Touch up'),
      h('p', { class: 'hint' }, 'Paint on the photo to erase leftovers or bring back parts of the subject.'),
      seg([['erase', 'Erase'], ['restore', 'Restore']], tool, (v) => (tool = v), 'full'),
      slider('Brush size', { min: 6, max: 140, value: size, fmt: (v) => v + ' px', oninput: (v) => (size = v) }),
      h('div', { class: 'row' },
        btn('Undo', { icon: 'undo', kind: 'outline', onclick: () => { const s = history.pop(); if (s) { mx.putImageData(s, 0, 0); render(); } } }),
        btn('Reset', { kind: 'text', onclick: () => { snapshot(); mx.globalCompositeOperation = 'source-over'; mx.fillStyle = '#fff'; mx.fillRect(0, 0, W, H); render(); } })));
    const colorIn = h('input', { type: 'color', value: color, oninput: () => { color = colorIn.value; backdrop = 'custom'; bdSeg.set('custom'); render(); } });
    const bdSeg = seg([['transparent', 'None'], ['#ffffff', 'White'], ['#000000', 'Black'], ['custom', 'Color']], backdrop, (v) => { backdrop = v; stage.classList.toggle('checker', v === 'transparent'); render(); });
    const outPanel = h('div', { class: 'panel', hidden: true },
      h('h3', {}, 'Backdrop'),
      h('div', { class: 'row' }, bdSeg, colorIn),
      outputBar(async () => {
        render();
        return backdrop === 'transparent' ? canvasToBlob(view, 'image/png') : canvasToBlob(view, 'image/jpeg', 0.93);
      }, () => `${baseName(file.name)}-cutout.${backdrop === 'transparent' ? 'png' : 'jpg'}`, 'bg-remover',
      [btn('New photo', { kind: 'text', onclick: () => { root.replaceChildren(); mount(root, ctx); } })]));

    root.replaceChildren(
      h('div', { class: 'cols' },
        h('div', { class: 'panel', style: { padding: '8px' } }, stage),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px' } },
          h('div', { class: 'panel' },
            h('h3', {}, 'Remove background'),
            btn('AI cut-out', { icon: 'wand', kind: 'filled', cls: 'lg block', onclick: aiRemove }),
            h('p', { class: 'hint' }, 'Best for people, pets and products. Downloads a ~40 MB model the first time, then works offline.'),
            h('hr', { style: { border: 0, borderTop: '1px solid var(--line)', width: '100%', margin: '2px 0' } }),
            slider('Quick mode tolerance', { min: 8, max: 70, value: tol, oninput: (v) => (tol = v) }),
            btn('Quick remove (plain backgrounds)', { icon: 'eraser', kind: 'tonal', cls: 'block', onclick: () => quickRemove(tol) })),
          refine, outPanel)));
    stage.classList.remove('checker');
    render();
  }
}
