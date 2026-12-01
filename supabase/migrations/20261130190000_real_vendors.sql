alter table public.vendors
  add column kind text check (kind in ('egg', 'cheese'));

delete from public.vendors;

insert into public.vendors (id, name, kind) values
  ('trafficana', 'Trafficana', 'egg'),
  ('eggs-unlimited', 'Eggs Unlimited', 'egg'),
  ('flugge', 'Flugge', 'egg'),
  ('voortman', 'Voortman Egg Ranch', 'egg'),
  ('toby', 'Toby Eggs', 'egg'),
  ('fresh-point', 'Fresh Point', 'cheese');

alter table public.vendors
  alter column kind set not null;

select id, name, kind from public.vendors order by kind, name;
