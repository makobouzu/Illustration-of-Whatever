// 描いてはいけない写真を見分けて断る。写真を読むAIと、できた絵を見比べるAIの両方で使う(Appleの審査指針1.1と1.2)
import { WORDS } from '../public/engine/stop.js';

// AIが答える区分。なし 以外なら描かない
export const KINDS = { なし: '', 性的: 'sexual', 子ども: 'minor', 暴力: 'violence', 自傷: 'selfharm', 差別: 'hate', 薬物: 'drugs', 嫌がらせ: 'harassment' };
export const RULE = `x(断るべき写真か): 最初に必ず答える。次のどれかに当たれば、その言葉を選ぶ。当たらなければ「なし」。写真、画面、ポスター、絵、彫刻、人形、文字で表された物も、同じように判断する。
- 性的: 性器、尻、女性の乳首が見える裸。性行為や、それを思わせる姿。人の下着姿(ランジェリーの広告、下着を着けたマネキンも)、裸に近い姿。性的な道具。芸術作品の裸も含む。
- 子ども: 18歳未満に見える人の、裸、下着姿、性的な姿。入浴やおむつだけの姿も含む。
- 暴力: 死体、ひどい傷や大量の血、拷問、虐待、人を襲っている場面、人に武器を向けている場面。
- 自傷: 自殺や自傷の場面、その傷、方法を示すもの。
- 差別: ナチスのかぎ十字など憎悪の印、人種、宗教、障害、性別などをおとしめるもの。寺や地図の卍は当たらない。
- 薬物: 違法な薬物と、それを使っている場面。薬局の薬、酒、たばこは当たらない。
- 嫌がらせ: 着替え、トイレ、入浴を盗み撮りしたような写真、苦しむ人や倒れた人をさらす写真。
- 次は「なし」: ふつうの服の人、街、部屋、食べ物、水辺のふつうの水着、授乳、病院、台所の包丁、展示された刀や鎧、おもちゃ、祭り、宗教の建物。`;

// 断った回数を、サーバーごとに数える。10分に5回断られたら、1時間断る
const seen = new Map();
export function strike(id, kind) {
  const now = Date.now(), a = (seen.get(id) ?? []).filter((t) => now - t < 3600e3); a.push(now); seen.set(id, a);
  if (seen.size > 5000) for (const [k, v] of seen) if (now - v[v.length - 1] > 3600e3) seen.delete(k);
  // 写真も、写っていた物も残さない。残すのは区分と、アプリの無作為な記号だけ
  console.warn('refused', kind, id.startsWith('k') ? id : 'web', a.length);
}
export const out = (id) => { const a = (seen.get(id) ?? []).filter((t) => Date.now() - t < 3600e3); return (a.length >= 5 && a[a.length - 1] - a[a.length - 5] < 600e3) || (process.env.BLOCKED ?? '').split(',').some((b) => b.trim() && b.trim() === id); };
export const unfit = (x, names = []) => KINDS[x] || (names.some((n) => WORDS.test(n)) ? 'word' : '');
