import { readFileSync } from 'node:fs';
import ort from 'onnxruntime-node';
const M = 'public/models/';
export async function clipRunner() {
  const buf = Buffer.concat([0, 1, 2, 3].map((i) => readFileSync(`${M}clip.onnx.${i}`)));
  const s = await ort.InferenceSession.create(buf);
  return async (t, n) => (await s.run({ image: new ort.Tensor('float32', t, [n, 3, 224, 224]) })).emb.data;
}
export async function samRunner() {
  const e = await ort.InferenceSession.create(M + 'enc.onnx'), d = await ort.InferenceSession.create(M + 'dec.onnx');
  return {
    enc: async (t) => (await e.run({ image: new ort.Tensor('float32', t, [1, 3, 1024, 1024]) })).emb,
    dec: async (emb, p, n) => { const r = await d.run({ emb, points: new ort.Tensor('float32', p, [n, 1, 2]) }); return { masks: r.masks.data, iou: r.iou.data }; },
  };
}
export function conceptEmb() {
  const names = JSON.parse(readFileSync('public/engine/concepts.json')), b = readFileSync('public/engine/concepts.bin');
  return { names, emb: Float32Array.from(new Int8Array(b.buffer, b.byteOffset, b.length), (v) => v / 400) };
}
