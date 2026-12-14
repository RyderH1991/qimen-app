/*!
 * qimen-engine.js — 奇門終生盤排盤引擎（瀏覽器與後端共用）
 * 依賴：lunar-javascript（瀏覽器以 <script> 載入，後端 require）
 */
;(function (root, factory) {
  if (typeof module !== 'undefined' && module.exports) {
    module.exports = factory(require('lunar-javascript'));
  } else {
    root.QimenEngine = factory(root);
  }
})(typeof self !== 'undefined' ? self : this, function (L) {
  'use strict';
  const Solar = L.Solar, Lunar = L.Lunar;

  // ---------------- 基本常數 ----------------
  const GAN = '甲乙丙丁戊己庚辛壬癸'.split('');
  const ZHI = '子丑寅卯辰巳午未申酉戌亥'.split('');
  const GAN_WX = { 甲: '木', 乙: '木', 丙: '火', 丁: '火', 戊: '土', 己: '土', 庚: '金', 辛: '金', 壬: '水', 癸: '水' };
  const ZHI_NUM = Object.fromEntries(ZHI.map((z, i) => [z, i + 1]));

  // 洛書宮號：1坎 2坤 3震 4巽 5中 6乾 7兌 8艮 9離
  const PALACE = { 1: '坎', 2: '坤', 3: '震', 4: '巽', 5: '中', 6: '乾', 7: '兌', 8: '艮', 9: '離' };
  const PALACE_NO = Object.fromEntries(Object.entries(PALACE).map(([n, p]) => [p, +n]));
  const PALACE_DIR = { 坎: '北', 艮: '東北', 震: '東', 巽: '東南', 離: '南', 坤: '西南', 兌: '西', 乾: '西北', 中: '中' };
  const PALACE_WX = { 坎: '水', 艮: '土', 震: '木', 巽: '木', 離: '火', 坤: '土', 兌: '金', 乾: '金', 中: '土' };
  const PALACE_YY = { 坎: '陽', 艮: '陽', 震: '陽', 乾: '陽', 巽: '陰', 離: '陰', 坤: '陰', 兌: '陰' };
  const PALACE_ZHI = { 坎: ['子'], 艮: ['丑', '寅'], 震: ['卯'], 巽: ['辰', '巳'], 離: ['午'], 坤: ['未', '申'], 兌: ['酉'], 乾: ['戌', '亥'] };
  const ZHI_PALACE = {};
  Object.entries(PALACE_ZHI).forEach(([p, zs]) => zs.forEach((z) => (ZHI_PALACE[z] = PALACE_NO[p])));
  // 外圈順時針（上南下北的畫面）：坎→艮→震→巽→離→坤→兌→乾
  const RING = [1, 8, 3, 4, 9, 2, 7, 6];
  const ringIdx = (p) => RING.indexOf(p);
  const ringAt = (i) => RING[((i % 8) + 8) % 8];

  const YIQI = ['戊', '己', '庚', '辛', '壬', '癸', '丁', '丙', '乙']; // 三奇六儀飛盤序
  const STAR_ORIG = { 1: '天蓬', 8: '天任', 3: '天沖', 4: '天輔', 9: '天英', 2: '天芮', 7: '天柱', 6: '天心' };
  const STAR_WX = { 天蓬: '水', 天任: '土', 天沖: '木', 天輔: '木', 天英: '火', 天芮: '土', 天柱: '金', 天心: '金' };
  const DOOR_ORIG = { 1: '休', 8: '生', 3: '傷', 4: '杜', 9: '景', 2: '死', 7: '驚', 6: '開' };
  const GODS = ['值符', '騰蛇', '太陰', '六合', '白虎', '玄武', '九地', '九天'];
  const XUN_YI = { 子: '戊', 戌: '己', 申: '庚', 午: '辛', 辰: '壬', 寅: '癸' }; // 甲X旬 → 符頭干
  const MA = { 寅: '申', 午: '申', 戌: '申', 申: '寅', 子: '寅', 辰: '寅', 巳: '亥', 酉: '亥', 丑: '亥', 亥: '巳', 卯: '巳', 未: '巳' };

  // 四害規則
  const XING = { 戊: 3, 己: 2, 庚: 8, 辛: 9, 壬: 4, 癸: 4 };
  const MU = { 2: ['癸'], 8: ['庚', '丁', '己'], 6: ['乙', '丙', '戊'], 4: ['辛', '壬'] };
  const PO = { 4: ['驚', '開'], 3: ['驚', '開'], 9: ['休'], 2: ['傷', '杜'], 8: ['傷', '杜'], 7: ['景'], 6: ['景'], 1: ['生', '死'] };

  // 十二長生：各干長生起點，陽干順行、陰干逆行
  const CS_NAMES = ['長生', '沐浴', '冠帶', '臨官', '帝旺', '衰', '病', '死', '墓', '絕', '胎', '養'];
  const CS_START = { 甲: '亥', 丙: '寅', 戊: '寅', 庚: '巳', 壬: '申', 乙: '午', 丁: '酉', 己: '酉', 辛: '子', 癸: '卯' };
  function changSheng(gan, zhi) {
    const s = ZHI.indexOf(CS_START[gan]), z = ZHI.indexOf(zhi);
    const yang = GAN.indexOf(gan) % 2 === 0;
    const k = yang ? (z - s + 12) % 12 : (s - z + 12) % 12;
    return CS_NAMES[k];
  }

  // ---------------- 出生地點 ----------------
  const PLACES = [
    { id: 'TPE', name: '台北市', lon: 121.56, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'NTPC', name: '新北市', lon: 121.46, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'KEE', name: '基隆市', lon: 121.74, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'TYN', name: '桃園市', lon: 121.30, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'HSZ', name: '新竹市', lon: 120.97, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'HSQ', name: '新竹縣', lon: 121.01, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'MIA', name: '苗栗縣', lon: 120.82, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'TXG', name: '台中市', lon: 120.68, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'CHA', name: '彰化縣', lon: 120.54, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'NAN', name: '南投縣', lon: 120.68, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'YUN', name: '雲林縣', lon: 120.43, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'CYI', name: '嘉義市', lon: 120.45, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'CYQ', name: '嘉義縣', lon: 120.30, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'TNN', name: '台南市', lon: 120.21, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'KHH', name: '高雄市', lon: 120.31, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'PIF', name: '屏東縣', lon: 120.49, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'ILA', name: '宜蘭縣', lon: 121.75, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'HUA', name: '花蓮縣', lon: 121.60, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'TTT', name: '台東縣', lon: 121.15, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'PEN', name: '澎湖縣', lon: 119.57, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'KIN', name: '金門縣', lon: 118.32, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'LIE', name: '連江縣（馬祖）', lon: 119.95, tz: 'Asia/Taipei', group: '台灣' },
    { id: 'HKG', name: '香港', lon: 114.17, tz: 'Asia/Hong_Kong', group: '港澳中國' },
    { id: 'MAC', name: '澳門', lon: 113.54, tz: 'Asia/Macau', group: '港澳中國' },
    { id: 'PEK', name: '北京', lon: 116.40, tz: 'Asia/Shanghai', group: '港澳中國' },
    { id: 'SHA', name: '上海', lon: 121.47, tz: 'Asia/Shanghai', group: '港澳中國' },
    { id: 'CAN', name: '廣州', lon: 113.26, tz: 'Asia/Shanghai', group: '港澳中國' },
    { id: 'SZX', name: '深圳', lon: 114.06, tz: 'Asia/Shanghai', group: '港澳中國' },
    { id: 'XMN', name: '廈門', lon: 118.09, tz: 'Asia/Shanghai', group: '港澳中國' },
    { id: 'FOC', name: '福州', lon: 119.30, tz: 'Asia/Shanghai', group: '港澳中國' },
    { id: 'SIN', name: '新加坡', lon: 103.82, tz: 'Asia/Singapore', group: '亞洲' },
    { id: 'KUL', name: '吉隆坡', lon: 101.69, tz: 'Asia/Kuala_Lumpur', group: '亞洲' },
    { id: 'BKK', name: '曼谷', lon: 100.50, tz: 'Asia/Bangkok', group: '亞洲' },
    { id: 'MNL', name: '馬尼拉', lon: 120.98, tz: 'Asia/Manila', group: '亞洲' },
    { id: 'TYO', name: '東京', lon: 139.69, tz: 'Asia/Tokyo', group: '亞洲' },
    { id: 'OSA', name: '大阪', lon: 135.50, tz: 'Asia/Tokyo', group: '亞洲' },
    { id: 'SEL', name: '首爾', lon: 126.98, tz: 'Asia/Seoul', group: '亞洲' },
    { id: 'SYD', name: '雪梨', lon: 151.21, tz: 'Australia/Sydney', group: '其他' },
    { id: 'MEL', name: '墨爾本', lon: 144.96, tz: 'Australia/Melbourne', group: '其他' },
    { id: 'YVR', name: '溫哥華', lon: -123.12, tz: 'America/Vancouver', group: '其他' },
    { id: 'YYZ', name: '多倫多', lon: -79.38, tz: 'America/Toronto', group: '其他' },
    { id: 'LAX', name: '洛杉磯', lon: -118.24, tz: 'America/Los_Angeles', group: '其他' },
    { id: 'SFO', name: '舊金山', lon: -122.42, tz: 'America/Los_Angeles', group: '其他' },
    { id: 'NYC', name: '紐約', lon: -74.01, tz: 'America/New_York', group: '其他' },
    { id: 'LON', name: '倫敦', lon: -0.13, tz: 'Europe/London', group: '其他' },
  ];
  const placeById = (id) => PLACES.find((p) => p.id === id);

  // ---------------- 時間校正 ----------------
  function tzOffsetMin(utcMs, tz) {
    const f = new Intl.DateTimeFormat('en-US', {
      timeZone: tz, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit',
    });
    const p = {};
    f.formatToParts(new Date(utcMs)).forEach((x) => (p[x.type] = x.value));
    return (Date.UTC(+p.year, +p.month - 1, +p.day, +p.hour % 24, +p.minute, +p.second) - utcMs) / 60000;
  }
  function localToUtc(y, m, d, h, mi, tz) {
    const naive = Date.UTC(y, m - 1, d, h, mi);
    let utc = naive - tzOffsetMin(naive, tz) * 60000;
    utc = naive - tzOffsetMin(utc, tz) * 60000;
    return utc;
  }
  function equationOfTime(utcMs) {
    const dt = new Date(utcMs);
    const start = Date.UTC(dt.getUTCFullYear(), 0, 1);
    const n = Math.floor((utcMs - start) / 86400000) + 1;
    const b = (2 * Math.PI * (n - 81)) / 364;
    return 9.87 * Math.sin(2 * b) - 7.53 * Math.cos(b) - 1.5 * Math.sin(b); // 分鐘
  }
  const pad = (n) => String(n).padStart(2, '0');
  const fmt = (o) => `${o.y}/${pad(o.m)}/${pad(o.d)} ${pad(o.h)}:${pad(o.mi)}`;

  /**
   * 輸入時間 → 真太陽時
   * place: 地點 id，或 { lon, utcOffset }（自訂，utcOffset 以小時計，不含夏令時）
   */
  function trueSolarTime(y, m, d, h, mi, place) {
    let utc, dst = false, lon, label;
    if (typeof place === 'string') {
      const p = placeById(place);
      if (!p) throw new Error('未知的出生地點');
      lon = p.lon; label = p.name;
      utc = localToUtc(y, m, d, h, mi, p.tz);
      const off = tzOffsetMin(utc, p.tz);
      const jan = tzOffsetMin(Date.UTC(y, 0, 15), p.tz), jul = tzOffsetMin(Date.UTC(y, 6, 15), p.tz);
      const std = Math.min(jan, jul);
      // 台灣 1937–1945 為日本時間 +9（非夏令時），不視為夏令時
      dst = off > std;
    } else {
      lon = +place.lon; label = place.name || `經度 ${lon}`;
      utc = Date.UTC(y, m - 1, d, h, mi) - (+place.utcOffset) * 3600000;
    }
    const corrMin = lon * 4 + equationOfTime(utc);
    const ts = new Date(utc + corrMin * 60000);
    const out = { y: ts.getUTCFullYear(), m: ts.getUTCMonth() + 1, d: ts.getUTCDate(), h: ts.getUTCHours(), mi: ts.getUTCMinutes() };
    return { input: { y, m, d, h, mi }, inputText: fmt({ y, m, d, h, mi }), dst, placeName: label, solar: out, solarText: fmt(out) };
  }

  // ---------------- 四柱與局數 ----------------
  function hourBranchIdx(h) { return Math.floor(((h + 1) % 24) / 2); }
  function hourPillar(dayGan, h) {
    const zi = hourBranchIdx(h);
    const start = ((GAN.indexOf(dayGan) % 5) * 2) % 10; // 五鼠遁：甲己起甲子
    return GAN[(start + zi) % 10] + ZHI[zi];
  }

  function allSolsticesAround(y) {
    const list = [];
    for (const yy of [y - 1, y, y + 1]) {
      const t = Lunar.fromYmd(yy, 1, 1).getJieQiTable();
      for (const k of ['夏至', '冬至']) if (t[k]) list.push({ name: k, s: t[k] });
    }
    return list;
  }
  function cmpSolar(a, b) {
    const ka = a.getYear() * 1e10 + a.getMonth() * 1e8 + a.getDay() * 1e6 + a.getHour() * 1e4 + a.getMinute() * 1e2 + a.getSecond();
    const kb = b.getYear() * 1e10 + b.getMonth() * 1e8 + b.getDay() * 1e6 + b.getHour() * 1e4 + b.getMinute() * 1e2 + b.getSecond();
    return ka - kb;
  }

  /** 以（已校正的）時間算四柱、局數、陰陽遁。換日以 00:00 為界，晚子時用當日日干推時干。 */
  function pillarsAndJu(t, opts) {
    opts = opts || {};
    const solar = Solar.fromYmdHms(t.y, t.m, t.d, t.h, t.mi, 0);
    const lunar = solar.getLunar();
    const yearGZ = lunar.getYearInGanZhiExact();
    const monthGZ = lunar.getMonthInGanZhiExact();
    let dayGZ = lunar.getDayInGanZhi();
    let hourGZ;
    let lunarDay = lunar.getDay(), lunarMonth = Math.abs(lunar.getMonth()), lunarYearZhi = lunar.getYearZhi();
    if (opts.lateZiNextDay && t.h === 23) {
      // 僅供與舊系統比對用：23 點換隔日
      const nx = Solar.fromYmdHms(t.y, t.m, t.d, 0, 0, 0).next(1).getLunar();
      dayGZ = nx.getDayInGanZhi();
      lunarDay = nx.getDay(); lunarMonth = Math.abs(nx.getMonth()); lunarYearZhi = nx.getYearZhi();
    }
    hourGZ = hourPillar(dayGZ[0], t.h);
    const hourZhi = hourGZ[1];
    const sum = ZHI_NUM[lunarYearZhi] + lunarMonth + lunarDay + ZHI_NUM[hourZhi];
    const ju = sum % 9 === 0 ? 9 : sum % 9;
    // 陰陽遁：以最近一次的夏至/冬至交節時刻為界
    let last = null;
    for (const x of allSolsticesAround(t.y)) {
      if (cmpSolar(x.s, solar) <= 0 && (!last || cmpSolar(x.s, last.s) > 0)) last = x;
    }
    const yang = last.name === '冬至';
    return {
      year: yearGZ, month: monthGZ, day: dayGZ, hour: hourGZ,
      lunarText: lunar.toString().replace(/^.*?年/, (s) => s),
      lunar: { yearZhi: lunarYearZhi, month: lunarMonth, day: lunarDay, leap: lunar.getMonth() < 0 },
      juSum: sum, ju, yang, dun: (yang ? '陽遁' : '陰遁') + ju + '局',
    };
  }

  // ---------------- 奇門排盤 ----------------
  function buildQimen(p) {
    const { ju, yang } = p;
    const dir = yang ? 1 : -1;
    // 地盤
    const diAt = {}; // 宮號 → 干（含中5）
    YIQI.forEach((g, i) => { const pal = ((ju - 1 + dir * i) % 9 + 9) % 9 + 1; diAt[pal] = g; });
    const di = {}; RING.forEach((pal) => (di[pal] = [diAt[pal]])); di[2].push(diAt[5]);
    const diPalaceOf = (g) => { for (const k in diAt) if (diAt[k] === g) return +k; return null; };
    const outer = (pal) => (pal === 5 ? 2 : pal);

    const hourGan = p.hour[0], hourZhi = p.hour[1];
    const xunIdx = (ZHI.indexOf(hourZhi) - GAN.indexOf(hourGan) + 12) % 12; // 旬首地支
    const xunZhi = ZHI[xunIdx];
    const fuTou = XUN_YI[xunZhi];
    const hGan = hourGan === '甲' ? fuTou : hourGan; // 時干為甲則以符頭干代
    const kongWang = [ZHI[(xunIdx + 10) % 12], ZHI[(xunIdx + 11) % 12]];

    const fuSrcRaw = diPalaceOf(fuTou);
    const fuSrc = outer(fuSrcRaw);
    const target = outer(diPalaceOf(hGan)); // 地盤時干宮＝值符落宮
    const k = ringIdx(target) - ringIdx(fuSrc);

    // 天盤
    const tian = {};
    RING.forEach((pal, i) => (tian[ringAt(i + k)] = di[pal].slice()));
    // 九星
    const star = {};
    RING.forEach((pal, i) => (star[ringAt(i + k)] = STAR_ORIG[pal]));
    const zhiFuStar = STAR_ORIG[fuSrc];
    // 八神
    const god = {};
    GODS.forEach((g, i) => (god[ringAt(ringIdx(target) + dir * i)] = g));
    // 八門：由旬首數到時干，飛盤
    const zhiShiDoor = DOOR_ORIG[fuSrc];
    const steps = GAN.indexOf(hourGan);
    let dp = fuSrcRaw;
    for (let i = 0; i < steps; i++) dp = ((dp - 1 + dir) % 9 + 9) % 9 + 1;
    const doorDest = outer(dp);
    const k2 = ringIdx(doorDest) - ringIdx(fuSrc);
    const door = {};
    RING.forEach((pal, i) => (door[ringAt(i + k2)] = DOOR_ORIG[pal]));
    // 引干
    const tianPalaceOf = (g) => { for (const pal of RING) if (tian[pal].includes(g)) return pal; return null; };
    const hTian = tianPalaceOf(hGan);
    const k3 = ringIdx(doorDest) - ringIdx(hTian);
    let yin = {};
    let yinFuyin = false;
    if (k === 0 && k3 === 0) {
      // 伏吟：時干入中宮改飛盤
      yinFuyin = true;
      // 時干入中宮飛盤；若時干本身就是中宮（寄坤）之干，改由艮宮起飛
      const startPal = diAt[5] === hGan ? 8 : 5;
      const start = YIQI.indexOf(hGan);
      const at = {};
      for (let i = 0; i < 9; i++) { const pal = ((startPal - 1 + dir * i) % 9 + 9) % 9 + 1; at[pal] = YIQI[(start + i) % 9]; }
      RING.forEach((pal) => (yin[pal] = [at[pal]])); yin[2].push(at[5]);
    } else {
      RING.forEach((pal, i) => (yin[ringAt(i + k3)] = tian[pal].slice()));
    }

    // 空亡、馬星
    const kongPalaces = [...new Set(kongWang.map((z) => ZHI_PALACE[z]))];
    const maZhi = MA[hourZhi];
    const maPalace = ZHI_PALACE[maZhi];

    // 各宮整理＋四害＋十二長生
    const palaces = {};
    RING.forEach((pal) => {
      const name = PALACE[pal];
      const harm = (g) => ({
        gan: g,
        xing: XING[g] === pal,
        mu: (MU[pal] || []).includes(g),
        cs: PALACE_ZHI[name].map((z) => ({ zhi: z, state: changSheng(g, z) })),
      });
      palaces[pal] = {
        no: pal, name, dir: PALACE_DIR[name], wx: PALACE_WX[name], zhi: PALACE_ZHI[name],
        god: god[pal], star: star[pal], door: door[pal],
        doorPo: (PO[pal] || []).includes(door[pal]),
        tian: tian[pal].map(harm), di: di[pal].map(harm), yin: yin[pal].slice(),
        kong: kongPalaces.includes(pal), ma: maPalace === pal,
      };
    });

    // 用神定宮（甲以值符落宮）
    const ganPalace = (g) => (g === '甲' ? target : tianPalaceOf(g));
    return {
      xun: '甲' + xunZhi, fuTou, hourGanUsed: hGan, kongWang, maZhi,
      zhiFuStar, zhiFuPalace: target, zhiShiDoor, zhiShiPalace: doorDest, zhiShiRaw: dp,
      fuyin: k === 0, yinFuyin,
      starFuyin: ((k % 8) + 8) % 8 === 0, starFanyin: ((k % 8) + 8) % 8 === 4,
      doorFuyin: ((k2 % 8) + 8) % 8 === 0, doorFanyin: ((k2 % 8) + 8) % 8 === 4,
      jiPalace: 2, // 中宮干寄坤
      palaces, ganPalace, tianPalaceOf, diPalaceOf: (g) => outer(diPalaceOf(g)),
    };
  }

  // ---------------- 八字大運 ----------------
  function baziYun(t, gender) {
    const ec = Solar.fromYmdHms(t.y, t.m, t.d, t.h, t.mi, 0).getLunar().getEightChar();
    ec.setSect(2);
    const yun = ec.getYun(gender === 'M' ? 1 : 0);
    const list = yun.getDaYun(10).filter((d) => d.getGanZhi()).map((d) => ({
      ganZhi: d.getGanZhi(), startAge: d.getStartAge(), endAge: d.getEndAge(), startYear: d.getStartYear(), endYear: d.getEndYear(),
    }));
    return { start: { years: yun.getStartYear(), months: yun.getStartMonth(), days: yun.getStartDay() }, forward: yun.isForward(), list };
  }
  function yearGanZhi(year) {
    return GAN[(year - 4) % 10 < 0 ? (year - 4) % 10 + 10 : (year - 4) % 10] + ZHI[((year - 4) % 12 + 12) % 12];
  }

  // ---------------- 主函式 ----------------
  /**
   * input: { y, m, d, h, mi, place, gender:'M'|'F', name, nowYear }
   * opts.noCorrection：不做真太陽時校正（比對用）
   */
  function computeChart(input, opts) {
    opts = opts || {};
    const time = opts.noCorrection
      ? { inputText: fmt(input), solar: { y: input.y, m: input.m, d: input.d, h: input.h, mi: input.mi }, solarText: fmt(input), dst: false, placeName: '' }
      : trueSolarTime(input.y, input.m, input.d, input.h, input.mi, input.place);
    const t = time.solar;
    const pj = pillarsAndJu(t, opts);
    const qm = buildQimen(pj);

    const mingNo = qm.ganPalace(pj.day[0]);
    const pingNo = qm.ganPalace(pj.hour[0]);
    const nowYear = input.nowYear || new Date().getFullYear();
    let bazi = null, daYunNow = null, liuNian = [];
    if (input.gender) {
      bazi = baziYun(t, input.gender);
      daYunNow = bazi.list.find((d) => nowYear >= d.startYear && nowYear <= d.endYear) || null;
      for (let y = nowYear; y < nowYear + 10; y++) {
        const gz = yearGanZhi(y);
        liuNian.push({ year: y, ganZhi: gz, palace: ZHI_PALACE[gz[1]] });
      }
    }
    const daYunPalace = daYunNow ? qm.ganPalace(daYunNow.ganZhi[0]) : null;
    return {
      version: 1,
      input: { name: input.name || '', gender: input.gender || '', place: input.place, y: input.y, m: input.m, d: input.d, h: input.h, mi: input.mi },
      time, pillars: { year: pj.year, month: pj.month, day: pj.day, hour: pj.hour },
      lunar: pj.lunar, ju: pj.ju, yang: pj.yang, dun: pj.dun,
      xun: qm.xun, fuTou: qm.fuTou, kongWang: qm.kongWang, maZhi: qm.maZhi,
      zhiFuStar: qm.zhiFuStar, zhiFuPalace: qm.zhiFuPalace, zhiShiDoor: qm.zhiShiDoor, zhiShiPalace: qm.zhiShiPalace, zhiShiRaw: qm.zhiShiRaw,
      palaces: qm.palaces,
      geju: { starFuyin: qm.starFuyin, starFanyin: qm.starFanyin, doorFuyin: qm.doorFuyin, doorFanyin: qm.doorFanyin },
      zhongGan: qm.palaces[2].di[1] ? qm.palaces[2].di[1].gan : null,
      keyPalaces: {
        ming: mingNo, ping: pingNo,
        yearGan: qm.ganPalace(pj.year[0]), monthGan: qm.ganPalace(pj.month[0]),
        daYun: daYunPalace,
      },
      benMingStar: qm.palaces[mingNo].star,
      bazi, daYunNow, liuNian,
    };
  }

  return {
    computeChart, trueSolarTime, PLACES, placeById, PALACE, PALACE_NO, PALACE_DIR, PALACE_WX, PALACE_YY, PALACE_ZHI,
    GAN_WX, STAR_WX, changSheng, yearGanZhi, ZHI_PALACE,
  };
});
