// 素材の下ごしらえ。余白を切り、特徴・縮図・素材名を1組のファイルにまとめる。
// 使い方: node scripts/index-materials.mjs <素材フォルダ> <出力先>
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import sharp from 'sharp';
import { D, T, clipInput, conceptScores, topConcepts, resizeRGBA } from '../public/engine/core.js';
import { clipRunner, conceptEmb } from './models.mjs';

const [src, dst] = process.argv.slice(2);
if (!src || !dst || !existsSync(`${src}/titles.json`)) { console.error('素材フォルダに titles.json がありません。先に collect を実行してください'); process.exit(1); }
mkdirSync(`${dst}/img`, { recursive: true });
const titles = JSON.parse(readFileSync(`${src}/titles.json`)), clip = await clipRunner(), con = conceptEmb();
const items = [], embs = [], thumbs = [];
let batch = [], info = [];
async function flush() {
  if (!batch.length) return;
  const e = await clip(clipInput(batch), batch.length);
  info.forEach((it, k) => { items.push(it.item); thumbs.push(it.thumb); embs.push(Float32Array.from(e.subarray(k * D, (k + 1) * D))); });
  batch = []; info = [];
  process.stdout.write(`\r${items.length} 枚`);
}
for (const [id, t] of Object.entries(titles)) {
  try {
    let im = sharp(`${src}/${id}.png`).ensureAlpha();
    try { im = sharp(await im.trim({ background: '#00000000', threshold: 8 }).png().toBuffer()); } catch {}
    const { data, info: f } = await im.ensureAlpha().resize(320, 320, { fit: 'inside', withoutEnlargement: true }).raw().toBuffer({ resolveWithObject: true });
    if (f.width < 16 || f.height < 16) continue;
    // 白い不透明の下地を持つ素材は、縁からつながる白だけを抜く
    cutPaper(data, f.width, f.height);
    await sharp(data, { raw: { width: f.width, height: f.height, channels: 4 } }).webp({ quality: 82 }).toFile(`${dst}/img/${id}.webp`);
    const s = 224, k = (s * 0.9) / Math.max(f.width, f.height), w = Math.max(1, Math.round(f.width * k)), h = Math.max(1, Math.round(f.height * k));
    const small = await sharp(data, { raw: { width: f.width, height: f.height, channels: 4 } }).resize(w, h, { fit: 'fill' }).raw().toBuffer();
    const sq = new Uint8ClampedArray(s * s * 4), ox = (s - w) >> 1, oy = (s - h) >> 1;
    for (let y = 0; y < h; y++) sq.set(small.subarray(y * w * 4, (y + 1) * w * 4), ((y + oy) * s + ox) * 4);
    const th = resizeRGBA(data, f.width, f.height, T, T), v = new Uint16Array(T * T);
    for (let i = 0; i < T * T; i++) if (th[i * 4 + 3] > 110) v[i] = ((th[i * 4] >> 3) << 11) | ((th[i * 4 + 1] >> 3) << 6) | ((th[i * 4 + 2] >> 3) << 1) | 1;
    batch.push(sq); info.push({ item: { f: id, ja: t.ja, en: t.en, w: f.width, h: f.height }, thumb: v });
    if (batch.length === 16) await flush();
  } catch (e) { console.warn(`\n${id} を飛ばしました: ${e.message}`); }
}
await flush();
const n = items.length;
if (!n) { console.error('使える素材がありませんでした'); process.exit(1); }
const mean = new Float32Array(D); for (const e of embs) for (let k = 0; k < D; k++) mean[k] += e[k] / n;
const bias = con.names.map((_, c) => { let d = 0; for (let k = 0; k < D; k++) d += mean[k] * con.emb[c * D + k]; return d; });
const eb = new Int8Array(n * D), tb = new Uint16Array(n * T * T);
embs.forEach((e, i) => {
  items[i].c = topConcepts(conceptScores(e, con.emb, con.names.length, bias), 8).map(([j, v]) => [j, Math.round(v * 1000) / 1000]);
  let z = 0; for (let k = 0; k < D; k++) z += (e[k] - mean[k]) ** 2; z = Math.sqrt(z);
  for (let k = 0; k < D; k++) eb[i * D + k] = Math.max(-127, Math.min(127, Math.round(((e[k] - mean[k]) / z / 0.3) * 127)));
  tb.set(thumbs[i], i * T * T);
});
writeFileSync(`${dst}/emb.bin`, eb); writeFileSync(`${dst}/thumb.bin`, Buffer.from(tb.buffer));
writeFileSync(`${dst}/meta.json`, JSON.stringify({ items }));
console.log(`\r${n} 枚を ${dst} にまとめました`);

function cutPaper(d, w, h) {
  const white = (i) => d[i * 4 + 3] > 250 && d[i * 4] > 250 && d[i * 4 + 1] > 250 && d[i * 4 + 2] > 250;
  if (![0, w - 1, (h - 1) * w, h * w - 1].every(white)) return;
  const st = [], seen = new Uint8Array(w * h), push = (i) => { if (!seen[i] && white(i)) { seen[i] = 1; st.push(i); } };
  for (let x = 0; x < w; x++) { push(x); push((h - 1) * w + x); }
  for (let y = 0; y < h; y++) { push(y * w); push(y * w + w - 1); }
  while (st.length) { const i = st.pop(), x = i % w; d[i * 4 + 3] = 0; if (x) push(i - 1); if (x < w - 1) push(i + 1); if (i >= w) push(i - w); if (i < w * (h - 1)) push(i + w); }
}
