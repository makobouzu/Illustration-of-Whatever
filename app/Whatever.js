'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TEXT, nameOf } from './text';

const LONG = 1024, OUT = 1536;

export default function Whatever() {
  const [lang, setLang] = useState('en');
  const [mode, setMode] = useState('idle'); // idle live work done
  const [error, setError] = useState(null);
  const [load, setLoad] = useState(null);
  const [step, setStep] = useState(null);
  const [names, setNames] = useState([]);
  const [picked, setPicked] = useState(null);
  const [facing, setFacing] = useState('environment');
  const [base, setBase] = useState('/sample');
  const video = useRef(null), canvas = useRef(null), frame = useRef(null), file = useRef(null), stream = useRef(null), worker = useRef(null);
  const job = useRef(0), items = useRef([]), baseRef = useRef('/sample'), pieces = useRef([]), chain = useRef(Promise.resolve()), images = useRef(new Map()), scale = useRef(1);
  const t = TEXT[lang];

  useEffect(() => {
    let l = null; try { l = localStorage.getItem('lang'); } catch {}
    if (l === 'ja' || l === 'en') setLang(l);
  }, []);
  useEffect(() => { document.documentElement.lang = lang; }, [lang]);

  const closeCamera = useCallback(() => { stream.current?.getTracks().forEach((k) => k.stop()); stream.current = null; }, []);
  useEffect(() => () => { closeCamera(); worker.current?.terminate(); }, [closeCamera]);

  const image = (f) => {
    if (!images.current.has(f)) images.current.set(f, new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.onerror = () => ok(null); i.src = `${baseRef.current}/img/${f}.webp`; }));
    return images.current.get(f);
  };

  const engine = () => {
    if (worker.current) return worker.current;
    const w = new Worker('/engine/worker.js', { type: 'module' });
    w.onmessage = ({ data: m }) => {
      if (m.job !== undefined && m.job !== job.current) return;
      if (m.type === 'library') { items.current = m.items; baseRef.current = m.base; setBase(m.base); }
      else if (m.type === 'load') setLoad(Math.round(m.p * 100));
      else if (m.type === 'ready') setLoad(null);
      else if (m.type === 'scan') setStep(null);
      else if (m.type === 'progress') setStep([m.done, m.total]);
      else if (m.type === 'piece') add(m.piece, m.job);
      else if (m.type === 'done') chain.current = chain.current.then(() => { if (m.job === job.current) setMode('done'); });
      else if (m.type === 'error') { setLoad(null); setError('fail'); if (m.job !== undefined) setMode('idle'); }
    };
    w.onerror = () => { worker.current = null; setLoad(null); setError('fail'); setMode('idle'); };
    return (worker.current = w);
  };

  // 届いた順に1枚ずつ紙に置く
  const add = (p, id) => {
    const im = image(items.current[p.i].f);
    chain.current = chain.current.then(async () => {
      const i = await im, c = canvas.current;
      if (id !== job.current || !i || !c) return;
      const g = c.getContext('2d'), k = scale.current;
      g.save(); g.translate(p.x * k, p.y * k); g.rotate(p.rot); if (p.flip) g.scale(-1, 1);
      g.drawImage(i, (-p.w / 2) * k, (-p.h / 2) * k, p.w * k, p.h * k); g.restore();
      pieces.current.push(p);
      if (p.named) { setNames((n) => (n.includes(p.i) ? n : [...n, p.i])); await new Promise((r) => setTimeout(r, 40)); }
    });
  };

  const openCamera = async (face = facing) => {
    setError(null); closeCamera(); engine().postMessage({ type: 'load' });
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: face, width: { ideal: 1280 }, height: { ideal: 960 } } });
      stream.current = s; setFacing(face); setPicked(null); setNames([]); setMode('live');
      video.current.srcObject = s; await video.current.play().catch(() => {});
    } catch { setError('denied'); setMode('idle'); }
  };

  const start = (src, sw, sh, mirror) => {
    const r = frame.current.getBoundingClientRect(), a = r.width / r.height;
    const w = Math.round(a >= 1 ? LONG : LONG * a), h = Math.round(a >= 1 ? LONG / a : LONG);
    const c = document.createElement('canvas'); c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }), k = Math.max(w / sw, h / sh);
    g.fillStyle = '#fff'; g.fillRect(0, 0, w, h);
    if (mirror) { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(src, (w - sw * k) / 2, (h - sh * k) / 2, sw * k, sh * k);
    const px = g.getImageData(0, 0, w, h);
    const o = canvas.current; scale.current = OUT / LONG; o.width = Math.round(w * scale.current); o.height = Math.round(h * scale.current);
    const og = o.getContext('2d'); og.fillStyle = '#fff'; og.fillRect(0, 0, o.width, o.height);
    job.current++; pieces.current = []; chain.current = Promise.resolve();
    setNames([]); setPicked(null); setStep(null); setError(null); setMode('work'); closeCamera();
    engine().postMessage({ type: 'run', job: job.current, buf: px.data.buffer, w, h }, [px.data.buffer]);
  };
  const shoot = () => { const v = video.current; if (v.videoWidth) start(v, v.videoWidth, v.videoHeight, facing === 'user'); };
  const choose = async (e) => {
    const f = e.target.files?.[0]; e.target.value = '';
    if (!f) return;
    try { const b = await createImageBitmap(f, { imageOrientation: 'from-image' }); start(b, b.width, b.height, false); b.close(); } catch { setError('fail'); }
  };
  const cancel = () => { job.current++; worker.current?.terminate(); worker.current = null; setLoad(null); setMode('idle'); setNames([]); };
  const save = () => canvas.current.toBlob(async (b) => {
    const f = new File([b], 'illustration-of-whatever.png', { type: 'image/png' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); } catch {} return; }
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');

  // 触れた場所のいちばん上にある1枚を探す
  const touch = (e) => {
    if (mode !== 'done') return;
    const r = canvas.current.getBoundingClientRect(), k = canvas.current.width / r.width / scale.current;
    const x = (e.clientX - r.left) * k, y = (e.clientY - r.top) * k;
    for (let n = pieces.current.length - 1; n >= 0; n--) {
      const p = pieces.current[n], dx = x - p.x, dy = y - p.y, c = Math.cos(p.rot), s = Math.sin(p.rot);
      if (Math.abs(dx * c + dy * s) < p.w / 2 && Math.abs(-dx * s + dy * c) < p.h / 2) { setPicked(p.named ? p.i : null); return; }
    }
    setPicked(null);
  };

  const last = mode === 'work' ? names[names.length - 1] : picked;
  const title = last == null ? t.title : nameOf(items.current[last], lang);
  const status = mode !== 'work' ? null : load != null ? t.load(load) : step ? t.match(step[0], step[1]) : t.look;
  const swap = () => { const l = lang === 'en' ? 'ja' : 'en'; setLang(l); try { localStorage.setItem('lang', l); } catch {} };

  return (
    <main>
      <h1>{title}</h1>
      <div className="frame" ref={frame}>
        <video ref={video} playsInline muted className={facing === 'user' ? 'mirror' : ''} hidden={mode !== 'live'} />
        <canvas ref={canvas} hidden={mode !== 'work' && mode !== 'done'} onClick={touch} />
        {mode === 'idle' && <p>{error ? t[error] : t.intro}</p>}
      </div>
      <div className="caption" aria-live="polite">
        {mode === 'idle' && <p>{t.privacy}</p>}
        {mode === 'live' && <p>{load != null ? t.load(load) : t.live}</p>}
        {mode === 'work' && <p>{status}</p>}
        {mode === 'done' && <ul>{names.map((i) => <li key={i}><button aria-pressed={picked === i} onClick={() => setPicked(i)}>{nameOf(items.current[i], lang)}</button></li>)}</ul>}
      </div>
      <div className="controls">
        {mode === 'idle' && <><button className="main" onClick={() => openCamera()}>{t.open}</button><button onClick={() => file.current.click()}>{t.pick}</button></>}
        {mode === 'live' && <><button className="main" onClick={shoot}>{t.shoot}</button><button onClick={() => openCamera(facing === 'user' ? 'environment' : 'user')}>{t.flip}</button></>}
        {mode === 'work' && <button onClick={cancel}>{t.stop}</button>}
        {mode === 'done' && <><button className="main" onClick={() => openCamera()}>{t.again}</button><button onClick={save}>{t.save}</button></>}
      </div>
      <input ref={file} type="file" accept="image/*" hidden onChange={choose} />
      <footer><span>makobouzu (Makoto Amano)<br />{base === '/sample' ? 'Illustrations: OpenMoji, CC BY-SA 4.0' : 'Illustrations: いらすとや'}</span><button onClick={swap}>{t.lang}</button></footer>
    </main>
  );
}
