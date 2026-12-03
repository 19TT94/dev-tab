-- Contract-based billing, phase 1. See docs/plans/contract-billing.md.
-- Billing does not read these yet.
create extension if not exists btree_gist;

create table public.client_contracts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  client_id uuid not null references public.clients(id) on delete cascade,
  start_month date not null,
  end_month date,
  is_retainer boolean not null default false,
  monthly_hours numeric(10, 2),
  rate numeric(10, 2) not null,
  overage_rate numeric(10, 2),
  bill_in_15_min_increments boolean not null default false,
  created_at timestamptz not null default now(),
  constraint contract_whole_months check (
    extract(day from start_month) = 1
    and (end_month is null or extract(day from end_month) = 1)
  ),
  constraint contract_month_order check (end_month is null or end_month >= start_month),
  constraint contract_rates check (rate >= 0 and coalesce(overage_rate, 0) >= 0),
  constraint contract_hours check (
    (monthly_hours is null or (monthly_hours > 0 and overage_rate is not null))
    and (not is_retainer or monthly_hours is not null)
  ),
  constraint contract_no_overlap exclude using gist (
    client_id with =,
    daterange(start_month, end_month, '[]') with &&
  ) deferrable initially deferred
);

alter table public.client_contracts enable row level security;

create policy "Users manage own contracts"
  on public.client_contracts for all
  using (auth.uid() = user_id)
  with check (
    auth.uid() = user_id
    and exists (select 1 from public.clients c where c.id = client_id and c.user_id = auth.uid())
  );

alter table public.invoice_line_items
  add column if not exists contract_id uuid references public.client_contracts(id) on delete restrict;

-- Locked contracts: terms and start month cannot change once an invoice uses them.
create or replace function public.guard_locked_contract()
returns trigger as $$
begin
  if exists (select 1 from public.invoice_line_items where contract_id = old.id)
    and (new.client_id, new.start_month, new.is_retainer, new.monthly_hours, new.rate,
         new.overage_rate, new.bill_in_15_min_increments)
      is distinct from
        (old.client_id, old.start_month, old.is_retainer, old.monthly_hours, old.rate,
         old.overage_rate, old.bill_in_15_min_increments)
  then
    raise exception 'This contract is locked: invoices use it.';
  end if;
  -- Its end month may change, but never to before a month already invoiced from it.
  if new.end_month is not null and exists (
    select 1 from public.invoice_line_items li
    join public.invoices i on i.id = li.invoice_id
    where li.contract_id = old.id
      and date_trunc('month', i.period_end)::date > new.end_month
  )
  then
    raise exception 'It must start after the last invoiced month.';
  end if;
  return new;
end;
$$ language plpgsql;

create trigger client_contracts_guard_locked
  before update on public.client_contracts
  for each row execute function public.guard_locked_contract();

-- Only the newest contract can be deleted. Deleting a client still cascades.
create or replace function public.guard_contract_delete()
returns trigger as $$
begin
  if exists (select 1 from public.clients where id = old.client_id)
    and exists (
      select 1 from public.client_contracts
      where client_id = old.client_id and start_month > old.start_month
    )
  then
    raise exception 'Only the newest contract can be deleted.';
  end if;
  return old;
end;
$$ language plpgsql;

create trigger client_contracts_guard_delete
  before delete on public.client_contracts
  for each row execute function public.guard_contract_delete();

-- Adding a contract ends the running one; moving or deleting adjusts its neighbour.
create or replace function public.adjust_previous_contract()
returns trigger as $$
begin
  if tg_op = 'INSERT' then
    update public.client_contracts
      set end_month = (new.start_month - interval '1 month')::date
      where client_id = new.client_id and end_month is null and start_month < new.start_month;
    return new;
  elsif tg_op = 'UPDATE' then
    if new.start_month is distinct from old.start_month then
      update public.client_contracts
        set end_month = (new.start_month - interval '1 month')::date
        where client_id = old.client_id and id <> old.id
          and end_month = (old.start_month - interval '1 month')::date;
    end if;
    return new;
  end if;

  if old.end_month is null then
    update public.client_contracts
      set end_month = null
      where client_id = old.client_id
        and end_month = (old.start_month - interval '1 month')::date;
  end if;
  return old;
end;
$$ language plpgsql;

create trigger client_contracts_end_previous
  before insert on public.client_contracts
  for each row execute function public.adjust_previous_contract();

-- Overlaps are checked at commit, so a neighbour can be adjusted before this row moves.
create trigger client_contracts_move_previous
  before update of start_month on public.client_contracts
  for each row execute function public.adjust_previous_contract();

create trigger client_contracts_reopen_previous
  after delete on public.client_contracts
  for each row execute function public.adjust_previous_contract();
