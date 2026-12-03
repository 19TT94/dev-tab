-- Contract-based billing, phase 4. See docs/plans/contract-billing.md.

-- Retainer months that owe nothing and are never invoiced.
create table public.client_unbilled_months (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  month date not null check (extract(day from month) = 1),
  created_at timestamptz not null default now(),
  unique (client_id, month)
);

alter table public.client_unbilled_months enable row level security;

create policy "Users manage own unbilled months"
  on public.client_unbilled_months for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.clients c where c.id = client_id and c.user_id = auth.uid())
  );

-- A retainer minimum line belongs to no project.
alter table public.invoice_line_items alter column project_id drop not null;
