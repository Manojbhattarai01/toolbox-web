// #10 Voice-to-Note: record / pause / stop with live transcription, editable notes saved on this device,
// optional audio clip. Uses on-device speech recognition where the browser offers it.
import { h, btn, iconBtn, field, select, check, copyText, outputBar, saveOutput, toast, errMsg, store, timeAgo, stamp, sheet } from '../lib.js';
import { icon } from '../icons.js';

const LANGS = [['en-US', 'English (US)'], ['en-GB', 'English (UK)'], ['en-IN', 'English (India)'], ['ar-AE', 'Arabic (UAE)'], ['hi-IN', 'Hindi'], ['ne-NP', 'Nepali'],
  ['ur-PK', 'Urdu'], ['tl-PH', 'Filipino'], ['fr-FR', 'French'], ['es-ES', 'Spanish'], ['de-DE', 'German'], ['zh-CN', 'Chinese'], ['ru-RU', 'Russian']];

export function mount(root) {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  let lang = store.get('vLang', navigator.language && LANGS.some(([v]) => v === navigator.language) ? navigator.language : 'en-US');
  let keepAudio = store.get('vAudio', false), local = false;
  let notes = store.get('notes', []);
  let note = null, rec = null, state = 'idle', elapsed = 0, t0 = 0, timerT = 0, media = null, chunks = [], micStream = null, audioBlob = null, actx = null, raf = 0;

  const timer = h('div', { class: 'timer', 'aria-live': 'off' }, '0:00');
  const interim = h('div', { class: 'interim', 'aria-live': 'polite' });
  const wave = h('div', { class: 'wave', 'aria-hidden': 'true' }, [...Array(18)].map(() => h('i')));
  const main = h('button', { class: 'rec-btn', 'aria-label': 'Start recording', html: icon('mic'), onclick: () => (state === 'idle' ? start() : state === 'paused' ? resume() : pause()) });
  const stopBtn = btn('Stop', { icon: 'stop', kind: 'tonal', onclick: stop, disabled: true });
  const engine = h('span', { class: 'badge' }, SR ? 'Speech ready' : 'Typing only');
  const text = h('textarea', { class: 'big', placeholder: SR ? 'Tap the mic and start speaking. Your words appear here — edit anything.' : 'Speech-to-text isn’t available in this browser (try Chrome, Edge or Safari). You can still record audio and type your note.', 'aria-label': 'Note text' });
  text.addEventListener('input', () => persist());
  const audioRow = h('div', { class: 'row', hidden: true });
  const listEl = h('ul', { class: 'list' });
  const notesPanel = h('div', { class: 'panel' });
  const offlineRow = h('div', { class: 'row', hidden: true });

  root.append(
    h('div', { class: 'panel' },
      h('div', { class: 'row between' }, field('Language', select(LANGS, lang, (v) => { lang = v; store.set('vLang', v); checkLocal(); })), engine),
      offlineRow,
      h('div', { class: 'rec' }, timer, main, wave, h('div', { class: 'row' }, stopBtn), interim),
      check('Also keep an audio recording', keepAudio, (v) => { keepAudio = v; store.set('vAudio', v); })),
    h('div', { class: 'panel' },
      h('div', { class: 'row between' }, h('h3', {}, 'Note'), btn('New note', { icon: 'plus', kind: 'text', onclick: () => { if (state !== 'idle') stop(); newNote(); } })),
      text,
      h('div', { class: 'row' },
        btn('Copy', { icon: 'copy', kind: 'filled', onclick: () => (text.value.trim() ? copyText(text.value) : toast('Nothing to copy yet')) }),
        navigator.share ? btn('Share', { icon: 'share', kind: 'tonal', onclick: () => text.value.trim() && navigator.share({ text: text.value }).catch(() => {}) }) : null,
        btn('Save .txt', { icon: 'download', kind: 'outline', onclick: () => text.value.trim() ? saveOutput(new Blob([text.value], { type: 'text/plain' }), `Note ${stamp()}.txt`, 'voice') : toast('Nothing to save yet') })),
      audioRow),
    notesPanel);
  drawNotes();
  checkLocal();

  async function checkLocal() {
    local = false; offlineRow.hidden = true;
    if (!SR?.available) { engine.textContent = SR ? 'Uses browser speech' : 'Typing only'; return; }
    try {
      const st = await SR.available({ langs: [lang], processLocally: true });
      if (st === 'available') { local = true; engine.textContent = 'On-device · offline'; }
      else if (st === 'downloadable' || st === 'downloading') {
        engine.textContent = 'Uses browser speech';
        offlineRow.hidden = false;
        offlineRow.replaceChildren(h('span', { class: 'hint grow' }, 'Download this language to transcribe fully offline.'),
          btn('Download', { icon: 'download', kind: 'outline', onclick: async () => {
            try { const ok = await SR.install({ langs: [lang], processLocally: true }); toast(ok ? 'Offline speech ready' : 'Could not download'); checkLocal(); } catch (e) { toast(errMsg(e)); }
          } }));
      } else engine.textContent = 'Uses browser speech';
    } catch { engine.textContent = 'Uses browser speech'; }
  }

  function newNote() { note = null; text.value = ''; audioBlob = null; audioRow.hidden = true; interim.textContent = ''; elapsed = 0; timer.textContent = '0:00'; }
  function persist() {
    const t = text.value;
    if (!t.trim() && !note) return;
    if (!note) { note = { id: Date.now(), time: Date.now() }; notes.unshift(note); }
    note.text = t; note.time = Date.now();
    notes = notes.filter((n) => n.text?.trim() || n === note).slice(0, 100);
    store.set('notes', notes); drawNotes();
  }
  function drawNotes() {
    notesPanel.hidden = !notes.length;
    notesPanel.replaceChildren(h('h3', {}, 'Saved notes'), h('p', { class: 'hint' }, 'Kept on this device only.'),
      h('ul', { class: 'list' }, notes.map((n) => h('li', { class: 'item', role: 'button', tabindex: 0, style: { cursor: 'pointer' }, onclick: () => open(n) },
        h('span', { class: 'thumb', html: icon('mic') }),
        h('div', { class: 'meta' }, h('b', {}, (n.text || '').split('\n')[0].slice(0, 80) || 'Empty note'), h('small', {}, `${timeAgo(n.time)} · ${(n.text || '').trim().split(/\s+/).filter(Boolean).length} words`)),
        iconBtn('trash', 'Delete note', (e) => {
          e.stopPropagation();
          const s = sheet('Delete this note?', (b) => b.append(h('p', { class: 'hint' }, 'This can’t be undone.')),
            h('div', { class: 'row' }, btn('Cancel', { kind: 'text', onclick: () => s.close() }), btn('Delete', { kind: 'filled', onclick: () => {
              notes = notes.filter((x) => x !== n); store.set('notes', notes); if (note === n) newNote(); drawNotes(); s.close();
            } })));
        })))));
  }
  function open(n) { if (state !== 'idle') stop(); note = n; text.value = n.text || ''; audioRow.hidden = true; scrollTo({ top: 0, behavior: 'smooth' }); }

  function tick() { const s = Math.floor((elapsed + (state === 'rec' ? Date.now() - t0 : 0)) / 1000); timer.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; }
  function setUi() {
    main.classList.toggle('on', state === 'rec');
    main.innerHTML = icon(state === 'rec' ? 'pause' : 'mic');
    main.setAttribute('aria-label', state === 'rec' ? 'Pause' : state === 'paused' ? 'Resume recording' : 'Start recording');
    stopBtn.disabled = state === 'idle';
  }

  function makeRec() {
    const r = new SR();
    r.lang = lang; r.continuous = true; r.interimResults = true;
    if (local) { try { r.processLocally = true; } catch {} }
    r.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const res = e.results[i], t = res[0].transcript;
        if (res.isFinal) {
          const v = text.value, sep = !v || /\s$/.test(v) ? '' : ' ';
          let add = t.trim(); if (!v.trim() || /[.!?]\s*$/.test(v)) add = add.charAt(0).toUpperCase() + add.slice(1);
          text.value = v + sep + add; text.scrollTop = text.scrollHeight; persist();
        } else live += t;
      }
      interim.textContent = live;
    };
    r.onerror = (e) => {
      if (e.error === 'no-speech' || e.error === 'aborted') return;
      if (e.error === 'not-allowed' || e.error === 'service-not-allowed') { toast('Microphone permission is blocked — allow it in site settings.', 4500); hardStop(); }
      else if (e.error === 'network') { toast('Speech service unreachable. Connect, or download the language for offline use.', 4500); hardStop(); }
      else if (e.error === 'language-not-supported') { toast('This language isn’t supported here — pick another.', 4000); hardStop(); }
    };
    r.onend = () => { if (state === 'rec' && rec === r) setTimeout(() => { if (state === 'rec' && rec === r) try { r.start(); } catch {} }, 150); };
    return r;
  }
  async function start() {
    if (!SR && !keepAudio) { toast('Speech-to-text isn’t supported in this browser. Turn on “keep an audio recording” or type your note.', 5000); return; }
    if (!note && text.value.trim()) persist();
    state = 'rec'; t0 = Date.now(); elapsed = 0; setUi();
    timerT = setInterval(tick, 250);
    if (SR) { rec = makeRec(); try { rec.start(); } catch (e) { toast(errMsg(e)); } }
    if (keepAudio || !SR) await startAudio();
  }
  async function startAudio() {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true });
      chunks = [];
      media = new MediaRecorder(micStream);
      media.ondataavailable = (e) => e.data.size && chunks.push(e.data);
      media.onstop = () => {
        audioBlob = new Blob(chunks, { type: media.mimeType || 'audio/webm' });
        const ext = /mp4|m4a|aac/.test(audioBlob.type) ? 'm4a' : 'webm';
        const url = URL.createObjectURL(audioBlob);
        audioRow.hidden = false;
        audioRow.replaceChildren(h('audio', { controls: true, src: url, style: { width: '100%' } }),
          outputBar(audioBlob, `Voice note ${stamp()}.${ext}`, 'voice'));
      };
      media.start(1000);
      actx = new (window.AudioContext || window.webkitAudioContext)();
      const an = actx.createAnalyser(); an.fftSize = 64; actx.createMediaStreamSource(micStream).connect(an);
      const buf = new Uint8Array(an.frequencyBinCount), bars = [...wave.children];
      const loop = () => { an.getByteFrequencyData(buf); bars.forEach((b, i) => { b.style.height = (4 + (state === 'rec' ? buf[i + 1] / 255 * 24 : 0)) + 'px'; }); raf = requestAnimationFrame(loop); };
      loop();
    } catch (e) { toast(e?.name === 'NotAllowedError' ? 'Microphone permission is blocked.' : errMsg(e)); }
  }
  function pause() {
    state = 'paused'; elapsed += Date.now() - t0; setUi(); interim.textContent = '';
    try { rec?.stop(); } catch {}
    if (media?.state === 'recording') media.pause();
  }
  function resume() {
    state = 'rec'; t0 = Date.now(); setUi();
    if (SR) { rec = makeRec(); try { rec.start(); } catch {} }
    if (media?.state === 'paused') media.resume();
  }
  function hardStop() { if (state !== 'idle') stop(); }
  function stop() {
    if (state === 'rec') elapsed += Date.now() - t0;
    state = 'idle'; setUi(); clearInterval(timerT); tick(); interim.textContent = '';
    const r = rec; rec = null; try { r?.stop(); } catch {}
    if (media && media.state !== 'inactive') media.stop();
    micStream?.getTracks().forEach((t) => t.stop()); micStream = null; media = null;
    cancelAnimationFrame(raf); actx?.close().catch(() => {}); actx = null;
    [...wave.children].forEach((b) => (b.style.height = '4px'));
    persist();
  }
  return () => { if (state !== 'idle') stop(); };
}
