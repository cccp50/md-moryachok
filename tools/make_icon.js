const fs = require('fs');
const png2icons = require('png2icons');

const src = 'resources/icons/appIcon.png';
const out = 'resources/icons/moryachok.ico';
const ico = png2icons.createICO(fs.readFileSync(src), png2icons.HERMITE, 0, true, true);
fs.writeFileSync(out, ico);
console.log(`Wrote ${out} (${ico.length} bytes)`);
