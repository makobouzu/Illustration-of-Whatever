// iPhone版が本物のアプリであることを確かめ、AIを使うための通行証を渡す
import { challenge, enroll, fresh, ready, renew } from '../../../lib/attest.js';
import { crowded, say } from '../../../lib/ask.js';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';

export function GET(req) { return !ready() ? say(503) : crowded(req) ? say(429) : say(200, { challenge: challenge() }); }

export async function POST(req) {
  if (!ready()) return say(503); if (crowded(req)) return say(429);
  let d; try { const t = await req.text(); if (t.length > 16e3) return say(413); d = JSON.parse(t); } catch { return say(400); }
  if (!d || !fresh(d.challenge)) return say(401);
  try {
    if (typeof d.attestation === 'string' && typeof d.keyId === 'string') return say(200, enroll(d));
    if (typeof d.assertion === 'string' && typeof d.card === 'string') return say(200, renew(d));
    return say(400);
  } catch (e) { console.warn(e.message?.slice(0, 60)); return say(403); }
}
