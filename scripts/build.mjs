import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { access, copyFile, mkdir, mkdtemp, readFile, rename, rm, writeFile } from 'node:fs/promises';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const root = fileURLToPath(new URL('../', import.meta.url));
process.chdir(root);
const lock = JSON.parse(await readFile('scripts/sources.lock.json', 'utf8'));
const bytesSHA = (bytes) => createHash('sha256').update(bytes).digest('hex');
const run = (program, args, options = {}) => {
  const result = spawnSync(program, args, {stdio: 'inherit', ...options});
  if (result.error) throw result.error;
  if (result.status !== 0) throw Error(`${program} failed (${result.status ?? result.signal})`);
};
const from = (...parts) => join(root, ...parts);
const dirs = ['.build', '.build/gems'];
for (const dir of dirs) await mkdir(dir, {recursive:true});
const temporary = await mkdtemp(from('.build', 'staging-'));
try {
  const upstream = lock.bcdice;
  const upstreamPath = from(upstream.path);
  const gitValue = (args) => {
    const result = spawnSync('git', ['-C', upstreamPath, ...args], {encoding:'utf8'});
    return result.status === 0 ? result.stdout.trim() : undefined;
  };
  if (gitValue(['rev-parse','--show-toplevel']) !== resolve(upstreamPath) ||
      gitValue(['rev-parse','HEAD']) !== upstream.commit) {
    throw Error(`Initialize the pinned BCDice submodule with git submodule update --init; expected ${upstream.commit}`);
  }
  // Archive the pinned Git object, not mutable files in the submodule's work tree.
  const archive = join(temporary,'bcdice.tar');
  run('git', ['-C',upstreamPath,'archive','--format=tar',`--output=${archive}`,upstream.commit,'--','lib','i18n',upstream.license,'Rakefile']);
  const source = join(temporary,'bcdice');
  await mkdir(source);
  run('tar',['-xf',archive,'-C',source]);
  const trees = [source];
  for (const gem of lock.gems) {
    const slug = `${gem.name}-${gem.version}`;
    const name = `${slug}.gem`;
    const file = process.env.BCDICE_GEM_DIR ? resolve(process.env.BCDICE_GEM_DIR, name) : from('.build', 'gems', name);
    let bytes;
    try {
      bytes = await readFile(file);
    } catch (error) {
      if (error.code !== 'ENOENT' || process.env.BCDICE_GEM_DIR) throw error;
      const url = new URL('downloads/' + name, 'https://rubygems.org/');
      console.log(`Acquiring pinned ${name}`);
      const response = await fetch(url, {signal: AbortSignal.timeout(30000), redirect: 'error'});
      if (!response.ok) throw Error(`RubyGems returned HTTP ${response.status} for ${name}`);
      bytes = Buffer.from(await response.arrayBuffer());
      if (bytesSHA(bytes) !== gem.sha256) throw Error(`RubyGems SHA mismatch for ${name}`);
      await writeFile(file, bytes);
    }
    if (bytesSHA(bytes) !== gem.sha256) throw Error(`Input SHA mismatch for ${name}`);
    const pinned = join(temporary, name);
    await writeFile(pinned, bytes);
    const tree = join(temporary, slug);
    run('ruby', [from('scripts','extract-gem.rb'), pinned, tree]);
    trees.push(tree);
  }
  // Match the upstream release Rakefile's Racc rule, using the pinned compiler
  // without installing unrelated lint/test gems. The submodule itself stays clean.
  const releaseRules = await readFile(join(source,'Rakefile'),'utf8');
  const declaredTargets = releaseRules.match(/^RACC_TARGETS = \[([\s\S]*?)^\]\.freeze/m)?.[1];
  const parserTargets = declaredTargets?.match(/"lib\/[a-z_\/]+\.rb"/g)?.map(JSON.parse);
  if (parserTargets?.length !== 9 || !releaseRules.includes('opts << "--no-line-convert" unless ENV["RACC_DEBUG"]')) {
    throw Error('Review upstream Racc build rule for this release');
  }
  const racc = trees[lock.gems.findIndex(gem => gem.name === 'racc')+1];
  for (const target of parserTargets) {
    run('ruby',['-I',join(racc,'lib'),join(racc,'bin','racc'),target.replace(/\.rb$/,'.y'),'-o',target,'--no-line-convert'],{cwd:source});
  }
  const wasmDir = from('node_modules','@ruby','3.4-wasm-wasi','dist');
  const wasmFile = join(wasmDir,'ruby+stdlib.wasm');
  if (bytesSHA(await readFile(wasmFile)) !== lock.rubyWasm.sha256) throw Error('Unexpected CRuby WASM binary');
  const version = upstream.version;
  const output = join(temporary, 'dist');
  const assets = join(output, 'assets');
  const python = process.env.BCDICE_PYTHON || 'python3';
  run(python, [from('scripts','build-assets.py'), trees[0], assets, ...trees.slice(1)]);
  run(python, [from('scripts','verify-assets.py'), assets, ...trees]);
  const notices = join(assets,'THIRD_PARTY');
  await mkdir(notices);
  await copyFile(join(source,upstream.license),join(notices,'bcdice-LICENSE.txt'));
  for (const [i, gem] of lock.gems.entries()) {
    await copyFile(join(trees[i+1],gem.license),join(notices,`${gem.name}-LICENSE.txt`));
  }
  for (const [source, dest] of [
    [join(wasmDir,'LICENSE'),'ruby.wasm-LICENSE.txt'],
    [join(wasmDir,'NOTICE'),'ruby.wasm-NOTICE.txt'],
    [from('node_modules','@bjorn3','browser_wasi_shim','LICENSE-MIT'),'browser-wasi-shim-MIT.txt'],
    [from('node_modules','@bjorn3','browser_wasi_shim','LICENSE-APACHE'),'browser-wasi-shim-APACHE.txt'],
    [from('node_modules','tslib','LICENSE.txt'),'tslib-LICENSE.txt'],
    [from('node_modules','tslib','CopyrightNotice.txt'),'tslib-CopyrightNotice.txt'],
  ]) await copyFile(source,join(notices,dest));
  await copyFile(from('THIRD_PARTY.md'),join(notices,'NOTICE.md'));
  await writeFile(join(assets,'SOURCES.json'),JSON.stringify(lock,null,2)+'\n');
  const bundle = await build({
    entryPoints:[from('src','index.js')],bundle:true,platform:'browser',format:'esm',target:'es2022',
    outfile:join(output,'index.js'),loader:{'.rb':'text'},minify:true,legalComments:'eof',
    define:{__BCDICE_VERSION__: JSON.stringify(version)},metafile:true,logLevel:'warning',
  });
  await copyFile(from('src','index.d.ts'),join(output,'index.d.ts'));
  await writeFile(join(temporary,'bundle-inputs.json'),JSON.stringify(bundle.metafile,null,2));
  // Replace this repository's generated output only after the new tree is complete.
  const previous = join(temporary,'previous-generated-dist');
  let existed = false;
  try { await rename(from('dist'), previous); existed = true; } catch (e) { if (e.code !== 'ENOENT') throw e; }
  try { await rename(output, from('dist')); } catch (e) {
    if (existed) await rename(previous,from('dist'));
    throw e;
  }
  await copyFile(join(temporary,'bundle-inputs.json'),from('.build','bundle-inputs.json'));
} finally {
  await rm(temporary,{recursive:true,force:true});
}
