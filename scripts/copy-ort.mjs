import { mkdirSync, copyFileSync } from 'node:fs';
mkdirSync('public/ort', { recursive: true });
for (const f of ['ort.wasm.min.mjs', 'ort-wasm-simd-threaded.mjs', 'ort-wasm-simd-threaded.wasm'])
  copyFileSync(`node_modules/onnxruntime-web/dist/${f}`, `public/ort/${f}`);
