// api/charts.js
// 命盤存檔：GET 列表／單筆（含已購權限與報告）、POST 新增、DELETE 刪除
// 盤面一律由後端重新排盤，不信任前端送來的盤面。

const E = require('../qimen-engine.js');
const A = require('./_lib/chart-ai.js');
const { getUserId, db } = require('./_lib/auth.js');

function validInput(b) {
  const n = (v) => Number.isInteger(+v);
  if (!b || !['M', 'F'].includes(b.gender)) return '請選擇性別';
  if (![b.y, b.m, b.d, b.h, b.mi].every(n)) return '出生時間格式錯誤';
  if (+b.y < 1900 || +b.y > 2100) return '出生年份超出範圍';
  if (!E.placeById(b.place)) return '請選擇出生地';
  return null;
}

function computeFor(b) {
  return E.computeChart({
    y: +b.y, m: +b.m, d: +b.d, h: +b.h, mi: +b.mi, place: b.place, gender: b.gender,
    name: String(b.name || '').slice(0, 20), nowYear: new Date().getFullYear(),
  });
}

async function detail(supabase, userId, id) {
  const { data: row } = await supabase.from('charts').select('*').eq('id', id).eq('line_user_id', userId).single();
  if (!row) return null;
  // 每次讀取時用目前年份重算（大運、流年清單會隨年份更新）
  const chart = computeFor({ name: row.name, gender: row.gender, y: row.birth_y, m: row.birth_m, d: row.birth_d, h: row.birth_h, mi: row.birth_mi, place: row.place });
  const [{ data: pays }, { data: reps }, { data: plans }] = await Promise.all([
    supabase.from('chart_payments').select('kind,item_key,points').eq('chart_id', id),
    supabase.from('chart_reports').select('item_key,content,created_at').eq('chart_id', id),
    supabase.from('floorplans').select('id,title,top_dir,mapping,created_at').eq('chart_id', id).order('created_at'),
  ]);
  const nowYear = new Date().getFullYear();
  const ent = A.entitlement(pays, nowYear);
  const keys = [...Object.keys(A.ITEMS).filter((k) => k !== 'liunian')];
  for (let y = nowYear; y < nowYear + 10; y++) keys.push('liunian:' + y);
  const offers = Object.fromEntries(keys.map((k) => [k, ent.itemOffer(k)]));
  const fsPaid = {};
  (pays || []).filter((p) => p.kind === 'fs_basic' || p.kind === 'fs_full').forEach((p) => {
    fsPaid[p.item_key] = fsPaid[p.item_key] || { basic: false, full: false, paid: 0 };
    fsPaid[p.item_key].paid += p.points;
    if (p.kind === 'fs_basic') fsPaid[p.item_key].basic = true;
    if (p.kind === 'fs_full') { fsPaid[p.item_key].full = true; fsPaid[p.item_key].basic = true; }
  });
  return {
    id: row.id, name: row.name, chart,
    entitlement: {
      detailPaid: ent.detailPaid, totalPaid: ent.totalPaid, hasDetail: ent.hasDetail, hasFull: ent.hasFull,
      pkgDetailPrice: ent.pkgDetailPrice, pkgFullPrice: ent.pkgFullPrice, offers,
    },
    reports: Object.fromEntries((reps || []).map((r) => [r.item_key, r.content])),
    floorplans: (plans || []).map((p) => ({ ...p, status: fsPaid[p.id] || { basic: false, full: false, paid: 0 } })),
  };
}

module.exports = async function handler(req, res) {
  const userId = getUserId(req);
  if (!userId) return res.status(401).json({ error: '請先登入', code: 'not_logged_in' });
  const supabase = db();

  try {
    if (req.method === 'GET') {
      if (req.query.id) {
        const d = await detail(supabase, userId, req.query.id);
        if (!d) return res.status(404).json({ error: '找不到這張命盤' });
        return res.status(200).json(d);
      }
      const { data, error } = await supabase.from('charts')
        .select('id,name,gender,birth_y,birth_m,birth_d,birth_h,birth_mi,place,created_at')
        .eq('line_user_id', userId).order('created_at', { ascending: false });
      if (error) throw error;
      return res.status(200).json({ charts: data || [] });
    }

    if (req.method === 'POST') {
      const b = req.body || {};
      const err = validInput(b);
      if (err) return res.status(400).json({ error: err });
      // 同一帳號、同出生資料、同稱呼不重複存
      const { data: dup } = await supabase.from('charts').select('id')
        .eq('line_user_id', userId).eq('birth_y', +b.y).eq('birth_m', +b.m).eq('birth_d', +b.d)
        .eq('birth_h', +b.h).eq('birth_mi', +b.mi).eq('place', b.place).eq('gender', b.gender)
        .eq('name', String(b.name || '').slice(0, 20)).limit(1);
      if (dup && dup.length) return res.status(200).json(await detail(supabase, userId, dup[0].id));
      const chart = computeFor(b);
      const { data: row, error } = await supabase.from('charts').insert({
        line_user_id: userId, name: String(b.name || '').slice(0, 20), gender: b.gender,
        birth_y: +b.y, birth_m: +b.m, birth_d: +b.d, birth_h: +b.h, birth_mi: +b.mi, place: b.place, chart,
      }).select('id').single();
      if (error) throw error;
      return res.status(200).json(await detail(supabase, userId, row.id));
    }

    if (req.method === 'DELETE') {
      const id = req.query.id;
      const { error } = await supabase.from('charts').delete().eq('id', id).eq('line_user_id', userId);
      if (error) throw error;
      return res.status(200).json({ ok: true });
    }

    return res.status(405).json({ error: 'Method not allowed' });
  } catch (e) {
    console.error('charts api error:', e);
    return res.status(500).json({ error: '伺服器發生錯誤，請稍後再試' });
  }
};

module.exports.detail = detail;
module.exports.computeFor = computeFor;
