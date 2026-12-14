-- 奇門命盤（終生盤）與平面圖風水用的資料表
-- 在 Supabase 的 SQL Editor 執行這段（原本的 supabase-schema.sql 不用動）
-- 一樣只開 RLS、不開任何政策，只有後端 service_role key 能存取

create extension if not exists pgcrypto;

-- ---------- 命盤 ----------
create table if not exists public.charts (
  id uuid primary key default gen_random_uuid(),
  line_user_id text not null references public.app_users(line_user_id),
  name text,                    -- 稱呼（我、媽媽、小美）
  gender text not null,         -- M / F
  birth_y int not null, birth_m int not null, birth_d int not null,
  birth_h int not null, birth_mi int not null,
  place text not null,          -- 出生地 id
  chart jsonb not null,         -- 後端排好的完整盤面
  created_at timestamptz not null default now()
);
create index if not exists charts_user_idx on public.charts(line_user_id);
alter table public.charts enable row level security;

-- ---------- 命盤付款紀錄（抵扣計算用） ----------
create table if not exists public.chart_payments (
  id uuid primary key default gen_random_uuid(),
  chart_id uuid not null references public.charts(id) on delete cascade,
  line_user_id text not null references public.app_users(line_user_id),
  kind text not null,           -- item / pkg_detail / pkg_full / fs_basic / fs_full
  item_key text,                -- 單項：wealth、liunian:2026…；風水：平面圖 id
  points int not null,
  created_at timestamptz not null default now()
);
create index if not exists chart_payments_chart_idx on public.chart_payments(chart_id);
alter table public.chart_payments enable row level security;

-- ---------- 已產生的報告（重看不扣點） ----------
create table if not exists public.chart_reports (
  id uuid primary key default gen_random_uuid(),
  chart_id uuid not null references public.charts(id) on delete cascade,
  item_key text not null,       -- preview / qimen / wealth / liunian:2026 / fs_basic:<平面圖id> …
  content text not null,
  created_at timestamptz not null default now(),
  unique (chart_id, item_key)
);
alter table public.chart_reports enable row level security;

-- ---------- 平面圖（只存宮位對應文字，不存圖檔） ----------
create table if not exists public.floorplans (
  id uuid primary key default gen_random_uuid(),
  chart_id uuid not null references public.charts(id) on delete cascade,   -- 宅主命盤
  line_user_id text not null references public.app_users(line_user_id),
  title text,
  top_dir text not null,        -- 平面圖上方的方位
  mapping jsonb not null,       -- 各宮對應空間（使用者確認後）
  created_at timestamptz not null default now()
);
alter table public.floorplans enable row level security;

-- ---------- 扣點用的原子函式（避免同時按兩次重複扣點或扣成負數） ----------
create or replace function public.deduct_points(p_user text, p_points int)
returns int language plpgsql as $$
declare new_balance int;
begin
  update public.app_users
     set points_balance = points_balance - p_points
   where line_user_id = p_user and points_balance >= p_points
  returning points_balance into new_balance;
  return new_balance; -- 餘額不足時回傳 null
end $$;

create or replace function public.refund_points(p_user text, p_points int)
returns int language plpgsql as $$
declare new_balance int;
begin
  update public.app_users set points_balance = points_balance + p_points
   where line_user_id = p_user
  returning points_balance into new_balance;
  return new_balance;
end $$;
