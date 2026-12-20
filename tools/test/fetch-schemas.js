// 公式 JSON スキーマ（$ref 先を含む）を tools/test/schemas/ にキャッシュする。
// 初回のみ実行する（ネットワーク必要）。以降の npm test はオフラインで動く。
const fs = require('fs'), path = require('path');
const BASE = 'https://developer.microsoft.com/json-schemas/';
const OUT = path.join(__dirname, 'schemas');

async function fetchOne(url, seen) {
  url = url.split('#')[0];
  if (seen.has(url)) return;
  seen.add(url);
  const file = path.join(OUT, url.slice(BASE.length));
  let text;
  if (fs.existsSync(file)) text = fs.readFileSync(file, 'utf8');
  else {
    const res = await fetch(url);
    if (!res.ok) throw new Error(`${res.status} ${url}`);
    text = await res.text();
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
  }
  const refs = new Set([...text.matchAll(/"\$ref"\s*:\s*"([^"#][^"]*)/g)].map(m => m[1]));
  for (const r of refs) await fetchOne(new URL(r, url).href, seen);
}

module.exports = { fetchOne, BASE, OUT };
// 公開されていないバージョン（Desktop の方が新しい場合）は、同じメジャーの最新の公開版で代用する。
async function fetchTop(url, seen) {
  const m = url.match(/^(.*\/)(\d+)\.(\d+)\.(\d+)(\/schema\.json)$/);
  for (let minor = +m[3]; minor >= 0; minor--) {
    const u = `${m[1]}${m[2]}.${minor}.0${m[5]}`;
    try { await fetchOne(u, seen); return u; } catch (e) { if (!/^404/.test(e.message)) throw e; }
  }
  throw new Error('no published schema for ' + url);
}
module.exports.fetchTop = fetchTop;
if (require.main === module) {
  const seen = new Set(), map = {};
  Promise.all(process.argv.slice(2).map(async u => { const used = await fetchTop(u, seen); if (used !== u) map[u] = used; }))
    .then(() => { fs.writeFileSync(path.join(OUT, '_fallback.json'), JSON.stringify(map, null, 2)); console.log('cached ' + seen.size + ' schemas; fallbacks: ' + JSON.stringify(map, null, 1)); });
}
