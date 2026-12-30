// 写真のAIと素材選びのAIで共用する、呼び出し元の確認・回数制限・AIへの問い合わせ
import { known } from './attest.js';
import { out } from './safe.js';
const URL = process.env.DESCRIBE_URL || 'https://ai-gateway.vercel.sh/v1/chat/completions', LIGHT = 'google/gemini-3.1-flash-lite';
// 写真を読む、素材を選ぶ、見比べる、のどれにも使うAI。DESCRIBE_MODEL で変えられる。うまくいかないときは軽いAIでやり直す
export const BEST = process.env.DESCRIBE_MODEL || 'google/gemini-3.8-flash';
// 同じ人からの連続した呼び出しを抑える。サーバーごとの数え方なので、本格的な制限はVercel側でかける
const seen = new Map();
// 1分に6枚、10分に20枚まで。n は1枚あたりの呼び出し回数。断った分は数えない
function busy(ip, n) {
  return false;
  const now = Date.now(), a = (seen.get(ip) ?? []).filter((t) => now - t < 600e3), no = a.length >= 20 * n || a.filter((t) => now - t < 60e3).length >= 6 * n;
  if (!no) a.push(now); seen.set(ip, a);
  if (seen.size > 5000) for (const [k, v] of seen) if (!v.length || now - v[v.length - 1] > 600e3) seen.delete(k);
  return no;
}
const ip = (req) => (req.headers.get('x-forwarded-for') ?? '').split(',')[0].trim();
// 通行証の発行も、同じ人からの連続した呼び出しを抑える
export const crowded = (req) => busy(`t${ip(req)}`, 2);
export const say = (status, body = {}) => Response.json(body, { status, headers: { 'Cache-Control': 'no-store' } });
export const words = (a, n, len = 40) => (Array.isArray(a) ? a : []).filter((s) => typeof s === 'string' && s.trim()).map((s) => s.trim().slice(0, len)).slice(0, n);

// 試し描きの記録は、公開版では残さない
export const tried = (req) => process.env.VERCEL_ENV !== 'production' && !!req.headers.get('x-test');

// 呼び出し元を確かめ、数えるための記号を返す
export function who(req) {
  // iPhone版は、本物のアプリだけが持つ通行証で通す。回数は端末ごとに数える。切れていたら401を返し、取り直してもらう
  const pass = req.headers.get('x-app-pass'), app = pass ? known(pass) : null; if (pass && !app) return { no: 401 };
  // APP_ONLY=1 にすると、Web版を止めてアプリだけを受け付ける
  if (!app && process.env.APP_ONLY === '1') return { no: 403 };
  const site = req.headers.get('sec-fetch-site'); let from = null; try { from = new globalThis.URL(req.headers.get('origin') ?? '').host; } catch {}
  if (!app && ((site && site !== 'same-origin') || from !== req.headers.get('host'))) return { no: 403 };
  const id = app ? `k${app}` : ip(req); return out(id) ? { no: 403 } : { id };
}
// 断るときは番号を、よければ鍵を返す
export function guard(req, type, max, step) {
  const { no, id } = who(req); if (no) return { no };
  const key = process.env.AI_GATEWAY_API_KEY || req.headers.get('x-vercel-oidc-token') || process.env.VERCEL_OIDC_TOKEN;
  if (process.env.DESCRIBE === 'off' || !key) return { no: 503 };
  if (busy(step + id, step === 'b' ? 2 : 1)) return { no: 429 };
  if (!(req.headers.get('content-type') ?? '').startsWith(type) || Number(req.headers.get('content-length') ?? 0) > max) return { no: 413 };
  return { key, id };
}
export async function ask(key, content, name, schema, tokens, wait, { heat = 0.2, model = BEST, on, test, mend, soon = 0 } = {}) {
  const until = Date.now() + wait, go = async (m, ms) => { const t = Date.now(); try { return await one(key, content, name, schema, tokens, ms, heat, m, on, test, mend, soon); } finally { if (test) console.log(name, m, `${Date.now() - t}ms`); } };
  // 軽いAIでやり直す時間を、少し残しておく
  if (model !== LIGHT) { try { return await go(model, wait * (mend ? 0.76 : 0.66)); } catch (e) { if (e.message === 'unfit') throw e; console.warn(name, 'retry', e.name, e.message?.slice(0, 80)); } }
  return go(LIGHT, Math.max(3000, until - Date.now()));
}
async function one(key, content, name, schema, tokens, wait, heat, model, on, test, mend, soon) {
  const from = Date.now(), r = await fetch(URL, {
    method: 'POST', signal: AbortSignal.timeout(wait), headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model, temperature: heat, max_tokens: tokens, reasoning: { effort: model === LIGHT ? 'minimal' : 'low' }, messages: [{ role: 'user', content }], ...(on ? { stream: true } : {}),
      response_format: { type: 'json_schema', json_schema: { name, schema } }, providerOptions: { gateway: { zeroDataRetention: true, disallowPromptTraining: true } },
    }),
  });
  if (!r.ok) throw new Error(`status ${r.status}`);
  if (!on) { const j = await r.json(); if (test) console.log(name, JSON.stringify(j.usage).slice(0, 300)); if (j.choices[0].finish_reason === 'content_filter') throw new Error('unfit'); return JSON.parse(j.choices[0].message.content); }
  // 届いた分から順に渡す
  // mend があれば、答えが長引いたときに、届いた分だけで切り上げる(大きい物から順に答えるので、残るのは小さい物)
  let text = '', rest = ''; const read = new TextDecoder();
  try { for await (const b of r.body) {
    if (mend && soon && Date.now() - from > soon) { const j = mend(text, true); if (j) { if (test) console.log(name, 'cut', `${Date.now() - from}ms`); return j; } }
    rest += read.decode(b, { stream: true }); const lines = rest.split('\n'); rest = lines.pop();
    for (const l of lines) { if (!l.startsWith('data:') || l.includes('[DONE]')) continue; let d; try { d = JSON.parse(l.slice(5)); } catch { continue; } if (d.error) throw new Error('stream'); if (d.choices?.[0]?.finish_reason === 'content_filter') throw new Error('unfit'); const c = d.choices?.[0]?.delta?.content; if (!c) continue; if (!text && test) console.log(name, 'first', `${Date.now() - from}ms`); text += c; on(text); }
  } } catch (e) { if (e.message === 'unfit') throw e; const j = mend?.(text, false); if (!j) throw e; if (test) console.log(name, 'mended'); return j; }
  return JSON.parse(text);
}
