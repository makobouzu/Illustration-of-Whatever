// 選んだ素材を、写真の物の色に染める。模様、陰影、輪郭線、肌、窓やライトは元のまま残す
const FAMILY = [/車|バス$|トラック|タクシー|バン|カー（|ワゴン|クーペ|バイク|スクーター|自転車/, /ソファ|椅子|イス|チェア|ベンチ|座席|スツール/, /机|テーブル|デスク|ちゃぶ台|座卓/, /棚|タンス|ロッカー|キャビネット|引き出し|クローゼット/, /ドア|扉|戸$|引き戸|シャッター/, /傘/, /クッション|枕|毛布|布団|ベッド|マット|じゅうたん|絨毯|ラグ/, /箱|バッグ|鞄|かばん|カバン|スーツケース|リュック|ケース/, /ビル|マンション|アパート|建物|団地/, /犬|猫/, /ぬいぐるみ|テディベア/, /カップ|グラス|皿|ポット|花瓶|バケツ|ゴミ箱|植木鉢/];
// 色を変えると別の物になる乗り物など
const KEEP = /救急|消防|パトカー|郵便|宅配|ゴミ収集|幼稚園|工事|戦|おもちゃ|キャラ|痛車|火事|事故/;
export const same = (type, title) => !KEEP.test(title) && FAMILY.some((f) => f.test(type) && f.test(title));
export const hex = (s) => { const m = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(String(s ?? '').trim()); if (!m) return null; const h = m[1].length === 3 ? [...m[1]].map((c) => c + c).join('') : m[1]; return [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16)); };

// 明るさと2つの色味に分ける
const yuv = (r, g, b) => { const y = r * 0.299 + g * 0.587 + b * 0.114; return [y, (b - y) * 0.564, (r - y) * 0.713]; };
const skin = (y, u, v) => y > 165 && v > 6 && v < 40 && u < -13 && u > -52 && v > -u * 0.35;
// 絵の中で広い色を順に取り出す。輪郭線、肌、白い余白、髪は除く
function main(d, w, h, folk, n) {
  const box = new Map(); let all = 0;
  for (let i = 0; i < w * h; i++) {
    if (d[i * 4 + 3] < 200) continue; const Y = (i / w) | 0; if (folk && Y < h * folk) continue; const [y, u, v] = yuv(d[i * 4], d[i * 4 + 1], d[i * 4 + 2]); if (folk && skin(y, u, v)) continue; all++;
    const k = `${Math.round(u / 14)},${Math.round(v / 14)},${Math.round(y / 40)}`; let b = box.get(k); if (!b) box.set(k, (b = [0, 0, 0, 0, 0])); b[0]++; b[1] += y; b[2] += u; b[3] += v; b[4] += Y;
  }
  const l = [...box.values()].map((b) => ({ n: b[0], y: b[1] / b[0], u: b[2] / b[0], v: b[3] / b[0], at: b[4] / b[0] / h })).sort((a, b) => b.n - a.n), out = [];
  // 近い色のまとまりを1つにする(明るい所と影)
  for (const b of l) { const m = out.find((o) => near(o, b.y, b.u, b.v) > 0.45); if (m) { const s = m.n + b.n; for (const k of ['y', 'u', 'v', 'at']) m[k] = (m[k] * m.n + b[k] * b.n) / s; m.n = s; } else if (out.length < 8) out.push(b); }
  return out.filter((o) => o.n > all * 0.09).sort((a, b) => b.n - a.n).slice(0, n);
}
function near(c, y, u, v) {
  const a = Math.hypot(c.u, c.v), b = Math.hypot(u, v), dc = Math.hypot(c.u - u, c.v - v), dy = Math.abs(c.y - y);
  // 色のある所は、明るさが違っても同じ布や塗装とみなす。灰色は、明るさも近い所だけ
  const s = a > 12 ? dc / Math.max(16, a * 0.75) + Math.max(0, dy - 45) / 60 : dc / 13 + Math.max(0, dy - 22) / 34; return Math.max(0, Math.min(1, 1.9 - s * 1.35 - (a > 12 && b < 7 ? 1 : 0)));
}
// d は画素(書き換える)。folk は人の絵で頭が占める割合(人でなければ0)。to は [色] か、人なら [上, 下]
export function dye(d, w, h, to, folk = 0) {
  let c = main(d, w, h, folk, folk ? 4 : 1); if (!c.length) return false; const jobs = [];
  if (folk) {
    c = c.slice(0, 2).sort((a, b) => a.at - b.at); if (c.length === 2 && Math.abs(c[0].at - c[1].at) < 0.08) c = [c[0].n > c[1].n ? c[0] : c[1]];
    if (to[0]) jobs.push([c[0], to[0]]); if (c[1] && to[1]) jobs.push([c[1], to[1]]);
  } else jobs.push([c[0], to[0]]);
  let hit = false;
  const plan = jobs.map(([a, rgb]) => {
    // 素材の明るくはっきりした色調に合わせ、真っ黒と真っ白は少し和らげる
    let [y, u, v] = yuv(...rgb); y = 34 + y * 0.83; const k = Math.min(1.25, 40 / Math.max(1, Math.hypot(u, v)) + 0.5); if (Math.hypot(u, v) > 8) { u *= k; v *= k; }
    if (Math.abs(a.y - y) * 0.7 + Math.hypot(a.u - u, a.v - v) * 1.3 < 24) return null; hit = true; return { a, y, u, v, z: Math.max(0.45, Math.min(1.15, (y / Math.max(30, a.y)) ** 0.5)) };
  }).filter(Boolean);
  if (!hit) return false;
  for (let i = 0; i < w * h; i++) {
    const o = i * 4; if (d[o + 3] < 8 || (folk && i < w * h * (folk - 0.12))) continue; const [y, u, v] = yuv(d[o], d[o + 1], d[o + 2]); if (folk && skin(y, u, v)) continue;
    let q = 0, p = null; for (const t of plan) { const s = near(t.a, y, u, v); if (s > q) { q = s; p = t; } } if (!p) continue;
    const Y = y + (p.y + (y - p.a.y) * p.z - y) * q, U = u + (p.u + (u - p.a.u) * 0.4 - u) * q, V = v + (p.v + (v - p.a.v) * 0.4 - v) * q, r = Y + V / 0.713, b = Y + U / 0.564; d[o] = r; d[o + 2] = b; d[o + 1] = (Y - r * 0.299 - b * 0.114) / 0.587;
  }
  return true;
}
