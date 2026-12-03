-- Contract-based billing, phase 5. See docs/plans/contract-billing.md.
-- Billing terms live in client_contracts. Dropping these loses their values for good.
alter table public.clients
  drop column default_hourly_rate,
  drop column retainer_enabled,
  drop column retainer_hours_per_month,
  drop column retainer_hourly_rate,
  drop column retainer_overage_rate,
  drop column bill_in_15_min_increments;

alter table public.projects
  drop column hourly_rate,
  drop column retainer_enabled,
  drop column retainer_hours_per_month,
  drop column retainer_hourly_rate,
  drop column retainer_overage_rate,
  drop column bill_in_15_min_increments;
