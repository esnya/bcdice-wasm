import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { copyFile, mkdir, mkdtemp, readdir, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

process.chdir(fileURLToPath(new URL('../', import.meta.url)));
const upstream = 'vendor/BCDice';
const run = (bin,args) => execFileSync(bin,args,{stdio:'inherit'});
const git = (args) => execFileSync('git',args,{encoding:'utf8'}).trim();
const pin = git(['ls-tree','HEAD',upstream]).match(/^160000 commit ([0-9a-f]{40})\s/)?.[1];
if (!pin || git(['-C',upstream,'rev-parse','HEAD'])!==pin) {
  throw new Error('Initialize the pinned BCDice submodule: git submodule update --init');
}

await mkdir('.build',{recursive:true});
const temporary = await mkdtemp('.build/staging-');
try {
  const archive=join(temporary,'bcdice.tar');
  run('git',['-C',upstream,'archive','--format=tar', '--output='+join(process.cwd(),archive),
    pin,'--','lib','i18n','LICENSE','Rakefile']);
  const source=join(temporary,'bcdice');
  await mkdir(source);
  run('tar',['-xf',archive,'-C',source]);
  const out=join(temporary,'dist');
  const assets=join(out,'assets');
  run('ruby',['-rbundler/setup','scripts/build-assets.rb',source,assets]);
  const wasm='node_modules/@ruby/3.4-wasm-wasi/dist';
  await copyFile(join(wasm,'ruby+stdlib.wasm'),join(assets,'ruby.wasm'));
  const notices=join(assets,'THIRD_PARTY');
  for (const [path,name] of [
    [join(wasm,'LICENSE'),'ruby.wasm-LICENSE.txt'],
    [join(wasm,'NOTICE'),'ruby.wasm-NOTICE.txt'],
    ['node_modules/@bjorn3/browser_wasi_shim/LICENSE-MIT','browser-wasi-shim-MIT.txt'],
    ['node_modules/@bjorn3/browser_wasi_shim/LICENSE-APACHE','browser-wasi-shim-APACHE.txt'],
    ['node_modules/tslib/LICENSE.txt','tslib-LICENSE.txt'],
    ['node_modules/tslib/CopyrightNotice.txt','tslib-CopyrightNotice.txt'],
    ['THIRD_PARTY.md','NOTICE.md'],
  ]) await copyFile(path,join(notices,name));

  const indexPath=join(assets,'index.json');
  const index=JSON.parse(await readFile(indexPath,'utf8'));
  const marker='__BCDICE_DISTRIBUTION_PLACEHOLDER__';
  const result=await build({
    entryPoints:['src/index.js'], bundle:true, platform:'browser', format:'esm', target:'es2022',
    loader:{'.rb':'text'}, minify:true, legalComments:'eof', write:false, logLevel:'warning',
    define:{__BCDICE_VERSION__:JSON.stringify(index.version),__BCDICE_DISTRIBUTION__:JSON.stringify(marker)},
  });
  const code=result.outputFiles[0].text;
  const types=await readFile('src/index.d.ts');
  // Stable ID from actual output before stamping its ID (no circular hash).
  const digest=createHash('sha256');
  function add(label,bytes) {
    digest.update(JSON.stringify([label,Buffer.byteLength(bytes)]));
    digest.update(bytes);
  }
  add('package',JSON.parse(await readFile('package.json','utf8')).version);
  add('upstream-gitlink',pin);
  add('index.js',code);
  add('index.d.ts',types);
  const paths=await readdir(assets,{recursive:true,withFileTypes:true});
  for (const f of paths.filter(f=>f.isFile()).map(f=>join(f.parentPath,f.name)).sort()) {
    add(f.slice(assets.length+1).replaceAll('\\','/'),await readFile(f));
  }
  const distribution=digest.digest('hex');
  index.distribution=distribution;
  await writeFile(indexPath,JSON.stringify(index));
  await writeFile(join(out,'index.js'),code.replaceAll(marker,distribution));
  await writeFile(join(out,'index.d.ts'),types);
  // Clear the generated tree once there is a complete build.
  await rm('dist',{recursive:true,force:true});
  await rename(out,'dist');
  console.log('BCDice distribution',distribution);
} finally {
  await rm(temporary,{recursive:true,force:true});
}
