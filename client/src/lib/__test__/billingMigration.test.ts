import { describe, expect, it } from 'vitest'

// Utils
import {
  buildMigrationSql,
  planBillingMigration,
  type MigrationClient,
  type MigrationProject,
} from '../billingMigration'

const client = (overrides: Partial<MigrationClient> = {}): MigrationClient => ({
  id: 'c1',
  default_hourly_rate: 150,
  retainer_enabled: false,
  retainer_hours_per_month: null,
  retainer_hourly_rate: null,
  retainer_overage_rate: null,
  bill_in_15_min_increments: false,
  ...overrides,
})

const retainerClient = (overrides: Partial<MigrationClient> = {}) =>
  client({
    retainer_enabled: true,
    retainer_hours_per_month: 40,
    retainer_hourly_rate: 150,
    retainer_overage_rate: 175,
    ...overrides,
  })

const project = (overrides: Partial<MigrationProject> = {}): MigrationProject => ({
  id: 'p1',
  client_id: 'c1',
  hourly_rate: null,
  archived: false,
  created_at: '2024-01-01T00:00:00.000Z',
  retainer_enabled: false,
  retainer_hours_per_month: null,
  retainer_hourly_rate: null,
  retainer_overage_rate: null,
  bill_in_15_min_increments: false,
  ...overrides,
})

const updateFor = (updates: ReturnType<typeof planBillingMigration>, id: string) =>
  updates.find((u) => u.project_id === id)?.set

describe('planBillingMigration', () => {
  it('copies a single-project client retainer onto its project', () => {
    const updates = planBillingMigration(
      [retainerClient()],
      [project({ hourly_rate: 0 })],
    )

    expect(updateFor(updates, 'p1')).toMatchObject({
      retainer_enabled: true,
      retainer_hours_per_month: 40,
      retainer_hourly_rate: 150,
      retainer_overage_rate: 175,
      hourly_rate: 150,
    })
  })

  it('keeps an explicit project rate on a retainer project', () => {
    const updates = planBillingMigration(
      [retainerClient()],
      [project({ hourly_rate: 120 })],
    )

    expect(updateFor(updates, 'p1')!.hourly_rate).toBeUndefined()
  })

  it('gives the retainer to the overridden project, else the oldest non-archived', () => {
    const projects = [
      project({ id: 'old-archived', archived: true, created_at: '2023-01-01T00:00:00.000Z' }),
      project({ id: 'older', created_at: '2024-01-01T00:00:00.000Z' }),
      project({ id: 'newer', created_at: '2024-06-01T00:00:00.000Z', hourly_rate: 100 }),
    ]

    const byDefault = planBillingMigration([retainerClient()], projects)
    expect(updateFor(byDefault, 'older')!.retainer_enabled).toBe(true)
    expect(updateFor(byDefault, 'newer')?.retainer_enabled).toBeUndefined()
    expect(updateFor(byDefault, 'newer')?.hourly_rate).toBeUndefined()
    expect(updateFor(byDefault, 'old-archived')!.retainer_enabled).toBeUndefined()

    const overridden = planBillingMigration([retainerClient()], projects, {
      clients: { c1: { retainerProjectId: 'newer' } },
    })
    expect(updateFor(overridden, 'newer')!.retainer_enabled).toBe(true)
    expect(updateFor(overridden, 'older')?.retainer_enabled).toBeUndefined()
    expect(updateFor(overridden, 'older')!.hourly_rate).toBe(150)
  })

  it('sets hourly rates for hourly-only clients without enabling a retainer', () => {
    const updates = planBillingMigration(
      [client()],
      [
        project({ id: 'unset', hourly_rate: null }),
        project({ id: 'zero', hourly_rate: 0 }),
        project({ id: 'explicit', hourly_rate: 100 }),
      ],
    )

    expect(updateFor(updates, 'unset')).toEqual({ hourly_rate: 150 })
    expect(updateFor(updates, 'zero')).toEqual({ hourly_rate: 150 })
    expect(updateFor(updates, 'explicit')).toBeUndefined()
  })

  it('copies the 15-minute increment flag to every project of the client', () => {
    const updates = planBillingMigration(
      [client({ bill_in_15_min_increments: true })],
      [project({ id: 'a', hourly_rate: 100 }), project({ id: 'b', hourly_rate: 100 })],
    )

    expect(updateFor(updates, 'a')).toEqual({ bill_in_15_min_increments: true })
    expect(updateFor(updates, 'b')).toEqual({ bill_in_15_min_increments: true })
  })

  it('yields no updates when re-run on already-migrated data', () => {
    const clients = [retainerClient({ bill_in_15_min_increments: true })]
    const projects = [project({ id: 'a' }), project({ id: 'b', hourly_rate: 100 })]

    const first = planBillingMigration(clients, projects)
    const migrated = projects.map((p) => ({ ...p, ...updateFor(first, p.id) }))

    expect(first.length).toBeGreaterThan(0)
    expect(planBillingMigration(clients, migrated)).toEqual([])
  })
})

describe('planBillingMigration safety', () => {
  it('does not reassign a retainer for a client that already has a retainer project', () => {
    const updates = planBillingMigration(
      [retainerClient()],
      [
        project({ id: 'a', hourly_rate: 100 }),
        project({ id: 'b', hourly_rate: 100, retainer_enabled: true, retainer_hours_per_month: 10, retainer_hourly_rate: 90, retainer_overage_rate: 110 }),
      ],
    )

    expect(updates).toEqual([])
  })

  it('throws when an override names a project outside the client', () => {
    expect(() =>
      planBillingMigration([retainerClient()], [project()], {
        clients: { c1: { retainerProjectId: 'nope' } },
      }),
    ).toThrow(/does not belong/)
  })
})

describe('buildMigrationSql', () => {
  it('only emits updates to the projects table', () => {
    const statements = buildMigrationSql([
      {
        project_id: '32096433-0000-4000-8000-000000000001',
        set: { hourly_rate: 150, retainer_enabled: true, bill_in_15_min_increments: false },
      },
    ])

    expect(statements).toEqual([
      "update public.projects set hourly_rate = 150, retainer_enabled = true, bill_in_15_min_increments = false where id = '32096433-0000-4000-8000-000000000001';",
    ])
  })

  it('rejects ids that are not UUIDs', () => {
    expect(() =>
      buildMigrationSql([{ project_id: "x'; drop table clients; --", set: { hourly_rate: 1 } }]),
    ).toThrow()
  })
})
