// lib/chart-ai.js
// 奇門命盤：項目定義、計價抵扣規則、AI 提示詞與盤面事實整理（後端共用）。
// 注意：提示詞內的看盤規則屬內部資料，系統提示要求 AI 不得提及規則來源。

const E = require('../../qimen-engine.js');

// ---------------- 項目與價格 ----------------
const ITEMS = {
  qimen:       { name: '奇門全盤', group: 'main' },
  bazi:        { name: '八字全盤', group: 'main' },
  personality:   { name: '個性天賦', group: 'detail' },
  wealth_career: { name: '財運事業', group: 'detail' },
  love_marriage: { name: '婚姻感情', group: 'detail' },
  health:        { name: '身體健康', group: 'detail' },
  noble:       { name: '貴人人際', group: 'detail' },
  study:       { name: '學業考試', group: 'detail' },
  dayun:       { name: '大運（十年運勢）', group: 'time' },
  liunian:     { name: '流年', group: 'time' }, // key 形式 liunian:2026
};
const DETAIL_KEYS = Object.keys(ITEMS).filter((k) => ITEMS[k].group === 'detail');
const PRICE = { item: 80, pkg_full: 1000, fs_basic: 300, fs_full: 1000 };

function itemBase(key) { return String(key).split(':')[0]; }
function isValidItemKey(key, nowYear) {
  const base = itemBase(key);
  if (!ITEMS[base]) return false;
  if (base === 'liunian') {
    const y = +String(key).split(':')[1];
    return Number.isInteger(y) && y >= 1900 && y <= nowYear + 60;
  }
  return !String(key).includes(':');
}

/**
 * 依付款紀錄計算權限與各方案應付點數（同一張命盤，已付累計全額抵扣）
 * payments: [{ kind:'item'|'pkg_full', item_key, points }]
 */
function entitlement(payments, nowYear) {
  const paidItems = new Set();
  let totalPaid = 0, hasFull = false;
  for (const p of payments || []) {
    if (!['item', 'pkg_full'].includes(p.kind)) continue;
    totalPaid += p.points;
    if (p.kind === 'item') paidItems.add(p.item_key);
    if (p.kind === 'pkg_full') hasFull = true;
  }
  const fullYears = [];
  for (let y = nowYear; y < nowYear + 10; y++) fullYears.push('liunian:' + y);
  const can = (key) => {
    if (paidItems.has(key)) return true;
    const base = itemBase(key);
    if (hasFull && (base !== 'liunian' || fullYears.includes(key))) return true;
    return false;
  };
  const pkgFullPrice = hasFull ? 0 : Math.max(0, PRICE.pkg_full - totalPaid);
  // 單項價格：若再買會碰到套餐價，改為「補差額升級」
  const itemOffer = (key) => {
    if (can(key)) return { type: 'owned', price: 0 };
    if (!hasFull && totalPaid + PRICE.item >= PRICE.pkg_full) return { type: 'upgrade_full', price: pkgFullPrice };
    return { type: 'item', price: PRICE.item };
  };
  return { paidItems: [...paidItems], totalPaid, hasFull, fullYears, can, itemOffer, pkgFullPrice };
}

// ---------------- 盤面工具 ----------------
const SHENG = { 木: '火', 火: '土', 土: '金', 金: '水', 水: '木' };
const KE = { 木: '土', 土: '水', 水: '火', 火: '金', 金: '木' };
function rel(a, b) { // a 對 b
  if (a === b) return '比和';
  if (SHENG[a] === b) return '生';
  if (SHENG[b] === a) return '被生';
  if (KE[a] === b) return '剋';
  return '被剋';
}
const OPP = { 1: 9, 9: 1, 8: 2, 2: 8, 3: 7, 7: 3, 4: 6, 6: 4 };
const WUHE = { 甲: '己', 己: '甲', 乙: '庚', 庚: '乙', 丙: '辛', 辛: '丙', 丁: '壬', 壬: '丁', 戊: '癸', 癸: '戊' };
const LIUHE = { 子: '丑', 丑: '子', 寅: '亥', 亥: '寅', 卯: '戌', 戌: '卯', 辰: '酉', 酉: '辰', 巳: '申', 申: '巳', 午: '未', 未: '午' };
const SX = { 子: '鼠', 丑: '牛', 寅: '虎', 卯: '兔', 辰: '龍', 巳: '蛇', 午: '馬', 未: '羊', 申: '猴', 酉: '雞', 戌: '狗', 亥: '豬' };
const ZHI_WX = { 子: '水', 亥: '水', 寅: '木', 卯: '木', 巳: '火', 午: '火', 申: '金', 酉: '金', 辰: '土', 戌: '土', 丑: '土', 未: '土' };

function ganPalace(chart, g) {
  if (g === '甲') return chart.zhiFuPalace;
  for (const n of Object.keys(chart.palaces)) if (chart.palaces[n].tian.some((x) => x.gan === g)) return +n;
  return null;
}
function diGanPalace(chart, g) {
  for (const n of Object.keys(chart.palaces)) if (chart.palaces[n].di.some((x) => x.gan === g)) return +n;
  return null;
}
function findPalace(chart, fn) { for (const n of Object.keys(chart.palaces)) if (fn(chart.palaces[n])) return +n; return null; }
const pname = (chart, n) => (n ? `${chart.palaces[n].name}宮（${chart.palaces[n].dir}）` : '—');

function harmText(p) {
  const out = [];
  p.tian.forEach((x) => { if (x.xing) out.push(`天盤${x.gan}擊刑`); if (x.mu) out.push(`天盤${x.gan}入墓`); });
  p.di.forEach((x) => { if (x.xing) out.push(`地盤${x.gan}擊刑`); if (x.mu) out.push(`地盤${x.gan}入墓`); });
  if (p.doorPo) out.push(`${p.door}門門迫`);
  if (p.kong) out.push('空亡');
  return out;
}
function hasHarm(p) { return harmText(p).length > 0; }

function palaceLine(chart, n) {
  const p = chart.palaces[n];
  const cs = (arr) => arr.map((x) => `${x.gan}（${x.cs.map((c) => c.zhi + c.state).join('／')}）`).join('、');
  const h = harmText(p);
  return `${p.name}宮｜方位${p.dir}｜五行${p.wx}｜地支${p.zhi.join('')}｜八神${p.god}｜九星${p.star}｜八門${p.door}門｜天盤干${p.tian.map((x) => x.gan).join('')}｜地盤干${p.di.map((x) => x.gan).join('')}｜引干${p.yin.join('')}`
    + `${p.ma ? '｜馬星' : ''}｜十二長生：天盤${cs(p.tian)}；地盤${cs(p.di)}｜四害：${h.length ? h.join('、') : '無'}`
    + (n === 2 && chart.zhongGan ? `｜寄干${chart.zhongGan}` : '');
}

function starState(chart, n) {
  const p = chart.palaces[n];
  const sw = E.STAR_WX[p.star], pw = p.wx;
  const r = rel(sw, pw);
  const level = { 生: '旺', 比和: '相', 剋: '休', 被剋: '囚', 被生: '廢' }[r];
  const monthWx = ZHI_WX[chart.pillars.month[1]];
  const r2 = rel(sw, monthWx);
  return {
    star: p.star, wx: sw, level,
    diLi: r === '生' || r === '比和',
    tianShi: r2 === '生' || r2 === '比和',
    text: `${p.star}（${sw}）在${p.name}宮（${pw}）：星${r === '比和' ? '比' : r}宮，${level}；${(r === '生' || r === '比和') ? '有地利' : '無地利'}；月令${chart.pillars.month[1]}（${monthWx}），${(r2 === '生' || r2 === '比和') ? '有天時' : '無天時'}`,
  };
}

function kongTruth(chart, n, gan) {
  const p = chart.palaces[n];
  if (!p.kong) return null;
  const x = p.tian.find((t) => t.gan === gan) || p.tian[0];
  const strong = ['長生', '冠帶', '臨官', '帝旺'];
  const states = x.cs.map((c) => c.state);
  return states.some((s) => strong.includes(s)) ? `空亡（${states.join('／')}，屬假空：延遲可成）` : `空亡（${states.join('／')}，屬真空：能量不足）`;
}

// ---------------- 各項目事實 ----------------
function baseFacts(chart) {
  const P = chart.pillars;
  const kp = chart.keyPalaces;
  const lines = [];
  lines.push(`性別：${chart.input.gender === 'M' ? '男' : chart.input.gender === 'F' ? '女' : '未填'}`);
  lines.push(`四柱：年${P.year} 月${P.month} 日${P.day} 時${P.hour}`);
  lines.push(`局：${chart.dun}；旬首${chart.xun}；值符${chart.zhiFuStar}落${pname(chart, chart.zhiFuPalace)}；值使${chart.zhiShiDoor}門落${pname(chart, chart.zhiShiPalace)}`);
  const g = chart.geju;
  const gj = [];
  if (g.starFuyin) gj.push('星伏吟'); if (g.starFanyin) gj.push('星反吟'); if (g.doorFuyin) gj.push('門伏吟'); if (g.doorFanyin) gj.push('門反吟');
  lines.push(`格局：${gj.length ? gj.join('、') : '無伏吟反吟'}`);
  lines.push(`命宮（日干${P.day[0]}）：${pname(chart, kp.ming)}；平台宮（時干${P.hour[0]}）：${pname(chart, kp.ping)}；命宮對平台宮：${rel(chart.palaces[kp.ming].wx, chart.palaces[kp.ping].wx)}`);
  lines.push(`年干${P.year[0]}宮：${pname(chart, kp.yearGan)}；月干${P.month[0]}宮：${pname(chart, kp.monthGan)}`);
  lines.push(`本命星：${starState(chart, kp.ming).text}`);
  lines.push('九宮盤：');
  [4, 9, 2, 3, 7, 8, 1, 6].forEach((n) => lines.push('・' + palaceLine(chart, n)));
  return lines;
}

function relLine(chart, label, n, ming) {
  if (!n) return `${label}：—`;
  return `${label}：${pname(chart, n)}，對命宮${rel(chart.palaces[n].wx, chart.palaces[ming].wx)}，四害：${harmText(chart.palaces[n]).join('、') || '無'}`;
}

function itemFacts(chart, key) {
  const base = itemBase(key);
  const P = chart.pillars;
  const kp = chart.keyPalaces;
  const ming = kp.ming, ping = kp.ping;
  const f = [];
  const godPal = (g) => findPalace(chart, (p) => p.god === g);
  const doorPal = (d) => findPalace(chart, (p) => p.door === d);
  const starPal = (s) => findPalace(chart, (p) => p.star === s);
  switch (base) {
    case 'qimen':
    case 'personality': {
      const st = starState(chart, ming);
      f.push(`命宮重點：${palaceLine(chart, ming)}`);
      f.push(`本命星：${st.text}`);
      const k1 = kongTruth(chart, ming, P.day[0]); if (k1) f.push(`命宮${k1}`);
      if (base === 'qimen') {
        f.push(`平台宮重點：${palaceLine(chart, ping)}`);
        const k2 = kongTruth(chart, ping, P.hour[0]); if (k2) f.push(`平台宮${k2}`);
        f.push(`平台宮五行對命宮：${rel(chart.palaces[ping].wx, chart.palaces[ming].wx)}（生比為得地）`);
      }
      break;
    }
    case 'wealth_career':
      return itemFacts(chart, 'wealth').map((x) => '［財運］' + x).concat(itemFacts(chart, 'career').map((x) => '［事業］' + x));
    case 'love_marriage':
      return itemFacts(chart, 'marriage');
    case 'wealth': {
      f.push(relLine(chart, '第一用神 日干宮（人）', ming, ming));
      f.push(relLine(chart, '第二用神 時干宮（入財平台）', ping, ming));
      f.push(`日干宮對時干宮：${rel(chart.palaces[ming].wx, chart.palaces[ping].wx)}`);
      f.push(relLine(chart, '戊（本金資產）', ganPalace(chart, '戊'), ming));
      f.push(relLine(chart, '生門（利潤）', doorPal('生'), ming));
      f.push(relLine(chart, '死門（土地不動產）', doorPal('死'), ming));
      f.push(relLine(chart, '景門（行情曝光）', doorPal('景'), ming));
      f.push(relLine(chart, '開門（店面）', doorPal('開'), ming));
      f.push(relLine(chart, '六合（合夥員工）', godPal('六合'), ming));
      f.push(relLine(chart, '月干（競爭者）', kp.monthGan, ming));
      const wu = ganPalace(chart, '戊'), sm = doorPal('生');
      f.push(`時干宮對戊宮：${rel(chart.palaces[ping].wx, chart.palaces[wu].wx)}；時干宮對生門宮：${rel(chart.palaces[ping].wx, chart.palaces[sm].wx)}`);
      break;
    }
    case 'career': {
      f.push(relLine(chart, '日干宮（自己）', ming, ming));
      f.push(relLine(chart, '值符宮（公司、上司、制度）', chart.zhiFuPalace, ming));
      f.push(relLine(chart, '時干宮（平台、部門、下屬）', ping, ming));
      f.push(relLine(chart, '年干宮（高層）', kp.yearGan, ming));
      f.push(relLine(chart, '月干宮（同事、競爭者）', kp.monthGan, ming));
      f.push(relLine(chart, '開門（對外拓展）', doorPal('開'), ming));
      f.push(relLine(chart, '生門（收益）', doorPal('生'), ming));
      f.push(`月干宮八神：${chart.palaces[kp.monthGan].god}；時干宮八神：${chart.palaces[ping].god}`);
      const mp = chart.palaces[ming], tp = chart.palaces[ping];
      const move = (p) => [p.ma && '馬星', p.tian.some((x) => x.gan === '壬') && '壬', p.tian.some((x) => x.gan === '癸') && '癸', p.god === '九天' && '九天'].filter(Boolean);
      f.push(`日干宮移動象：${move(mp).join('、') || '無'}；時干宮移動象：${move(tp).join('、') || '無'}`);
      f.push(`日干宮升遷象：${[mp.god === '值符' && '值符', mp.tian.some((x) => x.gan === '丙') && '丙', mp.god === '太陰' && '太陰', mp.god === '九天' && '九天'].filter(Boolean).join('、') || '無'}`);
      const fan = diGanPalace(chart, mp.di[0].gan) && ganPalace(chart, mp.di[0].gan);
      f.push(`換工作翻宮：日干宮地盤干${mp.di[0].gan} → 天盤落${pname(chart, fan)}，${harmText(chart.palaces[fan]).join('、') || '無四害'}`);
      break;
    }
    case 'love':
    case 'marriage': {
      const he = WUHE[P.day[0]];
      const sp = ganPalace(chart, he);
      f.push(relLine(chart, '命宮（本人）', ming, ming));
      f.push(`配偶／對象：日干${P.day[0]}五合${he}，天盤${he}落${pname(chart, sp)}`);
      f.push(`配偶宮：${palaceLine(chart, sp)}`);
      f.push(`配偶宮對命宮：${rel(chart.palaces[sp].wx, chart.palaces[ming].wx)}`);
      const flags = [];
      const spp = chart.palaces[sp];
      if (spp.god === '值符') flags.push('見值符（控制型）');
      if (spp.kong) flags.push('空亡（心不在）');
      if (sp === 2 && chart.zhongGan) flags.push('有寄干（關係未清）');
      f.push(`配偶宮特徵：${flags.join('、') || '無特殊'}`);
      const symbols = [];
      [spp, chart.palaces[ming]].forEach((p, i) => {
        const who = i === 0 ? '配偶宮' : '命宮';
        if (['六合', '太陰', '玄武'].includes(p.god)) symbols.push(`${who}${p.god}`);
        if (p.door === '休') symbols.push(`${who}休門`);
        if (p.star === '天芮') symbols.push(`${who}天芮`);
        p.tian.forEach((x) => { if ('丁乙壬癸辛己丙'.includes(x.gan)) symbols.push(`${who}天盤${x.gan}`); });
      });
      f.push(`感情符號：${symbols.join('、') || '無'}`);
      if (base === 'marriage') {
        const d1 = spp.di[0].gan; const s2 = ganPalace(chart, d1);
        const d2 = chart.palaces[s2].di[0].gan; const s3 = ganPalace(chart, d2);
        f.push(`翻宮推多段婚姻：配偶宮地盤干${d1} → 天盤落${pname(chart, s2)}（第二段）；再翻地盤干${d2} → ${pname(chart, s3)}（第三段）`);
      }
      const resonance = [];
      if (spp.god === chart.palaces[ming].god || spp.star === chart.palaces[ming].star || spp.door === chart.palaces[ming].door) resonance.push('同符號');
      const r = rel(chart.palaces[ming].wx, spp.wx); if (r === '生' || r === '被生' || r === '比和') resonance.push('五行互生比');
      f.push(`共振：${resonance.join('、') || '無共振'}`);
      break;
    }
    case 'partner': {
      const lh = godPal('六合');
      f.push(relLine(chart, '命宮（本人）', ming, ming));
      f.push(`六合（合作對象）落${pname(chart, lh)}`);
      f.push(`六合宮：${palaceLine(chart, lh)}`);
      f.push(`六合宮對命宮：${rel(chart.palaces[lh].wx, chart.palaces[ming].wx)}`);
      break;
    }
    case 'children': {
      f.push(relLine(chart, '命宮（本人）', ming, ming));
      f.push(`子女宮（時干${P.hour[0]}落宮）：${palaceLine(chart, ping)}`);
      f.push(`子女宮對命宮：${rel(chart.palaces[ping].wx, chart.palaces[ming].wx)}`);
      break;
    }
    case 'health': {
      const rp = starPal('天芮');
      const mp = chart.palaces[ming];
      f.push(`日干宮（身體）：${palaceLine(chart, ming)}`);
      f.push(`天芮（疾病平台）落${pname(chart, rp)}：${palaceLine(chart, rp)}`);
      const r = rel(mp.wx, chart.palaces[rp].wx);
      f.push(`日干宮對天芮宮：${r}${rp === ming ? '（同宮）' : ''}`);
      f.push(`四害組合：日干宮${hasHarm(mp) ? '有害' : '無害'}、天芮宮${hasHarm(chart.palaces[rp]) ? '有害' : '無害'}`);
      f.push(`病源引干：天芮宮引干${chart.palaces[rp].yin.join('')}`);
      f.push(relLine(chart, '天心（西醫）', starPal('天心'), ming) + `，八神${chart.palaces[starPal('天心')].god}`);
      f.push(relLine(chart, '乙（中醫）', ganPalace(chart, '乙'), ming) + `，八神${chart.palaces[ganPalace(chart, '乙')].god}`);
      break;
    }
    case 'noble': {
      const yz = P.year[1];
      f.push(`六合貴人：年支${yz}（${SX[yz]}）六合${LIUHE[yz]}（${SX[LIUHE[yz]]}）`);
      const mw = chart.palaces[ming].wx;
      const helpers = [];
      [1, 8, 3, 4, 9, 2, 7, 6].forEach((n) => {
        if (n === ming) return;
        const p = chart.palaces[n]; const r = rel(p.wx, mw);
        if (r === '生' || r === '比和') helpers.push(`${p.name}宮（${p.dir}，地支${p.zhi.map((z) => z + SX[z]).join('／')}，天干${p.tian.map((x) => x.gan).join('')}，${hasHarm(p) ? '有四害、貴人力弱' : '無四害'}）`);
      });
      f.push(`宮位貴人（生比命宮）：${helpers.join('；') || '無'}`);
      const starHelp = (label, n) => {
        if (!n) return null; const p = chart.palaces[n]; const r = rel(E.STAR_WX[p.star], p.wx);
        return `${label}${p.name}宮九星${p.star}：${r === '生' || r === '比和' ? '生比本宮，有貴人' : '無'}`;
      };
      [starHelp('命宮', ming), starHelp('平台宮', ping), starHelp('大運宮', kp.daYun)].filter(Boolean).forEach((x) => f.push(x));
      break;
    }
    case 'study': {
      f.push(relLine(chart, '日干宮（能力）', ming, ming));
      f.push(relLine(chart, '值符宮（考運、考官）', chart.zhiFuPalace, ming));
      f.push(relLine(chart, '時干宮（結果）', ping, ming));
      f.push(`值符宮對日干宮：${rel(chart.palaces[chart.zhiFuPalace].wx, chart.palaces[ming].wx)}；時干宮對日干宮：${rel(chart.palaces[ping].wx, chart.palaces[ming].wx)}`);
      f.push(relLine(chart, '丁', ganPalace(chart, '丁'), ming));
      f.push(relLine(chart, '天輔（方法、老師）', starPal('天輔'), ming));
      f.push(relLine(chart, '天心（理解力）', starPal('天心'), ming));
      f.push(relLine(chart, '天英（語言表達）', starPal('天英'), ming));
      f.push(`日干宮八神：${chart.palaces[ming].god}`);
      break;
    }
    case 'dayun': {
      if (!chart.bazi) { f.push('（未提供性別，無法排大運）'); break; }
      f.push(`起運：${chart.bazi.start.years}歲${chart.bazi.start.months}個月，${chart.bazi.forward ? '順排' : '逆排'}`);
      chart.bazi.list.forEach((d) => {
        const n = ganPalace(chart, d.ganZhi[0]);
        const p = chart.palaces[n];
        const now = chart.daYunNow && chart.daYunNow.ganZhi === d.ganZhi && chart.daYunNow.startYear === d.startYear;
        const opp = OPP[n] === ming ? '在命宮對宮' : OPP[n] === ping ? '在平台宮對宮' : '';
        f.push(`${now ? '【目前】' : ''}${d.startAge}–${d.endAge}歲（${d.startYear}–${d.endYear}）大運${d.ganZhi}：大運宮${pname(chart, n)}，對命宮${rel(p.wx, chart.palaces[ming].wx)}、對平台宮${rel(p.wx, chart.palaces[ping].wx)}，${opp ? opp + '，' : ''}四害：${harmText(p).join('、') || '無（旺運）'}`);
      });
      break;
    }
    case 'liunian': {
      const year = +String(key).split(':')[1];
      const gz = E.yearGanZhi(year);
      const n = E.ZHI_PALACE[gz[1]];
      const p = chart.palaces[n];
      f.push(`流年${year}（${gz}）：地支${gz[1]}對應${pname(chart, n)}`);
      f.push(`流年宮：${palaceLine(chart, n)}`);
      f.push(`上半年看天盤干${p.tian.map((x) => x.gan).join('')}；下半年看地盤干${p.di.map((x) => x.gan).join('')}`);
      f.push(`流年宮對命宮：${rel(p.wx, chart.palaces[ming].wx)}；四害：${harmText(p).join('、') || '無（旺運）'}`);
      let dy = null;
      if (chart.bazi) dy = chart.bazi.list.find((d) => year >= d.startYear && year <= d.endYear);
      if (dy) {
        const dn = ganPalace(chart, dy.ganZhi[0]);
        f.push(`當年大運${dy.ganZhi}，大運宮${pname(chart, dn)}；流年宮對大運宮：${rel(p.wx, chart.palaces[dn].wx)}${n === dn ? '（同宮，引動大運）' : OPP[n] === dn ? '（對沖大運宮）' : ''}`);
        if (p.kong && (OPP[n] === ming || OPP[n] === dn)) f.push('流年逢空亡，且對宮為命宮或大運宮：對沖引動，反主可成');
      }
      break;
    }
    case 'bazi': {
      f.push(`八字四柱：年${P.year} 月${P.month} 日${P.day} 時${P.hour}`);
      if (chart.bazi) chart.bazi.list.forEach((d) => f.push(`大運 ${d.startAge}–${d.endAge}歲（${d.startYear}–${d.endYear}）${d.ganZhi}`));
      break;
    }
    default:
      break;
  }
  return f;
}

// ---------------- 提示詞 ----------------
const RULES = {
  qimen: '以命宮為人的先天本質（個性、思想、能力、做事風格），平台宮為發展舞台（機會、社會位置、職業方向、成就高度，看是否得地、適合創業或上班）。本命星為命宮九星：星生宮旺、星比宮相、星剋宮休、宮剋星囚、宮生星廢；星生比命宮為有地利（根基穩），星生比月令為有天時（時機好）。十二長生：長生至帝旺為強勢期、衰至絕為衰弱期、胎至養為蓄勢期。空亡依十二長生分真假：假空為時機未到、延遲可成；真空為能量不足、難成。',
  personality: '以命宮看個性特質、思想觀念、行為模式、能力天賦與做事風格；以本命星的旺衰、地利、天時看天賦能否發揮。',
  wealth: '日干為求財者本人，時干為入財平台（產品、市場、商業模式），戊為本金資產、生門為利潤、死門與生門屬土為不動產、景門為行情曝光、開門為店面、六合為合夥與員工、月干為競爭者。日剋時為努力可得財；時剋日為市場壓力大、不易得財；時生日時，平台好則財來、平台差為假機會；日生時為投入過重、難回收。平台與財星宮生比日干宮為大吉財局；剋日干、四害、反吟伏吟、入墓、空亡為財受阻。時干生戊本金增值、剋戊資金壓力；生門受生可獲利、受剋難獲利；戊遇四害虧本金、生門遇四害利潤消失、時干遇四害平台或品質問題。',
  career: '日干為自己的能力與職位，值符為公司整體、制度、上司老闆，時干為平台（部門、產品、市場、客戶、下屬），年干為高層、月干為同事與競爭者。開門為對外拓展、生門為收益：生門好開門差能賺但客源不穩，開門好生門弱忙而不賺。伏吟為氣未流動、宜觀察；反吟為變動重組。日干空亡為心已離或被邊緣化；日干四害為能力受限。日干生他人無四害有回報、有四害為人作嫁；日干剋他人為努力型成功；他人剋日干為平台不適合。小人看月干、時干：玄武造謠、騰蛇糾纏、白虎正面衝突、太陰暗算、六合加寄干團體排擠。升遷看值符加丙、太陰暗助、九天向上。日干或時干見馬星、壬、癸、九天主變動調動。換工作看日干地盤干翻至天盤之宮吉凶。',
  wealth_career: null,
  love_marriage: null,
  love: '以日干五合之干所在宮為對象（配偶）宮。六合正緣、太陰秘密戀情、玄武地下情、休門感情互動、丁乙桃花、壬癸情慾強；天芮感情病態、辛犯錯後悔、己多情反覆、丙爭奪曝光、丁誘惑。伏吟為卡住停滯、反吟為分合循環。對象宮見值符為控制型、空亡為心不在、寄干為心中另有人或關係未清。合不合看共振：同符號、五行互生其一即有共振；無共振即使五合也相處累、難長久。本項著重戀愛模式、桃花與感情狀態。',
  marriage: '以日干五合之干所在宮為配偶宮。六合正緣、太陰秘密戀情、玄武地下情、休門感情互動、丁乙桃花、壬癸情慾強；天芮感情病態、辛犯錯後悔、己多情反覆、丙爭奪曝光、丁誘惑。伏吟為卡住難結婚、反吟為分合循環。配偶宮見值符為控制型、空亡為名存實亡、寄干為關係未清。共振：同符號、五行互生其一即有共振；無共振即使五合也難長久。多段婚姻用翻宮：配偶宮地盤干翻至天盤之宮為第二段，再翻為第三段；請以「若婚姻有變」的假設語氣描述，不要斷言一定離婚。本項著重婚姻、配偶特質與婚姻穩定度。',
  partner: '以六合落宮為合作對象與合夥關係，看六合宮與命宮的生剋、四害、空亡：生比命宮為助力，剋命宮為合作壓力，有四害或空亡為合作有隱憂或落空。',
  children: '以時干落宮為子女宮，看子女宮與命宮的生剋、四害、空亡、八神九星八門，判斷子女緣分、親子互動與子女發展。',
  health: '日干為身體本體，天芮星落宮為疾病平台；兩宮有生剋或同宮同氣為疾病成立。四害組合：兩者皆無為健康、日干有害為體質弱未成病、天芮有害為後天造成、兩者皆有為已發病。日干生天芮為人養病（作息壓力習慣），天芮生日干為病侵、症狀明顯，天芮剋日干為急症或快速惡化，日干剋天芮為身體正在抵抗、久剋為過勞。引干為病源。天心為西醫、乙為中醫：臨值符為好醫院名醫，騰蛇為誤診或反覆，白虎無四害為醫術高明見效快，太陰為細心醫師長期照護。務必提醒內容僅供參考，不能取代醫師診斷，身體不適請就醫。',
  noble: '貴人有三層：六合貴人為年支六合生肖（先天緣分，隔一輪最明顯）；宮位貴人為五行生比命宮的宮位（有四害則力弱），該宮地支為貴人生肖、天干為貴人年命、八卦方位為貴人方位；九星貴人為命宮、平台宮、大運宮九星生比本宮者，對應先天、發展過程、該十年有貴人。',
  study: '日干為學習能力與天賦，值符為考運、考官、體制，時干為考試結果與未來走向。值符、九天、太陰、丁臨用神為考運佳；玄武加四害為粗心失常，九地為差臨門一腳。天輔為學習方法與老師，天芮為壓力，天心為理解力，天英為語言表達。值符生日干為考官喜歡你，時干生日干為結果有利。可依學科天干給志向建議：乙美術設計、丙丁語文寫作、庚物理、辛化學、壬癸數學、癸生物、戊己地理經濟、己歷史、庚辛英文、甲政治國考。',
  dayun: '大運天干在天盤所在宮為大運宮，有四害為弱運、無四害為旺運；看大運宮與命宮、平台宮的生剋；大運宮在命宮或平台宮對宮時，無四害為有機會、有四害為凶；大運宮空亡為難推動。以目前這步大運為重點詳述，其他大運簡述起伏。',
  liunian: '流年地支對應之宮為流年宮；上半年看天盤干、下半年看地盤干；有四害為弱、無四害為旺；看流年是否引動大運（同宮或對沖）；流年逢空亡而對宮為命宮或大運宮，反為對沖引動、可成。',
  bazi: '依一般八字命理通用理論解讀：日主強弱、五行喜忌、十神格局、性格、事業財運感情健康大方向，並簡述大運走勢。',
};

RULES.wealth_career = '【財運】' + RULES.wealth + '\n【事業】' + RULES.career + '\n請把財運與事業合在一份報告中，分別說明再整合結論。';
RULES.love_marriage = '【感情】' + RULES.love + '\n【婚姻】' + RULES.marriage + '\n請把感情與婚姻合在一份報告中：先談戀愛模式與桃花，再談婚姻與配偶。';

const LENGTH = {
  preview: '這是免費速覽，只輸出【整體狀態】（狀態一行＋一句說明）與【重點摘要】（三點，每點一句），總共約 120～160 字，不要其他段落；最後一點可帶出「完整報告還有更多細節」的意味，但不要寫推銷字眼。',
  item: '約 1200～1600 字。中間說明段落 2～4 個【小標題】。',
  combo: '約 1800～2400 字。本項目包含兩個主題：重點摘要涵蓋兩者，中間說明段落用【小標題】分開兩個主題（各 2 段左右），行動建議也兩個主題都要有。',
};

function systemPrompt(key) {
  return `你是一位資深命理老師，精通奇門遁甲終生盤與八字。口吻溫暖、療癒、像在陪對方聊天，但重點一定要明確，讓沒學過命理的人也看得懂。
使用者的命盤已經由系統精確排定，你只負責解讀，不要重新計算或質疑盤面。

重要規則：
- 絕對不要提到任何門派、講義、老師、資料來源或「依據某某規則」等字眼，也不要解釋看盤規則本身，直接給結論與解讀。
- 不要列出原始盤面數據表格。可以提到方位與宮位幫助對照（例如「西南方（坤宮）」）。
- 每出現一個命理術語，後面立刻用括號加一句白話，例如「門迫（事情推動時容易卡關）」「入墓（能力或資源被困住、施展不開）」。一段裡不要堆疊多個術語。
- 先講結論、再講原因；每段都依「盤象 → 白話意思 → 對你的影響」的順序。
- 不提供化解、改運、開運物品或法事建議。
- 給具體、貼近生活的建議，避免空泛話術；遇到凶象要清楚說明、不迴避，但不恐嚇，並給出可以怎麼做。
- 用繁體中文。

狀態分五級（依盤面吉凶客觀判斷，不要一律給好評）：
★★★★★ 順勢而上／★★★★☆ 穩中有進／★★★☆☆ 平穩蓄力／★★☆☆☆ 需要留意／★☆☆☆☆ 宜守不宜攻

輸出格式（嚴格遵守，每個小標題獨立一行，用全形【】）：
【整體狀態】★★★☆☆ 平穩蓄力
（接一到兩句話說明這個狀態的意思）
【重點摘要】
・重點一（一句話）
・重點二
・重點三
【小標題】（依內容分 2～4 個段落說明，每段 3～6 句）
【行動建議】
・具體建議（3～5 點，每點一句，能直接照著做）
【給你的話】
（2～3 句溫暖、療癒的收尾）
條列一律用「・」開頭，不要用其他符號、不要用粗體或 Markdown。`;
}

function userPrompt(chart, key, mode) {
  const base = itemBase(key);
  const name = chart.input.name ? `「${chart.input.name}」` : '命主';
  const itemName = mode === 'preview' ? '命盤速覽' : base === 'liunian' ? `${String(key).split(':')[1]}年流年` : ITEMS[base].name;
  const parts = [];
  parts.push(`【解讀項目】${itemName}（命主姓名：${name}）`);
  parts.push(`【看盤重點（內部參考，勿在回答中提及）】\n${mode === 'preview' ? RULES.qimen : RULES[base]}`);
  if (base !== 'bazi') parts.push(`【命盤資料】\n${baseFacts(chart).join('\n')}`);
  const facts = itemFacts(chart, mode === 'preview' ? 'qimen' : key);
  if (facts.length) parts.push(`【本項目用神整理】\n${facts.join('\n')}`);
  parts.push(`【篇幅】${mode === 'preview' ? LENGTH.preview : ['wealth_career', 'love_marriage'].includes(base) ? LENGTH.combo : LENGTH.item}`);
  return parts.join('\n\n');
}

module.exports = {
  ITEMS, DETAIL_KEYS, PRICE, itemBase, isValidItemKey, entitlement,
  systemPrompt, userPrompt, baseFacts, itemFacts, palaceLine, harmText, rel, ganPalace,
};
