const fs = require('fs'), path = require('path');
const root = path.join(__dirname, '..', 'sample.Report', 'definition');
const pagesDir = path.join(root, 'pages');
fs.rmSync(pagesDir, { recursive: true, force: true });
const lit = v => ({ expr: { Literal: { Value: v } } });
const col = (e, p) => ({ Column: { Expression: { SourceRef: { Entity: e } }, Property: p } });
const mea = p => ({ Measure: { Expression: { SourceRef: { Entity: '売上' } }, Property: p } });
const ent = f => (f.Column || f.Measure).Expression.SourceRef.Entity;
const prop = f => (f.Column || f.Measure).Property;
const proj = (f, active) => ({ field: f, queryRef: ent(f) + '.' + prop(f), nativeQueryRef: prop(f), ...(active ? { active: true } : {}) });
const C = { year: col('日付','年'), ym: col('日付','年月'), cat: col('商品','カテゴリ'), prod: col('商品','商品名'), reg: col('顧客','地域'), ctype: col('顧客','顧客区分'), cust: col('顧客','顧客名'), store: col('店舗','店舗名') };
const M = n => mea(n);
const BLUE = "'#2563EB'";
let uid = 0; const vid = () => (++uid).toString(16).padStart(4,'0') + 'a1b2c3d4e5f60718' ;

function visual(page, x, y, w, h, type, roles, o = {}) {
  const queryState = {};
  for (const [r, fs_] of Object.entries(roles)) queryState[r] = { projections: fs_.map((f, i) => proj(f, r === 'Category' || r === 'Group' || r === 'Values' && type === 'slicer' ? true : undefined)) };
  const v = { visualType: type, query: { queryState } };
  if (o.sort) v.query.sortDefinition = { sort: [{ field: o.sort, direction: o.dir || 'Descending' }], isDefaultSort: true };
  if (o.objects) v.objects = o.objects;
  v.visualContainerObjects = {
    ...(o.title ? { title: [{ properties: { show: lit('true'), text: lit("'" + o.title + "'"), fontSize: lit('14D'), bold: lit('true') } }] } : {}),
    background: [{ properties: { show: lit('true'), color: { solid: { color: lit("'#FFFFFF'") } }, transparency: lit('0D') } }],
    border: [{ properties: { show: lit('true'), color: { solid: { color: lit("'#E5E7EB'") } }, radius: lit('8D') } }],
  };
  const obj = { $schema: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.7.0/schema.json', name: vid(), position: { x, y, z: page.z++ * 1000, height: h, width: w, tabOrder: page.z * 1000 }, visual: v };
  if (o.filters) obj.filterConfig = { filters: o.filters };
  if (o.sync) obj.visual.syncGroup = { groupName: o.sync, fieldChanges: true, filterChanges: true };
  page.visuals.push(obj);
}
const dataPoint = c => [{ properties: { fill: { solid: { color: lit(c) } } } }];
const card = (p, x, y, m, t, fmt) => visual(p, x, y, 360, 130, 'card', { Values: [M(m)] }, { title: t, objects: { labels: [{ properties: { fontSize: lit('32D'), color: { solid: { color: lit("'#111827'") } } } }], categoryLabels: [{ properties: { show: lit('false') } }] } });
const slicer = (p, x, f, t, sync) => visual(p, x, 75, 440, 60, 'slicer', { Values: [f] }, { sync, objects: { data: [{ properties: { mode: lit("'Dropdown'") } }], header: [{ properties: { show: lit('true'), text: lit("'" + t + "'") } }] } });
function textbox(p, x, y, w, h, text, size) {
  p.visuals.push({ $schema: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/visualContainer/2.7.0/schema.json', name: vid(), position: { x, y, z: p.z++ * 1000, height: h, width: w, tabOrder: p.z * 1000 }, visual: { visualType: 'textbox', objects: { general: [{ properties: { paragraphs: [{ textRuns: [{ value: text, textStyle: { fontSize: size, fontWeight: 'bold', color: '#111827' } }] }] } }] }, drillFilterOtherVisuals: true } });
}
function header(p, title) {
  textbox(p, 20, 10, 1200, 60, title, '26pt');
  slicer(p, 20, C.year, '年', 'sync-year'); slicer(p, 480, C.cat, 'カテゴリ', 'sync-cat'); slicer(p, 940, C.reg, '顧客地域', 'sync-reg');
}
const cards = p => { [['売上金額','売上'],['粗利','粗利'],['粗利率','粗利率'],['前年比','売上 前年比'],['受注件数','受注件数']].forEach(([m,t],i)=>card(p, 20 + i*380, 145, m, t)); };
const top10 = [{ name: 'ftop10', type: 'Advanced', field: M('商品売上順位'), filter: { Version: 2, From: [{ Name: 's', Entity: '売上', Type: 0 }], Where: [{ Condition: { Comparison: { ComparisonKind: 4, Left: { Measure: { Expression: { SourceRef: { Source: 's' } }, Property: '商品売上順位' } }, Right: { Literal: { Value: '10L' } } } } }] } }];

const pages = [];
const mk = (id, name) => { const p = { id, name, z: 1, visuals: [] }; pages.push(p); return p; };

// ---- Page 1
let p = mk('314a0101c44e473709ba', '経営サマリー');
header(p, '経営ダッシュボード｜経営サマリー'); cards(p);
visual(p, 20, 295, 1160, 370, 'lineClusteredColumnComboChart', { Category: [C.ym], Y: [M('売上金額')], Y2: [M('前年売上')] }, { title: '月次売上推移 (前年同月比較)' });
visual(p, 1200, 295, 700, 370, 'donutChart', { Category: [C.cat], Y: [M('売上金額')] }, { title: 'カテゴリ別 売上構成' });
visual(p, 20, 685, 700, 375, 'clusteredBarChart', { Category: [C.reg], Y: [M('売上金額')] }, { title: '地域別 売上', sort: M('売上金額'), objects: { dataPoint: [{ properties: { fill: { solid: { color: lit(BLUE) } } } }] } });
visual(p, 740, 685, 440, 375, 'clusteredColumnChart', { Category: [C.store], Y: [M('売上金額')] }, { title: '店舗別 売上', sort: M('売上金額'), objects: { dataPoint: dataPoint("'#0EA5E9'") } });
visual(p, 1200, 685, 700, 375, 'lineChart', { Category: [C.ym], Y: [M('粗利率')] }, { title: '粗利率の推移' });

// ---- Page 2
p = mk('8c2e5f1a7b3d9046e1f2', '商品分析 (売れ筋)');
header(p, '商品分析｜売れ筋・死に筋'); 
visual(p, 20, 145, 700, 915, 'clusteredBarChart', { Category: [C.prod], Y: [M('売上金額')] }, { title: '売れ筋 商品ランキング Top10 (売上)', sort: M('売上金額'), filters: top10, objects: { dataPoint: dataPoint(BLUE) } });
visual(p, 740, 145, 1160, 450, 'scatterChart', { Category: [C.prod], X: [M('売上金額')], Y: [M('粗利率')], Size: [M('販売数量')] }, { title: '商品ポートフォリオ (横: 売上 / 縦: 粗利率 / 大きさ: 販売数量)' });
visual(p, 740, 615, 560, 445, 'treemap', { Group: [C.cat], Values: [M('売上金額')] }, { title: 'カテゴリ別 売上ツリーマップ' });
visual(p, 1320, 615, 580, 445, 'tableEx', { Values: [C.prod, M('売上金額'), M('売上構成比'), M('売上累計構成比'), M('ABCランク')] }, { title: '商品別 売上・ABC分析', sort: M('売上金額') });

// ---- Page 3
p = mk('d47a90b2c6e81f35a0b9', '顧客・地域分析');
header(p, '顧客・地域分析');
visual(p, 20, 145, 940, 450, 'clusteredBarChart', { Category: [C.reg], Y: [M('売上金額'), M('粗利')] }, { title: '地域別 売上・粗利', sort: M('売上金額') });
visual(p, 980, 145, 460, 450, 'donutChart', { Category: [C.ctype], Y: [M('売上金額')] }, { title: '顧客区分別 売上' });
visual(p, 1460, 145, 440, 450, 'clusteredColumnChart', { Category: [C.ctype], Y: [M('客単価')] }, { title: '顧客区分別 客単価', objects: { dataPoint: dataPoint("'#F59E0B'") } });
visual(p, 20, 615, 1880, 445, 'tableEx', { Values: [C.cust, C.reg, C.ctype, M('売上金額'), M('粗利'), M('粗利率'), M('受注件数')] }, { title: '顧客別 売上 (降順)', sort: M('売上金額') });

for (const pg of pages) {
  const d = path.join(pagesDir, pg.id); fs.mkdirSync(path.join(d, 'visuals'), { recursive: true });
  fs.writeFileSync(path.join(d, 'page.json'), JSON.stringify({ $schema: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/page/2.2.0/schema.json', name: pg.id, displayName: pg.name, displayOption: 'FitToPage', height: 1080, width: 1920, objects: { background: [{ properties: { color: { solid: { color: lit("'#F3F4F6'") } }, transparency: lit('0D') } }] } }, null, 2));
  for (const v of pg.visuals) { const vd = path.join(d, 'visuals', v.name); fs.mkdirSync(vd); fs.writeFileSync(path.join(vd, 'visual.json'), JSON.stringify(v, null, 2)); }
}
fs.writeFileSync(path.join(pagesDir, 'pages.json'), JSON.stringify({ $schema: 'https://developer.microsoft.com/json-schemas/fabric/item/report/definition/pagesMetadata/1.1.0/schema.json', pageOrder: pages.map(x => x.id), activePageName: pages[0].id }, null, 2));
console.log(pages.map(x => x.name + ':' + x.visuals.length).join(' '));
