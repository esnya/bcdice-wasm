import { access, readFile } from 'node:fs/promises';
const base = new URL('../dist/', import.meta.url);
try {
  await Promise.all(['index.js','index.d.ts','assets/ruby.wasm','assets/core.json','assets/index.json','assets/THIRD_PARTY/NOTICE.md'].map(file => access(new URL(file, base))));
  const {version} = JSON.parse(await readFile(new URL('assets/index.json', base)));
  const {bcdice} = JSON.parse(await readFile(new URL('./sources.lock.json', import.meta.url)));
  if (version !== bcdice.version) throw Error('stale asset version');
} catch (e) {
  console.error('Run npm run build before packaging:', e.message);
  process.exitCode = 1;
}
