import { cp, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root=fileURLToPath(new URL('../',import.meta.url));
process.chdir(root);
await mkdir('.build',{recursive:true});
const output=await mkdtemp('.build/pages-');
try {
  for (const [source,target] of [
    ['index.html','index.html'], ['theme.css','theme.css'],
  ]) await copyFile(join('demo',source),join(output,target));
  await copyFile('node_modules/@picocss/pico/css/pico.min.css',join(output,'pico.min.css'));
  await copyFile('node_modules/@picocss/pico/LICENSE.md',join(output,'PICO-LICENSE'));
  await copyFile('LICENSE',join(output,'LICENSE'));
  const {distribution}=JSON.parse(await readFile('dist/assets/index.json','utf8'));
  await cp('dist/assets',join(output,'assets',distribution),{recursive:true});
  await build({entryPoints:['demo/main.js'],outfile:join(output,'main.js'),bundle:true,format:'esm',platform:'browser',target:'es2022',minify:true,legalComments:'eof'});
  await writeFile(join(output,'.nojekyll'),'');
  await rm('site',{recursive:true,force:true});
  await rename(output,'site');
} finally {
  await rm(output,{recursive:true,force:true});
}
