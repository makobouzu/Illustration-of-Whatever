// 一度だけの作業: 素材の絵をAIに見せて、向き・姿勢・見た目を記録する。合言葉がなければ動かない
import { createHash } from 'node:crypto';
import sharp from 'sharp';
export const runtime = 'nodejs';
export const maxDuration = 300;
export const dynamic = 'force-dynamic';
const HASH = '8ecf0d07fec90e25258cd1092d1b4fe442f3efcbe5cf92f7a1ffa94fb4c4832f';
const N = 30, ROW = 5, COL = 6, S = 168;
const FONT = ['111101101101111', '010110010010111', '111001111100111', '111001111001111', '101101111001001', '111100111001111', '111100111101111', '111001001001001', '111101111101111', '111101111001111'];
let base = null, rec = null, names = null;
const get = async (u, h = {}) => { for (let k = 0; ; k++) { const r = await fetch(u, { headers: h }); if (r.ok) return Buffer.from(await r.arrayBuffer()); if (k > 4) throw new Error('r2 ' + r.status); await new Promise((f) => setTimeout(f, 600 * 2 ** k)); } };
const label = (n) => { const s = String(n), w = s.length * 16 + 6; let o = `<rect width="${w}" height="28" fill="#fff"/><rect width="${w}" height="28" fill="none" stroke="#000"/>`; [...s].forEach((c, k) => [...FONT[c]].forEach((b, i) => { if (b === '1') o += `<rect x="${4 + k * 16 + (i % 3) * 4}" y="${4 + Math.floor(i / 3) * 4}" width="4" height="4"/>`; })); return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="28">${o}</svg>`); };
async function sheet(ids) {
  const span = {}; for (const i of ids) { const p = rec[i * 8 + 2] >>> 20, a = rec[i * 8 + 1], b = a + (rec[i * 8 + 2] & 1048575); const s = (span[p] ??= [a, b]); s[0] = Math.min(s[0], a); s[1] = Math.max(s[1], b); }
  const buf = {}; for (const p in span) buf[p] = await get(`${base}/pack-${String(p).padStart(2, '0')}.bin`, { Range: `bytes=${span[p][0]}-${span[p][1] - 1}` });
  const put = await Promise.all(ids.map(async (i, k) => { const p = rec[i * 8 + 2] >>> 20, a = rec[i * 8 + 1] - span[p][0], im = await sharp(buf[p].subarray(a, a + (rec[i * 8 + 2] & 1048575))).resize(S - 8, S - 8, { fit: 'inside' }).png().toBuffer({ resolveWithObject: true }); return { input: im.data, left: (k % COL) * S + ((S - im.info.width) >> 1), top: Math.floor(k / COL) * S + ((S - im.info.height) >> 1) }; }));
  const lines = []; for (let c = 1; c < COL; c++) lines.push(`<path d="M${c * S} 0V${S * ROW}"/>`); for (let r = 1; r < ROW; r++) lines.push(`<path d="M0 ${r * S}H${S * COL}"/>`);
  put.push({ input: Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${S * COL}" height="${S * ROW}" stroke="#aaa">${lines.join('')}</svg>`), left: 0, top: 0 });
  ids.forEach((_, k) => put.push({ input: label(k), left: (k % COL) * S + 2, top: Math.floor(k / COL) * S + 2 }));
  return sharp({ create: { width: S * COL, height: S * ROW, channels: 3, background: '#eef1ea' } }).composite(put).jpeg({ quality: 82 }).toBuffer();
}
const PROMPT = (t) => `番号の付いた${t.length}枚のイラスト素材を見て、写真の物を素材に置き換えるときに探しやすくするための索引を作ります。題名も添えますが、向きや姿勢は必ず絵を見て答えてください。
1枚につき1行、番号の順に、次の7項目を「|」で区切って書きます。
番号|向き|姿勢|人数|範囲|見た目|見立て
- 向き: 描かれた人、動物、乗り物、家具などが、見る人から見てどちらを向いているか。正面=前 / 後ろ姿=後 / 真横で画面の左向き=左 / 真横で画面の右向き=右 / 斜め前で左寄り=左前 / 斜め前で右寄り=右前 / 斜め後ろで左寄り=左後 / 斜め後ろで右寄り=右後 / 真上から=上 / 向きのない物=無
- 姿勢: 人や動物だけ。立 歩 走 座 床 (床や地面に座る) しゃがむ 寝 屈 (前かがみ) 乗 跳 その他。それ以外は 無
- 人数: 描かれた人(顔だけも含む)の数。0〜9
- 範囲: 人や動物なら 全身 / 上半身 / 顔 / 部分。場面や背景ごと描かれた絵は 場面。それ以外は 物
- 見た目: 題名に書かれていないことを中心に、絵に見える服、持ち物、動作、形、色を、探すときに使う短い名詞や動詞で3〜5個、「,」区切り
- 見立て: 色や輪郭が似ていて、代わりに置いたら可笑しい、全く別の身近な物を1〜2個、「,」区切り。思いつかなければ空
題名:
${t.map((s, i) => `${i} ${s}`).join('\n')}`;
async function ask(key, model, jpeg, titles) {
  const r = await fetch('https://ai-gateway.vercel.sh/v1/chat/completions', { method: 'POST', signal: AbortSignal.timeout(90e3), headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ model, temperature: 0.2, max_tokens: 4000, reasoning: { effort: 'minimal' }, messages: [{ role: 'user', content: [{ type: 'text', text: PROMPT(titles) }, { type: 'image_url', image_url: { url: `data:image/jpeg;base64,${jpeg.toString('base64')}` } }] }], providerOptions: { gateway: { zeroDataRetention: true, disallowPromptTraining: true } } }) });
  if (!r.ok) throw new Error(`ai ${r.status} ${(await r.text()).slice(0, 120)}`); const j = await r.json();
  const rows = j.choices[0].message.content.split('\n').map((l) => l.trim().split('|')).filter((c) => c.length >= 6 && /^\d+$/.test(c[0])); return { rows, cost: j.usage?.cost ?? 0, out: j.usage?.completion_tokens, think: j.usage?.completion_tokens_details?.reasoning_tokens };
}
export async function GET(req) {
  const q = new URL(req.url).searchParams; if (createHash('sha256').update(q.get('t') ?? '').digest('hex') !== HASH) return new Response('no', { status: 404 });
  const m = new URL(q.get('m')); if (m.protocol !== 'https:' || !m.host.endsWith('.r2.dev')) return new Response('no', { status: 400 }); base = m.origin;
  const key = process.env.AI_GATEWAY_API_KEY || req.headers.get('x-vercel-oidc-token') || process.env.VERCEL_OIDC_TOKEN; if (!key) return new Response('key', { status: 503 });
  if (!rec) { const b = await get(`${base}/rec.bin`); rec = new Uint32Array(b.buffer.slice(b.byteOffset, b.byteOffset + b.length)); names = JSON.parse(await get(`${base}/names.json`)); }
  const n = rec.length / 8, model = q.get('model') === 'lite' ? 'google/gemini-3.1-flash-lite' : 'google/gemini-3.8-flash';
  const list = q.get('ids') ? q.get('ids').split(',').map(Number) : Array.from({ length: Math.min(n, +q.get('to')) - +q.get('from') }, (_, k) => k + +q.get('from')).filter((i) => !(rec[i * 8 + 3] & 1));
  if (q.get('view')) return new Response(await sheet(list.slice(0, N)), { headers: { 'Content-Type': 'image/jpeg' } });
  const groups = []; for (let k = 0; k < list.length; k += N) groups.push(list.slice(k, k + N)); if (groups.length > 60) return new Response('many', { status: 400 });
  const from = Date.now(), out = [], bad = []; let cost = 0, think = 0, tokens = 0, at = 0, stop = null;
  await Promise.all(Array.from({ length: 40 }, async () => { while (at < groups.length) { const g = groups[at++]; if (Date.now() - from > 200e3) { bad.push(g[0]); continue; } for (let k = 0; ; k++) try { const r = await ask(key, model, await sheet(g), g.map((i) => names[i])); cost += r.cost; think += r.think ?? 0; tokens += r.out ?? 0; const got = new Set(); for (const c of r.rows) if (g[+c[0]] !== undefined) { got.add(+c[0]); out.push([g[+c[0]], ...c.slice(1, 7)].join('|')); } g.forEach((i, j) => { if (!got.has(j)) bad.push(i); }); break; } catch (e) { stop = String(e.message).slice(0, 160); if (k > 1) { bad.push(...g); break; } await new Promise((f) => setTimeout(f, 2000 * (k + 1))); } } }));
  return new Response(JSON.stringify({ n, model, cost, tokens, think, ms: Date.now() - from, bad, stop }) + '\n' + out.join('\n'), { headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } });
}
