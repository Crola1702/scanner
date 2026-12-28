// Actualiza en sw.js la lista de archivos y la versión (hash del contenido).
import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, writeFileSync } from 'node:fs';

const root = new URL('../', import.meta.url);
const read = (f) => readFileSync(new URL(f, root));

export function stamped() {
  const files = ['index.html', 'styles.css', 'manifest.webmanifest',
    ...['js', 'icons'].flatMap((dir) => readdirSync(new URL(dir, root)).sort().map((f) => `${dir}/${f}`))];
  const source = read('sw.js').toString();
  const hash = createHash('sha256');
  files.forEach((f) => hash.update(f).update(read(f)));
  hash.update(source.slice(source.indexOf('const CACHE')));
  const list = ['./', ...files.slice(1)].map((f) => `  '${f}',\n`).join('');
  return source
    .replace(/const VERSION = '.*';/, `const VERSION = '${hash.digest('hex').slice(0, 12)}';`)
    .replace(/const FILES = \[[^\]]*\];/, `const FILES = [\n${list}];`);
}

if (process.argv[1] === new URL(import.meta.url).pathname) writeFileSync(new URL('sw.js', root), stamped());
