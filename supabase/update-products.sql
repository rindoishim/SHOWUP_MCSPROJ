-- Vreymar Hardware: products update (December 15, 2026)
-- Run once, after schema.sql, seed.sql and security.sql: Supabase > SQL Editor > + new query > paste > Run.
-- Safe to run again.
--
-- 1. Removes the temporary "Currently" aisle: every item goes back to its own aisle.
-- 2. Adds product measurements (specs) for Estimate AI, with database checks on what can be saved,
--    and a product_measurements view that gives every measurement in one standard unit.
-- 3. Lets guests and customers see best sellers and "bought together" items.
--    Only totals leave the database: no customer names, orders or amounts.


-- ---------------------------------------------------------------- 1. back to the real aisles
-- home_cat_id has always held each item's own aisle
update products set cat_id = home_cat_id
 where cat_id = 14 and home_cat_id is not null
   and exists (select 1 from categories where id = 14 and name = 'Currently');
delete from categories c
 where c.id = 14 and c.name = 'Currently'
   and not exists (select 1 from products p where p.cat_id = c.id);
update products set home_cat_id = cat_id where home_cat_id is distinct from cat_id;


-- ---------------------------------------------------------------- 2. measurements
-- specs = { "length": { "v": 8, "u": "ft" }, ..., "note": "text" }
-- The number and unit are kept as staff typed them; vh_spec_factor converts to one standard unit:
--   length, width, height, thickness, diameter -> mm      run -> m      section -> mm²
--   weight -> kg     volume -> L     coverage -> sqm     pack -> pcs     current -> A     power -> W
create or replace function vh_spec_factor(k text, u text) returns numeric
language sql immutable set search_path = public as $$
  select case
    when k in ('length', 'width', 'height', 'thickness', 'diameter') then
      case u when 'mm' then 1 when 'cm' then 10 when 'm' then 1000 when 'in' then 25.4 when 'ft' then 304.8 end
    when k = 'run'      then case u when 'm' then 1 when 'ft' then 0.3048 end
    when k = 'section'  then case u when 'mm²' then 1 end
    when k = 'weight'   then case u when 'kg' then 1 when 'g' then 0.001 end
    when k = 'volume'   then case u when 'L' then 1 when 'mL' then 0.001 when 'cu.m' then 1000 end
    when k = 'coverage' then case u when 'sqm' then 1 when 'sqft' then 0.09290304 end
    when k = 'pack'     then case u when 'pcs' then 1 end
    when k = 'current'  then case u when 'A' then 1 end
    when k = 'power'    then case u when 'W' then 1 end
  end
$$;

-- one entry: a positive number below 100,000 with a unit that fits, or a short note
create or replace function vh_spec_value_ok(k text, v jsonb) returns boolean
language sql immutable set search_path = public as $$
  select case
    when k = 'note' then jsonb_typeof(v) = 'string' and length(v #>> '{}') <= 200
    when jsonb_typeof(v) is distinct from 'object' or jsonb_typeof(v -> 'v') is distinct from 'number' then false
    else (v ->> 'v')::numeric > 0 and (v ->> 'v')::numeric < 100000 and vh_spec_factor(k, v ->> 'u') is not null
  end
$$;

create or replace function vh_specs_ok(s jsonb) returns boolean
language sql immutable set search_path = public as $$
  select jsonb_typeof(s) = 'object' and coalesce(bool_and(vh_spec_value_ok(e.key, e.value)), true)
    from jsonb_each(case when jsonb_typeof(s) = 'object' then s else '{}'::jsonb end) e
$$;

alter table products add column if not exists specs jsonb not null default '{}';

-- measurements saved before this column existed were kept in "extra": move them over
update products set specs = extra -> 'specs', extra = extra - 'specs'
 where extra ? 'specs' and vh_specs_ok(extra -> 'specs') and specs = '{}'::jsonb;

alter table products drop constraint if exists products_specs_ok;
alter table products add constraint products_specs_ok check (vh_specs_ok(specs));

comment on column products.specs is
  'Measurements for Estimate AI: {key: {v: number, u: unit}} plus an optional note. Keys and units: see vh_spec_factor.';

-- every measurement in one standard unit, ready for Estimate AI and reports
create or replace view product_measurements with (security_invoker = true) as
select p.id, p.sku, p.name, p.cat_id, p.unit,
       round((p.specs #>> '{length,v}')::numeric    * vh_spec_factor('length',    p.specs #>> '{length,u}'), 2)    as length_mm,
       round((p.specs #>> '{width,v}')::numeric     * vh_spec_factor('width',     p.specs #>> '{width,u}'), 2)     as width_mm,
       round((p.specs #>> '{height,v}')::numeric    * vh_spec_factor('height',    p.specs #>> '{height,u}'), 2)    as height_mm,
       round((p.specs #>> '{thickness,v}')::numeric * vh_spec_factor('thickness', p.specs #>> '{thickness,u}'), 2) as thickness_mm,
       round((p.specs #>> '{diameter,v}')::numeric  * vh_spec_factor('diameter',  p.specs #>> '{diameter,u}'), 2)  as diameter_mm,
       round((p.specs #>> '{section,v}')::numeric   * vh_spec_factor('section',   p.specs #>> '{section,u}'), 2)   as section_mm2,
       round((p.specs #>> '{weight,v}')::numeric    * vh_spec_factor('weight',    p.specs #>> '{weight,u}'), 3)    as weight_kg,
       round((p.specs #>> '{volume,v}')::numeric    * vh_spec_factor('volume',    p.specs #>> '{volume,u}'), 3)    as volume_l,
       round((p.specs #>> '{coverage,v}')::numeric  * vh_spec_factor('coverage',  p.specs #>> '{coverage,u}'), 4)  as coverage_sqm,
       round((p.specs #>> '{run,v}')::numeric       * vh_spec_factor('run',       p.specs #>> '{run,u}'), 3)       as run_m,
       (p.specs #>> '{pack,v}')::numeric    as pack_pcs,
       (p.specs #>> '{current,v}')::numeric as current_a,
       (p.specs #>> '{power,v}')::numeric   as power_w,
       p.specs ->> 'note' as note
  from products p;

grant execute on function vh_spec_factor(text, text), vh_spec_value_ok(text, jsonb), vh_specs_ok(jsonb) to anon, authenticated;
grant select on product_measurements to anon, authenticated;


-- ---------------------------------------------------------------- 3. best sellers for everyone
-- A sale counts the way the Reports page counts it: every POS transaction, plus online orders once paid
-- (receipt issued, delivered, paid through PayMongo, or GCash/Maya checked by staff). Refunds and cancelled orders don't count.
create or replace function vh_sold_counts() returns jsonb
language sql stable security definer set search_path = public as $$
  with lines as (
    select (i ->> 'id')::int as id, coalesce((i ->> 'qty')::numeric, 0) as qty, t.at as at
      from transactions t, jsonb_array_elements(t.items) i
    union all
    select (i ->> 'id')::int, coalesce((i ->> 'qty')::numeric, 0), coalesce(o.paid_at, o.placed_at)
      from orders o, jsonb_array_elements(o.items) i
     where o.status <> 'cancelled'
       and not coalesce((o.payment ->> 'refundDue')::boolean, false)
       and (coalesce(o.receipt, '') <> '' or o.status = 'delivered'
            or coalesce((o.payment ->> 'paid')::boolean, false)
            or (o.pay in ('gcash', 'maya') and o.status not in ('pending', 'unpaid')))
  )
  select coalesce(jsonb_object_agg(id, jsonb_build_object('all', total, 'month', month)), '{}'::jsonb)
    from (select id, sum(qty) as total,
                 coalesce(sum(qty) filter (where at >= now() - interval '30 days'), 0) as month
            from lines where id is not null group by id) x
$$;

-- items most often in the same sale or order as this one: [{ "id": 12, "times": 3 }, ...]
create or replace function vh_also_bought(pid int, n int default 6) returns jsonb
language sql stable security definer set search_path = public as $$
  with baskets as (
    select t.items from transactions t
    union all
    select o.items from orders o where o.status <> 'cancelled'
  ), hits as (
    select (i ->> 'id')::int as id
      from baskets b, jsonb_array_elements(b.items) i
     where b.items @> jsonb_build_array(jsonb_build_object('id', pid))
  )
  select coalesce(jsonb_agg(jsonb_build_object('id', id, 'times', times) order by times desc, id), '[]'::jsonb)
    from (select id, count(*) as times from hits
           where id is not null and id <> pid
           group by id order by count(*) desc, id
           limit greatest(1, least(coalesce(n, 6), 20))) x
$$;

grant execute on function vh_sold_counts(), vh_also_bought(int, int) to anon, authenticated;
