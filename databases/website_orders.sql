-- Run once in the Supabase SQL editor.
create table if not exists website_orders (
  id uuid primary key default gen_random_uuid(),
  order_no text unique not null,
  user_id uuid not null references profiles(id),
  email text not null,
  type text not null,
  tier text not null,
  target_date date not null,
  brief jsonb not null,
  total_usd numeric(10,2), deposit_usd numeric(10,2), balance_usd numeric(10,2),
  deposit_kes integer, balance_kes integer,
  deposit_paid_at timestamptz, deposit_ref text,
  balance_paid_at timestamptz, balance_ref text,
  -- Your team edits these in the Table editor; clients only read them.
  phase int not null default 1 check (phase between 1 and 5),
  progress int not null default 0 check (progress between 0 and 100),
  qa_approved boolean not null default false,
  team jsonb not null default '[]',        -- [{"role":"Lead Developer","name":"..."}]
  milestones jsonb not null default '[]',  -- [{"title":"...","date":"2027-01-02","status":"Upcoming"}]
  created_at timestamptz not null default now()
);
alter table website_orders enable row level security;  -- only the API (service role) has access
insert into storage.buckets (id, name, public, file_size_limit)
values ('build-assets', 'build-assets', false, 52428800) on conflict do nothing;
