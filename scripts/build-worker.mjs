import { createHash } from 'node:crypto';
import { readFile, readdir, writeFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const dist = fileURLToPath(new URL('../dist/', import.meta.url));
const files = (await readdir(dist, { recursive: true, withFileTypes: true }))
  .filter((entry) => entry.isFile() && !entry.name.startsWith('.') && entry.name !== 'sw.js')
  .map((entry) => relative(dist, join(entry.parentPath, entry.name)).split(sep).join('/'))
  .sort();

const template = await readFile(new URL('./worker.js', import.meta.url), 'utf8');
const hash = createHash('sha256').update(template);
for (const path of files) {
  hash.update(path).update('\0').update(await readFile(join(dist, path))).update('\0');
}
const version = hash.digest('hex').slice(0, 20);
await writeFile(join(dist, 'sw.js'),
  template.replace('/* precache */ []', JSON.stringify(files)).replace('/* version */ null', JSON.stringify(version)));
