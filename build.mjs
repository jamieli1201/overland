// Packs everything into one file you can open anywhere: dist/index.html
import { build } from 'esbuild';
import fs from 'node:fs';
const opt = { bundle: true, minify: !process.argv.includes('--dev'), write: false, format: 'iife', target: 'es2022', legalComments: 'none' };
const text = async (entry, extra = {}) => (await build({ ...opt, ...extra, entryPoints: [entry] })).outputFiles[0].text;
const js = await text('src/main.js'), worker = await text('src/prores.worker.js');
const font = (w, r, set) => `@font-face{font-family:Inter;font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${fs.readFileSync(`node_modules/@fontsource/inter/files/inter-${set}-${w}-normal.woff2`, 'base64')}) format("woff2");unicode-range:${r}}`;
const LATIN = 'U+0000-00FF,U+0131,U+0152-0153,U+02BB-02BC,U+02C6,U+02DA,U+02DC,U+2000-206F,U+20AC,U+2122', EXT = 'U+0100-0130,U+0132-0151,U+0154-02BA,U+1E00-1EFF';
const css = [400, 500, 600].map((w) => font(w, LATIN, 'latin')).join('') + font(600, EXT, 'latin-ext') + fs.readFileSync('node_modules/maplibre-gl/dist/maplibre-gl.css', 'utf8') + (await build({ ...opt, entryPoints: ['src/style.css'] })).outputFiles[0].text;
// The licenses of everything packed inside travel with the file.
const licenses = ['three', 'maplibre-gl', '@mapbox/vector-tile', '@mapbox/point-geometry', 'pbf', 'mediabunny', '@fontsource/inter'].map((p) => {
  const dir = `node_modules/${p}/`, { version, license } = JSON.parse(fs.readFileSync(dir + 'package.json')), file = fs.readdirSync(dir).find((f) => /^licen[sc]e/i.test(f));
  const text = license === 'MPL-2.0' ? 'Used unmodified. Source: https://github.com/Vanilagy/mediabunny\nLicense: https://mozilla.org/MPL/2.0/' : file ? fs.readFileSync(dir + file, 'utf8').trim() : '';
  return `${p} ${version} (${license})\n\n${text}`;
}).join('\n\n----\n\n').replace(/--+!?>/g, '');
const safe = (s) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');
const html = fs.readFileSync('src/index.html', 'utf8')
  .replace('/*CSS*/', () => css)
  .replace('/*WORKER*/', () => 'window.PRORES_WORKER=' + safe(JSON.stringify(worker)))
  .replace('/*JS*/', () => safe(js))
  + `<!--\nOverland, MIT License, ${fs.readFileSync('LICENSE', 'utf8').match(/Copyright.*/)[0]}\n\nIt includes these libraries:\n\n${licenses}\n-->\n`;
fs.mkdirSync('dist', { recursive: true });
fs.writeFileSync('dist/index.html', html);
console.log('dist/index.html', (html.length / 1e6).toFixed(2), 'MB');
