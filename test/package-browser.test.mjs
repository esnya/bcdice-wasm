import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createReadStream } from 'node:fs';
import { access, mkdtemp, rm, stat, writeFile } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import { test } from 'node:test';
import { build } from 'esbuild';
import { chromium } from 'playwright-core';

function run(program, args, cwd) {
  const value = spawnSync(program, args, {cwd,encoding:'utf8',maxBuffer:4*1024*1024});
  assert.ifError(value.error);
  assert.equal(value.status,0,`${program} ${args.join(' ')}\n${value.stderr}\n${value.stdout}`);
  return value.stdout;
}

function e2eServer(app) {
  const requests = [];
  let bypassCachedFeature = false;
  const type = {'.js':'text/javascript', '.html':'text/html', '.rb':'text/plain', '.json':'application/json', '.wasm':'application/wasm'};
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (!url.pathname.startsWith('/nested/app/')) { res.writeHead(404).end(); return; }
      const local = resolve(app, decodeURIComponent(url.pathname.slice('/nested/app/'.length)) || 'index.html');
      if (!local.startsWith(app + sep)) {res.writeHead(404).end(); return;}
      requests.push(url.pathname);
      if (bypassCachedFeature && url.pathname.endsWith('/Cthulhu7th.rb')) {
        res.writeHead(503,{'Cache-Control':'no-store'}).end();
        return;
      }
      const extension = local.slice(local.lastIndexOf('.'));
      const details = await stat(local);
      if (!details.isFile()) throw Error('not a file');
      res.writeHead(200,{'Content-Type':type[extension] || 'application/octet-stream','Content-Length':String(details.size),'Cache-Control':'no-store'});
      const stream = createReadStream(local);
      stream.on('error',()=>res.destroy());
      res.on('close',()=>stream.destroy());
      stream.pipe(res);
    } catch {
      res.writeHead(404).end();
    }
  });
  return {server, requests, poison: () => { bypassCachedFeature = true; }};
}

test('packed npm artifact works in a consuming app at a GitHub Pages-style subpath', {timeout:120000}, async (t) => {
  const testRoot = resolve(await mkdtemp('.build/consumer-'));
  t.after(() => rm(testRoot,{recursive:true,force:true}));
  const tarball = process.env.BCDICE_TARBALL
    ? resolve(process.env.BCDICE_TARBALL)
    : join(testRoot, JSON.parse(run('npm',['pack','--json','--pack-destination',testRoot],process.cwd()))[0].filename);
  await writeFile(join(testRoot,'package.json'), JSON.stringify({name:'consumer',private:true,type:'module'}));
  run('npm',['install','--offline','--ignore-scripts','--no-audit','--no-fund',tarball],testRoot);
  const installed = join(testRoot,'node_modules/bcdice-wasm');
  for (const required of ['dist/index.js','dist/index.d.ts','dist/assets/ruby.wasm','dist/assets/THIRD_PARTY/ruby.wasm-NOTICE.txt','dist/assets/THIRD_PARTY/bcdice-LICENSE.txt']) {
    await access(join(installed,required));
  }
  for (const unwanted of ['src','scripts','node_modules','demo']) {
    await assert.rejects(access(join(installed,unwanted)), {code:'ENOENT'});
  }
  run(process.execPath,['node_modules/bcdice-wasm/bin/copy-assets.mjs','assets'],testRoot);
  const conflict=spawnSync(process.execPath,['node_modules/bcdice-wasm/bin/copy-assets.mjs','assets'],{cwd:testRoot,encoding:'utf8'});
  assert.equal(conflict.status,1);
  assert.match(conflict.stderr,/Output already exists/);
  await writeFile(join(testRoot,'index.html'),'<!doctype html><meta charset=utf-8><script type="module" src="main.js"></script>');
  await writeFile(join(testRoot,'entry.js'),`
    import { createBCDice, distribution } from 'bcdice-wasm';
    window.expectedDistribution = distribution;
    const assetBaseURL = new URL('./assets/', document.baseURI);
    window.launch = async (opt={}) => {
      window.engine = await createBCDice({assetBaseURL,...opt});
      return {version:engine.version, distribution:engine.distribution, systems:engine.listSystems()};
    };
  `);
  await build({absWorkingDir:testRoot,entryPoints:['entry.js'],outfile:'main.js',bundle:true,platform:'browser',format:'esm',target:'es2022'});
  const { server, requests, poison }=e2eServer(testRoot);
  await new Promise((resolve,reject)=>{server.once('error',reject); server.listen(0,'127.0.0.1',resolve);});
  t.after(()=>new Promise(resolve=>{server.close(resolve);server.closeAllConnections();}));
  const browser=await chromium.launch({executablePath:process.env.BCDICE_CHROMIUM_PATH || undefined,headless:true,args:['--no-sandbox']});
  t.after(()=>browser.close());
  const prefix='/nested/app/';
  const url=`http://127.0.0.1:${server.address().port}${prefix}`;
  const page=await browser.newPage();
  await page.goto(url);
  const assets=()=>requests.filter(path=>path.startsWith(prefix+'assets/')).map(path=>path.slice(prefix.length+'assets/'.length));
  const {version,distribution,systems}=await page.evaluate(()=>window.launch());
  assert.equal(version,'3.17.0');
  assert.equal(distribution,await page.evaluate(()=>window.expectedDistribution));
  assert(distribution && distribution!==version);
  assert.equal(systems.length,336);
  assert.equal(new Set(systems).size,336);
  assert(systems.includes('Cthulhu7th'));
  assert(systems.includes('StellarKnights:Korean'));
  assert.deepEqual(assets().sort(),['core.json','index.json','ruby.wasm']);
  await assert.rejects(page.evaluate(()=>window.launch()),/one engine per JavaScript realm/);
  await assert.rejects(page.evaluate(()=>window.engine.help('no-such-system')),/Unknown game system/);
  const beforeFirst=assets().length;
  const first=await page.evaluate(async() => {
    const id='Cthulhu7th';
    return {help:await engine.loadGameSystem(id), roll:await engine.roll(id,'CC(1)<=70')};
  });
  assert.equal(first.help.id,'Cthulhu7th');
  assert(first.help.help.length>0);
  assert(first.roll.text.startsWith('(1D100<=70)'));
  assert(first.roll.rands.length>0);
  assert(first.roll.detailedRands.every(r=>typeof r.kind==='string' && Number.isInteger(r.sides) && Number.isInteger(r.value)));
  const firstAssets=assets().slice(beforeFirst);
  assert.equal(firstAssets.length,3);
  assert.deepEqual(firstAssets.map(path=>path.slice(path.indexOf("game_system/") + 12)).sort(), ["Cthulhu7th.rb","cthulhu7th/full_auto.rb","cthulhu7th/rollable.rb"]);
  const beforeSecond=assets().length;
  const second=await page.evaluate(async () => {
    const id='StellarKnights:Korean';
    const [help,roll,unrecognized] = await Promise.all([
      engine.help(id),engine.roll(id,'STM'),engine.roll(id,'!unrecognized!'),
    ]);
    return {help,roll,unrecognized};
  });
  assert.equal(second.help.id,'StellarKnights:Korean');
  assert(second.roll.text.length>0);
  assert.match(second.roll.text,/[\uac00-\ud7af]/);
  assert.equal(second.unrecognized,null);
  const secondAssets=assets().slice(beforeSecond);
  assert.equal(secondAssets.length,2);
  assert(secondAssets.every(path=>/\/StellarKnights[^/]*\.rb$/.test(path)));
  const beforeWarm=assets().length;
  await page.evaluate(async()=>Promise.all([engine.roll('Cthulhu7th','CC(1)<=70'),engine.roll('StellarKnights:Korean','STM')]));
  assert.equal(assets().length,beforeWarm);
  await page.close();
  const fresh=await browser.newPage();
  await fresh.goto(url);
  const beforeRetry=assets().length;
  await assert.rejects(fresh.evaluate(()=>window.launch({fetch:(uri)=>uri.pathname.endsWith('index.json')?new Response('{}',{status:503}):fetch(uri)})),/HTTP 503/);
  await assert.rejects(fresh.evaluate(()=>window.launch({fetch:async(uri)=>{
    const response = await fetch(uri);
    if (!uri.pathname.endsWith('index.json')) return response;
    return Response.json({...await response.json(), distribution: 'different-generation'});
  }})),/asset distributions do not match/);
  assert.deepEqual(assets().slice(beforeRetry),['index.json']);
  await fresh.evaluate(()=>{
    Object.defineProperty(globalThis.crypto,'subtle',{value:undefined,configurable:true});
    return window.launch();
  });
  assert.deepEqual(assets().slice(beforeRetry).filter(p=>p==='index.json'),['index.json','index.json']);
  poison();
  await assert.rejects(fresh.evaluate(()=>engine.help('Cthulhu7th')),/HTTP 503/);
  const unaffected=await fresh.evaluate(()=>engine.roll('StellarKnights:Korean','STM'));
  assert.match(unaffected.text,/[\uac00-\ud7af]/);
});
