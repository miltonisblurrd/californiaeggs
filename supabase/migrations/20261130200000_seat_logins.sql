-- One shared password per seat. Read only by the app server, never by the browser.
create table public.seat_logins (
  seat text primary key check (seat in ('warehouse', 'laura')),
  name text not null,
  password_hash text not null,
  updated_at timestamptz not null default now()
);

alter table public.seat_logins enable row level security;
revoke all on public.seat_logins from anon, authenticated;
