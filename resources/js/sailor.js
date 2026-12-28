/* ============================================================
   МОРЯЧОК · sailor.js — матрос-балтиец
   Лицо и волосы — из набора Avataaars (Пабло Стэнли, avataaars.com,
   свободно для личного и коммерческого использования).
   Бескозырка, гюйс и тельняшка нарисованы для Морячка.
   ============================================================ */
(function () {
'use strict';

const HEAD = "<path d=\"M132 36a56 56 0 0 0-56 56v6.17A12 12 0 0 0 66 110v14a12 12 0 0 0 10.3 11.88 56.04 56.04 0 0 0 31.7 44.73v18.4h-4a72 72 0 0 0-72 72v9h200v-9a72 72 0 0 0-72-72h-4v-18.39a56.04 56.04 0 0 0 31.7-44.73A12 12 0 0 0 198 124v-14a12 12 0 0 0-10-11.83V92a56 56 0 0 0-56-56Z\" fill=\"#edb98a\"/><path d=\"M108 180.61v8a55.79 55.79 0 0 0 24 5.39c8.59 0 16.73-1.93 24-5.39v-8a55.79 55.79 0 0 1-24 5.39 55.79 55.79 0 0 1-24-5.39Z\" fill=\"#000\" fill-opacity=\".1\"/>";
const FACE = "<g transform=\"translate(78 134)\"><path d=\"M40 16c0 5.37 6.16 9 14 9s14-3.63 14-9c0-1.1-.95-2-2-2-1.3 0-1.87.9-2 2-1.24 2.94-4.32 4.72-10 5-5.68-.28-8.76-2.06-10-5-.13-1.1-.7-2-2-2-1.05 0-2 .9-2 2Z\" fill=\"#000\" fill-opacity=\".6\"/></g><g transform=\"translate(104 122)\"><path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M16 8c0 4.42 5.37 8 12 8s12-3.58 12-8\" fill=\"#000\" fill-opacity=\".16\"/></g><g transform=\"translate(76 90)\"><g class=\"sl-eyes\"><path d=\"M36 22a6 6 0 1 1-12 0 6 6 0 0 1 12 0ZM88 22a6 6 0 1 1-12 0 6 6 0 0 1 12 0Z\" fill=\"#000\" fill-opacity=\".6\"/></g></g><g transform=\"translate(76 82)\"><path d=\"M26.55 6.15c-5.8.27-15.2 4.49-14.96 10.34.01.18.3.27.43.12 2.76-2.96 22.32-5.95 29.2-4.36.64.14 1.12-.48.72-.93-3.43-3.85-10.2-5.43-15.4-5.18ZM86.45 6.15c5.8.27 15.2 4.49 14.96 10.34-.01.18-.3.27-.43.12-2.76-2.96-22.32-5.95-29.2-4.36-.64.14-1.12-.48-.72-.93 3.43-3.85 10.2-5.43 15.4-5.18Z\" fill-rule=\"evenodd\" clip-rule=\"evenodd\" fill=\"#000\" fill-opacity=\".6\"/></g><g transform=\"translate(-1)\"><path fill-rule=\"evenodd\" clip-rule=\"evenodd\" d=\"M180.15 39.92c-2.76-2.82-5.96-5.21-9.08-7.61-.69-.53-1.39-1.05-2.06-1.6-.15-.12-1.72-1.24-1.9-1.66-.45-.99-.19-.22-.12-1.4.08-1.5 3.13-5.73.85-6.7-1-.43-2.8.7-3.75 1.08a59.56 59.56 0 0 1-5.73 1.9c.93-1.85 2.7-5.57-.63-4.58-2.6.78-5.03 2.77-7.64 3.7.86-1.4 4.32-5.8 1.2-6.05-.98-.07-3.8 1.75-4.86 2.14a55.81 55.81 0 0 1-9.63 2.51c-11.2 2.02-24.3 1.45-34.65 6.54-8 3.93-15.88 10.03-20.5 17.8-4.44 7.48-6.1 15.67-7.03 24.25-.69 6.3-.74 12.8-.42 19.12.1 2.07.34 11.61 3.34 8.72 1.5-1.44 1.49-7.25 1.87-9.22.75-3.91 1.47-7.85 2.72-11.64 2.2-6.68 4.81-13.8 10.3-18.4 3.53-2.94 6.01-6.93 9.39-9.9 1.51-1.35.36-1.2 2.8-1.03 1.63.12 3.28.16 4.92.2 3.8.1 7.6.08 11.4.1 7.64 0 15.25.12 22.89-.28 3.4-.18 6.8-.28 10.18-.6 1.9-.17 5.25-1.38 6.8-.45 1.43.84 2.91 3.61 3.94 4.75 2.41 2.67 5.3 4.72 8.12 6.92 5.9 4.57 8.87 10.33 10.66 17.48 1.79 7.13 1.29 13.75 3.5 20.76.38 1.24 1.4 3.36 2.67 1.46.24-.36.18-2.3.18-3.42 0-4.52 1.14-7.91 1.13-12.46-.06-13.83-.5-31.87-10.85-42.44Z\" fill=\"#724133\"/></g><g transform=\"translate(49 72)\"></g><g transform=\"translate(62 42)\"></g>";

const NAVY = '#1C2746', BLUE = '#3D74C4', WHITE = '#F7F5EF', BLACK = '#15171F',
      GOLD = '#D9B36C', RED = '#C73E45';

const anchor = (x, y, s) =>
  '<g transform="translate(' + x + ' ' + y + ') scale(' + s + ')" fill="none" stroke="' + GOLD +
  '" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><circle cy="-9" r="2.8"/>' +
  '<path d="M0 -6V10M-6 -2H6M-9 3Q-7 10 0 10Q7 10 9 3"/></g>';

const star = (cx, cy, r) => {
  let d = '';
  for (let i = 0; i < 10; i++) {
    const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? r * .42 : r;
    d += (i ? 'L' : 'M') + (cx + k * Math.cos(a)).toFixed(1) + ' ' + (cy + k * Math.sin(a)).toFixed(1);
  }
  return '<path d="' + d + 'Z" fill="' + RED + '" stroke="' + GOLD + '" stroke-width="1.2" stroke-linejoin="round"/>';
};

/* ленты бескозырки за спиной */
const ribbons = () =>
  '<g class="sl-ribbons" stroke="#4B5474" stroke-width="1">' +
    '<path d="M194 66C222 82 214 132 244 178L228 180L222 194C200 150 204 104 184 82Z" fill="' + BLACK + '"/>' +
    '<path d="M196 62C236 70 228 118 266 150L250 156L250 170C216 146 218 96 188 82Z" fill="#232734"/>' +
    anchor(248, 148, .6) + anchor(226, 170, .7) +
  '</g>';

/* завиток внутри уха, чтобы уши не читались как щёки */
const ears = () => {
  const ear = '<path d="M86.5 106C78 101 76.5 115 82 120C84 122 84.5 125 87 126M82 110C85 110 86 113 84.5 116" fill="none" stroke="#9A5B34" stroke-opacity=".55" stroke-width="2.2" stroke-linecap="round"/>';
  return ear + '<g transform="matrix(-1 0 0 1 280 0)">' + ear + '</g>';
};

/* фланелевка, тельняшка и гюйс (координаты набора, ось — x=132) */
function uniform(id) {
  let stripes = '';
  for (let y = 206; y < 270; y += 11) stripes += '<rect x="96" y="' + y + '" width="72" height="5.5" fill="#2E4C86"/>';
  const side = '<path d="M104 197L132 252L124 262C98 251 74 232 64 213C74 203 88 198 104 197Z" fill="' + BLUE + '"/>' +
    '<path d="M71 212Q89 236 122 254M76 208Q93 230 123 247M82 205Q98 224 125 241" fill="none" stroke="' + WHITE + '" stroke-width="1.8"/>';
  return '<path d="M32 280V271C32 231.2 64.2 199 104 199H160C199.8 199 232 231.2 232 271V280Z" fill="' + NAVY + '"/>' +
    '<clipPath id="slv' + id + '"><path d="M104 197Q132 216 160 197L132 252Z"/></clipPath>' +
    '<g clip-path="url(#slv' + id + ')"><rect x="96" y="190" width="72" height="70" fill="' + WHITE + '"/>' + stripes + '</g>' +
    side + '<g transform="matrix(-1 0 0 1 264 0)">' + side + '</g>';
}

/* бескозырка (координаты холста, ось — x=140) */
const cap = (id, text) =>
  '<g class="sl-cap">' +
    '<path d="M60 44C60 24 98 14 140 14S220 24 220 44C220 53 204 61 192 63H88C76 61 60 53 60 44Z" fill="' + WHITE + '"/>' +
    '<path d="M61 46C76 58 108 54 140 54S204 58 219 46C217 56 201 62 192 63H88C79 62 63 56 61 46Z" fill="#D9D5C9"/>' +
    '<path d="M82 56Q140 45 198 56L196 82Q140 70 84 82Z" fill="' + BLACK + '"/>' +
    (text ? '<path id="slb' + id + '" d="M85 73.5Q140 62 195 73.5" fill="none"/>' +
      '<text font-family="Georgia,\'Times New Roman\',serif" font-size="9.6" font-weight="700" letter-spacing=".25" fill="' + GOLD + '">' +
      '<textPath href="#slb' + id + '" startOffset="50%" text-anchor="middle" textLength="106" lengthAdjust="spacingAndGlyphs">БАЛТИЙСКИЙ ФЛОТ</textPath></text>' : '') +
    star(140, 36, 11) +
  '</g>';

let copies = 0;                      // у каждой копии свои id внутри SVG

function full() {
  const id = ++copies;
  return '<svg class="sailor" viewBox="12 6 256 274" aria-hidden="true">' +
    ribbons() +
    '<g transform="translate(8)">' + HEAD + uniform(id) + FACE + '</g>' +
    ears() + cap(id, true) +
    '</svg>';
}

/* только голова — для строки состояния */
function mini() {
  const id = ++copies;
  return '<svg class="sailor-mini" viewBox="56 10 168 168" aria-hidden="true">' +
    '<g transform="translate(8)">' + HEAD + FACE + '</g>' + cap(id, false) + '</svg>';
}

window.SAILOR = { full, mini };
})();
