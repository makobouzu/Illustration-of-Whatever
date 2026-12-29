// 説明するAIが答えた題名(例:「ベンチに座るお爺さん」)と、素材の題名を文字の並びで照らし合わせる
const clean = (s) => String(s).normalize('NFKC').replace(/のイラスト|イラスト|「|」|『|』|[\s・、。,.!?ー〜~]/g, '').replace(/お(?=爺さん|婆さん|父さん|母さん)/g, '').replace(/おじいさん|高齢者|老人/g, '爺さん').replace(/おばあさん/g, '婆さん').replace(/スマートフォン/g, 'スマホ').replace(/[ァ-ヶ]/g, (c) => c).toLowerCase();
const grams = (s) => { const o = new Map(), add = (g, w) => o.set(g, Math.max(o.get(g) ?? 0, w)); for (let i = 0; i < s.length; i++) { if (/[一-龥]/.test(s[i])) add(s[i], 0.5); if (i + 1 < s.length) add(s.slice(i, i + 2), 1); if (i + 2 < s.length) add(s.slice(i, i + 3), 1.2); } return o; };

// 題名からは分からないが、絵の中に顔が描かれている素材(「引き戸のイラスト」など)に印を付ける。faces.bin は、その題名の一覧
export function faces(list, bin) {
  const has = new Set(bin), out = new Uint8Array(list.length);
  list.forEach((t, i) => { let h = 2166136261; for (let k = 0; k < t.length; k++) h = Math.imul(h ^ t.charCodeAt(k), 16777619); if (has.has(h >>> 0)) out[i] = 1; });
  return out;
}
// 生き物や、顔があってもおかしくない物の名前
export const ALIVE = /人|男|女|子供|子ども|少年|少女|赤ちゃん|爺|じい|婆|ばあ|おじ|おば|者|員|生徒|先生|選手|家族|親|猫|犬|鳥|魚|虫|動物|熊|クマ|パンダ|ぬいぐるみ|キャラ|像|雛|お面|サンタ|雪だるま|顔|ポスター|写真|看板|絵画/;

export class Names {
  constructor(list) {
    this.list = list; this.n = list.length; this.at = new Map(); this.len = new Float32Array(this.n);
    // かっこの中(男性、背景素材など)は補足なので軽く見る
    list.forEach((t, i) => {
      const s = String(t).normalize('NFKC'), main = grams(clean(s.replace(/\(.*?\)/g, ''))), sub = grams(clean((s.match(/\((.*?)\)/g) ?? []).join('').replace(/[()]/g, '')));
      for (const [g, w] of sub) if (!main.has(g)) main.set(g, w * 0.35);
      for (const [g, w] of main) { let a = this.at.get(g); if (!a) this.at.set(g, (a = [])); a.push(i, w); }
    });
    for (const [g, a] of this.at) { const idf = this.idf(a); for (let k = 0; k < a.length; k += 2) this.len[a[k]] += (a[k + 1] * idf) ** 2; }
    for (let i = 0; i < this.n; i++) this.len[i] = Math.sqrt(this.len[i]) || 1;
  }
  idf(a) { return Math.log(1 + this.n / (a.length / 2)); }
  // 候補の題名をいくつか受け取り、全素材との近さ(0〜1)を返す。後ろの候補ほど少し軽くする
  match(titles) {
    const out = new Float32Array(this.n), v = new Float32Array(this.n);
    // ひらがなだけの言葉は、カタカナの題名も探す(じょうろ→ジョウロ)
    const all = titles.slice(0, 4).flatMap((t, q) => (/^[ぁ-んー]{3,}$/.test(t) ? [[t, q], [t.replace(/[ぁ-ん]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 96)), q]] : [[t, q]]));
    all.forEach(([t, q]) => {
      const g = grams(clean(String(t).slice(0, 40)).replace(/[()]/g, '')); let z = 0; v.fill(0);
      for (const [k, w] of g) { const a = this.at.get(k), f = a ? this.idf(a) : Math.log(1 + this.n); z += (w * f) ** 2; if (a) for (let i = 0; i < a.length; i += 2) v[a[i]] += w * f * a[i + 1] * f; }
      z = Math.sqrt(z) || 1; for (let i = 0; i < this.n; i++) if (v[i]) out[i] = Math.max(out[i], (v[i] / z / this.len[i]) * (1 - q * 0.08));
    });
    return out;
  }
}
