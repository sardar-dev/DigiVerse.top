-- 058: optional stock limit for "same content for every order" products.
--
-- Until now such products always had unlimited stock (9999, never decreased).
-- With shared_stock_limited = true the product keeps a real stock number:
-- every paid order uses up its quantity (decrement_manual_stock), and the
-- product shows "Out of stock" at 0. Admin can top it up by editing the stock.
--
-- Default false = unlimited, so every existing product behaves exactly as before.
-- Safe to re-run.

alter table public.products
  add column if not exists shared_stock_limited boolean not null default false;
