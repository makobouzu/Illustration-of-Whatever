# Illustration of Whatever / いらすとカメラ

カメラに映った光景を、いちばん近いイラストだけで描き直すWeb作品。

いらすとやの素材には、一枚ずつ「〇〇のイラスト」という名前が付いている。題名は、その「〇〇」に「それ」とだけ置いたもの。

## 動かす

```
npm install
npm run dev
```


## いらすとやの素材に差し替える

```
node scripts/collect.mjs all      # 集める(枚数でも指定できる)。止めても続きから再開
node scripts/index-materials.mjs materials/irasutoya public/irasutoya
```

`public/irasutoya` があれば、手元ではそちらが使われる。元画像(`materials`)もまとめた物も、Gitには入れない。

## 素材の置き場所

素材は、画像をつなげた `pack-NN.bin`(1個約12MB)と、選ぶための小さな索引に分かれる。
アプリは索引だけを最初に読み、画像は選ばれた1枚ずつを範囲指定(Range)で読む。

公開するときは、素材集を Cloudflare R2 に置き、Vercelの環境変数に住所を入れる。

```
npx wrangler login
npm run upload
```

```
NEXT_PUBLIC_MATERIALS_URL=https://<置き場所>
```

読み取りを許す作品の住所は `library/cors.json` に書く。住所を変えたら、直してもう一度 `npm run upload`。

## 説明するAI

Vercel上では AI Gateway のクレジットがあれば、鍵の設定なしで動く。手元で使うときは `.env.local` に鍵を書く(gitには入れない)。

```
AI_GATEWAY_API_KEY=<Vercelの AI Gateway で作った鍵>
```

手元の写真を選んで試すボタンは、環境変数 `NEXT_PUBLIC_TRY=1` のときだけ出る。

`DESCRIBE=off` で止められ、`DESCRIBE_MODEL` でモデルを変えられる。

## しくみ

1. 写っている物を探す(YOLOX、80種類)。その輪郭を切り出す(MobileSAM)
2. 全体の雰囲気に近い背景素材を1枚敷き、壁・床・空などの面は、その形に切り抜いたイラストの一部で埋める
3. 何か分かった物は、同じ種類の素材に絞り、様子(CLIP)と輪郭が近い1枚に置き換える
   優先する順番は 物 → 動作 → 向き → 色。人や犬・猫には「札」(姿勢、向き、動作、写り方、年代、服など)を付けて照合する
   頭が画面の外にあるなど体の一部しか写っていない人は、人物の絵の胴体や脚だけを使う
4. 分からないかたまりは、見た目がいちばん近い1枚に置き換える。照明がUFOになるのはここ

縮めた写真(長辺768px)と描いた絵を、サーバー経由でAI(Google Gemini)に見せる。写真はどこにも保存せず、学習に使わない設定で送る。それ以外の処理は端末の中で行う。AIに届かないときは、端末の中の判断だけで描く。

- `public/engine/studio.js` 写真から絵ができるまでの流れと、絵の重ね方。画面(`app/Whatever.js`)からは切り離してある
- `public/engine/core.js` 選び方の本体。`score` の重みで「見た目」と「意味」の割合を変える
- `public/engine/classes.js` 80種類の物と、素材名の対応
- `scripts/refine.mjs` 素材集の仕上げ。題名だけで決めた分類を絵で確かめ、左右の向きと文字の有無を書き足す。`npm run refine` でいつでもかけ直せる
- `library/ledger.json` 人の目で確かめた台帳(素材の番号で管理)。`facing-right` 右向き、`facing-left` 左向き、`facing-none` 正面、`letters` 文字入り、`scene` 場面の絵、`skip` 使わない。直したら `npm run refine`
- `public/irasutoya/ledger.csv` 全素材の一覧。表計算ソフトで開いて、番号や判定を確かめる
- `app/api/describe/route.js` 縮めた写真(長辺768px)を小型のAIに見せ、写っている物を素材名の言葉で返す。写真は保存しない。届かなければ端末の中の判断だけで描く
- `public/engine/names.js` AIの答えた言葉と素材の題名を、文字の並びで照らし合わせる
- `public/engine/words.js` 412の物の言葉と、素材名の日本語の対応
- `public/engine/tags.js` 札の一覧。素材には下ごしらえの時に、素材名とAI(CLIP)の両方で付ける。写真には撮影のたびに付ける
- `public/engine/worker.js` モデルの読み込みと実行
- `scripts/` 素材の収集と下ごしらえ

## iPhone版

`ios/` にある。動かし方は `ios/README.md`。絵を描く部分(`public/engine`)はWeb版と共通なので、ここを直すと両方に効く。

## 使用しているもの

- [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) YOLOX-s (Apache-2.0)
- [YuNet](https://github.com/ShiqiYu/libfacedetection.train) 顔の検出 (BSD-3-Clause)
- [MobileSAM](https://github.com/ChaoningZhang/MobileSAM) (Apache-2.0)
- [OpenCLIP](https://github.com/mlfoundations/open_clip) ViT-B/32 LAION-400M (MIT)

makobouzu (Makoto Amano)

## 描き方の決まり

- 写真のAIは、画面の下地になる「面」(空・道路・壁など)と、その上の「物」を答える。
- 面は `public/engine/areas.js` の素材を、写真の色に寄せて敷く。物の素材は、形は変えず(大きさ・左右・縦横の比だけ合わせる)、乗り物・家具・建物・人の服などの主な色だけを写真に寄せる(`public/engine/dye.js`)。
- よく写る物に使う素材は `public/engine/kinds.js` で決めている。変な素材が選ばれたら、ここを直す。
- 名前に合う素材がない物は描かない。
- `public/engine/eye.txt` は、素材の絵をAIに見せて作った索引(向き、姿勢、人数、写っている範囲、見た目の言葉)。素材の数や順番が変わると使われなくなるので、作り直す。
- 描いた後で `/api/review` が写真と見比べ、差し替え、移動、描き足しをする。
- 素材は2段階で選ぶ。`/api/describe` が写真を見て物の名前と検索語を答え、その語で集めた候補の題名を `/api/choose` が読んで選ぶ(こちらに写真は送らない)。最後に形・向き・色で1枚に決める。頼み方の文は `app/api/describe/route.js` と `lib/choose.js`。
- 建物の密集した街と人混みは、たくさんの絵を奥から手前へ並べて埋める
- 災害や事故の素材は、写真にその様子がなければ使わない
- 森、店内の通路、部屋など、合う一枚絵の背景があるときは、面を塗らずにそれを舞台にする(`public/engine/stages.js`)
- 描き終わったら、写真、番号を振った絵、差し替え候補の一覧をAI(`/api/review`)に見せ、差し替え、移動、消去、描き足しをする。使うAIは環境変数 `DESCRIBE_MODEL` で変えられる
