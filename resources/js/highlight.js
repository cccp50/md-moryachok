/* ============================================================
   МОРЯЧОК · highlight.js — подсветка Markdown в редакторе
   Слой <pre> под прозрачным <textarea>. Только цвет и фон —
   метрики шрифта не меняются, слои не расходятся.
   ============================================================ */
(function () {
'use strict';

const esc = s => s
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;');

/* инлайн-разметка внутри строки */
function inlineHl(escaped) {
  const stash = [];
  const keep = html => { stash.push(html); return '\x00' + (stash.length - 1) + '\x00'; };
  let t = escaped;

  // код-спаны прячем первыми (маркеры и пробелы сохраняем один в один)
  t = t.replace(/(``+)([\s\S]*?)\1/g, (m, f, c) =>
    keep('<span class="hl-code">' + f + c + f + '</span>'));
  t = t.replace(/`([^`\n]+)`/g, (m, c) =>
    keep('<span class="hl-code">`' + c + '`</span>'));

  // картинки и ссылки
  t = t.replace(/(!?)\[([^\]]*)\]\(([^)\s]*)\)/g, (m, bang, txt, url) => {
    if (bang) return keep('<span class="hl-marker">!' + '[' + txt + ']</span>' +
      '<span class="hl-url">(' + url + ')</span>');
    return keep('<span class="hl-link">[' + txt + ']</span>' +
      '<span class="hl-url">(' + url + ')</span>');
  });

  // выделения (звёздочки оставляем в тексте — слой подсветки обязан
  // совпадать с textarea посимвольно, иначе выделение «съезжает»)
  t = t.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<span class="hl-bold">***$1***</span>');
  t = t.replace(/\*\*([^*\n]+?)\*\*/g, '<span class="hl-bold">**$1**</span>');
  t = t.replace(/(^|[^\w*])\*([^*\n]+?)\*(?!\w)/g, '$1<span class="hl-em">*$2*</span>');
  t = t.replace(/~~([^~\n]+)~~/g, '<span class="hl-strike">~~$1~~</span>');
  t = t.replace(/==([^=\n]+)==/g, '<span class="hl-em">==$1==</span>');

  let prev;
  do { prev = t; t = t.replace(/\x00(\d+)\x00/g, (m, i) => stash[+i]); } while (t !== prev);
  return t;
}

/* полный проход по строкам */
function highlight(src) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let inFence = false;
  let inFront = false;
  let frontSeen = false;

  for (let idx = 0; idx < lines.length; idx++) {
    const line = lines[idx];
    const e = esc(line);

    // --- кодовый забор ---
    if (/^\s{0,3}(`{3,}|~{3,})/.test(line)) {
      out.push('<span class="hl-fence">' + e + '</span>');
      inFence = !inFence;
      continue;
    }
    if (inFence) {
      out.push('<span class="hl-codeblock">' + e + '</span>');
      continue;
    }

    // --- front matter (только в начале файла) ---
    if (!frontSeen && line.trim() === '---' && idx === 0) {
      inFront = true;
      frontSeen = true;
      out.push('<span class="hl-front">' + e + '</span>');
      continue;
    }
    if (inFront) {
      out.push('<span class="hl-front">' + e + '</span>');
      if (line.trim() === '---' || line.trim() === '...' || line.trim() === '') inFront = false;
      continue;
    }
    if (idx === 0) frontSeen = true;

    // --- заголовок ---
    let m = line.match(/^(\s*#{1,6})(\s+)([\s\S]*)$/);
    if (m) {
      out.push('<span class="hl-h">' + esc(m[1]) + '</span>' +
        inlineHl(esc(m[2] + m[3])));
      continue;
    }

    // --- горизонтальная линия ---
    if (/^\s{0,3}((\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/.test(line)) {
      out.push('<span class="hl-hr">' + e + '</span>');
      continue;
    }

    // --- цитата ---
    m = line.match(/^(\s*(?:>\s?)+)([\s\S]*)$/);
    if (m && line.trim() !== '' && line.trimStart().startsWith('>')) {
      out.push('<span class="hl-quote">' + esc(m[1]) + '</span>' +
        inlineHl(esc(m[2])));
      continue;
    }

    // --- пункт списка (в т.ч. чек-лист) ---
    m = line.match(/^(\s*)([-*+]|\d+[.)])(\s+)([\s\S]*)$/);
    if (m) {
      const rest = m[4];
      const task = rest.match(/^(\[[ xX]\])(\s*)([\s\S]*)$/);
      let head = '<span class="hl-marker">' + esc(m[1] + m[2]) + '</span>' + esc(m[3]);
      if (task) {
        head += '<span class="' + (task[1] !== '[ ]' ? 'hl-taskdone' : 'hl-task') + '">' +
          esc(task[1]) + '</span>' + esc(task[2]);
        out.push(head + inlineHl(esc(task[3])));
      } else {
        out.push(head + inlineHl(esc(rest)));
      }
      continue;
    }

    // --- разделитель таблицы ---
    if (line.includes('|') && line.includes('-') &&
        /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(line)) {
      out.push('<span class="hl-tbl">' + e + '</span>');
      continue;
    }

    out.push(inlineHl(e));
  }

  return out.join('\n') + '\n'; // хвостовой \n — чтобы скролл совпадал с textarea
}

window.HL = { highlight };
})();
