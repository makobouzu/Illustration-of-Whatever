// なにを見ても、いちばん近いイラストを返すための処理。DOMに依存しないので、
// ブラウザ(worker.js)と素材の下ごしらえ(scripts/index-materials.mjs)で共用する。

import { WORN } from './classes.js';
import { ALIVE } from './names.js';
import { KINDS, COCO, HUMAN, MANY, BACKS, CROWD, HARSH, TOWN, plain } from './kinds.js';
import { AREAS, WEAR, STRETCH, FLAT, SIDE } from './areas.js';
import { STAGES } from './stages.js';
import { LIST, GROUPS, WEIGHT, HINT } from './tags.js';
import { aim } from './eye.js';
import { hex, same } from './dye.js';

export const G = 256; // 領域と見比べに使う格子の長辺
export const T = 12; // 素材の縮図の一辺
export const D = 512; // CLIPの特徴の次元
export const R = 128; // 素材と比べるときに縮めた次元
export const REC = 8; // 素材1件の情報(u32×8)。形は scripts/index-materials.mjs を参照
export const FLAG = { plain: 1, group: 2, human: 4, back: 8, letter: 16, solo: 32 };
const WORDS = (G * G) / 32;

export function resizeRGBA(src, sw, sh, dw, dh) {
  // 面積平均(縮小)と最近傍(拡大)。アルファは乗算してから平均する
  const out = new Uint8ClampedArray(dw * dh * 4);
  for (let y = 0; y < dh; y++) {
    const y0 = Math.floor((y * sh) / dh);
    const y1 = Math.max(y0 + 1, Math.floor(((y + 1) * sh) / dh));
    for (let x = 0; x < dw; x++) {
      const x0 = Math.floor((x * sw) / dw);
      const x1 = Math.max(x0 + 1, Math.floor(((x + 1) * sw) / dw));
      let r = 0, g = 0, b = 0, a = 0, n = 0;
      for (let v = y0; v < y1; v++)
        for (let u = x0; u < x1; u++) {
          const i = (v * sw + u) * 4, al = src[i + 3];
          r += src[i] * al; g += src[i + 1] * al; b += src[i + 2] * al; a += al; n++;
        }
      const o = (y * dw + x) * 4;
      if (a) { out[o] = r / a; out[o + 1] = g / a; out[o + 2] = b / a; }
      out[o + 3] = a / n;
    }
  }
  return out;
}

export function rgb2lab(r, g, b, out, o) {
  const f = (c) => { c /= 255; return c > 0.04045 ? ((c + 0.055) / 1.055) ** 2.4 : c / 12.92; };
  r = f(r); g = f(g); b = f(b);
  const h = (t) => (t > 0.008856 ? Math.cbrt(t) : 7.787 * t + 16 / 116);
  const x = h((0.4124 * r + 0.3576 * g + 0.1805 * b) / 0.95047);
  const y = h(0.2126 * r + 0.7152 * g + 0.0722 * b);
  const z = h((0.0193 * r + 0.1192 * g + 0.9505 * b) / 1.08883);
  out[o] = 116 * y - 16; out[o + 1] = 500 * (x - y); out[o + 2] = 200 * (y - z);
}

const CM = [0.48145466, 0.4578275, 0.40821073], CS = [0.26862954, 0.26130258, 0.27577711];

// 絵の込み入り具合を4段階で出す。0は無地に近く、3は文字や柄で埋まっている
export function busyness(d, w, h) {
  let e = 0, n = 0; const y = (i) => d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11, st = 4;
  for (let v = 0; v + st < h; v += 2) for (let u = 0; u + st < w; u += 2) { const i = (v * w + u) * 4, a = i + st * 4, b = i + st * w * 4; if (d[i + 3] < 200 || d[a + 3] < 200 || d[b + 3] < 200) continue; const l = y(i); if (Math.abs(l - y(a)) + Math.abs(l - y(b)) > 34) e++; n++; }
  const q = n ? e / n : 1; return q < 0.05 ? 0 : q < 0.12 ? 1 : q < 0.22 ? 2 : 3;
}

// 正方形のRGBA(白地に重ねる)をCLIPの入力に変える
export function clipInput(list) {
  const S = 224, t = new Float32Array(list.length * 3 * S * S);
  list.forEach((im, k) => {
    for (let i = 0; i < S * S; i++) {
      const a = im[i * 4 + 3] / 255;
      for (let c = 0; c < 3; c++)
        t[k * 3 * S * S + c * S * S + i] = ((im[i * 4 + c] * a + 255 * (1 - a)) / 255 - CM[c]) / CS[c];
    }
  });
  return t;
}

const pop = (v) => { v -= (v >>> 1) & 0x55555555; v = (v & 0x33333333) + ((v >>> 2) & 0x33333333); return (((v + (v >>> 4)) & 0x0f0f0f0f) * 0x01010101) >>> 24; };
const bit = (m, i) => (m[i >>> 5] >>> (i & 31)) & 1;

// 点の集まりの長い方向(ラジアン)と、短い方向に対する長さの比
function axis(at) {
  let x = 0, y = 0, a = 0, b = 0, c = 0; const n = at.length; if (n < 3) return [0, 1];
  for (const p of at) { x += p[0]; y += p[1]; } x /= n; y /= n;
  for (const p of at) { a += (p[0] - x) ** 2; b += (p[1] - y) ** 2; c += (p[0] - x) * (p[1] - y); }
  const d = Math.hypot(a - b, 2 * c); return [Math.atan2(2 * c, a - b) / 2, Math.sqrt((a + b + d) / Math.max(1e-6, a + b - d))];
}
// 手に持つ道具など、どの向きに置かれていてもおかしくない物
const LOOSE = new Set([25, 34, 35, 36, 37, 38, 42, 43, 44, 46, 65, 67, 73, 76, 79]);
// 手に持って顔の前に来やすい物
const HELD = new Set([25, 26, 30, 31, 32, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45, 46, 47, 48, 49, 50, 51, 52, 53, 54, 55, 63, 65, 66, 67, 73, 76, 78, 79]);
// 決まった輪郭がなく、広がっている物
const SPREAD = /布団|毛布|ブランケット|シーツ|タオルケット/;
const BLOCK = /街並み|町並み|ビル群|建物群|家並み|ビル街|住宅街/;
const HOUSE = /^(建物|ビル|高層ビル|マンション|アパート|家|長い建物|倉庫|病院|学校|工場|お店|飲食店|中華料理店|喫茶店|コンビニ|閉まった店|駅|店|住宅|商店)$/;
const LIGHTING = [1, 1, 1, 0.9, 0.96, 1]; // 壁の向きごとに明るさを少し変えて、部屋の角を分かりやすくする
const areas0 = (r) => r.strict; // 同じ人の絵を並べない
// 題名の性別と年代が、説明と食い違わないか
const ok = (title, type) => { const F = /女|婆/.test(type), kid = /子$|赤/.test(type), old = /爺|婆/.test(type), f = /女|おばさん|婆|ばあ|母|メイド/.test(title), m = /男|おじさん|爺|じい|父/.test(title); return !(F && m && !f) && !(!F && f && !m) && !(!kid && /の子|少年|少女|子供|赤ちゃん|小学生/.test(title)) && !(!old && /爺|婆|じい|ばあ|老人|高齢/.test(title)); };
const fits = (title, type) => { const f = /女|おばさん|婆/.test(title), old = /爺|婆/.test(title), kid = /子|少年|少女/.test(title), F = /女|婆/.test(type); return f === F && old === /爺|婆/.test(type) && kid === /子$/.test(type); };
// 面そのものの色。空や水や草は写真の色を測ったほうがよい。暗い写真でも、測った色を使う
const hue = (a, s) => (/空|水|森|芝生|街並み|横断歩道/.test(a.kind) || (s.mean ??= dim(s.rgb)) < 70 ? null : hex(a.color));
const LOW = new Set(['道路', '石畳', 'タイル', '芝生', '土', '砂', '水', '雪', '木の床', '砂利', '畳', 'カーペットの床', '歩道', '横断歩道', '机の上', '木の机の上']); // 地面や床。上へは広がりにくくする
const BABY = LIST.findIndex((t) => t.en === 'a person holding a baby or a pet');
const BANDS = [[0, 0.17], [0.42, 0.67], [0.7, 0.95]];

export class Library {
  constructor({ rec, emb, thumb, proj, tag, note, front, conceptEmb, classEmb, tagEmb, photoMean }) {
    this.note = note ?? null; this.front = front ?? null; // 素材の左右の向き(正が左)と、写真の向きを読むための物差し
    this.tag = tag; this.tagEmb = tagEmb; // 札。1件につき64bit(u32×2)
    const n = (this.n = rec.length / REC);
    this.rec = rec; this.emb = emb; this.proj = proj; this.photoMean = photoMean; this.scale = 0.45 / 127;
    this.conceptEmb = conceptEmb; this.nc = conceptEmb.length / D; this.conceptMeanP = new Float32Array(this.nc);
    for (let c = 0; c < this.nc; c++) for (let k = 0; k < D; k++) this.conceptMeanP[c] += photoMean[k] * conceptEmb[c * D + k];
    this.classEmb = classEmb; this.cls = new Map();
    this.lab = new Int8Array(n * T * T * 3); this.op = new Uint8Array(n * T * T);
    this.mean = new Float32Array(n * 3); this.fill = new Float32Array(n); this.aspect = new Float32Array(n); this.used = new Uint16Array(n); this.flag = new Uint8Array(n);
    // 縮図の色は32768通りしかないので、先に表を作っておく
    const table = new Int8Array(32768 * 3), q = [0, 0, 0];
    for (let v = 0; v < 32768; v++) { rgb2lab(((v >> 10) & 31) * 8.226, ((v >> 5) & 31) * 8.226, (v & 31) * 8.226, q, 0); for (let c = 0; c < 3; c++) table[v * 3 + c] = Math.round(q[c]); }
    for (let i = 0; i < n; i++) {
      this.aspect[i] = (rec[i * REC] & 65535) / (rec[i * REC] >>> 16); this.flag[i] = rec[i * REC + 3] & 255;
      let c = 0, L = 0, A = 0, B = 0;
      for (let j = i * T * T; j < (i + 1) * T * T; j++) {
        const v = thumb[j]; if (!(v & 1)) continue;
        const k = (v >> 1) * 3; this.op[j] = 1; c++;
        L += this.lab[j * 3] = table[k]; A += this.lab[j * 3 + 1] = table[k + 1]; B += this.lab[j * 3 + 2] = table[k + 2];
      }
      c = c || 1; this.fill[i] = c / (T * T); this.mean[i * 3] = L / c; this.mean[i * 3 + 1] = A / c; this.mean[i * 3 + 2] = B / c;
    }
    // 絵の長い方向(軸)と細長さ。人の絵は、頭の中で肌がどちらに寄っているかで顔の向きを見る
    this.axis = new Float32Array(n); this.long = new Float32Array(n); this.look = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const at = [], asp = this.aspect[i]; for (let v = 0; v < T; v++) for (let u = 0; u < T; u++) if (this.op[i * T * T + v * T + u]) at.push([((u + 0.5) / T) * asp, (v + 0.5) / T]);
      [this.axis[i], this.long[i]] = axis(at);
      let a = 0, na = 0, b = 0, nb = 0;
      for (let v = 0; v < 5; v++) for (let u = 0; u < T; u++) { const j = i * T * T + v * T + u; if (!this.op[j]) continue; a += u; na++; const L = this.lab[j * 3], A = this.lab[j * 3 + 1], B = this.lab[j * 3 + 2]; if (L > 62 && A > 5 && A < 38 && B > 9 && B < 50) { b += u; nb++; } }
      this.look[i] = nb > 3 && nb < na * 0.85 ? (b / nb - a / na) / T : 0;
    }
    // 人や顔が描かれた絵。人のいない所には使わない
    this.folk = Uint8Array.from(this.flag, (f) => (f & (FLAG.human | FLAG.group) ? 1 : 0));
    // 肌の色がある絵か。棒人間やシルエットを、人の置き換えに使わないため
    this.skin = new Uint8Array(n);
    for (let i = 0; i < n; i++) { let c = 0; for (let j = i * T * T; j < (i + 1) * T * T; j++) if (this.op[j] && this.lab[j * 3] > 62 && this.lab[j * 3 + 1] > 5 && this.lab[j * 3 + 1] < 38 && this.lab[j * 3 + 2] > 9 && this.lab[j * 3 + 2] < 50) c++; this.skin[i] = c >= 3 ? 1 : 0; }
    // 色を、上・中・下の3段の代表色で持つ。人なら髪、上着、ズボンにあたる
    this.band = new Int8Array(n * 9);
    for (let i = 0; i < n; i++) BANDS.forEach(([a, b], k) => {
      const l = [[], [], []];
      for (let v = Math.floor(a * T); v < Math.ceil(b * T); v++) for (let u = 2; u < T - 2; u++) { const j = i * T * T + v * T + u; if (this.op[j]) for (let c = 0; c < 3; c++) l[c].push(this.lab[j * 3 + c]); }
      for (let c = 0; c < 3; c++) this.band[i * 9 + k * 3 + c] = l[c].length ? l[c].sort((x, y) => x - y)[l[c].length >> 1] : this.mean[i * 3 + c];
    });
    // 絵の一部だけを使えるように、4×4に分けた各部分の平均の色と、色のばらつきを持つ
    this.patch = new Int8Array(n * 16 * 3); this.rough = new Uint8Array(n * 16);
    for (let i = 0; i < n; i++) for (let k = 0; k < 16; k++) {
      let c = 0, L = 0, A = 0, B = 0, q2 = 0;
      for (let v = 0; v < 3; v++) for (let u = 0; u < 3; u++) { const j = i * T * T + ((k >> 2) * 3 + v) * T + (k & 3) * 3 + u; if (!this.op[j]) continue; c++; const l = this.lab[j * 3], a = this.lab[j * 3 + 1], b = this.lab[j * 3 + 2]; L += l; A += a; B += b; q2 += l * l + a * a + b * b; }
      const o = i * 16 + k; if (c < 9) { this.rough[o] = 255; continue; }
      L /= 9; A /= 9; B /= 9; this.patch[o * 3] = L; this.patch[o * 3 + 1] = A; this.patch[o * 3 + 2] = B; this.rough[o] = Math.min(200, Math.sqrt(Math.max(0, q2 / 9 - L * L - A * A - B * B)));
    }
    const wide = (i) => this.aspect[i] > 0.6 && this.fill[i] > 0.93, all = [...this.flag.keys()];
    this.back = all.filter((i) => this.flag[i] & FLAG.back && wide(i));
    // 背景素材がなければ、人の写っていない四角い絵で代わりをする
    if (this.back.length < 5) this.back = all.filter((i) => this.fill[i] > 0.985 && wide(i) && !(this.flag[i] & (FLAG.human | FLAG.group | FLAG.solo)));
  }

  // 絵を見て作った索引を使う。人の有無と顔の向きは、題名や色からの推測より、こちらを優先する
  see(eye) {
    this.eye = eye;
    for (let i = 0; i < this.n; i++) {
      if (eye.key[i] === '-' && eye.pose[i] === '-' && !eye.look[i]) continue;
      this.folk[i] = eye.count[i] > 0 || (eye.pose[i] !== '-' && eye.range[i] !== 'o') ? 1 : 0;
      if (eye.count[i] === 1) this.look[i] = eye.face[i] ? eye.face[i][0] * 0.2 : 0;
    }
  }
  // 顔が描かれた素材の印を、題名から分かった人の絵の印に足す
  mark(face) { this.folk = this.folk.map((v, i) => (v || face[i] ? 1 : 0)); }

  // 使わない素材(stop.js)を、形・色・意味のどの選び方でも出てこないようにする
  ban(list) {
    this.off = Uint8Array.from(list, (v) => (v ? 1 : 0));
    this.off.forEach((v, i) => { if (!v) return; this.fill[i] = -1e6; this.flag[i] |= FLAG.plain; this.folk[i] = 0; for (let k = 0; k < 16; k++) this.rough[i * 16 + k] = 255; this.op.fill(0, i * T * T, (i + 1) * T * T); });
    this.back = this.back.filter((i) => !this.off[i]);
  }

  // 写真の中の人(動物)に札を付ける。組ごとに確率にして返す
  read(e, center, near, wide, animal, cut) {
    const p = new Float32Array(LIST.length);
    LIST.forEach((t, k) => { let d = 0; for (let j = 0; j < D; j++) d += (e[j] - center[j]) * this.tagEmb[k * D + j]; p[k] = d; });
    for (const g of GROUPS) {
      const at = LIST.map((t, k) => (t.g === g ? k : -1)).filter((k) => k >= 0), m = Math.max(...at.map((k) => p[k])); let z = 0;
      for (const k of at) {
        p[k] = Math.exp((p[k] - m) * 45);
        if (animal && (g !== 'pose' || k > 3)) { p[k] = 1e-6; z += 1e-6; continue; }
        for (const [c, name, f] of HINT) if (near.has(c) && LIST[k].en.startsWith(name)) p[k] *= f;
        // 足元まで写っているかは、画面の下で切れているかどうかで分かる
        if (g === 'frame') p[k] = LIST[k].en.startsWith('a full') ? (cut ? p[k] * 0.06 : 20) : p[k];
        // 横に長く写っていれば寝ている、縦に長ければ寝ていない
        if (LIST[k].en.startsWith('a person lying')) p[k] *= wide > 1.5 ? 6 : wide > 1.1 ? 2 : wide < 0.7 ? 0.1 : 1;
        // 全身が細長く写っていれば、しゃがんでも座ってもいない
        if (!animal && wide < 0.6 && (cut ? /crouching/ : /crouching|sitting/).test(LIST[k].en)) p[k] *= wide < 0.5 ? 0.06 : 0.3;
        z += p[k];
      }
      for (const k of at) p[k] /= z;
    }
    return p;
  }
  // 札の合い具合。同じ札なら加点、写真にない札が付いていれば減点、札がなければ0
  agree(p, i, animal) {
    if (!this.tag) return 0;
    let s = 0, k = 0;
    for (const g of GROUPS) {
      if (animal && g !== 'pose') break;
      let best = -1; const from = k;
      for (; k < LIST.length && LIST[k].g === g; k++) if ((this.tag[i * 2 + (k >>> 5)] >>> (k & 31)) & 1) best = Math.max(best, p[k]);
      if (best >= 0) s += WEIGHT[g] * Math.max(-0.35, Math.min(1, (best - 1.2 / (k - from)) * 1.6));
    }
    return s;
  }

  // 512次元の特徴を、素材と比べられる128次元にする
  reduce(e, from, center) {
    const v = new Float32Array(R); let z = 0;
    for (let r = 0; r < R; r++) { let d = 0; for (let k = 0; k < D; k++) d += (e[from + k] - (center ? center[k] : 0)) * this.proj[r * D + k]; v[r] = d; z += d * d; }
    z = Math.sqrt(z) || 1; for (let r = 0; r < R; r++) v[r] /= z; return v;
  }

  // その種類(椅子、犬、人…)らしさを全素材について出す。素材名に書いてあれば確実、なければ絵の特徴で判断する
  // 人の絵の、顔の上下左右の範囲(0〜1)。縮図の肌の色が続くところ
  head(i) {
    const row = (v) => { let a = T, b = -1; for (let u = 0; u < T; u++) { const j = i * T * T + v * T + u, L = this.lab[j * 3], A = this.lab[j * 3 + 1], B = this.lab[j * 3 + 2]; if (this.op[j] && L > 62 && A > 5 && A < 38 && B > 9 && B < 50) { a = Math.min(a, u); b = u; } } return b - a >= 2 ? [a, b + 1] : null; };
    let v = 0; while (v < 7 && !row(v)) v++; if (v === 7) return null;
    const t = v; let a = T, b = 0; for (let r; v < T && v < t + 6 && (r = row(v)); v++) { a = Math.min(a, r[0]); b = Math.max(b, r[1]); }
    return [t / T, v / T, a / T, b / T];
  }
  // 絵のいちばん上(髪や帽子の先)の位置(0〜1)
  crown(i) { for (let j = 0; j < T * T; j++) if (this.op[i * T * T + j]) return Math.floor(j / T) / T; return 0; }
  like(k) {
    if (this.cls.has(k)) return this.cls.get(k);
    const v = new Float32Array(this.n), q = this.reduce(this.classEmb, k * D); let m = 0, d2 = 0;
    for (let i = 0; i < this.n; i++) { let d = 0; for (let j = 0; j < R; j++) d += this.emb[i * R + j] * q[j]; v[i] = d * this.scale; m += v[i]; d2 += v[i] ** 2; }
    m /= this.n; const sd = Math.sqrt(d2 / this.n - m * m) || 1;
    for (let i = 0; i < this.n; i++) {
      let x = Math.max(-1, Math.min(1, (v[i] - m) / sd / 3)) * 0.6; const w = this.rec[i * REC + 3], f = this.flag[i];
      if (((w >>> 8) & 255) === k) x += ((w >>> 24) & 15) / 10; else if (((w >>> 16) & 255) === k) x += (w >>> 28) / 10;
      if (k === 0) x += f & FLAG.group ? -0.5 : f & FLAG.human ? 0.45 : 0;
      if (f & FLAG.plain) x -= 0.8;
      v[i] = x;
    }
    this.cls.set(k, v); return v;
  }
}

// 画像の特徴を「ことば」の分布に変える。写真とイラストの画風の差をここで吸収する
export function conceptScores(e, conceptEmb, nc, bias) {
  const s = new Float32Array(nc);
  let m = -1e9;
  for (let c = 0; c < nc; c++) {
    let d = 0; const o = c * D;
    for (let k = 0; k < D; k++) d += e[k] * conceptEmb[o + k];
    d -= bias ? bias[c] : 0; s[c] = d; if (d > m) m = d;
  }
  let z = 0;
  for (let c = 0; c < nc; c++) { s[c] = Math.exp((s[c] - m) * 60); z += s[c]; }
  for (let c = 0; c < nc; c++) s[c] /= z;
  return s;
}
export function topConcepts(s, k) {
  const ix = Array.from(s.keys()).sort((a, b) => s[b] - s[a]).slice(0, k);
  return ix.map((i) => [i, s[i]]);
}

// 顔の位置と向き。座標は格子(長辺256)に直して返す
function readFaces(o, S, k) {
  const f = [];
  for (const st of [8, 16, 32]) {
    const W = S / st, c = o[`cls_${st}`], q = o[`obj_${st}`], b = o[`bbox_${st}`], p = o[`kps_${st}`];
    for (let i = 0; i < W * W; i++) {
      const v = Math.sqrt(Math.max(0, Math.min(1, c[i])) * Math.max(0, Math.min(1, q[i]))); if (v < 0.6) continue;
      const x = i % W, y = (i / W) | 0, w = Math.exp(b[i * 4 + 2]) * st, h = Math.exp(b[i * 4 + 3]) * st, at = (n) => [(p[i * 10 + n * 2] + x) * st, (p[i * 10 + n * 2 + 1] + y) * st];
      const [e1, e2, nose] = [at(0), at(1), at(2)], eyes = Math.hypot(e1[0] - e2[0], e1[1] - e2[1]) || 1;
      f.push({ v, x: ((x + b[i * 4]) * st) / k, y: ((y + b[i * 4 + 1]) * st) / k, w: w / k, h: h / k, side: (nose[0] - (e1[0] + e2[0]) / 2) / eyes, turn: Math.abs(nose[0] - (e1[0] + e2[0]) / 2) / eyes, tilt: Math.abs(e1[1] - e2[1]) / eyes });
    }
  }
  f.sort((a, b) => b.v - a.v); const keep = [];
  for (const a of f) if (keep.every((b) => Math.hypot(a.x - b.x, a.y - b.y) > Math.max(a.w, b.w) * 0.5)) keep.push(a);
  return keep;
}

export class Engine {
  // run: { enc(Float32Array)->emb, dec(emb,pts,n)->{masks,iou}, clip(Float32Array,n)->Float32Array }
  constructor(run, lib) { this.run = run; this.lib = lib; }

  async process(img, on = () => {}, opt = {}) {
    let fine = opt.fine ?? -1;
    const { data, w, h } = img;
    const L = Math.max(w, h), gw = Math.round((w * G) / L), gh = Math.round((h * G) / L);
    const small = resizeRGBA(data, w, h, gw, gh);
    const lab = new Float32Array(G * G * 3);
    for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) {
      const i = (y * gw + x) * 4; rgb2lab(small[i], small[i + 1], small[i + 2], lab, (y * G + x) * 3);
    }
    const scene = { data, w, h, gw, gh, lab, L, rgb: small }; this.gh = gh;
    this.lib.used.fill(0);
    // いまの絵と元の光景のズレ。最初は白い紙
    const cur = new Float32Array(G * G * 3);
    for (let i = 0; i < G * G; i++) cur[i * 3] = 100;
    const placed = [];
    const put = (p, layer) => { p.layer = layer; this.paint(p, cur, scene); placed.push(p); this.lib.used[p.i]++; on({ type: 'piece', piece: this.out(p, scene) }); };

    // 1. 何が写っているかを探す
    on({ type: 'scan', done: 0, total: 1 });
    const det = await this.detect(scene);
    const { objects, parts, surfaces, told, areas, stage } = await this.regions(scene, det, on, opt.told);

    // 場面に合う一枚絵の背景があれば、それを舞台にして、面は塗らない
    if (stage) { placed.push(stage); on({ type: 'piece', piece: this.out(stage, scene) }); }
    // 面は、物を選び始める前に先に見せる
    if (areas) for (const a of areas) { const p = this.texture(scene, a); if (p) { p.layer = 0; placed.push(p); on({ type: 'piece', piece: this.out(p, scene) }); } }

    // 建物の密集した街と、遠くの人混みは、たくさんの絵で埋める
    if (areas && this.lib.names) {
      const L = Math.max(gw, gh), send = (groups) => { for (const g of groups) { this.extra = (this.extra ?? 0) + 1; for (const p of g) placed.push(p); on({ type: 'piece', piece: { ...this.out(g[0], scene), layer: 1, order: this.extra, group: g.map((p) => this.out(p, scene)) } }); } };
      this.extra = 0;
      // 人や車が大きく写っている通りでは、建物もそれに合わせて大きくする
      const near = Math.min(L * 0.6, Math.max(0, ...objects.map((o) => (o.cls === 0 ? 2.4 : o.cls === 2 ? 1.6 : 0) * (o.y1 < gh - 3 && o.x0 > 2 && o.x1 < gw - 3 ? o.y1 - o.y0 : 0))));
      for (const a of areas) if (a.kind === '街並み') { let x0 = G, y0 = G, x1 = 0, y1 = 0; for (let y = 0; y < gh; y++) for (let x = 0; x < gw; x++) if (bit(a.bits, y * G + x)) { x0 = Math.min(x0, x); x1 = Math.max(x1, x); y0 = Math.min(y0, y); y1 = Math.max(y1, y); } send(this.scatter(scene, a.bits, x0, y0, x1, y1, (y) => Math.max(L * (0.08 + 0.13 * (y / gh)), near), TOWN, true, 110)); }
      const tall = objects.filter((o) => o.cls === 0).map((o) => o.y1 - o.y0 + 1).sort((a, b) => a - b);
      // 遠くに見えるビル群は、1枚で済ませず、小さな建物をたくさん並べる
      for (const t of told.things) if (BLOCK.test(t.names.join())) {
        const f = this.frame(scene, t.b); if (f.area < 30) continue; const bh = f.y1 - f.y0 + 1, h = Math.max(L * 0.05, Math.min(bh * 0.55, L * 0.2));
        send(this.scatter(scene, f.bits, f.x0, f.y0, f.x1, Math.round(f.y1 - h * 0.5), () => h, TOWN, true, 40));
      }
      for (const t of told.things) if (MANY.test(t.names.join())) {
        const k = G / scene.L, x0 = Math.max(0, Math.round(t.b[0] * k)), y0 = Math.max(0, Math.round(t.b[1] * k)), x1 = Math.min(gw - 1, Math.round(t.b[2] * k)), y1 = Math.min(gh - 1, Math.round(t.b[3] * k)), bits = new Uint32Array(WORDS), cx = (x0 + x1) / 2, cy = (y0 + y1) / 2;
        for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) if (((x - cx) / (x1 - x0 + 1) * 2) ** 4 + ((y - cy) / (y1 - y0 + 1) * 2) ** 4 < 1 && !objects.some((o) => o.cls === 0 && bit(o.bits, y * G + x))) { const i = y * G + x; bits[i >>> 5] |= 1 << (i & 31); }
        const h = Math.min((y1 - y0 + 1) * 0.95, tall.length > 2 ? tall[0] * 0.9 : L * 0.044);
        if (h > 4) send(this.scatter(scene, bits, x0, y0, x1, y1, () => h, this.lib.names.list.map(plain).filter((s, i) => (CROWD.test(s) || /^歩く人|^歩いている|^スマホを見/.test(s)) && !(this.lib.flag[i] & FLAG.plain) && this.lib.aspect[i] < 0.6).slice(0, 16), false, 60));
      }
    }

    // 2. 全体の雰囲気に近い背景を1枚敷く。なければ大きな絵で面を埋める
    const all = [...objects, ...parts], whole = { full: true, x0: 0, y0: 0, x1: gw - 1, y1: gh - 1 };
    const list = [whole, ...all], embs = [];
    for (let i = 0; i < list.length; i += 8) {
      const part = list.slice(i, i + 8), e = await this.run.clip(clipInput(part.map((r) => this.crop(scene, r))), part.length);
      part.forEach((_, k) => embs.push(Float32Array.from(e.subarray(k * D, (k + 1) * D))));
      on({ type: 'progress', done: Math.min(i + 8, list.length), total: list.length });
    }
    // 説明の言葉から、題名の近い素材を引く
    if (told && this.lib.names) for (const o of objects) { o.strict = !!areas; if (o.say) { o.hint = this.lib.names.match(o.say.names); o.head = this.lib.names.match(o.say.names.slice(-1)); } }
    const bg = areas ? null : this.backdrop(scene, embs[0], told?.background?.length && this.lib.names ? this.lib.names.match(told.background) : null);
    // ふだんは、背景素材を1枚敷いてすっきり見せる。場面に合う背景がなければ、面で埋めて色を合わせる
    if (fine < 0) fine = bg && this.lib.flag[bg.i] & FLAG.back ? 0 : 1;
    if (bg) put(bg, 0);
    else if (!areas) { const used = new Uint8Array(this.lib.n); for (const p of this.ground(scene, 2, 2.2, 0.5, used)) put(p, 0); for (const p of this.ground(scene, 1.4, 3, 0, used)) put(p, 1); }

    // 壁や床などの面は、その形に切り抜いたイラストの一部で埋める
    if (!areas) for (const r of this.fields(scene, surfaces, objects, fine, !!bg)) { const p = this.cover(scene, r); if (p) put(p, 1); }

    // 3. 大きいものから順に、1つの物を1枚の絵に置き換える
    all.forEach((r, i) => { r.e = embs[i + 1]; });
    const live = objects.filter((o) => [0, 15, 16].includes(o.cls)).sort((a, b) => b.area - a.area).slice(0, 8);
    if (live.length && this.lib.tag) {
      const e = await this.run.clip(clipInput(live.map((o) => this.crop(scene, { ...o, full: true }))), live.length);
      live.forEach((o, i) => {
        const near = new Set(det.filter((d) => d.c !== 0 && this.touch(d.b, o, scene, d.c > 28 && d.c < 39 ? 0.5 : 0.12)).map((d) => d.c));
        o.tags = this.lib.read(e.subarray(i * D, (i + 1) * D), this.lib.photoMean, near, (o.x1 - o.x0 + 1) / (o.y1 - o.y0 + 1), o.cls !== 0, o.y1 > gh - 4);
        o.near = near;
        o.lap = o.cls === 0 && det.some((d) => (d.c === 15 || d.c === 16) && this.within(d.b, o, scene) > 0.6);
        if (o.cls === 0) { this.body(o, gw, gh); if (!o.look && o.say && /left|right/.test(o.say.facing)) o.look = /right/.test(o.say.facing) ? 1 : -1; }
        o.sure = Math.min(1, o.area / (gw * gh) / 0.03); if (o.cls === 0 && HINT.some(([c]) => near.has(c))) o.sure = Math.max(o.sure, 0.75); // 小さく写ったものは札があてにならない
      });
    }
    // 動物や乗り物の左右の向き。左半分と右半分のどちらが前らしいかを比べる
    const sided = this.lib.front && this.lib.note ? objects.filter((o) => o.cls > 0 && this.lib.front[o.cls * D] + this.lib.front[o.cls * D + 1] + this.lib.front[o.cls * D + 2] !== 0 && o.area > gw * gh * 0.006).sort((a, b) => b.area - a.area).slice(0, 8) : [];
    if (sided.length) {
      const e = await this.run.clip(clipInput(sided.flatMap((o) => { const m = (o.x0 + o.x1) >> 1; return [this.crop(scene, { ...o, x1: m, cutX: 1 }), this.crop(scene, { ...o, x0: m, cutX: 1 })]; })), sided.length * 2);
      sided.forEach((o, i) => { let d = 0; for (let k = 0; k < D; k++) d += (e[i * 2 * D + k] - e[(i * 2 + 1) * D + k]) * this.lib.front[o.cls * D + k]; o.dir = Math.max(-1, Math.min(1, d * 14)); });
    }

    // 同じ場面の人は、たいてい同じことをしている。動作の判断を分け合い、1人だけの読み違いを減らす
    const people = objects.filter((o) => o.cls === 0 && o.tags && !o.part);
    if (people.length > 1) {
      const at = LIST.map((t, k) => (t.g === 'act' ? k : -1)).filter((k) => k >= 0), W = people.reduce((a, o) => a + o.sure, 0), avg = at.map((k) => people.reduce((a, o) => a + o.tags[k] * o.sure, 0) / W);
      for (const o of people) at.forEach((k, j) => { o.tags[k] = o.tags[k] * 0.55 + avg[j] * 0.45; });
    }
    // 名前の分からない物は奥、人や椅子など分かった物は手前に置く。顔の上に別の絵が重ならないように
    if (areas) {
      // 素材選びのAIの答えを待つ。届かなければ、題名と対応表だけで選ぶ
      const picks = await opt.picks; if (picks) for (const o of objects) { const k = told.things.indexOf(o.say); if (k >= 0 && picks[k]) o.picks = picks[k]; }
      // 説明の色と違う素材が選ばれていて、同じ種類に色の合う素材があれば、そちらを先にする
      if (picks) for (const o of objects) {
        if (!o.picks?.length || !o.say?.kind) continue;
        // 「黒い」などの言葉につられて、車の代わりに傘や食べ物が選ばれるのを防ぐ
        if (/^(車|ワゴン車|後ろから見た車|タクシー|トラック|バス|自転車|バイク|電車)$/.test(o.say.kind)) { this.table(); const t = o.picks.filter((i) => /車|カー|クーペ|セダン|SUV|タクシー|トラック|バス|バイク|スクーター|バン/.test(this.lib.names.list[i]) && !/キャラクター|傘|バスト|カーテン|カード|バスタ|バスケ/.test(this.lib.names.list[i])); o.picks = t.length ? t : KINDS[o.say.kind].flatMap((t) => this.titles.get(t)?.[0] ?? []).slice(0, 3); }
        const w = (o.say.look + o.say.names[0]).match(/紺|黒|白|赤|水色|青|緑|カーキ|オリーブ|黄|金色|オレンジ|橙|茶|木製|ベージュ|クリーム|ピンク|桃|灰|グレー|銀/)?.[0], want = w && ({ 紺: '紺青黒', 黒: '黒紺', 水色: '水青', オレンジ: '橙', 木製: '茶橙', ピンク: '桃', カーキ: '緑', オリーブ: '緑', ベージュ: '茶白', クリーム: '白黄', 金色: '黄', グレー: '灰', 銀: '灰白', 青: '青紺水' }[w] ?? w); this.table();
        const pool = want ? (KINDS[o.say.kind] ?? []).flatMap((t) => this.titles.get(t)?.[0] ?? []) : [], hit = (i) => [...this.hue(i)].slice(0, this.hue(i)[0] === '灰' ? 2 : 1).some((c) => want.includes(c));
        if (pool.includes(o.picks[0]) && !hit(o.picks[0])) { const at = [...o.picks.slice(1), ...pool].find((i) => pool.includes(i) && hit(i)); if (at !== undefined) o.picks = [at, ...o.picks.filter((i) => i !== at)].slice(0, 3); }
      }
      // 同じ物が並んでいるときは、同じ素材でそろえる
      for (const o of objects) o.alts = o.picks?.slice() ?? [];
      const first = new Map(); for (const o of objects) if (o.cls !== 0 && o.picks?.length) first.set(o.picks[0], (first.get(o.picks[0]) ?? 0) + 1);
      for (const o of objects) if (o.cls !== 0 && first.get(o.picks?.[0]) > 1) o.picks = o.picks.slice(0, 1);
      // 説明にない検出物は、同じ種類の物に選ばれた素材か、対応表の素材で描く
      for (const o of objects) if (!o.say && o.cls > 0) { const k = told.things.findIndex((t, j) => t.cls === o.cls && picks?.[j]?.length); o.picks = k >= 0 ? picks[k].slice(0, 1) : (KINDS[COCO[o.cls]] ?? []).flatMap((t) => this.titles?.get(t) ?? []); }
    }
    const vague = (r) => (r.cls === undefined && !r.hint ? 0 : 1);
    all.sort((a, b) => vague(a) - vague(b) || b.area - a.area);
    // 説明があるときは、足元が下にある物ほど手前に置く。大きな物の中に収まっている物(建物の看板など)は、その手前にする
    if (areas) {
      const h = scene.gh, z = new Map(all.map((o) => [o, (o.y1 > h - 3 ? h + o.area / (gw * gh) : o.y1) + (o.say?.depth ? (o.say.depth - 5) * h * 0.12 : (o.y1 / h - 0.5) * h * 0.6)])), box = (o) => (o.x1 - o.x0 + 1) * (o.y1 - o.y0 + 1);
      for (let t = 0; t < 3; t++) for (const a of all) for (const b of all) { if (a === b || box(a) > box(b) * 0.6) continue; const x = Math.min(a.x1, b.x1) - Math.max(a.x0, b.x0) + 1, y = Math.min(a.y1, b.y1) - Math.max(a.y0, b.y0) + 1; if (x > 0 && y > 0 && x * y > box(a) * 0.75 && !(b.cls === 0 || (b.cls > 0 && b.cls < 9)) && !(b.say && !STRETCH.test(b.say.names.join()) && !/ソファ|椅子|イス|ベンチ|スツール/.test(b.say.names.join())) && (a.say?.depth ?? 5) >= (b.say?.depth ?? 5) - 1 && z.get(a) <= z.get(b)) z.set(a, z.get(b) + 0.01); }
      all.sort((a, b) => z.get(a) - z.get(b));
    }
    // 人は、一緒に写っている物ごと描かれた絵を優先して先に決める。手に持った物は、その絵に任せて重ねない
    const pick = new Map(), folks = [];
    for (const r of [...all].sort((a, b) => (a.cls === 0 ? 0 : 1) - (b.cls === 0 ? 0 : 1) || (areas ? b.area - a.area : 0))) {
      // 1つの物で失敗しても、残りは描き続ける
      let p = null; try { p = this.choose(scene, r); } catch (e) { console.warn('choose', r.say?.names[0], e); } if (!p) continue;
      // 手前の物に足元が隠れた遠くの建物は、地平線まで下ろす
      if (scene.horizon && HOUSE.test(r.say?.names[r.say.names.length - 1] ?? '')) { const d = scene.horizon(p.x) + 1.5 - (p.y + p.h / 2); if (d > 0 && d < gh * 0.3) p.y += d; }
      if (r.cls > 0 && !(r.strict && r.area > gw * gh * 0.03) && this.held(p, r, folks, gh)) continue;
      if (r.cls === 0 && !r.part) folks.push([p, r]);
      this.lib.used[p.i]++; pick.set(r, p);
      if (areas) this.lean(scene, areas, r, p);
      // 決まった物から順に見せる。重なりの順番は order で伝える
      if (areas) { p.layer = 2; p.en = r.say?.en; p.order = all.indexOf(r) + 1; on({ type: 'piece', piece: this.out(p, scene) }); }
    }
    if (areas) { for (const r of all) if (pick.has(r)) placed.push(pick.get(r)); }
    else for (const r of all) { const p = pick.get(r); if (!p) continue; this.lib.used[p.i]--; put(p, 2); }
    // 見比べて直すための控え。番号は重なりの順番と同じ
    this.last = areas ? { scene, all, pick, told, areas } : null;
    on({ type: 'done', count: placed.length, notes: areas ? all.map((r) => { const p = pick.get(r); if (!p || p.i === undefined) return null; const c = this.out(p, scene); return { name: r.say?.names[0] ?? this.lib.names.list[p.i].replace(/の?イラスト/g, ''), x: c.x, y: c.y, h: c.h, w: c.w, picks: [p.i, ...(r.alts ?? []).filter((i) => i !== p.i)].slice(0, 4) }; }) : null });
    return placed.map((p) => this.out(p, scene));
  }

  out(p, s) {
    const k = s.L / G;
    return { i: p.i, x: p.x * k, y: p.y * k, w: p.w * k, h: p.h * k, rot: p.rot, flip: p.flip, layer: p.layer, order: p.order ?? 0, named: !!p.named, area: p.area || 0, cls: p.cls, tags: p.tags, part: p.part, cut: p.cut ?? null, dye: p.dye ?? null, shade: !!p.shade, lean: p.lean ? { x: p.lean.x * k, y: p.lean.y * k } : null, fill: p.fill ?? null, en: p.en, clip: p.clip ? { bits: p.clip, w: s.gw, h: s.gh } : null };
  }

  // 写真の中の囲み(px)を、格子の上の領域にする
  frame(s, b) {
    const k = G / s.L, x0 = Math.max(0, Math.round(b[0] * k)), y0 = Math.max(0, Math.round(b[1] * k)), x1 = Math.min(s.gw - 1, Math.round(b[2] * k) - 1), y1 = Math.min(s.gh - 1, Math.round(b[3] * k) - 1), bits = new Uint32Array(WORDS); let area = 0;
    for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * G + x; bits[i >>> 5] |= 1 << (i & 31); area++; }
    return { bits, area, x0, y0, x1, y1, edge: null, boxed: true, strict: true, box: b };
  }
  // 見比べた結果のとおりに直す。直した1枚ずつを、もとの番号とともに知らせる
  revise(fix, add, picks, on) {
    if (!this.last) return; const { scene, all, pick, areas } = this.last, px = (b) => [(b[1] / 1000) * scene.w, (b[0] / 1000) * scene.h, (b[3] / 1000) * scene.w, (b[2] / 1000) * scene.h];
    const send = (p, order, say) => { p.layer = 2; p.en = say?.en; p.order = order; on({ type: 'piece', piece: this.out(p, scene), instead: order }); };
    for (const f of fix) {
      const r = all[f.no - 1], old = r && pick.get(r); if (!old) continue;
      if (f.act === 'drop') { if (r.cls === 0) continue; pick.delete(r); on({ type: 'gone', order: f.no }); continue; }
      const alts = [old.i, ...(r.alts ?? []).filter((i) => i !== old.i)], i = f.act === 'swap' ? alts[f.to] : old.i; if (i === undefined) continue;
      // コックの像をコックの絵で描いた、というような面白い見立ては残す
      if (f.act === 'swap' && r.cls !== 0 && this.lib.folk[old.i]) continue;
      this.lib.used.fill(0);
      const q = { ...r, ...(f.act === 'move' ? this.frame(scene, px(f.box)) : {}), picks: [i], part: undefined, cut: null }, p = this.choose(scene, q); if (!p || (p.i !== i && f.act === 'swap')) continue;
      this.lean(scene, areas, r, p); pick.set(r, p); send(p, f.no, r.say);
    }
    add.forEach((t, k) => {
      if (!picks[k]?.length) return; this.lib.used.fill(0);
      const cls = HUMAN.test(t.names[t.names.length - 1]) ? 0 : undefined, r = { ...this.frame(scene, px(t.box)), cls, say: t, picks: picks[k], e: new Float32Array(D), hint: this.lib.names.match(t.names) }, p = this.choose(scene, r); if (!p) return;
      // 奥行きの近い物のすぐ手前に入れる
      let at = 0; all.forEach((o, n) => { if ((o.say?.depth ?? 5) <= t.depth) at = Math.max(at, n + 1); });
      send(p, at + 0.1 * (k + 1), t);
    });
  }

  beyond(s, r, pool) {
    const lib = this.lib, k = G / s.L, x0 = r.box[0] * k, y0 = r.box[1] * k, x1 = r.box[2] * k, y1 = r.box[3] * k, bw = x1 - x0, bh = y1 - y0, top = y0 < s.gh * 0.02, left = x0 < s.gw * 0.02, right = x1 > s.gw * 0.98;
    if (!(top || left || right) || bw * bh < s.gw * s.gh * 0.03) return null;
    let win = null;
    pool.slice(0, 4).forEach((i, n) => {
      const a = lib.aspect[i]; if (lib.fill[i] < 0.45) return;
      // 上が切れていれば、屋根は画面の外に出す。幅は、縦横の比を少し変えて合わせる
      let h = top ? bh * 1.22 : bh, w = h * a; const side = left || right, wish = side ? bw * 1.2 : bw * 1.04;
      if (w < wish) { const q = Math.min(1.25, wish / w); w *= q; if (w < wish && top) { h *= wish / w; w = wish; } } else if (!side) w = Math.max(wish, w * 0.72);
      const x = left && !right ? x1 - w / 2 : right && !left ? x0 + w / 2 : (x0 + x1) / 2, score = -n * 0.5 - lib.used[i] * 0.8 - Math.abs(Math.log(w / h / a)) - Math.max(0, w - wish * 1.1) / s.gw;
      if (!win || score > win.score) win = { i, x, y: y1 - h / 2, w, h, rot: 0, flip: 0, iou: 1, err: 0, score };
    });
    return win && { ...win, named: true, area: bw * bh, concept: -1, cls: r.cls };
  }
  // 写真の側の3段の代表色
  tone(s, r) {
    const h = r.y1 - r.y0 + 1;
    return BANDS.flatMap(([a, b]) => {
      const l = [[], [], []];
      for (let y = Math.floor(r.y0 + a * h); y <= Math.min(r.y1, r.y0 + b * h); y++) for (let x = r.x0; x <= r.x1; x += 2) if (bit(r.bits, y * G + x)) for (let c = 0; c < 3; c++) l[c].push(s.lab[(y * G + x) * 3 + c]);
      return l.map((v) => (v.length ? v.sort((x, y) => x - y)[v.length >> 1] : NaN));
    });
  }
  // 色の遠さ。画面の下で切れている人は、下半身を比べない。明るさより色合いを重く見る
  shade(t, i, r) {
    // 腰から上しか写っていない人は、見えている範囲の下のほうを、素材の上着と比べる
    const b = this.lib.band; let d = 0, n = 0;
    for (const [k, j, w] of r.cls === 0 && r.y1 > this.gh - 4 ? [[0, 0, 0.6], [2, 1, 2]] : [[0, 0, 1], [1, 1, 2], [2, 2, 1]]) {
      if (Number.isNaN(t[k * 3])) continue; n += w;
      d += w * Math.min(70, Math.hypot((b[i * 9 + j * 3] - t[k * 3]) * 0.7, (b[i * 9 + j * 3 + 1] - t[k * 3 + 1]) * 1.4, (b[i * 9 + j * 3 + 2] - t[k * 3 + 2]) * 1.4));
    }
    return n ? d / n : 0;
  }

  // 人の写り方を決める。顔があるか、頭が画面の上で切れているかを軸にする
  body(o, gw, gh) {
    o.cut = null; if (!this.faces) return;
    const at = (t) => LIST.findIndex((x) => x.en === t), P = (t) => o.tags[at(t)], put = (t, v) => { const g = LIST[at(t)].g; LIST.forEach((x, k) => { if (x.g === g) o.tags[k] *= 1 - v; }); o.tags[at(t)] += v; };
    const w = o.x1 - o.x0 + 1, h = o.y1 - o.y0 + 1, top = o.y0 < 3, foot = o.y1 > gh - 4, side = o.x0 < 3 || o.x1 > gw - 4;
    const face = /back/.test(o.say?.facing) ? undefined : this.faces.filter((f) => bit(o.bits, Math.round(f.y) * G + Math.round(f.x)) && f.x > o.x0 - 2 && f.x < o.x1 + 2 && f.y > o.y0 - 2 && f.y < o.y1 + 2 && f.w < w * 1.2).sort((a, b) => b.w * b.h - a.w * a.h)[0];
    if (/back/.test(o.say?.facing) && !face) { put('the back of a person seen from behind', 0.9); if (!top) return; }
    o.face = !!face; o.look = face && Math.abs(face.side) > 0.18 ? Math.sign(face.side) : 0;
    if (face) {
      o.chin = [face.x, face.y + face.h / 2, face.h];
      put('a person whose face is visible', 0.95);
      put(face.turn > 0.55 ? 'the side profile of a person' : 'a person facing the camera', 0.85);
      if (foot) put(face.h > h * 0.55 ? 'a close-up of a face' : 'the upper body of a person, waist up', 0.8);
      return;
    }
    // 説明で「脚だけ」と分かっていれば、それに従う
    if (o.say?.part === 'legs') { o.part = 'body'; o.cut = [0.58, 1]; return; }
    // 小さい人は、顔があっても見つけられないので決めつけない
    if (Math.max(w, h) < 60 || o.area < gw * gh * 0.03) return;
    const leg = P('the legs and knees of a person') + P('the feet or shoes of a person'), torso = P('the torso of a person without a head'), skin = P('a close-up of a hand') + P('an arm of a person');
    // 顔が写っていない人の上に犬や猫が乗っていれば、そこは膝の上
    if (o.lap) { o.part = 'body'; o.cut = [0.58, 1]; return; }
    if (top && !(w > h * 1.3 && leg < 0.3)) { o.part = 'body'; o.cut = leg > torso * 2.5 && !foot ? [0.58, 1] : [0.42, foot ? 0.88 : 1]; return; }
    if ((side || foot) && skin > 0.5 && skin > leg) { o.part = 'skin'; return; }
    if ((side || foot) && leg > 0.45) { o.part = 'body'; o.cut = [0.58, 1]; return; }
    if (h > w * 0.9) put('the back of a person seen from behind', 0.6);
  }

  // 検出した物の枠が、どれだけこの領域の枠に収まっているか
  within(b, o, s) {
    const k = G / s.L, x = Math.min(b[2] * k, o.x1) - Math.max(b[0] * k, o.x0), y = Math.min(b[3] * k, o.y1) - Math.max(b[1] * k, o.y0);
    return x > 0 && y > 0 ? (x * y) / ((b[2] - b[0]) * (b[3] - b[1]) * k * k) : 0;
  }
  touch(b, o, s, reach = 0.12) {
    const k = G / s.L, w = (o.x1 - o.x0) * reach, x = Math.min(b[2] * k, o.x1 + w) - Math.max(b[0] * k, o.x0 - w), y = Math.min(b[3] * k, o.y1 + w) - Math.max(b[1] * k, o.y0 - w);
    return x > 0 && y > 0 && x * y > (reach > 0.2 ? 0.08 : 0.25) * Math.min((b[2] - b[0]) * (b[3] - b[1]) * k * k, (o.x1 - o.x0) * (o.y1 - o.y0));
  }

  async detect(s) {
    const S = 640, k = S / s.L, rw = Math.round(s.w * k), rh = Math.round(s.h * k), r = resizeRGBA(s.data, s.w, s.h, rw, rh), t = new Float32Array(3 * S * S).fill(114);
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) for (let c = 0; c < 3; c++) t[c * S * S + y * S + x] = r[(y * rw + x) * 4 + 2 - c];
    this.faces = this.run.face ? readFaces(await this.run.face(t), S, k * (s.L / G)) : null;
    const o = await this.run.det(t), found = [];
    let n = 0;
    for (const st of [8, 16, 32]) for (let y = 0; y < S / st; y++) for (let x = 0; x < S / st; x++, n++) {
      const q = n * 85; if (o[q + 4] < 0.3) continue;
      let c = 0; for (let j = 1; j < 80; j++) if (o[q + 5 + j] > o[q + 5 + c]) c = j;
      const p = o[q + 4] * o[q + 5 + c]; if (p < 0.35 || WORN.has(c)) continue;
      const cx = (o[q] + x) * st, cy = (o[q + 1] + y) * st, w = Math.exp(o[q + 2]) * st, h = Math.exp(o[q + 3]) * st;
      found.push({ c, p, b: [Math.max(0, cx - w / 2) / k, Math.max(0, cy - h / 2) / k, Math.min(s.w, (cx + w / 2) / k), Math.min(s.h, (cy + h / 2) / k)] });
    }
    found.sort((a, b) => b.p - a.p);
    const keep = [], area = (b) => Math.max(0, b[2] - b[0]) * Math.max(0, b[3] - b[1]);
    for (const f of found) {
      if (keep.length >= 40) break;
      if (keep.every((g) => { const i = area([Math.max(f.b[0], g.b[0]), Math.max(f.b[1], g.b[1]), Math.min(f.b[2], g.b[2]), Math.min(f.b[3], g.b[3])]); const u = i / (area(f.b) + area(g.b) - i); return u < (f.c === g.c ? 0.5 : 0.8); })) keep.push(f);
    }
    return keep;
  }

  // 検出した物の輪郭(objects)と、名前の分からないかたまり(parts)に分ける
  async regions(s, det, on, wait) {
    const S = 1024, k = S / s.L, rw = Math.round(s.w * k), rh = Math.round(s.h * k);
    const r = rw === s.w ? s.data : resizeRGBA(s.data, s.w, s.h, rw, rh);
    const t = new Float32Array(3 * S * S), m = [123.675, 116.28, 103.53], d = [58.395, 57.12, 57.375];
    for (let y = 0; y < rh; y++) for (let x = 0; x < rw; x++) {
      const i = (y * rw + x) * 4;
      for (let c = 0; c < 3; c++) t[c * S * S + y * S + x] = (r[i + c] - m[c]) / d[c];
    }
    const emb = await this.run.enc(t), total = s.gw * s.gh;
    const read = (masks, o) => {
      const bits = new Uint32Array(WORDS); let hi = 0, lo = 0, x0 = G, y0 = G, x1 = -1, y1 = -1, area = 0;
      for (let y = 0; y < s.gh; y++) for (let x = 0; x < s.gw; x++) {
        const v = masks[o + y * G + x];
        if (v > -1) lo++;
        if (v > 1) hi++;
        if (v > 0) { const i = y * G + x; bits[i >>> 5] |= 1 << (i & 31); area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      return { bits, area, x0, y0, x1, y1, st: lo ? hi / lo : 0 };
    };
    // 切り出した形が、説明の囲みから大きくはみ出していたら、囲みの中だけにする(隣の人まで含むのを防ぐ)
    const trim = (g, b) => {
      const q = G / s.L, mx = (b[2] - b[0]) * q * 0.06 + 1, my = (b[3] - b[1]) * q * 0.06 + 1, X0 = b[0] * q - mx, X1 = b[2] * q + mx, Y0 = b[1] * q - my, Y1 = b[3] * q + my, bits = new Uint32Array(WORDS); let area = 0, x0 = G, y0 = G, x1 = -1, y1 = -1;
      for (let y = g.y0; y <= g.y1; y++) for (let x = g.x0; x <= g.x1; x++) { const i = y * G + x; if (x < X0 || x > X1 || y < Y0 || y > Y1 || !bit(g.bits, i)) continue; bits[i >>> 5] |= 1 << (i & 31); area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      return area > g.area * 0.15 ? { ...g, bits, area, x0, y0, x1, y1 } : g;
    };
    const objects = [];
    for (let b = 0; b < det.length; b += 16) {
      const q = det.slice(b, b + 16), { masks } = await this.run.dec(emb, Float32Array.from(q.flatMap((f) => f.b.map((v) => v * k))), Float32Array.from(q.flatMap(() => [2, 3])), q.length);
      q.forEach((f, j) => { const g = read(masks, j * 4 * G * G); if (g.area > total * 0.0008) objects.push({ ...g, cls: f.c, p: f.p, box: f.b }); });
    }
    // 説明するAIの答えを待ち、検出した物に結びつける。検出できなかった物は、その枠から形を切り出して加える
    const told = await wait, more = [];
    if (told) {
      const px = (b) => [(b[1] / 1000) * s.w, (b[0] / 1000) * s.h, (b[3] / 1000) * s.w, (b[2] / 1000) * s.h], size = (b) => (b[2] - b[0]) * (b[3] - b[1]);
      const iou = (a, b) => { const x = Math.min(a[2], b[2]) - Math.max(a[0], b[0]), y = Math.min(a[3], b[3]) - Math.max(a[1], b[1]); return x > 0 && y > 0 ? (x * y) / (size(a) + size(b) - x * y) : 0; };
      const pairs = []; told.things.forEach((t, k) => { t.b = px(t.box); objects.forEach((o) => { const v = iou(t.b, o.box); if (v > 0.4) pairs.push([v, k, o]); }); });
      const done = new Set(); pairs.sort((a, b) => b[0] - a[0]);
      for (const [, k, o] of pairs) if (!done.has(k) && !o.say) { o.say = told.things[k]; o.say.cls = o.cls; done.add(k); if (told.areas?.length) Object.assign(o, trim(o, o.say.b)); }
      const rest = told.things.filter((t, k) => !done.has(k) && size(t.b) < s.w * s.h * 0.6 && !objects.some((o) => iou(t.b, o.box) > 0.55));
      if (rest.length) {
        const { masks } = await this.run.dec(emb, Float32Array.from(rest.flatMap((t) => t.b.map((v) => v * k))), Float32Array.from(rest.flatMap(() => [2, 3])), rest.length);
        rest.forEach((t, j) => { const g = trim(read(masks, j * 4 * G * G), t.b); if (g.area > total * (told.areas?.length ? 0.0004 : 0.0015) && g.area < total * 0.5) more.push({ ...g, cls: undefined, say: t, box: t.b }); });
      }
    }
    // 説明に出てこず、自信もない大きな検出は、見間違いとして捨てる
    if (told?.things.length > 1 && told.things.length < 14) for (const o of objects.filter((o) => !o.say && o.cls !== 0 && o.p < 0.6 && o.area > total * 0.03)) objects.splice(objects.indexOf(o), 1);
    // 説明があるときは、名前の分かった物だけを描き、残りは空・道・壁などの面として塗り分ける
    if (told?.areas?.length) {
      for (const f of more) { let n = 0; const same = objects.find((o) => { n = 0; for (let i = 0; i < WORDS; i++) n += pop(f.bits[i] & o.bits[i]); return n > 0.7 * Math.min(f.area, o.area) && n > 0.4 * Math.max(f.area, o.area) && !(o.say && f.area < o.area * 0.7); }); if (!same) objects.push(f); else if (!same.say) Object.assign(same, f, { cls: same.cls }); }
      const folk = objects.filter((o) => o.cls === 0), inner = (a, b) => { let n = 0; for (let y = Math.max(a.y0, b.y0); y <= Math.min(a.y1, b.y1); y++) for (let x = Math.max(a.x0, b.x0); x <= Math.min(a.x1, b.x1); x++) n += bit(a.bits, y * G + x); return n / a.area; };
      const keep = objects.filter((o) => {
        if (o.say && MANY.test(o.say.names.join())) { if (o.cls !== 0) return false; o.say = null; }
        if (o.say && BLOCK.test(o.say.names.join()) && o.cls === undefined) return false;
        if (o.cls === undefined && HUMAN.test(o.say.names[o.say.names.length - 1])) o.cls = 0;
        if (o.cls === 0) return true;
        // 空いっぱいの雲や地面など、面と重なる大きな物は描かない
        if (o.say && !/カーテン$|布団$/.test(o.say.names[o.say.names.length - 1]) && (AREAS[o.say.names[o.say.names.length - 1]] || /^(空|雲|曇り空|地面|床|壁|天井|道|水たまり|日差し|影)$/.test(o.say.names[o.say.names.length - 1])) && o.area > total * (/雲|水/.test(o.say.names.join()) ? 0.08 : 0.01)) return false;
        if (!o.say) return o.p >= 0.6 && (KINDS[COCO[o.cls]] || told.things.some((t) => t.cls === o.cls)) && !(o.cls > 23 && o.cls < 29) && !folk.some((q) => inner(o, q) > 0.7) && !more.some((f) => f.area > o.area && inner(o, f) > 0.8);
        return !(WEAR.test(o.say.names[o.say.names.length - 1]) && folk.some((q) => q.area > o.area && inner(o, q) > 0.6));
      });
      on({ type: 'scan', done: 1, total: 2 });
      // 人が大きく写っているのに街並みと答えたときは、近くの建物の外壁とみなす。全体が写っていないビルも描かない
      const close = keep.some((o) => o.cls === 0 && o.y1 - o.y0 > Math.max(s.gw, s.gh) * 0.1);
      if (close) told.areas = told.areas.map((a) => (a.kind === '街並み' ? { ...a, kind: '壁' } : a));
      // 空の見える写真で、建物を物として置くときは、外壁の面を塗らない(灰色の山のように残るのを防ぐ)。同じ種類の地面は1つにまとめる
      if (told.areas.some((a) => a.kind === '空') && told.areas.some((a) => LOW.has(a.kind)) && keep.some((o) => /家|店|ビル|建物|マンション|アパート|倉庫|工場|駅|学校/.test(o.say?.names.join() ?? ''))) told.areas = told.areas.filter((a) => !['壁', '木の壁', 'タイル', 'レンガ'].includes(a.kind));
      const ground = new Map(); told.areas = told.areas.filter((a) => { if (!LOW.has(a.kind) && a.kind !== '空') return true; const b = ground.get(a.kind); if (b) { if (a.poly) return true; b.points.push(...a.points); return false; } ground.set(a.kind, Object.assign(a, a.poly ? {} : { points: [...a.points] })); return true; });
      const pts = told.areas.flatMap((a, k) => (AREAS[a.kind] && !a.poly ? a.points.slice(0, 5).map((q) => ({ k, x: (q[1] / 1000) * s.w, y: (q[0] / 1000) * s.h })) : [])), found = [];
      for (let b = 0; b < pts.length; b += 8) {
        const q = pts.slice(b, b + 8), { masks, iou } = await this.run.dec(emb, Float32Array.from(q.flatMap((t) => [t.x * k, t.y * k, 0, 0])), Float32Array.from(q.flatMap(() => [1, -1])), q.length);
        q.forEach((t, j) => {
          let win = null; for (let c = 1; c < 4; c++) { const g = read(masks, (j * 4 + c) * G * G), v = iou[j * 4 + c]; if (v > 0.75 && g.area < total * 0.7 && (!win || v * g.st * Math.sqrt(g.area) > win.v)) win = { ...g, v: v * g.st * Math.sqrt(g.area) }; }
          found.push({ k: t.k, at: [Math.min(s.gw - 1, ((t.x * G) / s.L) | 0), Math.min(s.gh - 1, ((t.y * G) / s.L) | 0)], g: win });
        });
      }
      on({ type: 'scan', done: 2, total: 2 });
      const stage = STAGES[told.stage?.name]?.deep && keep.some((o) => o.cls > 0 && o.cls < 8 && o.area > total * 0.004) ? null : this.stage(s, told, keep); if (stage) return { objects: keep.filter((o) => !/雲|空$/.test(o.say?.names.join() ?? '')), parts: [], surfaces: [], told, areas: [], stage };
      if (told.areas.length) told.areas.forEach((a) => { if (a.poly) { this.turn(a); this.away(a); } });
      if (told.areas.length && told.areas.every((a) => a.poly)) return { objects: keep, parts: [], surfaces: [], told, areas: this.flood(s, told.areas, [], keep, []) };
      // 天井と壁、左右の壁のように、同じ種類でも明るさの違う面を見分けるため、格子状に点を打って形を集める
      const grid = [], planes = [], nx = rw > rh ? 7 : 5, ny = rw > rh ? 5 : 7; for (let y = 0; y < ny; y++) for (let x = 0; x < nx; x++) grid.push([((x + 0.5) / nx) * rw, ((y + 0.5) / ny) * rh]);
      const free = grid.filter(([x, y]) => !keep.some((o) => bit(o.bits, ((y / 4) | 0) * G + ((x / 4) | 0))));
      for (let b = 0; b < free.length; b += 8) {
        const q = free.slice(b, b + 8), { masks, iou } = await this.run.dec(emb, Float32Array.from(q.flatMap(([x, y]) => [x, y, 0, 0])), Float32Array.from(q.flatMap(() => [1, -1])), q.length);
        for (let j = 0; j < q.length; j++) for (let c = 1; c < 4; c++) if (iou[j * 4 + c] > 0.85) { const g = read(masks, (j * 4 + c) * G * G); if (g.st > 0.85 && g.area > total * 0.03 && g.area < total * 0.7) planes.push({ ...g, v: iou[j * 4 + c] * g.st }); }
      }
      return { objects: keep, parts: [], surfaces: [], told, areas: this.flood(s, told.areas, found, keep, planes) };
    }
    // 画面いっぱいのテーブルやベッドは、色と質感が大事なので、物ではなく面として扱う
    const wide = objects.filter((o) => !o.say && [13, 57, 59, 60].includes(o.cls) && o.area > total * 0.2 && (o.x0 < 2) + (o.y0 < 2) + (o.x1 > s.gw - 3) + (o.y1 > s.gh - 3) >= 2);
    wide.forEach((o) => objects.splice(objects.indexOf(o), 1));
    // 粗い順に点を打ち、もう形の分かった所は飛ばす。時間の大半をここで使うため
    const N = 14, step = S / N, found = [], walls = wide.map((o) => ({ ...o, cls: undefined, q: 2 })), BT = 8, all = [];
    const inside = new Uint8Array(G * G), mark = (f) => { for (let i = 0; i < G * G; i++) if (bit(f.bits, i)) inside[i] = 1; };
    for (const f of more) { let n = 0; const same = objects.some((o) => { n = 0; for (let i = 0; i < WORDS; i++) n += pop(f.bits[i] & o.bits[i]); return n > 0.7 * Math.min(f.area, o.area) && n > 0.4 * Math.max(f.area, o.area); }); if (!same) objects.push(f); }
    // 説明にない検出物が、説明された物の内側に収まっていれば、その部品とみなして除く
    if (told) for (const o of objects.filter((o) => !o.say)) if (more.some((f) => { let n = 0; for (let i = 0; i < WORDS; i++) n += pop(f.bits[i] & o.bits[i]); return objects.includes(f) && o.area < f.area && n > 0.8 * o.area; })) objects.splice(objects.indexOf(o), 1);
    objects.forEach(mark);
    for (let y = step / 2, v = 0; y < rh; y += step, v++) for (let x = step / 2, u = 0; x < rw; x += step, u++) all.push([x, y, u % 4 === 1 && v % 4 === 1 ? 0 : u % 2 && v % 2 ? 1 : 2]);
    all.sort((a, b) => a[2] - b[2]);
    for (let at = 0, used = 0; at < all.length && used < 72; ) {
      const q = [];
      while (at < all.length && q.length < BT) { const p = all[at++]; if (!inside[((p[1] / 4) | 0) * G + ((p[0] / 4) | 0)]) q.push(p); }
      if (!q.length) break;
      used += q.length;
      const { masks, iou } = await this.run.dec(emb, Float32Array.from(q.flatMap(([x, y]) => [x, y, 0, 0])), Float32Array.from(q.flatMap(() => [1, -1])), q.length);
      for (let j = 0; j < q.length; j++) for (let c = 1; c < 4; c++) {
        if (iou[j * 4 + c] < 0.85) continue;
        const f = read(masks, (j * 4 + c) * G * G), bw = f.x1 - f.x0 + 1, bh = f.y1 - f.y0 + 1;
        if (f.area < total * 0.004 || f.st < 0.85) continue;
        if (f.area > total * 0.45) { if (f.area < total * 0.92) mark(f); walls.push({ ...f, q: iou[j * 4 + c] * f.st }); continue; }
        if (f.area / (bw * bh) < 0.3 || Math.max(bw / bh, bh / bw) > 6) { if (f.area > total * 0.03) walls.push({ ...f, q: iou[j * 4 + c] * f.st * 0.95 }); continue; }
        // 縁に広く接する面は、壁や床なので背景に任せる
        const sides = (f.x0 < 2) + (f.y0 < 2) + (f.x1 > s.gw - 3) + (f.y1 > s.gh - 3);
        if ((sides >= 2 && f.area > total * 0.04) || (sides >= 1 && f.area > total * 0.2)) { mark(f); walls.push({ ...f, q: iou[j * 4 + c] * f.st }); continue; }
        mark(f); found.push({ ...f, q: iou[j * 4 + c] * f.st * (1 + Math.min(0.1, f.area / total)) });
      }
      on({ type: 'scan', done: at, total: all.length });
    }
    found.sort((a, b) => b.q - a.q);
    const over = (a, b) => { let n = 0; for (let i = 0; i < WORDS; i++) n += pop(a.bits[i] & b.bits[i]); return n; };
    const parts = [];
    // 1つの物の部品まで別の絵にすると、何か分からなくなる。物の中のかたまりは使わない
    for (const f of found) {
      if (parts.length >= 36) break;
      if (objects.some((o) => { const n = over(f, o); return n > f.area * 0.4 || n > o.area * 0.6; })) continue;
      if (parts.every((g) => over(f, g) < 0.35 * Math.min(f.area, g.area))) parts.push(f);
    }
    walls.sort((a, b) => b.q - a.q);
    const surfaces = [];
    for (const f of walls) {
      if (surfaces.length >= 10) break;
      if (objects.some((o) => over(f, o) > f.area * 0.5)) continue;
      if (surfaces.every((g) => over(f, g) < 0.3 * Math.min(f.area, g.area))) surfaces.push(f);
    }
    return { objects, parts, surfaces, told };
  }

  // 面の種を、色の境目で止まりやすいように広げ、画面をすき間なく塗り分ける。物の裏側も続きとして塗る
  flood(s, areas, found, objects, planes) {
    areas = areas.slice();
    const N = G * G, own = new Int16Array(N).fill(-1), hide = new Uint8Array(N), cost = new Float64Array(N).fill(1e9), out = [];
    for (const o of objects) for (let i = 0; i < N; i++) if (bit(o.bits, i)) hide[i] = 1;
    // 面の形が多角形で分かっているときは、そのまま塗る。どこにも入らない所は、いちばん近い面にする
    if (areas.length && areas.every((a) => a.poly)) {
      const X = s.gw / 1000, Y = s.gh / 1000, shape = areas.map((a, k) => { const p = a.poly.map(([y, x]) => [x * X, y * Y]); let z = 0; p.forEach(([x, y], i) => { const [u, v] = p[(i + 1) % p.length]; z += x * v - u * y; }); return { k, p, z: Math.abs(z) }; }).sort((a, b) => b.z - a.z);
      let edge = [];
      for (const { k, p } of shape) for (let y = 0; y < s.gh; y++) { const c = y + 0.5, cut = []; p.forEach(([x, v], i) => { const [u, w] = p[(i + 1) % p.length]; if ((v <= c) !== (w <= c)) cut.push(x + ((c - v) / (w - v)) * (u - x)); }); cut.sort((a, b) => a - b); for (let i = 0; i + 1 < cut.length; i += 2) for (let x = Math.max(0, Math.round(cut[i])); x < Math.min(s.gw, Math.round(cut[i + 1])); x++) own[y * G + x] = k; }
      for (let y = 0; y < s.gh; y++) for (let x = 0; x < s.gw; x++) if (own[y * G + x] >= 0) edge.push(y * G + x);
      while (edge.length) { const next = []; for (const i of edge) { const x = i % G, y = (i / G) | 0; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = x + a, w = y + b, j = w * G + u; if (u < 0 || w < 0 || u >= s.gw || w >= s.gh || own[j] >= 0) continue; own[j] = own[i]; next.push(j); } } edge = next; }
    } else {
    const line = Array.from({ length: 512 }, () => []), push = (i, c, k) => { if (c < cost[i]) { cost[i] = c; own[i] = k; line[(c | 0) & 511].push(i, c); } };
    // 小さい面を優先する
    found.sort((a, b) => (b.g?.area ?? 1e9) - (a.g?.area ?? 1e9));
    const seed = new Int16Array(N).fill(-1);
    // 別の面の点まで含む形は、あてにならないので使わない。含まれた側がもっと小さい形を持っていれば、後から上書きされるので使える
    const lies = found.filter((f) => f.g && found.some((q) => q.k !== f.k && bit(f.g.bits, q.at[1] * G + q.at[0]) && !(q.g && q.g.area < f.g.area * 0.8 && !bit(q.g.bits, f.at[1] * G + f.at[0])))); for (const f of lies) f.g = null;
    for (const f of found) if (f.g) for (let i = 0; i < N; i++) if (!hide[i] && bit(f.g.bits, i)) seed[i] = f.k;
    for (const f of found) for (let y = -2; y < 3; y++) for (let x = -2; x < 3; x++) { const u = f.at[0] + x, v = f.at[1] + y; if (u >= 0 && v >= 0 && u < s.gw && v < s.gh) seed[v * G + u] = f.k; }
    const avg = areas.map(() => [0, 0, 0, 0]);
    for (let i = 0; i < N; i++) if (seed[i] >= 0) { push(i, 0, seed[i]); const m = avg[seed[i]]; for (let c = 0; c < 3; c++) m[c] += s.lab[i * 3 + c]; m[3]++; }
    for (const m of avg) for (let c = 0; c < 3; c++) m[c] /= m[3] || 1;
    for (let c0 = 0, idle = 0; idle < 512; c0++) {
      const b = line[c0 & 511]; if (!b.length) { idle++; continue; } idle = 0;
      while (b.length) {
        const c = b.pop(), i = b.pop(); if (c > cost[i]) continue;
        const x = i % G, y = (i / G) | 0, k = own[i], m = avg[k];
        for (const [a, e] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) {
          const u = x + a, w = y + e, j = w * G + u; if (u < 0 || w < 0 || u >= s.gw || w >= s.gh || cost[j] === 0) continue;
          // 物の裏では色が分からないので、近さだけで決める。横より縦に広がりにくくして、地平線を保つ
          const against = (e < 0 && LOW.has(areas[k].kind)) || (e > 0 && areas[k].kind === '天井') ? 14 : 0, d = hide[j] ? (e ? 4 : 1.5) + against : 1 + Math.min(60, Math.hypot(s.lab[j * 3] - s.lab[i * 3], s.lab[j * 3 + 1] - s.lab[i * 3 + 1], s.lab[j * 3 + 2] - s.lab[i * 3 + 2])) + Math.min(60, Math.hypot(s.lab[j * 3] - m[0], s.lab[j * 3 + 1] - m[1], s.lab[j * 3 + 2] - m[2])) * 0.4 + against;
          push(j, c + d, k);
        }
      }
    }
    // 細かい島をならす
    for (let t = 0; t < 5; t++) { const old = own.slice(), n = new Uint8Array(areas.length); for (let y = 0; y < s.gh; y++) for (let x = 0; x < s.gw; x++) { n.fill(0); let b = Math.max(0, old[y * G + x]); for (let v = Math.max(0, y - 3); v <= Math.min(s.gh - 1, y + 3); v++) for (let u = Math.max(0, x - 3); u <= Math.min(s.gw - 1, x + 3); u++) { const k = old[v * G + u]; if (k >= 0 && ++n[k] > n[b]) b = k; } own[y * G + x] = b; } }
    }
    // 空と地面の境目は、でこぼこをならしてまっすぐにする。建物や木の影が、黒い山のように残るのを防ぐ
    const sky = areas.findIndex((a) => a.kind === '空');
    if (sky >= 0) {
      const pts = []; for (let x = 0; x < s.gw; x++) { let y = 0; while (y < s.gh && !LOW.has(areas[own[y * G + x]]?.kind)) y++; if (y > 2 && y < s.gh - 2 && own[(y - 1) * G + x] === sky) pts.push([x, y]); }
      if (pts.length > s.gw * 0.4) {
        const sl = []; for (let i = 0; i < pts.length; i += 3) for (let j = i + (pts.length >> 2); j < pts.length; j += 3) sl.push((pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0]));
        const mid = (v) => v.sort((a, b) => a - b)[v.length >> 1], foot = objects.filter((o) => o.cls === 0 || (o.cls > 0 && o.cls < 8) || /家|店|ビル|建物|マンション|アパート|倉庫|工場|駅|学校|車/.test(o.say?.names.join() ?? '')).filter((o) => o.y1 < s.gh - 3);
        // 建物や車が宙に浮かないよう、いちばん奥の物の足元より上に境目を置く
        let m = Math.max(-0.12, Math.min(0.12, mid(sl) ?? 0)); if (foot.length > 2) m *= 0.4;
        const feet = foot.map((o) => o.y1 - 2 - (m * (o.x0 + o.x1)) / 2).sort((a, b) => a - b), c = Math.min(mid(pts.map(([x, y]) => y - m * x)), feet[Math.floor(feet.length * 0.12)] ?? 1e9);
        const low = mid(pts.map(([x]) => { for (let y = Math.min(s.gh - 1, Math.round(m * x + c) + 6); y < s.gh; y++) { const k = own[y * G + x]; if (LOW.has(areas[k]?.kind)) return k; } return sky; }));
        if (low !== sky) s.horizon = (x) => m * x + c;
        if (low !== sky) for (let x = 0; x < s.gw; x++) for (let y = 0; y < s.gh; y++) { const i = y * G + x, k = own[i], up = y < m * x + c; if (up && LOW.has(areas[k]?.kind)) own[i] = sky; else if (!up && k === sky) own[i] = low; }
      }
    }
    // 天井と壁、壁と床のように上下で接する面の境目も、まっすぐに近ければ直線に引き直す
    for (let u = 0; u < areas.length; u++) for (let d = 0; d < areas.length; d++) {
      if (areas[u].poly || u === d || areas[u].kind === '街並み' || areas[d].kind === '街並み' || u === sky) continue;
      const pts = []; for (let x = 0; x < s.gw; x++) for (let y = 1; y < s.gh; y++) if (own[(y - 1) * G + x] === u && own[y * G + x] === d) { pts.push([x, y]); break; }
      if (pts.length < s.gw * 0.18) continue;
      const mid = (v) => v.sort((a, b) => a - b)[v.length >> 1], sl = []; for (let i = 0; i < pts.length; i += 2) for (let j = i + (pts.length >> 2); j < pts.length; j += 2) sl.push((pts[j][1] - pts[i][1]) / (pts[j][0] - pts[i][0]));
      const m = mid(sl) ?? 0, c = mid(pts.map(([x, y]) => y - m * x)), off = mid(pts.map(([x, y]) => Math.abs(y - m * x - c))); if (Math.abs(m) > 0.7 || off > s.gh * 0.045) continue;
      const band = s.gh * 0.13; for (let x = pts[0][0]; x <= pts[pts.length - 1][0]; x++) for (let y = Math.max(0, Math.round(m * x + c - band)); y < Math.min(s.gh, m * x + c + band); y++) { const i = y * G + x; if (own[i] === d && y < m * x + c) own[i] = u; else if (own[i] === u && y >= m * x + c) own[i] = d; }
    }
    // 1つの面の中で、まとまった形で明るさの違う所を、別の面に分ける
    const told0 = areas.length, outside = areas.some((a) => ['芝生', '土', '砂', '道路', '石畳', '森', '水', '雪'].includes(a.kind)) && !areas.some((a) => a.kind === '空'); planes.sort((a, b) => b.v - a.v);
    for (const f of planes) {
      if (areas.length > told0 + 3) break;
      const n = new Map(), inn = new Map(), rest = new Map(), add = (m, k, i) => { const v = m.get(k) ?? [0, 0, 0, 0]; for (let c = 0; c < 3; c++) v[c] += s.lab[i * 3 + c]; v[3]++; m.set(k, v); }; let all = 0;
      for (let y = 0; y < s.gh; y++) for (let x = 0; x < s.gw; x++) { const i = y * G + x, k = own[i]; if (hide[i] || k < 0) continue; if (bit(f.bits, i)) { n.set(k, (n.get(k) ?? 0) + 1); all++; add(inn, k, i); } else add(rest, k, i); }
      const [k, c] = [...n].sort((a, b) => b[1] - a[1])[0] ?? []; if (k === undefined || c < all * 0.75 || !['壁', '木の壁', '天井', '布'].includes(areas[k].kind)) continue;
      const a = inn.get(k), b = rest.get(k); if (!b || b[3] < s.gw * s.gh * 0.04 || a[3] < s.gw * s.gh * 0.04) continue;
      if (Math.hypot(a[0] / a[3] - b[0] / b[3], a[1] / a[3] - b[1] / b[3], a[2] / a[3] - b[2] / b[3]) < 7) continue;
      // 照明の当たり方でなだらかに変わる所は、同じ面のまま。境目で急に色が変わる所だけを分ける
      let step = 0, edge = 0; for (let y = 3; y < s.gh - 3; y++) for (let x = 3; x < s.gw - 3; x++) { const i = y * G + x; if (own[i] !== k || hide[i]) continue; for (const q of [1, G]) if (bit(f.bits, i) !== bit(f.bits, i + q)) { const p = i - 2 * q, z = i + 3 * q; if (own[p] !== k || own[z] !== k || hide[p] || hide[z]) continue; edge++; step += Math.hypot(s.lab[p * 3] - s.lab[z * 3], s.lab[p * 3 + 1] - s.lab[z * 3 + 1], s.lab[p * 3 + 2] - s.lab[z * 3 + 2]); } }
      if (edge < 12 || step / edge < 6) continue;
      // 形がいびつな所は分けない
      if (f.area / ((f.x1 - f.x0 + 1) * (f.y1 - f.y0 + 1)) < 0.45) continue;
      // 外の写真で、上の端に接するとても明るい所は空とみなす
      const sky = outside && f.y0 < 3 && s.gw && a[0] / a[3] > 82; areas.push({ kind: sky ? '空' : areas[k].kind }); for (let i = 0; i < N; i++) if (own[i] === k && bit(f.bits, i)) own[i] = areas.length - 1;
    }
    areas.forEach((a, k) => {
      const bits = new Uint32Array(WORDS), px = [[], [], []]; let area = 0;
      for (let i = 0; i < N; i++) if (own[i] === k) { bits[i >>> 5] |= 1 << (i & 31); area++; if (!hide[i]) { const q = (((i / G) | 0) * s.gw + (i % G)) * 4; for (let c = 0; c < 3; c++) px[c].push(s.rgb[q + c]); } }
      if (area > 40) out.push({ kind: a.kind, side: a.side, v: a.v, said: hue(a, s), bits, area, rgb: hue(a, s) ?? px.map((v) => (v.length ? v.sort((x, y) => x - y)[v.length >> 1] : 128)) });
    });
    // 部屋では、壁と床の境に幅木を入れて、角と奥行きを分かりやすくする
    const room = (k) => ['壁', '木の壁'].includes(areas[k]?.kind) && areas[k].side >= 2, floor = (k) => areas[k]?.side === SIDE.floor && ['木の床', 'カーペットの床', 'タイル', '畳'].includes(areas[k].kind);
    if (areas.some((a) => a.side === SIDE.top) || areas.filter((a, k) => room(k)).length > 1) {
      const bits = new Uint32Array(WORDS); let area = 0, wide = Math.max(2, Math.round(Math.max(s.gw, s.gh) * 0.011));
      for (let x = 0; x < s.gw; x++) for (let y = wide; y < s.gh; y++) if (floor(own[y * G + x]) && room(own[(y - 1) * G + x])) for (let t = 1; t <= wide; t++) { const i = (y - t) * G + x; bits[i >>> 5] |= 1 << (i & 31); area++; }
      if (area > 30) out.push({ kind: '幅木', side: SIDE.front, v: null, bits, area, rgb: [122, 82, 52] });
    }
    // 歩道と車道の境には、縁石を入れる
    if (areas.some((a) => a.kind === '歩道') && areas.some((a) => a.kind === '道路')) {
      const bits = new Uint32Array(WORDS); let area = 0; const wide = Math.max(2, Math.round(Math.max(s.gw, s.gh) * 0.012)), is = (x, y, k) => x >= 0 && y >= 0 && x < s.gw && y < s.gh && areas[own[y * G + x]]?.kind === k;
      for (let y = 0; y < s.gh; y++) for (let x = 0; x < s.gw; x++) { if (!is(x, y, '歩道')) continue; let near = false; for (let t = 1; t <= wide && !near; t++) near = is(x, y + t, '道路') || is(x + t, y, '道路') || is(x - t, y, '道路') || is(x, y - Math.ceil(t / 2), '道路'); if (near) { const i = y * G + x; bits[i >>> 5] |= 1 << (i & 31); area++; } }
      if (area > 30) out.push({ kind: '縁石', side: SIDE.front, v: null, bits, area, rgb: [206, 206, 200] });
    }
    return out;
  }
  // 壁の輪郭の左右で高さが違えば、そこから壁の向きと消失点を計算する。画面の端で切れている壁は、AIの答えに任せる
  turn(a) {
    if (!['壁', '木の壁', 'タイル', 'レンガ'].includes(a.kind) || a.side < 2 || a.side > 4) return;
    const xs = a.poly.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), w = x1 - x0; if (w < 80) return;
    const l = a.poly.filter((q) => q[1] < x0 + w * 0.15).map((q) => q[0]), r = a.poly.filter((q) => q[1] > x1 - w * 0.15).map((q) => q[0]); if (l.length < 2 || r.length < 2) return;
    const a0 = Math.min(...l), a1 = Math.max(...l), b0 = Math.min(...r), b1 = Math.max(...r); if (Math.min(a0, b0) < 5 || Math.max(a1, b1) > 995 || a1 - a0 < 40 || b1 - b0 < 40) return;
    const p = a1 - a0, q = b1 - b0; if (Math.abs(Math.log(p / q)) < 0.1) { a.side = SIDE.front; return; }
    const t = p / (p - q); a.side = q < p ? SIDE.left : SIDE.right; a.v = [a0 + (b0 - a0) * t, x0 + w * t];
  }
  // 横を向いた壁に付いた窓やポスターは、壁と一緒に傾ける
  lean(s, areas, r, p) {
    // 床や地面に立つ物には、足元に淡い影を落として、浮いて見えないようにする
    if (areas && !p.clip && !p.rot) {
      const name = r.say?.names[r.say.names.length - 1] ?? '', foot = p.y + p.h / 2, y = Math.round(foot) + 1, x = Math.max(0, Math.min(s.gw - 1, Math.round(p.x)));
      if (y < s.gh - 1 && y > 0 && !FLAT.test(name) && !HOUSE.test(name) && !/照明|ライト|ランプ|信号|日よけ|旗|雲|空|葉|枝|エアコン|換気|鳥|飛行機|じゅうたん|ラグ|マット|山|森|日除け|電線/.test(name) && areas.some((a) => a.side === SIDE.floor && a.kind !== '水' && bit(a.bits, y * G + x))) p.shade = true;
    }
    if (!areas || r.cls === 0 || p.clip || !FLAT.test(r.say?.names[r.say.names.length - 1] ?? '')) return;
    const at = Math.max(0, Math.min(s.gh - 1, Math.round(p.y))) * G + Math.max(0, Math.min(s.gw - 1, Math.round(p.x))), w = areas.find((a) => (a.side === SIDE.left || a.side === SIDE.right) && bit(a.bits, at)), v = w && this.point(w);
    if (v) p.lean = { x: v[1] * s.gw, y: v[0] * s.gh };
  }
  // 消失点が壁の奥の端に近すぎると、端の物が極端につぶれて見えるので、少し離す
  away(a) {
    if (!a.v || (a.side !== SIDE.left && a.side !== SIDE.right)) return; const xs = a.poly.map((q) => q[1]), x0 = Math.min(...xs), x1 = Math.max(...xs), gap = Math.max(120, (x1 - x0) * 0.5);
    a.v = [a.v[0], a.side === SIDE.left ? Math.max(a.v[1], x1 + gap) : Math.min(a.v[1], x0 - gap)];
  }
  // 面の消失点を確かめる。面の中や近すぎる所にあるときは、遠近を付けない
  point(a) {
    if (!a.v || !(a.side < 4)) return null; const [y, x] = a.v.map((q) => q / 1000);
    if (a.side === SIDE.floor) return y < 0.9 ? [y, x] : null; if (a.side === SIDE.top) return y > 0.1 ? [y, x] : null;
    return (a.side === SIDE.left ? x > 0.12 : x < 0.88) ? [y, x] : null;
  }
  // 面を1枚の素材で塗る指示にする
  texture(s, a) {
    const L = a.rgb[0] * 0.3 + a.rgb[1] * 0.59 + a.rgb[2] * 0.11, [title, crop, size] = AREAS[a.kind === '空' && L < 60 ? '夜空' : a.kind]; let tall = size;
    // 空は、上下に折り返すと雲が逆さになるので、空の高さいっぱいの1枚にする
    if (a.kind === '空') { let y = s.gh - 1; while (y > 0) { let on = 0; for (let x = 0; x < s.gw; x += 4) on += bit(a.bits, y * G + x); if (on > s.gw / 16) break; y--; } tall = Math.max(size, ((y + 2) / G) * 1.01); }
    const i = this.lib.names?.list.indexOf(title) ?? -1;
    return i < 0 ? null : { i, x: s.gw / 2, y: s.gh / 2, w: s.gw, h: s.gh, rot: 0, flip: 0, clip: a.bits, area: a.area, fill: { said: !!a.said, crop, size: tall, rgb: a.kind === '幅木' || a.kind === '縁石' ? a.rgb : a.rgb.map((c) => (a.side === SIDE.top ? c + (255 - c) * 0.24 : c * (LIGHTING[a.side] ?? 1))), kind: a.kind, side: a.side ?? SIDE.front, v: this.point(a), night: (s.mean ??= dim(s.rgb)) < 55 } };
  }

  // 街並みや人混みを、たくさんの絵で奥から手前へ埋める。1枚ずつではなく、数列ごとにまとめて返す
  scatter(s, bits, x0, y0, x1, y1, size, titles, wide, max) {
    const lib = this.lib; this.table(); const pool = titles.flatMap((t) => this.titles.get(t)?.[0] ?? []); if (!pool.length) return [];
    let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647, rows = [], used = new Map(); let n = 0, last = -1;
    for (let y = y0 + size(y0) * 0.55, odd = 0; y < y1 + size(y1) * 0.5 && n < max; y += size(y) * 0.42, odd++) {
      const row = []; let h = size(y);
      for (let x = x0 - (odd % 2) * h * 0.3; x < x1 + h * 0.3 && n < max; ) {
        const gx = Math.max(x0, Math.min(x1, Math.round(x))), gy = Math.max(y0, Math.min(y1, Math.round(y - h * 0.3)));
        if (!bit(bits, gy * G + gx)) { x += h * 0.25; continue; }
        // その場所の色に近い絵を選び、同じ絵が隣に続かないようにする
        const g = (gy * G + gx) * 3; let win = -1, best = 1e9;
        for (const i of pool) { const v = Math.hypot((lib.mean[i * 3] - s.lab[g]) * 0.5, lib.mean[i * 3 + 1] - s.lab[g + 1], lib.mean[i * 3 + 2] - s.lab[g + 2]) + (used.get(i) ?? 0) * 11 + (i === last ? 60 : 0) + rnd() * 26; if (v < best) { best = v; win = i; } }
        const k = h * (0.85 + rnd() * 0.3), w = k * lib.aspect[win]; used.set(win, (used.get(win) ?? 0) + 1); last = win; n++;
        row.push({ i: win, x: x + w / 2, y: y - k / 2, w, h: k, rot: 0, flip: wide || lib.flag[win] & FLAG.letter ? 0 : rnd() > 0.5 ? 1 : 0, layer: 1, dye: !wide && lib.eye?.count[win] === 1 && 'au'.includes(lib.eye.range[win]) ? { to: [[0, 1, 2].map((c) => Math.round(s.rgb[(gy * s.gw + gx) * 4 + c] / 34) * 34)], folk: 0.42 } : null }); x += w * (wide ? 0.92 : 0.8);
      }
      if (row.length) rows.push(row);
    }
    const out = [], per = Math.ceil(rows.length / 5); for (let i = 0; i < rows.length; i += per) out.push(rows.slice(i, i + per).flat()); return out;
  }
  table() { return (this.titles ??= this.lib.names.list.reduce((m, t, i) => { const k = plain(t); (m.get(k) ?? m.set(k, []).get(k)).push(i); return m; }, new Map())); }

  // 舞台の背景を、床や地面の始まる高さが写真とそろうように敷く。大きくしすぎる場合は、高さのほうをあきらめる
  stage(s, told, objects = []) {
    const g = STAGES[told.stage?.name], lib = this.lib; if (!g || !lib.names) return null; this.table();
    const i = this.titles.get(plain(g.title))?.[0] ?? -1; if (i < 0) return null;
    const a = lib.aspect[i], base = Math.max(s.gh, s.gw / a) * 1.05; let y = Math.max(0.12, Math.min(0.95, (told.stage.line ?? 600) / 1000)) * s.gh, feet = objects.filter((o) => (o.cls === 0 || (o.cls > 0 && o.cls < 8)) && o.y1 < s.gh - 3).map((o) => o.y1 - 1).sort((a, b) => a - b); if (feet.length) y = Math.min(y, feet[Math.floor(feet.length * 0.12)]);
    const h = Math.min(base * 1.12, Math.max(base, y / g.line, (s.gh - y) / (1 - g.line))), top = Math.max(s.gh - h * 0.985, Math.min(-h * 0.015, y - g.line * h));
    return { i, x: s.gw / 2, y: top + h / 2, w: h * a, h, rot: 0, flip: 0, layer: 0, area: s.gw * s.gh };
  }
  backdrop(s, e, hint) {
    const lib = this.lib; if (!lib.back.length) return null;
    const q = this.query(e); let win = null;
    for (const i of lib.back) {
      const a = lib.aspect[i], h = Math.max(s.gh, s.gw / a), p = { i, x: s.gw / 2, y: s.gh / 2, w: h * a, h, rot: 0, flip: 0 };
      let err = 0, n = 0;
      for (let v = 0; v < T; v++) for (let u = 0; u < T; u++) {
        const j = i * T * T + v * T + u, gx = (((u + 0.5) / T - 0.5) * p.w + p.x) | 0, gy = (((v + 0.5) / T - 0.5) * p.h + p.y) | 0;
        if (gx < 0 || gy < 0 || gx >= s.gw || gy >= s.gh) continue;
        const g = (gy * G + gx) * 3; n++; err += lib.op[j] ? Math.hypot(lib.lab[j * 3] - s.lab[g], lib.lab[j * 3 + 1] - s.lab[g + 1], lib.lab[j * 3 + 2] - s.lab[g + 2]) : 60;
      }
      const score = this.sim(q, i) + (hint ? hint[i] * 1.2 : 0) - (err / n) * 0.012 - Math.abs(Math.log((a * s.gh) / s.gw)) * 0.1;
      if (!win || score > win.score) win = { ...p, score, err: err / n };
    }
    return win.err < 45 ? win : null;
  }

  // 物のない所を、色のまとまりごとに余さず分ける。関係のない背景が隙間から覗かないようにするため
  fields(s, surfaces, objects, fine, bg) {
    const same = [99, 24, 13][fine], least = [0.02, 0.012, 0.0016][fine], most = [14, 22, 60][fine];
    const N = G * G, own = new Int16Array(N).fill(-1), total = s.gw * s.gh, out = [];
    surfaces.sort((a, b) => b.area - a.area).forEach((f, k) => { for (let i = 0; i < N; i++) if (bit(f.bits, i)) own[i] = k; });
    const hide = new Uint8Array(N); for (const o of objects) for (let i = 0; i < N; i++) if (bit(o.bits, i)) hide[i] = 1;
    // 壁などの面を、まだ誰のものでもない似た色の所と、物の裏側まで広げる。物のまわりから別の背景がのぞくのを防ぐ
    if (bg && fine === 0 && surfaces.length) {
      const avg = surfaces.map((f, k) => { const m = [0, 0, 0]; let n = 0; for (let i = 0; i < N; i++) if (own[i] === k && !hide[i]) { n++; for (let c = 0; c < 3; c++) m[c] += s.lab[i * 3 + c]; } return m.map((v) => v / (n || 1)); });
      let line = []; for (let i = 0; i < N; i++) if (own[i] >= 0) line.push(i);
      for (let far = 0; line.length; far++) {
        const next = [];
        for (const i of line) { const x = i % G, y = (i / G) | 0, k = own[i], m = avg[k]; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = x + a, w = y + b, j = w * G + u; if (u < 0 || w < 0 || u >= s.gw || w >= s.gh || own[j] >= 0) continue; if (!hide[j] && (far > 14 || Math.hypot(s.lab[j * 3] - m[0], s.lab[j * 3 + 1] - m[1], s.lab[j * 3 + 2] - m[2]) > 18)) continue; own[j] = k; next.push(j); } }
        line = next;
      }
      surfaces = surfaces.map((f, k) => {
        const bits = new Uint32Array(WORDS), seen = new Uint32Array(WORDS); let x0 = G, y0 = G, x1 = -1, y1 = -1, n = 0;
        for (let i = 0; i < N; i++) if (own[i] === k) { bits[i >>> 5] |= 1 << (i & 31); if (!hide[i]) { seen[i >>> 5] |= 1 << (i & 31); n++; } const x = i % G, y = (i / G) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
        return { ...f, bits, seen: n > 30 ? seen : null, x0, y0, x1, y1 };
      });
    }
    for (let k = -1; k < surfaces.length; k++) {
      const at = []; const m = [0, 0, 0]; let v = 0;
      for (let y = 0; y < s.gh; y++) for (let x = 0; x < s.gw; x++) { const i = y * G + x; if (own[i] === k && !hide[i]) { at.push(i); for (let c = 0; c < 3; c++) m[c] += s.lab[i * 3 + c]; } }
      if (at.length < 12) continue;
      for (let c = 0; c < 3; c++) m[c] /= at.length;
      for (const i of at) for (let c = 0; c < 3; c++) v += (s.lab[i * 3 + c] - m[c]) ** 2;
      // ほぼ一色の面はそのまま1枚で。模様や影のある面は、さらに色で分ける
      if (k < 0 && fine === 0 && bg) continue;
      if (k >= 0 && Math.sqrt(v / at.length) < same) { out.push(surfaces[k]); continue; }
      const K = Math.min(fine === 2 ? 7 : 4, 2 + Math.round((at.length / total) * (fine === 2 ? 10 : 4))), cen = [];
      for (let c = 0; c < K; c++) { const i = at[Math.floor(((c + 0.5) / K) * at.length)]; cen.push([s.lab[i * 3], s.lab[i * 3 + 1], s.lab[i * 3 + 2], i % G, (i / G) | 0]); }
      const lab = new Int8Array(N).fill(-1), W = 0.02;
      for (let t = 0; t < 8; t++) {
        const sum = cen.map(() => [0, 0, 0, 0, 0, 0]);
        for (const i of at) {
          let b = 0, bd = 1e9; const x = i % G, y = (i / G) | 0;
          for (let c = 0; c < K; c++) { const q = cen[c], d = (s.lab[i * 3] - q[0]) ** 2 * 0.7 + (s.lab[i * 3 + 1] - q[1]) ** 2 + (s.lab[i * 3 + 2] - q[2]) ** 2 + W * ((x - q[3]) ** 2 + (y - q[4]) ** 2); if (d < bd) { bd = d; b = c; } }
          lab[i] = b; const q = sum[b]; q[0] += s.lab[i * 3]; q[1] += s.lab[i * 3 + 1]; q[2] += s.lab[i * 3 + 2]; q[3] += x; q[4] += y; q[5]++;
        }
        sum.forEach((q, c) => { if (q[5]) cen[c] = q.slice(0, 5).map((v) => v / q[5]); });
      }
      // 細かいごみをならす
      for (let t = 0; t < (fine === 2 ? 3 : 7); t++) { const old = lab.slice(); for (const i of at) { const n = new Uint8Array(K); let b = old[i]; for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) { const x = (i % G) + dx, y = ((i / G) | 0) + dy; if (x < 0 || y < 0 || x >= s.gw || y >= s.gh) continue; const l = old[y * G + x]; if (l >= 0 && ++n[l] > n[b]) b = l; } lab[i] = b; } }
      const seen = new Uint8Array(N);
      for (const i0 of at) {
        if (seen[i0]) continue;
        const l = lab[i0], st = [i0], bits = new Uint32Array(WORDS); seen[i0] = 1; let area = 0, x0 = G, y0 = G, x1 = -1, y1 = -1;
        while (st.length) { const i = st.pop(), x = i % G, y = (i / G) | 0; bits[i >>> 5] |= 1 << (i & 31); area++; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; for (const [a, b] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { const u = x + a, w = y + b, j = w * G + u; if (u >= 0 && w >= 0 && u < s.gw && w < s.gh && !seen[j] && lab[j] === l) { seen[j] = 1; st.push(j); } } }
        if (area > total * least) out.push({ bits, area, x0, y0, x1, y1 });
      }
      // 小さな残りが抜けないよう、もとの面全体も1枚敷いておく
      if (k >= 0) out.push({ ...surfaces[k], area: surfaces[k].area + total });
      else { const bits = new Uint32Array(WORDS); let x0 = G, y0 = G, x1 = -1, y1 = -1; for (const i of at) { bits[i >>> 5] |= 1 << (i & 31); const x = i % G, y = (i / G) | 0; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; } out.push({ bits, area: total * 2, n: at.length, x0, y0, x1, y1 }); }
    }
    return out.sort((a, b) => b.area - a.area).slice(0, most);
  }

  cover(s, r, pool) {
    const lib = this.lib, bw = r.x1 - r.x0 + 1, bh = r.y1 - r.y0 + 1, st = Math.max(1, Math.round(Math.sqrt(Math.min(r.area, bw * bh) / 300))), pts = [], m = [0, 0, 0];
    for (let y = r.y0; y <= r.y1; y += st) for (let x = r.x0; x <= r.x1; x += st) { const g = y * G + x; if (!bit(r.seen ?? r.bits, g)) continue; pts.push(x, y); for (let c = 0; c < 3; c++) m[c] += s.lab[g * 3 + c]; }
    const n = pts.length / 2; if (!n) return null;
    let sd = 0; for (let c = 0; c < 3; c++) m[c] /= n;
    for (let q = 0; q < pts.length; q += 2) { const g = (pts[q + 1] * G + pts[q]) * 3; sd += (s.lab[g] - m[0]) ** 2 + (s.lab[g + 1] - m[1]) ** 2 + (s.lab[g + 2] - m[2]) ** 2; } sd = Math.sqrt(sd / n);
    // 平らな面ほど、込み入った絵を避ける。小さい面なら柄があっても目立たない
    const quiet = Math.max(0, 11 - sd * 0.45) * Math.min(1, Math.sqrt(n * st * st / (s.gw * s.gh)) * 5);
    const cx = (r.x0 + r.x1 + 1) / 2, cy = (r.y0 + r.y1 + 1) / 2, bad = (i) => (lib.flag[i] & (FLAG.plain | FLAG.group) ? 8 : 0) + (lib.flag[i] & FLAG.letter ? 14 : 0) + (lib.folk[i] ? 9 : 0) + lib.used[i] * 5 + (lib.flag[i] >>> 6) * quiet;
    const v = new Float32Array(lib.n), w = new Float32Array(lib.n), spot = new Uint8Array(lib.n);
    for (let i = 0; i < lib.n; i++) {
      const f = bad(i);
      v[i] = -Math.hypot(lib.mean[i * 3] - m[0], (lib.mean[i * 3 + 1] - m[1]) * 1.4, (lib.mean[i * 3 + 2] - m[2]) * 1.4) + lib.fill[i] * 24 - f;
      let b = -1e9; for (let k = 0; k < 16; k++) { const o = i * 16 + k; if (lib.rough[o] === 255) continue; const d = -Math.hypot(lib.patch[o * 3] - m[0], (lib.patch[o * 3 + 1] - m[1]) * 1.4, (lib.patch[o * 3 + 2] - m[2]) * 1.4) - Math.max(0, lib.rough[o] - sd) * 0.5; if (d > b) { b = d; spot[i] = k; } }
      w[i] = b - f;
    }
    if (pool) { const ok = new Set(pool); for (let i = 0; i < lib.n; i++) if (!ok.has(i)) v[i] = w[i] = -1e9; }
    // 引き伸ばしすぎると、ぼやけて何の絵か分からなくなる
    const px = s.L / G, far = (h) => Math.max(0, (h * px) / 288 - 2) * 3.2;
    let win = null;
    const test = (i, x, y, h) => {
      const wd = h * lib.aspect[i]; let e = 0; const lim = win ? Math.max(0, win.score - far(h) - bad(i)) ** 2 * n : 1e12;
      for (let q = 0; q < pts.length; q += 2) {
        const a = Math.floor(((pts[q] + 0.5 - x) / wd + 0.5) * T), b = Math.floor(((pts[q + 1] + 0.5 - y) / h + 0.5) * T), j = i * T * T + b * T + a, g = (pts[q + 1] * G + pts[q]) * 3;
        e += a < 0 || b < 0 || a >= T || b >= T || !lib.op[j] ? 4900 : (lib.lab[j * 3] - s.lab[g]) ** 2 + 1.7 * ((lib.lab[j * 3 + 1] - s.lab[g + 1]) ** 2 + (lib.lab[j * 3 + 2] - s.lab[g + 2]) ** 2);
        if (e > lim) return;
      }
      e = Math.sqrt(e / n); const score = e + far(h) + bad(i); if (!win || score < win.score) win = { i, x, y, w: wd, h, rot: 0, flip: 0, score, err: e };
    };
    for (const i of pool ?? topk(v, 80)) for (const k of [1.02, 1.4, 2]) {
      const a = lib.aspect[i], h = Math.max(bh, bw / a) * k;
      for (const ox of k > 1.1 ? [-1, 0, 1] : [0]) for (const oy of k > 1.1 ? [-1, 0, 1] : [0]) test(i, cx + (ox * (h * a - bw)) / 3, cy + (oy * (h - bh)) / 3, h);
    }
    for (const i of pool ?? topk(w, 120)) {
      const a = lib.aspect[i], u = ((spot[i] & 3) + 0.5) / 4 - 0.5, t = ((spot[i] >> 2) + 0.5) / 4 - 0.5;
      for (const k of [4, 2.6, 1.7]) { const h = Math.max(bh, bw / a) * k; test(i, cx - u * h * a, cy - t * h, h); }
    }
    if (!win || (!pool && win.err > 75)) return null;
    win.clip = r.bits; win.area = r.area; return win;
  }

  query(e) { return this.lib.reduce(e, 0, this.lib.photoMean); }
  sim(q, i) { let d = 0; const o = i * R, E = this.lib.emb; for (let k = 0; k < R; k++) d += q[k] * E[o + k]; return d * this.lib.scale; }

  crop(s, r) {
    const S = 224, out = new Uint8ClampedArray(S * S * 4), k = s.L / G;
    const side = Math.max(r.x1 - r.x0 + 1, r.y1 - r.y0 + 1) * 1.12, cx = (r.x0 + r.x1 + 1) / 2, cy = (r.y0 + r.y1 + 1) / 2;
    for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
      const gx = cx + ((x + 0.5) / S - 0.5) * side, gy = cy + ((y + 0.5) / S - 0.5) * side;
      if (gx < 0 || gy < 0 || gx >= s.gw || gy >= s.gh || (r.cutX && (gx < r.x0 || gx >= r.x1 + 1)) || (!r.full && !bit(r.bits, (gy | 0) * G + (gx | 0)))) continue;
      const n = Math.max(1, Math.min(4, Math.round((side * k) / S)));
      const px = Math.min(s.w - n, (gx * k) | 0), py = Math.min(s.h - n, (gy * k) | 0), o = (y * S + x) * 4;
      let a = 0, b = 0, c = 0;
      for (let v = 0; v < n; v++) for (let u = 0; u < n; u++) { const i = ((py + v) * s.w + px + u) * 4; a += s.data[i]; b += s.data[i + 1]; c += s.data[i + 2]; }
      out[o] = a / (n * n); out[o + 1] = b / (n * n); out[o + 2] = c / (n * n); out[o + 3] = 255;
    }
    return out;
  }

  // 体の一部：人物の絵から、写っている部位だけを使う
  chin(i, a) {
    const lib = this.lib, v0 = Math.ceil(a * T); let c = 0, n = 0;
    for (let v = v0; v < v0 + 2; v++) for (let u = 0; u < T; u++) { const j = i * T * T + v * T + u; if (!lib.op[j]) continue; n++; const L = lib.lab[j * 3], A = lib.lab[j * 3 + 1], B = lib.lab[j * 3 + 2]; if (L > 62 && A > 5 && A < 38 && B > 9 && B < 50) c++; }
    return n > 0 && c > n * 0.4;
  }
  limb(s, r) {
    const lib = this.lib, n = lib.n, [a, b] = r.cut, q = this.query(r.e), v = new Float32Array(n), t = this.tone(s, { ...r }), k = a < 0.5 ? 1 : 2;
    const mid = [0, 1, 2].map((c) => (t[c] + t[3 + c] + t[6 + c]) / 3);
    for (let i = 0; i < n; i++) {
      const f = lib.flag[i]; if (!(f & FLAG.human) || f & (FLAG.group | FLAG.plain) || lib.aspect[i] > 0.56 || !lib.skin[i] || (lib.tag[i * 2 + (BABY >>> 5)] >>> (BABY & 31)) & 1) { v[i] = -9; continue; }
      // 切り口の近くに顔やあごが残る絵は使わない
      if (this.chin(i, a)) { v[i] = -9; continue; }
      const o = i * 9 + k * 3; v[i] = this.sim(q, i) * 0.6 + lib.agree(r.tags, i) * 0.6 - Math.hypot((lib.band[o] - mid[0]) * 0.7, (lib.band[o + 1] - mid[1]) * 1.4, (lib.band[o + 2] - mid[2]) * 1.4) * 0.014 - lib.used[i] * 0.2;
    }
    let win = null;
    for (const i of topk(v, 60)) { if (v[i] < -5) continue; const f = this.fit(s, r, i, [a, b]), score = v[i] + f.iou * 0.9 - f.err * 0.012; if (!win || score > win.score) win = { ...f, i, score, sem: v[i] }; }
    if (!win || win.iou < 0.35) return null;
    return { ...win, named: true, area: r.area, cls: 0, tags: r.tags, part: r.part };
  }

  // 物の置き場所の手直し。人の絵にもう描かれている物なら true(描かない)。顔をふさぐ物は、あごの下まで下げる
  held(p, r, folks, gh) {
    const lib = this.lib; if (p.clip || !HELD.has(r.cls)) return false;
    const drawn = (q) => { const w = lib.rec[q.i * REC + 3]; return ((w >>> 8) & 255) === r.cls || ((w >>> 16) & 255) === r.cls; };
    if (folks.some(([q, o]) => o.near?.has(r.cls) && drawn(q))) return true;
    for (const [q, o] of folks) {
      const l = q.x - q.w / 2, t = q.y - q.h / 2; if (p.x < l || p.x > l + q.w || p.y < t || p.y > t + q.h) continue;
      if (drawn(q)) return true;
      const f = lib.head(q.i); if (!f) continue;
      const bottom = t + f[1] * q.h, top = t + f[0] * q.h, x0 = l + (q.flip ? 1 - f[3] : f[2]) * q.w, x1 = l + (q.flip ? 1 - f[2] : f[3]) * q.w;
      const ox = Math.min(p.x + p.w / 2, x1) - Math.max(p.x - p.w / 2, x0), oy = Math.min(p.y + p.h / 2, bottom) - Math.max(p.y - p.h / 2, top);
      if (ox > 0 && oy > 0 && ox * oy > p.w * p.h * 0.25 && p.w * p.h < (x1 - x0) * (bottom - top) * 1.5) p.y = Math.min(gh - p.h * 0.3, bottom + p.h * 0.45);
    }
    return false;
  }

  choose(s, r) {
    if (r.part === 'body') { const p = this.limb(s, r); if (p) return p; }
    if (r.part === 'skin') { const p = this.cover(s, r); if (p) return { ...p, part: r.part, cls: 0, named: true }; }
    const lib = this.lib, n = lib.n, q = this.query(r.e), sem = new Float32Array(n), known = r.cls !== undefined || !!r.hint;
    let top;
    // 説明された物は、題名の合う素材だけから選ぶ。合う素材がなければ描かず、面のままにする
    const only = r.picks?.length ? r.picks : r.picks && r.cls !== 0 && !r.say ? [] : !r.strict || r.free ? null : r.cls !== 0 ? this.named(r) : lib.names && (r.say ? /back/.test(r.say.facing) : r.area < s.gw * s.gh * 0.03) ? ((this.pose ??= {})[r.say ? 'b' : 'c'] ??= lib.names.list.map((t, i) => ((r.say ? BACKS : CROWD).test(plain(t)) && !(lib.flag[i] & FLAG.plain) ? i : -1)).filter((i) => i >= 0)) : null; if (only && !only.length) return null;
    if (known) {
      // 何か分かった物：同じ種類の素材に絞り、その中で様子と形が近いものを選ぶ
      const like = r.cls === undefined ? null : lib.like(r.cls), tone = this.tone(s, r), still = r.cls === undefined ? !ALIVE.test(r.say?.names.join() ?? '') : r.cls > 0 && (r.cls < 14 || r.cls > 23);
      for (let i = 0; i < n; i++) sem[i] = (like ? like[i] * 1.2 : lib.flag[i] & (FLAG.plain | FLAG.group) ? -1 : 0) + this.sim(q, i) * (r.cls === 0 ? 1.5 : 1.1) + (r.tags ? lib.agree(r.tags, i, r.cls !== 0) * r.sure : 0) - this.shade(tone, i, r) * (only ? 0.014 : 0.006) - (r.cls === 0 && !lib.skin[i] ? 0.6 : 0) - (still && lib.folk[i] ? 1.2 : 0) - (lib.off?.[i] ? 99 : 0);
      // 傘を差す、ラケットを持つなど、一緒に写っている物が描かれた人の絵を選びやすくする
      if (r.near?.size && r.cls === 0) for (let i = 0; i < n; i++) { const w = lib.rec[i * REC + 3], a = (w >>> 8) & 255, b = (w >>> 16) & 255; if (r.near.has(a) || r.near.has(b)) sem[i] += 0.5; }
      // 説明するAIが挙げた題名との近さ(0〜1)
      if (r.hint) for (let i = 0; i < n; i++) sem[i] += r.hint[i] * (only ? 0.9 : 2.2);
      // 説明にある性別と年代に合わせる
      const who = r.cls === 0 && r.say ? r.say.names.join() : '', fem = /女|婆|ばあ|おば|母/.test(who), male = !fem && /男|爺|じい|おじ|父/.test(who);
      if (fem || male) for (let i = 0; i < n; i++) { const t = lib.names.list[i], f = /女|婆|ばあ|おばさん|母/.test(t), g = /男|爺|じい|おじ|父|少年/.test(t); if (f !== g) sem[i] += f === fem ? 0.35 : -0.5; }
      top = topk(sem, 160);
    } else {
      // 分からない物：意味と見た目の両方から候補を出す。照明がUFOになるのはここ
      const cs = conceptScores(r.e, lib.conceptEmb, lib.nc, lib.conceptMeanP).map(Math.sqrt), look = this.looks(s, r);
      const sure = Math.max(...cs) ** 2, word = 0.5 + 1.1 * Math.max(0, sure - 0.25);
      for (let i = 0; i < n; i++) { let c = 0; for (let j = 4; j < 8; j++) { const w = lib.rec[i * REC + j]; c += cs[w & 1023] * ((w >>> 10) & 63) + cs[(w >>> 16) & 1023] * (w >>> 26); } const f = lib.flag[i]; sem[i] = this.sim(q, i) * 1.3 + (word / 63) * c - (f & FLAG.plain ? 1 : 0) - (lib.folk[i] ? 0.5 : 0) - (lib.off?.[i] ? 999 : 0); look[i] += sem[i] * 0.6; }
      top = [...new Set([...topk(look, 130), ...topk(sem, 60)])];
    }
    if (only) top = only;
    else if (known && r.hint) top = [...new Set([...top, ...topk(r.hint, 24)])];
    // 布団やテーブルのように画面の2辺以上で切れている大きな物は、輪郭どおりに切り抜いた素材で余さず埋める
    if (known && !r.tags && !r.part && (r.hint || [13, 57, 59, 60].includes(r.cls))) {
      const e = this.edges(s, r), cut = (e.l > 0.3) + (e.r > 0.3) + (e.t > 0.3) + (e.b > 0.3);
      const drape = /カーテン$/.test(r.say?.names.join() ?? '');
      if (!r.boxed && r.strict && r.area > s.gw * s.gh * (drape ? 0.03 : 0.05) && (drape || SPREAD.test(r.say?.names.join() ?? ''))) {
        // 布団や毛布は、くしゃくしゃの布の絵を、写真の布の色に寄せて敷く
        const px = [[], [], []]; for (let y = r.y0; y <= r.y1; y++) for (let x = r.x0; x <= r.x1; x++) if (bit(r.bits, y * G + x)) for (let c = 0; c < 3; c++) px[c].push(s.rgb[(y * s.gw + x) * 4 + c]);
        // カーテンは、囲みいっぱいに垂らす
        if (drape && r.box) { const k = G / s.L, b = new Uint32Array(WORDS); let n = 0; for (let y = Math.max(0, Math.round(r.box[1] * k)); y < Math.min(s.gh, Math.round(r.box[3] * k)); y++) for (let x = Math.max(0, Math.round(r.box[0] * k)); x < Math.min(s.gw, Math.round(r.box[2] * k)); x++) { const i = y * G + x; b[i >>> 5] |= 1 << (i & 31); n++; } r = { ...r, bits: b, area: n }; }
        const t = this.texture(s, { kind: drape ? 'カーテン' : '布団', bits: r.bits, area: r.area, rgb: px.map((v) => v.sort((a, b) => a - b)[v.length >> 1]) }); if (t) return { ...t, named: true, cls: r.cls };
      }
      // 説明があるときは、素材を引き伸ばして切り抜くことはしない
      if (!r.strict && cut > ([57, 59, 60].includes(r.cls) || SPREAD.test(r.say?.names.join() ?? '') ? 1 : 2) && r.area > s.gw * s.gh * 0.1) { let pool = topk(sem, 12);
        if (r.hint) { const near = topk(r.hint, 40).filter((i) => !lib.folk[i]), m = Math.max(...near.map((i) => r.hint[i])); if (m > 0.35) pool = near.filter((i) => r.hint[i] > m * 0.4); }
        const c = this.cover(s, r, pool); if (c) return { ...c, named: true, cls: r.cls }; }
    }
    // 一部だけ写っている建物は、素材の建物も大きくして、同じように画面の外へはみ出させる
    if (only && r.box && r.cls !== 0 && HOUSE.test(r.say?.names[r.say.names.length - 1] ?? '')) { const p = this.beyond(s, r, only); if (p) { p.dye = this.ink(r, p.i); return p; } }
    const stretch = only && r.say && STRETCH.test(r.say.names.join());
    let win = null;
    for (const i of top) {
      let f = this.fit(s, r, i);
      if (stretch) for (const k of [0.72, 0.85, 1.18, 1.4]) { const g = this.fit(s, r, i, null, k); if (g.v - Math.abs(Math.log(k)) * 0.12 > f.v) f = g; }
      const score = sem[i] - (r.picks ? Math.max(0, r.picks.indexOf(i)) * 0.45 : 0) + f.iou * (known ? 0.7 : 1.1) - f.err * (known ? 0.012 : 0.022) + f.way * 0.3 + (lib.eye && r.say ? lib.eye.turn(i, aim(r.say.facing), lib.flag[i] & FLAG.letter) * 0.3 + (r.cls === 0 ? lib.eye.act(i, r.say.pose) * 0.25 : 0) : 0) - (lib.eye && r.cls === 0 && r.box && r.box[3] < s.h * 0.96 && 'uh'.includes(lib.eye.range[i]) ? 0.6 : 0) - (r.say?.twin ? 0 : 1) * Math.min(4, lib.used[i]) * (r.cls === 0 && areas0(r) ? 0.8 : known ? 0.16 : 0.4);
      if (!win || score > win.score) win = { ...f, i, score, sem: sem[i] };
    }
    // 形の合う絵がないかたまりは、面と同じように、絵の一部を形どおりに切り抜いて使う
    if (win && !known && (win.iou < 0.52 || win.err > 26)) { const c = this.cover(s, r); if (c && (win.iou < 0.52 || c.err < win.err * 0.8)) return c; if (win.iou < 0.45) return null; }
    // 枝だけの木や街灯のように、すかすかで形が取れない物は、囲みの大きさに合わせて置く
    if (only && r.box && !r.boxed && r.cls !== 0 && (!win || win.iou < 0.5)) {
      const k = G / s.L, x0 = Math.max(0, Math.round(r.box[0] * k)), y0 = Math.max(0, Math.round(r.box[1] * k)), x1 = Math.min(s.gw - 1, Math.round(r.box[2] * k) - 1), y1 = Math.min(s.gh - 1, Math.round(r.box[3] * k) - 1), bits = new Uint32Array(WORDS); let area = 0;
      for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const i = y * G + x; bits[i >>> 5] |= 1 << (i & 31); area++; }
      if (area > 30) return this.choose(s, { ...r, bits, area, x0, y0, x1, y1, edge: null, boxed: true });
    }
    if (only && r.cls === 0 && !r.free && (!win || win.iou < 0.3)) return this.choose(s, { ...r, free: true, picks: null });
    // 選ばれた素材は必ず置く。形が合わせられないときは、囲みに収まる大きさで真ん中に置く
    if (r.boxed && r.picks?.length && r.cls !== 0 && (!win || win.iou < 0.18)) {
      const i = r.picks[0], bw = r.x1 - r.x0 + 1, bh = r.y1 - r.y0 + 1, h = Math.min(bh * 1.2, (bw * 1.1) / lib.aspect[i]);
      win = { i, x: r.x0 + bw / 2, y: r.y0 + bh / 2, w: h * lib.aspect[i], h, rot: 0, flip: 0, iou: 1, err: 0, score: 0 };
    }
    if (!win || win.iou < (only ? (r.boxed ? 0.18 : 0.3) : 0.2)) return null;
    // 人の頭は、画面の上で切れないように下げる。大きすぎるときは少し縮める
    if (r.cls === 0 && r.say && !r.part && !win.rot && win.y - win.h / 2 < 0 && !/首から下|胴体|足元|足だけ|下半身|手元|脚/.test(r.say.names.join())) {
      const h = Math.min(win.h, s.gh * 1.15); win.w *= h / win.h; win.h = h; win.y = h / 2 + s.gh * 0.01;
    }
    win.dye = this.ink(r, win.i); win.named = true; win.area = r.area; win.concept = -1; win.cls = r.cls; win.tags = r.tags;
    return win;
  }

  // 素材選びのAIに見せる候補。検索語ごとに題名の近い物を集め、対応表の素材と定型の人の絵は後ろに少しだけ足す。
  // from から後ろは「見立て」(形や役割が似た別の物)の候補
  shortlist(things, ratio = 1) {
    const lib = this.lib, list = lib.names.list, scenes = new Set([...Object.values(STAGES).map((g) => g.title), 'シャッター通り', '高層ビル']); this.table();
    const find = (w, live, n, type) => { const v = lib.names.match([w]); return hits(v).filter((i) => v[i] > (type ? 0.07 : 0.14) && !(lib.flag[i] & (FLAG.plain | FLAG.back)) && (live || !lib.folk[i]) && (!type || ((lib.folk[i] || /人|男|女|客|員/.test(list[i])) && !/人形|達|たち|家族|夫婦|カップル|集団|親子|キャラクター/.test(list[i]) && ok(plain(list[i]), type)))).sort((a, b) => v[b] - v[a]).slice(0, n); };
    const eye = lib.eye;
    return things.map((t) => {
      const at = new Set(), type = t.names[t.names.length - 1], human = HUMAN.test(type), live = human || ALIVE.test(type), want = aim(t.facing), b = t.box ?? [];
      // 全身が写っている人には全身の絵を、胸から上だけなら上半身の絵を選ぶ。足元が画面の下で切れているかと、囲みの細長さで見分ける
      const slim = b.length === 4 ? (b[2] - b[0]) / Math.max(1, (b[3] - b[1]) * ratio) : 0, whole = !human || !slim ? 0 : b[2] < 960 || slim > 1.9 ? 1 : slim < 1.3 && !/[座床し寝]/.test(t.pose ?? '') ? -1 : 0;
      // 背景ごと四角く描かれた絵は、四角い物にだけ使う
      const square = STRETCH.test(t.names.join()), harsh = HARSH.test(t.names.join() + t.look), fit = (i) => (square || (eye ? eye.range[i] !== 's' : lib.fill[i] < 0.9 || lib.aspect[i] < 0.75)) && (harsh || !HARSH.test(list[i])) && !scenes.has(plain(list[i])) && !/背景素材/.test(list[i]);
      // 向きと姿勢の合い具合。1人の人には、1人だけ描かれた絵を選ぶ
      const extra = (i) => (eye ? eye.turn(i, want, lib.flag[i] & FLAG.letter) * (human ? 0.22 : 0.12) + (live ? eye.act(i, t.pose) * 0.2 : 0) + (human && eye.count[i] > 1 ? -0.5 : 0) + (human && /女|婆/.test(type) && !/女|婆|ばあ|おばさん|母|スカート|ワンピース|ボブ|ロング|ポニー|お団子/.test(list[i] + eye.look[i]) ? -0.35 : 0) + (whole && 'uh'.includes(eye.range[i]) ? (whole > 0 ? -0.5 : 0.1) : 0) : 0);
      const said = eye ? eye.find([t.names[0], ...(t.search ?? []), ...String(t.look ?? '').split(/[、,。\s]/)]) : null;
      if (!human) { const l = []; for (const w of [...new Set([t.kind, ...t.names])]) for (const k of KINDS[w] ?? []) for (const i of this.titles.get(k) ?? []) if (!l.includes(i) && !(eye && !live && eye.count[i] > 0 && eye.range[i] !== 'o')) l.push(i); l.slice(0, 16).map((i, k) => [i, extra(i) - k * 0.02]).sort((a, b) => b[1] - a[1]).slice(0, 10).forEach(([i]) => at.add(i)); }
      // 人は種類の名前(男性など)では探さない。動作や持ち物の言葉で探す
      const lists = [...new Set([t.names[0], ...(t.search ?? []), ...(human ? [] : [type])])].map((w) => { const l = find(w, live, eye ? 24 : 12, human ? type : null).filter((i) => fit(i) && (!eye || !human || eye.count[i] > 0)); return (eye ? l.map((i, k) => [i, extra(i) + Math.min(0.4, (said.get(i) ?? 0) * 0.12) - k * 0.03]).sort((a, b) => b[1] - a[1]).map(([i]) => i) : l).slice(0, 8); });
      // 題名にはなくても、絵の見た目が合う素材
      if (eye) {
        const folk = (i) => lib.folk[i] && eye.count[i] === 1 && (whole > 0 ? 'a' : 'au').includes(eye.range[i]) && ok(plain(list[i]), type) && !/キャラクター|人形|棒人間|シルエット/.test(list[i]) && (/女|婆/.test(type) ? /女|婆|ばあ|おばさん|母|ワンピース|スカート|ボブ|ロング|ポニー/ : /男|爺|じい|おじ|父|短髪|スーツ|ひげ|髭/).test(list[i] + eye.look[i]);
        const pool = [...said].filter(([i, v]) => v > (human ? 0.5 : 0.7) && !(lib.flag[i] & (FLAG.plain | FLAG.back)) && fit(i) && (human ? folk(i) : live || !lib.folk[i])).map(([i, v]) => [i, v * 0.35 + extra(i) * 1.6]).sort((a, b) => b[1] - a[1]).slice(0, human ? 10 : 5).map(([i]) => i);
        lists.splice(1, 0, pool);
        // 裏側が見えている物は、後ろから描かれた数少ない素材を必ず候補に入れる
        if (!human && want?.[1] < 0) for (let i = 0; i < lib.n; i++) if (eye.face[i]?.[1] < 0 && type.length && plain(list[i]).includes(type) && !lib.folk[i] && fit(i) && at.size < 12) at.add(i);
      }
      for (let k = 0; k < 10 && at.size < 24; k++) for (const l of lists) if (l[k] !== undefined && at.size < 24) at.add(l[k]);
      if (human) { const rear = /back/.test(t.facing); let n = rear ? 2 : at.size > 7 ? 5 : 1; list.forEach((s, i) => { if (n < 5 && (rear ? BACKS : CROWD).test(plain(s)) && !(lib.flag[i] & FLAG.plain) && fits(plain(s), type)) { n++; at.add(i); } }); }
      // 見立て。AIが挙げた別の物と、絵の輪郭がこの物に似ている素材
      const from = at.size; if (!human) { for (const w of t.like ?? []) for (const i of find(w, false, 6).filter(fit).slice(0, 3)) at.add(i); if (eye) for (const [i] of [...eye.find([type, t.kind].filter(Boolean), eye.like)].filter(([i, v]) => v > 0.5 && fit(i) && !lib.folk[i] && !(lib.flag[i] & (FLAG.plain | FLAG.back))).sort((a, b) => b[1] + extra(b[0]) - a[1] - extra(a[0])).slice(0, 3)) at.add(i); }
      return { at: [...at].slice(0, 32), from: at.size > from ? from : -1 };
    });
  }

  // 写真の物の色に染めるための指定。人は1人だけ描かれた絵の服を、物は同じ種類どうしのときだけ全体を染める
  ink(r, i) {
    const lib = this.lib, t = r.say, eye = lib.eye; if (!t?.color?.length || !eye) return null; const to = t.color.map(hex), title = plain(lib.names.list[i]); if (!to[0]) return null;
    if (r.cls === 0) return eye.count[i] === 1 && 'au'.includes(eye.range[i]) && !/警察|警備|消防|サンタ|コック|料理人|僧|着物|浴衣|力士|王様|幽霊|救急|ナース|看護|人体|水着|裸/.test(title) && !/木|ベンチ|ソファ|植|車|自転車|背景/.test(eye.look[i]) ? { to, folk: eye.range[i] === 'u' ? 0.6 : 0.42 } : null;
    return !(lib.flag[i] & FLAG.letter) && same(t.names[t.names.length - 1] + (t.kind ?? ''), title) ? { to: [to[0]], folk: 0 } : null;
  }
  // 素材の主な色の名前。題名には色が書かれていないので、素材選びのAIに添えて渡す
  hue(i) {
    const lib = this.lib, n = new Map(); if (!lib.op) return '';
    for (let j = i * T * T; j < (i + 1) * T * T; j++) { if (!lib.op[j]) continue; const L = lib.lab[j * 3], a = lib.lab[j * 3 + 1], b = lib.lab[j * 3 + 2], c = Math.hypot(a, b), h = (Math.atan2(b, a) * 180) / Math.PI; const k = c < 11 ? (L > 85 ? '白' : L > 38 ? '灰' : '黒') : h > -20 && h < 22 && L > 62 ? '桃' : h > -20 && h < 45 ? '赤' : h >= 45 && h < 85 ? (L < 62 || c < 40 ? '茶' : '橙') : h >= 85 && h < 105 ? (L < 60 ? '茶' : '黄') : h >= 105 && h < 175 ? '緑' : h >= 175 || h < -60 ? (L < 28 ? '紺' : L > 70 ? '水色' : '青') : '紫'; n.set(k, (n.get(k) ?? 0) + 1); }
    let all = 0; for (const v of n.values()) all += v; return [...n].sort((x, y) => y[1] - x[1]).filter(([, v], k) => v > all * (k ? 0.28 : 0)).slice(0, 2).map(([k]) => k).join('');
  }
  // 題名が説明と合う素材。よく写る物は、決めておいた素材の中から選ぶ
  named(r) {
    const lib = this.lib, h = r.hint; if (!h) return r.cls > 0 ? topk(lib.like(r.cls), 60).filter((i) => !lib.off?.[i] && (!lib.folk[i] || (r.cls > 13 && r.cls < 24))) : [];
    this.table();
    const live = ALIVE.test(r.say.names[r.say.names.length - 1]), harsh = HARSH.test(r.say.names.join()), v = h.map((x, i) => (lib.flag[i] & (FLAG.plain | FLAG.group | FLAG.back) || (lib.folk[i] && !live) || (x && !harsh && HARSH.test(lib.names.list[i])) ? 0 : x));
    const names = [...r.say.names, r.say.kind].filter(Boolean), kind = KINDS[r.say.kind] ?? names.map((n) => KINDS[n]).find(Boolean);
    const at = hits(v).sort((a, b) => v[b] - v[a]).slice(0, 24), m = Math.max(...at.map((i) => v[i])), near = m >= (kind ? 0.6 : 0.42) ? at.filter((i) => v[i] > m * 0.75) : [];
    return kind ? [...new Set([...kind.flatMap((t) => this.titles.get(t) ?? []), ...near])] : near;
  }

  // 領域を素材と同じ大きさの縮図にして、全素材と輪郭・色・縦横比を一度に比べる
  looks(s, r) {
    const lib = this.lib, bw = r.x1 - r.x0 + 1, bh = r.y1 - r.y0 + 1, N = T * T;
    const on = new Uint8Array(N), L = new Float32Array(N * 3), v = new Float32Array(lib.n), la = Math.log(bw / bh);
    for (let y = 0; y < T; y++) for (let x = 0; x < T; x++) {
      const g = ((r.y0 + ((y + 0.5) * bh) / T) | 0) * G + ((r.x0 + ((x + 0.5) * bw) / T) | 0), j = y * T + x;
      on[j] = bit(r.bits, g); L[j * 3] = s.lab[g * 3]; L[j * 3 + 1] = s.lab[g * 3 + 1]; L[j * 3 + 2] = s.lab[g * 3 + 2];
    }
    for (let i = 0; i < lib.n; i++) {
      let top = -1e9;
      for (let f = 0; f < 2; f++) {
        let I = 0, U = 0, e = 0;
        for (let j = 0; j < N; j++) {
          const q = i * N + (f ? j - (j % T) + T - 1 - (j % T) : j), o = lib.op[q];
          if (o | on[j]) U++;
          if (o & on[j]) { I++; e += Math.abs(lib.lab[q * 3] - L[j * 3]) + Math.abs(lib.lab[q * 3 + 1] - L[j * 3 + 1]) + Math.abs(lib.lab[q * 3 + 2] - L[j * 3 + 2]); }
        }
        top = Math.max(top, (1.5 * I) / U - (I ? e / I : 100) * 0.015);
      }
      v[i] = top - Math.abs(Math.log(lib.aspect[i]) - la) * 0.7;
    }
    return v;
  }

  gain(s, p, cur) {
    const next = cur.slice(); this.paint(p, next, s);
    const d = (c, i) => Math.hypot(c[i] - s.lab[i], c[i + 1] - s.lab[i + 1], c[i + 2] - s.lab[i + 2]);
    let e = 0, n = 0;
    for (let y = 0; y < s.gh; y++) for (let x = 0; x < s.gw; x++) {
      const i = (y * G + x) * 3;
      if (next[i] !== cur[i] || next[i + 1] !== cur[i + 1] || next[i + 2] !== cur[i + 2]) { e += d(cur, i) - d(next, i); n++; }
    }
    return n ? e / n : 0;
  }

  // 画面の端で、どれだけ切れているか(端に触れている長さの割合)と、領域の長い方向
  edges(s, r) {
    if (r.edge) return r.edge;
    const at = [], n = { l: 0, r: 0, t: 0, b: 0 }, st = Math.max(1, Math.floor(Math.max(r.x1 - r.x0, r.y1 - r.y0) / 40));
    for (let y = r.y0; y <= r.y1; y += st) for (let x = r.x0; x <= r.x1; x += st) if (bit(r.bits, y * G + x)) at.push([x, y]);
    const near = (x, y) => bit(r.bits, y * G + x);
    for (let y = r.y0; y <= r.y1; y++) { if (r.x0 < 3 && (near(1, y) || near(2, y))) n.l++; if (r.x1 > s.gw - 4 && (near(s.gw - 2, y) || near(s.gw - 3, y))) n.r++; }
    for (let x = r.x0; x <= r.x1; x++) { if (r.y0 < 3 && (near(x, 1) || near(x, 2))) n.t++; if (r.y1 > s.gh - 4 && (near(x, s.gh - 2) || near(x, s.gh - 3))) n.b++; }
    const w = r.x1 - r.x0 + 1, h = r.y1 - r.y0 + 1, [a, long] = axis(at);
    return (r.edge = { l: n.l / h, r: n.r / h, t: n.t / w, b: n.b / w, axis: a, long });
  }

  // 輪郭がいちばん重なる位置・大きさ・傾き・向きを探す
  fit(s, r, i, cut, wide = 1) {
    const lib = this.lib, bw = r.x1 - r.x0 + 1, bh = r.y1 - r.y0 + 1, asp = (lib.aspect[i] / (cut ? cut[1] - cut[0] : 1)) * wide, v0 = cut ? cut[0] : 0, vh = cut ? cut[1] - cut[0] : 1;
    const cx = r.x0 + bw / 2, cy = r.y0 + bh / 2;
    const hc = Math.min(bh, bw / asp), hv = Math.max(bh, bw / asp);
    const cutB = r.y1 > s.gh - 3, cutT = r.y0 < 2, cutL = r.x0 < 2, cutR = r.x1 > s.gw - 3, tilt = r.strict ? 0 : r.cls === undefined ? 1 : r.cls < 14 || (r.cls > 55 && r.cls < 63) || r.cls === 68 || r.cls === 72 ? 0 : 0.5;
    const e = this.edges(s, r), free = ((r.cls === undefined && !r.strict) || (LOOSE.has(r.cls) && (!r.strict || r.area < s.gw * s.gh * 0.03))) && !(lib.flag[i] & (FLAG.letter | FLAG.human | FLAG.group));
    // 顔が左右のどちらを向いているか分かっていれば、逆を向く置き方は減点する
    const way = r.dir && lib.note ? r.dir * Math.max(-1, Math.min(1, lib.note[i] / 35)) : 0, facing = way ? way * 0.22 : r.look && Math.abs(lib.look[i]) > 0.03 ? r.look * Math.sign(lib.look[i]) * 0.12 : 0;
    // 左右を裏返すのは、向きのある生き物と乗り物だけ。看板などの文字が裏返るのを防ぐ
    let flips = lib.flag[i] & FLAG.letter || (r.strict && !(r.cls >= 0 && r.cls < 24) && !ALIVE.test(r.say?.names.join() ?? '')) ? [0] : [0, 1];
    // 写真の向きと素材の向きが両方分かっていれば、裏返すかどうかはそれで決まる(家具なども同じ)
    const to = lib.eye && r.say ? aim(r.say.facing) : null, own = lib.eye?.face[i]; if (to && own && to[0] && own[0] && !(lib.flag[i] & FLAG.letter)) flips = [to[0] === own[0] ? 0 : 1];
    let best = null;
    const test = (x, y, h, rot, flip, turned = best?.turned, loss = 0) => {
      const w = h * asp, c = Math.cos(rot), sn = Math.sin(rot), o = i * T * T;
      let op = 0, inn = 0, err = 0;
      for (let v = 0; v < T; v++) for (let u = 0; u < T; u++) {
        const j = o + (cut ? Math.min(T - 1, Math.floor((v0 + ((v + 0.5) / T) * vh) * T)) : v) * T + (flip ? T - 1 - u : u);
        if (!lib.op[j]) continue;
        op++;
        const dx = ((u + 0.5) / T - 0.5) * w, dy = ((v + 0.5) / T - 0.5) * h;
        const gx = Math.floor(x + dx * c - dy * sn), gy = Math.floor(y + dx * sn + dy * c);
        if (gx < 0 || gy < 0 || gx >= s.gw || gy >= s.gh) { if ((gy >= s.gh && cutB) || (gy < 0 && cutT) || (gx < 0 && cutL) || (gx >= s.gw && cutR)) op -= 0.4 + 0.45 * (gy >= s.gh ? e.b : gy < 0 ? e.t : gx < 0 ? e.l : e.r); continue; }
        const g = gy * G + gx; if (!bit(r.bits, g)) continue;
        inn++;
        err += Math.hypot(lib.lab[j * 3] - s.lab[g * 3], lib.lab[j * 3 + 1] - s.lab[g * 3 + 1], lib.lab[j * 3 + 2] - s.lab[g * 3 + 2]);
      }
      // 物の絵は、写真の幅から大きくはみ出させない(テーブルが後ろのソファを隠してしまうのを防ぐ)
      if (r.strict && r.cls !== 0) loss += ((cutL ? 0 : Math.max(0, r.x0 - x + w / 2)) + (cutR ? 0 : Math.max(0, x + w / 2 - r.x1 - 1))) / bw * 0.7 + (cutT ? 0 : Math.max(0, r.y0 - y + h / 2) / bh * 0.7);
      const cell = (w * h) / (T * T), I = inn * cell, iou = I / (op * cell + r.area - I + 1e-6) - loss - (r.strict && cutB && !cutT ? Math.max(0, r.y0 - (y - h / 2)) / bh * 0.6 : 0);
      err = inn ? err / inn : 100;
      const v = iou - err * 0.004 - (turned ? 0.06 : Math.abs(rot) * 0.1) + (flip ? -facing : facing);
      if (!best || v > best.v) best = { cut, v, iou: Math.min(1, iou), err, x, y, w, h, rot, flip, turned, way: flip ? -way : way };
    };
    // 顔が写っていて下が切れている人は、頭の大きさを写真に合わせる。口が画面の外に出ず、体が画面の下まで届く大きさを探す
    const hd = r.chin && !cut && cutB ? lib.head(i) : null, top = hd ? lib.crown(i) : 0, tall = hd ? hd[1] - top : 0;
    if (hd && tall > 0.12 && r.chin[1] - r.y0 > r.chin[2] * 0.5) {
      const H = (r.chin[1] - r.y0) / tall, mid = (hd[2] + hd[3]) / 2 - 0.5;
      for (const flip of flips) for (const k of [1, 1.15, 1.32, 1.52, 1.75, 2]) for (const j of [-0.06, 0, 0.06]) {
        const h = H * k, w = h * asp, y = r.y0 + (0.5 - top) * h, chin = r.y0 + tall * h;
        test(r.chin[0] - (flip ? -mid : mid) * w + j * w, y, h, 0, flip, false, Math.log(k) * 0.3 + Math.max(0, s.gh - y - h / 2) / bh * 1.5 + Math.max(0, chin / s.gh - 0.85) * 6);
      }
      return best;
    }
    for (const flip of flips) {
      for (const rot of tilt ? [0, -0.3 * tilt, 0.3 * tilt] : [0]) for (const k of [0, 0.35, 0.8]) test(cx, cy, hc + (hv - hc) * k, rot, flip, false);
      // 画面の下で切れている人などは、全身の絵を頭の位置に合わせ、下をはみ出させる
      // 上や左右で切れている物も同じ。写っている側の端を合わせ、残りを画面の外に出す
      for (const m of [1.25, 1.6, 2.1]) {
        const W = bw * m, H = bh * m;
        if (e.l > 0.35) test(r.x1 + 1 - W / 2, cy, Math.max(W / asp, bh), 0, flip, false);
        if (e.r > 0.35) test(r.x0 + W / 2, cy, Math.max(W / asp, bh), 0, flip, false);
        if (e.t > 0.35) test(cx, r.y1 + 1 - H / 2, H, 0, flip, false);
        if (e.b > 0.35) test(cx, r.y0 + H / 2, H, 0, flip, false);
      }
      // 細長い物どうしは、長い方向をそろえて回す
      if (free && e.long > 1.7 && lib.long[i] > 1.7) {
        const h = Math.sqrt(r.area / Math.max(0.1, lib.fill[i]) / asp); let a = e.axis - (flip ? -lib.axis[i] : lib.axis[i]); a -= Math.PI * Math.round(a / Math.PI);
        if (Math.abs(a) > 0.3) for (const q of [a, a - Math.sign(a) * Math.PI]) for (const m of [1, 1.2]) test(cx, cy, h * m, q, flip, true);
      }
      if (cutB) for (const h of [bw / asp, (bw / asp) * 1.3, bh * 1.4, bh * 2]) test(cx, r.y0 + h / 2, h, 0, flip, false);
    }
    for (let d = Math.max(bw, bh) * 0.12; d > 1.2; d *= 0.5) {
      const b = best;
      for (const [dx, dy] of [[d, 0], [-d, 0], [0, d], [0, -d]]) test(b.x + dx, b.y + dy, b.h, b.rot, b.flip, b.turned);
      for (const m of [0.9, 1.1]) test(best.x, best.y, best.h * m, best.rot, best.flip);
      if (tilt) for (const a of [-0.14, 0.14]) test(best.x, best.y, best.h, best.rot + a, best.flip);
    }
    return best;
  }

  paint(p, cur, s) {
    const lib = this.lib, c = Math.cos(p.rot), sn = Math.sin(p.rot), R = Math.hypot(p.w, p.h) / 2, o = p.i * T * T;
    for (let y = Math.max(0, Math.floor(p.y - R)); y < Math.min(s.gh, p.y + R); y++)
      for (let x = Math.max(0, Math.floor(p.x - R)); x < Math.min(s.gw, p.x + R); x++) {
        const dx = x + 0.5 - p.x, dy = y + 0.5 - p.y;
        let u = Math.floor(((dx * c + dy * sn) / p.w + 0.5) * T); const v = Math.floor(((-dx * sn + dy * c) / p.h + 0.5) * T);
        if (u < 0 || v < 0 || u >= T || v >= T || (p.clip && !bit(p.clip, y * G + x))) continue;
        if (p.flip) u = T - 1 - u;
        const j = o + (p.cut ? Math.min(T - 1, Math.floor((p.cut[0] + ((v + 0.5) / T) * (p.cut[1] - p.cut[0])) * T)) : v) * T + u; if (!lib.op[j]) continue;
        const g = (y * G + x) * 3; cur[g] = lib.lab[j * 3]; cur[g + 1] = lib.lab[j * 3 + 1]; cur[g + 2] = lib.lab[j * 3 + 2];
      }
  }

  // 物ではない面(壁、床、空)を埋める。平らな面は大きな1枚で、込み入った所だけ小さくする。
  // 一様に細かく敷くとモザイク画になり、「物が別の物になる」感じが消えてしまう
  ground(s, coarse, fine, shift, used) {
    const lib = this.lib, max = Math.min(s.gw, s.gh) / coarse, min = Math.min(s.gw, s.gh) / fine, cells = [];
    const split = (x, y, w, h) => {
      let n = 0; const m = [0, 0, 0], v = [0, 0, 0];
      for (let b = Math.max(0, y | 0); b < Math.min(s.gh, y + h); b += 2) for (let a = Math.max(0, x | 0); a < Math.min(s.gw, x + w); a += 2) {
        const g = (b * G + a) * 3; n++; for (let c = 0; c < 3; c++) { m[c] += s.lab[g + c]; v[c] += s.lab[g + c] ** 2; }
      }
      if (!n) return;
      let sd = 0; for (let c = 0; c < 3; c++) { m[c] /= n; sd += Math.max(0, v[c] / n - m[c] ** 2); }
      if (Math.sqrt(sd) > 15 && Math.min(w, h) / 2 >= min) { for (const [i, j] of [[0, 0], [1, 0], [0, 1], [1, 1]]) split(x + (i * w) / 2, y + (j * h) / 2, w / 2, h / 2); return; }
      cells.push({ x: x + w / 2, y: y + h / 2, w, h, m });
    };
    const nx = Math.max(1, Math.round(s.gw / max)), ny = Math.max(1, Math.round(s.gh / max));
    for (let j = -shift; j < ny; j++) for (let i = -shift; i < nx; i++) split((i * s.gw) / nx, (j * s.gh) / ny, s.gw / nx, s.gh / ny);
    cells.sort((a, b) => b.w * b.h - a.w * a.h);
    const out = [];
    for (const c of cells) {
      const v = new Float32Array(lib.n);
      for (let i = 0; i < lib.n; i++)
        v[i] = -Math.hypot(lib.mean[i * 3] - c.m[0], lib.mean[i * 3 + 1] - c.m[1], lib.mean[i * 3 + 2] - c.m[2]) + lib.fill[i] * 24 - Math.abs(Math.log((lib.aspect[i] * c.h) / c.w)) * 8 - used[i] * 9;
      let win = null;
      for (const i of topk(v, 60)) for (const flip of [0, 1]) for (const rot of [0, -0.25, 0.25]) {
        const h = Math.max(c.h, c.w / lib.aspect[i]) * 1.3, p = { i, x: c.x, y: c.y, w: h * lib.aspect[i], h, rot, flip };
        // 面からのズレと、絵の中の込み入り具合をまとめて見る
        let e = 0, n = 0; const co = Math.cos(rot), sn = Math.sin(rot);
        for (let b = 0; b < T; b++) for (let a = 0; a < T; a++) {
          const j = i * T * T + b * T + (flip ? T - 1 - a : a), dx = ((a + 0.5) / T - 0.5) * p.w, dy = ((b + 0.5) / T - 0.5) * p.h;
          const gx = (p.x + dx * co - dy * sn) | 0, gy = (p.y + dx * sn + dy * co) | 0;
          if (gx < 0 || gy < 0 || gx >= s.gw || gy >= s.gh) continue;
          n++; const g = (gy * G + gx) * 3;
          e += lib.op[j] ? Math.hypot(lib.lab[j * 3] - s.lab[g], lib.lab[j * 3 + 1] - s.lab[g + 1], lib.lab[j * 3 + 2] - s.lab[g + 2]) : 38;
        }
        const score = e / n + used[i] * 9;
        if (!win || score < win.score) win = { ...p, score };
      }
      used[win.i]++; out.push(win);
    }
    return out;
  }
}

// 値のある物の番号だけを集める
function hits(v) { const r = []; for (let i = 0; i < v.length; i++) if (v[i] > 0.05) r.push(i); return r; }

function dim(d) { let l = 0; for (let i = 0; i < d.length; i += 4) l += d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; return (l / d.length) * 4; }

function topk(v, k) {
  k = Math.min(k, v.length);
  const s = Float32Array.from(v).sort(), t = s[s.length - k], r = [];
  for (let i = 0; i < v.length && r.length < k; i++) if (v[i] >= t) r.push(i);
  return r;
}
