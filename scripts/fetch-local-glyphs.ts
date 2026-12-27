import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const GLYPHS_DIR = path.resolve(__dirname, '../client/public/glyphs');

const FONTS = ['Noto Sans Regular', 'Noto Sans Medium'];
const RANGES = [
  '0-255',
  '256-511',
  '512-767',
  '768-1023',
  '2304-2559', // Devanagari (Hindi / Dogri)
  '8192-8447', // General Punctuation
];

const BASE_URL = 'https://protomaps.github.io/basemaps-assets/fonts';

async function main() {
  for (const font of FONTS) {
    const fontDir = path.join(GLYPHS_DIR, font);
    fs.mkdirSync(fontDir, { recursive: true });

    for (const range of RANGES) {
      const url = `${BASE_URL}/${encodeURIComponent(font)}/${range}.pbf`;
      const outPath = path.join(fontDir, `${range}.pbf`);
      const res = await fetch(url);
      if (!res.ok) {
        throw new Error(`Failed to fetch glyph ${url}: HTTP ${res.status}`);
      }
      const buf = Buffer.from(await res.arrayBuffer());
      fs.writeFileSync(outPath, buf);
      console.log(`[Glyphs] Saved ${font}/${range}.pbf (${(buf.length / 1024).toFixed(1)} KB)`);
    }
  }
}

main().catch((err) => {
  console.error('[Glyphs] Error:', err);
  process.exit(1);
});
