/* ============================================================
   МОРЯЧОК · highlight.js — подсветка Markdown в редакторе
   Слой <pre> под прозрачным <textarea>: по одному <div> на строку.
   При наборе переписываются только изменившиеся строки.
   Только цвет и фон — метрики шрифта не меняются.
   ============================================================ */
(function () {
'use strict';

const esc = s => s
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

const cache = new Map();

/* инлайн-разметка внутри строки (на входе — сырой текст) */
function inlineHl(raw) {
  const hit = cache.get(raw);
  if (hit !== undefined) return hit;

  const stash = [];
  const keep = html => { stash.push(html); return '\x00' + (stash.length - 1) + '\x00'; };
  let t = esc(raw);

  /* код-спаны прячем первыми (маркеры и пробелы сохраняем один в один) */
  t = t.replace(/(``+)([\s\S]*?)\1/g, (m, f, c) =>
    keep('<span class="hl-code">' + f + c + f + '</span>'));
  t = t.replace(/`([^`]+)`/g, (m, c) =>
    keep('<span class="hl-code">`' + c + '`</span>'));

  t = t.replace(/(!?)\[([^\]]*)\]\(([^)]*)\)/g, (m, bang, txt, url) =>
    keep('<span class="' + (bang ? 'hl-marker' : 'hl-link') + '">' + bang + '[' + txt + ']</span>' +
      '<span class="hl-url">(' + url + ')</span>'));

  /* звёздочки остаются в тексте — слой обязан совпадать посимвольно */
  t = t.replace(/\*\*\*([^*]+)\*\*\*/g, '<span class="hl-bold">***$1***</span>');
  t = t.replace(/\*\*([^*]+?)\*\*/g, '<span class="hl-bold">**$1**</span>');
  t = t.replace(/(^|[^\w*])\*([^*]+?)\*(?!\w)/g, '$1<span class="hl-em">*$2*</span>');
  t = t.replace(/~~([^~]+)~~/g, '<span class="hl-strike">~~$1~~</span>');
  t = t.replace(/==([^=]+)==/g, '<span class="hl-em">==$1==</span>');

  let prev;
  do { prev = t; t = t.replace(/\x00(\d+)\x00/g, (m, i) => stash[+i]); } while (t !== prev);

  if (cache.size > 20000) cache.clear();
  cache.set(raw, t);
  return t;
}

const span = (cls, raw) => '<span class="' + cls + '">' + esc(raw) + '</span>';

/* HTML для каждой строки исходника */
function lines(src) {
  const list = String(src).split('\n');
  const out = new Array(list.length);
  let fence = null;                 // открытый кодовый забор
  let front = false;

  if (list[0].trim() === '---') {
    for (let i = 1; i < list.length; i++) {
      if (list[i].trim() === '---') { front = true; break; }
    }
  }

  for (let i = 0; i < list.length; i++) {
    const line = list[i];
    let m;

    if (front) {
      out[i] = span('hl-front', line);
      if (i > 0 && line.trim() === '---') front = false;
      continue;
    }
    if (fence) {
      const close = line.trim();
      const isClose = close.startsWith(fence) && !close.replace(new RegExp('\\' + fence[0], 'g'), '');
      out[i] = span(isClose ? 'hl-fence' : 'hl-codeblock', line);
      if (isClose) fence = null;
      continue;
    }
    if ((m = line.match(/^\s{0,3}(`{3,}|~{3,})/))) {
      fence = m[1];
      out[i] = span('hl-fence', line);
      continue;
    }
    if ((m = line.match(/^(\s{0,3}#{1,6})(\s[\s\S]*)$/))) {
      out[i] = span('hl-h', m[1]) + inlineHl(m[2]);
      continue;
    }
    if (/^\s{0,3}((\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/.test(line)) {
      out[i] = span('hl-hr', line);
      continue;
    }
    if ((m = line.match(/^(\s*>(?:\s?>)*\s?)([\s\S]*)$/))) {
      out[i] = span('hl-quote', m[1]) + inlineHl(m[2]);
      continue;
    }
    if ((m = line.match(/^(\s*)([-*+]|\d+[.)])(\s+)([\s\S]*)$/))) {
      let head = span('hl-marker', m[1] + m[2]) + m[3];
      const task = m[4].match(/^(\[[ xX]\])([\s\S]*)$/);
      out[i] = task
        ? head + span(task[1] !== '[ ]' ? 'hl-taskdone' : 'hl-task', task[1]) + inlineHl(task[2])
        : head + inlineHl(m[4]);
      continue;
    }
    if (line.includes('|') && line.includes('-') && /^[\s|:-]+$/.test(line)) {
      out[i] = span('hl-tbl', line);
      continue;
    }
    out[i] = inlineHl(line);
  }
  return out;
}

/* обновляет только изменившиеся строки внутри контейнера */
function paint(box, src, prev) {
  const next = lines(src);
  const old = prev || [];
  if (!prev) box.textContent = '';
  let a = 0;
  const max = Math.min(old.length, next.length);
  while (a < max && old[a] === next[a]) a++;
  let b = 0;
  while (b < max - a && old[old.length - 1 - b] === next[next.length - 1 - b]) b++;

  for (let i = old.length - b - 1; i >= a; i--) box.children[i].remove();
  if (next.length - b > a) {
    const tpl = document.createElement('template');
    tpl.innerHTML = next.slice(a, next.length - b)
      .map(h => '<div>' + (h || '<br>') + '</div>').join('');
    box.insertBefore(tpl.content, box.children[a] || null);
  }
  return next;
}

window.HL = { lines, paint };
})();
