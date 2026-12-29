// 素材集の仕上げ。題名だけで決めた分類を絵で確かめ、向きと文字の有無を調べて書き足す。
// 使い方: node scripts/refine.mjs [素材集の場所]   作り直さずに何度でもかけ直せる
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import sharp from 'sharp';
import { clipInput, FLAG, D, R, REC } from '../public/engine/core.js';
import { CLASSES, LETTER, PLAIN } from '../public/engine/classes.js';
import { WORDS } from '../public/engine/words.js';
import { clipRunner, conceptEmb } from './models.mjs';

const dir = (process.argv[2] ?? 'public/irasutoya').replace(/\/$/, '');
const read = (f) => { const b = readFileSync(f); return b.buffer.slice(b.byteOffset, b.byteOffset + b.length); };
const F = (f) => Float32Array.from(new Int8Array(read(f)), (v) => v / 400);
const names = JSON.parse(readFileSync(`${dir}/names.json`)), rec = new Uint32Array(read(`${dir}/rec.bin`)), emb = new Int8Array(read(`${dir}/emb.bin`)), proj = new Float32Array(read(`${dir}/proj.bin`));
const n = names.length, cls = F('public/engine/classes.bin'), con = conceptEmb(), front = F('public/engine/front.bin'), nc = con.names.length;
// 台帳: 人の目で確かめた結果。機械の判断より優先する
const ledger = existsSync('library/ledger.json') ? JSON.parse(readFileSync('library/ledger.json')) : {};
let ids = existsSync(`${dir}/ids.json`) ? JSON.parse(readFileSync(`${dir}/ids.json`)) : null;
if (!ids && dir.endsWith('irasutoya')) { const t = JSON.parse(readFileSync('materials/irasutoya/titles.json')), k = Object.keys(t); if (k.length === n && k.every((x, i) => (t[x].ja ?? t[x].en) === names[i])) { ids = k; writeFileSync(`${dir}/ids.json`, JSON.stringify(k)); } }
const inside = (key) => { const s = new Set(ledger[key] ?? []); return (i) => !!ids && s.has(ids[i]); };
const letters = inside('letters'), skip = inside('skip'), scene = inside('scene');

// 1. 言葉と絵の近さを、素材全体の中での偏差値のような値(z)にする
function scores(words, m) {
  const c = new Float32Array(D), P = new Float32Array(m * R), Z = new Float32Array(n * m);
  for (let w = 0; w < m; w++) for (let k = 0; k < D; k++) c[k] += words[w * D + k] / m;
  for (let w = 0; w < m; w++) { let z = 0; for (let r = 0; r < R; r++) { let d = 0; for (let k = 0; k < D; k++) d += (words[w * D + k] - c[k]) * proj[r * D + k]; P[w * R + r] = d; z += d * d; } z = Math.sqrt(z) || 1; for (let r = 0; r < R; r++) P[w * R + r] /= z; }
  for (let w = 0; w < m; w++) {
    let a = 0, b = 0;
    for (let i = 0; i < n; i++) { let d = 0; for (let r = 0; r < R; r++) d += emb[i * R + r] * P[w * R + r]; Z[i * m + w] = d; a += d; b += d * d; }
    a /= n; const s = Math.sqrt(b / n - a * a) || 1; for (let i = 0; i < n; i++) Z[i * m + w] = (Z[i * m + w] - a) / s;
  }
  return Z;
}
const ZK = scores(cls, 80), ZC = scores(con.emb, nc);

// 2. 種類の付け直し。題名にあっても絵が違えば外し、題名になくても絵がはっきりしていれば加える
const res = CLASSES.map(([, w]) => (w ? new RegExp(w) : null)), human = /人|女性|男性|子供|男の子|女の子|キャラクター/;
// 壊れた、汚れたなど、特別な状態の絵。普通の状態の絵があればそちらを使う
const odd = /割れ|壊れ|故障|汚れ|事故|爆発|炎上|泥棒|どろぼう|ゾンビ|幽霊|お化け|おばけ|骨折|検疫|干支|福袋|年賀|の顔|アイコン/;
let dropped = 0, added = 0;
const words = Object.keys(WORDS).map((w) => [con.names.indexOf(w), WORDS[w]]).filter(([j]) => j >= 0);
for (let i = 0; i < n; i++) {
  const t = names[i], hit = [], base = (human.test(t) || ZK[i * 80] > 0.95 ? 3 : t.length < 14 ? 8 : 6) * (odd.test(t) ? 0.6 : 1), plain = PLAIN.test(t);
  if (scene(i)) { rec[i * REC + 3] = ((rec[i * REC + 3] & 255) | 0xffff00) >>> 0; continue; } // 場面の絵は、1つの物の代わりにはしない
  let top = 0; for (let k = 1; k < 80; k++) if (ZK[i * 80 + k] > top) top = ZK[i * 80 + k];
  res.forEach((r, k) => {
    if (!r) return; const z = ZK[i * 80 + k];
    if (r.test(t)) { if (z < 1.7) { dropped++; return; } hit.push([k, Math.min(12, base * Math.min(1.35, 0.45 + (z - 1.7) / 3.6))]); }
    else if (!plain && z > 4 && z === top) { added++; hit.push([k, Math.min(9, base * 0.8 * Math.min(1.2, 0.5 + (z - 4) / 3))]); }
  });
  hit.sort((a, b) => b[1] - a[1]);
  const [a, b] = [hit[0] ?? [255, 0], hit[1] ?? [255, 0]]; let f = rec[i * REC + 3] & 255;
  f = letters(i) || LETTER.test(t) ? f | FLAG.letter : f & ~FLAG.letter;
  if (skip(i) || plain) f |= FLAG.plain;
  rec[i * REC + 3] = (f | (a[0] << 8) | (b[0] << 16) | (Math.round(a[1]) << 24) | (Math.round(b[1]) << 28)) >>> 0;
  // 物の名前も同じように、絵と食い違うものは使わない
  if (f & (FLAG.human | FLAG.group)) continue;
  const own = words.filter(([j, r]) => r.test(t) && ZC[i * nc + j] > 1.5).sort((x, y) => ZC[i * nc + y[0]] - ZC[i * nc + x[0]]).slice(0, 3).map(([j]) => j);
  const rest = [...Array(nc).keys()].filter((j) => !own.includes(j)).sort((x, y) => ZC[i * nc + y] - ZC[i * nc + x]).slice(0, 8), c = [];
  for (const j of own) c.push([j, 0.9 / own.length]);
  let s = 0; const e = rest.map((j) => Math.exp((ZC[i * nc + j] - ZC[i * nc + rest[0]]) * 1.1)); for (const x of e) s += x;
  rest.forEach((j, q) => c.push([j, (e[q] / s) * (own.length ? 0.22 : 0.9)]));
  for (let j = 0; j < 4; j++) { const [p, q] = [c[j * 2], c[j * 2 + 1]], g = ([w, v]) => w | (Math.round(Math.sqrt(v) * 63) << 10); rec[i * REC + 4 + j] = (g(p) | (g(q) << 16)) >>> 0; }
}
console.log(`分類: 絵と合わない ${dropped} 件を外し、題名にない ${added} 件を加えました`);

const note = new Int8Array(n);
// 3. 向き。左半分と右半分のどちらが前(頭、運転席など)らしいかを比べる。正の値は左向き
const has = (k) => { for (let r = 0; r < D; r++) if (front[k * D + r]) return true; return false; }, dirs = [...Array(80).keys()].filter(has);
const todo = []; for (let i = 0; i < n; i++) { const w = rec[i * REC + 3], k = (w >>> 8) & 255; if (k > 13 && dirs.includes(k) && ((w >>> 24) & 15) >= 2) todo.push([i, k]); }
const clip = await clipRunner(), pack = {}, side = Object.fromEntries(['left', 'right', 'none'].map((s) => [s, inside(`facing-${s}`)]));
const image = (i) => { const p = rec[i * REC + 2] >>> 20; pack[p] ??= readFileSync(`${dir}/pack-${String(p).padStart(2, '0')}.bin`); return pack[p].subarray(rec[i * REC + 1], rec[i * REC + 1] + (rec[i * REC + 2] & 1048575)); };
const half = async (i) => { const { data, info } = await sharp(image(i)).ensureAlpha().png().toBuffer({ resolveWithObject: true }), w = Math.max(1, info.width >> 1); return Promise.all([0, info.width - w].map((left) => sharp(data).extract({ left, top: 0, width: w, height: info.height }).resize(224, 224, { fit: 'contain', background: '#fff' }).ensureAlpha().raw().toBuffer())); };
for (let a = 0; a < todo.length; a += 8) {
  const g = todo.slice(a, a + 8), im = (await Promise.all(g.map(([i]) => half(i)))).flat(), e = await clip(clipInput(im), im.length);
  g.forEach(([i, k], q) => { let s = 0; for (let j = 0; j < D; j++) s += (e[q * 2 * D + j] - e[(q * 2 + 1) * D + j]) * front[k * D + j]; note[i] = Math.max(-100, Math.min(100, Math.round(s * 500))); });
  if (a % 80 === 0) process.stdout.write(`\r向き ${a} / ${todo.length}   `);
}
// 乗り物は大半が左向きに描かれている。機械の判断は当てにならないので、右向きと正面だけを台帳に書く
for (let i = 0; i < n; i++) { const k = (rec[i * REC + 3] >>> 8) & 255; if (k > 0 && k < 9) note[i] = 60; }
for (let i = 0; i < n; i++) if (side.left(i)) note[i] = 100; else if (side.right(i)) note[i] = -100; else if (side.none(i)) note[i] = 0;
writeFileSync(`${dir}/rec.bin`, Buffer.from(rec.buffer)); writeFileSync(`${dir}/note.bin`, Buffer.from(note.buffer));
const meta = JSON.parse(readFileSync(`${dir}/meta.json`)); writeFileSync(`${dir}/meta.json`, JSON.stringify({ ...meta, note: 1, built: Date.now() }));

// 4. 目で見て確かめるための一覧(表計算ソフトで開ける)
const word = (i) => { const w = rec[i * REC + 4] & 1023; return con.names[w]; }, q = (s) => `"${String(s).replace(/"/g, '""')}"`;
writeFileSync(`${dir}/ledger.csv`, '\ufeffid,題名,種類,種類の強さ,物の名前,向き,文字,人\n' + names.map((t, i) => { const w = rec[i * REC + 3], k = (w >>> 8) & 255, s = note[i]; return [ids?.[i] ?? i, t, k < 80 ? CLASSES[k][0] : '', (w >>> 24) & 15 || '', word(i), Math.abs(s) < 12 ? '' : s > 0 ? '左' : '右', w & 16 ? 1 : '', w & 4 ? 1 : ''].map(q).join(','); }).join('\n'));
console.log(`\r向き ${todo.length} 件を調べ、${dir} を仕上げました      `);
