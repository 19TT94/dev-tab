// Backfills project billing fields from client billing data (epic #19, Phase 3).
// Reads and writes through the linked Supabase project via the Supabase CLI.
//
//   npm run migrate:billing                                  # dry run (default)
//   npm run migrate:billing -- --overrides docs/plans/migration-overrides.json
//   npm run migrate:billing -- --apply --overrides docs/plans/migration-overrides.json
//
// Only `public.projects` is updated. Client rows, invoices, line items and time
// entries are never touched.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

import {
  buildMigrationSql,
  planBillingMigration,
  type MigrationClient,
  type MigrationOverrides,
  type MigrationProject,
} from '../client/src/lib/billingMigration.ts'

const args = process.argv.slice(2)
const apply = args.includes('--apply')
const overridesIndex = args.indexOf('--overrides')
const overridesPath = overridesIndex === -1 ? null : args[overridesIndex + 1]

function runQuery<T>(sql: string): T[] {
  const output = execFileSync('supabase', ['db', 'query', '--linked', sql], {
    encoding: 'utf8',
    stdio: ['ignore', 'pipe', 'pipe'],
  })
  const start = output.indexOf('{')
  const end = output.lastIndexOf('}')
  if (start === -1 || end === -1) throw new Error(`Unexpected query output:\n${output}`)
  return (JSON.parse(output.slice(start, end + 1)) as { rows: T[] }).rows
}

const overrides: MigrationOverrides = overridesPath
  ? JSON.parse(readFileSync(overridesPath, 'utf8'))
  : {}

const clients = runQuery<MigrationClient>(
  `select id, default_hourly_rate::float8 as default_hourly_rate, retainer_enabled,
          retainer_hours_per_month::float8 as retainer_hours_per_month,
          retainer_hourly_rate::float8 as retainer_hourly_rate,
          retainer_overage_rate::float8 as retainer_overage_rate,
          bill_in_15_min_increments
   from public.clients`,
)
const projects = runQuery<MigrationProject>(
  `select id, client_id, hourly_rate::float8 as hourly_rate, archived, created_at,
          retainer_enabled,
          retainer_hours_per_month::float8 as retainer_hours_per_month,
          retainer_hourly_rate::float8 as retainer_hourly_rate,
          retainer_overage_rate::float8 as retainer_overage_rate,
          bill_in_15_min_increments
   from public.projects`,
)

const updates = planBillingMigration(clients, projects, overrides)
const statements = buildMigrationSql(updates)

console.log(
  `${clients.length} clients, ${projects.length} projects, ${statements.length} project updates planned.\n`,
)
for (const statement of statements) console.log(statement)

if (statements.length === 0) {
  console.log('Nothing to do: projects already match.')
} else if (!apply) {
  console.log('\nDry run only. Re-run with --apply to execute these statements in one transaction.')
} else {
  runQuery(`begin;\n${statements.join('\n')}\ncommit;`)
  console.log('\nApplied.')
}
