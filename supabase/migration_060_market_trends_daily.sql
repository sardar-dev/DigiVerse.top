-- 060: Daily supplier stock movement history so Statistics can filter
-- "Selling fast at your suppliers" by 24h / 7 days / 1 month / All time.
-- Safe to re-run (100% idempotent).

create table if not exists public.product_source_stock_daily (
  source_id bigint not null references public.product_sources(id) on delete cascade,
  day date not null default (now() at time zone 'utc')::date,
  drops integer not null default 0,
  ups integer not null default 0,
  updated_at timestamptz not null default now(),
  primary key (source_id, day)
);

create index if not exists idx_product_source_stock_daily_day
  on public.product_source_stock_daily (day desc);

alter table public.product_source_stock_daily enable row level security;

-- Atomic batch recorder called once per sync (only changed rows are passed).
-- Automatically prunes rows older than 35 days to keep free-tier storage tiny.
create or replace function public.record_supplier_stock_moves(p_moves jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'utc')::date;
begin
  if p_moves is null or jsonb_typeof(p_moves) <> 'array' or jsonb_array_length(p_moves) = 0 then
    return;
  end if;

  insert into public.product_source_stock_daily (source_id, day, drops, ups, updated_at)
  select
    (m->>'source_id')::bigint,
    v_today,
    greatest(0, coalesce((m->>'drops')::integer, 0)),
    greatest(0, coalesce((m->>'ups')::integer, 0)),
    now()
  from jsonb_array_elements(p_moves) as m
  where coalesce((m->>'drops')::integer, 0) > 0
     or coalesce((m->>'ups')::integer, 0) > 0
  on conflict (source_id, day) do update set
    drops = public.product_source_stock_daily.drops + excluded.drops,
    ups = public.product_source_stock_daily.ups + excluded.ups,
    updated_at = now();

  delete from public.product_source_stock_daily
  where day < (v_today - interval '35 days')::date;
end;
$$;

revoke all on function public.record_supplier_stock_moves(jsonb) from public;
grant execute on function public.record_supplier_stock_moves(jsonb) to service_role;

