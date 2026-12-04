# Contract-based billing

**Status:** Draft for review
**Replaces:** [`project-scoped-billing.md`](./project-scoped-billing.md) (billing terms on projects)

This repository is public. Keep client names, rates and contract terms out of this document; real contracts are entered as data.

## Goal

Billing terms belong to a **contract** between you and a client, tied to a date range. When terms change, a new contract starts, and reports and invoices for earlier months still use the terms that applied then.

## Model

New table `client_contracts`:

| Column | Meaning |
|--------|---------|
| `client_id` | Owning client |
| `start_month` | First day of the first month covered |
| `end_month` | First day of the last month covered; null while running |
| `is_retainer` | Retainer contracts bill the monthly hours as a minimum |
| `monthly_hours` | Hour limit per month; null for no limit |
| `rate` | Rate up to the limit; 0 on a flat-fee contract |
| `flat_fee` | Monthly price covering the retainer hours; null when priced by the hour |
| `overage_rate` | Rate above the limit; required when there is a limit |
| `bill_in_15_min_increments` | Rounding rule from the existing increment feature |

Plus `user_id` with the same row-level security as other tables.

The database enforces: months are the 1st of a month, `end_month >= start_month`, no overlapping ranges per client, and a retainer has `monthly_hours`.

**Naming:** today's "Monthly retainer" checkbox means "has a monthly limit and overage rate" and never bills a minimum. In this model that is `monthly_hours` with `is_retainer = false`.

## Rules

1. Contracts cover whole calendar months. A client has one contract at a time.
2. A contract runs until its replacement is added; adding one ends the previous contract the month before.
3. Each time entry is priced by the contract covering its work date (local time), on any of the client's projects.
4. The monthly allowance is shared by the client's projects, resets each month and does not roll over.
5. Entries are applied to the allowance in chronological order. Rounding, when on, happens per entry first.
6. A retainer month bills at least `monthly_hours` at `rate`, including a month with no time.
7. Time with no covering contract is flagged, has no amount and cannot be invoiced.
8. A contract with any invoiced month (drafts included) is locked. Only its `end_month` may be set, and not earlier than its last invoiced month.
9. Project and client rates are not used.
10. Saved invoices are never recalculated.
11. During an unfinished retainer month, reports and the dashboard show the retainer minimum as the amount, with hours used out of the monthly hours.
12. A retainer month can be marked **not billed**. It owes no minimum, shows no amount and creates no invoice.
13. A **flat-fee** retainer owes its fee each month, used or not, as one line naming the month and the included hours. Hours above the monthly hours bill at the overage rate.
14. A retainer is invoiced from the 1st of its month; overage goes on a later invoice for the same month. An invoice with a retainer's overage also claims the month's covered entries, at no charge, so no hour is billed twice.
15. Reports show hours covered by a flat fee as **Included**. The client report PDF totals only the amounts on its rows.

## Invoicing

- Each invoice covers one whole month. Other billing periods are explored in #48.
- A retainer shortfall (or an empty month) becomes a line item with no project and no time entries. This needs `invoice_line_items.project_id` to become nullable, and the invoice view, PDF and mock store to handle it.
- A retainer month can be charged only once per client. Without a check, an empty month could be billed again, because there are no entries to mark as invoiced.
- Line items keep `hours` (billed) and `actual_hours` (tracked). For a shortfall line, `actual_hours` is 0.

## Migration

| Phase | Work | Behavior change |
|-------|------|-----------------|
| 1 | Create `client_contracts`; contracts screen on the client | None |
| 2 | Enter real contracts by hand and check them against signed terms | None |
| 3 | Record months already invoiced outside the app (see below) | None |
| 4 | Switch billing, invoicing and reports to contracts | Yes |
| 5 | Drop billing columns from `clients` and `projects` | None |

- No backfill script: there are few contracts, and current settings do not describe past ones.
- The project columns added by migration `006` are never wired up and are dropped in phase 5. `billingMigration.ts`, its script, the `migrate:billing` npm script and the overrides files are removed in phase 4.
- Before phase 4, take a database backup and compare every uninvoiced month's amount under old and new rules.
- Before phase 5, take another backup.

### Months invoiced outside the app

Some tracked time was imported from another tool and is not linked to an invoice. Before phase 4 those months must be marked as invoiced, preferably by adding the original invoices with their original numbers and amounts. Otherwise the app could bill that time, or a retainer minimum, a second time.

## Test scenarios (to approve one at a time)

1. The contract covering the work date prices the entry.
2. Two projects share one monthly allowance.
3. The allowance resets each month.
4. A retainer month under the limit bills the limit; a non-retainer month bills hours worked.
5. Uncovered time is flagged and left off invoices.
6. Overlapping contracts are rejected; adding a contract ends the previous one.
7. An invoiced contract is locked.
8. An empty retainer month can be invoiced once, not twice.
9. Reports summarize usage per contract and month, matching invoice amounts.
10. The contracts screen creates and lists a client's contracts.
11. A retainer month marked not billed owes nothing and cannot be invoiced.

## Issues

| Existing | Proposal |
|----------|----------|
| #19 epic | Retitle to contract-based billing |
| #20, #21 | Close: delivered in #38, then superseded |
| #22, #24, #25, #26, #27 | Rewrite for contracts |
| #23 | Replace with the contracts screen |

## Open questions

- When does each client's first contract start? This is answered when contracts are entered (phase 2).
