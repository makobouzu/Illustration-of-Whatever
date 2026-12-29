// 素材の下ごしらえ。余白を切り、アプリが読む形にまとめる。
// 使い方: node scripts/index-materials.mjs [素材フォルダ] [出力先]  省略するといらすとや用
//
// 出力:
//   meta.json      枚数、パックの一覧
//   rec.bin        1件32バイト(u32×8): [幅|高さ<<16] [パック内の位置] [長さ|パック番号<<20]
//                  [印 | 種類1<<8 | 種類2<<16 | 点1<<24 | 点2<<28] [ことば(10bit)と強さ(6bit)×8]
//   emb.bin        特徴 int8×128、 proj.bin  512→128次元に縮める行列
//   thumb.bin      12×12の縮図 (RGB555+不透明)
//   pack-NN.bin    WebP画像をつなげたもの。必要な1枚だけを範囲指定で読む
//   tag.bin        札 u32×2(姿勢・向き・動作・気分・年代・服)。一覧は public/engine/tags.js
//   names.json     素材名(確認用。アプリは読まない)
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, rmSync } from 'node:fs';
import sharp from 'sharp';
import { D, R, T, REC, FLAG, clipInput, conceptScores, topConcepts, resizeRGBA, busyness } from '../public/engine/core.js';
import { spawnSync } from 'node:child_process';
import { CLASSES, PERSON, GROUP, BACK, PLAIN, LETTER } from '../public/engine/classes.js';
import { LIST, GROUPS } from '../public/engine/tags.js';
import { WORDS } from '../public/engine/words.js';
import { clipRunner, conceptEmb } from './models.mjs';

const SIZE = 288, PACK = 12e6;
const [src = 'materials/irasutoya', dst = 'public/irasutoya'] = process.argv.slice(2);
if (!existsSync(`${src}/titles.json`)) { console.error(`${src} に titles.json がありません。先に collect を実行してください`); process.exit(1); }
mkdirSync(dst, { recursive: true });
for (const f of readdirSync(dst)) if (/^(pack-|img$|meta|emb|thumb|rec|proj|tag|note|ids|ledger|names)/.test(f)) rmSync(`${dst}/${f}`, { recursive: true });
const titles = Object.entries(JSON.parse(readFileSync(`${src}/titles.json`))), clip = await clipRunner(), con = conceptEmb();
const recs = [], ids = [], names = [], embs = [], thumbs = [], packs = [], t0 = Date.now();
let pack = [], size = 0, batch = [], info = [];
const closePack = () => { if (size) { writeFileSync(`${dst}/pack-${String(packs.length).padStart(2, '0')}.bin`, Buffer.concat(pack)); packs.push(size); pack = []; size = 0; } };
const res = CLASSES.map(([, w]) => (w ? new RegExp(w) : null));

function tags(ja, en) {
  let f = 0; const t = ja ?? '';
  if (PLAIN.test(t)) f |= FLAG.plain; if (GROUP.test(t)) f |= FLAG.group; if (PERSON.test(t)) f |= FLAG.human;
  if (BACK.test(t)) f |= FLAG.back; if (LETTER.test(t)) f |= FLAG.letter; if (/人|遭難/.test(t)) f |= FLAG.solo;
  const hit = [];
  res.forEach((r, k) => {
    // 「椅子のイラスト」のように、その物だけを描いた素材を優先する
    if (r?.test(t)) hit.push([k, /人|女性|男性|子供|男の子|女の子|キャラクター/.test(t) ? 3 : t.length < 14 ? 8 : 6]);
    else if (en && en.split(/[ :,]+/).includes(CLASSES[k][0])) hit.push([k, 7]);
  });
  hit.sort((a, b) => b[1] - a[1]);
  const [a, b] = [hit[0] ?? [255, 0], hit[1] ?? [255, 0]];
  return (f | (a[0] << 8) | (b[0] << 16) | (a[1] << 24) | (b[1] << 28)) >>> 0;
}
async function flush() {
  if (!batch.length) return;
  const e = await clip(clipInput(batch), batch.length);
  info.forEach((it, k) => {
    if (size + it.img.length > PACK) closePack();
    recs.push([it.w | (it.h << 16), size, it.img.length | (packs.length << 20), (tags(it.ja, it.en) | (it.busy << 6)) >>> 0]);
    pack.push(it.img); size += it.img.length; names.push(it.ja ?? it.en); ids.push(it.id); thumbs.push(it.thumb); embs.push(Float32Array.from(e.subarray(k * D, (k + 1) * D)));
  });
  batch = []; info = [];
  if (recs.length % 160 < 16) process.stdout.write(`\r${recs.length} / ${titles.length} 枚  残り約 ${Math.ceil((((Date.now() - t0) / recs.length) * (titles.length - recs.length)) / 60000)} 分   `);
}
for (const [id, t] of titles) {
  try {
    let im = sharp(`${src}/${id}.png`).ensureAlpha();
    try { im = sharp(await im.trim({ background: '#00000000', threshold: 8 }).png({ compressionLevel: 1 }).toBuffer()); } catch {}
    const { data, info: f } = await im.ensureAlpha().resize(SIZE, SIZE, { fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
    if (f.width < 16 || f.height < 16) continue;
    cutPaper(data, f.width, f.height);
    const raw = { raw: { width: f.width, height: f.height, channels: 4 } };
    const s = 224, k = (s * 0.9) / Math.max(f.width, f.height), w = Math.max(1, Math.round(f.width * k)), h = Math.max(1, Math.round(f.height * k));
    const [img, small] = await Promise.all([sharp(data, raw).webp({ quality: 74, alphaQuality: 80 }).toBuffer(), sharp(data, raw).resize(w, h, { fit: 'fill' }).raw().toBuffer()]);
    const sq = new Uint8ClampedArray(s * s * 4), ox = (s - w) >> 1, oy = (s - h) >> 1;
    for (let y = 0; y < h; y++) sq.set(small.subarray(y * w * 4, (y + 1) * w * 4), ((y + oy) * s + ox) * 4);
    const th = resizeRGBA(data, f.width, f.height, T, T), v = new Uint16Array(T * T);
    for (let i = 0; i < T * T; i++) if (th[i * 4 + 3] > 110) v[i] = ((th[i * 4] >> 3) << 11) | ((th[i * 4 + 1] >> 3) << 6) | ((th[i * 4 + 2] >> 3) << 1) | 1;
    batch.push(sq); info.push({ id, busy: busyness(data, f.width, f.height), img, w: f.width, h: f.height, ja: t.ja, en: t.en, thumb: v });
    if (batch.length === 16) await flush();
  } catch (e) { console.warn(`\n${id} を飛ばしました: ${e.message}`); }
}
await flush(); closePack();
const n = recs.length;
if (!n) { console.error('使える素材がありませんでした'); process.exit(1); }

const mean = new Float32Array(D); for (const e of embs) for (let k = 0; k < D; k++) mean[k] += e[k] / n;
const bias = con.names.map((_, c) => { let d = 0; for (let k = 0; k < D; k++) d += mean[k] * con.emb[c * D + k]; return d; });
const rec = new Uint32Array(n * REC), eb = new Int8Array(n * R), tb = new Uint16Array(n * T * T);
embs.forEach((e, i) => {
  rec.set(recs[i], i * REC);
  const c = named(names[i], recs[i][3], topConcepts(conceptScores(e, con.emb, con.names.length, bias), 8), con.names).map(([j, v]) => j | (Math.round(Math.sqrt(v) * 63) << 10));
  for (let j = 0; j < 4; j++) rec[i * REC + 4 + j] = (c[j * 2] | (c[j * 2 + 1] << 16)) >>> 0;
  let z = 0; for (let k = 0; k < D; k++) { e[k] -= mean[k]; z += e[k] * e[k]; } z = Math.sqrt(z) || 1; for (let k = 0; k < D; k++) e[k] /= z;
  tb.set(thumbs[i], i * T * T);
});
writeFileSync(`${dst}/tag.bin`, Buffer.from(label(names, embs, recs.map((r) => r[3])).buffer));
const proj = principal(embs);
embs.forEach((e, i) => {
  const v = new Float32Array(R); let z = 0;
  for (let r = 0; r < R; r++) { let d = 0; for (let k = 0; k < D; k++) d += e[k] * proj[r * D + k]; v[r] = d; z += d * d; }
  z = Math.sqrt(z) || 1; for (let r = 0; r < R; r++) eb[i * R + r] = Math.max(-127, Math.min(127, Math.round((v[r] / z / 0.45) * 127)));
});
const put = (f, a) => writeFileSync(`${dst}/${f}`, Buffer.from(a.buffer, a.byteOffset, a.byteLength));
put('rec.bin', rec); put('emb.bin', eb); put('thumb.bin', tb); put('proj.bin', proj);
writeFileSync(`${dst}/names.json`, JSON.stringify(names)); writeFileSync(`${dst}/ids.json`, JSON.stringify(ids)); writeFileSync(`${dst}/meta.json`, JSON.stringify({ v: 2, n, packs, built: Date.now() }));
console.log(`\r${n} 枚を ${dst} にまとめました(画像 ${Math.round(packs.reduce((a, b) => a + b, 0) / 1e6)}MB、${packs.length} 個)          `);
spawnSync(process.execPath, ['scripts/refine.mjs', dst], { stdio: 'inherit' }); // 分類の点検と向き調べ

// 素材名に物の名前があれば、AIの判断より優先する。人や集団の絵は、持ち物の名前に引っぱられるので除く
function named(name, flag, top, vocab) {
  if (flag & (FLAG.human | FLAG.group)) return top;
  const hit = Object.keys(WORDS).filter((w) => WORDS[w].test(name)).map((w) => vocab.indexOf(w)).filter((j) => j >= 0).slice(0, 3);
  if (!hit.length) return top;
  const v = 0.9 / hit.length, rest = top.filter(([j]) => !hit.includes(j)).map(([j, x]) => [j, x * 0.25]);
  return [...hit.map((j) => [j, v]), ...rest].slice(0, 8);
}
// 札付け。素材名から読み取れるものは確実、名前にないものはAIが絵を見て補う(人と動物だけ)
function label(names, embs, flags) {
  const b = readFileSync('public/engine/tags.bin'), te = Float32Array.from(new Int8Array(b.buffer, b.byteOffset, b.length), (v) => v / 400), n = names.length, K = LIST.length, out = new Uint32Array(n * 2);
  const who = [...names.keys()].filter((i) => flags[i] & FLAG.human), dot = new Float32Array(n * K), m = new Float32Array(K), sd = new Float32Array(K);
  for (const i of who) for (let k = 0; k < K; k++) { let d = 0; for (let j = 0; j < D; j++) d += embs[i][j] * te[k * D + j]; dot[i * K + k] = d; m[k] += d / who.length; }
  for (const i of who) for (let k = 0; k < K; k++) sd[k] += (dot[i * K + k] - m[k]) ** 2 / who.length;
  const set = (i, k) => { out[i * 2 + (k >>> 5)] |= 1 << (k & 31); };
  for (let i = 0; i < n; i++) for (const g of GROUPS) {
    const at = LIST.map((t, k) => (t.g === g ? k : -1)).filter((k) => k >= 0), hit = at.filter((k) => LIST[k].re?.test(names[i]));
    if (hit.length) { hit.forEach((k) => set(i, k)); continue; }
    if (!(flags[i] & FLAG.human) || g === 'mood' || g === 'part') continue;
    const z = at.map((k) => [(dot[i * K + k] - m[k]) / Math.sqrt(sd[k] || 1), k]).sort((a, b) => b[0] - a[0]);
    if (z[0][0] > 1.1 && z[0][0] - (z[1]?.[0] ?? 0) > 0.35) set(i, z[0][1]);
  }
  return out;
}
// 主成分を直交反復で求める(512次元のうち、差がよく出る128方向)
function principal(rows) {
  const C = new Float64Array(D * D), step = Math.max(1, Math.floor(rows.length / 6000));
  for (let i = 0; i < rows.length; i += step) { const e = rows[i]; for (let a = 0; a < D; a++) { const x = e[a]; for (let b = a; b < D; b++) C[a * D + b] += x * e[b]; } }
  for (let a = 0; a < D; a++) for (let b = 0; b < a; b++) C[a * D + b] = C[b * D + a];
  let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647 - 0.5);
  let Q = Float64Array.from({ length: R * D }, rnd);
  for (let it = 0; it < 24; it++) {
    const Z = new Float64Array(R * D);
    for (let r = 0; r < R; r++) for (let a = 0; a < D; a++) { const x = Q[r * D + a]; for (let b = 0; b < D; b++) Z[r * D + b] += x * C[a * D + b]; }
    for (let r = 0; r < R; r++) {
      for (let p = 0; p < r; p++) { let d = 0; for (let k = 0; k < D; k++) d += Z[r * D + k] * Z[p * D + k]; for (let k = 0; k < D; k++) Z[r * D + k] -= d * Z[p * D + k]; }
      let z = 0; for (let k = 0; k < D; k++) z += Z[r * D + k] ** 2; z = Math.sqrt(z) || 1; for (let k = 0; k < D; k++) Z[r * D + k] /= z;
    }
    Q = Z;
  }
  return Float32Array.from(Q);
}
// 白い不透明の下地を持つ素材は、縁からつながる白だけを抜く
function cutPaper(d, w, h) {
  const white = (i) => d[i * 4 + 3] > 250 && d[i * 4] > 250 && d[i * 4 + 1] > 250 && d[i * 4 + 2] > 250;
  if (![0, w - 1, (h - 1) * w, h * w - 1].every(white)) return;
  const st = [], seen = new Uint8Array(w * h), push = (i) => { if (!seen[i] && white(i)) { seen[i] = 1; st.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (st.length) { const i = st.pop(), x = i % w; d[i * 4 + 3] = 0; if (x) push(i - 1); if (x < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < w * (h - 1)) push(i + w); }
}
