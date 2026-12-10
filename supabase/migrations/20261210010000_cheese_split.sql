insert into public.products (id, name, kind, sell_price, unit, note) values
  ('block-dg-ched', 'Block DG Ched', 'cheese', null, 'lb', 'Each block is about 41 to 45 lb'),
  ('block-fd-ched', 'Block FD Ched', 'cheese', null, 'lb', 'Each block is about 41 to 45 lb'),
  ('block-dg-mj', 'Block DG MJ', 'cheese', null, 'lb', 'Each block is about 41 to 45 lb'),
  ('block-fd-mj', 'Block FD MJ', 'cheese', null, 'lb', 'Each block is about 41 to 45 lb'),
  ('fifty-fifty-bag', '50/50 Bag', 'cheese', null, 'bag', null),
  ('fifty-fifty-case', '50/50 Case', 'cheese', null, 'case', null),
  ('american-sleeve', 'American sleeve', 'cheese', null, 'sleeve', null),
  ('american-case', 'American Case', 'cheese', null, 'case', null),
  ('shred-ched-bag', 'Shred Ched Bag', 'cheese', null, 'bag', null),
  ('shred-ched-case', 'Shred Ched Case', 'cheese', null, 'case', null),
  ('shred-mj-bag', 'Shred MJ Bag', 'cheese', null, 'bag', null),
  ('shred-mj-case', 'Shred MJ Case', 'cheese', null, 'case', null),
  ('swiss-sleeve', 'Swiss sleeve', 'cheese', null, 'sleeve', null),
  ('swiss-case', 'Swiss Case', 'cheese', null, 'case', null)
on conflict (id) do nothing;
