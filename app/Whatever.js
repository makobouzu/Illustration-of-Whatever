'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TEXT } from './text';

const LONG = 1024, OUT = 1536;
const REMOTE = process.env.NEXT_PUBLIC_MATERIALS_URL || ''; // 素材集を別のサーバーに置くときの住所
const Icon = ({ d }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const FLIP = 'M5 10a7.4 7.4 0 0 1 13.4-2M19 14a7.4 7.4 0 0 1-13.4 2M19.2 3.8v4.6h-4.6M4.8 20.2v-4.6h4.6';
const SAVE = 'M12 15V3.5M8 7l4-4 4 4M8 9.5H5.5v11h13v-11H16', SHUT = 'M7 7l10 10M17 7L7 17';

// 面の形の型紙。1マス広げて、隣の面との隙間をなくす
function stencil({ bits, w, h }) {
  const c = Object.assign(document.createElement('canvas'), { width: w, height: h }), g = c.getContext('2d'), d = g.createImageData(w, h);
  const at = (x, y) => x >= 0 && y >= 0 && x < w && y < h && (bits[(y * 256 + x) >>> 5] >>> ((y * 256 + x) & 31)) & 1;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (at(x, y) || at(x - 1, y) || at(x + 1, y) || at(x, y - 1) || at(x, y + 1)) d.data[(y * w + x) * 4 + 3] = 255;
  g.putImageData(d, 0, 0); return c;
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
  const [lib, setLib] = useState(null); // { base }
  const [now, setNow] = useState(null); // いま置いた1枚
  const video = useRef(null), shot = useRef(null), canvas = useRef(null), stream = useRef(null), worker = useRef(null), shut = useRef(null), info = useRef(null);
  const job = useRef(0), place = useRef(null), chain = useRef(Promise.resolve()), images = useRef(new Map()), ask = useRef(0);
  const t = TEXT[lang];

  const closeCamera = useCallback(() => { ask.current++; stream.current?.getTracks().forEach((k) => k.stop()); stream.current = null; setOn(false); }, []);

  // まとめたファイルの中から、使う1枚の範囲だけを読む
  const image = (i) => {
    if (!images.current.has(i)) images.current.set(i, (async () => {
      try {
        const { base, built, where } = place.current, at = where[i * 2], len = where[i * 2 + 1] & 1048575, n = String(where[i * 2 + 1] >>> 20).padStart(2, '0');
        const r = await fetch(`${base}/pack-${n}.bin?${built}`, { headers: { Range: `bytes=${at}-${at + len - 1}` } });
        if (!r.ok) return null;
        let b = await r.arrayBuffer(); if (r.status === 200) b = b.slice(at, at + len); // 範囲指定に応じないサーバー
        const img = new Image(); img.src = URL.createObjectURL(new Blob([b], { type: 'image/webp' })); await img.decode(); return img;
      } catch { images.current.delete(i); return null; }
    })());
    return images.current.get(i);
  };

  const engine = () => {
    if (worker.current) return worker.current;
    const w = new Worker('/engine/worker.js', { type: 'module' });
    w.onmessage = ({ data: m }) => {
      if (m.job !== undefined && m.job !== job.current) return;
      if (m.type === 'library') { place.current = m; setLib({ base: m.base }); }
      else if (m.type === 'load') setLoad(m.p);
      else if (m.type === 'ready') setLoad(null);
      else if (m.type === 'scan') setStep((m.done / m.total) * 0.6);
      else if (m.type === 'progress') setStep(0.6 + (m.done / m.total) * 0.4);
      else if (m.type === 'piece') add(m.piece, m.job);
      else if (m.type === 'done') chain.current = chain.current.then(() => { if (m.job === job.current) finish(); });
      else if (m.type === 'error') broke();
    };
    w.onerror = broke;
    return (worker.current = w);
  };
  const broke = () => { job.current++; worker.current?.terminate(); worker.current = null; setLoad(null); setError('fail'); };

  // 届いた順に1枚ずつ、写真の上へ貼っていく
  const add = (p, id) => {
    const im = image(p.i);
    chain.current = chain.current.then(async () => {
      const i = await im, c = canvas.current;
      if (id !== job.current || !i || !c) return;
      const k = OUT / LONG, to = p.clip ? Object.assign(document.createElement('canvas'), { width: c.width, height: c.height }) : c, g = to.getContext('2d');
      g.save(); g.translate(p.x * k, p.y * k); g.rotate(p.rot); if (p.flip) g.scale(-1, 1);
      g.drawImage(i, (-p.w / 2) * k, (-p.h / 2) * k, p.w * k, p.h * k); g.restore();
      if (p.clip) { g.globalCompositeOperation = 'destination-in'; g.imageSmoothingQuality = 'high'; g.drawImage(stencil(p.clip), 0, 0, c.width, c.height); c.getContext('2d').drawImage(to, 0, 0); }
      setNow(i.src);
      await new Promise((r) => setTimeout(r, p.named ? 140 : 60));
    });
  };
  // 完成した絵に写真は残さない。隙間は白い紙にする
  const finish = () => {
    const c = canvas.current, g = c.getContext('2d');
    g.globalCompositeOperation = 'destination-over'; g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.globalCompositeOperation = 'source-over';
    setNow(null); setMode('done');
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
    // 別のアプリから戻ったとき、止まったカメラを開き直す
    const back = () => { const k = stream.current?.getVideoTracks()[0]; if (!document.hidden && k && k.readyState === 'ended') openCamera(k.getSettings().facingMode || 'environment'); };
    document.addEventListener('visibilitychange', back);
    return () => { document.removeEventListener('visibilitychange', back); closeCamera(); worker.current?.terminate(); worker.current = null; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { document.documentElement.lang = lang; document.title = TEXT[lang].title; }, [lang]);
  useEffect(() => { if (about) shut.current?.focus(); }, [about]);
  const closeAbout = () => { setAbout(false); info.current?.focus(); };
  const pick = (l) => { setLang(l); try { localStorage.setItem('lang', l); } catch {} };

  const shoot = () => {
    const v = video.current, sw = v.videoWidth, sh = v.videoHeight;
    if (!on || !sw) return;
    const a = innerWidth / innerHeight, w = Math.round(a >= 1 ? LONG : LONG * a), h = Math.round(a >= 1 ? LONG / a : LONG);
    const c = shot.current; c.width = w; c.height = h;
    const g = c.getContext('2d', { willReadFrequently: true }), k = Math.max(w / sw, h / sh);
    if (facing === 'user') { g.translate(w, 0); g.scale(-1, 1); }
    g.drawImage(v, (w - sw * k) / 2, (h - sh * k) / 2, sw * k, sh * k);
    const px = g.getImageData(0, 0, w, h), o = canvas.current;
    o.width = Math.round((w * OUT) / LONG); o.height = Math.round((h * OUT) / LONG);
    job.current++; chain.current = Promise.resolve();
    setStep(0); setMode('work'); closeCamera();
    engine().postMessage({ type: 'run', remote: REMOTE, job: job.current, buf: px.data.buffer, w, h }, [px.data.buffer]);
  };
  const cancel = () => { job.current++; worker.current?.terminate(); worker.current = null; setLoad(null); openCamera(facing); };
  const save = () => canvas.current.toBlob(async (b) => {
    const f = new File([b], 'illustration-of-whatever.png', { type: 'image/png' });
    if (matchMedia('(pointer: coarse)').matches && navigator.canShare?.({ files: [f] })) { try { await navigator.share({ files: [f] }); return; } catch (e) { if (e.name === 'AbortError') return; } }
    const a = document.createElement('a'); a.href = URL.createObjectURL(b); a.download = f.name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 5000);
  }, 'image/png');

  const p = load != null ? load : mode === 'work' ? step : null;
  const material = lib && lib.base !== '/sample' ? (lang === 'ja' ? 'いらすとや' : 'Irasutoya') : 'OpenMoji';

  return (
    <main>
      <video ref={video} playsInline muted className={facing === 'user' ? 'mirror' : ''} hidden={mode !== 'live'} />
      <canvas ref={shot} hidden={mode !== 'work'} />
      <canvas ref={canvas} hidden={mode === 'live'} />

      <header inert={about}>
        {mode === 'live' ? <i /> : <button className="round" aria-label={mode === 'work' ? t.stop : t.back} onClick={mode === 'work' ? cancel : () => openCamera(facing)}><Icon d={SHUT} /></button>}
        <h1>{t.title}</h1>
        <button ref={info} className="round" aria-label={t.about} onClick={() => setAbout(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 10.5v7" /><path d="M12 6.5v.01" strokeWidth="3" /></svg></button>
      </header>

      {error && <div className="message" role="alert"><p>{t[error]}</p><button onClick={() => openCamera(facing)}>{t.retry}</button></div>}

      <nav inert={about}>
        <button id="shutter" aria-label={mode === 'done' ? t.save : t.shoot} disabled={mode === 'work' || !!error || (mode === 'live' && !on)} onClick={mode === 'done' ? save : shoot}>
          <svg className="ring" viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="37" />{p != null && <circle className="run" cx="40" cy="40" r="37" pathLength="1" strokeDasharray={`${p} 1`} />}</svg>
          {mode === 'done' ? <Icon d={SAVE} /> : mode === 'live' ? <b /> : now && <img src={now} alt="" />}
        </button>
        {mode === 'live' && many ? <button className="round flip" aria-label={t.flip} onClick={() => openCamera(facing === 'user' ? 'environment' : 'user')}><Icon d={FLIP} /></button> : null}
      </nav>
      <p className="hidden" role="status">{p != null ? `${Math.round(p * 10) * 10}%` : ''}</p>

      {about && <section id="about" role="dialog" aria-modal="true" aria-label={t.title} onKeyDown={(e) => e.key === 'Escape' && closeAbout()}>
        <div id="shade" onClick={closeAbout} />
        <div id="sheet">
          <h2>{t.title}</h2>
          <button ref={shut} id="shut" className="round" aria-label={t.shut} onClick={closeAbout}><Icon d={SHUT} /></button>
          <div id="lang" role="group">{[['en', 'English'], ['ja', '日本語']].map(([l, n]) => <button key={l} lang={l} aria-pressed={lang === l} onClick={() => pick(l)}>{n}</button>)}</div>
          <p>{t.concept(material)}</p>
          <p>{t.privacy}</p>
          <h3>{t.credit}</h3>
          <ul>
            <li><a href="https://www.mako-bouzu.com" target="_blank" rel="noopener">makobouzu (Makoto Amano)</a></li>
            <li>{t.by}: {material === 'OpenMoji' ? <><a href="https://openmoji.org" target="_blank" rel="noopener">OpenMoji</a> (CC BY-SA 4.0)</> : <a href="https://www.irasutoya.com" target="_blank" rel="noopener">{material}</a>}</li>
            <li><a href="https://github.com/makobouzu/Illustration-of-Whatever" target="_blank" rel="noopener">{t.code}</a></li>
          </ul>
        </div>
      </section>}
    </main>
  );
}
