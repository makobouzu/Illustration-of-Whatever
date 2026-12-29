'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TEXT } from './text';
import { tint, plane } from '../public/engine/areas.js';
import { dye } from '../public/engine/dye.js';

const LONG = 1024, OUT = 1920;
const TEST = process.env.NEXT_PUBLIC_TRY === '1' && typeof location !== 'undefined' && location.search.includes('src='); // 試し用の写真のときだけ、AIの答えをサーバーの記録に残す
const UPLOAD = process.env.NEXT_PUBLIC_TRY === '1'; // 試験用。手元の写真を選んで試すボタン。公開版では出ない
const REMOTE = process.env.NEXT_PUBLIC_MATERIALS_URL || ''; // 素材集を別のサーバーに置くときの住所
const Icon = ({ d }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const Ring = ({ p }) => <svg className="ring" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="37" />{p != null && <circle className="run" cx="40" cy="40" r="37" pathLength="1" strokeDasharray={`${p} 1`} />}</svg>;
const FLIP = 'M5 10a7.4 7.4 0 0 1 13.4-2M19 14a7.4 7.4 0 0 1-13.4 2M19.2 3.8v4.6h-4.6M4.8 20.2v-4.6h4.6';
const OPEN = 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 8.8v.01';
const SAVE = 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14', SHUT = 'M7 7l10 10M17 7L7 17';

// 面の形の型紙。粗い格子のままだと縁が階段になるので、ぼかしてから境目を引き直す。
// 境目を少し外に取り、隣の面との隙間もなくす
function stencil({ bits, w, h }) {
  let a = new Float32Array(w * h), b = new Float32Array(w * h);
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = (bits[(y * 256 + x) >>> 5] >>> ((y * 256 + x) & 31)) & 1;
  for (let n = 0; n < 3; n++) {
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) b[y * w + x] = (a[y * w + Math.max(0, x - 1)] + a[y * w + x] * 2 + a[y * w + Math.min(w - 1, x + 1)]) / 4;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) a[y * w + x] = (b[Math.max(0, y - 1) * w + x] + b[y * w + x] * 2 + b[Math.min(h - 1, y + 1) * w + x]) / 4;
  }
  const S = 4, c = Object.assign(document.createElement('canvas'), { width: w * S, height: h * S }), g = c.getContext('2d'), d = g.createImageData(w * S, h * S);
  for (let y = 0; y < h * S; y++) {
    const v = Math.max(0, Math.min(h - 1, (y + 0.5) / S - 0.5)), y0 = v | 0, y1 = Math.min(h - 1, y0 + 1), fy = v - y0;
    for (let x = 0; x < w * S; x++) {
      const u = Math.max(0, Math.min(w - 1, (x + 0.5) / S - 0.5)), x0 = u | 0, x1 = Math.min(w - 1, x0 + 1), fx = u - x0;
      const q = (a[y0 * w + x0] * (1 - fx) + a[y0 * w + x1] * fx) * (1 - fy) + (a[y1 * w + x0] * (1 - fx) + a[y1 * w + x1] * fx) * fy;
      d.data[(y * w * S + x) * 4 + 3] = (q - 0.3) * 2550 + 128;
    }
  }
  g.putImageData(d, 0, 0); return c;
}

const sheet = (c) => Object.assign(document.createElement('canvas'), { width: c.width, height: c.height });

// 面に敷く1枚分。素材の一部を写真の色に寄せ、継ぎ目が出ないように上下左右へ折り返す
function tile(img, { crop: [a, b, c, d], size, rgb, kind, night, said, side, v }, long, area) {
  const sw = Math.round((c - a) * img.naturalWidth), sh = Math.round((d - b) * img.naturalHeight), one = Object.assign(document.createElement('canvas'), { width: sw, height: sh }), g = one.getContext('2d');
  g.drawImage(img, Math.round(a * img.naturalWidth), Math.round(b * img.naturalHeight), sw, sh, 0, 0, sw, sh);
  const px = g.getImageData(0, 0, sw, sh), m = [0, 0, 0]; for (let i = 0; i < px.data.length; i += 4) for (let k = 0; k < 3; k++) m[k] += px.data[i + k];
  tint(px.data, m.map((v) => v / (sw * sh)), rgb, kind, night, said); g.putImageData(px, 0, 0);
  if (v) { const [W, H] = area.map((n) => Math.round(n / 2)), c0 = Object.assign(document.createElement('canvas'), { width: W, height: H }), o = plane({ data: px.data, w: sw, h: sh }, { size, side, v, kind }, W, H); c0.getContext('2d').putImageData(new ImageData(o, W, H), 0, 0); return c0; }
  const h = Math.round(size * long), w = Math.round((h * sw) / sh), two = Object.assign(document.createElement('canvas'), { width: w * 2, height: h * 2 }), t = two.getContext('2d');
  t.imageSmoothingQuality = 'high'; for (const x of [0, 1]) for (const y of [0, 1]) { t.setTransform(x ? -1 : 1, 0, 0, y ? -1 : 1, x ? w * 2 : 0, y ? h * 2 : 0); t.drawImage(one, 0, 0, w, h); }
  return two;
}

// 素材を、写真の物の色に染めた1枚にする
const inks = new Map();
function inked(img, { to, folk }) {
  const key = `${img.src}|${to.join('/')}|${folk}`; if (inks.has(key)) return inks.get(key); if (inks.size > 90) inks.clear();
  const w = img.naturalWidth, h = img.naturalHeight, c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d', { willReadFrequently: true }); g.drawImage(img, 0, 0);
  const px = g.getImageData(0, 0, w, h); if (!dye(px.data, w, h, to, folk)) { inks.set(key, img); return img; } g.putImageData(px, 0, 0); Object.assign(c, { naturalWidth: w, naturalHeight: h, src: img.src }); inks.set(key, c); return c;
}

// 「それ」のところに、見つけた物の名前を1文字ずつ入れては消す。文字は React を通さず直接書き換える
function Typed({ names, lang, ready }) {
  const box = useRef(null), live = useRef(names); live.current = names;
  useEffect(() => {
    let stop = false; const el = box.current, first = lang === 'ja' ? 'それ' : 'whatever', wait = (ms) => new Promise((r) => setTimeout(r, ms)); el.textContent = first;
    (async () => {
      for (let i = 0; !stop; ) {
        if (!live.current.length) { await wait(120); continue; }
        if (i >= live.current.length) i = 0; // 終わるまで繰り返す
        const next = live.current[i++][lang] || live.current[i - 1].ja, slow = matchMedia('(prefers-reduced-motion:reduce)').matches;
        if (slow) { el.textContent = next; await wait(900); continue; }
        while (el.textContent && !stop) { el.textContent = el.textContent.slice(0, -1); await wait(16); }
        for (let k = 1; k <= next.length && !stop; k++) { el.textContent = next.slice(0, k); await wait(lang === 'ja' ? 62 : 34); }
        await wait(420);
      }
    })();
    return () => { stop = true; };
  }, [lang]);
  return <p className="typed" aria-hidden="true"><span>{lang === 'en' && 'Illustration of '}<b ref={box} /><i />{lang === 'ja' && 'のイラスト'}</span>{ready && <small>{ready}</small>}</p>;
}

// 素材の題名を、その絵の上に出す。画面の端からはみ出さない位置に寄せる
function Tag({ tag, frame: f, text }) {
  const el = useRef(null);
  useEffect(() => {
    const w = el.current.offsetWidth / 2 + 8, x = Math.max(w, Math.min(innerWidth - w, f.x + Math.max(0, Math.min(1, tag.x)) * f.w)), y = Math.max(96, Math.min(innerHeight - 128, f.y + Math.max(0, Math.min(1, tag.y)) * f.h));
    el.current.style.transform = `translate(${x}px, ${y}px) translate(-50%, -50%)`;
  });
  return <p ref={el} className="tag" role="status">{text}</p>;
}

export default function Whatever() {
  const [lang, setLang] = useState('en');
  const [mode, setMode] = useState('live'); // live work done
  const [error, setError] = useState(null);
  const [load, setLoad] = useState(null);
  const [step, setStep] = useState(0);
  const [facing, setFacing] = useState('environment');
  const [on, setOn] = useState(false);
  const [many, setMany] = useState(false); // カメラが2つ以上ある端末だけ、切り替えを出す
  const [about, setAbout] = useState(false);
  const [thumbs, setThumbs] = useState(null); // [元の写真, できた絵] の小さな画像
  const [photo, setPhoto] = useState(false); // 完成後に元の写真を見せているか
  const [whole, setWhole] = useState(false); // 選んだ写真は、切り取らずに全体を見せる
  const [now, setNow] = useState(null); // いま置いた1枚
  const video = useRef(null), shot = useRef(null), canvas = useRef(null), stream = useRef(null), worker = useRef(null), shut = useRef(null), info = useRef(null);
  const [checking, setChecking] = useState(false); // 写真と見比べている間
  const [names, setNames] = useState([]); // 待っている間に見せる、見つけた物の名前
  const [tag, setTag] = useState(null); // 絵の上に出す、素材の題名
  const hits = useRef([]), touched = useRef(false);
  const alarm = useRef(0), busy = useRef(false);
  const layers = useRef([]), spare = useRef(null);
  const job = useRef(0), place = useRef(null), chain = useRef(Promise.resolve()), images = useRef(new Map()), ask = useRef(0);
  const t = TEXT[lang];
  busy.current = mode === 'work';

  const closeCamera = useCallback(() => { ask.current++; stream.current?.getTracks().forEach((k) => k.stop()); stream.current = null; setOn(false); }, []);

  // まとめたファイルの中から、使う1枚の範囲だけを読む
  const image = (i) => {
    if (!images.current.has(i)) images.current.set(i, (async () => {
      const { base, built, where } = place.current, at = where[i * 2], len = where[i * 2 + 1] & 1048575, n = String(where[i * 2 + 1] >>> 20).padStart(2, '0');
      // 混雑で断られたり返事が来なかったりしたら、少し待ってやり直す。それでもだめなら、その1枚だけあきらめる
      for (let t = 0; t < 3; t++) {
        try {
          const r = await fetch(`${base}/pack-${n}.bin?${built}`, { headers: { Range: `bytes=${at}-${at + len - 1}` }, signal: AbortSignal.timeout(6000) });
          if (!r.ok) throw new Error(r.status);
          let b = await r.arrayBuffer(); if (r.status === 200) b = b.slice(at, at + len); // 範囲指定に応じないサーバー
          const img = new Image(); img.src = URL.createObjectURL(new Blob([b], { type: 'image/webp' }));
          await Promise.race([img.decode(), new Promise((_, no) => setTimeout(() => no(new Error('decode')), 4000))]); return img;
        } catch { await new Promise((ok) => setTimeout(ok, 300 * (t + 1))); }
      }
      images.current.delete(i); return null;
    })());
    return images.current.get(i);
  };

  // 長いあいだ何も進まなければ、止まったとみなして知らせる
  const watch = () => { clearTimeout(alarm.current); alarm.current = setTimeout(() => { if (busy.current) broke(); }, 60000); };
  const engine = () => {
    if (worker.current) return worker.current;
    const w = new Worker('/engine/worker.js', { type: 'module' });
    w.onmessage = ({ data: m }) => {
      watch();
      if (m.job !== undefined && m.job !== job.current) return;
      if (m.type === 'library') place.current = m;
      else if (m.type === 'load') setLoad(m.p);
      else if (m.type === 'ready') setLoad(null);
      else if (m.type === 'told') setNames(m.things);
      else if (m.type === 'scan') setStep((m.done / m.total) * 0.6);
      else if (m.type === 'progress') setStep(0.6 + (m.done / m.total) * 0.4);
      else if (m.type === 'piece') add(m.piece, m.job, m.title, m.titles, m.instead);
      else if (m.type === 'gone') chain.current = chain.current.then(() => { if (m.job === job.current) erase(m.order); }).catch(() => {});
      else if (m.type === 'done') chain.current = chain.current.then(async () => { if (m.job !== job.current) return; const f = m.notes && (await compare(m.notes, m.job)); if (m.job !== job.current) return; if (f && (f.fix.length || f.add.length)) w.postMessage({ type: 'fix', job: m.job, ...f }); else finish(); }).catch(() => broke());
      else if (m.type === 'end') chain.current = chain.current.then(() => { if (m.job === job.current) finish(); }).catch(() => broke());
      else if (m.type === 'busy') broke('busy');
      else if (m.type === 'error') broke();
    };
    w.onerror = () => broke();
    return (worker.current = w);
  };
  const broke = (why = 'fail') => { job.current++; worker.current?.terminate(); worker.current = null; setLoad(null); setNames([]); setTag(null); setChecking(false); clearTimeout(alarm.current); setError(why); };
  // 途中で止まったときは、同じ写真でもう一度描く
  const redo = () => { const c = shot.current, o = sheet(c); o.getContext('2d').drawImage(c, 0, 0); shoot(o, whole).catch(() => setError('fail')); };

  // 届いた順に1枚ずつ、写真の上へ貼っていく
  const add = (p, id, title, titles, instead) => {
    // 街並みや人混みは、数列ぶんをまとめて1枚として重ねる
    const im = p.group ? Promise.all(p.group.map((q) => image(q.i))) : image(p.i);
    chain.current = chain.current.then(async () => {
      let i = await im; const c = canvas.current;
      if (id !== job.current || !i || !c) return;
      if (p.dye && !p.group && !p.fill) i = inked(i, p.dye);
      const k = OUT / LONG; if (instead) erase(instead, true);
      if (title) { const h = { ja: title.replace(/の?イラスト/g, ''), en: p.en, x: (p.x * k) / c.width, y: (p.y * k) / c.height, w: (p.w * k) / c.width, h: (p.h * k) / c.height, z: p.order }; hits.current.push(h); if (p.layer === 2) setTag(h); }
      if (p.group) {
        p.group.forEach((q, n) => { if (q.dye && i[n]) i[n] = inked(i[n], q.dye); });
        const c0 = p.group.map((q, n) => ({ ja: titles[n].replace(/の?イラスト/g, ''), x: (q.x * k) / c.width, y: (q.y * k) / c.height, w: (q.w * k) / c.width, h: (q.h * k) / c.height, z: -1e4 + p.order * 100 + n })); hits.current.push(...c0);
        await settle((g) => p.group.forEach((q, n) => { if (!i[n]) return; g.save(); g.translate(q.x * k, q.y * k); if (q.flip) g.scale(-1, 1); g.drawImage(i[n], (-q.w / 2) * k, (-q.h / 2) * k, q.w * k, q.h * k); g.restore(); }), p, id); return;
      }
      let draw = (g) => {
        if (p.shade) { const w = p.w * k * 0.46, h = Math.min(w * 0.2, p.h * k * 0.09), y = (p.y + p.h / 2) * k - h * 0.35, s = g.createRadialGradient(0, 0, 0, 0, 0, 1); s.addColorStop(0, 'rgba(40,40,52,.34)'); s.addColorStop(0.6, 'rgba(40,40,52,.24)'); s.addColorStop(1, 'rgba(40,40,52,0)'); g.save(); g.translate(p.x * k, y); g.scale(w, h); g.fillStyle = s; g.beginPath(); g.arc(0, 0, 1, 0, 7); g.fill(); g.restore(); }
        g.save(); g.translate(p.x * k, p.y * k); g.rotate(p.rot); if (p.flip) g.scale(-1, 1);
        // 横を向いた壁の物は、縦に細く切って、消失点へ向かって高さを変える
        if (p.lean) { const n = 48, sw = i.naturalWidth / n, w = (p.w * k) / n, far = Math.abs(p.x - p.lean.x) || 1; for (let q = 0; q < n; q++) { const X = p.x + ((q + 0.5) / n - 0.5) * p.w, z = Math.max(0.55, Math.min(1.6, Math.abs(X - p.lean.x) / far)); g.drawImage(i, q * sw, 0, sw, i.naturalHeight, (q / n - 0.5) * p.w * k, (p.lean.y - p.y + (p.y - p.h / 2 - p.lean.y) * z) * k, w + 0.6, p.h * z * k); } g.restore(); return; }
        const [a, b] = p.cut ?? [0, 1]; // 体の一部だけを使うときは、絵の上下を切る
        g.drawImage(i, 0, a * i.naturalHeight, i.naturalWidth, (b - a) * i.naturalHeight, (-p.w / 2) * k, (-p.h / 2) * k, p.w * k, p.h * k); g.restore();
      };
      if (p.clip) {
        const to = sheet(c), g = to.getContext('2d');
        if (p.fill) { const t = tile(i, p.fill, OUT, [c.width, c.height]); if (p.fill.v) { g.imageSmoothingQuality = 'high'; g.drawImage(t, 0, 0, c.width, c.height); t.width = 0; } else { g.fillStyle = g.createPattern(t, 'repeat'); g.fillRect(0, 0, c.width, c.height); } } else draw(g);
        g.globalCompositeOperation = 'destination-in'; g.imageSmoothingQuality = 'high'; g.drawImage(stencil(p.clip), 0, 0, c.width, c.height); g.globalCompositeOperation = 'source-over';
        draw = Object.assign((g) => g.drawImage(to, 0, 0), { to });
      }
      await settle(draw, p, id); if (title) await new Promise((r) => setTimeout(r, 70)); // 題名を読む間
      if (id !== job.current) return;
      setNow(i.src);
    }).catch((e) => console.warn('piece', e)); // 1枚の失敗で、残りを止めない
  };
  // 置いた1枚を取り除く。差し替えのときは、すぐ次を置くので描き直さない
  const erase = (order, quiet) => {
    const z = 200 + order, all = layers.current, at = all.findIndex((l) => l.z === z); if (at < 0) return;
    all.splice(at, 1); hits.current = hits.current.filter((h) => h.z !== order); if (quiet) return;
    const c = canvas.current, g = c.getContext('2d'); g.clearRect(0, 0, c.width, c.height); all.forEach((l) => l.draw(g));
  };
  // 写真、番号を振った絵、候補の素材を並べた表をAIに見せ、直す所を聞く。うまくいかなければ、そのまま完成にする
  const compare = async (notes, id) => {
    const jpg = (c, q = 0.75) => new Promise((ok) => c.toBlob(ok, 'image/jpeg', q)), make = (w, h) => { const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, w, h); g.imageSmoothingQuality = 'high'; return [c, g]; };
    try {
      setTag(null); setNames([]); setChecking(true);
      const c = canvas.current, k = 768 / Math.max(c.width, c.height), w = Math.round(c.width * k), h = Math.round(c.height * k), [photo, g1] = make(w, h), [art, g2] = make(w, h);
      g1.drawImage(shot.current, 0, 0, w, h); g2.drawImage(c, 0, 0, w, h);
      const n = (g, t, x, y) => { g.font = '700 14px sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.beginPath(); g.arc(x, y, 11, 0, 7); g.fillStyle = '#fff'; g.fill(); g.lineWidth = 2; g.strokeStyle = '#d00'; g.stroke(); g.fillStyle = '#d00'; g.fillText(t, x, y + 1); };
      const s = 768 / LONG, rows = notes.map((o, i) => o && { ...o, no: i + 1 }).filter(Boolean).slice(0, 40); if (!rows.length) return null;
      rows.forEach((o) => n(g2, o.no, Math.max(12, Math.min(w - 12, o.x * s)), Math.max(12, Math.min(h - 12, o.y * s))));
      // 候補が2つ以上ある物だけを、名前と札を付けて1行ずつ並べる
      const many = rows.filter((o) => o.picks.length > 1), S = 104, N = 92, W = N + S * 4, cols = many.length > 9 ? 2 : 1, per = Math.max(1, Math.ceil(many.length / cols)), [sheet3, g3] = make(W * cols + (cols - 1) * 16, per * S);
      const imgs = await Promise.all(many.map((o) => Promise.all(o.picks.map((i) => Promise.race([image(i), new Promise((ok) => setTimeout(() => ok(null), 7000))])))));
      many.forEach((o, r) => {
        const X = ((r / per) | 0) * (W + 16), Y = (r % per) * S; g3.strokeStyle = '#bbb'; g3.lineWidth = 1; g3.strokeRect(X + 0.5, Y + 0.5, W - 1, S - 1); g3.textAlign = 'left'; g3.textBaseline = 'alphabetic';
        g3.fillStyle = '#d00'; g3.font = '700 18px sans-serif'; g3.fillText(o.no, X + 6, Y + 22); g3.fillStyle = '#000'; g3.font = '12px sans-serif'; for (let q = 0; q < 5; q++) g3.fillText(o.name.slice(q * 7, q * 7 + 7), X + 4, Y + 40 + q * 14);
        o.picks.forEach((_, q) => { const i = imgs[r][q], x = X + N + q * S; if (i) { const z = Math.min((S - 10) / i.naturalWidth, (S - 24) / i.naturalHeight); g3.drawImage(i, x + (S - i.naturalWidth * z) / 2, Y + 3, i.naturalWidth * z, i.naturalHeight * z); } g3.fillStyle = '#d00'; g3.font = '700 14px sans-serif'; g3.fillText(o.no + 'abcd'[q], x + S / 2 - 10, Y + S - 6); });
      });
      const f = new FormData(); f.append('photo', await jpg(photo), 'a.jpg'); f.append('art', await jpg(art), 'b.jpg'); f.append('sheet', await jpg(sheet3, 0.8), 'c.jpg'); f.append('names', JSON.stringify(notes.map((o) => o?.name ?? '')));
      if (id !== job.current) return null;
      const r = await fetch('/api/review', { method: 'POST', body: f, headers: TEST ? { 'X-Test': '1' } : {}, signal: AbortSignal.timeout(32000) }); return r.ok ? await r.json() : null;
    } catch { return null; }
  };
  // 届いた1枚を、ふわっと重ねる。奥の物があとから届いても正しい順番になるよう、置き方を覚えておいて描き直す
  const settle = async (draw, p, id) => {
    const c = canvas.current, g = c.getContext('2d'), z = p.layer * 100 + (p.order || 0), all = layers.current;
    let at = all.findIndex((l) => l.z > z); if (at < 0) at = all.length;
    const [under, over] = (spare.current ??= [sheet(c), sheet(c)]);
    for (const [o, l] of [[under, all.slice(0, at)], [over, all.slice(at)]]) { if (o.width !== c.width || o.height !== c.height) { o.width = c.width; o.height = c.height; } const u = o.getContext('2d'); u.clearRect(0, 0, o.width, o.height); l.forEach((q) => q.draw(u)); }
    all.splice(at, 0, { z, draw });
    const from = performance.now(), last = matchMedia('(prefers-reduced-motion:reduce)').matches ? 0 : p.clip ? 300 : 150;
    for (;;) {
      const f = last ? Math.min(1, (performance.now() - from) / last) : 1; if (id !== job.current) return;
      g.clearRect(0, 0, c.width, c.height); g.drawImage(under, 0, 0); g.globalAlpha = f; draw(g); g.globalAlpha = 1; g.drawImage(over, 0, 0);
      if (f >= 1) break; await new Promise((ok) => setTimeout(ok, 16));
    }
    // 面は1枚にまとめて、メモリを空ける
    if (p.layer === 0 && all.length > 1 && all.every((l) => l.z < 100 && l.draw.to)) { const a = all[0].draw.to, u = a.getContext('2d'); all.slice(1).forEach((l) => { l.draw(u); l.draw.to.width = 0; }); all.length = 1; }
  };
  // 完成した絵に写真は残さない。隙間は白い紙にする
  const finish = () => {
    const c = canvas.current, g = c.getContext('2d');
    g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'source-over';
    layers.current.forEach((l) => { if (l.draw.to) l.draw.to.width = 0; }); layers.current = []; spare.current?.forEach((o) => { o.width = 0; }); spare.current = null;
    setThumbs((v) => [v[0], small(c)]); setPhoto(false); setNow(null); setChecking(false); setMode('done'); setTimeout(() => setTag((v) => (hits.current.includes(v) && !touched.current ? null : v)), 1500);
  };

  const small = (c) => {
    const k = 480 / Math.max(c.width, c.height), o = Object.assign(document.createElement('canvas'), { width: Math.round(c.width * k), height: Math.round(c.height * k) });
    o.getContext('2d').drawImage(c, 0, 0, o.width, o.height); return o.toDataURL('image/jpeg', 0.85);
  };

  const openCamera = async (face) => {
    closeCamera(); setError(null); setMode('live'); setNow(null);
    const id = ask.current;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: face, width: { ideal: 1280 }, height: { ideal: 960 } } });
      if (id !== ask.current) { s.getTracks().forEach((k) => k.stop()); return; }
      stream.current = s; setFacing(face);
      const v = video.current; v.srcObject = s; await v.play().catch(() => {}); setOn(true);
      navigator.mediaDevices.enumerateDevices().then((d) => setMany(d.filter((k) => k.kind === 'videoinput').length > 1)).catch(() => {});
      engine().postMessage({ type: 'load', remote: REMOTE });
    } catch { if (id === ask.current) setError('denied'); }
  };

  useEffect(() => {
    let l = null; try { l = localStorage.getItem('lang'); } catch {}
    setLang(l === 'ja' || l === 'en' ? l : 'en');
    openCamera('environment');
    // 試し用: 公開されている写真の住所を渡して描く。写真を選ぶボタンと一緒に、本番では外す
    const src = UPLOAD ? new URLSearchParams(location.search).get('src') : null;
    if (src?.startsWith('https://upload.wikimedia.org/')) { const im = new Image(); im.crossOrigin = 'anonymous'; im.src = src; im.decode().then(() => shoot(im)).catch(() => setError('photo')); }
    // 別のアプリから戻ったとき、止まったカメラを開き直す
    const back = () => { const k = stream.current?.getVideoTracks()[0]; if (!document.hidden && k && k.readyState === 'ended') openCamera(k.getSettings().facingMode || 'environment'); };
    document.addEventListener('visibilitychange', back);
    return () => { document.removeEventListener('visibilitychange', back); closeCamera(); worker.current?.terminate(); worker.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { document.documentElement.lang = lang; document.title = TEXT[lang].title; }, [lang]);
  useEffect(() => { if (about) shut.current?.focus({ preventScroll: true }); }, [about]);
  const closeAbout = () => { setAbout(false); info.current?.focus({ preventScroll: true }); };
  const pick = (l) => { setLang(l); try { localStorage.setItem('lang', l); } catch {} };

  // 手元の写真を選んで試す。写真の縦横比はそのまま使う
  const upload = async (e) => {
    const f = e.target.files[0]; e.target.value = ''; if (!f) return;
    const im = new Image(); im.src = URL.createObjectURL(f);
    try { await im.decode(); await shoot(im); } catch { setError('photo'); } finally { URL.revokeObjectURL(im.src); }
  };
  const shoot = async (im, full = !!im) => {
    const v = im ?? video.current, sw = im ? im.naturalWidth || im.width : v.videoWidth, sh = im ? im.naturalHeight || im.height : v.videoHeight;
    if (!sw || (!im && !on)) return;
    setWhole(full); setError(null);
    const a = im ? sw / sh : innerWidth / innerHeight, w = Math.round(a >= 1 ? LONG : LONG * a), h = Math.round(a >= 1 ? LONG / a : LONG);
    const c = shot.current, o = canvas.current; o.width = c.width = Math.round((w * OUT) / LONG); o.height = c.height = Math.round((h * OUT) / LONG);
    const g = c.getContext('2d'), k = Math.max(c.width / sw, c.height / sh);
    if (!im && facing === 'user') { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(v, (c.width - sw * k) / 2, (c.height - sh * k) / 2, sw * k, sh * k);
    const tiny = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
    tiny.imageSmoothingQuality = 'high'; tiny.drawImage(c, 0, 0, w, h);
    const px = tiny.getImageData(0, 0, w, h);
    job.current++; chain.current = Promise.resolve(); layers.current = []; setChecking(false); setNames([]); setTag(null); hits.current = []; touched.current = false;
    setThumbs([small(c), null]); setStep(0); setPhoto(false); setMode('work'); closeCamera();
    // 説明用に送るのは、長辺768pxまで縮めた写真だけ
    const id = job.current, s = 768 / LONG, mini = Object.assign(document.createElement('canvas'), { width: Math.round(w * s), height: Math.round(h * s) }), m = mini.getContext('2d');
    m.imageSmoothingQuality = 'high'; m.drawImage(c, 0, 0, mini.width, mini.height);
    const jpeg = await new Promise((ok) => mini.toBlob(ok, 'image/jpeg', 0.75));
    if (id === job.current) engine().postMessage({ type: 'run', remote: REMOTE, job: id, buf: px.data.buffer, w, h, jpeg, lang, test: TEST }, [px.data.buffer]);
  };
  // 絵の中の位置(0〜1)と、画面の位置を行き来する。写真は全体表示、カメラは画面いっぱい
  const frame = () => { const c = canvas.current, W = innerWidth, H = innerHeight, k = (whole ? Math.min : Math.max)(W / c.width, H / c.height); return { x: (W - c.width * k) / 2, y: (H - c.height * k) / 2, w: c.width * k, h: c.height * k }; };
  // 完成した絵に触れると、その素材の題名を出す
  const touch = (e) => {
    touched.current = true;
    const f = frame(), x = (e.clientX - f.x) / f.w, y = (e.clientY - f.y) / f.h, on = hits.current.filter((h) => Math.abs(x - h.x) < h.w / 2 && Math.abs(y - h.y) < h.h / 2);
    setTag(on.sort((a, b) => b.z - a.z || a.w * a.h - b.w * b.h)[0] ?? null);
  };
  const cancel = () => { job.current++; setChecking(false); worker.current?.terminate(); worker.current = null; setLoad(null); openCamera(facing); };
  // イラストと元の写真を、同じ名前の2枚組で保存する
  const save = async () => {
    const d = new Date(), two = (n) => String(n).padStart(2, '0');
    // 例: それのイラスト_2026-12-29_11-06-07_イラスト.png と、同じ時刻の _写真.jpg
    const name = `${t.file[0]}_${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}_${two(d.getHours())}-${two(d.getMinutes())}-${two(d.getSeconds())}`;
    const file = async (c, end, type) => new File([await new Promise((ok) => c.toBlob(ok, type, 0.92))], `${name}${end}`, { type });
    const files = [await file(canvas.current, `_${t.file[1]}.png`, 'image/png'), await file(shot.current, `_${t.file[2]}.jpg`, 'image/jpeg')];
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files })) { try { await navigator.share({ files }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    for (const f of files) {
      const a = document.createElement('a'); a.href = URL.createObjectURL(f); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 10000);
      await new Promise((r) => setTimeout(r, 400)); // 続けて出すと2枚目を無視するブラウザがある
    }
  };

  const p = load != null ? load : mode === 'work' ? step : null;

  return (
    <main aria-label={t.title} className={whole && mode !== 'live' ? 'whole' : ''}>
      <video ref={video} playsInline muted className={facing === 'user' ? 'mirror' : ''} hidden={mode !== 'live'} />
      <canvas ref={shot} hidden={mode !== 'work' && !(mode === 'done' && photo)} />
      <canvas ref={canvas} onClick={mode === 'done' ? touch : undefined} hidden={mode === 'live' || (mode === 'done' && photo)} />

      <header inert={about}>
        <div>
          {mode !== 'live' && <button className="round" aria-label={mode === 'work' ? t.stop : t.back} onClick={mode === 'work' ? cancel : () => openCamera(facing)}><Icon d={SHUT} /></button>}
          {mode === 'done' && <button className="round" aria-label={t.save} onClick={save}><Icon d={SAVE} /></button>}
        </div>
        <button ref={info} className="round" aria-label={t.about} onClick={() => setAbout(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 10.5v7" /><path d="M12 6.5v.01" strokeWidth="3" /></svg></button>
      </header>

      {error && <div className="message" role="alert"><p>{t[error]}</p>{error === 'fail' || error === 'busy' ? <><button onClick={redo}>{t.redo}</button><button onClick={cancel}>{t.back}</button></> : <button onClick={() => openCamera(facing)}>{t.retry}</button>}</div>}

      <nav inert={about}>
        {mode === 'live' ? <>
          {UPLOAD && <label className="round pick"><input type="file" accept="image/*" aria-label={t.pick} onChange={upload} /><Icon d={OPEN} /></label>}
          <button id="shutter" aria-label={t.shoot} disabled={!!error || !on} onClick={() => shoot()}><Ring p={p} /><b /></button>
          {many && <button className="round flip" aria-label={t.flip} onClick={() => openCamera(facing === 'user' ? 'environment' : 'user')}><Icon d={FLIP} /></button>}
        </> : mode === 'work' && <div className="round big"><Ring p={p ?? 0} />{now && <img src={now} alt="" />}</div>}
      </nav>
      {mode === 'work' && checking && !tag && !error && <p className="typed" role="status"><span>{t.checking}</span></p>}
      {mode === 'work' && !tag && !error && !checking && <Typed key={job.current} names={names} lang={lang} ready={load != null ? `${t.prepare} ${Math.round(load * 100)}%` : ''} />}
      {tag && mode !== 'live' && !photo && <Tag tag={tag} frame={frame()} text={lang === 'ja' ? `${tag.ja}のイラスト` : `Illustration of ${tag.en || tag.ja}`} />}
      {mode === 'work' && thumbs && <img className="pip" src={thumbs[0]} alt="" />}
      {mode === 'done' && <button className="pip" inert={about} aria-label={photo ? t.showArt : t.showPhoto} onClick={() => setPhoto(!photo)}><img src={thumbs[photo ? 1 : 0]} alt="" /></button>}
      <p className="hidden" role="status">{p != null ? `${Math.round(p * 10) * 10}%` : ''}</p>

      {about && <section id="about" role="dialog" aria-modal="true" aria-label={t.title} onKeyDown={(e) => e.key === 'Escape' && closeAbout()}>
        <div id="shade" onClick={closeAbout} />
        <div id="sheet">
          <h2>{t.title}</h2>
          <button ref={shut} id="shut" className="round" aria-label={t.shut} onClick={closeAbout}><Icon d={SHUT} /></button>
          <div id="lang" role="group">{[['en', 'English'], ['ja', '日本語']].map(([l, n]) => <button key={l} lang={l} aria-pressed={lang === l} onClick={() => pick(l)}>{n}</button>)}</div>
          <p className="concept">{t.concept}</p>
          <p>{t.privacy}</p>
          <h3>{t.credit}</h3>
          <ul>
            <li><a href="https://www.mako-bouzu.com" target="_blank" rel="noopener">makobouzu (Makoto Amano)</a></li>
            <li>{t.by}: <a href="https://www.irasutoya.com" target="_blank" rel="noopener">{lang === 'ja' ? 'いらすとや' : 'Irasutoya'}</a></li>
            <li>{t.ai}: {t.models}</li>
            <li><a href="https://github.com/makobouzu/Illustration-of-Whatever" target="_blank" rel="noopener">{t.code}</a></li>
          </ul>
        </div>
      </section>}
    </main>
  );
}
