-- One purchase can cover several products. Price can be known or still TBD.
-- A flipped load ships straight to the customer and never enters the cooler.
-- Cheese is a real catalog, and a product can be taken off the selling list.

alter table public.products
  add column unit text not null default 'box',
  add column alt_unit text,
  add column note text,
  add column active boolean not null default true;

alter table public.incoming
  add column order_key text not null default '',
  add column cost numeric(10, 2) check (cost is null or cost >= 0),
  add column unit text not null default 'box',
  add column flipped boolean not null default false,
  add column destination text,
  add column po_number text;

update public.incoming set order_key = id::text where order_key = '';

update public.products set active = false where id = 'cheese';

insert into public.products (id, name, kind, sell_price, unit, alt_unit, note) values
  ('blocks-dg-cheddar', 'Blocks DG cheddar and FD', 'cheese', null, 'lb', null, 'Each block is about 41 to 45 lb'),
  ('blocks-dg-mj', 'Blocks DG mj and FD', 'cheese', null, 'lb', null, 'Each block is about 41 to 45 lb'),
  ('american-slice', 'American Slice', 'cheese', null, 'sleeve', 'case', null),
  ('swiss', 'Swiss', 'cheese', null, 'sleeve', 'case', null),
  ('fifty-fifty', '50/50', 'cheese', null, 'bag', 'case', null),
  ('mj-shred', 'Mj Shred', 'cheese', null, 'bag', 'case', null),
  ('ched-shred', 'Ched Shred', 'cheese', null, 'bag', 'case', null)
on conflict (id) do nothing;
