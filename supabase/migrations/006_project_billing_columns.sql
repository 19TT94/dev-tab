-- Project-scoped billing (epic #19): billing terms move from clients to projects.
-- Client columns stay for now; a follow-up migration drops them after the backfill runs.
alter table public.projects
  add column if not exists retainer_enabled boolean not null default false,
  add column if not exists retainer_hours_per_month numeric(10, 2),
  add column if not exists retainer_hourly_rate numeric(10, 2),
  add column if not exists retainer_overage_rate numeric(10, 2),
  add column if not exists bill_in_15_min_increments boolean not null default false;
