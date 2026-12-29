// 素材の絵そのものをAIに見せて作った索引(eye.txt)を読む。向き、姿勢、人数、写っている範囲、見た目の言葉、見立て。
// 1行が素材1件: 向き・姿勢・人数・範囲の4文字と、「見た目の言葉,…/見立て,…」
const FACE = { f: [0, 1], b: [0, -1], l: [-1, 0], r: [1, 0], q: [-1, 1], e: [1, 1], z: [-1, -1], c: [1, -1] }; // [左右, 前後]
const NAME = { f: '正面', b: '後ろ', l: '左向き', r: '右向き', q: '左前', e: '右前', z: '左後ろ', c: '右後ろ' };
const POSE = { 立: '立つ', 歩: '歩く', 走: '走る', 座: '座る', 床: '床に座る', し: 'しゃがむ', 寝: '寝る', 屈: 'かがむ', 乗: '乗る', 跳: '跳ぶ' };
// 似た姿勢。全く同じでなくても、少しは点を付ける
const NEAR = ['立歩', '歩走', '座乗', '床し', 'し屈', '座床', '走跳'];
export const aim = (s) => (!s || s === 'none' ? null : [/left/.test(s) ? -1 : /right/.test(s) ? 1 : 0, /back/.test(s) ? -1 : /front/.test(s) ? 1 : 0]);
export const seal = (list) => { let h = 2166136261; for (const t of list) for (let k = 0; k < t.length; k++) h = Math.imul(h ^ t.charCodeAt(k), 16777619); return h >>> 0; };

export class Eye {
  constructor(text) {
    const l = text.split('\n'), n = l.length - 1; this.n = n;
    this.face = new Array(n); this.pose = new Array(n); this.count = new Uint8Array(n); this.range = new Array(n); this.look = new Array(n); this.key = new Array(n);
    this.words = new Map(); this.like = new Map();
    const put = (m, s, i) => { for (const w of s.split(',')) if (w.length > 1) { let a = m.get(w); if (!a) m.set(w, (a = [])); a.push(i); } };
    for (let i = 0; i < n; i++) {
      const t = l[i + 1]; this.key[i] = t[0] ?? '-'; this.face[i] = FACE[t[0]] ?? null; this.pose[i] = t[1] ?? '-'; this.count[i] = Number(t[2]) || 0; this.range[i] = t[3] ?? '-';
      const [w, m] = t.slice(4).split('/'); this.look[i] = w ?? ''; if (w) put(this.words, w, i); if (m) put(this.like, m, i);
    }
  }
  // 言葉が、索引のどの素材に当てはまるか。珍しい言葉ほど重くする
  find(list, m = this.words) {
    const out = new Map();
    for (const q0 of new Set(list)) {
      const q = String(q0 ?? '').normalize('NFKC').replace(/\s/g, '').slice(0, 24); if (q.length < 2) continue; const hit = new Map();
      const add = (w, s) => { const a = m.get(w), v = s * Math.min(1, Math.log(this.n / a.length) / 7); for (const i of a) if ((hit.get(i) ?? 0) < v) hit.set(i, v); };
      // 言葉の中に含まれる索引の語と、言葉を含む索引の語
      for (let x = 0; x < q.length - 1; x++) for (let y = x + 2; y <= q.length; y++) { const w = q.slice(x, y); if (m.has(w)) add(w, w === q ? 1 : w.length > 2 || /[一-龥ァ-ヶ]/.test(w) ? 0.75 : 0.3); }
      for (const w of this.pairs(m).get(q.slice(0, 2)) ?? []) if (w !== q && w.includes(q)) add(w, 0.8 * Math.max(0.5, q.length / w.length));
      for (const [i, v] of hit) out.set(i, (out.get(i) ?? 0) + v);
    }
    return out;
  }
  pairs(m) {
    const has = (this.pair ??= new Map()); if (!has.has(m)) { const o = new Map(); for (const w of m.keys()) for (let k = 0; k < w.length - 1; k++) { const g = w.slice(k, k + 2); let a = o.get(g); if (!a) o.set(g, (a = [])); a.push(w); } has.set(m, o); }
    return has.get(m);
  }
  // 向きの合い具合(-1〜1)。左右は裏返せばよいので、前後と「横かどうか」を見る。文字のある絵は裏返せない
  turn(i, want, fixed) {
    const f = this.face[i]; if (!want || !f) return 0;
    if (want[1] * f[1] < 0) return -1;
    if (want[0] && f[0] && want[0] !== f[0] && fixed) return -0.6;
    return 1 - Math.abs(want[1] - f[1]) * 0.6 - Math.abs(Math.abs(want[0]) - Math.abs(f[0])) * 0.6;
  }
  act(i, want) { const p = this.pose[i]; if (!want || want === '-' || p === '-') return 0; return p === want ? 1 : NEAR.some((g) => g.includes(p) && g.includes(want)) ? 0.3 : p === '他' || want === '他' ? 0 : -0.5; }
  // 素材選びのAIに渡す短い説明
  note(i) { return [NAME[this.key[i]], POSE[this.pose[i]], this.count[i] > 1 ? `${this.count[i]}人` : '', this.look[i].split(',').slice(0, 3).join('、')].filter(Boolean).join('・').slice(0, 36); }
}
