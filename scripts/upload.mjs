// 素材集を Cloudflare R2 に置く。最初に npx wrangler login で一度ログインしておく。
// 使い方: node scripts/upload.mjs [バケット名]
import { spawnSync } from 'node:child_process';
import { existsSync, readdirSync, statSync } from 'node:fs';

const [bucket = 'illustration-of-whatever', where = '--remote'] = process.argv.slice(2), dir = 'public/irasutoya';
if (!existsSync(`${dir}/note.bin`)) { console.error('素材集がないか、仕上げが済んでいません。先に node scripts/refine.mjs を実行してください'); process.exit(1); }
const run = (args) => { const r = spawnSync('npx', ['--yes', 'wrangler@4', ...args], { encoding: 'utf8' }); if (r.status) { console.error(`\n${(r.stderr || r.stdout).trim()}\n\n途中で止まりました。原因を直して、もう一度実行してください`); process.exit(1); } };
// 目次(meta.json)は最後。先に置くと、そろっていない素材集を読みにいく端末が出る
const files = readdirSync(dir).filter((f) => /^(emb|note|proj|rec|tag|thumb|pack-\d+)\.bin$|^names\.json$/.test(f)); files.push('meta.json');
files.forEach((f, i) => {
  process.stdout.write(`\r${i + 1} / ${files.length}  ${f} (${(statSync(`${dir}/${f}`).size / 1e6).toFixed(1)}MB)        `);
  run(['r2', 'object', 'put', `${bucket}/${f}`, '--file', `${dir}/${f}`, '--content-type', f.endsWith('.json') ? 'application/json' : 'application/octet-stream', '--cache-control', f === 'meta.json' ? 'no-cache' : 'public, max-age=31536000, immutable', where, '--force']);
});
if (where === '--remote') { process.stdout.write('\r読み取りを許す住所を設定しています            '); run(['r2', 'bucket', 'cors', 'set', bucket, '--file', 'library/cors.json', '--force']); }
console.log(`\r${files.length} 個を ${bucket} に置きました                         `);
