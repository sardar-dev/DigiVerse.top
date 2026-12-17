-- 059: income per month for the admin Statistics tab ("Last 12 months").
--
-- Adds the numbers up inside the database and returns at most 12 small rows,
-- so nothing heavy crosses the wire. Same rules as admin_order_stats (021):
-- only delivered orders count, profit = total - cost (the cost saved on the
-- order, else the product's current cost). Months are UTC calendar months.
--
-- Safe to re-run. Without it the Stats tab still works: it falls back to
-- adding the rows up in the API.

create or replace function public.admin_monthly_stats(p_months integer default 12)
returns table(month text, orders bigint, sales numeric, profit numeric)
language sql
stable
security definer
set search_path = public
as $$
  select to_char(date_trunc('month', o.created_at at time zone 'utc'), 'YYYY-MM') as month,
         count(*) as orders,
         coalesce(sum(o.total), 0) as sales,
         coalesce(sum(o.total - coalesce(o.unit_cost, p.cost_price, 0) * o.quantity), 0) as profit
    from public.orders o
    left join public.products p on p.id = o.product_id
   where o.status = 'delivered'
     and (o.created_at at time zone 'utc') >=
         date_trunc('month', now() at time zone 'utc') - make_interval(months => greatest(p_months, 1) - 1)
   group by 1
   order by 1;
$$;

revoke all on function public.admin_monthly_stats(integer) from public, anon, authenticated;
grant execute on function public.admin_monthly_stats(integer) to service_role;
