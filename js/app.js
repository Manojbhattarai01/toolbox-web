// App shell: home grid, search, quick access, routing, recent files, settings.
import { TOOLS, CATS } from './tools.js';
import { icon } from './icons.js';
import { $, h, store, toast, sheet, recents, fmtBytes, timeAgo, download, shareFile, btn, iconBtn, seg, check, LIBS, errMsg } from './lib.js';

const home = $('#home'), view = $('#tool'), body = $('#tool-body'), sections = $('#sections'), q = $('#q');
let current = null, cleanup = null, homeScroll = 0, openToken = 0, cameFromHome = false;

/* ---------- Static icons ---------- */
$('#btn-recent').innerHTML = icon('clock');
$('#btn-settings').innerHTML = icon('tune');
$('.search-ic').innerHTML = icon('search');
$('#q-clear').innerHTML = icon('close');
$('#tool-back').innerHTML = icon('back');
$('#tool-pin').innerHTML = icon('star');

/* ---------- Home ---------- */
const card = (t, mini) => `<a class="card ripple${mini ? ' mini' : ''}" href="#${t.id}" style="--c:${t.color}" data-id="${t.id}">
  <span class="ic">${icon(t.icon)}</span><span class="tx"><b>${t.name}</b>${mini ? '' : `<small>${t.sub}</small>`}</span></a>`;

function quickTools() {
  const pins = store.get('pins', []), use = store.get('usage', {});
  const pinned = pins.map((id) => TOOLS.find((t) => t.id === id)).filter(Boolean);
  const used = TOOLS.filter((t) => !pins.includes(t.id) && use[t.id]).sort((a, b) => use[b.id] - use[a.id]);
  return [...pinned, ...used].slice(0, 4);
}

function renderHome() {
  const query = q.value.trim().toLowerCase();
  $('#q-clear').hidden = !query;
  const qt = quickTools();
  $('#quick-wrap').hidden = !!query || !qt.length;
  $('#quick').innerHTML = qt.map((t) => card(t, true)).join('');
  if (query) {
    const words = query.split(/\s+/);
    const hits = TOOLS.filter((t) => {
      const hay = `${t.name} ${t.sub} ${t.kw} ${CATS.find((c) => c.id === t.cat).name}`.toLowerCase();
      return words.every((w) => hay.includes(w));
    });
    sections.innerHTML = hits.length
      ? `<h2 class="sec-title">${hits.length} result${hits.length > 1 ? 's' : ''}</h2><div class="grid">${hits.map((t) => card(t)).join('')}</div>`
      : `<div class="empty">No tool matches “${query.replace(/[<>&"]/g, '')}”. Try pdf, photo, scan or qr.</div>`;
    return;
  }
  sections.innerHTML = CATS.map((c) => `<section style="--c:${c.color}">
    <h2 class="sec-title"><span class="dot"></span>${c.name}</h2>
    <div class="grid">${TOOLS.filter((t) => t.cat === c.id).map((t) => card(t)).join('')}</div></section>`).join('');
}

q.value = sessionStorage.getItem('tb.q') || '';
q.addEventListener('input', () => { sessionStorage.setItem('tb.q', q.value); renderHome(); });
q.addEventListener('keydown', (e) => {
  if (e.key === 'Enter') { const first = sections.querySelector('.card'); if (first) location.hash = first.getAttribute('href'); }
});
$('#q-clear').onclick = () => { q.value = ''; sessionStorage.removeItem('tb.q'); renderHome(); q.focus(); };
home.addEventListener('click', (e) => { if (e.target.closest('.card')) cameFromHome = true; });

// Material-style ripple
document.addEventListener('pointerdown', (e) => {
  const el = e.target.closest('.ripple,.btn');
  if (!el) return;
  const r = el.getBoundingClientRect(), s = Math.max(r.width, r.height) * 2;
  const ink = h('span', { class: 'ripple-ink', style: { width: s + 'px', height: s + 'px', left: e.clientX - r.left - s / 2 + 'px', top: e.clientY - r.top - s / 2 + 'px' } });
  el.append(ink); setTimeout(() => ink.remove(), 520);
});

/* ---------- Routing ---------- */
function route() {
  const id = location.hash.slice(1);
  const t = TOOLS.find((x) => x.id === id);
  t ? openTool(t) : closeTool();
}
window.addEventListener('hashchange', route);

async function openTool(t) {
  if (current?.id === t.id) return;
  if (current) unmount(); else homeScroll = scrollY;
  current = t;
  const token = ++openToken;
  home.hidden = true; view.hidden = false;
  view.style.setProperty('--c', t.color);
  $('#tool-title').textContent = t.name;
  $('#tool-ic').innerHTML = icon(t.icon);
  syncPin();
  document.title = t.name + ' · Toolbox';
  body.replaceChildren(h('div', { class: 'loading' }, h('div', { class: 'spin' })));
  scrollTo(0, 0);
  const use = store.get('usage', {}); use[t.id] = (use[t.id] || 0) + 1; store.set('usage', use);
  try {
    const mod = await import(`./tools/${t.id}.js`);
    if (token !== openToken) return;
    body.replaceChildren();
    cleanup = (await mod.mount(body, ctx(t))) || null;
  } catch (e) {
    if (token !== openToken) return;
    body.replaceChildren(h('div', { class: 'panel' }, h('h3', {}, 'This tool could not open'), h('p', { class: 'hint' }, errMsg(e))));
  }
}
function unmount() {
  try { cleanup?.(); } catch {}
  cleanup = null;
  document.querySelectorAll('dialog.sheet,.busy').forEach((d) => d.remove());
}
function closeTool() {
  if (!current) { renderHome(); return; }
  unmount(); current = null; openToken++;
  body.replaceChildren();
  view.hidden = true; home.hidden = false;
  document.title = 'Toolbox · 10 private tools';
  renderHome();
  requestAnimationFrame(() => scrollTo(0, homeScroll));
}
$('#tool-back').onclick = () => {
  if (cameFromHome && history.length > 1) { cameFromHome = false; history.back(); }
  else location.hash = '';
};
function syncPin() {
  const on = store.get('pins', []).includes(current?.id);
  $('#tool-pin').setAttribute('aria-pressed', on);
  $('#tool-pin').title = on ? 'Unpin from quick access' : 'Pin to quick access';
}
$('#tool-pin').onclick = () => {
  let pins = store.get('pins', []);
  const on = pins.includes(current.id);
  pins = on ? pins.filter((x) => x !== current.id) : [current.id, ...pins].slice(0, 4);
  store.set('pins', pins); syncPin();
  toast(on ? 'Removed from quick access' : 'Pinned to quick access');
};

const ctx = (t) => ({ tool: t, pro: () => store.get('pro', false) });

/* ---------- Recent files ---------- */
const TOOL_BY_ID = Object.fromEntries(TOOLS.map((t) => [t.id, t]));
$('#btn-recent').onclick = () => sheet('Recent files', async (b) => {
  const list = h('ul', { class: 'list' });
  b.append(list);
  async function draw() {
    let items = [];
    try { items = await recents.all(); } catch {}
    list.replaceChildren();
    if (!items.length) { list.append(h('p', { class: 'hint', style: { padding: '24px 0', textAlign: 'center' } }, 'Files you create appear here. They stay on this device.')); return; }
    for (const r of items) {
      const t = TOOL_BY_ID[r.tool] || TOOLS[0];
      const th = h('span', { class: 'thumb', style: { '--c': t.color } });
      if (r.type?.startsWith('image/')) { const u = URL.createObjectURL(r.blob); th.append(h('img', { src: u, alt: '', onload: () => URL.revokeObjectURL(u) })); }
      else th.innerHTML = icon(t.icon);
      list.append(h('li', { class: 'item' }, th,
        h('div', { class: 'meta' }, h('b', {}, r.name), h('small', {}, `${t.name} · ${fmtBytes(r.size)} · ${timeAgo(r.time)}`)),
        iconBtn('download', 'Save again', () => download(r.blob, r.name)),
        navigator.canShare ? iconBtn('share', 'Share', () => shareFile(r.blob, r.name)) : null,
        iconBtn('trash', 'Remove from list', async () => { await recents.del(r.id); draw(); })));
    }
    list.append(h('div', { class: 'row end' }, btn('Clear all', { kind: 'text', cls: 'danger', onclick: async () => { await recents.clear(); draw(); } })));
  }
  draw();
});

/* ---------- Settings ---------- */
function applyTheme(t) {
  if (t === 'system') delete document.documentElement.dataset.theme;
  else document.documentElement.dataset.theme = t;
}
applyTheme(store.get('theme', 'system'));
$('#btn-settings').onclick = () => sheet('Settings', (b) => {
  const estimate = h('p', { class: 'hint' }, 'Checking storage…');
  navigator.storage?.estimate?.().then((e) => { estimate.textContent = `Using ${fmtBytes(e.usage || 0)} on this device (tools, offline files and recent outputs).`; })
    .catch(() => { estimate.textContent = ''; });
  const off = h('p', { class: 'hint' });
  b.append(
    h('div', { class: 'panel' }, h('h3', {}, 'Appearance'),
      seg([['system', 'System'], ['light', 'Light'], ['dark', 'Dark']], store.get('theme', 'system'), (v) => { store.set('theme', v); applyTheme(v); }, 'full')),
    h('div', { class: 'panel' },
      h('div', { class: 'row between' }, h('h3', {}, 'Toolbox Pro'), h('span', { class: 'badge pro' }, 'Preview')),
      h('p', { class: 'hint' }, 'Batch processing (many files at once in Compressor and Converter), unlimited saved signatures and multi-file exports. All 10 tools stay free for single files.'),
      check('Turn on Pro features (preview)', store.get('pro', false), (v) => { store.set('pro', v); toast(v ? 'Pro preview on' : 'Pro preview off'); })),
    h('div', { class: 'panel' }, h('h3', {}, 'Offline'),
      h('p', { class: 'hint' }, 'Tools download their engines the first time you use them and then work without internet. Download them all now to be ready offline.'),
      btn('Download all tools for offline', { icon: 'download', onclick: async (e) => {
        const bt = e.currentTarget; bt.disabled = true; off.textContent = 'Downloading…';
        try {
          const urls = Object.values(LIBS).map((l) => l[0]).concat([LIBS.pdfjs[0].replace('pdf.min.js', 'pdf.worker.min.js')]);
          let done = 0;
          await Promise.all(urls.map((u) => fetch(u, { mode: 'cors' }).then(() => { off.textContent = `Downloaded ${++done} of ${urls.length}`; })));
          off.textContent = 'Ready. The PDF, image, QR and converter tools now work offline. OCR languages and the AI cut-out model download on first use.';
        } catch (err) { off.textContent = 'Could not finish — check your connection. ' + errMsg(err); }
        bt.disabled = false;
      } }), off),
    h('div', { class: 'panel' }, h('h3', {}, 'Privacy & storage'),
      h('p', { class: 'hint' }, 'Every file is processed in your browser. Nothing is uploaded. Your originals are never changed — results are saved as new files.'),
      estimate,
      h('div', { class: 'row' },
        btn('Clear recent files', { kind: 'outline', onclick: async () => { await recents.clear(); toast('Recent files cleared'); } }),
        btn('Delete saved signatures', { kind: 'outline', onclick: () => { store.set('sigs', []); toast('Signatures deleted'); } }))),
  );
});

/* ---------- Start ---------- */
renderHome();
route();
recents.trim().catch(() => {});        // purge stale outputs on startup
if ('serviceWorker' in navigator && location.protocol === 'https:' || location.hostname === 'localhost') {
  navigator.serviceWorker?.register('sw.js').catch(() => {});
}
// Warm up tool modules when idle so opening a tool is instant.
(window.requestIdleCallback || ((f) => setTimeout(f, 1200)))(() => TOOLS.forEach((t) => import(`./tools/${t.id}.js`).catch(() => {})));
