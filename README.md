# DevTab

A stripped-down time tracking and invoicing app for billing contract clients. Built with React, Supabase, and deployed on Netlify.

Check out [Demo](https://stage--dev-tab.netlify.app/)

## Features

- **Live timer** — start/stop tracking with project selection
- **Manual time entries** — add, edit, and delete entries
- **Clients & projects** — manage clients and their projects
- **Contracts** — set rates, monthly hours, and retainers per client for a range of months
- **Reports** — filter by client, project, and date range; see usage per contract and month; export CSV or a client-facing PDF
- **Invoices** — generate invoices one month at a time, download PDF, track status (draft → sent → paid), and see paid revenue by month, quarter or year (by the month billed)

## Tech stack

- React + TypeScript (Vite)
- Styled Components
- Supabase (Postgres + Auth + Row Level Security)
- TanStack Query
- @react-pdf/renderer for invoice PDFs
- Netlify for hosting

## Setup

### 1. Create a Supabase project

1. Go to [supabase.com](https://supabase.com) and create a free project
2. Link the CLI and push migrations: [`docs/supabase.md`](docs/supabase.md)
3. Go to **Authentication → Providers** and ensure Email is enabled
4. Go to **Authentication → Settings** and **disable** "Enable sign ups" (solo user)
5. Go to **Authentication → Users** and manually create your user account

### 2. Configure environment variables

Copy the example env file and fill in your Supabase credentials:

```bash
cd client
cp .env.example .env.local
```

Edit `.env.local`:

```
VITE_SUPABASE_URL=https://your-project.supabase.co
VITE_SUPABASE_ANON_KEY=your-anon-key
VITE_BUSINESS_NAME=Your Name LLC
VITE_BUSINESS_ADDRESS=123 Main St, City, ST 12345
```

Find your Supabase URL and anon key under **Project Settings → API**.

### 3. Run locally

```bash
cd client
npm install
npm run dev
```

Open [http://localhost:5173](http://localhost:5173) and sign in with the user you created in Supabase.

### 4. Deploy to Netlify

1. Push this repo to GitHub
2. In Netlify, create a new site from the repo
3. Set the **base directory** to `client`
4. Build command: `npm run build`
5. Publish directory: `dist`
6. Add environment variables in Netlify (same as `.env.local`):
   - `VITE_SUPABASE_URL`
   - `VITE_SUPABASE_ANON_KEY`
   - `VITE_BUSINESS_NAME`
   - `VITE_BUSINESS_ADDRESS`

The included [`client/netlify.toml`](client/netlify.toml) handles SPA routing and enables mock data for deploy previews and branch deploys.

## Usage workflow

1. **Add clients** — name, email, and address
2. **Add a contract** — on the client: start month, rate, and optionally monthly hours with an overage rate, a retainer, a flat monthly fee, and 15-minute increments
3. **Add projects** — create projects under each client
4. **Track time** — use the dashboard timer or add manual entries
5. **Review reports** — filter and export time data
6. **Create invoices** — select a client and a month, review line items, create the invoice, download the PDF

## Billing

Billing terms come from the client's contract, not from the client or project.

- A contract covers whole calendar months and runs until the next one starts. Time is priced by the contract in effect on its work date.
- Monthly hours are shared by all of the client's projects, reset each month, and do not roll over. Hours above them bill at the overage rate.
- A **retainer** bills its monthly hours even if unused. A month can be marked **not billed** (under the client's contracts) so nothing is owed for it.
- A **flat-fee** retainer charges one monthly price covering its hours; only hours above them bill by the hour. Reports show the covered hours as "Included".
- Time with no contract is flagged, has no amount, and cannot be invoiced.
- A contract locks once an invoice uses it; add a new contract to change terms. Saved invoices are never recalculated.
- The report PDF is meant for the client: it leaves out contract terms and usage, and its total is the sum of its rows, so it does not include an unused retainer minimum.

Full rules: [`docs/plans/contract-billing.md`](docs/plans/contract-billing.md).

## Project structure

```
devtab/
├── client/            # React SPA
│   ├── src/
│   │   ├── components/
│   │   ├── hooks/
│   │   ├── lib/
│   │   ├── pages/
│   │   └── types/
│   └── netlify.toml
├── supabase/
│   └── migrations/
├── docs/
│   └── supabase.md   # schema / migration workflow
└── README.md
```

## Mocking

This project uses your browser cache to mock data for testing. Mock data is defined in `mockStore.ts`. To enable mock data, set `VITE_USE_MOCK_DATA=true` in your environment variables.

Mock data can be reset by clicking the "Reset mock data" button in the top right corner of the app.

## Database

Schema changes: [`docs/supabase.md`](docs/supabase.md). Use `supabase migration new` and `supabase db push`.

## Notes

- Supabase free tier pauses after 1 week of inactivity — use the app regularly or upgrade (TODO: add ping to check on page load and refresh)
- Time entries linked to an invoice cannot be edited or deleted until the invoice is deleted
- Invoice numbers auto-increment per year (e.g. `INV-2026-001`) or via ENV config
