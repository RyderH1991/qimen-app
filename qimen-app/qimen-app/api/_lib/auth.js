// lib/auth.js：共用的登入驗證與 Supabase 連線
const jwt = require('jsonwebtoken');
const { createClient } = require('@supabase/supabase-js');

function parseCookies(req) {
  const header = req.headers.cookie || '';
  return Object.fromEntries(
    header.split(';').filter(Boolean).map((c) => {
      const idx = c.indexOf('=');
      return [c.slice(0, idx).trim(), decodeURIComponent(c.slice(idx + 1).trim())];
    })
  );
}

// 回傳 LINE user id；未登入回傳 null
function getUserId(req) {
  const token = parseCookies(req).qimen_session;
  if (!token) return null;
  try { return jwt.verify(token, process.env.SESSION_JWT_SECRET).sub; } catch (e) { return null; }
}

function db() {
  return createClient(process.env.SUPABASE_URL, process.env.SUPABASE_SERVICE_ROLE_KEY);
}

module.exports = { parseCookies, getUserId, db };
