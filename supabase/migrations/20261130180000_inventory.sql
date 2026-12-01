-- Inventory and vendor cost for Alejandro (warehouse) and Laura.
-- Sell-side routes and invoices stay out of this slice.

create table public.staff (
  user_id uuid primary key references auth.users (id) on delete cascade,
  seat text not null check (seat in ('warehouse', 'laura', 'owner')),
  name text not null
);

create table public.products (
  id text primary key,
  name text not null,
  kind text not null check (kind in ('egg', 'cheese')),
  sell_price numeric(10, 2)
);

create table public.vendors (
  id text primary key,
  name text not null
);

create table public.lots (
  id bigint generated always as identity primary key,
  product_id text not null references public.products (id),
  vendor_id text not null references public.vendors (id),
  boxes integer not null check (boxes >= 0),
  cost numeric(10, 2) check (cost is null or cost >= 0),
  received_at timestamptz not null default now(),
  move_id bigint
);

create table public.moves (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null check (kind in ('receive', 'load', 'pull', 'return', 'expired', 'count')),
  product_id text not null references public.products (id),
  vendor_id text references public.vendors (id),
  boxes integer not null,
  cost numeric(10, 2) check (cost is null or cost >= 0),
  who text not null,
  note text,
  lot_id bigint references public.lots (id)
);

alter table public.lots
  add constraint lots_move_id_fkey foreign key (move_id) references public.moves (id);

create table public.incoming (
  id bigint generated always as identity primary key,
  vendor_id text not null references public.vendors (id),
  product_id text not null references public.products (id),
  boxes integer not null check (boxes > 0),
  due date not null,
  received_at timestamptz
);

create table public.bills (
  id bigint generated always as identity primary key,
  vendor_id text not null references public.vendors (id),
  billed_on date not null,
  amount numeric(10, 2) not null check (amount >= 0),
  check_id bigint
);

create table public.vendor_checks (
  id bigint generated always as identity primary key,
  vendor_id text not null references public.vendors (id),
  number text not null,
  amount numeric(10, 2) not null check (amount >= 0),
  written date not null,
  cashed_at date
);

alter table public.bills
  add constraint bills_check_id_fkey foreign key (check_id) references public.vendor_checks (id);

create table public.bill_moves (
  bill_id bigint not null references public.bills (id) on delete cascade,
  move_id bigint not null references public.moves (id),
  primary key (bill_id, move_id)
);

create index lots_product_id_idx on public.lots (product_id);
create index moves_product_id_idx on public.moves (product_id);
create index moves_at_idx on public.moves (at desc);
create index incoming_due_idx on public.incoming (due) where received_at is null;
create index bills_vendor_id_idx on public.bills (vendor_id);

alter table public.staff enable row level security;
alter table public.products enable row level security;
alter table public.vendors enable row level security;
alter table public.lots enable row level security;
alter table public.moves enable row level security;
alter table public.incoming enable row level security;
alter table public.bills enable row level security;
alter table public.vendor_checks enable row level security;
alter table public.bill_moves enable row level security;

create or replace function public.current_seat()
returns text
language sql
stable
security invoker
set search_path = ''
as $$
  select seat from public.staff where user_id = (select auth.uid())
$$;

grant usage on schema public to authenticated;
grant select on public.staff to authenticated;
grant select, insert, update on public.products, public.vendors to authenticated;
grant select, insert, update on public.lots, public.moves, public.incoming, public.bills, public.vendor_checks, public.bill_moves to authenticated;
grant usage, select on all sequences in schema public to authenticated;

create policy staff_read_self on public.staff
  for select to authenticated
  using (user_id = (select auth.uid()) or public.current_seat() = 'owner');

create policy catalog_read on public.products
  for select to authenticated
  using (public.current_seat() in ('warehouse', 'laura', 'owner'));

create policy catalog_write on public.products
  for all to authenticated
  using (public.current_seat() in ('laura', 'owner'))
  with check (public.current_seat() in ('laura', 'owner'));

create policy vendors_read on public.vendors
  for select to authenticated
  using (public.current_seat() in ('warehouse', 'laura', 'owner'));

create policy vendors_write on public.vendors
  for all to authenticated
  using (public.current_seat() in ('laura', 'owner'))
  with check (public.current_seat() in ('laura', 'owner'));

create policy lots_read on public.lots
  for select to authenticated
  using (public.current_seat() in ('warehouse', 'laura', 'owner'));

create policy lots_receive on public.lots
  for insert to authenticated
  with check (public.current_seat() in ('warehouse', 'owner'));

create policy lots_cost on public.lots
  for update to authenticated
  using (public.current_seat() in ('laura', 'owner', 'warehouse'))
  with check (public.current_seat() in ('laura', 'owner', 'warehouse'));

create policy moves_read on public.moves
  for select to authenticated
  using (public.current_seat() in ('warehouse', 'laura', 'owner'));

create policy moves_write on public.moves
  for insert to authenticated
  with check (
    (kind in ('receive', 'count', 'pull', 'load', 'return', 'expired') and public.current_seat() in ('warehouse', 'owner'))
    or (kind = 'receive' and public.current_seat() = 'laura')
  );

create policy moves_cost on public.moves
  for update to authenticated
  using (public.current_seat() in ('laura', 'owner'))
  with check (public.current_seat() in ('laura', 'owner'));

create policy incoming_read on public.incoming
  for select to authenticated
  using (public.current_seat() in ('warehouse', 'laura', 'owner'));

create policy incoming_write on public.incoming
  for all to authenticated
  using (public.current_seat() in ('laura', 'owner'))
  with check (public.current_seat() in ('laura', 'owner'));

create policy bills_rw on public.bills
  for all to authenticated
  using (public.current_seat() in ('laura', 'owner'))
  with check (public.current_seat() in ('laura', 'owner'));

create policy checks_rw on public.vendor_checks
  for all to authenticated
  using (public.current_seat() in ('laura', 'owner'))
  with check (public.current_seat() in ('laura', 'owner'));

create policy bill_moves_rw on public.bill_moves
  for all to authenticated
  using (public.current_seat() in ('laura', 'owner'))
  with check (public.current_seat() in ('laura', 'owner'));

insert into public.products (id, name, kind, sell_price) values
  ('jumbo-carton', 'Jumbo carton', 'egg', 21),
  ('jumbo-loose', 'Jumbo loose', 'egg', 19),
  ('jl-brown', 'JL brown', 'egg', 22),
  ('xl-loose', 'XL loose', 'egg', 17),
  ('xl-carton', 'XL carton', 'egg', 19),
  ('xl-ow', 'XL O/W', 'egg', 17),
  ('xl-owb', 'XL O/WB', 'egg', 18),
  ('xl-brown', 'XL brown', 'egg', 20),
  ('large-loose', 'Large loose', 'egg', 14),
  ('large-carton', 'Large carton', 'egg', 16),
  ('large-brown', 'Large brown', 'egg', 18),
  ('large-bc', 'Large BC', 'egg', 16),
  ('medium-loose', 'Medium loose', 'egg', 12),
  ('medium-c', 'Medium C', 'egg', 14),
  ('m-5doz', 'M 5 dozen', 'egg', 6),
  ('small-loose', 'Small loose', 'egg', 10),
  ('xl-4x5', 'XL 4x5', 'egg', 9),
  ('cheese', 'Cheese', 'cheese', 32);

insert into public.vendors (id, name) values
  ('hilltop', 'Hilltop Farms'),
  ('valley', 'Valley Ranch'),
  ('sunrise', 'Sunrise Poultry'),
  ('flugy', 'Flugy');
