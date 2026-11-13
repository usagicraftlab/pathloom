# UIレビュー実装バッチE（原点の分離）報告書

## 事前調査の結果

現行実装は、すでに要望どおりの座標系を使用している。

- 設計・プレビュー側はベッド中央原点のままである。`app.js` の `updateBuildVolumePreview()` は、ベッドを `width × depth` で生成し、グリッド範囲を X が `-width/2`〜`width/2`、Y が `-depth/2`〜`depth/2` としている（`app.js:136-151`）。通常の配置変換 `transformedPoints()` も回転とインスタンス移動だけを適用し、ベッド寸法によるオフセットは加えていない（`app.js:399`）。
- G-code 出力境界では `printerPoints()` が `transformedPoints()` の結果に `bedWidth/2` と `bedDepth/2` を加えている（`app.js:400`）。変換式は次のとおりで、Z は変更していない。
  - `machineX = designX + bedWidth / 2`
  - `machineY = designY + bedDepth / 2`
  - `machineZ = designZ`
- `generateGcode()` は、オブジェクト間の安全移動と各パスの G-code 出力の両方で `printerPoints()` を使用している（`app.js:518-524`）。したがって、設計座標 `(0, 0)` は機械座標 `(bedWidth/2, bedDepth/2)` となり、設計上の左下 `(-bedWidth/2, -bedDepth/2)` は機械座標 `(0, 0)` となる。
- 出力前のベッド範囲検証も同じ変換を使用している。`printableBounds()` は X に `bedWidth/2`、Y に `bedDepth/2` を加え、機械座標の `0..bedWidth`、`0..bedDepth` に収まることを検証している（`toolpath-data.js:64-88`）。
- Y 軸は反転されていない。プレビューと出力はいずれも +Y を同じ向きとして扱い、出力時には `+ bedDepth/2` の平行移動だけを行っている（`app.js:399-400`、`toolpath-data.js:80-81`）。

以上から、現行 G-code はすでにベッド左下を `(0, 0)` とする機械座標で出力されており、追加の変換実装は不要と判断した。

## 変更ファイルと変更概要

- `UI_REVIEW_E_REPORT.md`（本報告書）を追加した。
- ソースコード、`.toolpath` データ形式、生成パイプライン、生成画面、プリントプレビューには変更を加えていない。既存実装が要望を満たしているため、重複する変換は追加していない。
- ベッド寸法の情報源は既存の `configuredBuildVolume` である。`applyPrinterProfile()` が選択中プロファイルの `bedWidth` / `bedDepth` を反映し（`app.js:384-388`）、`gcodeExportConfig()` がその値を出力プロファイルへ渡し（`app.js:474-479`）、`generateGcode()` が同プロファイルを `printerPoints()` と `printableBounds()` に使用している（`app.js:491-505`）。固定値は追加していない。

## テスト

- 変換コードを新規追加していないため、新しい単体テストは追加していない。
- `npm test` を実行した。
  - pass: 271
  - fail: 0
  - cancelled: 0
  - skipped: 0
  - todo: 0

## 気づいた前提との食い違い

- 指示書は変換が未実装である可能性を想定していたが、調査時点のコミット済みソースには、指定された変換と範囲検証がすでに実装されていた。
- Y 方向の前後反転はなく、指定どおり X/Y とも正方向を維持した平行移動で整合している。
