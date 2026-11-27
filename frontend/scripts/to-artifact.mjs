// Turns the single-file Vite build into a claude.ai artifact page: the artifact
// host supplies <html>/<head>/<body>, so emit only title, meta, styles, root and script.
import { readFileSync, writeFileSync } from 'node:fs';

const html = readFileSync('dist-artifact/index.html', 'utf8');
const pick = (re) => [...html.matchAll(re)].map((m) => m[0]).join('\n');
const out = [
  '<title>Harbor County Moot Court</title>',
  '<meta name="claude:viewport-fit-sides" content="cover">',
  pick(/<link[^>]+fonts\.googleapis[^>]*>/g),
  pick(/<style[\s\S]*?<\/style>/g),
  '<div id="root"></div>',
  pick(/<script[\s\S]*?<\/script>/g),
].join('\n');
writeFileSync('dist-artifact/artifact.html', out);
console.log(`artifact.html: ${(out.length / 1024).toFixed(0)} KB`);
