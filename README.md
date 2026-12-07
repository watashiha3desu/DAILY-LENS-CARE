# コンタクトレンズ管理（第1版）

HTML / CSS / JavaScriptで動作するコンタクトレンズ管理ページです。Supabase Authでログインし、レンズ状態はSupabaseへ保存します。ビルドツールや独自サーバーは使っていません。

## 起動方法

GitHub Pagesの公開URLを開いてください。メール確認を有効にしている場合、新規登録後にメール内のリンクを開いてからログインします。Supabase Authのメール確認URLには、SupabaseのURL Configurationへ登録した公開URLが使われます。

## Supabaseの接続設定

`js/supabase-client.js` の `YOUR_SUPABASE_PROJECT_URL` と `YOUR_SUPABASE_PUBLISHABLE_KEY` を、SupabaseのProject URLとPublishable keyに置き換えてください。Secret keyはブラウザーや公開リポジトリに絶対に置かないでください。ブラウザー内のSupabaseアクセスは、`lens_state` テーブルのRLSとユーザー別ポリシーで保護します。

初回ログイン時、`lens_state` にユーザー行がない場合は、既存の `lens-care-state-v1` localStorageデータを初回ユーザーのアカウントへ移します。移行後はクラウドを正本として使い、ブラウザーにはそのユーザー専用の控えを保存します。ネットワークやRLSのエラー時は画面にエラーを表示し、別ユーザーの記録は表示しません。

## ファイルの役割

- `index.html`：画面の部品と文章
- `styles.css`：色、配置、スマートフォン向け表示
- `js/app.js`：入力、時間計算、警告、画面更新
- `js/supabase-client.js`：Project URLとPublishable keyを使ったSupabaseクライアント作成
- `js/auth.js`：メール登録、ログイン、ログアウト、認証状態の通知
- `js/storage.js`：Supabaseへのユーザー別保存と、旧localStorageデータの初回移行

## 使い方

1. メールアドレスとパスワードでログインします。
2. 開封日時、交換周期、1日の着用上限を入力して「設定を保存」します。
3. 「装着を開始」「取り外して記録」で着用時間を計測します。
4. 本日の着用時間は日付が変わると自動で新しい日として計算します。「本日の着用時間をリセット」でも消去できます。

交換周期の初期値は14日、着用上限の初期値は8時間です。これらは仮の設定です。実際の使用条件は製品説明書や眼科医の指示に従ってください。

## 将来の拡張

画面表示、認証、保存処理を `app.js`、`auth.js`、`storage.js` に分離しています。次の段階ではSupabase RealtimeやEdge Functionなどを使い、ESP32が状態を書き込み、Webページが状態を読み取る設計に拡張できます。今回はESP32との通信は行いません。
