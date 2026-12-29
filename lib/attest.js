// iPhone版からの呼び出しが、本物のアプリからのものかを確かめる(Apple の App Attest)
// 手順: https://developer.apple.com/documentation/devicecheck/validating-apps-that-connect-to-your-server
// 端末の鍵はサーバーに保存しない。確かめた鍵に署名を付けて端末に返し(card)、次からはそれを見せてもらう
import { createHash, createHmac, createPublicKey, randomBytes, timingSafeEqual, verify, X509Certificate } from 'node:crypto';

const ROOT = new X509Certificate(Buffer.from('MIICITCCAaegAwIBAgIQC/O+DvHN0uD7jG5yH2IXmDAKBggqhkjOPQQDAzBSMSYwJAYDVQQDDB1BcHBsZSBBcHAgQXR0ZXN0YXRpb24gUm9vdCBDQTETMBEGA1UECgwKQXBwbGUgSW5jLjETMBEGA1UECAwKQ2FsaWZvcm5pYTAeFw0yMDAzMTgxODMyNTNaFw00NTAzMTUwMDAwMDBaMFIxJjAkBgNVBAMMHUFwcGxlIEFwcCBBdHRlc3RhdGlvbiBSb290IENBMRMwEQYDVQQKDApBcHBsZSBJbmMuMRMwEQYDVQQIDApDYWxpZm9ybmlhMHYwEAYHKoZIzj0CAQYFK4EEACIDYgAERTHhmLW07ATaFQIEVwTtT4dyctdhNbJhFs/Ii2FdCgAHGbpphY3+d8qjuDngIN3WVhQUBHAoMeQ/cLiP1sOUtgjqK9auYen1mMEvRq9Sk3Jm5X8U62H+xTD3FE9TgS41o0IwQDAPBgNVHRMBAf8EBTADAQH/MB0GA1UdDgQWBBSskRBTM72+aEH/pwyp5frq5eWKoTAOBgNVHQ8BAf8EBAMCAQYwCgYIKoZIzj0EAwMDaAAwZQIwQgFGnByvsiVbpTKwSga0kP0e8EeDS4+sQmTvb7vn53O5+FRXgeLhpJ06ysC5PrOyAjEAp5U4xDgEgllF7En3VcE3iexZZtKeYnpqtijVoyFraWVIyd/dganmrduC1bmTBGwD', 'base64'));
// チームの番号はアプリの中にも入る公開の値。変わったときは Vercel の APPLE_TEAM_ID で差し替える(複数はカンマ区切り)
const APPS = (process.env.APPLE_TEAM_ID || 'C5Z46VBZRJ').split(',').map((t) => `${t.trim()}.com.makobouzu.illustration-of-whatever`);
const PLACES = ['appattest\0\0\0\0\0\0\0', 'appattestdevelop', 'appattestsandbox'];
const sha = (...b) => { const h = createHash('sha256'); b.forEach((v) => h.update(v)); return h.digest(); }, no = (why) => { throw new Error(`attest: ${why}`); };
const same = (a, b) => a.length === b.length && timingSafeEqual(a, b);

// サーバーだけが作れる札。kind が違う札は、別の用途には使えない
const secret = () => process.env.ATTEST_SECRET || process.env.AI_GATEWAY_API_KEY || '';
const mac = (kind, body) => createHmac('sha256', createHmac('sha256', secret()).update('attest').digest()).update(`${kind}.${body}`).digest();
export const ready = () => !!secret();
function seal(kind, data, life) { const body = Buffer.from(JSON.stringify({ ...data, ...(life ? { x: Date.now() + life } : {}) })).toString('base64url'); return `${body}.${mac(kind, body).toString('base64url')}`; }
function open(kind, text) {
  if (!ready() || typeof text !== 'string' || text.length > 1200) return null;
  const [body, tag, more] = text.split('.'); if (!body || !tag || more !== undefined || !same(Buffer.from(tag, 'base64url'), mac(kind, body))) return null;
  try { const d = JSON.parse(Buffer.from(body, 'base64url')); return d.x && d.x < Date.now() ? null : d; } catch { return null; }
}

// 必要な分だけの CBOR 読み取り
function cbor(buf) {
  let at = 0;
  const take = (n) => { if (at + n > buf.length) no('cbor'); at += n; return buf.subarray(at - n, at); };
  const read = (deep) => {
    if (deep > 6) no('cbor');
    const b = take(1)[0], kind = b >> 5, low = b & 31, n = low < 24 ? low : low === 24 ? take(1)[0] : low === 25 ? take(2).readUInt16BE() : low === 26 ? take(4).readUInt32BE() : no('cbor');
    if (kind === 0) return n; if (kind === 1) return -1 - n; if (kind === 2) return take(n); if (kind === 3) return take(n).toString();
    if (kind === 4) { if (n > 16) no('cbor'); return Array.from({ length: n }, () => read(deep + 1)); }
    if (kind === 5) { if (n > 16) no('cbor'); const o = Object.create(null); for (let i = 0; i < n; i++) { const k = read(deep + 1); o[k] = read(deep + 1); } return o; }
    return no('cbor');
  };
  const v = read(0); if (at !== buf.length) no('cbor'); return v;
}
const ours = (data) => APPS.some((a) => same(data.subarray(0, 32), sha(a))) || no('app');

// 端末が作った鍵を Apple が保証しているかを確かめ、公開鍵を返す
export function attestation(text, keyId, challenge, now = Date.now(), check = ours) {
  const { fmt, attStmt, authData } = cbor(Buffer.from(text, 'base64')), id = Buffer.from(keyId, 'base64');
  if (fmt !== 'apple-appattest' || !Array.isArray(attStmt?.x5c) || attStmt.x5c.length !== 2 || !attStmt.x5c.every(Buffer.isBuffer) || !Buffer.isBuffer(authData) || authData.length < 87) no('shape');
  const [leaf, mid] = attStmt.x5c.map((b) => new X509Certificate(b));
  if (!mid.ca || !mid.checkIssued(ROOT) || !mid.verify(ROOT.publicKey) || !leaf.checkIssued(mid) || !leaf.verify(mid.publicKey)) no('chain');
  for (const c of [leaf, mid]) if (now < Date.parse(c.validFrom) || now > Date.parse(c.validTo)) no('date');
  // 証明書の中の印(OID 1.2.840.113635.100.8.2)が、今回の合言葉から作られたものか
  const mark = Buffer.concat([Buffer.from('06092a864886f763640802' + '0426' + '3024' + 'a122' + '0420', 'hex'), sha(authData, sha(challenge))]);
  if (!leaf.raw.includes(mark)) no('nonce');
  const { x, y } = leaf.publicKey.export({ format: 'jwk' });
  if (!same(sha(Buffer.from([4]), Buffer.from(x, 'base64url'), Buffer.from(y, 'base64url')), id)) no('key');
  check(authData);
  if (authData.readUInt32BE(33) !== 0) no('count');
  if (!PLACES.includes(authData.subarray(37, 53).toString('latin1'))) no('place');
  if (authData.readUInt16BE(53) !== 32 || !same(authData.subarray(55, 87), id)) no('id');
  return leaf.publicKey.export({ type: 'spki', format: 'der' }).toString('base64');
}

// 前に確かめた鍵で、今回の合言葉に署名しているかを確かめる
export function assertion(text, spki, challenge, check = ours) {
  const { signature, authenticatorData: data } = cbor(Buffer.from(text, 'base64'));
  if (!Buffer.isBuffer(signature) || !Buffer.isBuffer(data) || data.length < 37) no('shape');
  if (!verify('sha256', sha(data, sha(challenge)), createPublicKey({ key: Buffer.from(spki, 'base64'), type: 'spki', format: 'der' }), signature)) no('sign');
  check(data); if (data.readUInt32BE(33) < 1) no('count');
}

// 合言葉は5分、通行証は1時間で切れる
export const challenge = () => seal('ask', { r: randomBytes(16).toString('base64url') }, 300e3);
export const fresh = (text) => !!open('ask', text);
const pass = (keyId) => seal('pass', { k: sha(keyId).toString('base64url').slice(0, 16) }, 3600e3);
export const enroll = (d) => { const p = attestation(d.attestation, d.keyId, d.challenge); return { card: seal('card', { k: d.keyId, p }), pass: pass(d.keyId) }; };
export const renew = (d) => { const c = open('card', d.card) ?? no('card'); assertion(d.assertion, c.p, d.challenge); return { pass: pass(c.k) }; };
// 通行証が正しければ、回数を数えるための端末ごとの短い記号を返す
export const known = (text) => open('pass', text)?.k ?? null;
