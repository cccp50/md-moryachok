/* ============================================================
   МОРЯЧОК · main.js — вся логика приложения
   Вкладки, файлы, поиск, сессия, темы, меню, drag&drop.
   ============================================================ */
(function () {
'use strict';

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

  const NL = {
    __demo: true,
    __fs: fs,
    filesystem: {
      readFile: async p => {
        if (p in fs) return fs[p];
        throw new Error('Файл не найден: ' + p);
      },
      writeFile: async (p, c) => { fs[p] = String(c); persist(); }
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
          : window.prompt('(демо-режим) Куда сохранить?', o && o.defaultPath || 'файл.md'),
      open: u => window.open(u, '_blank')
    },
    clipboard: { writeText: async t => navigator.clipboard && navigator.clipboard.writeText(t) },
    window: { setTitle: t => { document.title = t; } },
    events: { on: (name, fn) => { (NL.__ev[name] = NL.__ev[name] || []).push(fn); }, __ev: {} },
    app: { exit: async () => { location.reload(); } },
    __fire(name, data) { (NL.__ev[name] || []).forEach(f => f({ detail: data })); }
  };
  return NL;
}

const NL = NATIVE ? window.Neutralino : makeDemoNL();

/* ============================================================
   1. Утилиты
   ============================================================ */
const $ = s => document.querySelector(s);

function el(tag, cls, html) {
  const n = document.createElement(tag);
  if (cls) n.className = cls;
  if (html !== undefined) n.innerHTML = html;
  return n;
}

const basename = p => String(p).split(/[\\/]/).pop() || 'файл.md';
const dirname = p => {
  const j = Math.max(String(p).lastIndexOf('\\'), String(p).lastIndexOf('/'));
  return j === -1 ? '.' : String(p).slice(0, j);
};

function joinPath(dir, rel) {
  if (/^([a-zA-Z]:)?[\\/]/.test(rel) || rel.startsWith('/')) return rel;
  const sep = dir.includes('\\') ? '\\' : '/';
  const parts = dir.split(/[\\/]/).filter(Boolean);
  rel.split('/').forEach(p => {
    if (p === '..') parts.pop();
    else if (p && p !== '.') parts.push(p);
  });
  return parts.join(sep) || rel;
}

/* textarea всегда отдаёт переводы строк как \n, поэтому содержимое файла
   для сравнения с ним и для редактирования нужно нормализовать.
   Исходные переводы строк и BOM запоминаем, чтобы вернуть при сохранении. */
function detectEol(s) {
  s = String(s == null ? '' : s);
  if (s.includes('\r\n')) return '\r\n';
  if (s.includes('\r')) return '\r';
  return '\n';
}

function normalizeText(s) {
  return String(s == null ? '' : s)
    .replace(/^\uFEFF/, '')
    .replace(/\r\n?/g, '\n');
}

function applyEol(text, eol) {
  if (eol === '\r\n') return text.replace(/\n/g, '\r\n');
  if (eol === '\r') return text.replace(/\n/g, '\r');
  return text;
}

function debounce(fn, ms) {
  let t = null;
  return function (...a) {
    clearTimeout(t);
    t = setTimeout(() => fn.apply(this, a), ms);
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
  for (let i = 0; i < u.length; i += 0x8000) {
    s += String.fromCharCode.apply(null, u.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

const MIME = {
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', gif: 'image/gif',
  webp: 'image/webp', svg: 'image/svg+xml', bmp: 'image/bmp', ico: 'image/x-icon'
};

function toast(msg, type, ms) {
  const t = el('div', 'toast' + (type ? ' ' + type : ''), msg);
  $('#toasts').appendChild(t);
  setTimeout(() => { t.style.opacity = '0'; t.style.transition = 'opacity .25s'; }, (ms || 2600) - 250);
  setTimeout(() => t.remove(), ms || 2600);
}

/* хранилище настроек (Neutralino.storage или localStorage) */
async function stSet(key, value) {
  try { await NL.storage.setData(key, JSON.stringify(value)); } catch (e) {}
}
async function stGet(key) {
  try { return JSON.parse(await NL.storage.getData(key)); } catch (e) { return null; }
}

/* ============================================================
   Файлы из командной строки
   ============================================================ */
function cleanArg(arg) {
  return String(arg == null ? '' : arg).replace(/^"+|"+$/g, '').trim();
}

function getLaunchFiles() {
  const args = Array.isArray(window.NL_ARGS) ? window.NL_ARGS.map(cleanArg) : [];
  // Аргумент 0 — путь к самому exe; Neutralino-флаги начинаются с --.
  return args.slice(1).filter(a => a && !a.startsWith('--') && MD_EXT.test(a));
}

/* ============================================================
   2. Состояние
   ============================================================ */
const state = {
  tabs: [],
  active: null,
  seq: 1,
  zoom: 15,
  theme: 'day',
  autosave: false,
  recents: [],
  find: { open: false, caseSensitive: false, matches: [], idx: -1 },
  welcomeShown: false,
  sessionSaved: false,
  win: null,
  rememberPos: false,
  restorePos: false,
  openPos: {},
  cursorPos: {}
};

const workspace = $('#workspace');
const emptyState = $('#emptyState');
const tabsBar = $('#tabs');

const WELCOME = [
  '# Здравия желаю, товарищ! Это Морячок',
  '',
  'Этот файл — обычный Markdown: правьте его и сразу',
  'смотрите, как он превращается в красивый текст. Нажмите',
  'кнопку «Сплит» или «Вид» наверху.',
  '',
  '## Чем Морячок вооружён',
  '',
  '- **Вкладки** — целый экипаж файлов одновременно',
  '- **Живой предпросмотр** — Правка / Сплит / Вид',
  '- **Подсветка синтаксиса** — заголовки, ссылки и код видны как на ладони',
  '- **Поиск** — Ctrl+F, отыщет всё в любом трюме',
  '- **Вечерняя тема** — мягкий закат над Балтикой для поздней вахты',
  '',
  '## Боевая учёба',
  '',
  '1. Допишите что-нибудь после этой строки:',
  '2. Оберните слово в `**звёздочки**` — станет **жирным**',
  '3. Или сделайте [ссылку](https://example.com)',
  '',
  '### Шпаргалка клавиш',
  '',
  '| Клавиши | Действие |',
  '|---|---|',
  '| Ctrl+S | Записать в журнал |',
  '| Ctrl+F | Найти |',
  '| Ctrl+W | Закрыть вкладку |',
  '| Ctrl+колесо | Размер шрифта |',
  '',
  '> Цитата делается знаком `>` —',
  '> семь футов под килем, Markdown прекрасен.',
  '',
  '- [x] Принять вахту',
  '- [ ] Вести судовой журнал',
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
   3. Вкладки
   ============================================================ */
function newTab(opts) {
  opts = opts || {};
  const raw = opts.content !== undefined ? opts.content : '';
  const content = normalizeText(raw);
  const tab = {
    id: 't' + (state.seq++),
    path: opts.path || null,
    name: opts.name || ('новый-' + (state.seq - 1) + '.md'),
    savedContent: content,
    viewMode: opts.viewMode || 'preview',
    eol: opts.eol || detectEol(raw),
    bom: opts.bom !== undefined ? !!opts.bom : /^\uFEFF/.test(String(raw))
  };
  buildPane(tab);
  tab.el.ta.value = content;
  tab.el.hl.innerHTML = window.HL.highlight(content);
  buildTabButton(tab);
  state.tabs.push(tab);
  syncEditorMetrics(tab);
  activateTab(tab.id);
  return tab;
}

function buildTabButton(tab) {
  const b = el('button', 'tab');
  b.setAttribute('role', 'tab');
  b.innerHTML =
    '<span class="t-dot"></span>' +
    '<span class="t-name"></span>' +
    '<span class="t-close">' +
    '<svg viewBox="0 0 20 20" width="11" height="11"><path d="M4 4l12 12M16 4L4 16" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"/></svg></span>';
  b.querySelector('.t-name').textContent = tab.name;
  b.addEventListener('click', e => {
    if (e.target.closest('.t-close')) return;
    activateTab(tab.id);
  });
  b.addEventListener('mousedown', e => { if (e.button === 1) e.preventDefault(); });
  b.addEventListener('auxclick', e => { if (e.button === 1) closeTab(tab.id); });
  b.querySelector('.t-close').addEventListener('click', e => {
    e.stopPropagation();
    closeTab(tab.id);
  });
  b.addEventListener('contextmenu', e => {
    e.preventDefault();
    openTabMenu(tab, e.clientX, e.clientY);
  });
  tabsBar.appendChild(b);
  tab.tabEl = b;
  b.scrollIntoView({ block: 'nearest', inline: 'nearest' });
}

function getTab(id) { return state.tabs.find(t => t.id === id); }
function activeTab() { return getTab(state.active); }
function isDirty(t) { return t.el.ta.value !== t.savedContent; }

function activateTab(id) {
  const t = getTab(id);
  if (!t) return;
  state.active = id;
  state.tabs.forEach(x => {
    x.el.pane.classList.toggle('active', x.id === id);
    x.tabEl.classList.toggle('active', x.id === id);
  });
  document.getElementById('app').classList.add('has-tabs');
  syncModeButtons(t.viewMode);
  syncEditorMetrics(t);                     // слои подсветки не расходятся
  updateTabUI(t);
  renderPreview(t);
  updateStatus(t);
  NL.window.setTitle(t.name + ' — Морячок');
  saveSession();
  if (t.viewMode !== 'preview') t.el.ta.focus();
}

function updateTabUI(t) {
  t.tabEl.classList.toggle('dirty', isDirty(t));
  t.tabEl.querySelector('.t-name').textContent = t.name;
}

async function closeTab(id, opts) {
  const idx = state.tabs.findIndex(x => x.id === id);
  if (idx === -1) return true;
  const t = state.tabs[idx];
  if (isDirty(t) && !(opts && opts.force)) {
    activateTab(id);
    const r = await confirmUnsaved(t.name);
    if (r === 'cancel') return false;
    if (r === 'save') {
      const ok = await saveTab(t);
      if (!ok) return false;
    }
  }
  t.el.pane.remove();
  t.tabEl.remove();
  state.tabs.splice(idx, 1);
  if (!state.tabs.length) {
    document.getElementById('app').classList.remove('has-tabs');
    NL.window.setTitle('Морячок');
  } else if (state.active === id) {
    activateTab(state.tabs[Math.min(idx, state.tabs.length - 1)].id);
  }
  saveSession();
  return true;
}

/* ============================================================
   4. Редактор: панель вкладки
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
  ta.placeholder =
    '# Начните писать…\n\n**жирный**  *курсив*  `код`\n- список  > цитата  [ссылка](https://…)';
  stack.appendChild(pre);
  stack.appendChild(ta);
  wrap.appendChild(stack);
  const pw = el('div', 'preview-wrap');
  const body = el('div', 'md-body');
  pw.appendChild(body);
  pane.appendChild(wrap);
  pane.appendChild(pw);
  workspace.insertBefore(pane, emptyState);
  tab.el = { pane, ta, hl: code, pre, preview: body, pw };

  pane.classList.add('active');

  /* --- ввод текста --- */
  ta.addEventListener('input', () => {
    updateTabUI(tab);
    scheduleHl(tab);
    schedulePreview(tab);
    updateStatus(tab);
    scheduleAutosave(tab);
    saveSession();
  });

  /* --- синхронизация слоёв и предпросмотра --- */
  ta.addEventListener('scroll', () => {
    pre.scrollTop = ta.scrollTop;
    pre.scrollLeft = ta.scrollLeft;
    if (tab.viewMode === 'split') requestSync(tab);
  });

  ta.addEventListener('click', () => updateStatus(tab));
  ta.addEventListener('keyup', () => updateStatus(tab));

  ta.addEventListener('keydown', e => onEditorKey(e, tab));
}

/* Слой подсветки должен иметь ту же ширину текста, что и textarea.
   У textarea вертикальный скроллбар отнимает часть ширины, поэтому
   подгоняем ширину <pre> под clientWidth textarea, а не гадаем отступом. */
function syncEditorMetrics(tab) {
  if (!tab || !tab.el) return;
  const ta = tab.el.ta, pre = tab.el.pre;
  if (!ta || !pre) return;
  if (ta.clientWidth > 0) pre.style.width = ta.clientWidth + 'px';
  pre.scrollTop = ta.scrollTop;
  pre.scrollLeft = ta.scrollLeft;
}

/* умное продолжение списков и цитат, Tab-отступы */
function onEditorKey(e, tab) {
  const ta = e.target;
  const dispatch = () => ta.dispatchEvent(new Event('input', { bubbles: true }));

  if (e.key === 'Enter' && !e.shiftKey && !e.ctrlKey && !e.metaKey) {
    if (ta.selectionStart !== ta.selectionEnd) return;
    const pos = ta.selectionStart;
    const before = ta.value.slice(0, pos);
    const ls = before.lastIndexOf('\n') + 1;
    const line = before.slice(ls);

    let m = line.match(/^(\s*)([-*+]|(\d+)([.)]))(\s+)(\[[ xX]\]\s+)?(.*)$/);
    if (m) {
      e.preventDefault();
      const rest = m[7];
      if (rest === '') {                       // пустой пункт — выходим из списка
        ta.setRangeText('', ls, pos, 'end');
        dispatch();
        return;
      }
      let prefix = m[1];
      if (m[3] !== undefined) prefix += (parseInt(m[3], 10) + 1) + m[4];
      else prefix += m[2];
      prefix += m[5];
      if (m[6]) prefix += '[ ] ';
      ta.setRangeText('\n' + prefix, pos, pos, 'end');
      dispatch();
      return;
    }

    m = line.match(/^(\s*>)(\s?)(.*)$/);
    if (m) {
      e.preventDefault();
      if (m[3].trim() === '') {                // пустая цитата — выходим
        ta.setRangeText('', ls, pos, 'end');
        dispatch();
        return;
      }
      ta.setRangeText('\n' + m[1] + m[2], pos, pos, 'end');
      dispatch();
      return;
    }
    return;
  }

  if (e.key === 'Tab') {
    e.preventDefault();
    const s = ta.selectionStart, en = ta.selectionEnd, v = ta.value;
    if (s === en) {
      if (e.shiftKey) {
        const ls = v.lastIndexOf('\n', s - 1) + 1;
        const cut = v.slice(ls).match(/^ {1,2}/);
        if (cut) { ta.setRangeText('', ls, ls + cut[0].length, 'end'); dispatch(); }
      } else {
        ta.setRangeText('  ', s, en, 'end');
        dispatch();
      }
      return;
    }
    // многострочный отступ
    const ls = v.lastIndexOf('\n', s - 1) + 1;
    let le = v.indexOf('\n', en);
    if (le === -1) le = v.length;
    const block = v.slice(ls, le);
    const nb = block.split('\n')
      .map(l => e.shiftKey ? l.replace(/^ {1,2}/, '') : '  ' + l)
      .join('\n');
    ta.setRangeText(nb, ls, le, 'select');
    dispatch();
  }
}

/* подсветка — по кадру, чтобы не тормозить */
function scheduleHl(tab) {
  if (tab._hlPending) return;
  tab._hlPending = true;
  requestAnimationFrame(() => {
    tab._hlPending = false;
    const v = tab.el.ta.value;
    tab.el.hl.innerHTML = v.length > 200000
      ? window.MD.esc(v) + '\n'
      : window.HL.highlight(v);
    tab.el.pre.scrollTop = tab.el.ta.scrollTop;
    tab.el.pre.scrollLeft = tab.el.ta.scrollLeft;
  });
}

/* ============================================================
   5. Предпросмотр
   ============================================================ */

/* синхронизация сплита: прокрутка редактора → прокрутка предпросмотра.
   Привязываемся к заголовкам (как в VS Code), если их нет — пропорционально. */
function syncPreviewScroll(tab) {
  const ta = tab.el.ta, pw = tab.el.pw;
  if (tab.viewMode !== 'split') return;

  // индексы начала строк (кэш)
  if (tab._lsFor !== ta.value) {
    const starts = [0];
    for (let i = 0; i < ta.value.length; i++) {
      if (ta.value.charCodeAt(i) === 10) starts.push(i + 1);
    }
    tab._ls = starts;
    tab._lsFor = ta.value;
  }

  const lh = parseFloat(getComputedStyle(ta).lineHeight) || 23;
  const firstLine = Math.max(0, Math.floor((ta.scrollTop + 4) / lh));

  // ближайший заголовок над первой видимой строкой
  let hIdx = -1;
  const v = ta.value;
  for (let li = Math.min(firstLine, tab._ls.length - 1); li >= 0; li--) {
    const s = tab._ls[li];
    if (/^ {0,3}#{1,6}\s/.test(v.slice(s, s + 8))) { hIdx = li; break; }
  }

  const heads = pw.querySelectorAll('.md-body h1,.md-body h2,.md-body h3,.md-body h4,.md-body h5,.md-body h6');

  if (hIdx === -1) {
    pw.scrollTop = 0;
    return;
  }

  // сколько заголовков выше текущего — для соответствия индексов
  let countAbove = 0;
  for (let li = 0; li < hIdx; li++) {
    const s = tab._ls[li];
    if (/^ {0,3}#{1,6}\s/.test(v.slice(s, s + 8))) countAbove++;
  }

  if (countAbove < heads.length) {
    const target = heads[countAbove];
    const pr = pw.getBoundingClientRect();
    const hr = target.getBoundingClientRect();
    pw.scrollTop += hr.top - pr.top - 14;
  } else {
    const den = ta.scrollHeight - ta.clientHeight;
    const pden = pw.scrollHeight - pw.clientHeight;
    pw.scrollTop = den > 0 ? (ta.scrollTop / den) * (pden > 0 ? pden : 0) : 0;
  }
}

function requestSync(tab) {
  if (tab._syncPending) return;
  tab._syncPending = true;
  requestAnimationFrame(() => {
    tab._syncPending = false;
    syncPreviewScroll(tab);
  });
}

const schedulePreview = (() => {
  const deb = debounce(tab => renderPreview(tab), 130);
  return tab => {
    if (tab.viewMode !== 'edit') deb(tab);
  };
})();

function renderPreview(tab, force) {
  if (tab.viewMode === 'edit' && !force) return;
  const src = tab.el.ta.value;
  tab.el.preview.innerHTML = window.MD.render(src);
  localizeImages(tab);
}

async function localizeImages(tab) {
  const imgs = tab.el.preview.querySelectorAll('img');
  for (const img of imgs) {
    let src = img.getAttribute('src') || '';
    if (!src || /^(https?:|data:|#)/i.test(src)) continue;
    const p = tab.path ? joinPath(dirname(tab.path), src) : src;
    try {
      const buf = await NL.filesystem.readBinaryFile(p);
      const ext = (p.split('.').pop() || '').toLowerCase();
      img.src = 'data:' + (MIME[ext] || 'application/octet-stream') + ';base64,' +
        abToBase64(buf);
    } catch (err) {
      const box = el('span', 'md-img-miss', 'нет картинки: ' + basename(src));
      img.replaceWith(box);
    }
  }
}

/* ============================================================
   6. Файлы
   ============================================================ */
const MD_FILTERS = [
  { name: 'Markdown', extensions: ['md', 'markdown', 'mdown', 'mkd'] },
  { name: 'Текстовые файлы', extensions: ['txt'] },
  { name: 'Все файлы', extensions: ['*'] }
];

function newFile() {
  const t = newTab({ viewMode: state.tabs.length ? activeTab().viewMode : 'preview' });
  t.el.ta.focus();
}

async function openDialog() {
  let picked = [];
  try {
    const r = await NL.os.showOpenDialog('Открыть файлы Markdown', {
      filters: MD_FILTERS,
      multiSelections: true
    });
    picked = Array.isArray(r) ? r : (r && r.selectedFiles) || [];
  } catch (e) {
    toast('Не удалось открыть диалог', 'err');
    return;
  }
  for (const p of picked) await loadFile(p);
}

async function loadFile(path, opts) {
  opts = opts || {};
  const dup = state.tabs.find(t => t.path === path);
  if (dup) { activateTab(dup.id); return dup; }
  let content;
  try {
    content = await NL.filesystem.readFile(path);
  } catch (e) {
    toast('Не удалось прочитать ' + basename(path), 'err');
    return null;
  }
  addRecent(path);
  const t = newTab({
    path,
    name: basename(path),
    content,
    viewMode: opts.viewMode || (state.tabs.length ? activeTab().viewMode : 'preview')
  });
  saveSession();
  return t;
}

async function saveTab(tab, asNew) {
  if (!tab.path || asNew) {
    let p;
    try {
      p = await NL.os.showSaveDialog('Сохранить файл', {
        filters: MD_FILTERS,
        defaultPath: tab.name
      });
    } catch (e) { p = null; }
    if (!p) return false;
    tab.path = p;
    tab.name = basename(p);
  }
  try {
    const text = (tab.bom ? '\uFEFF' : '') + applyEol(tab.el.ta.value, tab.eol);
    await NL.filesystem.writeFile(tab.path, text);
  } catch (e) {
    toast('Не удалось сохранить файл', 'err');
    return false;
  }
  tab.savedContent = tab.el.ta.value;
  updateTabUI(tab);
  updateStatus(tab);
  addRecent(tab.path);
  NL.window.setTitle(tab.name + ' — Морячок');
  saveSession();
  return true;
}

function saveActive(asNew) {
  const t = activeTab();
  if (t) saveTab(t, asNew).then(ok => {
    if (ok && asNew) toast('Записано в журнал: ' + t.name, 'ok');
  });
}

const scheduleAutosave = (() => {
  const deb = debounce(tab => {
    if (state.autosave && tab.path && isDirty(tab)) saveTab(tab);
  }, 800);
  return tab => deb(tab);
})();

function addRecent(path) {
  state.recents = state.recents.filter(p => p !== path);
  state.recents.unshift(path);
  if (state.recents.length > 10) state.recents.length = 10;
  savePrefs();
}

async function openWelcome() {
  newTab({ name: 'приветствие.md', content: WELCOME, viewMode: 'preview' });
}

/* ============================================================
   7. Режимы просмотра
   ============================================================ */
function setMode(tab, mode) {
  if (!tab) return;
  tab.viewMode = mode;
  tab.el.pane.className = 'pane mode-' + mode + (tab.id === state.active ? ' active' : '');
  syncModeButtons(mode);
  syncEditorMetrics(tab);
  if (mode !== 'edit') renderPreview(tab, true);
  if (mode === 'split') requestSync(tab);
  if (mode !== 'preview') tab.el.ta.focus();
  saveSession();
}

function setModeForActive(mode) { setMode(activeTab(), mode); }

function syncModeButtons(mode) {
  document.querySelectorAll('#viewMode .sbtn').forEach(b => {
    b.classList.toggle('active', b.dataset.mode === mode);
  });
}

function cycleTab(dir) {
  if (state.tabs.length < 2) return;
  const i = state.tabs.findIndex(t => t.id === state.active);
  const n = (i + dir + state.tabs.length) % state.tabs.length;
  activateTab(state.tabs[n].id);
}

/* ============================================================
   8. Строка состояния
   ============================================================ */
function updateStatus(tab) {
  if (!tab || tab.id !== state.active) return;
  const ta = tab.el.ta;
  const v = ta.value;
  const p = ta.selectionStart;
  const before = v.slice(0, p);
  const ln = before.split('\n').length;
  const col = p - (before.lastIndexOf('\n') + 1) + 1;
  $('#stPos').textContent = 'Стр ' + ln + ' · Кол ' + col;

  const words = v.trim() ? v.trim().split(/\s+/).length : 0;
  $('#stCount').textContent =
    words + ' ' + plural(words, 'слово', 'слова', 'слов') + ' · ' +
    v.length + ' ' + plural(v.length, 'знак', 'знака', 'знаков');

  const st = $('#stSave');
  if (isDirty(tab)) {
    st.textContent = '● изменено';
    st.className = 'st-item st-save dirty';
  } else if (tab.path) {
    st.textContent = '✓ сохранено';
    st.className = 'st-item st-save saved';
  } else {
    st.textContent = 'черновик';
    st.className = 'st-item st-save';
  }

  $('#stPath').textContent = tab.path || 'нет файла';
}

/* ============================================================
   9. Поиск
   ============================================================ */
const findbar = $('#findbar');
const findInput = $('#findInput');

function openFind() {
  const t = activeTab();
  if (!t) return;
  state.find.open = true;
  findbar.classList.add('open');
  const sel = t.el.ta.value.substring(t.el.ta.selectionStart, t.el.ta.selectionEnd);
  if (sel && !sel.includes('\n')) findInput.value = sel;
  findInput.focus();
  findInput.select();
  updateFindCount();
}

function closeFind() {
  state.find.open = false;
  findbar.classList.remove('open');
  const t = activeTab();
  if (t && t.viewMode !== 'preview') t.el.ta.focus();
}

function computeMatches() {
  const t = activeTab();
  const q = findInput.value;
  if (!t || !q) { state.find.matches = []; return; }
  const hay = state.find.caseSensitive ? t.el.ta.value : t.el.ta.value.toLowerCase();
  const needle = state.find.caseSensitive ? q : q.toLowerCase();
  const res = [];
  let i = hay.indexOf(needle);
  while (i !== -1 && res.length < 9999) { res.push(i); i = hay.indexOf(needle, i + needle.length); }
  state.find.matches = res;
}

function updateFindCount() {
  computeMatches();
  const n = state.find.matches.length;
  $('#findCount').textContent = n ? (state.find.idx + 1 || '·') + '/' + n : (findInput.value ? '0' : '—');
  $('#findCase').classList.toggle('active', state.find.caseSensitive);
}

/* Прокрутка textarea к совпадению. setSelectionRange сам не двигает viewport,
   поэтому измеряем позицию символа в таком же зеркале и центрируем её. */
function revealEditorMatch(ta, start) {
  if (!ta || !ta.clientHeight || !ta.offsetParent) return;
  const cs = getComputedStyle(ta);
  const mirror = document.createElement('div');
  const props = [
    'fontFamily', 'fontSize', 'fontStyle', 'fontWeight', 'fontVariant',
    'letterSpacing', 'wordSpacing', 'lineHeight', 'textTransform', 'textIndent',
    'whiteSpace', 'overflowWrap', 'wordBreak', 'tabSize', 'direction',
    'paddingTop', 'paddingRight', 'paddingBottom', 'paddingLeft'
  ];
  for (const p of props) mirror.style[p] = cs[p];
  mirror.style.cssText += 'position:absolute;top:0;left:0;overflow:hidden;' +
    'visibility:hidden;pointer-events:none;box-sizing:border-box;';
  mirror.style.width = ta.clientWidth + 'px';
  mirror.textContent = ta.value.slice(0, start);
  const marker = document.createElement('span');
  marker.textContent = '\u200b';
  mirror.appendChild(marker);
  ta.parentElement.appendChild(mirror);

  let target;
  try {
    const lh = parseFloat(cs.lineHeight) || parseFloat(cs.fontSize) * 1.2 || 20;
    target = marker.offsetTop + lh / 2 - ta.clientHeight / 2;
  } finally {
    mirror.remove();
  }
  const max = Math.max(0, ta.scrollHeight - ta.clientHeight);
  ta.scrollTop = Math.min(max, Math.max(0, target));
}

/* Позиция символа в текстовых узлах предпросмотра */
function previewPoint(parts, offset) {
  if (!parts.length) return null;
  for (const p of parts) {
    if (offset <= p.start + p.len) {
      return { node: p.node, offset: Math.max(0, Math.min(p.len, offset - p.start)) };
    }
  }
  const last = parts[parts.length - 1];
  return { node: last.node, offset: last.len };
}

/* В предпросмотре нет привязки к исходнику: берём тот же по счёту
   фрагмент в видимом тексте. Если разметка его съела — скроллим
   пропорционально позиции в исходнике. */
function revealPreviewMatch(tab, start) {
  const pw = tab.el.pw, body = tab.el.preview;
  const q = findInput.value;
  if (!pw || !body || !q || !pw.clientHeight || pw.offsetParent === null) return;

  const parts = [];
  let text = '';
  const walker = document.createTreeWalker(body, NodeFilter.SHOW_TEXT);
  let node;
  while ((node = walker.nextNode())) {
    if (!node.nodeValue) continue;
    parts.push({ node, start: text.length, len: node.nodeValue.length });
    text += node.nodeValue;
  }

  const needle = state.find.caseSensitive ? q : q.toLowerCase();
  const hay = state.find.caseSensitive ? text : text.toLowerCase();
  const ordinal = Math.max(1, state.find.matches.indexOf(start) + 1);
  let pos = -1, from = 0;
  for (let i = 0; i < ordinal; i++) {
    pos = hay.indexOf(needle, from);
    if (pos === -1) break;
    from = pos + Math.max(1, needle.length);
  }

  if (pos === -1) {
    const max = Math.max(0, pw.scrollHeight - pw.clientHeight);
    pw.scrollTop = (start / Math.max(1, tab.el.ta.value.length)) * max;
    return;
  }

  const a = previewPoint(parts, pos);
  const b = previewPoint(parts, pos + needle.length);
  if (!a || !b) return;
  const range = document.createRange();
  range.setStart(a.node, a.offset);
  range.setEnd(b.node, b.offset);

  const rect = range.getClientRects()[0] || range.startContainer.parentElement.getBoundingClientRect();
  const box = pw.getBoundingClientRect();
  pw.scrollTop += rect.top - box.top - Math.max(12, (pw.clientHeight - rect.height) / 2);

  const sel = window.getSelection();
  if (sel) { sel.removeAllRanges(); sel.addRange(range); }
}

function findNext(dir) {
  const t = activeTab();
  if (!t || !state.find.open) return;
  computeMatches();
  const m = state.find.matches;
  if (!m.length) { state.find.idx = -1; $('#findCount').textContent = '0'; return; }
  const ta = t.el.ta;
  const from = dir > 0 ? ta.selectionEnd : ta.selectionStart - 1;
  let idx;
  if (dir > 0) {
    idx = m.findIndex(p => p >= from);
    if (idx === -1) idx = 0;
  } else {
    idx = -1;
    for (let i = m.length - 1; i >= 0; i--) { if (m[i] < from) { idx = i; break; } }
    if (idx === -1) idx = m.length - 1;
  }
  state.find.idx = idx;
  const s = m[idx], e = s + findInput.value.length;
  ta.blur();
  ta.focus();
  ta.setSelectionRange(s, e);
  updateStatus(t);
  revealEditorMatch(ta, s);
  t.el.pre.scrollTop = ta.scrollTop;
  t.el.pre.scrollLeft = ta.scrollLeft;
  if (t.viewMode === 'split') {
    requestSync(t);
    // синхронизация сплита идёт в rAF — прокрутка к совпадению должна быть после неё
    requestAnimationFrame(() => revealPreviewMatch(t, s));
  } else if (t.viewMode === 'preview') {
    revealPreviewMatch(t, s);
  }
  updateFindCount();
  findInput.focus();
}

/* ============================================================
   10. Модальные окна
   ============================================================ */
const overlay = $('#overlay');

function showModal({ title, bodyHTML, buttons }) {
  return new Promise(resolve => {
    $('#modalTitle').textContent = title;
    const body = $('#modalBody');
    body.innerHTML = bodyHTML;
    const act = $('#modalActions');
    act.innerHTML = '';
    overlay.hidden = false;
    const done = v => { overlay.hidden = true; body.innerHTML = ''; act.innerHTML = ''; resolve(v); };
    buttons.forEach(b => {
      const btn = el('button', 'btn' + (b.cls ? ' ' + b.cls : ''), b.label);
      btn.addEventListener('click', () => done(b.value));
      act.appendChild(btn);
    });
    overlay._close = () => done(null);
    const first = act.querySelector('.btn-primary') || act.querySelector('.btn');
    if (first) first.focus();
  });
}

function confirmUnsaved(name) {
  return showModal({
    title: 'Несохранённые изменения',
    bodyHTML: 'Файл <b></b> был изменён. Сохранить перед закрытием?'
      .replace('<b></b>', '<b>' + window.MD.esc(name) + '</b>'),
    buttons: [
      { label: 'Отмена', value: 'cancel' },
      { label: 'Не сохранять', value: 'discard' },
      { label: 'Сохранить', value: 'save', cls: 'btn-primary' }
    ]
  });
}

function showAbout() {
  const mascot = document.querySelector('.empty .mascot');
  const rows = [
    ['Ctrl+N / Ctrl+O', 'новый файл / открыть'],
    ['Ctrl+S / Ctrl+Shift+S', 'сохранить / сохранить как'],
    ['Ctrl+F', 'найти (Enter — дальше, Shift+Enter — назад)'],
    ['Ctrl+W', 'закрыть вкладку'],
    ['Ctrl+Tab', 'переключить вкладку'],
    ['Ctrl+1 / 2 / 3', 'правка / сплит / вид'],
    ['Ctrl+колесо', 'размер шрифта'],
    ['Tab / Shift+Tab', 'отступ в списках']
  ];
  const hot = rows.map(r =>
    '<tr><td><kbd>' + r[0] + '</kbd></td><td>' + r[1] + '</td></tr>').join('');
  showModal({
    title: 'О программе',
      bodyHTML:
      '<div class="about-hero">' +
      '<div class="mascot-wrap">' + (mascot ? mascot.outerHTML : '') + '</div>' +
      '<div class="about-name">Морячок <span style="opacity:.5">v1.1</span></div>' +
      '<div class="about-sub">судовой журнал для Markdown · ★</div></div>' +
      '<p>Просто блокнот с вкладками, который понимает Markdown: файлы лежат там, куда вы их сохранили, — никаких облаков и аккаунтов. Полный вперёд, товарищ!</p>' +
      '<table class="hotkeys">' + hot + '</table>' +
      '<p class="about-sub" style="margin-top:12px">Сделан на Neutralino.js и чистом JavaScript — ни одного лишнего мегабайта. Семь футов под килем!</p>' +
      '<p class="about-thanks">Спасибо сказать <b>@vnvax</b></p>',
    buttons: [{ label: 'Отлично', value: 'ok', cls: 'btn-primary' }]
  });
}

/* ============================================================
   11. Меню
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
    if (it.head) { menuEl.appendChild(el('div', 'mi-head', it.head)); continue; }
    const mi = el('div', 'mi' + (it.disabled ? ' disabled' : ''));
    const left = el('span', '');
    left.style.minWidth = '0';
    if (it.checked) mi.innerHTML = CHECK;
    if (it.label) {
      const lab = el('span', '', '');
      lab.textContent = it.label;
      left.appendChild(lab);
    }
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
    if (!it.disabled && it.action) {
      mi.addEventListener('click', () => { closeMenu(); it.action(); });
    }
    menuEl.appendChild(mi);
  }

  const r = menuEl.getBoundingClientRect();
  const vw = window.innerWidth, vh = window.innerHeight;
  if (x + r.width > vw - 8) x = Math.max(8, vw - r.width - 8);
  if (y + r.height > vh - 8) y = Math.max(8, y - r.height);
  menuEl.style.left = x + 'px';
  menuEl.style.top = y + 'px';

  const onDown = e => { if (!menuEl.contains(e.target)) closeMenu(); };
  const onKey = e => { if (e.key === 'Escape') closeMenu(); };
  setTimeout(() => document.addEventListener('mousedown', onDown), 0);
  document.addEventListener('keydown', onKey, true);
  menuClose = () => {
    menuEl.hidden = true;
    menuEl.innerHTML = '';
    document.removeEventListener('mousedown', onDown);
    document.removeEventListener('keydown', onKey, true);
    menuClose = null;
  };
}

function openMainMenu(anchor) {
  const r = anchor.getBoundingClientRect();
  const items = [];
  if (state.recents.length) {
    items.push({ head: 'Недавние файлы' });
    state.recents.slice(0, 7).forEach(p => {
      items.push({
        label: basename(p),
        sub: dirname(p),
        action: () => loadFile(p).then(t => {
          if (!t) { state.recents = state.recents.filter(x => x !== p); savePrefs(); }
        })
      });
    });
    items.push('-');
  }
  items.push(
    {
      label: 'Автосохранение',
      hint: state.autosave ? 'вкл' : 'выкл',
      checked: state.autosave,
      action: () => {
        state.autosave = !state.autosave;
        savePrefs();
        toast(state.autosave ? 'Автосохранение включено. Так точно!' : 'Автосохранение выключено', 'ok');
      }
    },
    {
      label: 'Запоминать, где закрылся',
      hint: state.rememberPos ? 'вкл' : 'выкл',
      checked: state.rememberPos,
      action: async () => {
        state.rememberPos = !state.rememberPos;
        if (state.rememberPos) {
          stashCursor();
          toast('Положение курсора и размер окна теперь запоминаются', 'ok');
        } else {
          state.win = null;
          state.openPos = {};
          state.cursorPos = {};
          toast('Теперь файлы всегда открываются сначала', 'ok');
        }
        await flushPositions();
      }
    },
    { label: 'Экспорт в HTML…', hint: 'готовая страница', action: exportHTML },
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
          if (t.id !== tab.id) { activateTab(tab.id); await closeTab(t.id); }
        }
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
    {
      label: 'Показать в папке',
      disabled: !tab.path,
      action: () => NL.os.open(dirname(tab.path))
    }
  ], x, y);
}

/* ============================================================
   12. Экспорт в HTML
   ============================================================ */
const EXPORT_CSS = 'body{max-width:820px;margin:40px auto;padding:0 26px;font-family:\'Segoe UI\',system-ui,sans-serif;line-height:1.7;color:#2A241B;background:#F4ECDA}h1{border-bottom:3px solid #2A241B;padding-bottom:.25em}h2{border-bottom:2.5px solid #2A241B;padding-bottom:.2em}code{background:#E9DFC6;border:2px solid #2A241B;border-radius:4px;padding:1px 5px;font-size:.88em}pre{background:#E9DFC6;border:2.5px solid #2A241B;border-radius:7px;padding:14px 17px;overflow-x:auto}pre code{border:none;background:none;padding:0}blockquote{border-left:6px solid #25448C;background:#EFE6CE;margin:.9em 0;padding:10px 18px;border-radius:0 6px 6px 0}table{border-collapse:collapse}th,td{border:2.5px solid #2A241B;padding:7px 12px}th{background:#25448C;color:#F4ECDA}img{max-width:100%;border:3px solid #2A241B;border-radius:6px}hr{border:none;border-top:3px dashed #2A241B;opacity:.5;width:55%;margin:1.6em auto}mark{background:#E5A63C;padding:0 3px}del{opacity:.55}a{color:#25448C}li.task{list-style:none;margin-left:-1.45em}input[type=checkbox]{appearance:none;width:17px;height:17px;border:2.5px solid #2A241B;border-radius:4px;vertical-align:-3px;margin-right:7px;position:relative}input[type=checkbox]:checked{background:#4E9A6A}input[type=checkbox]:checked::after{content:\'\';position:absolute;left:3.5px;top:0;width:6px;height:10px;border:solid #F4ECDA;border-width:0 3px 3px 0;transform:rotate(42deg)}';

async function exportHTML() {
  const t = activeTab();
  if (!t) return;
  let p;
  try {
    p = await NL.os.showSaveDialog('Экспорт в HTML', {
      filters: [{ name: 'HTML', extensions: ['html'] }],
      defaultPath: t.name.replace(/\.[^.]+$/, '') + '.html'
    });
  } catch (e) { p = null; }
  if (!p) return;
  const html = '<!DOCTYPE html>\n<html lang="ru">\n<head>\n<meta charset="UTF-8">\n' +
    '<meta name="viewport" content="width=device-width, initial-scale=1">\n' +
    '<title>' + window.MD.esc(t.name.replace(/\.[^.]+$/, '')) + ' — Морячок</title>\n' +
    '<style>' + EXPORT_CSS + '</style>\n</head>\n<body>\n' +
    window.MD.render(t.el.ta.value) + '\n</body>\n</html>\n';
  try {
    await NL.filesystem.writeFile(p, html);
    toast('HTML сохранён: ' + basename(p), 'ok');
  } catch (e) {
    toast('Не удалось сохранить HTML', 'err');
  }
}

/* ============================================================
   13. Настройки и сессия
   ============================================================ */
async function savePrefs() {
  return stSet('prefs', {
    theme: state.theme,
    zoom: state.zoom,
    autosave: state.autosave,
    recents: state.recents,
    welcomeShown: state.welcomeShown,
    rememberPos: state.rememberPos,
    win: state.rememberPos ? state.win : null
  });
}

/* ============================================================
   13.1 Состояние окна: первый запуск — во весь экран,
        дальше помним размер и положение
   ============================================================ */
async function restoreWindowState() {
  if (!NATIVE) return;
  const w = state.restorePos && state.win ? state.win : {};
  const hasSize = w.w >= 420 && w.h >= 320;
  const hasPos = Number.isFinite(w.x) && Number.isFinite(w.y) && w.x > -30000 && w.y > -30000;
  try {
    /* Сначала задаём «нормальные» границы окна (при hidden окно стоит в служебной
       координате), чтобы разворот/восстановление работали осмысленно. */
    await NL.window.setSize(hasSize ? { width: w.w, height: w.h } : { width: 1000, height: 640 });
    if (hasPos) await NL.window.move(w.x, w.y);
    else await NL.window.center();
  } catch (e) {}
  if (!state.win || w.max) {
    try { await NL.window.maximize(); } catch (e) {}
  }
}

async function rememberWindowState() {
  if (!NATIVE) return;
  /* Без галочки положение и размер не сохраняются. */
  if (!state.rememberPos) return;
  try {
    if (await NL.window.isMaximized()) {
      state.win = Object.assign({}, state.win || {}, { max: true });
      return;
    }
    const p = await NL.window.getPosition();
    const s = await NL.window.getSize();
    if (p && s && s.width >= 420 && s.height >= 320 &&
        Number.isFinite(p.x) && Number.isFinite(p.y) && p.x > -30000 && p.y > -30000) {
      state.win = { x: p.x, y: p.y, w: s.width, h: s.height, max: false };
    }
  } catch (e) {}
}

async function saveSessionNow() {
  const tabs = state.tabs.map(t => {
    const o = { path: t.path, name: t.name, viewMode: t.viewMode };
    if (isDirty(t) && t.el.ta.value.length < 512000) o.draft = t.el.ta.value;
    if (!t.path && isDirty(t)) o.content = t.el.ta.value;
    if (state.rememberPos) {
      o.pos = t.el.ta.selectionStart;
      o.scroll = t.el.ta.scrollTop;
    }
    return o;
  });
  state.sessionSaved = true;
  await stSet('session', { active: state.active, tabs });
}

const saveSession = debounce(saveSessionNow, 500);

/* Позицию курсора и прокрутку храним в двух слайдах: при открытии (второй
   запуск) берём позицию, которую пользователь оставил в предыдущем запуске. */
function applyOpenPosition(t, pos, scroll) {
  if (!state.rememberPos) return;
  const ta = t.el.ta;
  const p = Math.min(Math.max(0, pos || 0), ta.value.length);
  ta.setSelectionRange(p, p);
  ta.scrollTop = scroll || 0;
  t.el.pre.scrollTop = ta.scrollTop;
  updateStatus(t);
  if (t.viewMode === 'split') requestSync(t);
}

function stashCursor() {
  if (!state.rememberPos) return;
  for (const t of state.tabs) {
    state.cursorPos[t.path || t.name] = { pos: t.el.ta.selectionStart, scroll: t.el.ta.scrollTop };
  }
}

function captureOpenPositions() {
  if (!state.rememberPos) return;
  for (const t of state.tabs) {
    const key = t.path || t.name;
    const saved = state.cursorPos[key];
    if (saved) {
      state.openPos[key] = saved;
      delete state.cursorPos[key];
    }
  }
}

async function flushPositions() {
  captureOpenPositions();
  await savePrefs();
  await saveSessionNow();
}

/* Сохраняем курсор перед перезагрузкой вкладки — она происходит значимо
   реже, чем ввод, и к тому моменту позиция уже активна. */
window.addEventListener('beforeunload', () => { stashCursor(); captureOpenPositions(); });

/* Возвращает true, если сохранённая сессия существует (даже пустая: вкладки
   были закрыты пользователем и не должны восстанавливаться «сами собой»). */
async function restoreSession() {
  const s = await stGet('session');
  state.sessionSaved = !!s;
  if (!s || !Array.isArray(s.tabs)) return false;
  for (const st of s.tabs) {
    if (st.path) {
      let raw;
      try { raw = await NL.filesystem.readFile(st.path); } catch (e) { continue; }
      const disk = normalizeText(raw);
      const draft = st.draft !== undefined ? normalizeText(st.draft) : undefined;
      const hasDraft = draft !== undefined && draft !== disk;
      const t = newTab({
        path: st.path,
        name: basename(st.path),
        content: hasDraft ? draft : disk,
        eol: detectEol(raw),
        bom: /^\uFEFF/.test(String(raw)),
        viewMode: st.viewMode || 'preview'
      });
      applyOpenPosition(t, st.pos, st.scroll);
      if (hasDraft) {
        t.savedContent = disk;
        updateTabUI(t);
      }
    } else if (st.content !== undefined) {
      const t = newTab({
        name: st.name,
        content: normalizeText(st.content),
        viewMode: st.viewMode || 'preview'
      });
      t.savedContent = '';   // черновик никуда не сохранён — он «изменён»
      applyOpenPosition(t, st.pos, st.scroll);
      updateTabUI(t);
    }
  }
  if (state.tabs.length) activateTab(s.active && getTab(s.active) ? s.active : state.tabs[0].id);
  return true;
}

function applyTheme() {
  document.documentElement.dataset.theme = state.theme;
  $('#iconSun').style.display = state.theme === 'day' ? '' : 'none';
  $('#iconMoon').style.display = state.theme === 'night' ? '' : 'none';
}

function applyZoom() {
  document.documentElement.style.setProperty('--ed-font', state.zoom + 'px');
}

/* ============================================================
   14. Перетаскивание файлов
   ============================================================ */
const MD_EXT = /\.(md|markdown|mdown|mkd|txt)$/i;

async function handleDroppedPaths(paths) {
  let opened = 0;
  for (const p of paths) {
    if (MD_EXT.test(p)) { const t = await loadFile(p); if (t) opened++; }
  }
  if (!opened) toast('Перетащите .md или .txt файл', 'err');
}

function bindDnD() {
  if (NATIVE) {
    NL.events.on('filesDropped', e => {
      const d = e.detail;
      const files = Array.isArray(d) ? d : (d && d.files) || [];
      document.body.classList.remove('dragging');
      handleDroppedPaths(files);
    });
  }
  // запасной HTML5-вариант (браузер/демо)
  let depth = 0;
  window.addEventListener('dragenter', e => { e.preventDefault(); depth++; document.body.classList.add('dragging'); });
  window.addEventListener('dragleave', e => { e.preventDefault(); if (--depth <= 0) { depth = 0; document.body.classList.remove('dragging'); } });
  window.addEventListener('dragover', e => e.preventDefault());
  window.addEventListener('drop', e => {
    e.preventDefault();
    depth = 0;
    document.body.classList.remove('dragging');
    if (NATIVE) return; // в приложении работает нативное событие
    const files = Array.from(e.dataTransfer.files || []);
    let opened = 0;
    let chain = Promise.resolve();
    files.forEach(f => {
      chain = chain.then(() => new Promise(res => {
        const r = new FileReader();
        r.onload = () => {
          if (MD_EXT.test(f.name)) {
            newTab({ name: f.name, content: String(r.result), viewMode: 'preview' });
            opened++;
          }
          res();
        };
        r.onerror = res;
        r.readAsText(f);
      }));
    });
    chain.then(() => { if (!opened) toast('Перетащите .md или .txt файл', 'err'); });
  });
}

/* ============================================================
   15. Закрытие окна с проверкой несохранённого
   ============================================================ */
async function onWindowClose() {
  try {
    for (const t of [...state.tabs]) {
      if (isDirty(t)) {
        activateTab(t.id);
        const r = await confirmUnsaved(t.name);
        if (r === 'cancel') return;
        if (r === 'save') {
          const ok = await saveTab(t);
          if (!ok) return;
        }
      }
    }
  } catch (e) { /* в самом крайнем случае — просто выходим */ }
  stashCursor();
  captureOpenPositions();
  try { await rememberWindowState(); await savePrefs(); } catch (e) {}
  try { await saveSessionNow(); } catch (e) {}
  try { await NL.app.exit(); }
  catch (e) { try { await NL.app.killProcess(); } catch (e2) {} }
}

/* ============================================================
   16. Привязка событий
   ============================================================ */

let isFullScreen = false;

async function syncFullScreenUI() {
  if (!NATIVE) return;
  try { isFullScreen = !!(await NL.window.isFullScreen()); }
  catch (e) {}
  const btn = $('#btnFullscreenToolbar');
  const ia = $('#iconRestore2'), ib = $('#iconFullscreen2');
  if (ia) ia.style.display = isFullScreen ? '' : 'none';
  if (ib) ib.style.display = isFullScreen ? 'none' : '';
  if (btn) {
    btn.title = isFullScreen ? 'В оконный режим' : 'В полноэкранный режим';
    btn.setAttribute('aria-label', btn.title);
  }
}

async function toggleFullScreen() {
  if (!NATIVE) return;
  try {
    if (isFullScreen) await NL.window.exitFullScreen();
    else await NL.window.setFullScreen();
    await NL.window.focus();
  } catch (e) {}
  await syncFullScreenUI();
}

function bindUI() {
  if (NATIVE) {
    const btnFull = $('#btnFullscreenToolbar');
    if (btnFull) btnFull.addEventListener('click', toggleFullScreen);
    NL.events.on('windowFullScreenEnter', syncFullScreenUI);
    NL.events.on('windowFullScreenExit', syncFullScreenUI);
    syncFullScreenUI();
  }

  $('#btnNewTab').addEventListener('click', newFile);
  $('#btnNew').addEventListener('click', newFile);
  $('#btnOpen').addEventListener('click', openDialog);
  $('#btnSave').addEventListener('click', () => saveActive());
  $('#emptyOpen').addEventListener('click', openDialog);
  $('#emptyNew').addEventListener('click', newFile);

  document.querySelectorAll('#viewMode .sbtn').forEach(b => {
    b.addEventListener('click', () => setModeForActive(b.dataset.mode));
  });

  $('#btnFind').addEventListener('click', openFind);
  $('#btnTheme').addEventListener('click', () => {
    state.theme = state.theme === 'day' ? 'night' : 'day';
    applyTheme();
    savePrefs();
  });
  $('#btnMenu').addEventListener('click', e => {
    e.stopPropagation();
    const r = e.currentTarget.getBoundingClientRect();
    openMainMenu(e.currentTarget);
  });
  $('#mascotMini').addEventListener('click', showAbout);

  /* поиск */
  findInput.addEventListener('input', () => { state.find.idx = -1; updateFindCount(); });
  findInput.addEventListener('keydown', e => {
    if (e.key === 'Enter') { e.preventDefault(); findNext(e.shiftKey ? -1 : 1); }
    if (e.key === 'Escape') closeFind();
  });
  $('#findCase').addEventListener('click', () => {
    state.find.caseSensitive = !state.find.caseSensitive;
    state.find.idx = -1;
    updateFindCount();
  });
  $('#findPrev').addEventListener('click', () => findNext(-1));
  $('#findNextBtn').addEventListener('click', () => findNext(1));
  $('#findClose').addEventListener('click', closeFind);

  /* модальные окна */
  overlay.addEventListener('mousedown', e => { if (e.target === overlay && overlay._close) overlay._close(); });

  /* скролл вкладок колесом */
  tabsBar.addEventListener('wheel', e => {
    if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
      tabsBar.scrollLeft += e.deltaY;
      e.preventDefault();
    }
  }, { passive: false });

  /* масштаб колёсиком */
  workspace.addEventListener('wheel', e => {
    if (!e.ctrlKey) return;
    e.preventDefault();
    state.zoom = Math.max(12, Math.min(24, state.zoom + (e.deltaY < 0 ? 1 : -1)));
    applyZoom();
    savePrefsDebounced();
  }, { passive: false });

  /* ширина панелей меняется — слой подсветки подстраиваем под textarea */
  window.addEventListener('resize', () => {
    state.tabs.forEach(syncEditorMetrics);
  });

  /* выделение в редакторе — обновляем позицию */
  document.addEventListener('selectionchange', () => {
    const t = activeTab();
    if (t && document.activeElement === t.el.ta) updateStatus(t);
  });

  /* ссылки из предпросмотра — во внешний браузер */
  workspace.addEventListener('click', e => {
    const a = e.target.closest('.md-body a[href]');
    if (!a) return;
    const href = a.getAttribute('href');
    if (/^(https?:|mailto:)/i.test(href)) {
      e.preventDefault();
      if (NATIVE) NL.os.open(href);
      else window.open(href, '_blank');
    } else {
      e.preventDefault();
    }
  });
}

const savePrefsDebounced = debounce(savePrefs, 400);

/* глобальные горячие клавиши */
function bindKeys() {
  window.addEventListener('keydown', e => {
    const mod = e.ctrlKey || e.metaKey;
    const k = e.key.toLowerCase();

    if (mod && k === 'n' && !e.shiftKey) { e.preventDefault(); newFile(); }
    else if (mod && k === 'o') { e.preventDefault(); openDialog(); }
    else if (mod && k === 's' && !e.shiftKey) { e.preventDefault(); saveActive(); }
    else if (mod && k === 's' && e.shiftKey) { e.preventDefault(); saveActive(true); }
    else if (mod && k === 'f') { e.preventDefault(); state.find.open ? findNext(1) : openFind(); }
    else if (mod && k === 'w') { e.preventDefault(); const t = activeTab(); if (t) closeTab(t.id); }
    else if (mod && e.key === 'Tab') { e.preventDefault(); cycleTab(e.shiftKey ? -1 : 1); }
    else if (mod && ['1', '2', '3'].includes(e.key)) {
      e.preventDefault();
      setModeForActive(['edit', 'split', 'preview'][+e.key - 1]);
    }
    else if (e.key === 'F3') { e.preventDefault(); if (state.find.open) findNext(e.shiftKey ? -1 : 1); }
    else if (e.key === 'F11') { e.preventDefault(); toggleFullScreen(); }
    else if (e.key === 'Escape') {
      if (menuClose) closeMenu();
      else if (!overlay.hidden && overlay._close) overlay._close();
      else if (state.find.open) closeFind();
    }
  });
}

/* ============================================================
   17. Запуск
   ============================================================ */
/* Показываем окно только когда страница готова — без тёмной вспышки. */
let shown = false;
function showWindow() {
  if (shown) return;
  shown = true;
  if (!NATIVE) return;
  try { NL.window.show(); } catch (e) {}
}

async function init() {
  /* страховка: если что-то пойдёт не так, окно всё равно появится */
  setTimeout(showWindow, 2500);

  if (NATIVE) {
    NL.events.on('windowClose', onWindowClose);
    NL.events.on('openedFile', e => {
      const d = e.detail || {};
      const path = typeof d === 'string' ? d : (d.path || d.filename);
      if (path && MD_EXT.test(path)) loadFile(path);
    });
    try { NL.init(); } catch (e) {}
  } else {
    $('#stDemo').hidden = false;
  }

  const prefs = await stGet('prefs');
  if (prefs) {
    if (prefs.theme === 'night' || prefs.theme === 'day') state.theme = prefs.theme;
    if (prefs.zoom >= 12 && prefs.zoom <= 24) state.zoom = prefs.zoom;
    state.autosave = !!prefs.autosave;
    state.welcomeShown = !!prefs.welcomeShown;
    state.rememberPos = !!prefs.rememberPos;
    state.restorePos = !!prefs.rememberPos;
    if (prefs.win && typeof prefs.win === 'object') state.win = prefs.win;
    if (prefs.openPos && typeof prefs.openPos === 'object') state.openPos = prefs.openPos;
    if (Array.isArray(prefs.recents)) state.recents = prefs.recents;
  }
  applyTheme();
  applyZoom();

  bindUI();
  bindKeys();
  bindDnD();

  await restoreWindowState();


  const launchFiles = getLaunchFiles();
  const hadSession = launchFiles.length ? false : await restoreSession();
  /* Кэш позиций живёт только внутри текущего запуска: если пользователь
     закрыл вкладку, старая позиция больше не должна всплывать. */
  state.openPos = state.rememberPos ? Object.assign({}, state.openPos) : {};
  state.cursorPos = {};
  for (const p of launchFiles) await loadFile(p);
  /* Приветствие — только при самом первом запуске.
     Если пользователь закрыл все вкладки, приложение открывается пустым. */
  if (!state.tabs.length && !hadSession && !state.welcomeShown) {
    await openWelcome();
    state.welcomeShown = true;
    savePrefs();
  }

  for (const t of state.tabs) {
    const saved = state.openPos[t.path || t.name];
    applyOpenPosition(t, saved && saved.pos, saved && saved.scroll);
  }
  state.openPos = {};
  state.cursorPos = {};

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
