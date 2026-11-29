-- 056: Add Litecoin (LTC) quote and confirmation tracking fields on orders & wallet_deposit_invoices.
-- 100% idempotent and safe to re-run multiple times.

-- 1) Orders: track chosen crypto network and quoted LTC amount/rate
alter table public.orders
  add column if not exists payment_network text,
  add column if not exists ltc_expected_amount numeric,
  add column if not exists ltc_rate_usd numeric,
  add column if not exists ltc_quoted_at timestamptz;

alter table public.orders
  drop constraint if exists orders_ltc_expected_amount_nonneg;
alter table public.orders
  add constraint orders_ltc_expected_amount_nonneg
  check (ltc_expected_amount is null or ltc_expected_amount >= 0);

-- 2) Wallet deposit invoices: track chosen network and quoted LTC amount/rate
alter table public.wallet_deposit_invoices
  add column if not exists payment_network text,
  add column if not exists ltc_expected_amount numeric,
  add column if not exists ltc_rate_usd numeric,
  add column if not exists ltc_quoted_at timestamptz;

alter table public.wallet_deposit_invoices
  drop constraint if exists wallet_deposit_invoices_ltc_expected_nonneg;
alter table public.wallet_deposit_invoices
  add constraint wallet_deposit_invoices_ltc_expected_nonneg
  check (ltc_expected_amount is null or ltc_expected_amount >= 0);

-- 3) Partial index for fast admin lookup of orders awaiting blockchain confirmations
create index if not exists orders_awaiting_confirmations_idx
  on public.orders (created_at desc)
  where status = 'awaiting_confirmations';

