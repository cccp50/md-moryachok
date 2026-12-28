/* ============================================================
   МОРЯЧОК · md.js — маленький рендерер Markdown
   Заголовки, списки (вложенные, чек-листы), цитаты, таблицы,
   код-блоки, картинки, ссылки, выделения. HTML-вход запрещён.
   ============================================================ */
(function () {
'use strict';

const esc = s => s
  .replace(/&/g, '&amp;')
  .replace(/</g, '&lt;')
  .replace(/>/g, '&gt;')
  .replace(/"/g, '&quot;');

const isHr = ln => /^\s{0,3}((\*\s*){3,}|(-\s*){3,}|(_\s*){3,})$/.test(ln);
const RE_UL = /^(\s*)([-*+])\s+(.*)$/;
const RE_OL = /^(\s*)(\d+)([.)])\s+(.*)$/;
const RE_TASK = /^\[([ xX])\]\s*/;
const isListLine = ln => RE_UL.test(ln) || RE_OL.test(ln);

/* ---------------- инлайн-разметка ---------------- */
function inline(raw) {
  const stash = [];
  let t = esc(raw);

  const keep = html => {
    stash.push(html);
    return '\x00' + (stash.length - 1) + '\x00';
  };

  // код-спаны `x` и ``x`` — прячем от остальной разметки
  t = t.replace(/(``+)([\s\S]*?)\1/g, (m, f, c) =>
    keep('<code>' + c.trim() + '</code>'));
  t = t.replace(/`([^`\n]+)`/g, (m, c) => keep('<code>' + c + '</code>'));

  // \* \_ \# и прочие экранированные знаки
  t = t.replace(/\\([\\*_~=\[\]()#+\-.!|>])/g, (m, c) => keep(c === '>' ? '&gt;' : c));

  // картинки ![alt](src) и ссылки [текст](url); в адресе допустимы парные скобки
  const URL = '\\((&lt;.*?&gt;|(?:[^()\\s]|\\([^()\\s]*\\))+)(?:\\s+&quot;(.*?)&quot;)?\\)';
  const unwrap = u => u.startsWith('&lt;') ? u.slice(4, -4) : u;
  const safe = u => /^\s*(javascript|vbscript|data):/i.test(u) ? '#' : u;

  t = t.replace(new RegExp('!\\[([^\\]]*)\\]' + URL, 'g'), (m, alt, src, title) =>
    keep('<img src="' + unwrap(src) + '" alt="' + alt + '"' +
      (title ? ' title="' + title + '"' : '') + '>'));

  t = t.replace(new RegExp('\\[([^\\]]*)\\]' + URL, 'g'), (m, txt, url, title) => {
    const href = safe(unwrap(url));
    return keep('<a href="' + href + '"' + (title ? ' title="' + title + '"' : '') + '>' +
      (txt ? emphasis(txt) : href) + '</a>');
  });

  // голые адреса http(s)://…
  t = t.replace(/(^|[\s(])(&lt;)?(https?:\/\/[^\s<\x00]+?)(&gt;)?(?=[.,;:!?)]*(\s|$))/g,
    (m, pre, lt, url, gt) => pre + keep('<a href="' + url + '">' + url + '</a>'));

  t = emphasis(t);

  // возвращаем защищённые фрагменты (вложенность ссылок/картинок)
  let prev;
  do { prev = t; t = t.replace(/\x00(\d+)\x00/g, (m, i) => stash[+i]); } while (t !== prev);
  return t;
}

function emphasis(t) {
  // ***жирный курсив*** / ___жирный курсив___
  t = t.replace(/\*\*\*([^*\n]+)\*\*\*/g, '<strong><em>$1</em></strong>');
  t = t.replace(/___([^_\n]+)___/g, '<strong><em>$1</em></strong>');
  // **жирный**
  t = t.replace(/\*\*([^*\n]+?)\*\*/g, '<strong>$1</strong>');
  t = t.replace(/(^|[^\p{L}\p{N}_])__([^_\n]+?)__(?![\p{L}\p{N}_])/gu, '$1<strong>$2</strong>');
  // *курсив*
  t = t.replace(/(^|[^\w*])\*(?!\s)([^*\n]+?)(?<!\s)\*(?!\w)/g, '$1<em>$2</em>');
  t = t.replace(/(^|[^\p{L}\p{N}_])_(?!\s)([^_\n]+?)(?<!\s)_(?![\p{L}\p{N}_])/gu, '$1<em>$2</em>');
  // ~~зачёркнутый~~
  t = t.replace(/~~([^~\n]+)~~/g, '<del>$1</del>');
  // ==подсветка==
  t = t.replace(/==([^=\n]+)==/g, '<mark>$1</mark>');

  return t;
}

/* ---------------- списки ---------------- */
function parseListBlock(lines) {
  let html = '';
  const stack = [];
  let opened = false;
  let pending = [];

  const indentOf = s => (s.match(/^\s*/) || [''])[0].replace(/\t/g, '    ').length;
  const closeTo = depth => {
    while (stack.length > depth) html += '</li></' + stack.pop().tag + '>';
  };

  for (const line of lines) {
    const mu = line.match(RE_UL);
    const mo = mu ? null : line.match(RE_OL);
    const m = mu || mo;
    const ol = !!mo;

    if (!m) {
      // продолжение текста предыдущего пункта
      if (opened) pending.push(line.replace(/^\s{0,4}/, ''));
      continue;
    }

    if (pending.length) {
      if (html && !/<li>$/.test(html)) html += ' ';
      html += inline(pending.join(' ').trim());
      pending = [];
    }

    const depth = Math.floor(indentOf(m[1]) / 2);
    const rest = ol ? m[4] : m[3];
    const task = rest.match(RE_TASK);
    const liOpen = task ? '<li class="task">' : '<li>';

    if (!opened) {
      const tag = ol ? 'ol' : 'ul';
      const start = ol && +m[2] !== 1 ? ' start="' + m[2] + '"' : '';
      html += '<' + tag + start + '>' + liOpen;
      stack.push({ tag });
      opened = true;
    } else if (depth + 1 > stack.length) {
      const tag = ol ? 'ol' : 'ul';
      const start = ol && +m[2] !== 1 ? ' start="' + m[2] + '"' : '';
      html += '<' + tag + start + '>' + liOpen;
      stack.push({ tag });
    } else {
      closeTo(depth + 1);
      const wantTag = ol ? 'ol' : 'ul';
      if (stack.length === depth + 1 && stack[stack.length - 1].tag !== wantTag) {
        // смена типа списка на том же уровне
        closeTo(0);
        html += '<' + wantTag + '>' + liOpen;
        stack.push({ tag: wantTag });
      } else {
        html += '</li>' + liOpen;
      }
    }

    if (task) {
      html += '<input type="checkbox" disabled' +
        (task[1] !== ' ' ? ' checked' : '') + '>' + inline(rest.slice(task[0].length));
    } else {
      html += inline(rest);
    }
  }

  if (pending.length) {
    if (html && !/<li>$/.test(html)) html += ' ';
    html += inline(pending.join(' ').trim());
  }
  while (stack.length) html += '</li></' + stack.pop().tag + '>';
  return opened ? html : null;
}

/* ---------------- таблицы ---------------- */
function splitRow(line) {
  let s = line.trim();
  if (s.startsWith('|')) s = s.slice(1);
  if (s.endsWith('|') && !s.endsWith('\\|')) s = s.slice(0, -1);
  return s.split(/(?<!\\)\|/).map(c => c.trim());
}
function isTableSep(line) {
  if (!line.includes('-') || !line.includes('|')) return false;
  return /^\s*\|?\s*:?-{1,}:?\s*(\|\s*:?-{1,}:?\s*)*\|?\s*$/.test(line);
}

/* ---------------- основной проход ---------------- */
function blocks(src) {
  const lines = String(src).replace(/\r\n?/g, '\n').split('\n');
  const out = [];
  let i = 0;

  // YAML front matter
  if (lines[0] !== undefined && lines[0].trim() === '---') {
    let j = 1;
    while (j < lines.length && lines[j].trim() !== '---') j++;
    if (j < lines.length) {
      out.push('<pre class="md-front"><code>' +
        esc(lines.slice(1, j).join('\n')) + '</code></pre>');
      i = j + 1;
    }
  }

  const isBlockStart = (ln, next) =>
    /^\s*$/.test(ln) ||
    /^\s{0,3}#{1,6}\s/.test(ln) ||
    /^\s{0,3}(```|~~~)/.test(ln) ||
    /^\s*>/.test(ln) ||
    isListLine(ln) ||
    isHr(ln) ||
    (ln.includes('|') && next !== undefined && isTableSep(next));

  while (i < lines.length) {
    const line = lines[i];

    if (/^\s*$/.test(line)) { i++; continue; }

    // код-блок
    let m = line.match(/^\s{0,3}(`{3,}|~{3,})\s*([^\s`]*)[^`]*$/);
    if (m) {
      const fence = m[1][0].repeat(m[1].length);
      const lang = m[2] || '';
      let j = i + 1;
      const buf = [];
      while (j < lines.length && !new RegExp('^\\s{0,3}' + fence + m[1][0] + '*\\s*$').test(lines[j])) {
        buf.push(lines[j]); j++;
      }
      out.push('<pre><code' + (lang ? ' class="lang-' + esc(lang) + '"' : '') + '>' +
        esc(buf.join('\n')) + '</code></pre>');
      i = j + 1;
      continue;
    }

    // заголовок
    m = line.match(/^\s{0,3}(#{1,6})\s+(.*?)\s*#*\s*$/);
    if (m) {
      out.push('<h' + m[1].length + '>' + inline(m[2]) + '</h' + m[1].length + '>');
      i++; continue;
    }

    // горизонтальная линия
    if (isHr(line)) { out.push('<hr>'); i++; continue; }

    // цитата
    if (/^\s*>/.test(line)) {
      const buf = [];
      while (i < lines.length && /^\s*>/.test(lines[i])) {
        buf.push(lines[i].replace(/^\s*>\s?/, ''));
        i++;
      }
      out.push('<blockquote>' + render(buf.join('\n')) + '</blockquote>');
      continue;
    }

    // таблица
    if (line.includes('|') && i + 1 < lines.length && isTableSep(lines[i + 1])) {
      const head = splitRow(line);
      const align = splitRow(lines[i + 1]).map(c => {
        const l = c.startsWith(':'), r = c.endsWith(':');
        return l && r ? 'center' : r ? 'right' : l ? 'left' : '';
      });
      let j = i + 2;
      const rows = [];
      while (j < lines.length && lines[j].includes('|') && lines[j].trim() !== '') {
        rows.push(splitRow(lines[j])); j++;
      }
      let tbl = '<table><thead><tr>';
      head.forEach((c, k) => {
        tbl += '<th' + (align[k] ? ' style="text-align:' + align[k] + '"' : '') + '>' +
          inline(c) + '</th>';
      });
      tbl += '</tr></thead><tbody>';
      rows.forEach(r => {
        tbl += '<tr>';
        for (let k = 0; k < head.length; k++) {
          tbl += '<td' + (align[k] ? ' style="text-align:' + align[k] + '"' : '') + '>' +
            inline(r[k] === undefined ? '' : r[k]) + '</td>';
        }
        tbl += '</tr>';
      });
      out.push(tbl + '</tbody></table>');
      i = j;
      continue;
    }

    // список
    if (isListLine(line)) {
      const buf = [];
      let j = i;
      while (j < lines.length) {
        const ln = lines[j];
        if (isListLine(ln)) { buf.push(ln); j++; continue; }
        if (ln.trim() === '') {
          if (j + 1 < lines.length && (isListLine(lines[j + 1]) || /^\s{2,}\S/.test(lines[j + 1]))) {
            buf.push(''); j++; continue;
          }
          break;
        }
        if (/^\s{2,}\S/.test(ln)) { buf.push(ln); j++; continue; }
        break;
      }
      const res = parseListBlock(buf);
      if (res) { out.push(res); i = j; continue; }
    }

    // абзац
    const buf = [line];
    let j = i + 1;
    while (j < lines.length && !isBlockStart(lines[j], lines[j + 1])) {
      buf.push(lines[j]); j++;
    }
    // жёсткий перенос: два пробела в конце строки
    const para = buf.join('\n');
    out.push('<p>' + inline(para)
      .replace(/ {2,}\n/g, '<br>\n')
      .replace(/\n/g, ' ') + '</p>');
    i = j;
  }

  return out;
}

const render = src => blocks(src).join('\n');

window.MD = { render, blocks, inline, esc, isTableSep };
})();
