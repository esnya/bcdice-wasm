# bcdice-wasm

BCDiceをCRuby/WASMで実行する、ブラウザ向けの独立パッケージです。既存の `bcdice-js` を置き換えるものではありません。BCDice 3.17.0のゲーム定義と翻訳は、公式のGit submoduleの内容を改変せずに使います。

## Webアプリに組み込む

CIの成果物から npm の `.tgz` を展開せずにインストールします（npmレジストリには未公開です）。

```sh
npm install ./bcdice-wasm-0.1.0.tgz
distribution=$(node --input-type=module -e "import {distribution} from 'bcdice-wasm'; console.log(distribution)")
npx --no-install bcdice-wasm-copy-assets "public/bcdice-assets/$distribution"
```

生成先を静的配信に含めてください。`distribution` はバンドルと同梱アセットの内容から決まる配布IDです。BCDice本体が同じ版でも、異なる配布を混ぜて配信しないでください。上の例は `public/` を静的公開する構成向けです。アプリの公開パスを基準にしたURLを渡せば、サブパス配信にも対応します。

```js
import { createBCDice, distribution } from 'bcdice-wasm';

const engine = await createBCDice({
  assetBaseURL: new URL(`./bcdice-assets/${distribution}/`, document.baseURI),
});
console.log(engine.version, engine.listSystems());
const { name, help } = await engine.loadGameSystem('Cthulhu7th');
const result = await engine.roll('Cthulhu7th', 'CC(1)<=70');
console.log(name, help, result?.text);
```

- ブラウザのHTTPSかlocalhostで利用してください。別オリジンで配信する場合は配信側で通常のCORS設定をしてください。
- `listSystems()` はID一覧のみで、各ゲームの読み込みは行いません。最初の `loadGameSystem`、`help` または `roll` で、そのゲームと実際に必要となった定義を取得します。未認識コマンドは `null`、通信障害などは例外です。
- エンジンは同じページ／Workerにつき1インスタンス。ワーカーで初期化すればUIスレッドを占有せず動作します。ページを再読込するとRuby VMは作り直されます。
- 永続キャッシュ・Service Workerはパッケージに含めません。静的配信のキャッシュ設定はアプリ側の責務です。必要なら `fetch` オプションでアプリの取得処理を渡せます。
- この版では初期配信が圧縮前で約34 MBです。ゲームの遅延読み込みは初回ゲーム取得を小さくしますが、初回VM起動を省略するものではありません。
- 旧JSのパッチやロールの追加正規化は行わず、本家Rubyの結果を使います。既存アプリのAPI互換アダプターではありません。

## ビルドと検証

CI/Debian系LinuxなどのPOSIX環境で、`.node-version` のNode、`.ruby-version` のRuby（Bundler付き）を使います。ブラウザテストにはPlaywright用Chromiumが必要です。

```sh
git submodule update --init
bundle install
npm ci
npm run build
npx --no-install playwright-core install chromium
npm pack --json --pack-destination .build > .build/pack.json
BCDICE_TARBALL=".build/$(node -p "require('./.build/pack.json')[0].filename")" npm test
npm run build:demo
```

BCDice本体は `vendor/BCDice` のGit submoduleから取得し、作業ツリーではなく固定コミットを読みます。Ruby補助依存は Bundler の `Gemfile.lock`（チェックサム付き）から取得し、同梱には純Rubyのソースと翻訳だけを使います。上流Rakefileのルールに従い、ロックしたRaccで生成したパーサーを含め、配布に入るファイルをビルド入力とバイト照合します。生成物 `dist/`・`site/`・`.tgz` はコミットしません。

[上流のソースとライセンス](THIRD_PARTY.md)。 npm／Pages配布物では assets のルート下の `THIRD_PARTY/` に通知を同梱します。
