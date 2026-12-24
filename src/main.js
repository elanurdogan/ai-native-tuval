import { GridStack } from 'gridstack';
import 'gridstack/dist/gridstack.min.css';
import './style.css';

import { interpret, LlmError, DEFAULT_MODELS } from './llm.js';
import { localInterpret } from './localParser.js';
import { validateWidget } from './schema.js';
import { renderWidgetBody, h } from './widgets.js';
import * as store from './storage.js';

// Gemini 3.5 Flash-Lite standart katman fiyatları (USD / 1M token, ai.google.dev/gemini-api/docs/pricing) — maliyet tahmini için.
const PRICE = { input: 0.30, output: 2.50 };

const $ = (sel) => document.querySelector(sel);
const state = { user: null, settings: null, canvas: { widgets: [] }, grid: null, cleanups: new Map(), busy: false, pending: null };

// ---------- Genel hata yakalama (Z9): sayfa çökmez, kullanıcı mesaj görür ----------
window.addEventListener('error', (e) => toast(`Beklenmeyen hata: ${e.message}`, 'error'));
window.addEventListener('unhandledrejection', (e) => toast(`Beklenmeyen hata: ${e.reason?.message || e.reason}`, 'error'));

function toast(message, kind = 'info', action) {
  const el = h('div', { class: `toast ${kind}`, role: kind === 'error' ? 'alert' : 'status', 'data-testid': `toast-${kind}` }, h('span', { text: message }));
  if (action) el.append(h('button', { class: 'ghost small', text: action.label, onclick: () => { el.remove(); action.run(); } }));
  el.append(h('button', { class: 'toast-x', 'aria-label': 'Kapat', text: '×', onclick: () => el.remove() }));
  $('#toasts').append(el);
  setTimeout(() => el.remove(), kind === 'error' ? 12000 : 5000);
}

const uid = () => `w${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// ---------- Görünümler ----------
function showLogin() {
  $('#app-view').hidden = true;
  $('#login-view').hidden = false;
  $('#login-user').focus();
}

function showApp() {
  state.settings = store.loadSettings(state.user);
  state.canvas = store.loadCanvas(state.user);
  $('#login-view').hidden = true;
  $('#app-view').hidden = false;
  $('#who').textContent = `@${state.user}`;
  updateModeBadge();
  initGrid();
  $('#cmd-input').focus();
  if (state.settings.mode === 'llm' && !state.settings.apiKey) {
    toast('LLM için API anahtarını Ayarlar\'dan gir ya da "Yerel mod"u seç.', 'info', { label: 'Ayarlar', run: openSettings });
  }
}

function updateModeBadge() {
  const s = state.settings;
  const b = $('#mode-badge');
  if (s.mode === 'local') { b.textContent = 'Yerel mod'; b.className = 'badge warn'; }
  else { b.textContent = `${s.provider === 'openrouter' ? 'OpenRouter' : 'Gemini'} · ${s.model || DEFAULT_MODELS[s.provider]}`; b.className = s.apiKey ? 'badge ok' : 'badge warn'; }
}

// ---------- Tuval (Z2, Z5, Z7) ----------
function initGrid() {
  if (state.grid) { state.grid.destroy(false); state.grid = null; }
  for (const c of state.cleanups.values()) c();
  state.cleanups.clear();
  $('#grid').replaceChildren();
  $('#grid').className = 'grid-stack';
  state.grid = GridStack.init({
    column: 12, cellHeight: 90, margin: 8, float: true, animate: true,
    resizable: { handles: 'se,e,s,w' },
    draggable: { handle: '.wh-title', cancel: 'button,input,a' },
  }, '#grid');
  state.grid.batchUpdate();
  for (const w of state.canvas.widgets) mountBox(w);
  state.grid.batchUpdate(false);
  state.grid.on('change', (_e, nodes) => {
    for (const n of nodes || []) {
      const w = state.canvas.widgets.find((x) => x.id === n.id);
      if (w) Object.assign(w, { x: n.x, y: n.y, w: n.w, h: n.h });
    }
    persist();
  });
  refreshEmpty();
}

function persist() {
  store.saveCanvas(state.user, state.canvas);
  refreshEmpty();
}

function refreshEmpty() {
  $('#empty-hint').hidden = state.canvas.widgets.length > 0;
}

function boxHeader(w) {
  const title = h('div', { class: 'wh-title', title: 'Taşımak için sürükle', text: w.def.title });
  const improve = h('button', {
    class: 'icon-btn small', title: 'İyileştir', 'aria-label': `${w.def.title} kutusunu iyileştir`, 'data-testid': 'box-improve', text: '✨',
    onclick: () => { const i = $('#cmd-input'); i.value = `"${w.def.title}" kutusunu `; i.focus(); },
  });
  const del = h('button', { class: 'icon-btn small', title: 'Sil', 'aria-label': `${w.def.title} kutusunu sil`, 'data-testid': 'box-delete', text: '🗑️' });
  del.addEventListener('click', () => {
    if (del.dataset.armed) { removeBox(w.id); toast(`"${w.def.title}" silindi.`); return; }
    del.dataset.armed = '1'; del.textContent = 'Sil?'; del.classList.add('danger');
    setTimeout(() => { if (del.isConnected) { delete del.dataset.armed; del.textContent = '🗑️'; del.classList.remove('danger'); } }, 3000);
  });
  return h('div', { class: 'wh' }, title, h('div', { class: 'wh-actions' }, improve, del));
}

function fillBox(el, w) {
  const content = el.querySelector('.grid-stack-item-content');
  state.cleanups.get(w.id)?.();
  const body = h('div', { class: `wb wb-${w.def.type}` });
  content.replaceChildren(boxHeader(w), body);
  const cleanup = renderWidgetBody(w.def, body, {
    onChange: (def) => { w.def = def; persist(); fillBox(el, w); },
  });
  state.cleanups.set(w.id, cleanup);
}

function mountBox(w) {
  const el = h('div', { class: 'grid-stack-item', 'gs-id': w.id, 'data-testid': 'box', 'data-type': w.def.type },
    h('div', { class: 'grid-stack-item-content' }));
  $('#grid').append(el);
  const opts = { id: w.id, w: w.w ?? w.def.w, h: w.h ?? w.def.h };
  if (Number.isInteger(w.x) && Number.isInteger(w.y)) Object.assign(opts, { x: w.x, y: w.y });
  else opts.autoPosition = true;
  state.grid.makeWidget(el, opts);
  const n = el.gridstackNode;
  Object.assign(w, { x: n.x, y: n.y, w: n.w, h: n.h });
  fillBox(el, w);
  return el;
}

const boxEl = (id) => $('#grid').querySelector(`.grid-stack-item[gs-id="${CSS.escape(id)}"]`);

function addBox(def) {
  const w = { id: uid(), def, w: def.w, h: def.h };
  state.canvas.widgets.push(w);
  const el = mountBox(w);
  persist();
  el.classList.add('flash');
  el.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  setTimeout(() => el.classList.remove('flash'), 1200);
}

function updateBox(id, def) {
  const w = state.canvas.widgets.find((x) => x.id === id);
  const el = boxEl(id);
  if (!w || !el) return toast('Güncellenecek kutu bulunamadı.', 'error');
  w.def = def;
  if (def.w !== w.w || def.h !== w.h) state.grid.update(el, { w: def.w, h: def.h });
  const n = el.gridstackNode;
  Object.assign(w, { x: n.x, y: n.y, w: n.w, h: n.h });
  el.dataset.type = def.type;
  fillBox(el, w);
  persist();
  el.classList.add('flash');
  setTimeout(() => el.classList.remove('flash'), 1200);
}

function removeBox(id) {
  state.cleanups.get(id)?.();
  state.cleanups.delete(id);
  const el = boxEl(id);
  if (el) state.grid.removeWidget(el, true, false);
  state.canvas.widgets = state.canvas.widgets.filter((x) => x.id !== id);
  persist();
}

// ---------- Niyet → kutu (Z3) ----------
async function handleRequest(text, forceLocal = false) {
  text = text.trim();
  if (!text || state.busy) return;
  setBusy(true);
  const visible = state.canvas.widgets.map((w) => ({ id: w.id, def: w.def }));
  try {
    let result;
    if (forceLocal || state.settings.mode === 'local') {
      result = { ...localInterpret(text, visible), provider: 'local' };
      setStatus('Yerel mod (kural tabanlı) · maliyet $0');
    } else {
      setStatus('Model düşünüyor…');
      result = await interpret(text, visible, state.settings);
      const cost = result.usage ? (result.usage.input * PRICE.input + result.usage.output * PRICE.output) / 1e6 : null;
      setStatus(`${result.model} · ${result.ms} ms${result.usage ? ` · ${result.usage.input}+${result.usage.output} token · ~$${cost.toFixed(5)} (ücretsiz katmanda $0)` : ''}`);
    }
    if (result.action === 'none') { toast(result.message, 'info'); return; }
    openPreview(result, text);
  } catch (err) {
    const msg = err instanceof LlmError ? err.message : `Beklenmeyen hata: ${err.message}`;
    if (err?.detail) console.warn('[tuval] ayrıntı:', err.detail);
    setStatus('');
    toast(msg, 'error', { label: 'Yerel modla dene', run: () => handleRequest(text, true) });
  } finally {
    setBusy(false);
  }
}

function setBusy(b) {
  state.busy = b;
  $('#cmd-send').disabled = b;
  $('#cmd-send').textContent = b ? '…' : 'Oluştur';
  document.body.classList.toggle('busy', b);
}
function setStatus(t) { $('#status').textContent = t; }

// ---------- Önizleme + "Saklayayım mı?" (Z4, Z6) ----------
function openPreview(result, requestText) {
  state.pending = result;
  const stage = $('#preview-stage');
  for (const c of stage._cleanups || []) c();
  stage.replaceChildren();
  stage._cleanups = [];
  let q = 'Saklayayım mı?';
  let msg = result.message || `“${requestText}” için şu kutuyu hazırladım:`;

  const card = (def, label) => {
    const body = h('div', { class: `wb wb-${def.type}` });
    const box = h('div', { class: 'preview-box', style: `--pw:${def.w};--ph:${def.h}` },
      h('div', { class: 'wh' }, h('div', { class: 'wh-title', text: def.title })), body);
    stage._cleanups.push(renderWidgetBody(def, body, { readOnly: true }));
    return label ? h('div', { class: 'preview-col' }, h('div', { class: 'tiny muted', text: label }), box) : box;
  };

  if (result.action === 'create') {
    stage.append(card(result.widget));
  } else if (result.action === 'update') {
    const old = state.canvas.widgets.find((w) => w.id === result.targetId);
    stage.append(h('div', { class: 'preview-diff' }, card(old.def, 'Şu an'), h('div', { class: 'arrow', text: '→' }), card(result.widget, 'Yeni hâli')));
    q = 'Bu değişikliği saklayayım mı?';
  } else if (result.action === 'delete') {
    const old = state.canvas.widgets.find((w) => w.id === result.targetId);
    stage.append(card(old.def));
    q = 'Bu kutuyu sileyim mi?';
    msg = result.message || 'Silinecek kutu:';
  }
  $('#preview-q').textContent = q;
  $('#preview-msg').textContent = msg;
  $('#preview-yes').textContent = result.action === 'delete' ? 'Evet, sil' : 'Evet, sakla';
  $('#preview').hidden = false;
  $('#preview-yes').focus();
}

function closePreview() {
  const stage = $('#preview-stage');
  for (const c of stage._cleanups || []) c();
  stage._cleanups = [];
  stage.replaceChildren();
  $('#preview').hidden = true;
  state.pending = null;
  $('#cmd-input').focus();
}

function acceptPreview() {
  const r = state.pending;
  if (!r) return;
  // Son bir savunma: saklamadan önce yeniden doğrula.
  if (r.widget) {
    const v = validateWidget(r.widget);
    if (!v.ok) { toast(`Kutu geçersiz: ${v.errors.join(' ')}`, 'error'); return closePreview(); }
    // İlerleme çubuğu istendi ama başlangıç verilmediyse: başlangıç = saklama anı
    if (r.widget.type === 'countdown' && r.widget.progress && !r.widget.start) {
      const d = new Date();
      const p = (n) => String(n).padStart(2, '0');
      r.widget.start = `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}T${p(d.getHours())}:${p(d.getMinutes())}`;
    }
  }
  if (r.action === 'create') { addBox(r.widget); toast(`“${r.widget.title}” tuvale sabitlendi 📌`); }
  else if (r.action === 'update') { updateBox(r.targetId, r.widget); toast(`“${r.widget.title}” güncellendi ✨`); }
  else if (r.action === 'delete') {
    const t = state.canvas.widgets.find((w) => w.id === r.targetId)?.def.title;
    removeBox(r.targetId); toast(`“${t}” silindi.`);
  }
  $('#cmd-input').value = '';
  closePreview();
}

function rejectPreview() {
  if (!state.pending) return;
  toast(state.pending.action === 'create' ? 'Tamam, saklamadım. Kutu kayboldu.' : 'Tamam, değişiklik yapmadım.');
  closePreview();
}

// ---------- Ayarlar ----------
function openSettings() {
  const f = $('#settings-form');
  const s = state.settings;
  f.mode.value = s.mode;
  f.provider.value = s.provider;
  f.apiKey.value = s.apiKey;
  f.model.value = s.model;
  f.model.placeholder = DEFAULT_MODELS[s.provider];
  $('#settings').hidden = false;
}

// ---------- Sesli giriş (Web Speech API, artı değer) ----------
function initMic() {
  const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
  const btn = $('#btn-mic');
  if (!SR) { btn.disabled = true; btn.title = 'Bu tarayıcı sesli girişi desteklemiyor'; return; }
  let rec = null;
  btn.addEventListener('click', () => {
    if (rec) { rec.stop(); return; }
    rec = new SR();
    rec.lang = 'tr-TR';
    rec.interimResults = true;
    btn.classList.add('recording');
    rec.onresult = (e) => {
      const text = [...e.results].map((r) => r[0].transcript).join('');
      $('#cmd-input').value = text;
      if (e.results[e.results.length - 1].isFinal) { rec.stop(); handleRequest(text); }
    };
    rec.onerror = (e) => toast(`Ses tanıma hatası: ${e.error}`, 'error');
    rec.onend = () => { btn.classList.remove('recording'); rec = null; };
    rec.start();
  });
}

// ---------- Olaylar ----------
function bind() {
  $('#login-form').addEventListener('submit', async (e) => {
    e.preventDefault();
    const r = await store.login($('#login-user').value, $('#login-pass').value);
    const err = $('#login-error');
    if (!r.ok) { err.textContent = r.error; err.hidden = false; return; }
    err.hidden = true;
    state.user = r.username;
    $('#login-pass').value = '';
    showApp();
    if (r.created) toast(`Hoş geldin @${r.username}! Tuvalin boş; ilk kutunu oluştur.`);
  });
  $('#btn-logout').addEventListener('click', () => {
    store.logout();
    // destroy(false): #grid elemanı DOM'da kalmalı (yeniden girişte tekrar kullanılır)
    if (state.grid) { state.grid.destroy(false); state.grid = null; }
    for (const c of state.cleanups.values()) c();
    state.cleanups.clear();
    $('#grid').replaceChildren();
    $('#grid').className = 'grid-stack';
    state.canvas = { widgets: [] };
    state.user = null;
    showLogin();
  });
  $('#cmd-form').addEventListener('submit', (e) => { e.preventDefault(); handleRequest($('#cmd-input').value); });
  document.querySelectorAll('.chip').forEach((c) => c.addEventListener('click', () => { $('#cmd-input').value = c.dataset.example; handleRequest(c.dataset.example); }));
  $('#preview-yes').addEventListener('click', acceptPreview);
  $('#preview-no').addEventListener('click', rejectPreview);
  document.addEventListener('keydown', (e) => {
    if (!$('#preview').hidden && e.key === 'Escape') rejectPreview();
    if (!$('#settings').hidden && e.key === 'Escape') $('#settings').hidden = true;
  });
  $('#btn-settings').addEventListener('click', openSettings);
  $('#settings-close').addEventListener('click', () => { $('#settings').hidden = true; });
  $('#settings-form').provider.addEventListener('change', (e) => { $('#settings-form').model.placeholder = DEFAULT_MODELS[e.target.value]; });
  $('#settings-clear').addEventListener('click', () => {
    state.settings.apiKey = '';
    store.saveSettings(state.user, state.settings);
    $('#settings-form').apiKey.value = '';
    updateModeBadge();
    toast('API anahtarı bu tarayıcıdan silindi.');
  });
  $('#settings-form').addEventListener('submit', (e) => {
    e.preventDefault();
    const f = e.target;
    state.settings = { mode: f.mode.value || 'llm', provider: f.provider.value, apiKey: f.apiKey.value.trim(), model: f.model.value.trim() };
    store.saveSettings(state.user, state.settings);
    updateModeBadge();
    $('#settings').hidden = true;
    toast('Ayarlar kaydedildi.');
  });
  initMic();
}

bind();
state.user = store.currentUser();
if (state.user) showApp(); else showLogin();
