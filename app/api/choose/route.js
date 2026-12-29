// 物ごとに集めた素材の候補(題名)を小型のAIに読ませ、写真の物の代わりになる素材を選んでもらう。写真は送らない
import { prompt } from '../../../lib/choose.js';
import { ask, guard, say, words } from '../../../lib/ask.js';

export const runtime = 'nodejs';
export const maxDuration = 30;

const schema = {
  type: 'object', additionalProperties: false, required: ['picks'],
  properties: { picks: { type: 'array', maxItems: 24, items: { type: 'object', additionalProperties: false, required: ['thing', 'best'], properties: { thing: { type: 'integer' }, best: { type: 'array', maxItems: 4, items: { type: 'integer' } } } } } },
};

export async function POST(req) {
  const { no, key } = guard(req, 'application/json', 200e3, 'b'); if (no) return say(no);
  let things; try { const t = await req.text(); if (t.length > 90e3) return say(413); things = JSON.parse(t).things; } catch { return say(400); }
  things = (Array.isArray(things) ? things : []).slice(0, 24).map((t) => ({ name: words([t?.name], 1)[0] ?? '', look: words([t?.look], 1)[0] ?? '', facing: words([t?.facing], 1, 12)[0] ?? '', pose: words([t?.pose], 1, 4)[0] ?? '', notes: Array.isArray(t?.notes) && t.notes.length === t?.titles?.length ? t.notes.slice(0, 32).map((s) => (typeof s === 'string' ? s.slice(0, 36) : '')) : [], titles: words(t?.titles, 32, 48), hues: words(t?.hues, 32, 4).length === t?.titles?.length ? words(t.hues, 32, 4) : [], from: Number.isInteger(t?.from) ? t.from : -1 }));
  if (!things.length) return say(400);
  try {
    // 物を8個ずつに分けて同時に聞き、待ち時間を縮める
    const N = 8, test = !!req.headers.get('x-test'), picks = things.map(() => null), groups = []; for (let k = 0; k < things.length; k += N) groups.push(k);
    const done = await Promise.allSettled(groups.map(async (from) => {
      const some = things.slice(from, from + N), out = await ask(key, prompt(some), 'picks', schema, 3000, 21e3, { heat: 0.5, test });
      for (const p of Array.isArray(out.picks) ? out.picks : []) if (some[p.thing]) picks[from + p.thing] = (Array.isArray(p.best) ? p.best : []).filter((n) => Number.isInteger(n) && n >= 0 && n < some[p.thing].titles.length).slice(0, 4);
    }));
    if (done.every((d) => d.status === 'rejected')) throw done[0].reason;
    return say(200, { picks });
  } catch (e) { console.error('choose', e.name, e.message?.slice(0, 80)); return say(502); }
}
