/* ============================================================
   МОРЯЧОК · main.js — вся логика приложения
   Вкладки, файлы, поиск и замена, сессия, темы, меню, drag&drop.
   ============================================================ */
(function () {
'use strict';

const VERSION = '1.3.0';

/* ============================================================
   0. Neutralino или демо-режим (открыли index.html в браузере)
   ============================================================ */
const NATIVE = typeof window.Neutralino !== 'undefined' &&
               (typeof window.NL_TOKEN !== 'undefined' ||
                new URLSearchParams(location.search).has('NL_TOKEN'));

function makeDemoNL() {
  const FSKEY = 'moryachok.demoFs';
  let fs = {};
  try { fs = JSON.parse(localStorage.getItem(FSKEY) || '{}'); } catch (e) { fs = {}; }
  const persist = () => { try { localStorage.setItem(FSKEY, JSON.stringify(fs)); } catch (e) {} };
  /* значение в fs — строка (UTF-8) или { bytes: [...] } */
  const bytes = p => {
    if (!(p in fs)) throw new Error('Файл не найден: ' + p);
    return typeof fs[p] === 'string' ? new TextEncoder().encode(fs[p]) : Uint8Array.from(fs[p].bytes);
  };

  const NL = {
    __demo: true,
    __fs: fs,
    filesystem: {
      readBinaryFile: async p => bytes(p).slice().buffer,
      writeFile: async (p, c) => { fs[p] = String(c); persist(); },
      writeBinaryFile: async (p, b) => { fs[p] = { bytes: Array.from(new Uint8Array(b)) }; persist(); }
    },
    storage: {
      setData: async (k, v) => localStorage.setItem('moryachok.' + k, v),
      getData: async k => {
        const v = localStorage.getItem('moryachok.' + k);
        if (v === null) throw new Error('ключ не найден');
        return v;
      }
    },
    os: {
      showOpenDialog: async () => {
        toast('Диалог выбора файла доступен только в приложении', 'err');
        return [];
      },
      showSaveDialog: async (t, o) =>
        window.__demoSavePath !== undefined
          ? window.__demoSavePath
          : window.prompt('(демо-режим) Куда сохранить?', (o && o.defaultPath) || 'файл.md'),
      open: u => window.open(u, '_blank')
    },
    clipboard: { writeText: async t => navigator.clipboard && navigator.clipboard.writeText(t) },
    window: { setTitle: t => { document.title = t; } },
    events: { on: () => {} },
    app: { exit: async () => { location.reload(); } }
  };
  return NL;
}

const NL = NATIVE ? window.Neutralino : makeDemoNL();
const WINDOWS = NATIVE ? window.NL_OS === 'Windows' : false;

/* ============================================================
   1. Утилиты
   ============================================================ */
const $ = s => document.querySelector(s);
const app = $('#app');
const workspace = $('#workspace');
const emptyState = $('#emptyState');
const tabsBar = $('#tabs');

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html !== undefined) n.innerHTML = html;
  return n;
}

const esc = s => window.MD.esc(String(s));
const basename = p => String(p).split(/[\\/]/).pop() || 'файл.md';
const dirname = p => {
  const j = Math.max(String(p).lastIndexOf('\\'), String(p).lastIndexOf('/'));
  return j === -1 ? '.' : String(p).slice(0, j) || '/';
};
/* на Windows один и тот же файл может прийти с разными слэшами и регистром */
const pathKey = p => WINDOWS ? String(p).replace(/\//g, '\\').toLowerCase() : String(p);

/* склеивает папку файла и относительный путь, не теряя / и \\сервер */
function joinPath(dir, rel) {
  if (/^([a-zA-Z]:|[\\/])/.test(rel)) return rel;
  const sep = dir.includes('\\') ? '\\' : '/';
  const lead = (dir.match(/^[\\/]*/) || [''])[0];
  const parts = dir.slice(lead.length).split(/[\\/]/).filter(Boolean);
  rel.split(/[\\/]/).forEach(p => {
    if (p === '..') parts.pop();
    else if (p && p !== '.') parts.push(p);
  });
  return lead + parts.join(sep);
}

const detectEol = s => s.includes('\r\n') ? '\r\n' : s.includes('\r') ? '\r' : '\n';
const normalizeText = s => String(s == null ? '' : s).replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
const applyEol = (text, eol) => eol === '\n' ? text : text.replace(/\n/g, eol);

/* отложенный запуск; maxWait не даёт откладывать бесконечно при непрерывном наборе */
function debounce(fn, ms, maxWait) {
  let t = null, first = 0, args = null;
  const run = () => { clearTimeout(t); t = null; first = 0; fn(...args); };
  const d = (...a) => {
    args = a;
    const now = Date.now();
    if (!first) first = now;
    clearTimeout(t);
    t = setTimeout(run, maxWait ? Math.max(0, Math.min(ms, first + maxWait - now)) : ms);
  };
  d.cancel = () => { clearTimeout(t); t = null; first = 0; };
  return d;
}

/* не чаще раза за кадр на каждую вкладку */
function perFrame(fn) {
  const pending = new Set();
  return tab => {
    if (pending.has(tab)) return;
    pending.add(tab);
    requestAnimationFrame(() => { pending.delete(tab); if (!tab.closed) fn(tab); });
  };
}

function plural(n, one, few, many) {
  n = Math.abs(n) % 100;
  const n1 = n % 10;
  if (n > 10 && n < 20) return many;
  if (n1 > 1 && n1 < 5) return few;
  if (n1 === 1) return one;
  return many;
}

function abToBase64(buf) {
  const u = new Uint8Array(buf);
  let s = '';
  for (let i = 0; i < u.length; i += 0x8000) s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  return btoa(s);
}

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon'
};
const MD_EXT = /\.(md|markdown|mdown|mkd|txt)$/i;

function toast(msg, type, ms) {
  const t = el('div', 'toast' + (type ? ' ' + type : ''));
  t.textContent = msg;
  const box = $('#toasts');
  while (box.children.length >= 4) box.firstChild.remove();
  box.appendChild(t);
  setTimeout(() => t.remove(), ms || 2600);
}

async function stSet(key, value) {
  try { await NL.storage.setData(key, JSON.stringify(value)); } catch (e) {}
}
async function stGet(key) {
  try { return JSON.parse(await NL.storage.getData(key)); } catch (e) { return null; }
}

/* ============================================================
   2. Кодировки: UTF-8, UTF-16 и старые файлы Windows-1251
   ============================================================ */
let cp1251map = null;

function decodeBytes(buf) {
  const u = new Uint8Array(buf);
  if (u[0] === 0xFF && u[1] === 0xFE) {
    return { raw: '\uFEFF' + new TextDecoder('utf-16le').decode(u.subarray(2)), enc: 'utf-16le' };
  }
  if (u.subarray(0, 8000).includes(0)) throw new Error('binary');
  try {
    return { raw: new TextDecoder('utf-8', { fatal: true, ignoreBOM: true }).decode(u), enc: 'utf-8' };
  } catch (e) {
    return { raw: new TextDecoder('windows-1251').decode(u), enc: 'windows-1251' };
  }
}

function encodeText(text, enc) {
  if (enc === 'utf-16le') {
    const out = new Uint16Array(text.length);
    for (let i = 0; i < text.length; i++) out[i] = text.charCodeAt(i);
    return out.buffer;
  }
  if (enc === 'windows-1251') {
    if (!cp1251map) {
      const all = Uint8Array.from({ length: 256 }, (_, i) => i);
      cp1251map = new Map();
      new TextDecoder('windows-1251').decode(all).split('').forEach((c, i) => cp1251map.set(c, i));
    }
    const out = new Uint8Array(text.length);
    for (let i = 0; i < text.length; i++) {
      const b = cp1251map.get(text[i]);
      if (b === undefined) return null;
      out[i] = b;
    }
    return out.buffer;
  }
  return null;
}

async function readDoc(path) {
  return decodeBytes(await NL.filesystem.readBinaryFile(path));
}

/* ============================================================
   3. Состояние
   ============================================================ */
const state = {
  tabs: [],
  active: null,
  seq: 1,
  zoom: 15,
  split: 50,
  theme: 'day',
  autosave: false,
  recents: [],
  closed: [],
  find: { open: false, replace: false, caseSensitive: false, matches: [], idx: -1 },
  welcomeShown: false,
  win: null,
  rememberPos: false,
  restoring: true
};

const getTab = id => state.tabs.find(t => t.id === id);
const activeTab = () => getTab(state.active);
const value = t => t.el.ta.value;
const isDirty = t => t.missing || value(t) !== t.savedContent;
const isBlank = t => !t.path && value(t) === '';

const WELCOME = [
  '# Здравия желаю, товарищ! Это Морячок',
  '',
  'Этот файл — обычный Markdown: правьте его и сразу',
  'смотрите, как он превращается в красивый текст. Нажмите',
  'кнопку «Сплит» или «Правка» наверху.',
  '',
  '## Чем Морячок вооружён',
  '',
  '- **Вкладки** — целый экипаж файлов, их можно перетаскивать',
  '- **Живой предпросмотр** — Правка / Сплит / Вид',
  '- **Поиск и замена** — Ctrl+F и Ctrl+H',
  '- **Оглавление** — Ctrl+Shift+O, прыжок к нужному разделу',
  '- **Морской словарь** — откройте пустую вкладку, Морячок научит',
  '',
  '## Боевая учёба',
  '',
  '1. Щёлкните по квадратику прямо здесь:',
  '2. Выделите слово в редакторе и нажмите Ctrl+B',
  '3. Или сделайте [ссылку](https://example.com) — Ctrl+K',
  '',
  '- [x] Принять вахту',
  '- [ ] Вести судовой журнал',
  '',
  '### Шпаргалка клавиш',
  '',
  '| Клавиши | Действие |',
  '|---|---|',
  '| Ctrl+S | Записать в журнал |',
  '| Ctrl+T | Новая вкладка |',
  '| Ctrl+Shift+T | Вернуть закрытую |',
  '| Ctrl+колесо | Размер шрифта |',
  '',
  '> Цитата делается знаком `>` —',
  '> семь футов под килем, Markdown прекрасен.',
  '',
  '```js',
  '// код — просто три обратных апострофа',
  'const Балтика = \'штиль\';',
  'console.log(`Полный вперёд, ${Балтика}!`);',
  '```',
  '',
  '---',
  '',
  '*Эта вкладка — не файл на диске: нажмите Ctrl+S, чтобы',
  'сохранить её, или просто закройте. Свистать всех наверх!*',
  ''
].join('\n');

/* ============================================================
   4. Вкладки
   ============================================================ */
function nextName() {
  let n = 1;
  while (state.tabs.some(t => t.name === 'новый-' + n + '.md')) n++;
  return 'новый-' + n + '.md';
}

function newTab(opts) {
  opts = opts || {};
  const raw = opts.content !== undefined ? String(opts.content) : '';
  const content = normalizeText(raw);
  const tab = {
    id: 't' + (state.seq++),
    path: opts.path || null,
    name: opts.name || nextName(),
    savedContent: content,
    viewMode: opts.viewMode || 'preview',
    eol: opts.eol || detectEol(raw),
    bom: opts.bom !== undefined ? !!opts.bom : raw.charCodeAt(0) === 0xFEFF,
    enc: opts.enc || 'utf-8',
    hlLines: null,
    blocks: null,
    writing: false
  };
  buildPane(tab);
  tab.el.ta.value = content;
  tab.el.ta.setSelectionRange(0, 0);
  buildTabButton(tab);
  state.tabs.push(tab);
  if (!opts.background) activateTab(tab.id);
  else updateTabUI(tab);
  return tab;
}

function buildTabButton(tab) {
  const b = el('button', 'tab');
  b.setAttribute('role', 'tab');
  b.innerHTML =
    '<span class="t-dot"></span><span class="t-name"></span>' +
    '<span class="t-close"><svg viewBox="0 0 20 20" width="11" height="11"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></span>';
  b.querySelector('.t-name').textContent = tab.name;
  b.addEventListener('click', e => {
    if (e.target.closest('.t-close')) closeTab(tab.id);
    else activateTab(tab.id);
  });
  b.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
  b.addEventListener('auxclick', e => { if (e.button === 1) closeTab(tab.id); });
  b.addEventListener('contextmenu', e => {
    e.preventDefault();
    openTabMenu(tab, e.clientX, e.clientY);
  });
  dragTab(b, tab);
  tabsBar.appendChild(b);
  tab.tabEl = b;
}

/* перестановка вкладок мышью */
function dragTab(b, tab) {
  b.addEventListener('pointerdown', down => {
    if (down.button !== 0 || down.target.closest('.t-close')) return;
    let moved = false;
    const move = e => {
      if (!moved && Math.abs(e.clientX - down.clientX) < 6) return;
      moved = true;
      b.classList.add('moving');
      const over = state.tabs.find(t => {
        if (t === tab) return false;
        const r = t.tabEl.getBoundingClientRect();
        return e.clientX > r.left && e.clientX < r.right;
      });
      if (!over) return;
      const from = state.tabs.indexOf(tab), to = state.tabs.indexOf(over);
      state.tabs.splice(from, 1);
      state.tabs.splice(to, 0, tab);
      tabsBar.insertBefore(b, from < to ? over.tabEl.nextSibling : over.tabEl);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      b.classList.remove('moving');
      if (moved) saveSession();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  });
}

function activateTab(id) {
  const t = getTab(id);
  if (!t) return;
  state.active = id;
  state.tabs.forEach(x => {
    x.el.pane.classList.toggle('active', x === t);
    x.tabEl.classList.toggle('active', x === t);
  });
  app.classList.add('has-tabs');
  t.tabEl.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  showMode(t);
  NL.window.setTitle(t.name + ' — Морячок');
  saveSession();
  checkDisk(t);
}

/* привести вкладку на экране в соответствие с режимом */
function showMode(t) {
  syncModeButtons(t.viewMode);
  if (t.viewMode !== 'preview') {
    paintHl(t);
    syncEditorMetrics(t);
  }
  renderPreview(t);
  if (t.applyScroll !== undefined && t.viewMode !== 'preview') {
    t.el.ta.scrollTop = t.applyScroll;
    t.el.pre.scrollTop = t.el.ta.scrollTop;
    delete t.applyScroll;
  }
  updateTabUI(t);
  updateStatus(t);
  updateEmpty();
  if (state.find.open) updateFindCount();
  if (t.viewMode !== 'preview') t.el.ta.focus({ preventScroll: true });
}

function updateTabUI(t) {
  t.tabEl.classList.toggle('dirty', isDirty(t));
  t.tabEl.querySelector('.t-name').textContent = t.name;
  t.tabEl.title = t.path || t.name;
}

async function closeTab(id, opts) {
  const t = getTab(id);
  if (!t) return true;
  if (isDirty(t) && !(opts && opts.force)) {
    activateTab(id);
    const r = await confirmUnsaved(t.name);
    if (r !== 'save' && r !== 'discard') return false;      // Esc и щелчок мимо — это «Отмена»
    if (r === 'save' && !(await saveTab(t))) return false;
  }
  const idx = state.tabs.indexOf(t);
  if (idx === -1) return true;
  if (t.path) state.closed.push({ path: t.path, viewMode: t.viewMode });
  else if (value(t) && !(opts && opts.force)) {
    state.closed.push({ name: t.name, content: value(t), saved: t.savedContent, viewMode: t.viewMode });
  }
  if (state.closed.length > 20) state.closed.shift();
  t.closed = true;
  t.autosave && t.autosave.cancel();
  t.el.pane.remove();
  t.tabEl.remove();
  state.tabs.splice(idx, 1);
  if (!state.tabs.length) {
    state.active = null;
    app.classList.remove('has-tabs');
    closeFind();
    NL.window.setTitle('Морячок');
    updateStatus(null);
    updateEmpty();
  } else if (state.active === id) {
    activateTab(state.tabs[Math.min(idx, state.tabs.length - 1)].id);
  }
  saveSession();
  return true;
}

async function reopenTab() {
  const c = state.closed.pop();
  if (!c) { toast('Закрытых вкладок нет'); return; }
  if (c.path) { await loadFile(c.path, { viewMode: c.viewMode }); return; }
  const t = newTab({ name: c.name, content: c.content, viewMode: c.viewMode });
  t.savedContent = c.saved;
  updateTabUI(t);
  updateStatus(t);
}

function cycleTab(dir) {
  if (state.tabs.length < 2) return;
  const i = state.tabs.findIndex(t => t.id === state.active);
  activateTab(state.tabs[(i + dir + state.tabs.length) % state.tabs.length].id);
}

/* ============================================================
   5. Редактор
   ============================================================ */
function buildPane(tab) {
  const pane = el('div', 'pane mode-' + tab.viewMode);
  const wrap = el('div', 'editor-wrap');
  const stack = el('div', 'editor-stack');
  const pre = el('pre', 'hl');
  const code = el('code');
  pre.appendChild(code);
  const ta = document.createElement('textarea');
  ta.className = 'ta';
  ta.spellcheck = false;
  ta.setAttribute('wrap', 'soft');
  stack.append(pre, ta);
  wrap.appendChild(stack);
  const divider = el('div', 'divider');
  const pw = el('div', 'preview-wrap');
  const body = el('div', 'md-body');
  pw.appendChild(body);
  pane.append(wrap, divider, pw);
  workspace.insertBefore(pane, emptyState);
  tab.el = { pane, ta, hl: code, pre, preview: body, pw };

  ta.addEventListener('input', () => onInput(tab));
  ta.addEventListener('scroll', () => {
    pre.scrollTop = ta.scrollTop;
    pre.scrollLeft = ta.scrollLeft;
    if (tab.viewMode === 'split') requestSync(tab);
  }, { passive: true });
  ta.addEventListener('keydown', e => onEditorKey(e, tab));
  ta.addEventListener('paste', e => onPaste(e, tab));
  bindDivider(divider, pane);
  new ResizeObserver(() => syncEditorMetrics(tab)).observe(ta);
}

function onInput(tab) {
  tab.writing = true;
  scheduleHl(tab);
  updateTabUI(tab);
  schedulePreview(tab);
  updateStatus(tab);
  updateEmpty();
  if (state.find.open) refreshFind();
  if (state.autosave && tab.path) {
    tab.autosave = tab.autosave || debounce(() => {
      if (!tab.closed && state.autosave && isDirty(tab)) saveTab(tab, false, true);
    }, 800, 5000);
    tab.autosave();
  }
  saveSession();
}

function paintHl(tab) {
  const v = value(tab);
  if (tab.hlFor === v) return;
  tab.hlFor = v;
  tab.hlLines = window.HL.paint(tab.el.hl, v, tab.hlLines);
}
const scheduleHl = perFrame(tab => {
  paintHl(tab);
  tab.el.pre.scrollTop = tab.el.ta.scrollTop;
});

/* У textarea скроллбар отнимает часть ширины, поэтому подгоняем <pre> */
function syncEditorMetrics(tab) {
  const ta = tab.el.ta, pre = tab.el.pre;
  if (ta.clientWidth > 0) pre.style.width = ta.clientWidth + 'px';
  pre.scrollTop = ta.scrollTop;
}

/* замена фрагмента так, чтобы Ctrl+Z продолжал работать */
function replaceRange(tab, start, end, text, selStart, selEnd) {
  const ta = tab.el.ta;
  if (ta.offsetParent !== null) ta.focus({ preventScroll: true });
  ta.setSelectionRange(start, end);
  let done = false;
  if (document.activeElement === ta) {
    done = text ? document.execCommand('insertText', false, text)
                : start === end || document.execCommand('delete');
  }
  if (!done) {
    ta.setRangeText(text, start, end, 'end');
    onInput(tab);
  }
  if (selStart !== undefined) ta.setSelectionRange(selStart, selEnd === undefined ? selStart : selEnd);
}

/* обернуть выделение в ** ** и т.п.; повторное нажатие снимает */
function wrapSelection(tab, mark) {
  const ta = tab.el.ta, v = ta.value, s = ta.selectionStart, e = ta.selectionEnd, n = mark.length;
  const inner = v.slice(s, e);
  const stars = str => str.match(/^\**/)[0].length;
  let wrapped = v.slice(s - n, s) === mark && v.slice(e, e + n) === mark;
  if (wrapped && mark === '*') {
    /* ** — это жирный, а не курсив */
    wrapped = stars(v.slice(0, s).split('').reverse().join('')) % 2 === 1;
  }
  if (wrapped) replaceRange(tab, s - n, e + n, inner, s - n, e - n);
  else replaceRange(tab, s, e, mark + inner + mark, s + n, e + n);
}

function insertLink(tab, url) {
  const ta = tab.el.ta, s = ta.selectionStart, e = ta.selectionEnd;
  const text = ta.value.slice(s, e) || 'ссылка';
  const addr = url || 'https://';
  const out = '[' + text + '](' + addr + ')';
  if (url) replaceRange(tab, s, e, out, s + out.length);
  else replaceRange(tab, s, e, out, s + text.length + 3, s + out.length - 1);
}

/* вставили адрес поверх выделенного слова — получилась ссылка */
function onPaste(e, tab) {
  const ta = tab.el.ta;
  if (ta.selectionStart === ta.selectionEnd) return;
  const clip = (e.clipboardData && e.clipboardData.getData('text/plain') || '').trim();
  const sel = ta.value.slice(ta.selectionStart, ta.selectionEnd);
  if (!/^https?:\/\/\S+$/.test(clip) || /\n|\]\(|^https?:/.test(sel)) return;
  e.preventDefault();
  insertLink(tab, clip);
}

/* умное продолжение списков и цитат, Tab-отступы, Ctrl+B / I / K */
function onEditorKey(e, tab) {
  const ta = e.target;
  const mod = e.ctrlKey || e.metaKey;

  if (mod && !e.shiftKey && !e.altKey) {
    if (e.code === 'KeyB') { e.preventDefault(); wrapSelection(tab, '**'); return; }
    if (e.code === 'KeyI') { e.preventDefault(); wrapSelection(tab, '*'); return; }
    if (e.code === 'KeyK') { e.preventDefault(); insertLink(tab); return; }
  }

  if (e.key === 'Enter' && !e.shiftKey && !mod && !e.isComposing) {
    if (ta.selectionStart !== ta.selectionEnd) return;
    const pos = ta.selectionStart;
    const ls = ta.value.lastIndexOf('\n', pos - 1) + 1;
    const line = ta.value.slice(ls, pos);

    let m = line.match(/^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?(.*)$/);
    if (m) {
      e.preventDefault();
      if (m[7] === '') { replaceRange(tab, ls, pos, ''); return; }   // пустой пункт — выходим
      let prefix = m[1] + (m[3] !== undefined ? (+m[3] + 1) + m[4] : m[2]) + m[5];
      if (m[6]) prefix += '[ ] ';
      replaceRange(tab, pos, pos, '\n' + prefix);
      return;
    }
    m = line.match(/^(\s*>)(\s?)(.*)$/);
    if (m) {
      e.preventDefault();
      if (m[3].trim() === '') { replaceRange(tab, ls, pos, ''); return; }
      replaceRange(tab, pos, pos, '\n' + m[1] + m[2]);
    }
    return;
  }

  if (e.key === 'Tab' && !mod) {
    e.preventDefault();
    const s = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    if (s === en && !e.shiftKey) { replaceRange(tab, s, en, '  '); return; }
    const last = en > s && v[en - 1] === '\n' ? en - 1 : en;   // не цепляем следующую строку
    let le = v.indexOf('\n', last);
    if (le === -1) le = v.length;
    const block = v.slice(ls, le);
    const next = block.split('\n').map(l => e.shiftKey ? l.replace(/^ {1,2}|^\t/, '') : '  ' + l).join('\n');
    if (next === block) return;
    if (s === en) replaceRange(tab, ls, le, next, Math.max(ls, s - (block.length - next.length)));
    else replaceRange(tab, ls, le, next, ls, ls + next.length);
  }
}

/* ============================================================
   6. Предпросмотр
   ============================================================ */
const imgCache = new Map();

/* перерисовываем только изменившиеся блоки — большие файлы не мигают */
function renderPreview(tab, force) {
  if (tab.viewMode === 'edit' && !force) return;
  const src = value(tab);
  const key = (tab.path || '') + '\n' + src;
  if (tab.previewFor === key) return;
  tab.previewFor = key;

  const next = window.MD.blocks(src);
  const base = tab.path || '';
  const old = tab.blocksBase === base ? tab.blocks || [] : [];
  const body = tab.el.preview;
  if (!old.length) body.textContent = '';
  let a = 0;
  const max = Math.min(old.length, next.length);
  while (a < max && old[a] === next[a]) a++;
  let b = 0;
  while (b < max - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;
  for (let i = old.length - b - 1; i >= a; i--) body.children[i].remove();
  if (next.length - b > a) {
    const tpl = document.createElement('template');
    tpl.innerHTML = next.slice(a, next.length - b).join('');
    tpl.content.querySelectorAll('input[type=checkbox]').forEach(c => { c.disabled = false; });
    localizeImages(tab, tpl.content);
    body.insertBefore(tpl.content, body.children[a] || null);
  }
  tab.blocks = next;
  tab.blocksBase = base;
}

const previewSoon = debounce(tab => { if (!tab.closed) renderPreview(tab); }, 90, 400);
const schedulePreview = tab => { if (tab.viewMode !== 'edit') previewSoon(tab); };

function localizeImages(tab, root) {
  root.querySelectorAll('img').forEach(img => {
    const src = img.getAttribute('src') || '';
    if (!src || /^(https?:|data:|#)/i.test(src)) return;
    let rel = src;
    try { rel = decodeURIComponent(src); } catch (e) {}
    const p = tab.path ? joinPath(dirname(tab.path), rel) : rel;
    img.removeAttribute('src');
    if (!imgCache.has(p)) {
      imgCache.set(p, NL.filesystem.readBinaryFile(p).then(buf => {
        const ext = (p.split('.').pop() || '').toLowerCase();
        return 'data:' + (MIME[ext] || 'application/octet-stream') + ';base64,' + abToBase64(buf);
      }).catch(() => null));
    }
    imgCache.get(p).then(url => {
      if (url) img.src = url;
      else img.replaceWith(el('span', 'md-img-miss', 'нет картинки: ' + esc(basename(rel))));
    });
  });
}

/* строки-заголовки и чек-листы исходника вне блоков кода */
function scan(src) {
  const lines = src.split('\n');
  const heads = [], tasks = [];
  let fence = null, i = 0, offset = 0;
  if (lines[0].trim() === '---') {
    const end = lines.findIndex((l, k) => k && l.trim() === '---');
    if (end > 0) for (; i <= end; i++) offset += lines[i].length + 1;
  }
  for (; i < lines.length; i++) {
    const line = lines[i];
    const bare = line.replace(/^(\s*>)+\s?/, '');
    const f = bare.match(/^\s{0,3}(`{3,}|~{3,})/);
    let m;
    if (fence) {
      if (f && f[1].startsWith(fence) && bare.trim() === f[1]) fence = null;
    } else if (f) {
      fence = f[1];
    } else if ((m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/))) {
      heads.push({ line: i, offset, level: m[1].length, text: m[2] });
    } else if ((m = bare.match(/^(\s*(?:[-*+]|\d+[.)])\s+\[)([ xX])\]/))) {
      tasks.push({ at: offset + line.length - bare.length + m[1].length, on: m[2] !== ' ' });
    }
    offset += line.length + 1;
  }
  return { heads, tasks };
}

/* щелчок по галочке в предпросмотре правит исходник */
function toggleTask(tab, box) {
  const i = Array.prototype.indexOf.call(tab.el.preview.querySelectorAll('li.task > input'), box);
  const task = scan(value(tab)).tasks[i];
  if (!task) return;
  const top = tab.el.pw.scrollTop;
  replaceRange(tab, task.at, task.at + 1, task.on ? ' ' : 'x');
  renderPreview(tab);
  tab.el.pw.scrollTop = top;
}

const previewHeads = tab => tab.el.preview.querySelectorAll(
  ':scope > h1, :scope > h2, :scope > h3, :scope > h4, :scope > h5, :scope > h6');

/* сплит: прокрутка редактора ведёт предпросмотр, привязка к заголовкам */
function syncPreviewScroll(tab) {
  if (tab.viewMode !== 'split' || tab.id !== state.active) return;
  const ta = tab.el.ta, pw = tab.el.pw, rows = tab.el.hl.children;
  const max = ta.scrollHeight - ta.clientHeight;
  const pmax = pw.scrollHeight - pw.clientHeight;
  if (ta.scrollTop <= 2) { pw.scrollTop = 0; return; }
  if (ta.scrollTop >= max - 2) { pw.scrollTop = pmax; return; }

  if (tab.scanFor !== ta.value) { tab.scanFor = ta.value; tab.scanned = scan(ta.value); }
  const heads = tab.scanned.heads, targets = previewHeads(tab);
  if (!rows.length || heads.length !== targets.length) {
    pw.scrollTop = max > 0 ? ta.scrollTop / max * pmax : 0;
    return;
  }
  const rowTop = i => rows[Math.min(i, rows.length - 1)].offsetTop;
  const headTop = i => targets[i].getBoundingClientRect().top - pw.getBoundingClientRect().top + pw.scrollTop - 14;
  let k = -1;
  while (k + 1 < heads.length && rowTop(heads[k + 1].line) <= ta.scrollTop + 22) k++;
  const e0 = k < 0 ? 0 : rowTop(heads[k].line), p0 = k < 0 ? 0 : headTop(k);
  const e1 = k + 1 < heads.length ? rowTop(heads[k + 1].line) : ta.scrollHeight;
  const p1 = k + 1 < heads.length ? headTop(k + 1) : pw.scrollHeight;
  const f = Math.max(0, Math.min(1, (ta.scrollTop - e0) / Math.max(1, e1 - e0)));
  pw.scrollTop = p0 + (p1 - p0) * f;
}
const requestSync = perFrame(syncPreviewScroll);

/* перетаскиваемая граница в сплите */
function bindDivider(divider, pane) {
  divider.addEventListener('pointerdown', e => {
    e.preventDefault();
    divider.setPointerCapture(e.pointerId);
    const move = ev => {
      const r = pane.getBoundingClientRect();
      state.split = Math.max(20, Math.min(80, (ev.clientX - r.left) / r.width * 100));
      applySplit();
    };
    const up = () => {
      divider.removeEventListener('pointermove', move);
      divider.removeEventListener('pointerup', up);
      savePrefs();
    };
    divider.addEventListener('pointermove', move);
    divider.addEventListener('pointerup', up);
  });
  divider.addEventListener('dblclick', () => { state.split = 50; applySplit(); savePrefs(); });
}
const applySplit = () => app.style.setProperty('--split', state.split + '%');

/* ============================================================
   7. Файлы
   ============================================================ */
const MD_FILTERS = [
  { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd'] },
  { name: 'Текстовые файлы', extensions: ['txt'] },
  { name: 'Все файлы', extensions: ['*'] }
];

function newFile() {
  const cur = activeTab();
  /* в новом файле сразу можно печатать */
  newTab({ viewMode: cur && cur.viewMode === 'split' ? 'split' : 'edit' });
}

async function openDialog() {
  let picked = [];
  try {
    const r = await NL.os.showOpenDialog('Открыть файлы Markdown', { filters: MD_FILTERS, multiSelections: true });
    picked = Array.isArray(r) ? r : (r && r.selectedFiles) || [];
  } catch (e) {
    toast('Не удалось открыть диалог', 'err');
    return;
  }
  for (const p of picked) await loadFile(p);
}

async function loadFile(path, opts) {
  opts = opts || {};
  const find = () => state.tabs.find(t => t.path && pathKey(t.path) === pathKey(path));
  let dup = find();
  if (dup) { activateTab(dup.id); return dup; }
  let doc;
  try {
    doc = await readDoc(path);
  } catch (e) {
    toast(e.message === 'binary' ? basename(path) + ' — это не текстовый файл' : 'Не удалось прочитать ' + basename(path), 'err', 3500);
    return null;
  }
  dup = find();                     // пока читали, файл могли открыть ещё раз
  if (dup) { activateTab(dup.id); return dup; }
  addRecent(path);
  const cur = activeTab();
  const spare = cur && isBlank(cur) && !isDirty(cur) ? cur : null;
  const t = newTab({
    path,
    name: basename(path),
    content: doc.raw,
    enc: doc.enc,
    viewMode: opts.viewMode || (cur && !spare ? cur.viewMode : 'preview')
  });
  if (spare) closeTab(spare.id, { force: true });   // пустая вкладка не нужна
  return t;
}

/* файл изменили снаружи? чистую вкладку обновляем молча */
async function checkDisk(t) {
  if (!t || !t.path || t.checking || t.saving || state.restoring) return;
  t.checking = true;
  try {
    const doc = await readDoc(t.path);
    const disk = normalizeText(doc.raw);
    if (!t.closed && !t.saving && disk !== t.savedContent && !isDirty(t)) {
      const ta = t.el.ta, pos = ta.selectionStart, top = ta.scrollTop;
      t.savedContent = disk;
      t.enc = doc.enc;
      ta.value = disk;
      ta.setSelectionRange(Math.min(pos, disk.length), Math.min(pos, disk.length));
      if (t.viewMode !== 'preview') paintHl(t);
      ta.scrollTop = top;
      renderPreview(t);
      updateTabUI(t);
      updateStatus(t);
      toast('Файл изменился на диске — перечитан', 'ok');
    }
  } catch (e) { /* файл убрали — это выяснится при сохранении */ }
  finally { t.checking = false; }
}

/* сохранения одной вкладки идут строго по очереди */
function saveTab(tab, asNew, auto) {
  const job = (tab.saving || Promise.resolve()).then(() => writeTab(tab, asNew, auto));
  const tail = job.catch(() => false).then(() => { if (tab.saving === tail) tab.saving = null; });
  tab.saving = tail;
  return job;
}

async function writeTab(tab, asNew, auto) {
  let path = tab.path;
  if (!path || asNew) {
    try {
      path = await NL.os.showSaveDialog('Сохранить файл', {
        filters: MD_FILTERS,
        defaultPath: tab.path || tab.name
      });
    } catch (e) { path = null; }
    if (!path) return false;
    if (!/\.[^\\/.]+$/.test(path)) path += '.md';
  } else if (!tab.missing) {
    /* не затираем чужие правки без спроса */
    let disk = null;
    try { disk = normalizeText((await readDoc(path)).raw); } catch (e) {}
    if (disk !== null && disk !== tab.savedContent && disk !== value(tab)) {
      if (auto) {
        if (!tab.warned) toast('Файл изменён другой программой — автосохранение ждёт Ctrl+S', 'err', 5000);
        tab.warned = true;
        return false;
      }
      const r = await showModal({
        title: 'Файл изменился на диске',
        bodyHTML: 'Пока вы работали, <b>' + esc(tab.name) + '</b> изменила другая программа. Записать вашу версию поверх?',
        buttons: [{ label: 'Отмена', value: 'no' }, { label: 'Записать поверх', value: 'yes', cls: 'btn-danger' }]
      });
      if (r !== 'yes') return false;
    }
  }

  const text = value(tab);                    // ровно то, что пишем
  const full = (tab.bom ? '\uFEFF' : '') + applyEol(text, tab.eol);
  try {
    let bin = tab.enc === 'utf-8' ? null : encodeText(full, tab.enc);
    if (tab.enc !== 'utf-8' && !bin) {
      tab.enc = 'utf-8';
      toast('В тексте есть знаки вне Windows-1251 — сохранено в UTF-8', 'ok', 4000);
    }
    if (bin) await NL.filesystem.writeBinaryFile(path, bin);
    else await NL.filesystem.writeFile(path, full);
  } catch (e) {
    toast('Не удалось сохранить файл', 'err');
    return false;
  }
  tab.path = path;
  tab.name = basename(path);
  tab.savedContent = text;
  tab.missing = false;
  tab.warned = false;
  /* если этот файл был открыт ещё в одной вкладке без правок — закрываем её */
  for (const o of [...state.tabs]) {
    if (o !== tab && o.path && pathKey(o.path) === pathKey(path) && !isDirty(o)) closeTab(o.id, { force: true });
  }
  if (!tab.closed) {
    updateTabUI(tab);
    updateStatus(tab);
    renderPreview(tab);                       // папка могла смениться — картинки
    if (tab.id === state.active) NL.window.setTitle(tab.name + ' — Морячок');
  }
  addRecent(path);
  saveSession();
  return true;
}

function saveActive(asNew) {
  const t = activeTab();
  if (t) saveTab(t, asNew).then(ok => {
    if (ok) toast('Записано в журнал: ' + t.name, 'ok', 1600);
  });
}

function addRecent(path) {
  state.recents = state.recents.filter(p => pathKey(p) !== pathKey(path));
  state.recents.unshift(path);
  if (state.recents.length > 12) state.recents.length = 12;
  savePrefs();
}

/* ============================================================
   8. Режимы, оглавление, масштаб
   ============================================================ */
function setMode(tab, mode) {
  if (!tab || tab.viewMode === mode) return;
  tab.viewMode = mode;
  tab.el.pane.className = 'pane mode-' + mode + (tab.id === state.active ? ' active' : '');
  if (tab.id !== state.active) return;
  showMode(tab);
  if (mode === 'split') requestSync(tab);
  saveSession();
}

function syncModeButtons(mode) {
  document.querySelectorAll('#viewMode .sbtn').forEach(b => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });
}

function goToHeading(tab, head, i) {
  if (tab.viewMode !== 'preview') {
    const ta = tab.el.ta;
    ta.focus({ preventScroll: true });
    ta.setSelectionRange(head.offset, head.offset);
    const row = tab.el.hl.children[head.line];
    if (row) ta.scrollTop = row.offsetTop - 14;
    updateStatus(tab);
  }
  if (tab.viewMode !== 'edit') {
    const h = previewHeads(tab)[i];
    if (h) h.scrollIntoView({ block: 'start' });
  }
}

function openOutline() {
  const t = activeTab();
  if (!t) return;
  const heads = scan(value(t)).heads;
  if (!heads.length) { toast('Заголовков нет — добавьте строку с #'); return; }
  const r = $('#btnOutline').getBoundingClientRect();
  openMenu([{ head: 'Оглавление' }].concat(heads.map((h, i) => ({
    label: h.text.replace(/[*_`~]|\[|\]\([^)]*\)/g, '') || '—',
    indent: h.level - 1,
    action: () => goToHeading(t, h, i)
  }))), r.left, r.bottom + 6);
}

function setZoom(z) {
  state.zoom = Math.max(11, Math.min(28, z));
  applyZoom();
  savePrefsDebounced();
}
function applyZoom() {
  document.documentElement.style.setProperty('--ed-font', state.zoom + 'px');
}

/* ============================================================
   9. Строка состояния
   ============================================================ */
function updatePos(tab) {
  const ta = tab.el.ta, v = ta.value, p = ta.selectionStart;
  let ln = 1, i = -1;
  while ((i = v.indexOf('\n', i + 1)) !== -1 && i < p) ln++;
  $('#stPos').textContent = 'Стр ' + ln + ' · Кол ' + (p - v.lastIndexOf('\n', p - 1));
}
const schedulePos = perFrame(tab => { if (tab.id === state.active) updatePos(tab); });

function updateCount(tab) {
  if (tab.closed || tab.id !== state.active) return;
  const v = value(tab);
  const words = (v.match(/\S+/g) || []).length;
  $('#stCount').textContent =
    words + ' ' + plural(words, 'слово', 'слова', 'слов') + ' · ' +
    v.length + ' ' + plural(v.length, 'знак', 'знака', 'знаков') +
    (words > 200 ? ' · ~' + Math.round(words / 180) + ' мин чтения' : '');
}
const countSoon = debounce(updateCount, 150, 600);

function updateStatus(tab) {
  const st = $('#stSave');
  if (!tab) {
    $('#stPos').textContent = 'Стр 1 · Кол 1';
    $('#stCount').textContent = '0 слов · 0 знаков';
    $('#stPath').textContent = 'нет файла';
    $('#stEnc').textContent = 'UTF-8';
    st.textContent = '—';
    st.className = 'st-item st-save';
    return;
  }
  if (tab.id !== state.active) return;
  schedulePos(tab);
  countSoon(tab);
  if (isDirty(tab)) { st.textContent = '● изменено'; st.className = 'st-item st-save dirty'; }
  else if (tab.path) { st.textContent = '✓ сохранено'; st.className = 'st-item st-save saved'; }
  else { st.textContent = 'черновик'; st.className = 'st-item st-save'; }
  $('#stPath').textContent = tab.path || 'нет файла';
  $('#stEnc').textContent = tab.enc.toUpperCase();
}

/* ============================================================
   10. Поиск и замена
   ============================================================ */
const findbar = $('#findbar');
const findInput = $('#findInput');
const replaceInput = $('#replaceInput');

function openFind(replace) {
  const t = activeTab();
  if (!t) return;
  if (replace && t.viewMode === 'preview') setMode(t, 'split');
  state.find.open = true;
  state.find.replace = !!replace || state.find.replace;
  findbar.classList.add('open');
  findbar.classList.toggle('replacing', state.find.replace);
  const sel = value(t).substring(t.el.ta.selectionStart, t.el.ta.selectionEnd);
  if (sel && !sel.includes('\n')) findInput.value = sel;
  state.find.idx = -1;
  findInput.focus();
  findInput.select();
  updateFindCount();
}

function closeFind() {
  if (!state.find.open) return;
  state.find.open = false;
  state.find.replace = false;
  findbar.classList.remove('open', 'replacing');
  if (findbar.contains(document.activeElement)) document.activeElement.blur();
  const t = activeTab();
  if (t && t.viewMode !== 'preview') t.el.ta.focus({ preventScroll: true });
}

const fold = s => state.find.caseSensitive ? s : s.toLowerCase();

function computeMatches() {
  const t = activeTab();
  const q = findInput.value;
  const res = [];
  if (t && q) {
    const hay = fold(value(t)), needle = fold(q);
    let i = hay.indexOf(needle);
    while (i !== -1) { res.push(i); i = hay.indexOf(needle, i + needle.length); }
  }
  state.find.matches = res;
}

function updateFindCount() {
  computeMatches();
  const n = state.find.matches.length;
  if (state.find.idx >= n) state.find.idx = -1;
  $('#findCount').textContent = n ? (state.find.idx + 1 || '·') + '/' + n : (findInput.value ? '0' : '—');
  $('#findCase').classList.toggle('active', state.find.caseSensitive);
}
const refreshFind = debounce(updateFindCount, 120, 500);

/* прокрутить редактор так, чтобы совпадение оказалось посередине */
function revealEditorMatch(tab, start) {
  const ta = tab.el.ta;
  if (!ta.clientHeight) return;
  paintHl(tab);
  const v = ta.value, ls = v.lastIndexOf('\n', start - 1) + 1;
  let line = 0, i = -1;
  while ((i = v.indexOf('\n', i + 1)) !== -1 && i < start) line++;
  const row = tab.el.hl.children[line];
  if (!row) return;
  /* внутри длинной строки ищем нужный визуальный ряд */
  let col = start - ls, top = row.offsetTop;
  const walker = document.createTreeWalker(row, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (col < node.nodeValue.length) {
      const range = document.createRange();
      range.setStart(node, col);
      range.setEnd(node, col + 1);
      top += range.getBoundingClientRect().top - row.getBoundingClientRect().top;
      break;
    }
    col -= node.nodeValue.length;
  }
  ta.scrollTop = top - ta.clientHeight / 2;
  tab.el.pre.scrollTop = ta.scrollTop;
}

/* в предпросмотре берём тот же по счёту фрагмент видимого текста */
function revealPreviewMatch(tab, start) {
  const pw = tab.el.pw, q = findInput.value;
  if (!q || !pw.clientHeight) return;
  const parts = [];
  let text = '';
  const walker = document.createTreeWalker(tab.el.preview, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    parts.push({ node, start: text.length, len: node.nodeValue.length });
    text += node.nodeValue;
  }
  const needle = fold(q), hay = fold(text);
  let pos = -1, from = 0;
  for (let i = 0; i <= state.find.matches.indexOf(start); i++) {
    pos = hay.indexOf(needle, from);
    if (pos === -1) break;
    from = pos + needle.length;
  }
  if (pos === -1) {
    pw.scrollTop = start / Math.max(1, value(tab).length) * (pw.scrollHeight - pw.clientHeight);
    return;
  }
  const point = off => {
    const p = parts.find(x => off <= x.start + x.len) || parts[parts.length - 1];
    return [p.node, Math.max(0, Math.min(p.len, off - p.start))];
  };
  const range = document.createRange();
  range.setStart(...point(pos));
  range.setEnd(...point(pos + needle.length));
  const rect = range.getBoundingClientRect(), box = pw.getBoundingClientRect();
  pw.scrollTop += rect.top - box.top - (pw.clientHeight - rect.height) / 2;
  if (window.CSS && CSS.highlights) CSS.highlights.set('found', new Highlight(range));
}

function findNext(dir) {
  const t = activeTab();
  if (!t || !state.find.open) return;
  computeMatches();
  const m = state.find.matches;
  if (!m.length) { state.find.idx = -1; updateFindCount(); return; }
  const ta = t.el.ta;
  let idx;
  if (dir > 0) {
    idx = m.findIndex(p => p >= (state.find.idx < 0 ? ta.selectionStart : ta.selectionEnd));
    if (idx === -1) idx = 0;
  } else {
    idx = m.length - 1;
    while (idx >= 0 && m[idx] >= ta.selectionStart) idx--;
    if (idx === -1) idx = m.length - 1;
  }
  selectMatch(t, idx);
}

function selectMatch(t, idx) {
  const ta = t.el.ta, s = state.find.matches[idx];
  const back = findbar.contains(document.activeElement) ? document.activeElement : findInput;
  state.find.idx = idx;
  if (t.viewMode !== 'preview') ta.focus({ preventScroll: true });
  ta.setSelectionRange(s, s + findInput.value.length);
  if (t.viewMode !== 'preview') revealEditorMatch(t, s);
  if (t.viewMode === 'split') requestAnimationFrame(() => requestAnimationFrame(() => revealPreviewMatch(t, s)));
  else if (t.viewMode === 'preview') revealPreviewMatch(t, s);
  updatePos(t);
  updateFindCount();
  back.focus({ preventScroll: true });
}

function replaceOne() {
  const t = activeTab();
  if (!t) return;
  if (t.viewMode === 'preview') setMode(t, 'split');
  const ta = t.el.ta, s = ta.selectionStart, e = ta.selectionEnd;
  if (findInput.value && fold(ta.value.slice(s, e)) === fold(findInput.value)) {
    replaceRange(t, s, e, replaceInput.value, s + replaceInput.value.length);
    state.find.idx = -1;
    replaceInput.focus();
  }
  findNext(1);
}

function replaceAll() {
  const t = activeTab();
  if (!t) return;
  computeMatches();
  const m = state.find.matches, n = m.length, len = findInput.value.length;
  if (!n) { toast('Нечего заменять'); return; }
  if (t.viewMode === 'preview') setMode(t, 'split');
  const v = value(t);
  let out = '', last = m[0];
  for (const i of m) { out += v.slice(last, i) + replaceInput.value; last = i + len; }
  replaceRange(t, m[0], last, out);          // один шаг отмены
  replaceInput.focus();
  updateFindCount();
  toast('Заменено: ' + n, 'ok');
}

/* ============================================================
   11. Модальные окна — по одному, по очереди
   ============================================================ */
const overlay = $('#overlay');
let modalQueue = Promise.resolve();

function showModal(opts) {
  const run = () => new Promise(resolve => {
    $('#modalTitle').textContent = opts.title;
    const body = $('#modalBody'), act = $('#modalActions');
    body.innerHTML = opts.bodyHTML;
    body.scrollTop = 0;
    act.innerHTML = '';
    const back = document.activeElement;
    overlay.hidden = false;
    const done = v => {
      overlay._close = null;
      overlay.hidden = true;
      body.innerHTML = '';
      act.innerHTML = '';
      if (back && back.isConnected) back.focus({ preventScroll: true });
      resolve(v);
    };
    opts.buttons.forEach(b => {
      const btn = el('button', 'btn' + (b.cls ? ' ' + b.cls : ''), b.label);
      btn.addEventListener('click', () => done(b.value));
      act.appendChild(btn);
    });
    overlay._close = () => done(null);
    const first = act.querySelector('.btn-primary') || act.querySelector('.btn');
    if (first) first.focus();
  });
  const result = modalQueue.then(run);
  modalQueue = result.catch(() => {});
  return result;
}

function confirmUnsaved(name) {
  return showModal({
    title: 'Несохранённые изменения',
    bodyHTML: 'Файл <b>' + esc(name) + '</b> был изменён. Сохранить перед закрытием?',
    buttons: [
      { label: 'Отмена', value: 'cancel' },
      { label: 'Не сохранять', value: 'discard' },
      { label: 'Сохранить', value: 'save', cls: 'btn-primary' }
    ]
  });
}

const HOTKEYS = [
  ['Ctrl+T / Ctrl+N', 'новый файл'],
  ['Ctrl+O', 'открыть'],
  ['Ctrl+S / Ctrl+Shift+S', 'сохранить / сохранить как'],
  ['Ctrl+F / Ctrl+H', 'найти / заменить'],
  ['F3 / Shift+F3', 'следующее / предыдущее'],
  ['Ctrl+W / Ctrl+Shift+T', 'закрыть / вернуть вкладку'],
  ['Ctrl+Tab', 'переключить вкладку'],
  ['Ctrl+1 / 2 / 3', 'правка / сплит / вид'],
  ['Ctrl+E', 'правка ↔ вид'],
  ['Ctrl+Shift+O', 'оглавление'],
  ['Ctrl+B / I / K', 'жирный / курсив / ссылка'],
  ['Ctrl+колесо, Ctrl+ +/−/0', 'размер шрифта'],
  ['Tab / Shift+Tab', 'отступ в списках'],
  ['F11', 'во весь экран']
];

function showAbout() {
  if (!overlay.hidden) return;
  showModal({
    title: 'О программе',
    bodyHTML:
      '<div class="about-hero">' + window.SAILOR.full() +
      '<div class="about-name">Морячок <span style="opacity:.5">v' + VERSION + '</span></div>' +
      '<div class="about-sub">судовой журнал для Markdown · ★</div></div>' +
      '<p>Просто блокнот с вкладками, который понимает Markdown: файлы лежат там, куда вы их сохранили, — никаких облаков и аккаунтов. Полный вперёд, товарищ!</p>' +
      '<table class="hotkeys">' + HOTKEYS.map(r =>
        '<tr><td><kbd>' + r[0] + '</kbd></td><td>' + r[1] + '</td></tr>').join('') + '</table>' +
      '<p class="about-sub" style="margin-top:12px">Сделан на Neutralino.js и чистом JavaScript — ни одного лишнего мегабайта. Семь футов под килем!</p>' +
      '<p class="about-sub">Лицо морячка — набор Avataaars (Пабло Стэнли). Словарь — по статье Википедии «Морские термины», CC BY-SA 4.0.</p>' +
      '<p class="about-thanks">Спасибо сказать <b>@vnvax</b></p>',
    buttons: [{ label: 'Отлично', value: 'ok', cls: 'btn-primary' }]
  });
}

/* ============================================================
   12. Урок морского дела на пустой вкладке
   ============================================================ */
const dict = { list: window.DICT.STARTER, full: false, order: [], pos: 0, busy: false, tried: false };

function setTerms(list, full) {
  dict.list = list;
  dict.full = full;
  dict.order = list.map((_, i) => i);
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [dict.order[i], dict.order[j]] = [dict.order[j], dict.order[i]];
  }
  dict.pos = 0;
  showTerm(0);
}

/* термин меняется только по щелчку */
function showTerm(step) {
  const n = dict.order.length;
  dict.pos = (dict.pos + step + n) % n;
  const [word, text, note] = dict.list[dict.order[dict.pos]];
  $('#termWord').textContent = word;
  $('#termText').textContent = text;
  $('#termNote').textContent = note || '';
  $('#termNum').textContent = (dict.pos + 1) + ' / ' + n;
  $('#termText').scrollTop = 0;
  $('#termLoad').hidden = dict.full;
}

async function loadFullDict(byHand) {
  if (dict.busy) return;
  dict.busy = true;
  dict.tried = true;
  $('#termLoad').textContent = 'Загружаю…';
  try {
    const list = await window.DICT.download();
    await stSet('dict', list);
    setTerms(list, true);
    toast('Словарь загружен: ' + list.length + ' ' + plural(list.length, 'термин', 'термина', 'терминов'), 'ok', 3500);
  } catch (e) {
    if (byHand) toast('Не получилось скачать словарь — проверьте интернет', 'err', 3500);
  }
  $('#termLoad').textContent = 'Весь словарь';
  dict.busy = false;
}

/* виден, когда вкладок нет или открыт новый пустой лист */
function updateEmpty() {
  const t = activeTab();
  const show = !t || (isBlank(t) && !t.writing);
  emptyState.hidden = !show;
  emptyState.classList.toggle('over', !!t);
  /* полный словарь забираем один раз, в приложении — молча */
  if (show && NATIVE && !dict.full && !dict.tried) loadFullDict(false);
}

/* «Новый»: сразу чистый лист с курсором */
function startWriting() {
  if (!activeTab()) newFile();
  const t = activeTab();
  t.writing = true;
  if (t.viewMode === 'preview') setMode(t, 'edit');
  updateEmpty();
  t.el.ta.focus();
}

/* ============================================================
   Всплывающие подсказки в стиле приложения
   ============================================================ */
function bindTips() {
  const tip = el('div', 'tip');
  tip.hidden = true;
  document.body.appendChild(tip);
  let timer = null, owner = null;

  const hide = () => { clearTimeout(timer); tip.hidden = true; };
  const show = () => {
    if (!owner || !owner.isConnected || !owner.dataset.tip) return;
    const m = owner.dataset.tip.match(/^(.*?)\s*\(((?:Ctrl|Shift|F\d|Esc|Enter)[^)]*)\)$/);
    tip.textContent = m ? m[1] : owner.dataset.tip;
    if (m) {
      const k = el('kbd');
      k.textContent = m[2];
      tip.appendChild(k);
    }
    tip.hidden = false;
    tip.style.left = tip.style.top = '0px';
    const r = owner.getBoundingClientRect(), box = tip.getBoundingClientRect();
    tip.style.left = Math.max(8, Math.min(r.left + r.width / 2 - box.width / 2, innerWidth - box.width - 8)) + 'px';
    tip.style.top = (r.bottom + 8 + box.height > innerHeight ? r.top - box.height - 8 : r.bottom + 8) + 'px';
  };

  document.addEventListener('pointerover', e => {
    const n = e.target.closest && e.target.closest('[title], [data-tip]');
    /* системную подсказку убираем: title переезжает в data-tip */
    if (n && n.hasAttribute('title')) {
      n.dataset.tip = n.getAttribute('title');
      n.removeAttribute('title');
    }
    if (n === owner) return;
    hide();
    owner = n;
    if (n) timer = setTimeout(show, 350);
  });
  for (const ev of ['pointerdown', 'keydown', 'wheel']) document.addEventListener(ev, hide, { capture: true, passive: true });
  window.addEventListener('blur', hide);
  document.documentElement.addEventListener('pointerleave', () => { hide(); owner = null; });
}

/* ============================================================
   13. Меню
   ============================================================ */
const menuEl = $('#menu');
let menuClose = null;

function closeMenu() { if (menuClose) menuClose(); }

function openMenu(items, x, y) {
  closeMenu();
  menuEl.innerHTML = '';
  menuEl.hidden = false;
  const CHECK = '<svg viewBox="0 0 20 20"><path d="M4 10.5l4 4 8-9" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  for (const it of items) {
    if (it === '-') { menuEl.appendChild(el('div', 'mi-sep')); continue; }
    if (it.head) { menuEl.appendChild(el('div', 'mi-head', esc(it.head))); continue; }
    const mi = el('div', 'mi' + (it.disabled ? ' disabled' : ''), it.checked ? CHECK : '');
    const left = el('span', 'mi-label');
    if (it.indent) left.style.paddingLeft = it.indent * 14 + 'px';
    left.textContent = it.label;
    if (it.sub) {
      const sub = el('span', 'mi-path');
      sub.textContent = it.sub;
      left.appendChild(sub);
    }
    mi.appendChild(left);
    if (it.hint) {
      const h = el('span', 'mi-hint');
      h.textContent = it.hint;
      mi.appendChild(h);
    }
    if (!it.disabled) mi.addEventListener('click', () => { closeMenu(); it.action(); });
    menuEl.appendChild(mi);
  }

  const r = menuEl.getBoundingClientRect();
  menuEl.style.left = Math.max(8, Math.min(x, window.innerWidth - r.width - 8)) + 'px';
  menuEl.style.top = Math.max(8, Math.min(y, window.innerHeight - r.height - 8)) + 'px';

  const onDown = e => { if (!menuEl.contains(e.target)) closeMenu(); };
  document.addEventListener('mousedown', onDown, true);
  menuClose = () => {
    menuEl.hidden = true;
    menuEl.innerHTML = '';
    document.removeEventListener('mousedown', onDown, true);
    menuClose = null;
  };
}

function openMainMenu(anchor) {
  const r = anchor.getBoundingClientRect();
  const items = [];
  if (state.recents.length) {
    items.push({ head: 'Недавние файлы' });
    state.recents.slice(0, 7).forEach(p => items.push({
      label: basename(p),
      sub: dirname(p),
      action: () => loadFile(p).then(t => {
        if (!t) { state.recents = state.recents.filter(x => x !== p); savePrefs(); }
      })
    }));
    items.push('-');
  }
  const t = activeTab();
  items.push(
    { label: 'Сохранить как…', hint: 'Ctrl+Shift+S', disabled: !t, action: () => saveActive(true) },
    { label: 'Заменить…', hint: 'Ctrl+H', disabled: !t, action: () => openFind(true) },
    { label: 'Вернуть закрытую вкладку', hint: 'Ctrl+Shift+T', disabled: !state.closed.length, action: reopenTab },
    { label: 'Экспорт в HTML…', disabled: !t, action: exportHTML },
    '-',
    {
      label: 'Автосохранение',
      hint: state.autosave ? 'вкл' : 'выкл',
      checked: state.autosave,
      action: () => {
        state.autosave = !state.autosave;
        savePrefs();
        if (state.autosave) state.tabs.forEach(x => { if (x.path && isDirty(x)) saveTab(x, false, true); });
        toast(state.autosave ? 'Автосохранение включено. Так точно!' : 'Автосохранение выключено', 'ok');
      }
    },
    {
      label: 'Запоминать, где закрылся',
      hint: state.rememberPos ? 'вкл' : 'выкл',
      checked: state.rememberPos,
      action: async () => {
        state.rememberPos = !state.rememberPos;
        if (!state.rememberPos) state.win = null;
        toast(state.rememberPos ? 'Положение курсора и размер окна теперь запоминаются'
                                : 'Теперь файлы всегда открываются сначала', 'ok');
        await rememberWindowState();
        await savePrefs();
        await saveSessionNow();
      }
    },
    '-',
    { label: 'О программе', action: showAbout }
  );
  openMenu(items, r.left, r.bottom + 6);
}

function openTabMenu(tab, x, y) {
  openMenu([
    { label: 'Закрыть вкладку', hint: 'Ctrl+W', action: () => closeTab(tab.id) },
    {
      label: 'Закрыть другие',
      disabled: state.tabs.length < 2,
      action: async () => {
        for (const t of [...state.tabs]) {
          if (t !== tab && !(await closeTab(t.id))) return;
        }
        activateTab(tab.id);
      }
    },
    '-',
    {
      label: 'Копировать путь',
      disabled: !tab.path,
      action: async () => {
        try {
          await NL.clipboard.writeText(tab.path);
          toast('Путь скопирован. Есть!', 'ok');
        } catch (e) { toast('Не получилось скопировать', 'err'); }
      }
    },
    { label: 'Показать в папке', disabled: !tab.path, action: () => NL.os.open(dirname(tab.path)) }
  ], x, y);
}

/* ============================================================
   14. Экспорт в HTML
   ============================================================ */
const EXPORT_CSS = 'body{max-width:820px;margin:40px auto;padding:0 26px;font-family:\'Segoe UI\',system-ui,sans-serif;line-height:1.7;color:#2A241B;background:#F4ECDA}h1{border-bottom:3px solid #2A241B;padding-bottom:.25em}h2{border-bottom:2.5px solid #2A241B;padding-bottom:.2em}code{background:#E9DFC6;border:2px solid #2A241B;border-radius:4px;padding:1px 5px;font-size:.88em}pre{background:#E9DFC6;border:2.5px solid #2A241B;border-radius:7px;padding:14px 17px;overflow-x:auto}pre code{border:none;background:none;padding:0}blockquote{border-left:6px solid #25448C;background:#EFE6CE;margin:.9em 0;padding:10px 18px;border-radius:0 6px 6px 0}table{border-collapse:collapse}th,td{border:2.5px solid #2A241B;padding:7px 12px}th{background:#25448C;color:#F4ECDA}img{max-width:100%;border:3px solid #2A241B;border-radius:6px}hr{border:none;border-top:3px dashed #2A241B;opacity:.5;width:55%;margin:1.6em auto}mark{background:#E5A63C;padding:0 3px}del{opacity:.55}a{color:#25448C}li.task{list-style:none;margin-left:-1.45em}input[type=checkbox]{appearance:none;width:17px;height:17px;border:2.5px solid #2A241B;border-radius:4px;vertical-align:-3px;margin-right:7px;position:relative}input[type=checkbox]:checked{background:#4E9A6A}input[type=checkbox]:checked::after{content:\'\';position:absolute;left:3.5px;top:0;width:6px;height:10px;border:solid #F4ECDA;border-width:0 3px 3px 0;transform:rotate(42deg)}';

async function exportHTML() {
  const t = activeTab();
  if (!t) return;
  const title = t.name.replace(/\.[^.]+$/, '');
  let p;
  try {
    p = await NL.os.showSaveDialog('Экспорт в HTML', {
      filters: [{ name: 'HTML', extensions: ['html'] }],
      defaultPath: (t.path ? t.path.replace(/\.[^\\/.]+$/, '') : title) + '.html'
    });
  } catch (e) { p = null; }
  if (!p) return;
  if (!/\.html?$/i.test(p)) p += '.html';
  const html = '<!DOCTYPE html>\n<html lang="ru">\n<head>\n<meta charset="UTF-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + esc(title) + ' — Морячок</title>\n' +
    '<style>' + EXPORT_CSS + '</style>\n</head>\n<body>\n' +
    window.MD.render(value(t)) + '\n</body>\n</html>\n';
  try {
    await NL.filesystem.writeFile(p, html);
    toast('HTML сохранён: ' + basename(p), 'ok');
  } catch (e) {
    toast('Не удалось сохранить HTML', 'err');
  }
}

/* ============================================================
   15. Настройки, окно и сессия
   ============================================================ */
function savePrefs() {
  return stSet('prefs', {
    theme: state.theme,
    zoom: state.zoom,
    split: state.split,
    autosave: state.autosave,
    recents: state.recents,
    welcomeShown: state.welcomeShown,
    rememberPos: state.rememberPos,
    win: state.rememberPos ? state.win : null
  });
}
const savePrefsDebounced = debounce(savePrefs, 400);

async function restoreWindowState() {
  if (!NATIVE) return;
  const w = state.rememberPos && state.win ? state.win : {};
  const hasSize = w.w >= 420 && w.h >= 320;
  const hasPos = Number.isFinite(w.x) && Number.isFinite(w.y) && w.x > -30000 && w.y > -30000;
  try {
    /* сначала «нормальные» границы, чтобы разворот и восстановление работали */
    await NL.window.setSize(hasSize ? { width: w.w, height: w.h } : { width: 1000, height: 640 });
    if (hasPos) await NL.window.move(w.x, w.y);
    else await NL.window.center();
  } catch (e) {}
  if (!(state.rememberPos && state.win) || w.max) {
    try { await NL.window.maximize(); } catch (e) {}
  }
}

async function rememberWindowState() {
  if (!NATIVE || !state.rememberPos) return;
  try {
    if (await NL.window.isMaximized()) {
      state.win = Object.assign({}, state.win || {}, { max: true });
      return;
    }
    const p = await NL.window.getPosition();
    const s = await NL.window.getSize();
    if (p && s && s.width >= 420 && s.height >= 320 && p.x > -30000 && p.y > -30000) {
      state.win = { x: p.x, y: p.y, w: s.width, h: s.height, max: false };
    }
  } catch (e) {}
}

async function saveSessionNow() {
  if (state.restoring) return;                 // недогруженная сессия не затирает полную
  const tabs = state.tabs.map(t => {
    const o = { path: t.path, name: t.name, viewMode: t.viewMode };
    if (isDirty(t)) {
      if (t.path) o.draft = value(t);
      else o.content = value(t);
    } else if (!t.path && value(t)) {
      o.content = value(t);
      o.clean = true;
    } else if (!t.path) o.content = '';
    if (state.rememberPos) {
      o.pos = t.el.ta.selectionStart;
      o.scroll = t.el.ta.clientHeight ? t.el.ta.scrollTop : t.applyScroll || 0;
    }
    return o;
  });
  await stSet('session', { activeIndex: state.tabs.findIndex(t => t.id === state.active), tabs });
}
const saveSession = debounce(saveSessionNow, 400, 2000);

function applyPosition(t, st) {
  if (!state.rememberPos || st.pos === undefined) return;
  const p = Math.min(Math.max(0, st.pos || 0), value(t).length);
  t.el.ta.setSelectionRange(p, p);
  t.applyScroll = st.scroll || 0;
}

/* true — если сохранённая сессия есть (даже пустая) */
async function restoreSession() {
  const s = await stGet('session');
  if (!s || !Array.isArray(s.tabs)) return false;
  /* файлы читаем все разом */
  const docs = await Promise.all(s.tabs.map(st => st.path ? readDoc(st.path).catch(() => null) : null));
  const made = [];
  s.tabs.forEach((st, i) => {
    let t = null;
    const doc = docs[i];
    if (st.path && doc) {
      const disk = normalizeText(doc.raw);
      t = newTab({
        path: st.path, name: basename(st.path), content: doc.raw, enc: doc.enc,
        viewMode: st.viewMode || 'preview', background: true
      });
      if (st.draft !== undefined && normalizeText(st.draft) !== disk) t.el.ta.value = normalizeText(st.draft);
    } else if (st.path && st.draft !== undefined) {
      /* файла нет (флешка, сеть), но правки терять нельзя */
      t = newTab({ path: st.path, name: basename(st.path), content: st.draft, viewMode: st.viewMode, background: true });
      t.missing = true;
    } else if (!st.path && st.content !== undefined) {
      t = newTab({ name: st.name, content: st.content, viewMode: st.viewMode || 'preview', background: true });
      if (!st.clean) t.savedContent = '';
    }
    if (!t) return;
    applyPosition(t, st);
    updateTabUI(t);
    made[i] = t;
  });
  const pick = made[s.activeIndex] || state.tabs[0];
  if (pick) activateTab(pick.id);
  return true;
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  $('#iconSun').style.display = state.theme === 'day' ? '' : 'none';
  $('#iconMoon').style.display = state.theme === 'night' ? '' : 'none';
}

/* ============================================================
   16. Перетаскивание файлов и файлы из командной строки
   ============================================================ */
async function handleDroppedPaths(paths) {
  let opened = 0;
  for (const p of paths) {
    if (MD_EXT.test(p) && await loadFile(p)) opened++;
  }
  if (!opened) toast('Перетащите .md или .txt файл', 'err');
}

function getLaunchFiles() {
  const args = Array.isArray(window.NL_ARGS) ? window.NL_ARGS : [];
  return args.slice(1)
    .map(a => String(a == null ? '' : a).replace(/^"+|"+$/g, '').trim())
    .filter(a => a && !a.startsWith('--') && MD_EXT.test(a))
    .map(a => /^([a-zA-Z]:|[\\/])/.test(a) ? a : joinPath(window.NL_CWD || '.', a));
}

function bindDnD() {
  if (NATIVE) {
    NL.events.on('filesDropped', e => {
      const d = e.detail;
      document.body.classList.remove('dragging');
      handleDroppedPaths(Array.isArray(d) ? d : (d && d.files) || []);
    });
  }
  /* реагируем только на файлы: перетаскивание текста в редакторе работает само */
  const isFiles = e => e.dataTransfer && Array.from(e.dataTransfer.types || []).includes('Files');
  let depth = 0;
  const stop = () => { depth = 0; document.body.classList.remove('dragging'); };
  window.addEventListener('dragenter', e => { if (!isFiles(e)) return; e.preventDefault(); depth++; document.body.classList.add('dragging'); });
  window.addEventListener('dragleave', e => { if (isFiles(e) && --depth <= 0) stop(); });
  window.addEventListener('dragover', e => { if (isFiles(e)) e.preventDefault(); });
  window.addEventListener('drop', async e => {
    if (!isFiles(e)) return;
    e.preventDefault();
    stop();
    if (NATIVE) return;                        // в приложении работает нативное событие
    let opened = 0;
    for (const f of Array.from(e.dataTransfer.files)) {
      if (!MD_EXT.test(f.name)) continue;
      const doc = decodeBytes(await f.arrayBuffer());
      newTab({ name: f.name, content: doc.raw, enc: doc.enc });
      opened++;
    }
    if (!opened) toast('Перетащите .md или .txt файл', 'err');
  });
}

/* ============================================================
   17. Закрытие окна
   ============================================================ */
let closing = false;

async function onWindowClose() {
  if (closing) return;
  closing = true;
  const discard = [];
  try {
    for (const t of [...state.tabs]) {
      if (!isDirty(t)) continue;
      activateTab(t.id);
      const r = await confirmUnsaved(t.name);
      if (r === 'discard') discard.push(t);
      else if (r !== 'save' || !(await saveTab(t))) { closing = false; return; }
    }
    /* «Не сохранять» значит не сохранять: черновик не должен воскреснуть */
    for (const t of discard) {
      if (t.path && !t.missing) t.el.ta.value = t.savedContent;
      else await closeTab(t.id, { force: true });
    }
    saveSession.cancel();
    await rememberWindowState();
    await savePrefs();
    await saveSessionNow();
  } catch (e) { /* в крайнем случае просто выходим */ }
  try { await NL.app.exit(); }
  catch (e) { try { await NL.app.killProcess(); } catch (e2) { closing = false; } }
}

/* ============================================================
   18. Полный экран, события, клавиши
   ============================================================ */
let isFullScreen = false;

async function syncFullScreenUI() {
  if (!NATIVE) return;
  try { isFullScreen = !!(await NL.window.isFullScreen()); } catch (e) {}
  const btn = $('#btnFullscreenToolbar');
  $('#iconRestore2').style.display = isFullScreen ? '' : 'none';
  $('#iconFullscreen2').style.display = isFullScreen ? 'none' : '';
  btn.title = (isFullScreen ? 'В оконный режим' : 'Во весь экран') + ' (F11)';
  btn.setAttribute('aria-label', btn.title);
}

async function toggleFullScreen() {
  if (!NATIVE) {
    if (document.fullscreenElement) document.exitFullscreen();
    else document.documentElement.requestFullscreen().catch(() => {});
    return;
  }
  try {
    if (isFullScreen) await NL.window.exitFullScreen();
    else await NL.window.setFullScreen();
    await NL.window.focus();
  } catch (e) {}
  await syncFullScreenUI();
}

function toggleTheme() {
  state.theme = state.theme === 'day' ? 'night' : 'day';
  applyTheme();
  savePrefs();
}

function bindUI() {
  $('#btnFullscreenToolbar').addEventListener('click', toggleFullScreen);
  if (NATIVE) {
    NL.events.on('windowFullScreenEnter', syncFullScreenUI);
    NL.events.on('windowFullScreenExit', syncFullScreenUI);
    syncFullScreenUI();
  }
  $('#btnNewTab').addEventListener('click', newFile);
  $('#btnNew').addEventListener('click', newFile);
  $('#btnOpen').addEventListener('click', openDialog);
  $('#btnSave').addEventListener('click', () => saveActive());
  $('#emptyOpen').addEventListener('click', openDialog);
  $('#emptyNew').addEventListener('click', startWriting);
  $('#tabs').addEventListener('dblclick', e => { if (e.target === tabsBar) newFile(); });
  document.querySelectorAll('#viewMode .sbtn').forEach(b => {
    b.addEventListener('click', () => setMode(activeTab(), b.dataset.mode));
  });
  $('#btnFind').addEventListener('click', () => openFind());
  $('#btnOutline').addEventListener('click', openOutline);
  $('#btnTheme').addEventListener('click', toggleTheme);
  $('#btnMenu').addEventListener('click', e => openMainMenu(e.currentTarget));
  $('#mascotMini').addEventListener('click', showAbout);
  $('#heroMascot').addEventListener('click', () => showTerm(1));
  $('#termNext').addEventListener('click', () => showTerm(1));
  $('#termPrev').addEventListener('click', () => showTerm(-1));
  $('#termLoad').addEventListener('click', () => loadFullDict(true));
  $('#termSource').addEventListener('click', () => NL.os.open(window.DICT.PAGE));

  findInput.addEventListener('input', () => { state.find.idx = -1; updateFindCount(); });
  findInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); findNext(e.shiftKey ? -1 : 1); }
  });
  replaceInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); replaceOne(); }
  });
  $('#findCase').addEventListener('click', () => {
    state.find.caseSensitive = !state.find.caseSensitive;
    state.find.idx = -1;
    updateFindCount();
  });
  $('#findPrev').addEventListener('click', () => findNext(-1));
  $('#findNextBtn').addEventListener('click', () => findNext(1));
  $('#findClose').addEventListener('click', closeFind);
  $('#replaceOne').addEventListener('click', replaceOne);
  $('#replaceAll').addEventListener('click', replaceAll);

  overlay.addEventListener('mousedown', e => { if (e.target === overlay && overlay._close) overlay._close(); });

  tabsBar.addEventListener('wheel', e => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      tabsBar.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });

  window.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    if (e.deltaY) setZoom(state.zoom + (e.deltaY < 0 ? 1 : -1));
  }, { passive: false });

  document.addEventListener('selectionchange', () => {
    const t = activeTab();
    if (t && document.activeElement === t.el.ta) schedulePos(t);
  });

  workspace.addEventListener('click', e => {
    const t = activeTab();
    if (t && e.target.matches('li.task > input')) { toggleTask(t, e.target); return; }
    const a = e.target.closest('.md-body a[href]');
    if (!a || !t) return;
    e.preventDefault();
    followLink(t, a.getAttribute('href'));
  });
  workspace.addEventListener('auxclick', e => { if (e.target.closest('a')) e.preventDefault(); });

  /* вернулись в окно — проверим, не изменился ли файл и картинки */
  window.addEventListener('focus', () => {
    imgCache.clear();
    checkDisk(activeTab());
  });
  window.addEventListener('pagehide', () => { saveSessionNow(); });
}

/* http — в браузер, #якорь — к заголовку, соседний .md — во вкладку */
function followLink(tab, href) {
  if (/^(https?:|mailto:)/i.test(href)) {
    NL.os.open(href);
    return;
  }
  let target = href;
  try { target = decodeURIComponent(href); } catch (e) {}
  if (target.startsWith('#')) {
    const slug = s => s.toLowerCase().replace(/[^\p{L}\p{N}\s-]/gu, '').trim().replace(/\s+/g, '-');
    const h = Array.from(previewHeads(tab)).find(x => slug(x.textContent) === slug(target.slice(1).replace(/-/g, ' ')));
    if (h) h.scrollIntoView({ block: 'start' });
    return;
  }
  const file = target.split('#')[0];
  if (MD_EXT.test(file) && (tab.path || /^([a-zA-Z]:|[\\/])/.test(file))) {
    loadFile(tab.path ? joinPath(dirname(tab.path), file) : file, { viewMode: tab.viewMode });
  }
}

/* глобальные клавиши — по физическим кодам, работают и в русской раскладке */
function bindKeys() {
  window.addEventListener('keydown', e => {
    const mod = (e.ctrlKey || e.metaKey) && !e.altKey;
    const c = e.code, shift = e.shiftKey;

    if (e.key === 'Escape') {
      if (menuClose) closeMenu();
      else if (!overlay.hidden) { if (overlay._close) overlay._close(); }
      else if (state.find.open) closeFind();
      return;
    }
    if (!overlay.hidden) {                     // пока открыто окно, остальное ждёт
      if (mod && c !== 'KeyC' && c !== 'KeyA') e.preventDefault();
      return;
    }
    const t = activeTab();
    /* начали печатать на пустой палубе — сразу открываем лист */
    if (!mod && !e.ctrlKey && e.key.length === 1 && e.key !== ' ' && !/^(INPUT|TEXTAREA)$/.test(e.target.tagName) &&
        (!t || (isBlank(t) && t.viewMode === 'preview'))) {
      if (!t) newFile();
      else setMode(t, 'edit');
      return;
    }
    let act = null;
    if (mod && (c === 'KeyN' || c === 'KeyT') && !shift) act = newFile;
    else if (mod && c === 'KeyT') act = reopenTab;
    else if (mod && c === 'KeyO') act = shift ? openOutline : openDialog;
    else if (mod && c === 'KeyS') act = () => saveActive(shift);
    else if (mod && c === 'KeyF') act = () => state.find.open && document.activeElement === findInput ? findNext(1) : openFind();
    else if (mod && c === 'KeyH') act = () => openFind(true);
    else if (mod && c === 'KeyW') act = () => t && closeTab(t.id);
    else if (mod && c === 'KeyE') act = () => t && setMode(t, t.viewMode === 'preview' ? 'edit' : 'preview');
    else if (mod && c === 'Tab') act = () => cycleTab(shift ? -1 : 1);
    else if (mod && /^Digit[123]$/.test(c)) act = () => setMode(t, ['edit', 'split', 'preview'][+c[5] - 1]);
    else if (mod && (c === 'Equal' || c === 'NumpadAdd')) act = () => setZoom(state.zoom + 1);
    else if (mod && (c === 'Minus' || c === 'NumpadSubtract')) act = () => setZoom(state.zoom - 1);
    else if (mod && (c === 'Digit0' || c === 'Numpad0')) act = () => setZoom(15);
    else if (mod && (c === 'KeyR' || c === 'KeyP') || c === 'F5') act = () => {};  // не перезагружаем страницу
    else if (c === 'F3') act = () => state.find.open ? findNext(shift ? -1 : 1) : openFind();
    else if (c === 'F11') act = toggleFullScreen;
    if (!act) return;
    e.preventDefault();
    closeMenu();
    if (!e.repeat || c === 'F3' || c === 'Equal' || c === 'Minus' || c === 'Tab') act();
  });
}

/* ============================================================
   19. Запуск
   ============================================================ */
let shown = false;
function showWindow() {
  if (shown) return;
  shown = true;
  if (NATIVE) { try { NL.window.show(); } catch (e) {} }
}

async function init() {
  setTimeout(showWindow, 1500);                // страховка
  $('#heroMascot').innerHTML = window.SAILOR.full();
  $('#mascotMini').innerHTML = window.SAILOR.mini();
  emptyState.hidden = true;
  setTerms(window.DICT.STARTER, false);
  bindTips();

  if (NATIVE) {
    try { NL.init(); } catch (e) {}
    NL.events.on('windowClose', onWindowClose);
  } else {
    $('#stDemo').hidden = false;
  }

  const prefs = await stGet('prefs');
  if (prefs) {
    if (prefs.theme === 'night' || prefs.theme === 'day') state.theme = prefs.theme;
    if (prefs.zoom >= 11 && prefs.zoom <= 28) state.zoom = prefs.zoom;
    if (prefs.split >= 20 && prefs.split <= 80) state.split = prefs.split;
    state.autosave = !!prefs.autosave;
    state.welcomeShown = !!prefs.welcomeShown;
    state.rememberPos = !!prefs.rememberPos;
    if (prefs.win && typeof prefs.win === 'object') state.win = prefs.win;
    if (Array.isArray(prefs.recents)) state.recents = prefs.recents;
  }
  const saved = await stGet('dict');
  if (Array.isArray(saved) && saved.length >= 100) setTerms(saved, true);
  applyTheme();
  applyZoom();
  applySplit();
  bindUI();
  bindKeys();
  bindDnD();
  await restoreWindowState();

  /* сначала прошлая сессия, потом файлы из командной строки поверх неё */
  let hadSession = false;
  try { hadSession = await restoreSession(); }
  catch (e) { console.error(e); }
  state.restoring = false;
  for (const p of getLaunchFiles()) await loadFile(p, { viewMode: 'preview' });

  if (!state.tabs.length && !hadSession && !state.welcomeShown) {
    newTab({ name: 'приветствие.md', content: WELCOME });
    state.welcomeShown = true;
    savePrefs();
  }
  updateEmpty();
  showWindow();
  if (NATIVE) setInterval(rememberWindowState, 2000);
}

document.addEventListener('DOMContentLoaded', init);

/* отладочный хук (и для тестов) */
window.MORYACHOK = {
  state, NATIVE, NL,
  newTab, closeTab, activateTab, loadFile, saveTab,
  setMode, openFind, closeFind, findNext, renderPreview,
  updateFindCount, exportHTML
};
})();
