-- A retainer sold as a flat monthly price covering its hours. See docs/plans/contract-billing.md.
alter table public.client_contracts
  add column flat_fee numeric(10, 2),
  add constraint contract_flat_fee check (
    flat_fee is null or (flat_fee >= 0 and rate = 0 and is_retainer)
  );

-- Locked contracts: the flat fee is a term too.
create or replace function public.guard_locked_contract()
returns trigger as $$
begin
  if exists (select 1 from public.invoice_line_items where contract_id = old.id)
    and (new.client_id, new.start_month, new.is_retainer, new.monthly_hours, new.rate,
         new.flat_fee, new.overage_rate, new.bill_in_15_min_increments)
      is distinct from
        (old.client_id, old.start_month, old.is_retainer, old.monthly_hours, old.rate,
         old.flat_fee, old.overage_rate, old.bill_in_15_min_increments)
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
