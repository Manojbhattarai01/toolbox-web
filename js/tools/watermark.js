// #8 Photo Watermark & Blur: text/logo watermarks (opacity, size, angle, position or tile) and brush/box blur or pixelate.
import { h, btn, tabs, seg, slider, field, dropzone, pickFiles, decodeImage, canvasToBlob, outputBar, toast, baseName, errMsg, store } from '../lib.js';

const POS = ['tl', 'tc', 'tr', 'ml', 'mc', 'mr', 'bl', 'bc', 'br'];

export function mount(root) {
  root.append(dropzone({ title: 'Choose a photo', text: 'Add your name or logo, or blur faces, ID numbers and plates. Saved as a new image.', accept: 'image/*', cameraLabel: 'Take photo', ic: 'drop', onFiles: (f) => start(f[0]) }));

  async function start(file) {
    let orig;
    try { orig = await decodeImage(file, 3000); } catch (e) { toast(errMsg(e)); return; }
    const W = orig.width, H = orig.height, M = Math.min(W, H);
    const view = h('canvas', { width: W, height: H, 'aria-label': 'Photo editor' }), vx = view.getContext('2d');
    const mask = h('canvas', { width: W, height: H }), mx = mask.getContext('2d');
    const tmp = h('canvas', { width: W, height: H }), tx = tmp.getContext('2d');
    const s = Object.assign({ wm: 'text', text: '© ' + new Date().getFullYear(), color: '#ffffff', opacity: 55, size: 6, angle: 0, pos: 'br', tile: false,
      cx: 0.5, cy: 0.5, blurStyle: 'blur', strength: 18, brush: 60, blurTool: 'brush' }, store.get('wmPrefs', {}));
    let mode = 'watermark', logo = null, blurred = null, blurKey = '', box = null;
    const hist = [];
    const persist = () => { const { wm, text, color, opacity, size, angle, pos, tile, blurStyle, strength, brush, blurTool } = s; store.set('wmPrefs', { wm, text, color, opacity, size, angle, pos, tile, blurStyle, strength, brush, blurTool }); };

    function getBlurred() {
      const key = s.blurStyle + s.strength;
      if (blurred && key === blurKey) return blurred;
      const k = s.blurStyle === 'pixel' ? s.strength * 1.6 : s.strength;
      const sw = Math.max(1, Math.round(W / k)), sh = Math.max(1, Math.round(H / k));
      const sm = h('canvas', { width: sw, height: sh }), sx = sm.getContext('2d');
      sx.imageSmoothingQuality = 'high'; sx.drawImage(orig, 0, 0, sw, sh);
      blurred = h('canvas', { width: W, height: H });
      const bx = blurred.getContext('2d');
      if (s.blurStyle === 'pixel') { bx.imageSmoothingEnabled = false; bx.drawImage(sm, 0, 0, W, H); }
      else { // two-step upscale for a softer blur
        const mid = h('canvas', { width: Math.min(W, sw * 4), height: Math.min(H, sh * 4) }), mdx = mid.getContext('2d');
        mdx.imageSmoothingQuality = 'high'; mdx.drawImage(sm, 0, 0, mid.width, mid.height);
        bx.imageSmoothingQuality = 'high'; bx.drawImage(mid, 0, 0, W, H);
      }
      blurKey = key; return blurred;
    }

    function render() {
      vx.globalAlpha = 1; vx.globalCompositeOperation = 'source-over';
      vx.drawImage(orig, 0, 0);
      tx.globalCompositeOperation = 'source-over'; tx.clearRect(0, 0, W, H);
      tx.drawImage(getBlurred(), 0, 0); tx.globalCompositeOperation = 'destination-in'; tx.drawImage(mask, 0, 0);
      if (box) { tx.globalCompositeOperation = 'source-over'; }
      vx.drawImage(tmp, 0, 0);
      if (box) { vx.strokeStyle = '#fff'; vx.setLineDash([M / 80, M / 80]); vx.lineWidth = M / 300; vx.strokeRect(box.x, box.y, box.w, box.h); vx.setLineDash([]); }
      drawWatermark(vx);
    }
    function drawWatermark(x) {
      if (s.wm === 'none' || (s.wm === 'logo' && !logo) || (s.wm === 'text' && !s.text.trim())) return;
      let w, hh, drawMark;
      if (s.wm === 'text') {
        const fs = Math.max(10, M * s.size / 100);
        x.font = `700 ${fs}px system-ui, -apple-system, Segoe UI, Roboto, sans-serif`;
        w = x.measureText(s.text).width; hh = fs;
        drawMark = () => {
          x.fillStyle = s.color; x.textBaseline = 'middle'; x.textAlign = 'center';
          x.shadowColor = 'rgba(0,0,0,.35)'; x.shadowBlur = fs / 10;
          x.fillText(s.text, 0, 0); x.shadowBlur = 0;
        };
      } else {
        w = M * s.size * 3 / 100; hh = w * logo.height / logo.width;
        drawMark = () => x.drawImage(logo, -w / 2, -hh / 2, w, hh);
      }
      x.save(); x.globalAlpha = s.opacity / 100;
      const at = (cx, cy) => { x.save(); x.translate(cx, cy); x.rotate(s.angle * Math.PI / 180); drawMark(); x.restore(); };
      if (s.tile) {
        const gx = w * 1.8 + M * 0.04, gy = hh * 3.2 + M * 0.04;
        for (let yy = -gy, r = 0; yy < H + gy; yy += gy, r++) for (let xx = -gx + (r % 2 ? gx / 2 : 0); xx < W + gx; xx += gx) at(xx, yy);
      } else if (s.pos === 'custom') at(s.cx * W, s.cy * H);
      else {
        const m = M * 0.04, col = s.pos[1], row = s.pos[0];
        const cx = col === 'l' ? m + w / 2 : col === 'r' ? W - m - w / 2 : W / 2;
        const cy = row === 't' ? m + hh / 2 : row === 'b' ? H - m - hh / 2 : H / 2;
        at(cx, cy);
      }
      x.restore();
    }

    // pointer: watermark drag or blur paint/box
    const pt = (e) => { const r = view.getBoundingClientRect(); return [(e.clientX - r.left) * W / r.width, (e.clientY - r.top) * H / r.height]; };
    let down = null;
    view.addEventListener('pointerdown', (e) => {
      e.preventDefault(); view.setPointerCapture(e.pointerId);
      const p = pt(e); down = p;
      if (mode === 'watermark') { if (s.tile) return; s.pos = 'custom'; s.cx = p[0] / W; s.cy = p[1] / H; posGrid.set('custom'); render(); return; }
      hist.push(mx.getImageData(0, 0, W, H)); if (hist.length > 15) hist.shift();
      if (s.blurTool === 'box') { box = { x: p[0], y: p[1], w: 0, h: 0 }; render(); }
      else paint(p, p);
    });
    view.addEventListener('pointermove', (e) => {
      if (!down) return;
      const p = pt(e);
      if (mode === 'watermark') { if (!s.tile) { s.cx = p[0] / W; s.cy = p[1] / H; render(); } return; }
      if (s.blurTool === 'box') { box = { x: Math.min(down[0], p[0]), y: Math.min(down[1], p[1]), w: Math.abs(p[0] - down[0]), h: Math.abs(p[1] - down[1]) }; render(); }
      else { paint(down, p); down = p; }
    });
    const up = () => {
      if (box && box.w > 4 && box.h > 4) { mx.fillStyle = '#fff'; mx.fillRect(box.x, box.y, box.w, box.h); }
      box = null; down = null; render(); persist();
    };
    view.addEventListener('pointerup', up); view.addEventListener('pointercancel', up);
    function paint(a, b) {
      const r = view.getBoundingClientRect();
      mx.strokeStyle = '#fff'; mx.lineCap = mx.lineJoin = 'round'; mx.lineWidth = s.brush * W / r.width;
      mx.beginPath(); mx.moveTo(...a); mx.lineTo(...b); mx.stroke(); render();
    }

    // controls
    const upd = (k) => (v) => { s[k] = v; render(); persist(); };
    const textIn = h('input', { value: s.text, 'aria-label': 'Watermark text', oninput: () => { s.text = textIn.value; render(); persist(); } });
    const colorIn = h('input', { type: 'color', value: s.color, oninput: () => { s.color = colorIn.value; render(); persist(); } });
    const posGrid = seg(POS.map((p) => [p, { tl: '↖', tc: '↑', tr: '↗', ml: '←', mc: '•', mr: '→', bl: '↙', bc: '↓', br: '↘' }[p]]), s.pos, (v) => { s.pos = v; s.tile = false; tileSeg.set('single'); render(); persist(); });
    const tileSeg = seg([['single', 'Single'], ['tile', 'Tiled']], s.tile ? 'tile' : 'single', (v) => { s.tile = v === 'tile'; render(); persist(); }, 'full');
    const textBox = h('div', { class: 'fields' }, field('Text', textIn), field('Color', colorIn));
    const logoBox = h('div', {}, btn(logo ? 'Change logo' : 'Choose logo (PNG works best)', { icon: 'image', kind: 'outline', onclick: async () => {
      const f = await pickFiles({ accept: 'image/*' }); if (!f[0]) return;
      try { logo = await decodeImage(f[0], 1200); render(); } catch (e) { toast(errMsg(e)); }
    } }));
    const syncWm = () => { textBox.hidden = s.wm !== 'text'; logoBox.hidden = s.wm !== 'logo'; };
    const wmPanel = h('div', { class: 'panel' },
      seg([['text', 'Text'], ['logo', 'Logo'], ['none', 'None']], s.wm, (v) => { s.wm = v; syncWm(); render(); persist(); }, 'full'),
      textBox, logoBox,
      slider('Opacity', { min: 5, max: 100, value: s.opacity, fmt: (v) => v + '%', oninput: upd('opacity') }),
      slider('Size', { min: 1, max: 30, value: s.size, fmt: (v) => v + '%', oninput: upd('size') }),
      slider('Angle', { min: -90, max: 90, value: s.angle, fmt: (v) => v + '°', oninput: upd('angle') }),
      tileSeg, field('Position (or drag on the photo)', posGrid));
    const blurPanel = h('div', { class: 'panel', hidden: true },
      h('p', { class: 'hint' }, 'Paint over or drag a box around anything private.'),
      seg([['brush', 'Brush'], ['box', 'Box']], s.blurTool, (v) => { s.blurTool = v; persist(); }, 'full'),
      seg([['blur', 'Blur'], ['pixel', 'Pixelate']], s.blurStyle, (v) => { s.blurStyle = v; render(); persist(); }, 'full'),
      slider('Strength', { min: 4, max: 60, value: s.strength, oninput: upd('strength') }),
      slider('Brush size', { min: 10, max: 200, value: s.brush, fmt: (v) => v + ' px', oninput: (v) => { s.brush = v; persist(); } }),
      h('div', { class: 'row' },
        btn('Undo', { icon: 'undo', kind: 'outline', onclick: () => { const d = hist.pop(); if (d) { mx.putImageData(d, 0, 0); render(); } } }),
        btn('Clear blur', { kind: 'text', onclick: () => { hist.push(mx.getImageData(0, 0, W, H)); mx.clearRect(0, 0, W, H); render(); } })));
    const isPng = /png/i.test(file.type) || /\.png$/i.test(file.name);
    root.replaceChildren(
      tabs([['watermark', 'Watermark'], ['blur', 'Blur']], mode, (v) => { mode = v; wmPanel.hidden = v !== 'watermark'; blurPanel.hidden = v !== 'blur'; view.style.cursor = v === 'blur' ? 'crosshair' : 'move'; }),
      h('div', { class: 'cols' },
        h('div', { class: 'panel', style: { padding: '8px' } }, h('div', { class: 'stage' }, view)),
        h('div', { style: { display: 'flex', flexDirection: 'column', gap: '16px' } }, wmPanel, blurPanel,
          h('div', { class: 'panel' }, h('h3', {}, 'Save'),
            outputBar(() => { render(); return canvasToBlob(view, isPng ? 'image/png' : 'image/jpeg', 0.93); }, () => `${baseName(file.name)}-edited.${isPng ? 'png' : 'jpg'}`, 'watermark')))));
    view.style.cursor = 'move';
    syncWm(); render();
  }
}
