# 誤りの報告・改善の提案のしかた

## Issue で知らせる

- 誤りを見つけたときは「[誤りの報告](https://github.com/Ordinarylawyer/shubun304/issues/new?template=report.yml)」、使い勝手や判例・パターンの追加などの提案は「[改善の提案](https://github.com/Ordinarylawyer/shubun304/issues/new?template=suggest.yml)」から Issue を作ってください。
- アプリの画面下のリンクからも開けます。
- **事件の当事者名・事件番号など、個別の事件を特定できる情報は書かないでください。** 事例を示すときは、架空の事例に置き換えてください。主文を貼るときも、当事者名・物件の表示などは伏せてください。

## 直接直す（Pull Request）

### 何を直すか（どのファイルを直すか）

| 直したいもの | 直すファイル |
|---|---|
| 結論の調整（不服の範囲）・主文の型・提案する主文の文言 | `site/js/engine/engine.js` |
| 判例の要旨・出典、条文 | `site/js/engine/data.js` |
| 主文の読み取り（定型句・金額・日付） | `site/js/engine/text.js` |
| 典型パターンと期待される結果 | `site/js/engine/presets.js` |
| 画面・説明文 | `site/js/app/main.js`・`site/css/app.css`・`site/index.html` |
| 判定の考え方の説明 | `docs/00_設計.md` |

### 手順

1. 上のファイルを直します。
2. `node tests/run.mjs` を実行し、`ALL PASS` になることを確かめます（Node.js 18 以上。追加のパッケージは要りません）。
3. Pull Request を作ります。根拠（判例は裁判所ウェブサイトの URL と判例集の巻号頁、条文は法令名と条番号）と、確認した日を書いてください。判断を変えるときは、`site/js/engine/presets.js` に対応するパターンと期待される結論を足してください。

### 守ってほしいこと

- 入力した情報をブラウザの外に出さない作りを崩さないでください。外部との通信（fetch など）・ブラウザの保存領域・Cookie・外部の CDN やフォント・アクセス解析は使いません（`tests/privacy.mjs` が確かめます）。
- JS に書いてよい外部 URL は、判例・条文の出典へのリンク（裁判所ウェブサイト・e-Gov法令検索）だけです。リンクは新しいタブで開き、参照元を送らないようにしてください（`target="_blank" rel="noopener noreferrer"`）。
- CSP の都合で、HTML にインラインの `style` 属性・スクリプトを書かないでください（クラスと `site/css/app.css` を使います）。
- 判例の要旨は、裁判所ウェブサイト掲載の判示事項・裁判要旨（又は判決理由）を使い、出典（判例集の巻号頁）を書いてください。
