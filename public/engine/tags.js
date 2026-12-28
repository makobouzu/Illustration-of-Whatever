// 素材と写真の両方に付ける札。[英語(AIが絵と写真を見て判断する)、素材名から付ける正規表現]
// 組ごとに比べ、写真の人や動物と同じ札の素材を選びやすくする
export const TAGS = {
  pose: [
    ['a person standing', '立つ|立って|直立|仁王立ち'], ['a person sitting', '座|椅子に|ソファ|あぐら|正座|腰掛|ベンチ|着席|こたつ'], ['a person lying down on a bed', '寝|横にな|横たわ|ゴロゴロ|ごろごろ|昼寝|ベッド|布団|うつ伏せ|仰向け|だらだら|ぐうたら|怠け'],
    ['a person walking', '歩|散歩|ウォーキング|徘徊'], ['a person running', '走|ランニング|ジョギング|ダッシュ|マラソン'], ['a person crouching or kneeling', 'しゃが|かがむ|ひざまず|土下座|四つん這い'], ['a person jumping', 'ジャンプ|飛び跳ね|飛び上が'], ['a person riding a bicycle or motorcycle', '自転車に|バイクに|スクーターに|に乗る|に乗った|運転'],
  ],
  view: [['a person facing the camera', ''], ['the back of a person seen from behind', '後ろ姿|後姿|後ろ向き|背中|後頭部'], ['the side profile of a person', '横顔|横向き|横から']],
  frame: [['a full body of a person from head to toe', '全身'], ['the upper body of a person, waist up', '上半身|証明写真'], ['a close-up of a face', '顔のイラスト|の顔|表情|アップ']],
  part: [
    ['a person whose face is visible', ''], ['the torso of a person without a head', ''], ['the legs and knees of a person', '(?<!三|一|二)脚のイラスト|膝のイラスト|ひざのイラスト|太もも|ふくらはぎ|足のイラスト'], ['the feet or shoes of a person', '足の裏|足の指|つま先|裸足|素足'],
    ['a close-up of a hand', '(?<![選歌騎投捕助相運転組拱])手のイラスト|手のひら|指のイラスト|拳のイラスト'], ['an arm of a person', '腕のイラスト|二の腕'],
  ],
  act: [
    ['a person looking at a smartphone', 'スマートフォン|スマホ|携帯|SNS|自撮り'], ['a person using a computer', 'パソコン|コンピューター|プログラマ|デスクワーク|テレワーク|タイピング|キーボード'], ['a person reading a book', '読書|本を読|読む|読んで|新聞'], ['a person writing or studying', '書く|書いて|勉強|受験|宿題|メモ'],
    ['a person eating food', '食べ|食事|ランチ|朝食|昼食|夕食|外食'], ['a person drinking', '飲む|飲んで|飲み|乾杯|水分補給'], ['a person cooking in a kitchen', '料理をする|料理を作|調理|炒め|シェフ|コック|キッチン'], ['a person sleeping', '寝ている|眠|居眠り|睡眠|昼寝'], ['a person taking a photo with a camera', '写真を撮|撮影|カメラマン'],
    ['a person playing sports', 'スポーツ|野球|サッカー|テニス|バスケ|バレー|ゴルフ|選手|運動|体操|投げ|打つ|スキー|スノーボード'], ['a person playing music or singing', '演奏|歌|ギター|ピアノ|バイオリン|ドラム|カラオケ|バンド'], ['a person talking or giving a speech', '話す|話し|スピーチ|会話|説明|プレゼン|講演|電話'], ['a person waving or raising hands', '手を振|手を挙|手を上|挙手|万歳|バンザイ|ガッツポーズ'],
    ['a person folding arms or thinking', '腕を組|考え|悩|思い'], ['a person carrying bags or luggage', '買い物|荷物|運ぶ|持つ人|カバン|リュック|旅行'], ['a person cleaning or doing housework', '掃除|洗濯|洗う|家事|アイロン'], ['a person working with tools', '工事|作業|修理|大工|職人|工具'], ['a person holding a baby or a pet', '抱っこ|抱く|抱いて|抱える'], ['a person pointing', '指さ|指差|指を'],
  ],
  mood: [['a smiling happy person', '笑|喜|嬉|楽し'], ['an angry shouting person', '怒|叫|イライラ|キレ'], ['a sad crying person', '泣|悲|落ち込|ショック'], ['a tired person', '疲|だるい|ぐったり|二日酔い|ダウン']],
  age: [['a man', '男性|おじさん|会社員|お父さん|紳士'], ['a woman', '女性|おばさん|お母さん|OL|主婦'], ['a boy', '男の子|少年|男子'], ['a girl', '女の子|少女|女子'], ['a baby', '赤ちゃん|乳児|新生児'], ['an old man', 'おじいさん|お爺さん|老人|高齢'], ['an old woman', 'おばあさん|お婆さん|老婆']],
  wear: [['a person wearing a business suit', 'スーツ|会社員|サラリーマン|ビジネスマン|社長|就活'], ['a person wearing a t-shirt', 'Tシャツ|半袖|タンクトップ'], ['a person wearing a winter coat', 'コート|ダウン|ジャケット|セーター|マフラー|厚着'], ['a person wearing glasses', 'メガネ|眼鏡|サングラス'], ['a person wearing a hat or cap', '帽|キャップ|ヘルメット|ニット帽'], ['a person wearing a face mask', 'マスク'], ['a person wearing a kimono', '着物|浴衣|袴|和服|時代劇|侍'], ['a person wearing a uniform', '制服|学ラン|警察|消防|駅員|警備|ユニフォーム'], ['a person wearing pajamas or a robe', 'パジャマ|部屋着|ルームウェア|バスローブ'], ['a person wearing an apron', 'エプロン|店員|主婦'], ['a bearded person', 'ひげ|髭|ヒゲ'], ['a bald person', 'はげ|ハゲ|薄毛|坊主|スキンヘッド']],
};
export const GROUPS = Object.keys(TAGS);
export const LIST = GROUPS.flatMap((g) => TAGS[g].map(([en, ja]) => ({ g, en, re: ja ? new RegExp(ja) : null })));
// 組ごとの重さ。譲る順番は 物 → 動作 → 向き → 色
export const WEIGHT = { pose: 0.95, view: 0.5, frame: 0.4, part: 0.8, act: 0.85, mood: 0.2, age: 0.5, wear: 0.3 };
// 一緒に写っている物から分かること。[物の番号, 札の頭の文字列, 倍率]
export const HINT = [
  [59, 'a person lying', 5], [57, 'a person sitting', 3], [56, 'a person sitting', 2.5], [13, 'a person sitting', 4], [67, 'a person looking at a smartphone', 5], [63, 'a person using a computer', 5], [66, 'a person using a computer', 3], [73, 'a person reading', 4],
  [39, 'a person drinking', 2.5], [40, 'a person drinking', 4], [41, 'a person drinking', 2.5], [42, 'a person eating', 3], [43, 'a person eating', 2], [44, 'a person eating', 2.5], [45, 'a person eating', 2.5], [53, 'a person eating', 4], [48, 'a person eating', 4], [55, 'a person eating', 3],
  [1, 'a person riding', 4], [3, 'a person riding', 4], [32, 'a person playing sports', 3], [34, 'a person playing sports', 6], [35, 'a person playing sports', 5], [38, 'a person playing sports', 6], [30, 'a person playing sports', 5], [36, 'a person playing sports', 4], [24, 'a person carrying', 3], [26, 'a person carrying', 2.5], [28, 'a person carrying', 4],
];
