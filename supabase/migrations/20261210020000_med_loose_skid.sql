insert into public.products (id, name, kind, sell_price, unit) values
  ('med-loose-skid-5x6', 'Med Loose Skid 5 x 6', 'egg', null, 'skid')
on conflict (id) do nothing;
