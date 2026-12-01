-- Friday counts wait for Colin. Morning corrections apply straight away.

alter table public.counts
  add column status text not null default 'approved' check (status in ('waiting', 'approved', 'replaced')),
  add column approved_at timestamptz,
  add column approved_by text;

create index counts_waiting_idx on public.counts (at desc) where status = 'waiting';

alter table public.seat_logins drop constraint seat_logins_seat_check;
alter table public.seat_logins add constraint seat_logins_seat_check check (seat in ('warehouse', 'laura', 'colin'));
