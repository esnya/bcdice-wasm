# Upstream sources and notices

This is an independent Web adapter, not an official BCDice release or a fork of BCDice's game system files.

- BCDice and its game system files/translations are copied unmodified from the pinned [upstream Git commit](https://github.com/bcdice/BCDice/commit/8eced50f6868bdecee69717a958f525788a49d28), the official [v3.17.0 release](https://github.com/bcdice/BCDice/releases/tag/v3.17.0), via `vendor/BCDice`. Ruby files not used by the lazy loader, including the bulk-loading registry, are not mounted.
- `concurrent-ruby`, `i18n` and `racc` are copied unmodified from the pinned RubyGems releases. Their licence files accompany the distributed static assets.
- `ruby.wasm` is the unmodified CRuby binary `ruby+stdlib.wasm` from [@ruby/3.4-wasm-wasi 2.10.1](https://www.npmjs.com/package/@ruby/3.4-wasm-wasi/v/2.10.1). [ruby.wasm source and build instructions](https://github.com/ruby/ruby.wasm), [CRuby 3.4.1 source](https://github.com/ruby/ruby/tree/v3_4_1). The `ruby.wasm-NOTICE.txt` file is taken from the binary distribution, not abridged; it includes CRuby and its bundled dependency notices. The browser glue from `@ruby/wasm-wasi`, `@bjorn3/browser_wasi_shim` and `tslib` retains its respective license.
- The Pages example uses [Pico.css 2.1.1](https://github.com/picocss/pico/tree/v2.1.1) (MIT); the original license accompanies the CSS in the Pages output.
- Exact input versions and SHA-256 are enumerated in `SOURCES.json` in the asset distribution and `scripts/sources.lock.json` in the source repository. npm pack contains its browser runtime, notices and static assets; no upstream source has been added to the repository itself.
