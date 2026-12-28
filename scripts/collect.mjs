// いらすとやの公開フィードから、素材と素材名を集める。
// 使い方: node scripts/collect.mjs [枚数]   例) 300 / 3000 / all
// 相手のサーバーに負担をかけないよう、1枚ずつ間隔をあけて取得する。途中で止めても続きから再開できる。
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs';
import sharp from 'sharp';

const FEED = 'https://www.irasutoya.com/feeds/posts/default?alt=json';
const DIR = 'materials/irasutoya', LIST = `${DIR}/titles.json`, PAGE = 25;
const arg = process.argv[2] ?? '600';
const want = arg === 'all' ? Infinity : Number(arg);
if (!(want > 0)) { console.error('枚数は数字か all で指定してください'); process.exit(1); }
mkdirSync(DIR, { recursive: true });
const list = existsSync(LIST) ? JSON.parse(readFileSync(LIST)) : {};
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
const okHost = (u) => u.protocol === 'https:' && (/(^|\.)googleusercontent\.com$/.test(u.hostname) || /(^|\.)bp\.blogspot\.com$/.test(u.hostname));

async function get(url) {
  for (let k = 0; k < 4; k++) {
    try {
      const r = await fetch(url, { signal: AbortSignal.timeout(30000) });
      if (r.ok) return r;
      if (r.status === 404) return null;
    } catch {}
    await wait(2000 * 2 ** k);
  }
  return null;
}
const page = async (start) => { const r = await get(`${FEED}&start-index=${start}&max-results=${PAGE}`); return r ? (await r.json()).feed : null; };

const first = await page(1);
if (!first) { console.error('いらすとやのフィードを読み込めませんでした。通信を確認してください'); process.exit(1); }
const total = Number(first.openSearch$totalResults.$t);
// 新しいものに偏らないよう、全体から均等にページを選ぶ
const pages = Math.min(Math.ceil(total / PAGE), Math.ceil(want / PAGE));
console.log(`全 ${total} 件のうち、約 ${Math.min(total, pages * PAGE)} 件を集めます`);

for (let p = 0; p < pages && Object.keys(list).length < want; p++) {
  const start = 1 + Math.floor((p * total) / pages);
  const feed = p === 0 ? first : await page(start);
  for (const e of feed?.entry ?? []) {
    if (Object.keys(list).length >= want) break;
    const id = e.id.$t.split('post-').pop().replace(/\D/g, '');
    const src = e.media$thumbnail?.url;
    if (!id || !src || list[id]) continue;
    const url = new URL(src.replace(/\/s72[^/]*\//, '/s400/').replace(/=s72[^/]*$/, '=s400'), 'https://www.irasutoya.com');
    if (!okHost(url) || /\/thumbnail_/.test(url.pathname)) continue;
    const r = await get(url);
    await wait(250);
    if (!r) continue;
    try { await sharp(Buffer.from(await r.arrayBuffer())).png().toFile(`${DIR}/${id}.png`); } catch { continue; }
    list[id] = { ja: e.title.$t.trim() };
    if (Object.keys(list).length % 20 === 0) { writeFileSync(LIST, JSON.stringify(list, null, 1)); process.stdout.write(`\r${Object.keys(list).length} 枚`); }
  }
  await wait(500);
}
writeFileSync(LIST, JSON.stringify(list, null, 1));
console.log(`\r${Object.keys(list).length} 枚を ${DIR} に保存しました`);
