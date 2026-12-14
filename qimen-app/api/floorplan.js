// api/floorplan.js
// 平面圖奇門風水分析
// POST { action:'detect', chartId, image:{data,mediaType}, topDir }      → 免費：AI 辨識各宮對應空間
// POST { action:'buy', chartId, plan:'fs_basic'|'fs_full', floorplanId?, title, topDir, mapping, familyIds[] }
//      → 扣點（風水大方向 300／風水完整 1000，升級補差額）並產生報告（同一份平面圖重看不扣點）

const A = require('./_lib/chart-ai.js');
const { callClaude } = require('./_lib/claude.js');
const { getUserId, db } = require('./_lib/auth.js');
const { computeFor } = require('./charts.js');

const PALACES = ['坎', '艮', '震', '巽', '離', '坤', '兌', '乾'];
const DIR = { 坎: '北', 艮: '東北', 震: '東', 巽: '東南', 離: '南', 坤: '西南', 兌: '西', 乾: '西北' };
const PNO = { 坎: 1, 坤: 2, 震: 3, 巽: 4, 乾: 6, 兌: 7, 艮: 8, 離: 9 };

async function loadChart(supabase, userId, id) {
  const { data: row } = await supabase.from('charts').select('*').eq('id', id).eq('line_user_id', userId).single();
  if (!row) return null;
  return JSON.parse(JSON.stringify(computeFor({ name: row.name, gender: row.gender, y: row.birth_y, m: row.birth_m, d: row.birth_d, h: row.birth_h, mi: row.birth_mi, place: row.place })));
}

function cleanMapping(m) {
  const out = {};
  PALACES.concat(['中']).forEach((p) => { out[p] = String((m && m[p]) || '').slice(0, 120); });
  return out;
}

const SYS = `你是一位資深奇門遁甲風水老師，語氣沉穩、專業、溫和。
使用者的命盤與房屋九宮對應已由系統排定，你只負責解讀，不要重新計算或質疑。
重要規則：
- 絕對不要提到任何門派、講義、老師、資料來源或看盤規則本身，直接給結論與建議。
- 不提供化解、開運物品、法事或改運建議；只談空間用途、動線、擺設、物件放置與設計方向。
- 方位一律寫「方位（宮名）」，例如「西南方（坤宮）」，方便對照平面圖。
- 不要建議變更結構牆、管線等需要施工許可的項目；以家具、動線、用途調整為主。
- 用繁體中文，具體、貼近生活。`;

function houseFacts(chart, mapping) {
  const lines = [];
  PALACES.forEach((p) => {
    const n = PNO[p];
    const pal = chart.palaces[n];
    lines.push(`${DIR[p]}方（${p}宮）空間：${mapping[p] || '（無或未標示）'}｜八神${pal.god}｜九星${pal.star}｜八門${pal.door}門｜天盤干${pal.tian.map((x) => x.gan).join('')}｜地盤干${pal.di.map((x) => x.gan).join('')}｜四害：${A.harmText(pal).join('、') || '無'}`);
  });
  lines.push(`中宮空間：${mapping['中'] || '（未標示）'}`);
  return lines;
}

function personLine(label, c) {
  const kp = c.keyPalaces;
  const m = c.palaces[kp.ming], p = c.palaces[kp.ping];
  return `${label}（${c.input.name || '未命名'}，日干${c.pillars.day[0]}）：命宮在${m.dir}方（${m.name}宮），平台宮在${p.dir}方（${p.name}宮）；本人盤中四害宮位：${[1, 8, 3, 4, 9, 2, 7, 6].filter((n) => A.harmText(c.palaces[n]).length).map((n) => c.palaces[n].dir + '方（' + c.palaces[n].name + '宮）').join('、') || '無'}`;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const userId = getUserId(req);
  if (!userId) return res.status(401).json({ error: '請先使用 LINE 登入', code: 'not_logged_in' });
  const b = req.body || {};
  const supabase = db();

  try {
    const chart = await loadChart(supabase, userId, b.chartId);
    if (!chart) return res.status(404).json({ error: '找不到宅主命盤' });

    // ---------- 免費：辨識各宮空間 ----------
    if (b.action === 'detect') {
      const img = b.image || {};
      if (!img.data || !/^image\/(jpeg|png|webp)$/.test(img.mediaType || '')) return res.status(400).json({ error: '請上傳平面圖圖片' });
      if (img.data.length > 4_000_000) return res.status(413).json({ error: '圖片太大，請縮小後再上傳' });
      const prompt = `這是一張住宅平面圖，系統已在房屋範圍畫上九宮格，每一格標有宮名（坎、艮、震、巽、離、坤、兌、乾、中）。
請辨識每一格內主要有哪些空間（例如：玄關、大門、客廳、餐廳、廚房、主臥、次臥、浴廁、陽台、走道、書房、儲藏室、樓梯）。
一格跨到的空間都要列出，若有大門請標明「大門」。
只輸出 JSON，不要任何說明文字，格式：{"坎":"…","艮":"…","震":"…","巽":"…","離":"…","坤":"…","兌":"…","乾":"…","中":"…"}`;
      let text;
      try {
        text = await callClaude({ system: '你是建築平面圖判讀助手，只輸出 JSON。', user: prompt, images: [{ mediaType: img.mediaType, data: img.data }], maxTokens: 800 });
      } catch (e) {
        console.error(e);
        return res.status(502).json({ error: 'AI 辨識失敗，請稍後再試或直接手動填寫' });
      }
      let mapping = {};
      try { mapping = JSON.parse(text.slice(text.indexOf('{'), text.lastIndexOf('}') + 1)); } catch (e) { mapping = {}; }
      return res.status(200).json({ mapping: cleanMapping(mapping) });
    }

    // ---------- 付費：產生分析 ----------
    if (b.action === 'buy') {
      const plan = b.plan === 'fs_full' ? 'fs_full' : 'fs_basic';
      let planId = b.floorplanId;
      let fp;
      if (planId) {
        const { data } = await supabase.from('floorplans').select('*').eq('id', planId).eq('line_user_id', userId).eq('chart_id', b.chartId).single();
        if (!data) return res.status(404).json({ error: '找不到這份平面圖' });
        fp = data;
      } else {
        const mapping = cleanMapping(b.mapping);
        if (!Object.values(mapping).some(Boolean)) return res.status(400).json({ error: '請先確認各宮對應的空間' });
        const { data, error } = await supabase.from('floorplans').insert({
          chart_id: b.chartId, line_user_id: userId, title: String(b.title || '我的住家').slice(0, 30),
          top_dir: String(b.topDir || '北').slice(0, 4), mapping,
        }).select('*').single();
        if (error) throw error;
        fp = data; planId = data.id;
      }

      const reportKey = `${plan}:${planId}`;
      const { data: existing } = await supabase.from('chart_reports').select('content').eq('chart_id', b.chartId).eq('item_key', reportKey).maybeSingle();
      if (existing) return res.status(200).json({ floorplanId: planId, content: existing.content, charged: 0 });

      const { data: pays } = await supabase.from('chart_payments').select('kind,points').eq('chart_id', b.chartId).eq('item_key', planId);
      const paidSum = (pays || []).reduce((s, p) => s + p.points, 0);
      const hasBasic = (pays || []).some((p) => p.kind === 'fs_basic' || p.kind === 'fs_full');
      const hasFull = (pays || []).some((p) => p.kind === 'fs_full');
      let price = 0;
      if (plan === 'fs_basic' && !hasBasic) price = A.PRICE.fs_basic;
      if (plan === 'fs_full' && !hasFull) price = Math.max(0, A.PRICE.fs_full - paidSum);

      let paymentId = null;
      if (price > 0 || (plan === 'fs_full' ? !hasFull : !hasBasic)) {
        const { data: bal, error } = await supabase.rpc('deduct_points', { p_user: userId, p_points: price });
        if (error) throw error;
        if (bal === null || bal === undefined) return res.status(402).json({ error: '點數不足，請先儲值', code: 'insufficient_points', need: price, floorplanId: planId });
        const { data: pay, error: e2 } = await supabase.from('chart_payments').insert({ chart_id: b.chartId, line_user_id: userId, kind: plan, item_key: planId, points: price }).select('id').single();
        if (e2) { await supabase.rpc('refund_points', { p_user: userId, p_points: price }); throw e2; }
        paymentId = pay.id;
      }

      // 全家合參（最多 4 人，含宅主）
      const family = [];
      if (plan === 'fs_full') {
        const ids = (Array.isArray(b.familyIds) ? b.familyIds : []).filter((x) => x && x !== b.chartId).slice(0, 3);
        for (const id of ids) { const c = await loadChart(supabase, userId, id); if (c) family.push(c); }
      }

      const parts = [];
      parts.push(`【分析項目】${plan === 'fs_full' ? '住宅奇門風水完整報告' : '住宅奇門風水大方向'}`);
      parts.push(`【看盤重點（內部參考，勿在回答中提及）】以宅主終生盤九宮對應住宅九宮方位。宅主命宮所在方位為宅主核心能量位，宜安排主要起居（如主臥、書房、辦公位）並保持整潔通暢；平台宮方位對應事業發展，宜明亮有序。吉門吉星吉神所在方位宜作為常用、聚氣的空間；四害宮位：門迫宮不宜作主要出入動線與久待空間；擊刑宮不宜放尖銳物、刀具、健身重器或作為床位書桌；入墓宮不宜堆放雜物、儲藏或讓空間閉塞陰暗；空亡宮不宜放財位、保險箱或重要文件，該處空間的功能容易「落空」。天芮所在方位留意衛生與通風。`);
      parts.push(`【宅主命盤】\n${A.baseFacts(chart).join('\n')}`);
      parts.push(`【住宅九宮空間對應（使用者已確認）】平面圖上方為${fp.top_dir}方\n${houseFacts(chart, fp.mapping).join('\n')}`);
      if (family.length) parts.push(`【同住家人】\n${[personLine('宅主', chart)].concat(family.map((c, i) => personLine('家人' + (i + 1), c))).join('\n')}`);
      parts.push(plan === 'fs_full'
        ? '【篇幅與結構】約 2500～3200 字。先總論整體格局（約 400 字）；再逐一說明每個房間／空間的建議（用【空間名稱・方位（宮名）】當小標題）；接著是同住家人各自適合的房間、座位與床位方向建議；最後列出四害宮位須避免放置的物件。不要用條列式長清單，以段落說明為主。'
        : '【篇幅與結構】約 700～900 字，分 3～4 段：整體格局與宅主最旺的方位、主要動線建議、四害宮位須避免的用途與物件。不需逐一說明每個房間。');

      let content;
      try {
        content = await callClaude({ system: SYS, user: parts.join('\n\n'), maxTokens: plan === 'fs_full' ? 7000 : 2000 });
      } catch (e) {
        console.error(e);
        if (paymentId) {
          await supabase.from('chart_payments').delete().eq('id', paymentId);
          if (price > 0) await supabase.rpc('refund_points', { p_user: userId, p_points: price });
        }
        return res.status(502).json({ error: 'AI 分析失敗，點數已退回，請稍後再試', floorplanId: planId });
      }
      await supabase.from('chart_reports').insert({ chart_id: b.chartId, item_key: reportKey, content });
      const { data: u } = await supabase.from('app_users').select('points_balance').eq('line_user_id', userId).single();
      return res.status(200).json({ floorplanId: planId, content, charged: price, pointsBalance: u ? u.points_balance : null });
    }

    return res.status(400).json({ error: '未知的動作' });
  } catch (e) {
    console.error('floorplan error:', e);
    return res.status(500).json({ error: '伺服器發生錯誤，請稍後再試' });
  }
};
