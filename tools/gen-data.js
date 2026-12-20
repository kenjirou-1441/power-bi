// 架空の売上データ生成 (シード固定)
const fs = require('fs'), path = require('path');
const out = path.join(__dirname, '..', 'data');
let s = 20261220;
const rnd = () => (s = (s * 1664525 + 1013904223) >>> 0) / 4294967296;
const pick = a => a[Math.floor(rnd() * a.length)];
const wpick = (items, w) => { let t = w.reduce((a, b) => a + b, 0) * rnd(); for (let i = 0; i < items.length; i++) { t -= w[i]; if (t <= 0) return items[i]; } return items[items.length - 1]; };
const csv = (rows) => '\uFEFF' + rows.map(r => r.join(',')).join('\r\n') + '\r\n';

const cats = {
  'オフィス家具': [['エルゴノミクスチェア',48000,.62],['昇降デスク',72000,.65],['デスクパーテーション',9800,.55],['書類キャビネット',26000,.60],['会議用テーブル',58000,.64],['ロッカー',34000,.61],['モニターアーム',8500,.50],['フットレスト',3200,.45]],
  'IT機器': [['ノートPC 14型',128000,.82],['ノートPC 16型',168000,.84],['27型モニター',34000,.75],['ワイヤレスキーボード',6800,.55],['ワイヤレスマウス',3900,.52],['Webカメラ',8900,.60],['ドッキングステーション',19800,.68],['ノイズキャンセリングヘッドセット',24800,.66]],
  '文具・消耗品': [['コピー用紙 A4 500枚',480,.78],['ボールペン 10本',680,.55],['ノート 5冊',750,.58],['付箋セット',420,.50],['ファイルボックス',980,.55],['トナーカートリッジ',7800,.70],['ホワイトボード',6800,.60],['シュレッダー',15800,.68]],
  '空調・環境': [['空気清浄機',32000,.66],['加湿器',12800,.62],['サーキュレーター',7800,.60],['卓上扇風機',2400,.55],['セラミックヒーター',9800,.64],['CO2センサー',6400,.58],['除湿機',24000,.67],['観葉植物レンタル',3000,.35]],
  'サービス': [['オフィス設置サービス',15000,.30],['PCセットアップ代行',9000,.28],['延長保証 3年',12000,.20],['保守契約 年間',60000,.25],['レイアウト設計',150000,.35],['社員研修パッケージ',90000,.40],['データ消去サービス',5000,.22],['引取・廃棄サービス',8000,.45]],
};
// 商品人気度 (ロングテール) と成長率
const products = []; let pid = 1;
for (const [c, list] of Object.entries(cats)) for (const [n, price, cr] of list) {
  products.push({ id: 'P' + String(pid++).padStart(3, '0'), name: n, cat: c, price, costRate: cr, pop: Math.pow(rnd(), 2.2) * 10 + 0.3, growth: (rnd() - 0.4) * 0.5, season: pick(['none','summer','winter','spring'])});
}
// 特定商品を明確な売れ筋/死に筋に
const byName = n => products.find(p => p.name === n);
byName('ノートPC 14型').pop = 14; byName('コピー用紙 A4 500枚').pop = 16; byName('ワイヤレスマウス').pop = 11; byName('保守契約 年間').pop = 6; byName('保守契約 年間').growth = .5;
byName('空気清浄機').season = 'winter'; byName('サーキュレーター').season = 'summer'; byName('卓上扇風機').season = 'summer'; byName('セラミックヒーター').season = 'winter';
byName('会議用テーブル').pop = 0.4; byName('書類キャビネット').growth = -.4;

const regions = ['北海道','東北','関東','中部','近畿','中国','四国','九州・沖縄'];
const rw = [3,5,34,13,20,5,3,9];
const stores = [['S01','東京本店','関東'],['S02','横浜支店','関東'],['S03','大阪支店','近畿'],['S04','名古屋支店','中部'],['S05','福岡支店','九州・沖縄'],['S06','札幌支店','北海道'],['S07','仙台支店','東北'],['S08','広島支店','中国'],['S09','オンラインストア','関東']];
const sn = ['青山','東海','日の出','大和','富士','北斗','桜井','岡田','朝日','三好','山本','大洋','星野','中央','緑ヶ丘','光陽','丸栄','新生','天城','松風'];
const sf = ['商事','工業','システムズ','物産','建設','フーズ','コンサルティング','電機','運輸','ホールディングス'];
const customers = [];
for (let i = 1; i <= 110; i++) {
  const corp = i <= 90; const r = wpick(regions, rw);
  customers.push({ id: 'C' + String(i).padStart(3, '0'), name: corp ? pick(sn) + pick(sf) + (rnd() < .3 ? '株式会社' : '') : '個人顧客' + String(i - 90).padStart(2, '0'), region: r, type: corp ? '法人' : '個人', size: Math.pow(rnd(), 2) * 8 + 0.3 });
}
customers.forEach(c => { if (c.type === '法人' && rnd() < .5) c.name = '株式会社' + c.name.replace('株式会社', ''); });

const seasonF = (p, m) => p.season === 'summer' ? 1 + .9 * Math.exp(-Math.pow((m - 7.5) / 1.6, 2)) : p.season === 'winter' ? 1 + .9 * Math.exp(-Math.pow(((m + 6) % 12 - 6 + 0) / 1.6, 2)) * 1 : p.season === 'spring' ? 1 + .6 * Math.exp(-Math.pow((m - 4) / 1.2, 2)) : 1;
const wf = m => (m === 3 ? 1.35 : m === 12 ? 1.2 : m === 8 ? .85 : m === 1 ? .9 : 1); // 期末・年末商戦
const rows = [['受注ID','日付','商品ID','顧客ID','店舗ID','数量','値引率','売上額','原価額']];
let oid = 1;
const start = new Date(2024,0,1), end = new Date(2026,10,30);
const pw = products.map(p=>p.pop), cw = customers.map(c=>c.size);
for (let d = new Date(start); d <= end; d.setDate(d.getDate() + 1)) {
  const dow = d.getDay(); if ((dow === 0 || dow === 6) && rnd() < .8) { if (rnd() < .85) continue; }
  const yrs = (d - start) / 3.15576e10; const m = d.getMonth() + 1;
  const n = Math.round((20 + 4 * yrs) * wf(m) * (0.7 + rnd() * 0.6) / 1.4);
  for (let k = 0; k < n; k++) {
    // 商品選択: 人気度 × 成長 × 季節
    const p = wpick(products, products.map(q => q.pop * Math.max(.1, 1 + q.growth * yrs) * seasonF(q, m)));
    const c = wpick(customers, cw);
    const st = c.type === '個人' && rnd() < .6 ? stores[8] : (rnd() < .65 ? (stores.find(x => x[2] === c.region) || stores[0]) : pick(stores));
    const qty = p.price < 1000 ? 1 + Math.floor(rnd() * 20) : p.price < 10000 ? 1 + Math.floor(rnd() * 8) : p.price > 100000 ? 1 + Math.floor(rnd() * 3) : 1 + Math.floor(rnd() * 5);
    const disc = rnd() < .3 ? pick([.03,.05,.1,.15]) : 0;
    const sales = Math.round(p.price * qty * (1 - disc));
    const cost = Math.round(p.price * p.costRate * qty * (0.97 + rnd() * .06));
    const ds = `${d.getFullYear()}-${String(m).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`;
    rows.push(['O' + String(oid++).padStart(6,'0'), ds, p.id, c.id, st[0], qty, disc, sales, cost]);
  }
}
fs.writeFileSync(path.join(out,'dim_product.csv'), csv([['商品ID','商品名','カテゴリ','単価','原価率'], ...products.map(p=>[p.id,p.name,p.cat,p.price,p.costRate])]));
fs.writeFileSync(path.join(out,'dim_customer.csv'), csv([['顧客ID','顧客名','地域','顧客区分'], ...customers.map(c=>[c.id,c.name,c.region,c.type])]));
fs.writeFileSync(path.join(out,'dim_store.csv'), csv([['店舗ID','店舗名','店舗地域'], ...stores]));
fs.writeFileSync(path.join(out,'fact_sales.csv'), csv(rows));
// 検証
const tot = rows.slice(1).reduce((a,r)=>a+r[7],0), cost = rows.slice(1).reduce((a,r)=>a+r[8],0);
console.log('rows', rows.length-1, 'sales', tot, 'gross%', ((tot-cost)/tot*100).toFixed(1));
const bp = {}; rows.slice(1).forEach(r=>bp[r[2]]=(bp[r[2]]||0)+r[7]);
console.log(Object.entries(bp).sort((a,b)=>b[1]-a[1]).slice(0,5).map(([k,v])=>products.find(p=>p.id===k).name+':'+v).join(' | '));
const by={}; rows.slice(1).forEach(r=>{const y=r[1].slice(0,4);by[y]=(by[y]||0)+r[7]}); console.log(by);
