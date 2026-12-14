-- Colin's bag audits and bank deposits.

create table public.audits (
  route_id text primary key references public.routes (id),
  cash numeric(10, 2) not null check (cash >= 0),
  checks integer not null check (checks >= 0),
  check_amount numeric(10, 2) not null check (check_amount >= 0),
  note text not null default '',
  at timestamptz not null default now()
);

create table public.deposits (
  id bigint generated always as identity primary key,
  date date not null,
  cash numeric(10, 2) not null check (cash >= 0),
  check_count integer not null check (check_count >= 0),
  check_amount numeric(10, 2) not null check (check_amount >= 0)
);

create table public.deposit_routes (
  deposit_id bigint not null references public.deposits (id) on delete cascade,
  route_id text not null references public.routes (id),
  primary key (deposit_id, route_id)
);

alter table public.audits enable row level security;
alter table public.deposits enable row level security;
alter table public.deposit_routes enable row level security;
revoke all on public.audits, public.deposits, public.deposit_routes from anon, authenticated;
