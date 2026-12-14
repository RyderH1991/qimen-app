// api/chart-reading.js
// 命盤 AI 解盤與購買。
// body: { chartId, action: 'preview' | 'item' | 'pkg_detail' | 'pkg_full', itemKey }
// - preview：每張命盤免費一次（需登入）
// - item：已有權限直接產生（或讀取已存的報告）；沒有權限則扣 80 點；若已接近套餐價，回傳升級提示
// - pkg_detail / pkg_full：依已付累計抵扣後扣點，之後各項目點開時才產生報告

const A = require('./_lib/chart-ai.js');
const { callClaude } = require('./_lib/claude.js');
const { getUserId, db } = require('./_lib/auth.js');
const { computeFor } = require('./charts.js');

async function loadChart(supabase, userId, chartId) {
  const { data: row } = await supabase.from('charts').select('*').eq('id', chartId).eq('line_user_id', userId).single();
  if (!row) return null;
  const chart = computeFor({ name: row.name, gender: row.gender, y: row.birth_y, m: row.birth_m, d: row.birth_d, h: row.birth_h, mi: row.birth_mi, place: row.place });
  return JSON.parse(JSON.stringify(chart));
}

async function charge(supabase, userId, chartId, kind, itemKey, points) {
  if (points > 0) {
    const { data: bal, error } = await supabase.rpc('deduct_points', { p_user: userId, p_points: points });
    if (error) throw error;
    if (bal === null || bal === undefined) return { ok: false };
  }
  const { data: pay, error: e2 } = await supabase.from('chart_payments')
    .insert({ chart_id: chartId, line_user_id: userId, kind, item_key: itemKey || null, points }).select('id').single();
  if (e2) { if (points > 0) await supabase.rpc('refund_points', { p_user: userId, p_points: points }); throw e2; }
  return { ok: true, paymentId: pay.id };
}

async function undoCharge(supabase, userId, paymentId, points) {
  try {
    await supabase.from('chart_payments').delete().eq('id', paymentId);
    if (points > 0) await supabase.rpc('refund_points', { p_user: userId, p_points: points });
  } catch (e) { console.error('refund failed', e); }
}

async function balance(supabase, userId) {
  const { data } = await supabase.from('app_users').select('points_balance').eq('line_user_id', userId).single();
  return data ? data.points_balance : 0;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') return res.status(405).json({ error: 'Method not allowed' });
  const userId = getUserId(req);
  if (!userId) return res.status(401).json({ error: '請先使用 LINE 登入', code: 'not_logged_in' });
  const { chartId, action, itemKey } = req.body || {};
  const supabase = db();
  const nowYear = new Date().getFullYear();

  try {
    const chart = await loadChart(supabase, userId, chartId);
    if (!chart) return res.status(404).json({ error: '找不到這張命盤' });

    // ---------- 購買套餐 ----------
    if (action === 'pkg_detail' || action === 'pkg_full') {
      const { data: pays } = await supabase.from('chart_payments').select('kind,item_key,points').eq('chart_id', chartId);
      const ent = A.entitlement(pays, nowYear);
      if ((action === 'pkg_detail' && ent.hasDetail) || (action === 'pkg_full' && ent.hasFull)) {
        return res.status(200).json({ ok: true, charged: 0, pointsBalance: await balance(supabase, userId) });
      }
      const price = action === 'pkg_detail' ? ent.pkgDetailPrice : ent.pkgFullPrice;
      const c = await charge(supabase, userId, chartId, action, null, price);
      if (!c.ok) return res.status(402).json({ error: '點數不足，請先儲值', code: 'insufficient_points', need: price, pointsBalance: await balance(supabase, userId) });
      return res.status(200).json({ ok: true, charged: price, pointsBalance: await balance(supabase, userId) });
    }

    // ---------- 產生單項報告 ----------
    const key = action === 'preview' ? 'preview' : String(itemKey || '');
    if (action !== 'preview' && !A.isValidItemKey(key, nowYear)) return res.status(400).json({ error: '未知的解盤項目' });

    const { data: existing } = await supabase.from('chart_reports').select('content').eq('chart_id', chartId).eq('item_key', key).maybeSingle();
    if (existing) return res.status(200).json({ content: existing.content, charged: 0, pointsBalance: await balance(supabase, userId) });

    let paid = null;
    if (action === 'item') {
      const { data: pays } = await supabase.from('chart_payments').select('kind,item_key,points').eq('chart_id', chartId);
      const ent = A.entitlement(pays, nowYear);
      if (!ent.can(key)) {
        const offer = ent.itemOffer(key);
        if (offer.type !== 'item') {
          return res.status(409).json({ code: 'upgrade', offer, error: '已接近套餐價，建議直接升級' });
        }
        const c = await charge(supabase, userId, chartId, 'item', key, offer.price);
        if (!c.ok) return res.status(402).json({ error: '點數不足，請先儲值', code: 'insufficient_points', need: offer.price, pointsBalance: await balance(supabase, userId) });
        paid = { id: c.paymentId, points: offer.price };
      }
    } else if (action !== 'preview') {
      return res.status(400).json({ error: '未知的動作' });
    }

    let content;
    try {
      content = await callClaude({
        system: A.systemPrompt(key),
        user: A.userPrompt(chart, key, action === 'preview' ? 'preview' : 'item'),
        maxTokens: action === 'preview' ? 600 : 4000,
      });
    } catch (e) {
      console.error('AI error:', e);
      if (paid) await undoCharge(supabase, userId, paid.id, paid.points);
      return res.status(502).json({ error: 'AI 解盤失敗，點數已退回，請稍後再試' });
    }

    const { error: insErr } = await supabase.from('chart_reports').insert({ chart_id: chartId, item_key: key, content });
    if (insErr) {
      // 可能是同時按了兩次：改讀已存在的那份
      const { data: again } = await supabase.from('chart_reports').select('content').eq('chart_id', chartId).eq('item_key', key).maybeSingle();
      if (again) content = again.content; else console.error('save report error:', insErr);
    }
    return res.status(200).json({ content, charged: paid ? paid.points : 0, pointsBalance: await balance(supabase, userId) });
  } catch (e) {
    console.error('chart-reading error:', e);
    return res.status(500).json({ error: '伺服器發生錯誤，請稍後再試' });
  }
};
