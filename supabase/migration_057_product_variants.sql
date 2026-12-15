-- 057: let several products (e.g. "Surfshark 1 Month" / "Surfshark 2 Months")
-- show up as ONE product on the storefront with a duration selector.
--
-- Every option stays a normal, separate product row, so pricing, stock,
-- supplier routing, orders and delivery keep working exactly as before.
-- These three columns only tell the storefront which products belong together.
--
--   variant_group  : shared name for the group, e.g. "Surfshark VPN"
--                    (also the title shown on the homepage card)
--   variant_label  : what the customer picks, e.g. "1 Month"
--   variant_order  : sort order of the options (1 = first / default)
--
-- Safe to re-run. Products with variant_group empty behave as before.

alter table public.products add column if not exists variant_group text;
alter table public.products add column if not exists variant_label text;
alter table public.products add column if not exists variant_order integer not null default 0;
