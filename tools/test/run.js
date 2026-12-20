// 納品前チェック: `npm test`
//  1. スキーマ検証   2. モデル参照整合性   3. 構成チェック
// 結果は標準出力と tools/test/report.txt に出力する。失敗があれば終了コード 1。
const fs = require('fs'), path = require('path');
const Ajv = require('ajv');
const addFormats = require('ajv-formats');
const { BASE, OUT } = require('./fetch-schemas');

const ROOT = path.resolve(__dirname, '..', '..');
const REPORT = path.join(ROOT, 'sample.Report');
const MODEL = path.join(ROOT, 'sample.SemanticModel');

const lines = [];
const errors = [], warnings = [];
const log = s => { lines.push(s); console.log(s); };
const fail = (cat, msg) => errors.push(`[${cat}] ${msg}`);
const warn = (cat, msg) => warnings.push(`[${cat}] ${msg}`);
const rel = p => path.relative(ROOT, p).replace(/\\/g, '/');
const readJson = p => JSON.parse(fs.readFileSync(p, 'utf8').replace(/^\uFEFF/, ''));
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out); else out.push(p);
  }
  return out;
}

// ---------- 1. スキーマ検証 ----------
function checkSchemas() {
  if (!fs.existsSync(OUT)) { fail('schema', 'スキーマ未取得: node tools/test/fetch-schemas.js <schema URL...> を先に実行してください'); return 0; }
  const ajv = new Ajv({ strict: false, allErrors: true, loadSchema: undefined });
  addFormats(ajv);
  for (const f of walk(OUT).filter(f => f.endsWith('schema.json') || f.endsWith('schema-embedded.json'))) {
    const s = readJson(f);
    const url = BASE + path.relative(OUT, f).replace(/\\/g, '/');
    // 公式スキーマの一部は $id が "schema.embedded.json"、$ref 先は "schema-embedded.json" と食い違う。
    // ファイルの実際のパスを $id にして、$ref が必ず解決されるようにする。
    s.$id = url;
    try { ajv.addSchema(s, url); } catch (e) { /* 重複登録は無視 */ }
  }
  const fallbackFile = path.join(OUT, '_fallback.json');
  const fallback = fs.existsSync(fallbackFile) ? readJson(fallbackFile) : {};

  let n = 0;
  const files = [...walk(REPORT)].filter(f => f.endsWith('.json') || f.endsWith('.platform'))
    .filter(f => !f.includes('StaticResources') && !f.includes(`${path.sep}.pbi${path.sep}`));
  for (const f of files) {
    let j;
    try { j = readJson(f); } catch (e) { fail('schema', `${rel(f)}: JSON として読めません (${e.message})`); continue; }
    if (!j.$schema) continue;
    const used = fallback[j.$schema] || j.$schema;
    const validate = ajv.getSchema(used);
    if (!validate) { fail('schema', `${rel(f)}: スキーマが見つかりません ${used}`); continue; }
    n++;
    if (!validate(j)) {
      for (const er of validate.errors) {
        if (fallback[j.$schema] && er.instancePath === '/$schema') continue; // 代用版との差なので無視
        const msg = `${rel(f)}: ${er.instancePath || '/'} ${er.message}${er.params && er.params.additionalProperty ? ` '${er.params.additionalProperty}'` : ''}`;
        // 公開スキーマが Desktop より古い場合は誤検出があり得るので警告に留める
        if (fallback[j.$schema]) warn('schema(旧版で代用)', msg); else fail('schema', msg);
      }
    }
  }
  for (const [want, used] of Object.entries(fallback))
    warn('schema', `公開スキーマが無いため代用: ${want.replace(BASE, '')} -> ${used.replace(BASE, '')}`);
  return n;
}

// ---------- 2. モデル参照整合性 ----------
function unq(s) { s = s.trim(); return s.startsWith("'") && s.endsWith("'") ? s.slice(1, -1).replace(/''/g, "'") : s; }
function parseModel() {
  const tables = {}; // name -> Set(columns/measures/hierarchies)
  const dir = path.join(MODEL, 'definition', 'tables');
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith('.tmdl'))) {
    const text = fs.readFileSync(path.join(dir, f), 'utf8').replace(/^\uFEFF/, '');
    let cur = null;
    for (const line of text.split(/\r?\n/)) {
      let m;
      if ((m = line.match(/^table\s+(.+?)\s*$/))) { cur = unq(m[1]); tables[cur] = new Set(); }
      else if (cur && (m = line.match(/^\t(?:column|measure|hierarchy)\s+('(?:[^']|'')+'|[^\s=]+)/))) tables[cur].add(unq(m[1]));
    }
  }
  return tables;
}
function checkReferences() {
  const tables = parseModel();
  let refs = 0;
  const visit = (node, file, aliases) => {
    if (Array.isArray(node)) return node.forEach(x => visit(x, file, aliases));
    if (!node || typeof node !== 'object') return;
    if (Array.isArray(node.From)) { // フィルターのエイリアス
      aliases = { ...aliases };
      for (const f of node.From) aliases[f.Name] = f.Entity;
    }
    for (const kind of ['Column', 'Measure', 'Hierarchy']) {
      const r = node[kind];
      if (r && r.Expression && r.Expression.SourceRef && typeof r.Property === 'string') {
        const sr = r.Expression.SourceRef;
        const ent = sr.Entity || aliases[sr.Source];
        refs++;
        if (!ent) fail('reference', `${rel(file)}: ${kind} ${r.Property} のテーブルを特定できません`);
        else if (!tables[ent]) fail('reference', `${rel(file)}: テーブル '${ent}' がモデルにありません`);
        else if (!tables[ent].has(r.Property)) fail('reference', `${rel(file)}: '${ent}'[${r.Property}] がモデルにありません`);
      }
    }
    for (const v of Object.values(node)) visit(v, file, aliases);
  };
  for (const f of walk(path.join(REPORT, 'definition')).filter(f => f.endsWith('.json'))) visit(readJson(f), f, {});
  // リレーションの参照先
  const relText = fs.readFileSync(path.join(MODEL, 'definition', 'relationships.tmdl'), 'utf8');
  for (const m of relText.matchAll(/(?:from|to)Column:\s*(.+?)\.([^.\r\n]+)\s*$/gm)) {
    const t = unq(m[1]), c = unq(m[2]);
    refs++;
    if (!tables[t] || !tables[t].has(c)) fail('reference', `relationships.tmdl: ${t}.${c} がモデルにありません`);
  }
  return { refs, tables: Object.keys(tables).length };
}

// ---------- 3. 構成チェック ----------
function checkStructure() {
  const pbip = readJson(path.join(ROOT, 'sample.pbip'));
  for (const a of pbip.artifacts || []) {
    const p = a.report && a.report.path;
    if (p && !fs.existsSync(path.join(ROOT, p))) fail('structure', `sample.pbip が指す ${p} がありません`);
  }
  const pbir = readJson(path.join(REPORT, 'definition.pbir'));
  const mp = pbir.datasetReference && pbir.datasetReference.byPath && pbir.datasetReference.byPath.path;
  if (!mp || !fs.existsSync(path.resolve(REPORT, mp))) fail('structure', `definition.pbir が指すモデル ${mp} がありません`);

  const pagesDir = path.join(REPORT, 'definition', 'pages');
  const meta = readJson(path.join(pagesDir, 'pages.json'));
  const dirs = fs.readdirSync(pagesDir, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name);
  for (const id of meta.pageOrder || []) if (!dirs.includes(id)) fail('structure', `pageOrder の ${id} に対応するフォルダがありません`);
  for (const d of dirs) if (!(meta.pageOrder || []).includes(d)) fail('structure', `ページ ${d} が pageOrder にありません`);
  if (meta.activePageName && !dirs.includes(meta.activePageName)) fail('structure', `activePageName ${meta.activePageName} が存在しません`);

  let visuals = 0;
  const names = new Set();
  for (const d of dirs) {
    const pj = path.join(pagesDir, d, 'page.json');
    if (!fs.existsSync(pj)) { fail('structure', `${d}/page.json がありません`); continue; }
    if (readJson(pj).name !== d) fail('structure', `${rel(pj)}: name がフォルダ名と一致しません`);
    const vdir = path.join(pagesDir, d, 'visuals');
    if (!fs.existsSync(vdir)) continue;
    for (const v of fs.readdirSync(vdir, { withFileTypes: true }).filter(e => e.isDirectory())) {
      const vf = path.join(vdir, v.name, 'visual.json');
      if (!fs.existsSync(vf)) { fail('structure', `${rel(path.join(vdir, v.name))}: visual.json がありません`); continue; }
      visuals++;
      const j = readJson(vf);
      if (j.name !== v.name) fail('structure', `${rel(vf)}: name がフォルダ名と一致しません`);
      if (names.has(j.name)) fail('structure', `${rel(vf)}: visual 名 ${j.name} が重複しています`);
      names.add(j.name);
      if (j.visual && !j.visual.visualType) fail('structure', `${rel(vf)}: visualType がありません`);
      if (j.position) for (const k of ['x', 'y', 'width', 'height'])
        if (typeof j.position[k] !== 'number') fail('structure', `${rel(vf)}: position.${k} が数値ではありません`);
    }
  }
  return { pages: dirs.length, visuals };
}

// ---------- 実行 ----------
const results = [];
function section(name, fn) {
  const e0 = errors.length;
  let info;
  try { info = fn(); } catch (e) { fail(name, `例外: ${e.stack}`); }
  const failed = errors.length - e0;
  results.push({ name, failed, info });
  log(`${failed ? 'FAIL' : 'PASS'}  ${name}  ${JSON.stringify(info === undefined ? '' : info)}`);
}
log(`納品前チェック ${new Date().toISOString()}`);
section('スキーマ検証 (検証ファイル数)', checkSchemas);
section('モデル参照整合性', checkReferences);
section('構成チェック', checkStructure);
if (warnings.length) { log(`\n警告 ${warnings.length} 件`); warnings.forEach(w => log('  WARN ' + w)); }
if (errors.length) { log(`\nエラー ${errors.length} 件`); errors.forEach(e => log('  ERROR ' + e)); }
log(`\n結果: ${errors.length ? 'NG' : 'OK'} (エラー ${errors.length} / 警告 ${warnings.length})`);
fs.writeFileSync(path.join(__dirname, 'report.txt'), lines.join('\n') + '\n', 'utf8');
process.exit(errors.length ? 1 : 0);
