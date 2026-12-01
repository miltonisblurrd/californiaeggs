-- Alejandro's counts and Laura's prices write here through the app server.
-- The cooler starts empty: the first count fills it, with the vendor left
-- blank until Laura prices the line.

alter table public.lots alter column vendor_id drop not null;

create table public.counts (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  by text not null,
  kind text not null check (kind in ('morning', 'friday')),
  typed jsonb not null,
  expected jsonb not null,
  note text
);

create index counts_at_idx on public.counts (at desc);
create index lots_open_idx on public.lots (product_id, received_at) where boxes > 0;

alter table public.counts enable row level security;
revoke all on public.counts from anon, authenticated;

-- Start from an empty cooler.
delete from public.bill_moves;
delete from public.bills;
delete from public.vendor_checks;
delete from public.incoming;
update public.lots set move_id = null;
delete from public.moves;
delete from public.lots;
