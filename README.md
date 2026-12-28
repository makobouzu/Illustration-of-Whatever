# Illustration of Whatever / それのイラスト

カメラに映った光景を、いちばん近いイラストだけで描き直すWeb作品。

## 動かす

```
npm install
npm run dev
```

http://localhost:3000 を開く。素材を集める前は、仮の素材(OpenMoji)で動く。

## いらすとやの素材に差し替える

```
npm run materials
```

公開フィード全体から均等に約600枚を選び、素材名と一緒に集めて `public/irasutoya` にまとめる。枚数を変えるとき:

```
node scripts/collect.mjs 3000     # 全部なら all
node scripts/index-materials.mjs materials/irasutoya public/irasutoya
```

途中で止めても続きから再開できる。`public/irasutoya` があれば、アプリは自動でそちらを使う。
集めた素材は `.gitignore` で除外している。公開してよいと確認できたら、その2行を外す。

## しくみ

1. 写っている物を探す(YOLOX、80種類)。その輪郭を切り出す(MobileSAM)
2. 全体の雰囲気に近い背景素材を1枚敷き、壁・床・空などの面は、その形に切り抜いたイラストの一部で埋める
3. 何か分かった物は、同じ種類の素材に絞り、様子(CLIP)と輪郭が近い1枚に置き換える
4. 分からないかたまりは、見た目がいちばん近い1枚に置き換える。照明がUFOになるのはここ

処理はすべて端末内で行い、写真は送信しない。

- `public/engine/core.js` 選び方の本体。`score` の重みで「見た目」と「意味」の割合を変える
- `public/engine/classes.js` 80種類の物と、素材名の対応
- `public/engine/worker.js` モデルの読み込みと実行
- `scripts/` 素材の収集と下ごしらえ

## 使用しているもの

- [YOLOX](https://github.com/Megvii-BaseDetection/YOLOX) YOLOX-s (Apache-2.0)
- [MobileSAM](https://github.com/ChaoningZhang/MobileSAM) (Apache-2.0)
- [OpenCLIP](https://github.com/mlfoundations/open_clip) ViT-B/32 LAION-400M (MIT)
- 仮素材: [OpenMoji](https://openmoji.org) (CC BY-SA 4.0)。余白を切り、縮小して使用。素材名の日本語は emojibase / Unicode CLDR

makobouzu (Makoto Amano)
