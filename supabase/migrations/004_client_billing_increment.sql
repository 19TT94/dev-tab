-- Per-client option to bill time entries in 15-minute increments (2-minute grace).
alter table public.clients
  add column if not exists bill_in_15_min_increments boolean not null default false;
