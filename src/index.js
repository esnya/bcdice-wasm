import { RubyVM } from '@ruby/wasm-wasi';
import { WASI, Directory, File, OpenFile, PreopenDirectory, ConsoleStdout } from '@bjorn3/browser_wasi_shim';
import rubyBridge from './bridge.rb';

// Ruby's JS bridge shares one realm. Never let parallel instances overwrite each other's inputs.
const realmLock = Symbol.for('esnya.bcdice-wasm.realm');
const fetchFeatureKey = '__esnyaBCDiceWasmFetchFeature';
const pendingRequestKey = '__esnyaBCDiceWasmRequest';
const runRequest = 'JSON.generate(BCDiceWasmBridge.call(JSON.parse(JS.global[:__esnyaBCDiceWasmRequest].to_s)))';
const featurePrefix = 'app/lib/bcdice/game_system/';
export const distribution = __BCDICE_DISTRIBUTION__;

export async function createBCDice({ assetBaseURL, fetch: request = globalThis.fetch?.bind(globalThis) } = {}) {
  if (typeof request !== 'function') throw new TypeError('A fetch implementation is required');
  const base = new URL(assetBaseURL, globalThis.location?.href);
  if (!base.pathname.endsWith('/') || base.search || base.hash) {
    throw new TypeError('assetBaseURL must identify a directory ending in /, with no query or fragment');
  }
  if (globalThis[realmLock]) throw new Error('BCDice supports one engine per JavaScript realm (use separate Workers)');
  if (fetchFeatureKey in globalThis || pendingRequestKey in globalThis) {
    throw new Error('BCDice bridge globals are already in use');
  }
  globalThis[realmLock] = true;
  try {
    const get = async (file) => {
      const response = await request(new URL(file, base));
      if (!response.ok) throw new Error(`Unable to load BCDice asset ${file}: HTTP ${response.status}`);
      return response;
    };
    const index = await get('index.json').then((r) => r.json());
    if (index.distribution !== distribution) throw new Error('BCDice package and asset distributions do not match');
    const [wasm, core] = await Promise.all([
      get('ruby.wasm').then((r) => r.arrayBuffer()),
      get('core.json').then((r) => r.json()),
    ]);
    const tree = new Map();
    const mounted = new Set();
    const put = (path, contents) => {
      const parts = path.split('/');
      if (parts.length < 2 || parts[0] !== 'app' || parts.some((p) => !p || p === '.' || p === '..')) {
        throw new Error(`Unexpected BCDice asset path: ${path}`);
      }
      const name = parts.pop();
      let dir = tree;
      for (const part of parts) {
        if (!dir.has(part)) dir.set(part, new Directory(new Map()));
        dir = dir.get(part).contents;
      }
      dir.set(name, new File(contents));
      mounted.add(path);
    };
    const encoder = new TextEncoder();
    for (const [path, source] of Object.entries(core)) put(path, encoder.encode(source));
    globalThis[fetchFeatureKey] = async (feature) => {
      const path = 'app/lib/' + String(feature).replace(/\.rb$/, '') + '.rb';
      if (!path.startsWith(featurePrefix) || path.split('/').includes('..') ||
          mounted.has(path) || !Object.hasOwn(index.features, path)) return false;
      const bytes = new Uint8Array(await (await get(path)).arrayBuffer());
      put(path, bytes);
      return true;
    };
    const wasi = new WASI([], ['LANG=C.UTF-8'], [
      new OpenFile(new File([])), ConsoleStdout.lineBuffered(console.log.bind(console)),
      ConsoleStdout.lineBuffered(console.error.bind(console)), new PreopenDirectory('/', tree),
    ], {debug: false});
    const {vm} = await RubyVM.instantiateModule({module: await WebAssembly.compile(wasm), wasip1: wasi});
    vm.eval(rubyBridge);

    const systems = Object.freeze(Object.keys(index.games));
    let queue = Promise.resolve();
    const invoke = async (operation, id, command) => {
      if (typeof id !== 'string' || !Object.hasOwn(index.games, id)) throw new RangeError(`Unknown game system: ${id}`);
      if (operation === 'roll' && typeof command !== 'string') throw new TypeError('command must be a string');
      const result = queue.then(async () => {
        globalThis[pendingRequestKey] = JSON.stringify({operation, id, command, prerequisites: index.implicit?.[id]});
        try {
          return JSON.parse((await vm.evalAsync(runRequest)).toString());
        } finally {
          delete globalThis[pendingRequestKey];
        }
      });
      queue = result.catch(() => {});
      return result;
    };
    const help = (id) => invoke('help', id);
    return Object.freeze({
      version: index.version,
      distribution,
      listSystems: () => systems,
      loadGameSystem: help,
      help,
      roll: (id, command) => invoke('roll', id, command),
    });
  } catch (error) {
    delete globalThis[fetchFeatureKey];
    delete globalThis[pendingRequestKey];
    delete globalThis[realmLock];
    throw error;
  }
}
