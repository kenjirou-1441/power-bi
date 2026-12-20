// DAX メジャー検証: `npm run test:dax`
// Power BI Desktop で sample.pbip を開いた状態で実行する。
// 実測 = Desktop のローカルモデルへ DAX を投げた結果
// 期待値 = data/*.csv から、DAX を使わず JS で独立に計算した値
const fs = require('fs'), path = require('path'), os = require('os');
const { spawnSync } = require('child_process');

const ROOT = path.resolve(__dirname, '..', '..');
const DATA = path.join(ROOT, 'data');

// ---------- CSV 読み込み ----------
function csv(name) {
  const t = fs.readFileSync(path.join(DATA, name), 'utf8').replace(/^\uFEFF/, '').trim().split(/\r?\n/);
  const head = t[0].split(',');
  return t.slice(1).map(l => Object.fromEntries(l.split(',').map((v, i) => [head[i], v])));
}
const product = Object.fromEntries(csv('dim_product.csv').map(r => [r['商品ID'], r]));
const customer = Object.fromEntries(csv('dim_customer.csv').map(r => [r['顧客ID'], r]));
const facts = csv('fact_sales.csv').map(r => ({
  id: r['受注ID'], date: r['日付'], pid: r['商品ID'], cid: r['顧客ID'],
  qty: +r['数量'], sales: +r['売上額'], cost: +r['原価額'],
  year: +r['日付'].slice(0, 4), ym: r['日付'].slice(0, 4) + '/' + r['日付'].slice(5, 7),
  pname: product[r['商品ID']]['商品名'], cat: product[r['商品ID']]['カテゴリ'], region: customer[r['顧客ID']]['地域'],
}));

// ---------- 期待値の計算（DAX を使わない） ----------
const div = (a, b) => (b === null || b === undefined || b === 0 || a === null) ? null : a / b;
function base(rows) {
  if (!rows.length) return { sales: null, cost: null, gp: null, gpr: null, qty: null, orders: null, aov: null };
  const sales = rows.reduce((s, r) => s + r.sales, 0), cost = rows.reduce((s, r) => s + r.cost, 0);
  return {
    sales, cost, gp: sales - cost, gpr: div(sales - cost, sales),
    qty: rows.reduce((s, r) => s + r.qty, 0),
    orders: new Set(rows.map(r => r.id)).size,
    aov: div(sales, new Set(rows.map(r => r.cid)).size),
  };
}
const group = (rows, key) => { const m = new Map(); for (const r of rows) { const k = key(r); (m.get(k) || m.set(k, []).get(k)).push(r); } return m; };

// 前年売上: 年・月まるごとの期間は、前年の同じ年・同じ月まるごとに対応する
// （DATEADD の仕様。閏日 2024-02-29 も前年側に含まれる）
const salesByYear = new Map(), salesByYm = new Map();
for (const f of facts) {
  salesByYear.set(String(f.year), (salesByYear.get(String(f.year)) || 0) + f.sales);
  salesByYm.set(f.ym, (salesByYm.get(f.ym) || 0) + f.sales);
}
const prevYearOf = k => k.length === 4 ? String(+k - 1) : (+k.slice(0, 4) - 1) + k.slice(4);
const prevYearSales = k => (k.length === 4 ? salesByYear : salesByYm).get(prevYearOf(k)) ?? null;

// ---------- テストケース ----------
const BASE_M = [['売上金額', 'sales'], ['原価合計', 'cost'], ['粗利', 'gp'], ['粗利率', 'gpr'], ['販売数量', 'qty'], ['受注件数', 'orders'], ['客単価', 'aov']];
const measureArgs = list => list.map(([m, a]) => `"${a}", [${m}]`).join(', ');
const cases = [];

cases.push({
  id: '全体',
  dax: `EVALUATE ROW(${measureArgs(BASE_M)})`,
  expected: () => new Map([['', base(facts)]]),
  fields: BASE_M.map(m => m[1]),
});
for (const [id, col, keyFn] of [
  ['年別', `'日付'[年]`, r => String(r.year)],
  ['カテゴリ別', `'商品'[カテゴリ]`, r => r.cat],
  ['地域別', `'顧客'[地域]`, r => r.region],
  ['商品別', `'商品'[商品名]`, r => r.pname],
]) {
  cases.push({
    id,
    dax: `EVALUATE SUMMARIZECOLUMNS(${col}, ${measureArgs(BASE_M)})`,
    expected: () => new Map([...group(facts, keyFn)].map(([k, v]) => [k, base(v)])),
    fields: BASE_M.map(m => m[1]),
  });
}

// 前年売上・前年比（年・年月）
for (const [id, col, keyFn] of [
  ['前年比(年別)', `'日付'[年]`, r => String(r.year)],
  ['前年比(年月別)', `'日付'[年月]`, r => r.ym],
]) {
  cases.push({
    id,
    dax: `EVALUATE SUMMARIZECOLUMNS(${col}, "sales", [売上金額], "py", [前年売上], "yoy", [前年比])`,
    expected: () => {
      const cur = group(facts, keyFn), keys = id.includes('年月')
        ? ['2024', '2025', '2026'].flatMap(y => Array.from({ length: 12 }, (_, i) => y + '/' + String(i + 1).padStart(2, '0'))) : ['2024', '2025', '2026'];
      const m = new Map();
      for (const k of keys) {
        const sales = cur.has(k) ? base(cur.get(k)).sales : null;
        const py = prevYearSales(k);
        const yoy = py === null || py === 0 ? null : ((sales || 0) - py) / py;
        m.set(k, { sales, py, yoy });
      }
      return m;
    },
    fields: ['sales', 'py', 'yoy'],
    sparse: true, // 全メジャーが空の行は DAX 側に出ない
  });
}

// 構成比・累計構成比・ABC・順位（商品別）
cases.push({
  id: '商品の構成比/ABC/順位',
  dax: `EVALUATE SUMMARIZECOLUMNS('商品'[商品名], "share", [売上構成比], "cum", [売上累計構成比], "abc", [ABCランク], "rank", [商品売上順位])`,
  expected: () => {
    const total = base(facts).sales;
    const by = [...group(facts, r => r.pname)].map(([k, v]) => [k, base(v).sales]);
    const m = new Map();
    for (const [k, s] of by) {
      const cum = by.filter(([, s2]) => s2 >= s).reduce((a, [, s2]) => a + s2, 0) / total;
      const rank = new Set(by.map(([, s2]) => s2).filter(s2 => s2 > s)).size + 1; // Dense
      m.set(k, { share: s / total, cum, abc: cum <= 0.7 ? 'A' : cum <= 0.9 ? 'B' : 'C', rank });
    }
    return m;
  },
  fields: ['share', 'cum', 'abc', 'rank'],
});
// カテゴリ別の構成比（ALLSELECTED('商品') で商品テーブルのフィルターが外れる）
cases.push({
  id: 'カテゴリの構成比',
  dax: `EVALUATE SUMMARIZECOLUMNS('商品'[カテゴリ], "share", [売上構成比])`,
  expected: () => {
    const total = base(facts).sales;
    return new Map([...group(facts, r => r.cat)].map(([k, v]) => [k, { share: base(v).sales / total }]));
  },
  fields: ['share'],
});

// ---------- 実行 ----------
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'dax-'));
const qf = path.join(tmp, 'q.json'), of = path.join(tmp, 'out.json');
fs.writeFileSync(qf, JSON.stringify(cases.map(c => ({ id: c.id, dax: c.dax }))), 'utf8');
const ps = spawnSync('powershell', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', path.join(__dirname, 'dax-query.ps1'), '-QueryFile', qf, '-OutFile', of], { encoding: 'utf8' });
if (ps.status !== 0) {
  console.error('Desktop に接続できませんでした。sample.pbip を Power BI Desktop で開いてから再実行してください。\n' + (ps.stderr || ps.stdout));
  process.exit(2);
}
const out = JSON.parse(fs.readFileSync(of, 'utf8').replace(/^\uFEFF/, ''));
fs.rmSync(tmp, { recursive: true, force: true });

const lines = [`DAX 検証 ${new Date().toISOString()} (localhost:${out.port})`];
let checks = 0, bad = 0;
const ng = [];
const same = (a, b) => {
  if (a === null || a === undefined || b === null || b === undefined) return (a ?? null) === (b ?? null);
  if (typeof a === 'string' || typeof b === 'string') return a === b;
  return Math.abs(a - b) <= 1e-9 * Math.max(1, Math.abs(a), Math.abs(b));
};
for (const c of cases) {
  const res = out.results[c.id], exp = c.expected();
  const keyed = res.columns.length > c.fields.length; // 先頭列がキー
  const seen = new Set();
  let caseBad = 0;
  for (const row of res.rows) {
    const key = keyed ? String(row[0]) : '';
    const vals = row.slice(keyed ? 1 : 0);
    seen.add(key);
    const e = exp.get(key);
    if (!e) { ng.push(`${c.id}[${key}]: DAX にだけ存在する行`); caseBad++; continue; }
    c.fields.forEach((f, i) => {
      checks++;
      if (!same(vals[i], e[f] ?? null)) { ng.push(`${c.id}[${key}].${f}: DAX=${vals[i]} 期待=${e[f]}`); caseBad++; }
    });
  }
  for (const [k, e] of exp) {
    if (seen.has(k)) continue;
    if (c.sparse && c.fields.every(f => e[f] === null || e[f] === undefined)) continue;
    ng.push(`${c.id}[${k}]: 期待にあるが DAX の結果に行がない`); caseBad++;
  }
  bad += caseBad;
  lines.push(`${caseBad ? 'FAIL' : 'PASS'}  ${c.id}  (${res.rows.length} 行)`);
}
lines.push(`\n比較 ${checks} 件`);
if (ng.length) { lines.push(`不一致 ${ng.length} 件`); ng.slice(0, 50).forEach(n => lines.push('  ERROR ' + n)); }
lines.push(`結果: ${bad ? 'NG' : 'OK'}`);
console.log(lines.join('\n'));
fs.writeFileSync(path.join(__dirname, 'report-dax.txt'), lines.join('\n') + '\n', 'utf8');
process.exit(bad ? 1 : 0);
