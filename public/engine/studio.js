// 写真から絵ができるまでを受け持つ。画面の部品には触らず、進み具合は on(名前, 値) で知らせる。
// Web版の画面(app/Whatever.js)と、iPhone版(ios/)の両方から使う
import { tint, plane } from './areas.js';
import { dye } from './dye.js';

export const LONG = 1024, OUT = 1920;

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

// canvas は絵、shot は写真を描く場所。start は頭脳(worker.js)の動かし方で、ふつうは別スレッドで動かす
export function studio({ canvas: c1, shot: c2, remote = '', test = false, on: tell, start = () => new Worker('/engine/worker.js', { type: 'module' }) }) {
  const ref = (current) => ({ current }), canvas = ref(c1), shot = ref(c2), worker = ref(null), hits = ref([]), alarm = ref(0), busy = ref(false), layers = ref([]), spare = ref(null), job = ref(0), place = ref(null), chain = ref(Promise.resolve()), images = ref(new Map());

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
    const w = start();
    w.onmessage = ({ data: m }) => {
      watch();
      if (m.job !== undefined && m.job !== job.current) return;
      if (m.type === 'library') place.current = m;
      else if (m.type === 'load') tell('load', m.p);
      else if (m.type === 'ready') tell('load', null);
      else if (m.type === 'told') tell('names', m.things);
      else if (m.type === 'scan') tell('step', (m.done / m.total) * 0.6);
      else if (m.type === 'progress') tell('step', 0.6 + (m.done / m.total) * 0.4);
      else if (m.type === 'piece') add(m.piece, m.job, m.title, m.titles, m.instead);
      else if (m.type === 'gone') chain.current = chain.current.then(() => { if (m.job === job.current) erase(m.order); }).catch(() => {});
      else if (m.type === 'done') chain.current = chain.current.then(async () => { if (m.job !== job.current) return; const f = m.notes && (await compare(m.notes, m.job)); if (m.job !== job.current) return; if (f?.unfit) return broke('unfit'); if (f && (f.fix.length || f.add.length)) w.postMessage({ type: 'fix', job: m.job, ...f }); else finish(); }).catch(() => broke());
      else if (m.type === 'end') chain.current = chain.current.then(() => { if (m.job === job.current) finish(); }).catch(() => broke());
      else if (m.type === 'halt') broke(m.why, m.message);
      else if (m.type === 'error') fail(m.message);
    };
    w.onerror = (e) => fail(e.message || 'worker');
    return (worker.current = w);
  };
  // 撮る前の先読みでつまずいても、画面には出さない。撮ったときに、もう一度読む
  const fail = (message) => { if (busy.current) return broke('fail', message); console.warn('load', message); worker.current?.terminate(); worker.current = null; tell('load', null); };
  const broke = (why = 'fail', message = '') => { job.current++; worker.current?.terminate(); worker.current = null; busy.current = false; tell('load', null); tell('names', []); tell('tag', null); tell('checking', false); clearTimeout(alarm.current); tell('cause', message); tell('error', why); };
  // 届いた順に1枚ずつ、写真の上へ貼っていく
  const add = (p, id, title, titles, instead) => {
    // 街並みや人混みは、数列ぶんをまとめて1枚として重ねる
    const im = p.group ? Promise.all(p.group.map((q) => image(q.i))) : image(p.i);
    chain.current = chain.current.then(async () => {
      let i = await im; const c = canvas.current;
      if (id !== job.current || !i || !c) return;
      if (p.dye && !p.group && !p.fill) i = inked(i, p.dye);
      const k = OUT / LONG; if (instead) erase(instead, true);
      if (title) { const h = { ja: title.replace(/の?イラスト/g, ''), en: p.en, x: (p.x * k) / c.width, y: (p.y * k) / c.height, w: (p.w * k) / c.width, h: (p.h * k) / c.height, z: p.order }; hits.current.push(h); if (p.layer === 2) tell('tag', h); }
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
      tell('now', i.src);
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
      tell('tag', null); tell('names', []); tell('checking', true);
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
      const r = await fetch('/api/review', { method: 'POST', body: f, headers: test ? { 'X-Test': '1' } : {}, signal: AbortSignal.timeout(32000) }); return r.ok ? await r.json() : null;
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
    busy.current = false; clearTimeout(alarm.current); tell('checking', false); tell('done', small(c));
  };

  const small = (c) => {
    const k = 480 / Math.max(c.width, c.height), o = Object.assign(document.createElement('canvas'), { width: Math.round(c.width * k), height: Math.round(c.height * k) });
    o.getContext('2d').drawImage(c, 0, 0, o.width, o.height); return o.toDataURL('image/jpeg', 0.85);
  };


  // 写真(映像、画像、canvas)を1枚受け取って描き始める。a は仕上がりの縦横比
  const shoot = async (v, { sw, sh, a = sw / sh, mirror = false, lang = 'en' }) => {
    const w = Math.round(a >= 1 ? LONG : LONG * a), h = Math.round(a >= 1 ? LONG / a : LONG);
    const c = shot.current, o = canvas.current; o.width = c.width = Math.round((w * OUT) / LONG); o.height = c.height = Math.round((h * OUT) / LONG);
    const g = c.getContext('2d'), k = Math.max(c.width / sw, c.height / sh);
    if (mirror) { g.translate(c.width, 0); g.scale(-1, 1); }
    g.drawImage(v, (c.width - sw * k) / 2, (c.height - sh * k) / 2, sw * k, sh * k);
    const tiny = Object.assign(document.createElement('canvas'), { width: w, height: h }).getContext('2d', { willReadFrequently: true });
    tiny.imageSmoothingQuality = 'high'; tiny.drawImage(c, 0, 0, w, h);
    const px = tiny.getImageData(0, 0, w, h);
    job.current++; busy.current = true; chain.current = Promise.resolve(); layers.current = []; hits.current = []; tell('start', small(c));
    // 説明用に送るのは、長辺768pxまで縮めた写真だけ
    const id = job.current, s = 768 / LONG, mini = Object.assign(document.createElement('canvas'), { width: Math.round(w * s), height: Math.round(h * s) }), m = mini.getContext('2d');
    m.imageSmoothingQuality = 'high'; m.drawImage(c, 0, 0, mini.width, mini.height);
    const jpeg = await new Promise((ok) => mini.toBlob(ok, 'image/jpeg', 0.75));
    if (id === job.current) engine().postMessage({ type: 'run', remote, job: id, buf: px.data.buffer, w, h, jpeg, lang, test }, [px.data.buffer]);
  };
  return {
    shoot,
    // 素材とモデルを、先に読んでおく
    warm: () => engine().postMessage({ type: 'load', remote }),
    // 同じ写真でもう一度描く
    again: (lang) => { const c = shot.current, o = sheet(c); o.getContext('2d').drawImage(c, 0, 0); return shoot(o, { sw: o.width, sh: o.height, lang }); },
    stop: () => { job.current++; busy.current = false; clearTimeout(alarm.current); worker.current?.terminate(); worker.current = null; },
    // 絵の中の位置(0〜1)にある、いちばん手前の素材
    // できた絵を報告する。送るのは理由と、使った素材の題名だけ
    report: async (why) => { try { const r = await fetch('/api/report', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ why, used: [...new Set(hits.current.map((h) => h.ja))].slice(0, 80) }), signal: AbortSignal.timeout(15000) }); return r.ok; } catch { return false; } },
    at: (x, y) => hits.current.filter((h) => Math.abs(x - h.x) < h.w / 2 && Math.abs(y - h.y) < h.h / 2).sort((a, b) => b.z - a.z || a.w * a.h - b.w * b.h)[0] ?? null,
  };
}
