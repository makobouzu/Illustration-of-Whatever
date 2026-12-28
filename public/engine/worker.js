import * as ort from '/ort/ort.wasm.min.mjs';
import { Engine, Library, D } from './core.js';

ort.env.wasm.wasmPaths = '/ort/';
ort.env.wasm.numThreads = self.crossOriginIsolated ? Math.max(1, Math.min(4, (navigator.hardwareConcurrency || 2) - 1)) : 1;

const MODELS = { det: ['det.onnx'], enc: ['enc.onnx'], dec: ['dec2.onnx'], clip: ['clip.onnx.0', 'clip.onnx.1', 'clip.onnx.2', 'clip.onnx.3'] };
const TOTAL = 150.8e6, CACHE = 'whatever-models-2';
let got = 0, lib = null, engine = null, ready = null;
const send = (m) => self.postMessage(m);

async function get(url) {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${url} ${r.status}`);
  return r;
}
// モデルは一度だけ読み込み、端末のキャッシュに置く
async function part(name) {
  const url = `/models/${name}`;
  let c = null;
  try { c = await caches.open(CACHE); const hit = await c.match(url); if (hit) return new Uint8Array(await hit.arrayBuffer()); } catch { c = null; }
  const r = await get(url), rd = r.body.getReader(), bits = [];
  let n = 0;
  for (;;) { const { done, value } = await rd.read(); if (done) break; bits.push(value); n += value.length; got += value.length; send({ type: 'load', p: Math.min(0.99, got / TOTAL) }); }
  const buf = new Uint8Array(n); let o = 0; for (const b of bits) { buf.set(b, o); o += b.length; }
  try { await c?.put(url, new Response(buf)); } catch {}
  return buf;
}
const mem = {};
async function bytes(key) {
  const ps = []; for (const f of MODELS[key]) ps.push(await part(f));
  if (ps.length === 1) return ps[0];
  const b = new Uint8Array(ps.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of ps) { b.set(p, o); o += p.length; } return b;
}
// 古いスマホでも落ちないよう、「分ける」と「照らし合わせる」のモデルを同時に開かない
async function session(key) {
  const drop = key === 'clip' ? ['det', 'enc', 'dec'] : ['clip'];
  for (const k of drop) if (mem[k]) { await mem[k].release(); mem[k] = null; }
  return (mem[key] ??= await ort.InferenceSession.create(await bytes(key), { executionProviders: ['wasm'], graphOptimizationLevel: 'all' }));
}
const run = {
  det: async (t) => (await (await session('det')).run({ images: new ort.Tensor('float32', t, [1, 3, 640, 640]) })).output.data,
  enc: async (t) => (await (await session('enc')).run({ image: new ort.Tensor('float32', t, [1, 3, 1024, 1024]) })).emb,
  dec: async (emb, p, l, n) => { const r = await (await session('dec')).run({ emb, points: new ort.Tensor('float32', p, [n, 2, 2]), labels: new ort.Tensor('float32', l, [n, 2]) }); return { masks: r.masks.data, iou: r.iou.data }; },
  clip: async (t, n) => (await (await session('clip')).run({ image: new ort.Tensor('float32', t, [n, 3, 224, 224]) })).emb.data,
};

caches.keys().then((ks) => ks.filter((k) => k.startsWith('whatever-models') && k !== CACHE).forEach((k) => caches.delete(k))).catch(() => {});

async function open() {
  let base = '/irasutoya', meta = null;
  try { const r = await fetch(`${base}/meta.json`); if (r.ok) meta = await r.json(); } catch {}
  if (!meta) { base = '/sample'; meta = await (await get(`${base}/meta.json`)).json(); }
  const [emb, th, con, pm, cls] = await Promise.all([
    get(`${base}/emb.bin`).then((r) => r.arrayBuffer()), get(`${base}/thumb.bin`).then((r) => r.arrayBuffer()),
    get('/engine/concepts.bin').then((r) => r.arrayBuffer()), get('/engine/photo-mean.json').then((r) => r.json()), get('/engine/classes.bin').then((r) => r.arrayBuffer()),
  ]);
  lib = new Library(meta, new Int8Array(emb), new Uint16Array(th), Float32Array.from(new Int8Array(con), (v) => v / 400), Float32Array.from(pm), Float32Array.from(new Int8Array(cls), (v) => v / 400));
  engine = new Engine(run, lib);
  send({ type: 'library', base, items: meta.items.map(({ f, ja, en }) => ({ f, ja, en })) });
}
const load = () => (ready ??= (async () => { await open(); for (const k of ['det', 'enc', 'dec', 'clip']) for (const f of MODELS[k]) await part(f); send({ type: 'ready' }); })().catch((e) => { ready = null; got = 0; throw e; }));

self.onmessage = async ({ data: m }) => {
  try {
    if (m.type === 'load') await load();
    if (m.type === 'run') { await load(); await engine.process({ data: new Uint8ClampedArray(m.buf), w: m.w, h: m.h }, (e) => send({ ...e, job: m.job })); }
  } catch (e) { send({ type: 'error', job: m.job, message: String(e?.message ?? e) }); }
};
