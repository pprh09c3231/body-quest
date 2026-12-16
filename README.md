# BodyQuest

iPhone 向け横画面 PWA。ホームの「運動」から曜日ごとの固定メニュー、フォームの仮図解、タイマー、達成記録を使えます。

## Windows PowerShell

Node.js 24 と npm を用意し、リポジトリのルートで実行します。

```powershell
npm.cmd ci
npm.cmd run dev
npm.cmd test
npm.cmd run typecheck
npm.cmd run build
npm.cmd run preview
```

開発 URL は通常 `http://localhost:5173/body-quest/`、ビルド済みプレビューは `http://localhost:4173/body-quest/` です。Service Worker はビルド済みのページで登録されます。

## 保存とバックアップ

IndexedDB に現在のセーブ1件と直前の最大3件を、同じ書き込みトランザクションで保持します。セーブのスキーマは v2 です。フェーズ1の v1 データは TP・G・保存日時を維持したまま、運動履歴を追加します。未対応バージョンや不正な JSON は書き込み前に拒否します。`JSON 出力` で端末に書き出し、`JSON 復元` で検証後に確認を経て現在のセーブを置き換えます。復元前のセーブも復旧世代に入ります。復旧世代の選択画面は後続フェーズです。データはブラウザとオリジンごとに独立し、GitHub には送信しません。

## GitHub Pages

1. ユーザーの承認後に公開対象の差分を確認します。
2. GitHub の Settings → Pages → Source で **GitHub Actions** を選択します。従来は `main` のルートから公開していました。
3. 対象の変更を `main` に push し、Actions の **Deploy BodyQuest** を `main` で手動実行します。ワークフローは検証後に `dist/` を公開します。
4. [公開 URL](https://pprh09c3231.github.io/body-quest/) でホームを確認します。

ビルド済みのファイルと Service Worker の内容からキャッシュ番号を生成します。新しいキャッシュが揃うと更新の準備が完了します。旧版のタブとアプリをすべて閉じて開き直すと新しい版が有効になり、旧版キャッシュはその際に削除されます。IndexedDB はキャッシュの更新処理から独立しています。

## iPhone 確認

1. 公開後、Safari で公開 URL を開きます。縦では回転案内、横ではホームが表示され、各仮入口とボタンがタッチで操作できることを確認します。
2. Safari の共有メニューから「ホーム画面に追加」を選び、「Webアプリとして開く」が表示されたらオンにします。追加したダンベルアイコンからオンラインで一度起動します。
3. 保存してアプリを閉じ、再起動後にバックアップを出力して保存が残ることを確認します。確認用バックアップで JSON 復元も試します。
4. アプリを閉じ、機内モードにして Wi-Fi も切ってから開き、ホームと仮シーンが表示されることを確認します。
