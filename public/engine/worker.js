import * as ort from '/ort/ort.wasm.min.mjs';
import { Engine, Library } from './core.js';
import { Names, faces } from './names.js';
import { Eye, seal } from './eye.js';
import { plain } from './kinds.js';
import { stopped } from './stop.js';

ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;

const MODELS = { det: ['det8.onnx'], face: ['face.onnx'], enc: ['enc.onnx'], dec: ['dec2.onnx'], clip: ['clip4.onnx.0', 'clip4.onnx.1'] };
const TOTAL = 93e6, CACHE = 'whatever-models-3';
let ratio = 1, up = false, got = 0, // up は準備が済んだか。済んだ後にモデルを読み直しても、進み具合は出さない
  lib = null, engine = null, ready = null, titles = null;
// ふつうは別スレッドで動く。iPhone版では画面のないページの中で動くので、渡し先を engineOut で受け取る
// 使わない素材は、どの道から来ても画面に渡さない
const clean = (m) => (m.type !== 'piece' || !lib?.off ? m : m.piece.group ? { ...m, piece: { ...m.piece, group: m.piece.group.filter((p) => !lib.off[p.i]) } } : lib.off[m.piece.i] ? null : m);
const post = (m, t) => (self.engineOut ? self.engineOut(m) : self.postMessage(m, t)), send = (m) => { const c = clean(m); if (c) post(c); };

// 通信が切れたり、混雑で断られたりしたら、少し待ってやり直す。on には届いた量を知らせる
const rest = (ms) => new Promise((r) => setTimeout(r, ms)), short = (url) => url.split('?')[0].split('/').pop();
async function pull(url, on) {
  for (let t = 0; ; t++) {
    let n = 0, no = '';
    const stop = new AbortController(); let alarm = 0;
    const watch = () => { clearTimeout(alarm); alarm = setTimeout(() => stop.abort(), 20000); }; // 20秒なにも届かなければ、いったん切る
    try {
      watch(); const r = await fetch(url, { signal: stop.signal });
      if (!r.ok) { no = r.status; if (r.status < 500 && r.status !== 408 && r.status !== 429) t = 9; throw new Error(no); }
      const rd = r.body.getReader(), bits = [];
      for (;;) { watch(); const { done, value } = await rd.read(); if (done) break; bits.push(value); n += value.length; on?.(value.length); }
      const buf = new Uint8Array(n); let o = 0; for (const b of bits) { buf.set(b, o); o += b.length; } return buf;
    } catch (e) { on?.(-n); if (t >= 4) throw new Error(`${short(url)} ${no || 'network'}`); } finally { clearTimeout(alarm); }
    await rest(700 * 2 ** t);
  }
}
const words = async (url) => new TextDecoder().decode(await pull(url));
// 一度読んだ物は、端末のキャッシュに置く。モデルと、版の番号が付いた素材の表が対象
async function keep(name, url, on) {
  let c = null;
  try { c = await caches.open(name); const hit = await c.match(url); if (hit) return new Uint8Array(await hit.arrayBuffer()); } catch { c = null; }
  const buf = await pull(url, on); try { await c?.put(url, new Response(buf)); } catch {} return buf;
}
const part = (name) => keep(CACHE, `/models/${name}`, (n) => { got += n; if (!up) send({ type: 'load', p: Math.max(0, Math.min(0.99, got / TOTAL)) }); });
const mem = {};
async function bytes(key) {
  const ps = []; for (const f of MODELS[key]) ps.push(await part(f));
  if (ps.length === 1) return ps[0];
  const b = new Uint8Array(ps.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of ps) { b.set(p, o); o += p.length; } return b;
}
// 古いスマホでも落ちないよう、「分ける」と「照らし合わせる」のモデルを同時に開かない
async function session(key) {
  const drop = key === 'clip' ? ['det', 'face', 'enc', 'dec'] : ['clip'];
  for (const k of drop) if (mem[k]) { await mem[k].release(); mem[k] = null; }
  // 端末に置いたモデルが壊れていたら捨てて、次は読み直す
  try { return (mem[key] ??= await ort.InferenceSession.create(await bytes(key), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' })); } catch (e) { await caches.delete(CACHE).catch(() => {}); throw e; }
}
const run = {
  face: async (t) => { const r = await (await session('face')).run({ input: new ort.Tensor('float32', t, [1, 3, 640, 640]) }); return Object.fromEntries(Object.entries(r).map(([k, v]) => [k, v.data])); },
  det: async (t) => (await (await session('det')).run({ images: new ort.Tensor('float32', t, [1, 3, 640, 640]) })).output.data,
  enc: async (t) => (await (await session('enc')).run({ image: new ort.Tensor('float32', t, [1, 3, 1024, 1024]) })).emb,
  dec: async (emb, p, l, n) => { const r = await (await session('dec')).run({ emb, points: new ort.Tensor('float32', p, [n, 2, 2]), labels: new ort.Tensor('float32', l, [n, 2]) }); return { masks: r.masks.data, iou: r.iou.data }; },
  clip: async (t, n) => (await (await session('clip')).run({ image: new ort.Tensor('float32', t, [n, 3, 224, 224]) })).emb.data,
};

caches.keys().then((ks) => ks.filter((k) => k.startsWith('whatever-models') && k !== CACHE).forEach((k) => caches.delete(k))).catch(() => {});

// 素材の置き場所。大きな素材集は別のサーバー(R2など)に置き、その住所を渡す
async function open(remote) {
  let base = null, meta = null, bad = 'materials';
  for (const b of [remote, '/irasutoya']) {
    if (!b) continue;
    try { const m = JSON.parse(await words(`${b}/meta.json`)); if (m?.v === 2) { base = b; meta = m; break; } } catch (e) { if (b === remote) bad = e.message; }
  }
  if (!meta) throw new Error(bad);
  const q = `?${meta.built}`, shelf = `whatever-library-${meta.built}`, bin = async (u) => (await (u.includes('?') ? keep(shelf, u) : pull(u))).buffer;
  caches.keys().then((ks) => ks.filter((k) => k.startsWith('whatever-library') && k !== shelf).forEach((k) => caches.delete(k))).catch(() => {});
  const [rec, emb, thumb, proj, tag, note, front, con, cls, tags, pm] = await Promise.all([bin(`${base}/rec.bin${q}`), bin(`${base}/emb.bin${q}`), bin(`${base}/thumb.bin${q}`), bin(`${base}/proj.bin${q}`), bin(`${base}/tag.bin${q}`).catch(() => null), meta.note ? bin(`${base}/note.bin${q}`) : null, bin('/engine/front.bin'), bin('/engine/concepts.bin'), bin('/engine/classes.bin'), bin('/engine/tags.bin'), words('/engine/photo-mean.json').then(JSON.parse)]);
  const f = (b) => Float32Array.from(new Int8Array(b), (v) => v / 400);
  const R = new Uint32Array(rec);
  lib = new Library({ rec: R, emb: new Int8Array(emb), thumb: new Uint16Array(thumb), proj: new Float32Array(proj), tag: tag && new Uint32Array(tag), note: note && new Int8Array(note), front: f(front), tagEmb: f(tags), conceptEmb: f(con), classEmb: f(cls), photoMean: Float32Array.from(pm) });
  engine = new Engine(run, lib);
  titles = () => (lib.names ? null : keep(shelf, `${base}/names.json${q}`).then((b) => JSON.parse(new TextDecoder().decode(b))).then(async (l) => { const off = l.map(stopped); lib.mark(faces(l, new Uint32Array(await bin('/engine/faces.bin')))); try { const t = await words('/engine/eye.txt'); if (t.slice(0, t.indexOf('\n')) === `${l.length} ${seal(l)}`) lib.see(new Eye(t.split('\n').map((v, i) => (i && off[i - 1] ? '--0s' : v)).join('\n'))); } catch {} lib.ban(off); lib.names = new Names(l.map((t, i) => (off[i] ? '' : t))); }));
  const where = new Uint32Array(lib.n * 2); for (let i = 0; i < lib.n; i++) { where[i * 2] = R[i * 8 + 1]; where[i * 2 + 1] = R[i * 8 + 2]; }
  post({ type: 'library', base, built: meta.built, where }, [where.buffer]);
}
const load = (remote) => (ready ??= (async () => { await open(remote); for (const k of ['det', 'face', 'enc', 'dec', 'clip']) for (const f of MODELS[k]) await part(f); up = true; send({ type: 'ready' }); })().catch((e) => { ready = null; got = 0; throw e; }));

// 縮めた写真をサーバーのAIに見せ、写っている物の説明を受け取る。届かなければ、端末の中の判断だけで描く
async function choose(things, test) {
  if (!things.length || !lib.names) return null;
  try {
    const got = engine.shortlist(things, ratio), at = got.map((g) => g.at), body = JSON.stringify({ things: things.map((t, k) => ({ name: t.names[0], look: t.look, facing: t.facing, pose: t.pose, notes: lib.eye ? at[k].map((i) => lib.eye.note(i)) : [], from: got[k].from, titles: at[k].map((i) => plain(lib.names.list[i])), hues: at[k].map((i) => engine.hue(i)) })) });
    const r = await fetch('/api/choose', { method: 'POST', headers: { 'Content-Type': 'application/json', ...(test ? { 'X-Test': '1' } : {}) }, body, signal: AbortSignal.timeout(23000) }); if (!r.ok) return null;
    return (await r.json()).picks.map((p, k) => p && p.map((n) => at[k][n]));
  } catch { return null; }
}
// 並んだ窓や椅子など、同じ種類で色と大きさの近い物には、同じ素材を使う
function alike(things, picks) {
  if (!picks) return picks; const seen = [], size = (t) => (t.box[2] - t.box[0]) * (t.box[3] - t.box[1]);
  const close = (a, b) => { const f = (c) => (c?.length === 3 ? [...c].map((x) => parseInt(x, 16) * 17) : null), x = f(a.color?.[0]), y = f(b.color?.[0]); return !x || !y || Math.hypot(x[0] - y[0], x[1] - y[1], x[2] - y[2]) < 90; };
  things.forEach((t, k) => {
    const type = t.names[t.names.length - 1]; if (!picks[k]?.length || !/窓|椅子|イス|ソファ|照明|ライト|ランプ|街灯|机|テーブル|柱|棚|ドア|シャッター|信号|提灯|ポール|柵|便器|自動販売機/.test(type)) return;
    const o = seen.find((q) => q.type === type && close(q.t, t) && Math.max(size(q.t), size(t)) < Math.min(size(q.t), size(t)) * 4 && (q.t.box[3] - q.t.box[1]) / (q.t.box[2] - q.t.box[0]) / ((t.box[3] - t.box[1]) / (t.box[2] - t.box[0])) < 2.6 && (q.t.box[3] - q.t.box[1]) / (q.t.box[2] - q.t.box[0]) / ((t.box[3] - t.box[1]) / (t.box[2] - t.box[0])) > 0.38);
    if (o) { picks[k] = [picks[o.k][0], ...picks[k].filter((i) => i !== picks[o.k][0])].slice(0, 4); t.twin = o.t.twin = true; } else seen.push({ type, t, k });
  });
  return picks;
}
async function tell(jpeg, job, lang, test, remote) {
  if (!jpeg) return halt('fail', job);
  // 素材やモデルの読み込みを待たずに、すぐ写真を送る。名前は届いた分から画面に出す
  const list = load(remote).then(() => titles?.()), seen = [];
  try {
    const r = await fetch('/api/describe', { method: 'POST', headers: { 'Content-Type': 'image/jpeg', 'X-Lang': lang, ...(test ? { 'X-Test': '1' } : {}) }, body: jpeg, signal: AbortSignal.timeout(36000) }); if (r.status === 429 || r.status === 403) return halt('busy', job); if (!r.ok) return halt('fail', job, `describe ${r.status}`);
    const rd = r.body.getReader(), dec = new TextDecoder(); let rest = '', d = null;
    for (;;) {
      const { done, value } = await rd.read(); rest += done ? '\n' : dec.decode(value, { stream: true }); const lines = rest.split('\n'); rest = lines.pop();
      for (const l of lines) { if (!l.trim()) continue; const m = JSON.parse(l); if (m.seen) { seen.push({ ja: m.seen, en: m.seen }); send({ type: 'told', job, things: seen.slice() }); } else if (m.done) d = m.done; else if (m.no) return halt(m.no === 451 ? 'unfit' : m.no === 429 ? 'busy' : 'fail', job, `describe ${m.no}`); }
      if (done) break;
    }
    await list; if (!d) return halt('fail', job, 'describe empty');
    // 描く作業と並行して、素材選びのAIに候補を見せる
    d.picks = choose(d.things, test).then((p) => alike(d.things, p)); return d;
  } catch (e) { return halt('fail', job, String(e?.message ?? e)); }
}
// 写真を確かめられなかったときは、何も描かずに止まる
const halt = (why, job, message) => { send({ type: 'halt', why, job, message }); return new Promise(() => {}); };

self.onmessage = async ({ data: m }) => {
  try {
    // 見比べた結果を受け取って、差し替え、移動、消去、描き足しをする
    if (m.type === 'fix') {
      const emit = (e) => send(e.piece ? { ...e, job: m.job, title: lib.names.list[e.piece.i] } : { ...e, job: m.job });
      try { const picks = m.add.length ? await choose(m.add) : []; engine.revise(m.fix, m.add, picks ?? [], emit); } catch (e) { console.warn('revise', e); }
      send({ type: 'end', job: m.job });
    }
    if (m.type === 'load') await load(m.remote);
    if (m.type === 'run') { ratio = m.w / m.h; const told = tell(m.jpeg, m.job, m.lang, m.test, m.remote); await load(m.remote); await engine.process({ data: new Uint8ClampedArray(m.buf), w: m.w, h: m.h }, (e) => send(e.type === 'piece' && e.piece.group ? { ...e, job: m.job, titles: e.piece.group.map((p) => lib.names.list[p.i]) } : e.type === 'piece' && lib.names && (e.piece.layer === 2 || !e.piece.clip) ? { ...e, job: m.job, title: lib.names.list[e.piece.i] } : { ...e, job: m.job }), { told, picks: told.then((d) => d?.picks) }); }
  } catch (e) { send({ type: 'error', job: m.job, message: String(e?.message ?? e) }); }
};
