-- Alma's call sheet, the driver's stops, and the route bag move into the database.
-- Load takes boxes out of the real cooler and check-in puts returns back.

create table public.customers (
  id text primary key,
  name text not null,
  city text not null default '',
  phone text,
  route_no integer not null,
  stop integer not null default 1,
  standing boolean not null default false,
  usual text not null default 'cash' check (usual in ('cash', 'check', 'charge', 'zelle', 'money-order')),
  terms text not null default 'COD' check (terms in ('COD', 'Net 30')),
  usual_order jsonb not null default '[]',
  prices jsonb not null default '{}',
  opening_balance numeric(10, 2) not null default 0,
  opening_since date,
  open_tally boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.routes (
  id text primary key,
  number integer not null,
  date date not null,
  driver text not null,
  status text not null default 'calling' check (status in ('calling', 'ready', 'loaded', 'out', 'back', 'checkedIn', 'audited', 'entered')),
  roa_count integer not null default 0,
  roa_amount numeric(10, 2) not null default 0,
  driver_signed text,
  driver_signature text,
  manager_signed text,
  manager_signature text,
  loaded_at timestamptz,
  back_at timestamptz,
  unique (number, date)
);

create table public.orders (
  route_id text not null references public.routes (id) on delete cascade,
  customer_id text not null references public.customers (id),
  lines jsonb not null default '[]',
  swap jsonb,
  called boolean not null default false,
  extra boolean not null default false,
  outcome text check (outcome in ('no-order', 'no-delivery')),
  primary key (route_id, customer_id)
);

create sequence public.invoice_number start 255780;

create table public.invoices (
  number bigint primary key default nextval('public.invoice_number'),
  route_id text not null references public.routes (id),
  customer_id text not null references public.customers (id),
  date date not null,
  lines jsonb not null,
  prices jsonb not null,
  swap jsonb,
  status text not null default 'open' check (status in ('open', 'delivered', 'void')),
  result jsonb,
  entered_count integer not null default 0
);

alter sequence public.invoice_number owned by public.invoices.number;

create table public.payments (
  id bigint generated always as identity primary key,
  customer_id text not null references public.customers (id),
  amount numeric(10, 2) not null check (amount > 0),
  method text not null check (method in ('cash', 'check')),
  check_no text,
  at timestamptz not null default now(),
  by text not null,
  route_id text references public.routes (id)
);

alter table public.moves add column route_id text references public.routes (id);

create index customers_route_idx on public.customers (route_no, stop);
create index routes_date_idx on public.routes (date);
create index orders_customer_idx on public.orders (customer_id);
create index invoices_route_idx on public.invoices (route_id);
create index invoices_customer_idx on public.invoices (customer_id);
create index payments_customer_idx on public.payments (customer_id);
create index payments_route_idx on public.payments (route_id);
create index moves_route_idx on public.moves (route_id);

alter table public.customers enable row level security;
alter table public.routes enable row level security;
alter table public.orders enable row level security;
alter table public.invoices enable row level security;
alter table public.payments enable row level security;
revoke all on public.customers, public.routes, public.orders, public.invoices, public.payments from anon, authenticated;

alter table public.seat_logins drop constraint seat_logins_seat_check;
alter table public.seat_logins add constraint seat_logins_seat_check check (seat in ('warehouse', 'laura', 'colin', 'alma', 'driver'));
