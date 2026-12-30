// できた絵の報告を受け取り、作者へ知らせる。写真も絵も受け取らず、サーバーには保存しない。
// 届け先と鍵は、Vercelの環境変数 REPORT_TO と RESEND_API_KEY に置く
import { crowded, say, who, words } from '../../../lib/ask.js';

export const runtime = 'nodejs';
const WHY = { sexual: '性的', violence: '暴力的', hateful: '差別的・侮辱的', other: 'その他' };

export async function POST(req) {
  const { no, id } = who(req); if (no) return say(no);
  if (crowded(req)) return say(429);
  let d; try { const t = await req.text(); if (t.length > 12e3) return say(413); d = JSON.parse(t); } catch { return say(400); }
  if (!Object.hasOwn(WHY, d?.why)) return say(400);
  const used = words(d.used, 80, 48), key = process.env.RESEND_API_KEY, to = process.env.REPORT_TO; if (!key || !to) return say(503);
  const number = `R${Date.now().toString(36).toUpperCase()}`;
  try {
    const r = await fetch('https://api.resend.com/emails', {
      method: 'POST', signal: AbortSignal.timeout(8000), headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ from: 'Illustration of Whatever <onboarding@resend.dev>', to: [to], subject: `[いらすとカメラ] 報告 ${number}: ${WHY[d.why]}`, text: `受付番号: ${number}\n理由: ${WHY[d.why]}\n送り元: ${id.startsWith('k') ? `アプリ ${id}` : 'Web'}\n\n使われた素材:\n${used.map((t) => `- ${t}`).join('\n') || '(なし)'}` }),
    });
    if (!r.ok) throw new Error(`status ${r.status}`);
    return say(200, { number });
  } catch (e) { console.error('report', e.message?.slice(0, 80)); return say(502); }
}
