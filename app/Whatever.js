'use client';
import { useCallback, useEffect, useRef, useState } from 'react';
import { TEXT } from './text';
import { studio as make } from '../public/engine/studio.js';

const TEST = process.env.NEXT_PUBLIC_TRY === '1' && typeof location !== 'undefined' && location.search.includes('src='); // 試し用の写真のときだけ、AIの答えをサーバーの記録に残す
const UPLOAD = process.env.NEXT_PUBLIC_TRY === '1'; // 試験用。手元の写真を選んで試すボタン。公開版では出ない
const REMOTE = process.env.NEXT_PUBLIC_MATERIALS_URL || ''; // 素材集を別のサーバーに置くときの住所
const Icon = ({ d }) => <svg viewBox="0 0 24 24" aria-hidden="true"><path d={d} /></svg>;
const Ring = ({ p, wait }) => <svg className={wait ? 'ring wait' : 'ring'} viewBox="0 0 80 80" aria-hidden="true"><circle cx="40" cy="40" r="37" />{p != null && <circle className="run" cx="40" cy="40" r="37" pathLength="1" strokeDasharray={`${wait ? 0.25 : p} 1`} />}</svg>;
const FLIP = 'M5 10a7.4 7.4 0 0 1 13.4-2M19 14a7.4 7.4 0 0 1-13.4 2M19.2 3.8v4.6h-4.6M4.8 20.2v-4.6h4.6';
const OPEN = 'M4 5h16v14H4zM4 16l5-5 4 4 3-3 4 4M15.5 8.8v.01';
const FLAG = 'M7 20V4.5M7 5h11l-3 4 3 4H7';
const SAVE = 'M12 4v11M7.5 10.5L12 15l4.5-4.5M5 19.5h14', SHUT = 'M7 7l10 10M17 7L7 17';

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
  const video = useRef(null), shot = useRef(null), canvas = useRef(null), stream = useRef(null), shut = useRef(null), info = useRef(null);
  const [checking, setChecking] = useState(false); // 写真と見比べている間
  const [names, setNames] = useState([]); // 待っている間に見せる、見つけた物の名前
  const [report, setReport] = useState(null); // 報告の窓。null 閉じている / ask / send / sent / unsent
  const [why, setWhy] = useState('');
  const [cause, setCause] = useState(''); // 止まった理由。問い合わせのときの手がかりにする
  const [tag, setTag] = useState(null); // 絵の上に出す、素材の題名
  const last = useRef(null), touched = useRef(false), ask = useRef(0);
  const t = TEXT[lang];

  const closeCamera = useCallback(() => { ask.current++; stream.current?.getTracks().forEach((k) => k.stop()); stream.current = null; setOn(false); }, []);

  // 絵を描く役(studio.js)からの知らせを、画面の状態に写す
  const studio = useRef(null);
  const draw = () => (studio.current ??= make({ canvas: canvas.current, shot: shot.current, remote: REMOTE, test: TEST, on: (type, v) => {
    if (type === 'start') { setNames([]); setTag(null); setChecking(false); last.current = null; touched.current = false; setThumbs([v, null]); setStep(0); setNow(null); setPhoto(false); setMode('work'); }
    else if (type === 'load') setLoad(v); else if (type === 'names') setNames(v); else if (type === 'step') setStep(v); else if (type === 'checking') setChecking(v); else if (type === 'now') setNow(v); else if (type === 'cause') setCause(v); else if (type === 'error') setError(v);
    else if (type === 'tag') { last.current = v; setTag(v); }
    else if (type === 'done') { setThumbs((t) => [t[0], v]); setPhoto(false); setNow(null); setMode('done'); setTimeout(() => { if (!touched.current) setTag((k) => (k && k === last.current ? null : k)); }, 1500); }
  } }));
  const redo = () => { setError(null); draw().again(lang).catch(() => setError('fail')); };

  const openCamera = async (face) => {
    closeCamera(); setError(null); setReport(null); setMode('live'); setNow(null);
    const id = ask.current;
    try {
      const s = await navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: face, width: { ideal: 1280 }, height: { ideal: 960 } } });
      if (id !== ask.current) { s.getTracks().forEach((k) => k.stop()); return; }
      stream.current = s; setFacing(face);
      const v = video.current; v.srcObject = s; await v.play().catch(() => {}); setOn(true);
      navigator.mediaDevices.enumerateDevices().then((d) => setMany(d.filter((k) => k.kind === 'videoinput').length > 1)).catch(() => {});
      draw().warm();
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
    return () => { document.removeEventListener('visibilitychange', back); closeCamera(); studio.current?.stop(); studio.current = null; };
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
    const go = draw().shoot(v, { sw, sh, a: im ? sw / sh : innerWidth / innerHeight, mirror: !im && facing === 'user', lang });
    closeCamera(); await go;
  };
  // 絵の中の位置(0〜1)と、画面の位置を行き来する。写真は全体表示、カメラは画面いっぱい
  const frame = () => { const c = canvas.current, W = innerWidth, H = innerHeight, k = (whole ? Math.min : Math.max)(W / c.width, H / c.height); return { x: (W - c.width * k) / 2, y: (H - c.height * k) / 2, w: c.width * k, h: c.height * k }; };
  // 完成した絵に触れると、その素材の題名を出す
  const touch = (e) => {
    touched.current = true;
    const f = frame(); setTag(draw().at((e.clientX - f.x) / f.w, (e.clientY - f.y) / f.h));
  };
  const cancel = () => { studio.current?.stop(); setChecking(false); setLoad(null); openCamera(facing); };
  // イラストと元の写真を、同じ名前の2枚組で保存する
  const save = async () => {
    const d = new Date(), two = (n) => String(n).padStart(2, '0');
    // 例: いらすとカメラ_2026-12-29_11-06-07_イラスト.png と、同じ時刻の _写真.jpg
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
  const looking = mode === 'work' && load == null && !error && !checking && !names.length && !now; // AIの返事を待っている間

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
        <div className="end">
        {mode === 'done' && <button className="round" aria-label={t.report} onClick={() => { setWhy(''); setReport('ask'); }}><Icon d={FLAG} /></button>}
        <button ref={info} className="round" aria-label={t.about} onClick={() => setAbout(true)}><svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 10.5v7" /><path d="M12 6.5v.01" strokeWidth="3" /></svg></button>
        </div>
      </header>

      {report && <form className="message report" role="dialog" aria-modal="true" aria-label={t.report} onKeyDown={(e) => e.key === 'Escape' && setReport(null)} onSubmit={async (e) => { e.preventDefault(); setReport('send'); setReport(await draw().report(why) ? 'sent' : 'unsent'); }}>
        {report === 'sent' || report === 'unsent' ? <p role="status">{t[report]}</p> : <fieldset disabled={report === 'send'}>
          <legend>{t.reportWhy}</legend>
          {['sexual', 'violence', 'hateful', 'other'].map((k) => <label key={k}><input type="radio" name="why" value={k} checked={why === k} onChange={() => setWhy(k)} />{t[k]}</label>)}
          <small>{t.reportNote}</small>
          <button type="submit" disabled={!why}>{t.send}</button>
        </fieldset>}
        {report === 'unsent' && <a href={`/privacy.html#contact-${lang}`} target="_blank" rel="noopener">{t.contact}</a>}
        <button type="button" onClick={() => setReport(null)}>{t.shut}</button>
      </form>}
      {error && <div className="message" role="alert"><p>{t[error]}{error === 'fail' && cause && <small>{cause}</small>}</p>{error === 'unfit' ? <button onClick={cancel}>{t.back}</button> : error === 'fail' || error === 'busy' ? <><button onClick={redo}>{t.redo}</button><button onClick={cancel}>{t.back}</button></> : <button onClick={() => openCamera(facing)}>{t.retry}</button>}</div>}

      <nav inert={about}>
        {mode === 'live' ? <>
          {UPLOAD && <label className="round pick"><input type="file" accept="image/*" aria-label={t.pick} onChange={upload} /><Icon d={OPEN} /></label>}
          <button id="shutter" aria-label={t.shoot} disabled={!!error || !on} onClick={() => shoot()}><Ring p={p} /><b /></button>
          {many && <button className="round flip" aria-label={t.flip} onClick={() => openCamera(facing === 'user' ? 'environment' : 'user')}><Icon d={FLIP} /></button>}
        </> : mode === 'work' && <div className="round big"><Ring p={p ?? 0} wait={looking} />{now && <img src={now} alt="" />}</div>}
      </nav>
      {mode === 'work' && checking && !tag && !error && <p className="typed" role="status"><span>{t.checking}</span></p>}
      {mode === 'work' && !tag && !error && !checking && <Typed key={thumbs?.[0]} names={names} lang={lang} ready={load != null ? `${t.prepare} ${Math.round(load * 100)}%` : looking ? t.looking : ''} />}
      {tag && mode !== 'live' && !photo && <Tag tag={tag} frame={frame()} text={lang === 'ja' ? `${tag.ja}のイラスト` : `Illustration of ${tag.en || tag.ja}`} />}
      {mode === 'work' && thumbs && <img className="pip" src={thumbs[0]} alt="" />}
      {mode === 'done' && <button className="pip" inert={about} aria-label={photo ? t.showArt : t.showPhoto} onClick={() => setPhoto(!photo)}><img src={thumbs[photo ? 1 : 0]} alt="" /></button>}
      <p className="hidden" role="status">{looking ? t.looking : p != null ? `${Math.round(p * 10) * 10}%` : ''}</p>

      {about && <section id="about" role="dialog" aria-modal="true" aria-label={t.title} onKeyDown={(e) => e.key === 'Escape' && closeAbout()}>
        <div id="shade" onClick={closeAbout} />
        <div id="sheet">
          <h2>{t.title}</h2>
          <button ref={shut} id="shut" className="round" aria-label={t.shut} onClick={closeAbout}><Icon d={SHUT} /></button>
          <div id="lang" role="group">{[['en', 'English'], ['ja', '日本語']].map(([l, n]) => <button key={l} lang={l} aria-pressed={lang === l} onClick={() => pick(l)}>{n}</button>)}</div>
          <p className="concept">{t.concept}</p>
          <p>{t.privacy} <a href={`/privacy.html#${lang}`} target="_blank" rel="noopener">{t.policy}</a></p>
          <h3>{t.credit}</h3>
          <ul>
            <li><a href="https://www.mako-bouzu.com" target="_blank" rel="noopener">makobouzu (Makoto Amano)</a></li>
            <li>{t.by}: <a href="https://www.irasutoya.com" target="_blank" rel="noopener">{lang === 'ja' ? 'いらすとや' : 'Irasutoya'}</a></li>
            <li>{t.ai}: {t.models}</li>
            <li><a href="https://github.com/makobouzu/Illustration-of-Whatever" target="_blank" rel="noopener">{t.code}</a></li>
            <li><a href={`/privacy.html#contact-${lang}`} target="_blank" rel="noopener">{t.contact}</a></li>
          </ul>
        </div>
      </section>}
    </main>
  );
}
