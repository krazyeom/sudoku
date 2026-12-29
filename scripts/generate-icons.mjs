// Draws every logo file in public/ from one definition. Run: node scripts/generate-icons.mjs
import { writeFileSync } from 'node:fs';
import sharp from 'sharp';

const BG = '#0e1118';
const FILL = { s: '#38bdf8', r: '#fb7185', c: '#ffffff', e: '#2a303d' };
const CELLS = 'sereceres';

// The mark is a 56-unit square: three 16-unit cells with 4-unit gaps.
const mark = (x, y, size, fill = FILL) => `<g transform="translate(${x} ${y}) scale(${size / 56})">${
  [...CELLS].map((kind, i) => fill[kind] ? `<rect x="${(i % 3) * 20}" y="${Math.floor(i / 3) * 20}" width="16" height="16" rx="4" fill="${fill[kind]}"/>` : '').join('')
}</g>`;
const svg = (w, h, body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}">${body}</svg>\n`;
const out = (name) => new URL(`../public/${name}`, import.meta.url).pathname;
const png = (source, w, h = w) => sharp(Buffer.from(source), { density: 72 * Math.max(1, w / 64) }).resize(w, h).png({ compressionLevel: 9 });

// On a 16px tab the cells land exactly on whole pixels: 4px cells, 1px gaps.
const favicon = svg(64, 64, `<rect width="64" height="64" rx="12" fill="${BG}"/>${mark(4, 4, 56)}`);
const icon = svg(64, 64, `<rect width="64" height="64" rx="14" fill="${BG}"/>${mark(13, 13, 38)}`);
// Full-bleed versions: the phone cuts its own corners.
const tile = svg(64, 64, `<rect width="64" height="64" fill="${BG}"/>${mark(14, 14, 36)}`);
const maskable = svg(64, 64, `<rect width="64" height="64" fill="${BG}"/>${mark(16, 16, 32)}`);
// Android status bar icons only use transparency.
const badge = svg(64, 64, mark(4, 4, 56, { s: '#fff', r: '#fff', c: '#fff' }));
const font = 'font-family="Noto Sans CJK KR, sans-serif"';
const og = svg(1200, 630, `<rect width="1200" height="630" fill="${BG}"/>${mark(120, 187, 256)}
  <text x="456" y="318" ${font} font-size="104" font-weight="700" letter-spacing="-3" fill="#fff">Sudoku Duel</text>
  <text x="460" y="396" ${font} font-size="40" fill="#9aa3b2">실시간 1대1 배틀 스도쿠</text>`);

writeFileSync(out('icon.svg'), favicon);
await Promise.all([
  png(icon, 192).toFile(out('icon-192.png')),
  png(icon, 512).toFile(out('icon-512.png')),
  png(maskable, 512).toFile(out('icon-maskable-512.png')),
  png(tile, 180).toFile(out('apple-touch-icon.png')),
  png(badge, 96).toFile(out('badge-96.png')),
  sharp(Buffer.from(og)).resize(1200, 630).png({ compressionLevel: 9 }).toFile(out('og-image.png')),
]);

// favicon.ico: a small directory followed by one PNG per size.
const sizes = [16, 32, 48];
const images = await Promise.all(sizes.map((size) => png(favicon, size).toBuffer()));
const header = Buffer.alloc(6 + 16 * sizes.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(sizes.length, 4);
let offset = header.length;
images.forEach((image, i) => {
  const at = 6 + 16 * i;
  header[at] = header[at + 1] = sizes[i];
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(image.length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += image.length;
});
writeFileSync(out('favicon.ico'), Buffer.concat([header, ...images]));
