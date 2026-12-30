// iPhone版の中で動く、絵を描くだけのページ。ボタンや文字は Swift 側(SwiftUI)が受け持つ。
// Swift とは tell(名前, 値) と window.app の関数だけでやり取りする
const native = (m) => window.webkit.messageHandlers.whatever.postMessage(m);
const tell = (type, value = null) => native({ type, value });
const shot = document.getElementById('shot'), art = document.getElementById('art');

// 端末の中のページでは使えない保存場所。モデルはアプリに入っているので、なくてよい
if (!('caches' in window)) window.caches = { open: async () => { throw new Error('none'); }, keys: async () => [], delete: async () => false };

// サーバーへの問い合わせは Swift に任せる。返事は届いた分から渡してもらう
const calls = new Map(), plain = window.fetch.bind(window); let count = 0;
const pack = (buf) => { const u = new Uint8Array(buf); let s = ''; for (let i = 0; i < u.length; i += 32768) s += String.fromCharCode(...u.subarray(i, i + 32768)); return btoa(s); };
window.fetch = async (url, opt = {}) => {
  if (typeof url !== 'string' || !url.startsWith('/api/')) return plain(url, opt);
  const id = ++count, body = new Response(opt.body), headers = Object.fromEntries(new Headers(opt.headers));
  headers['content-type'] ??= body.headers.get('content-type') ?? 'application/octet-stream';
  const data = pack(await body.arrayBuffer());
  return new Promise((ok, no) => {
    let out = null; const stream = new ReadableStream({ start: (c) => { out = c; } }), end = () => { calls.delete(id); };
    const fail = (why) => { end(); const e = new Error(why); try { out.error(e); } catch {} no(e); };
    opt.signal?.addEventListener('abort', () => { native({ type: 'cancel', value: id }); fail('timeout'); }, { once: true });
    calls.set(id, { head: (status) => ok(new Response(stream, { status })), data: (b) => out.enqueue(Uint8Array.from(atob(b), (c) => c.charCodeAt(0))), done: () => { end(); try { out.close(); } catch {} }, fail });
    native({ type: 'fetch', value: { id, path: url, headers, body: data } });
  });
};

// 頭脳は別スレッドにせず、このページの中で動かす。止めるときは Swift がページごと開き直す
let post = null;
const start = () => {
  const w = { onmessage: null, onerror: null, terminate() {} };
  window.engineOut = (data) => setTimeout(() => w.onmessage?.({ data }), 0);
  const ready = import('/engine/worker.js').then(() => { post ??= self.onmessage; self.onmessage = null; }).catch((e) => { w.onerror?.(e); throw e; });
  w.postMessage = (data) => ready.then(() => post({ data })); return w;
};

try {
  const { studio } = await import('/engine/studio.js');
  const s = studio({ canvas: art, shot, start, on: (type, v) => { if (type === 'start') { show(false); fit(); } if (type === 'now') return draw(v); tell(type, v); } });
  // いま描いている素材を、小さくして Swift に渡す。間に合わなかった分は飛ばす
  let last = 0; const small = document.createElement('canvas');
  const draw = async (src) => {
    const n = ++last; if (!src) return tell('now');
    try { const im = new Image(); im.src = src; await im.decode(); if (n !== last) return; const k = 120 / Math.max(im.naturalWidth, im.naturalHeight); small.width = Math.max(1, Math.round(im.naturalWidth * k)); small.height = Math.max(1, Math.round(im.naturalHeight * k)); small.getContext('2d').drawImage(im, 0, 0, small.width, small.height); tell('now', small.toDataURL('image/png')); } catch {}
  };
  const show = (photo) => { shot.hidden = !photo && done; art.hidden = photo; };
  let done = false;
  // 絵の置き方。ふだんは画面いっぱい、撮った後に画面を回して形が大きく違うときは、全体が見えるようにする(Studio.swift の frame と同じ)
  const fit = () => { const off = innerWidth / innerHeight / (art.width / art.height), whole = Math.max(off, 1 / off) > 1.25; for (const c of [shot, art]) c.style.objectFit = whole ? 'contain' : 'cover'; return (whole ? Math.min : Math.max)(innerWidth / art.width, innerHeight / art.height); };
  addEventListener('resize', fit);
  const jpeg = (c, type, q) => new Promise((ok) => c.toBlob(async (b) => ok(pack(await b.arrayBuffer())), type, q));
  window.app = {
    warm: () => s.warm(),
    // 写真は Swift が /photo に置く
    shoot: async (n, lang) => {
      try { done = false; const im = new Image(); im.src = `/photo?${n}`; await im.decode(); await s.shoot(im, { sw: im.naturalWidth, sh: im.naturalHeight, lang }); } catch (e) { tell('error', 'photo'); }
    },
    report: async (why) => tell('reported', await s.report(why)),
    show: (photo) => { done = true; show(photo); },
    touch: (x, y) => { const k = fit(); tell('touch', s.at((x - (innerWidth - art.width * k) / 2) / (art.width * k), (y - (innerHeight - art.height * k) / 2) / (art.height * k))); },
    // 保存用に、絵と写真を渡す
    save: async () => tell('files', { art: await jpeg(art, 'image/png'), photo: await jpeg(shot, 'image/jpeg', 0.92) }),
    head: (id, status) => calls.get(id)?.head(status), data: (id, b) => calls.get(id)?.data(b), done: (id) => calls.get(id)?.done(), fail: (id) => calls.get(id)?.fail('network'),
  };
  tell('open');
} catch (e) { tell('broken', String(e?.message ?? e)); }
