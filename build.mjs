// Gera dist/deriva-estelar.html: o jogo inteiro em um só arquivo, com CSS e JS embutidos.
// Uso: node build.mjs
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const read = p => readFileSync(join(root, p), 'utf8');

let html = read('index.html');

html = html.replace(/<link rel="stylesheet" href="(css\/[^"]+)">/g, (_, href) => `<style>\n${read(href)}\n</style>`);
html = html.replace(/<script src="(js\/[^"]+)"><\/script>/g, (_, src) => {
  const code = read(src);
  if (code.includes('</script')) throw new Error(`${src} contém "</script"`);
  return `<script>\n${code}\n</script>`;
});

// A página publicada recebe o esqueleto (doctype, head, body e charset) do host.
html = html
  .replace(/<!doctype html>\s*/i, '')
  .replace(/<\/?html[^>]*>\s*/gi, '')
  .replace(/<\/?head>\s*/gi, '')
  .replace(/<\/?body>\s*/gi, '')
  .replace(/<meta charset="utf-8">\s*/i, '');

mkdirSync(join(root, 'dist'), { recursive: true });
const out = join(root, 'dist', 'deriva-estelar.html');
writeFileSync(out, html);
console.log(`dist/deriva-estelar.html · ${(html.length / 1024).toFixed(1)} KB`);
