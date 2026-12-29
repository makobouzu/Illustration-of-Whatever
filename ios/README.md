# iPhone版 / いらすとカメラ

画面、カメラ、保存は SwiftUI。絵を描く部分は、Web版と同じ `public/engine` をアプリに入れて使う。

## 動かす

1. ターミナルで、このリポジトリのフォルダーに移り `git pull` と `npm install`、続けて `npm run ort`(計算用の部品が `public/ort` に入る)
2. Xcode 16 以降で `ios/Whatever.xcodeproj` を開く
3. 左の一覧で Whatever(青いアイコン)→ TARGETS の Whatever → Signing & Capabilities → Team に自分の Apple ID を選ぶ
4. iPhoneをつなぎ、上の端末の欄で選んで ▶ を押す

カメラを使うので、シミュレータでは撮れない。iOS 17 以降。iPhone と iPad、縦向きと横向きに対応。

## しくみ

- `Whatever/ContentView.swift` 画面。`Parts.swift` 部品、`Words.swift` 英語と日本語の言葉
- `Whatever/Camera.swift` 撮影。画面に見えていた範囲だけを切り出す
- `Whatever/Studio.swift` 絵を描くページとの受け渡しと、AIへの問い合わせ
- `Whatever/Files.swift` アプリの中のファイルと素材をページに渡す。素材は使った分だけ端末に残す
- `Web/` 絵だけを描くページ。`public/engine/studio.js` を動かす

アプリからの呼び出しは、App Attest で本物のアプリだと確かめる(`Whatever/Pass.swift` と `lib/attest.js`)。Web版は同じ窓口を回数制限つきで使う。Vercel に `APP_ONLY=1` を入れると、Web版からの利用を止められる。
