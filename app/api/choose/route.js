// 物ごとに集めた素材の候補(題名)を小型のAIに読ませ、写真の物の代わりになる素材を選んでもらう。写真は送らない
import { prompt } from '../../../lib/choose.js';
import { ask, guard, say, words } from '../../../lib/ask.js';

export const runtime = 'nodejs';
export const maxDuration = 15;

const schema = {
  type: 'object', additionalProperties: false, required: ['picks'],
  properties: { picks: { type: 'array', maxItems: 24, items: { type: 'object', additionalProperties: false, required: ['thing', 'best'], properties: { thing: { type: 'integer' }, best: { type: 'array', maxItems: 3, items: { type: 'integer' } } } } } },
};

export async function POST(req) {
  const { no, key } = guard(req, 'application/json', 90e3, 'b'); if (no) return say(no);
  let things; try { const t = await req.text(); if (t.length > 60e3) return say(413); things = JSON.parse(t).things; } catch { return say(400); }
  things = (Array.isArray(things) ? things : []).slice(0, 24).map((t) => ({ name: words([t?.name], 1)[0] ?? '', look: words([t?.look], 1)[0] ?? '', facing: words([t?.facing], 1, 8)[0] ?? '', titles: words(t?.titles, 32, 48), hues: words(t?.hues, 32, 4).length === t?.titles?.length ? words(t.hues, 32, 4) : [], from: Number.isInteger(t?.from) ? t.from : -1 }));
  if (!things.length) return say(400);
  try {
    const out = await ask(key, prompt(things), 'picks', schema, 1200, 12e3, 0.5), picks = things.map(() => null);
    for (const p of Array.isArray(out.picks) ? out.picks : []) if (things[p.thing]) picks[p.thing] = (Array.isArray(p.best) ? p.best : []).filter((n) => Number.isInteger(n) && n >= 0 && n < things[p.thing].titles.length).slice(0, 3);
    return say(200, { picks });
  } catch (e) { console.error('choose', e.name, e.message?.slice(0, 80)); return say(502); }
}
