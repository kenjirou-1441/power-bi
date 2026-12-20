# CLAUDE.md

## 言語

Claude Code での開発は、すべて日本語で行う。

- 回答、説明、確認の質問は日本語で書く。
- コミットメッセージとプルリクエストの説明は日本語で書く。
- コード内のコメントは日本語で書く。

## 概要

売上分析の Power BI レポート(`sample.pbip`)。構成は次のとおり。

- `sample.Report/`: レポート定義(JSON)
- `sample.SemanticModel/`: データモデル(TMDL)
- `data/`: 元データ(CSV)
- `tools/`: データ・レポートの生成スクリプトとテスト一式

詳細は [README.md](README.md) を参照。

## コマンド

| コマンド | 内容 |
|---|---|
| `npm install` | 初回のみ。依存パッケージを入れる |
| `npm test` | ファイル検証。Power BI Desktop は不要。結果は `tools/test/report.txt` |
| `npm run test:dax` | DAX メジャー検証。先に Power BI Desktop で `sample.pbip` を開いておく。結果は `tools/test/report-dax.txt` |

## 作業ルール

- 指標は DAX メジャーに集約する。ビジュアル側では計算しない。
- メジャーを追加・変更したら、`tools/test/dax.js` にテストケースを足す。
- CSV を差し替えたら、`npm run test:dax` を再実行する。
- `tools/test/dax-query.ps1` は BOM 付き UTF-8 のまま保存する。BOM がないと日本語が文字化けする。
- CSV とレポート定義は `tools/gen-data.js`、`tools/gen-report.js` が生成する。手で直す前に、生成スクリプト側を直すべきか確認する。
- `node_modules/` は編集しない。

## 完了条件

1. `npm test` がエラー 0 で終わる。
2. `npm run test:dax` が `結果: OK` で終わる。
3. 見た目、データ更新、Desktop で開けるかは自動テストの対象外。ユーザーに目視確認を依頼する。
