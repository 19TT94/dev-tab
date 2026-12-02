-- Original tracked hours, kept next to the billed (possibly rounded) hours.
-- Nullable: rows created before billing increments have no separate original value.
alter table public.invoice_line_items
  add column if not exists actual_hours numeric(10, 2);
