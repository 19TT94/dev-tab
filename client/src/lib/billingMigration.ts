// Types
import type { Client, Project } from '../types/database'

export type MigrationClient = Pick<
  Client,
  | 'id'
  | 'default_hourly_rate'
  | 'retainer_enabled'
  | 'retainer_hours_per_month'
  | 'retainer_hourly_rate'
  | 'retainer_overage_rate'
  | 'bill_in_15_min_increments'
>

export type MigrationProject = Pick<
  Project,
  | 'id'
  | 'client_id'
  | 'hourly_rate'
  | 'archived'
  | 'created_at'
  | 'retainer_enabled'
  | 'retainer_hours_per_month'
  | 'retainer_hourly_rate'
  | 'retainer_overage_rate'
  | 'bill_in_15_min_increments'
>

export interface MigrationOverrides {
  clients?: Record<string, { retainerProjectId?: string }>
}

export type ProjectBillingFields = Pick<
  Project,
  | 'hourly_rate'
  | 'retainer_enabled'
  | 'retainer_hours_per_month'
  | 'retainer_hourly_rate'
  | 'retainer_overage_rate'
  | 'bill_in_15_min_increments'
>

export interface ProjectBillingUpdate {
  project_id: string
  set: Partial<ProjectBillingFields>
}

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

function hasRetainer(client: MigrationClient): boolean {
  return (
    client.retainer_enabled &&
    client.retainer_hours_per_month != null &&
    client.retainer_hourly_rate != null &&
    client.retainer_overage_rate != null
  )
}

function pickRetainerProject(
  client: MigrationClient,
  projects: MigrationProject[],
  overrides: MigrationOverrides,
): MigrationProject | null {
  const overrideId = overrides.clients?.[client.id]?.retainerProjectId
  if (overrideId) {
    const match = projects.find((p) => p.id === overrideId)
    if (!match) {
      throw new Error(
        `Override retainer project ${overrideId} does not belong to client ${client.id}`,
      )
    }
    return match
  }

  const candidates = projects.filter((p) => !p.archived)
  const sorted = [...candidates].sort(
    (a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime(),
  )
  return sorted[0] ?? null
}

/**
 * Plans the backfill of client billing terms onto projects. Returns only the
 * fields that differ from what each project already has, so re-running on
 * migrated data produces no updates. Client rows are never modified.
 */
export function planBillingMigration(
  clients: MigrationClient[],
  projects: MigrationProject[],
  overrides: MigrationOverrides = {},
): ProjectBillingUpdate[] {
  const updates: ProjectBillingUpdate[] = []

  for (const client of clients) {
    const clientProjects = projects.filter((p) => p.client_id === client.id)
    // A project that already has a retainer means this client was migrated.
    const alreadyMigrated = clientProjects.some((p) => p.retainer_enabled)
    const retainerProject =
      hasRetainer(client) && !alreadyMigrated
        ? pickRetainerProject(client, clientProjects, overrides)
        : null

    for (const project of clientProjects) {
      const set: Partial<ProjectBillingFields> = {}

      if (!project.hourly_rate) {
        set.hourly_rate = client.default_hourly_rate
      }

      if (retainerProject?.id === project.id) {
        if (!project.retainer_enabled) set.retainer_enabled = true
        if (project.retainer_hours_per_month !== client.retainer_hours_per_month) {
          set.retainer_hours_per_month = client.retainer_hours_per_month
        }
        if (project.retainer_hourly_rate !== client.retainer_hourly_rate) {
          set.retainer_hourly_rate = client.retainer_hourly_rate
        }
        if (project.retainer_overage_rate !== client.retainer_overage_rate) {
          set.retainer_overage_rate = client.retainer_overage_rate
        }
      }

      if (project.bill_in_15_min_increments !== client.bill_in_15_min_increments) {
        set.bill_in_15_min_increments = client.bill_in_15_min_increments
      }

      if (Object.keys(set).length > 0) {
        updates.push({ project_id: project.id, set })
      }
    }
  }

  return updates
}

function sqlLiteral(value: number | boolean | null): string {
  if (value === null) return 'null'
  return String(value)
}

/** Builds UPDATE statements that touch only public.projects. */
export function buildMigrationSql(updates: ProjectBillingUpdate[]): string[] {
  return updates.map(({ project_id, set }) => {
    if (!UUID_PATTERN.test(project_id)) {
      throw new Error(`Invalid project id: ${project_id}`)
    }
    const assignments = Object.entries(set).map(
      ([column, value]) => `${column} = ${sqlLiteral(value as number | boolean | null)}`,
    )
    return `update public.projects set ${assignments.join(', ')} where id = '${project_id}';`
  })
}
