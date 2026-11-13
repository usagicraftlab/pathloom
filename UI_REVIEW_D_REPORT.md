# UIレビュー実装バッチD 報告書

## 現行フローの調査結果

- `cad-ui.js` のコンポーネント追加メニューにある `Create new component` は、従来 `createWithAi()` からメニューを閉じ、`chat.newComponent()` を呼んでいた。
- `cad-chat.js` の `newComponent()` 自体は生成処理を直接行わず、`pathloom:ai-compose` イベントを発火する入口だった。
- `cad-ai-card.js` がそのイベントを受け、プロンプト入力、AI設定、生成開始、キャンセル、進行状況、エラー表示、未送信ドラフト保持を備えた compose UI を開いていた。送信時は `pathloom:ai-submit` を発火する。
- 実際の生成処理は引き続き `cad-chat.js` の `submit()` が担当している。ここで Codex 接続・モデル取得、提案生成、ローカル定義の復元、スコープ検証、必要時の修復再生成、ワーカー検証、現在のグラフへの適用を行い、生成した Component を未接続の状態で利用可能にしていた。

## 変更ファイルと変更概要

- `cad-ui.js`
  - `Create new component` の直後にインラインホストを追加した。
  - ボタン初回クリックでは addMenu を閉じず、ホストを開いて `chat.newComponent(undefined, host)` を呼ぶようにした。
  - 同じボタンの再クリック、カードの閉じるボタン、メニュー外クリック、Escape、メニューを開き直す操作で compose UI を畳む／閉じるようにした。
  - `aria-expanded` で開閉状態も反映した。
- `cad-chat.js`
  - `newComponent()` が任意のホスト要素を compose イベントへ渡せるようにした。提案生成・検証・適用ロジックには変更を加えていない。
- `cad-ai-card.js`
  - 既存の compose カードそのものを、通常のキャンバス上または渡されたインラインホストへ付け替えて表示できるようにした。
  - インライン表示でも、既存のフォーム送信、AI設定、キャンセル、状態表示、エラー表示、ドラフト保持、生成完了後の Component 選択処理をそのまま再利用している。
  - インライン表示時の Escape はカードだけで伝播を止めず、addMenu の既存 Escape 閉じ処理まで届くようにした。
- `style.css`
  - addMenu 内では既存カードを固定配置のポップアップではなく通常フローの要素として表示し、パネル下側へ伸びるレイアウトにした。
  - addMenu 全体の既存最大高さとスクロール挙動は維持した。
- `tests/browser/maintenance.spec.mjs`
  - 既存の `Create new component` ブラウザテストを、カードが addMenu 内のインラインホストに入ることと展開状態を確認する内容へ更新した。

## 従来UIと変えた点・残した点

変えた点:

- addMenu 経由の新規 Component 作成では、compose UI をキャンバス上の別カードとして出さず、`Create new component` の下にインライン表示する。
- 同じボタンを再度押すと入力欄を畳める。
- インラインカードの閉じる操作、外側クリック、Escape でも既存メニューの開閉規則に沿って閉じる。

残した点:

- 入力フォームは新規実装せず、既存の `cad-ai-card.js` のカードを DOM 上でインラインホストへ移して再利用した。
- `chat.newComponent()` → `pathloom:ai-compose` → `pathloom:ai-submit` → `cad-chat.js` の `submit()` という生成経路は維持した。
- プロンプト、AI設定、生成／再生成、中断、進行状況、詳細エラー、ショートカット、ドラフト保持、生成後の Component 化と選択は維持した。
- addMenu の検索、既存 Component 追加、外側クリック、Escape、最大高さ、スクロールは維持した。
- addMenu 以外から開く既存 compose カードは、従来どおりキャンバス上に表示される。
- `desktop-dist` は再生成していない。

## npm test の結果

- 実行コマンド: `npm test`
- 結果: **271 pass / 0 fail**
- suites: 0、cancelled: 0、skipped: 0、todo: 0
- あわせて `node --check cad-ai-card.js cad-chat.js cad-ui.js` と `git diff --check` も成功した。
- 更新したブラウザテストの単独実行も試みたが、この実行環境では Playwright のローカル開発サーバーが `127.0.0.1:1420` を listen する際に `EPERM` となり、ブラウザ起動前に停止した。

## 気づいた前提との食い違い

- 指示書では遷移先が「ポップアップ／チャット側パネル」とされていたが、現在の実装で `chat.newComponent()` が開く compose UI はチャット側パネルではなく、`cad-ai-card.js` がノードキャンバス内に生成する `ai-component-card` だった。そのため入力部分を複製せず、この既存カード全体を addMenu 内へ再ホストする形にした。
