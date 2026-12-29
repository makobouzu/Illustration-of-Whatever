// 写真のAIと素材選びのAIで共用する、呼び出し元の確認・回数制限・AIへの問い合わせ
const URL = process.env.DESCRIBE_URL || 'https://ai-gateway.vercel.sh/v1/chat/completions', LIGHT = 'google/gemini-3.1-flash-lite';
// 写真を読む、素材を選ぶ、見比べる、のどれにも使うAI。DESCRIBE_MODEL で変えられる。うまくいかないときは軽いAIでやり直す
export const BEST = process.env.DESCRIBE_MODEL || 'google/gemini-3.8-flash';
// 同じ人からの連続した呼び出しを抑える。サーバーごとの数え方なので、本格的な制限はVercel側でかける
const seen = new Map();
function busy(ip) {
  const now = Date.now(), a = (seen.get(ip) ?? []).filter((t) => now - t < 60e3); a.push(now); seen.set(ip, a);
  if (seen.size > 5000) for (const [k, v] of seen) if (now - v[v.length - 1] > 60e3) seen.delete(k);
  return a.length > 12;
}
export const say = (status, body = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export const words = (a, n, len = 40) => (Array.isArray(a) ? a : []).filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim().slice(0, len)).slice(0, n);

// 断るときは番号を、よければ鍵を返す
export function guard(req, type, max, who) {
  const site = req.headers.get('sec-fetch-site'); let from = null; try { from = new globalThis.URL(req.headers.get('origin') ?? '').host; } catch {}
  if ((site && site !== 'same-origin') || from !== req.headers.get('host')) return { no: 403 };
  const key = process.env.AI_GATEWAY_API_KEY || req.headers.get('x-vercel-oidc-token') || process.env.VERCEL_OIDC_TOKEN;
  if (process.env.DESCRIBE === 'off' || !key) return { no: 503 };
  if (busy(who + (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim())) return { no: 429 };
  if (!(req.headers.get('content-type') ?? '').startsWith(type) || Number(req.headers.get('content-length') ?? 0) > max) return { no: 413 };
  return { key };
}
export async function ask(key, content, name, schema, tokens, wait, heat = 0.2, model = BEST) {
  const until = Date.now() + wait;
  // 軽いAIでやり直す時間を、少し残しておく
  if (model !== LIGHT) { try { return await one(key, content, name, schema, tokens, wait * 0.66, heat, model); } catch (e) { console.warn(name, 'retry', e.name, e.message?.slice(0, 80)); } }
  return one(key, content, name, schema, tokens, Math.max(3000, until - Date.now()), heat, LIGHT);
}
async function one(key, content, name, schema, tokens, wait, heat, model) {
  const r = await fetch(URL, {
    method: 'POST', signal: AbortSignal.timeout(wait), headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, temperature: heat, max_tokens: tokens, reasoning: { effort: model === LIGHT ? 'minimal' : 'low' }, messages: [{ role: 'user', content }],
      response_format: { type: 'json_schema', json_schema: { name, schema } }, providerOptions: { gateway: { zeroDataRetention: true, disallowPromptTraining: true } },
    }),
  });
  if (!r.ok) throw new Error(`status ${r.status}`);
  return JSON.parse((await r.json()).choices[0].message.content);
}
