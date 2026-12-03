import { useMemo, useState } from 'react'
import styled from 'styled-components'

// Hooks
import { useBillingData } from '../hooks/useBillingData'
import { useClients } from '../hooks/useClients'
import { useProjects } from '../hooks/useProjects'
import { useTimeEntries } from '../hooks/useTimeEntries'

// Components
import { Button } from '../components/Button'
import { EntryOverageIndicator } from '../components/EntryOverageIndicator'
import { Input, Select } from '../components/FormFields'
import { ModalReportPreview } from '../components/ModalReportPreview'
import { downloadReportPdf } from '../components/ReportPdf'
import {
  BaseTable,
  Card,
  Checkbox,
  CheckboxLabel,
  Grid,
  MonoText,
  PageContainer,
  PageStack,
  PageSubtitle,
  PageTitle,
  StatCard,
  StatLabel,
  StatValue,
  Text,
  type TableColumn,
} from '../components/ui'

// Utils
import {
  billPeriod,
  entryBillableAmount,
  entryHasOverage,
  isIncluded,
  usageSummaries,
  wholeMonths,
} from '../lib/billing'
import { buildReportPdfData } from '../lib/reportPdf'
import { sortRows, type SortDirection } from '../lib/tableUtils'
import {
  downloadCsv,
  formatCurrency,
  formatDate,
  formatDuration,
  formatHours,
  toDateInputValue,
} from '../lib/utils'
import { toIsoEndOfLocalDay, toIsoStartOfLocalDay } from '../lib/dateUtils'

// Types
import type { TimeEntryWithProject } from '../types/database'

const ReportsPage = () => {
  const { data: clients = [] } = useClients()
  const { data: projects = [] } = useProjects()

  const [clientId, setClientId] = useState('')
  const [projectId, setProjectId] = useState('')
  const [startDate, setStartDate] = useState(() => {
    const d = new Date()
    d.setDate(1)
    return toDateInputValue(d)
  })
  const [endDate, setEndDate] = useState(toDateInputValue(new Date()))
  const [billableOnly, setBillableOnly] = useState(false)
  const [sortKey, setSortKey] = useState('date')
  const [sortDirection, setSortDirection] = useState<SortDirection>('desc')
  const [previewOpen, setPreviewOpen] = useState(false)

  const validRange = startDate !== '' && endDate !== '' && startDate <= endDate

  // Whole months and every project: they share each contract's allowance.
  const { data: monthEntries = [], isLoading } = useTimeEntries({
    clientId: clientId || undefined,
    ...(validRange ? wholeMonths(startDate, endDate) : {}),
  })
  const billing = useBillingData()

  const entries = useMemo(() => {
    const from = startDate ? toIsoStartOfLocalDay(startDate) : ''
    const to = endDate ? toIsoEndOfLocalDay(endDate) : '9999'
    return monthEntries.filter((entry) => {
      const started = new Date(entry.started_at).toISOString()
      return (
        started >= from &&
        started <= to &&
        (!projectId || entry.project_id === projectId) &&
        (!billableOnly || entry.billable)
      )
    })
  }, [monthEntries, startDate, endDate, projectId, billableOnly])

  const priced = useMemo(
    () =>
      billPeriod({
        ...billing.data,
        entries: validRange && billing.isReady ? monthEntries : [],
        contracts: validRange ? billing.data.contracts : [],
        from: validRange ? startDate : '2000-01-01',
        to: validRange ? endDate : '2000-01-01',
        clientId: clientId || undefined,
        projectId: projectId || undefined,
      }),
    [billing.data, billing.isReady, validRange, monthEntries, startDate, endDate, clientId, projectId],
  )
  const segmentsByEntryId = priced.segments

  const summary = useMemo(() => {
    let totalSeconds = 0
    let billableSeconds = 0

    for (const entry of entries) {
      totalSeconds += entry.duration_seconds
      if (entry.billable) {
        billableSeconds += entry.duration_seconds
      }
    }

    return { totalSeconds, billableSeconds, revenue: priced.revenue }
  }, [entries, priced])

  const summaries = useMemo(
    () =>
      usageSummaries(priced.months, (id) => clients.find((c) => c.id === id)?.name ?? 'Client'),
    [priced, clients],
  )

  const clientOptions = [
    { value: '', label: 'All clients' },
    ...clients.map((c) => ({ value: c.id, label: c.name })),
  ]

  const filteredProjects = clientId
    ? projects.filter((p) => p.client_id === clientId)
    : projects

  const projectOptions = [
    { value: '', label: 'All projects' },
    ...filteredProjects.map((p) => ({ value: p.id, label: p.name })),
  ]

  const sortAccessors = useMemo(
    () => ({
      client: (entry: TimeEntryWithProject) =>
        entry.projects.clients.name.toLowerCase(),
      project: (entry: TimeEntryWithProject) => entry.projects.name.toLowerCase(),
      date: (entry: TimeEntryWithProject) => new Date(entry.started_at).getTime(),
      duration: (entry: TimeEntryWithProject) => entry.duration_seconds,
      amount: (entry: TimeEntryWithProject) => {
        const segments = segmentsByEntryId.get(entry.id) ?? []
        return entry.billable ? entryBillableAmount(entry, segments) : 0
      },
    }),
    [segmentsByEntryId],
  )

  const sortedEntries = useMemo(() => {
    if (!sortKey || !sortAccessors[sortKey as keyof typeof sortAccessors]) {
      return entries
    }
    return sortRows(
      entries,
      sortDirection,
      sortAccessors[sortKey as keyof typeof sortAccessors],
    )
  }, [entries, sortKey, sortDirection, sortAccessors])

  const reportPdfData = useMemo(
    () =>
      buildReportPdfData({
        entries: sortedEntries,
        segmentsByEntryId,
        startDate,
        endDate,
        clientLabel:
          clientId && clients.find((c) => c.id === clientId)
            ? clients.find((c) => c.id === clientId)!.name
            : 'All clients',
        projectLabel:
          projectId && filteredProjects.find((p) => p.id === projectId)
            ? filteredProjects.find((p) => p.id === projectId)!.name
            : 'All projects',
        billableOnly,
        totalSeconds: summary.totalSeconds,
        billableSeconds: summary.billableSeconds,
      }),
    [
      sortedEntries,
      segmentsByEntryId,
      startDate,
      endDate,
      clientId,
      clients,
      projectId,
      filteredProjects,
      billableOnly,
      summary,
    ],
  )

  const toggleSort = (key: string) => {
    if (sortKey === key) {
      setSortDirection((direction) => (direction === 'asc' ? 'desc' : 'asc'))
    } else {
      setSortKey(key)
      setSortDirection('asc')
    }
  }

  const columns = useMemo<TableColumn<TimeEntryWithProject>[]>(
    () => [
      {
        key: 'client',
        header: 'Client',
        sortable: true,
        render: (entry) => <Emphasis>{entry.projects.clients.name}</Emphasis>,
      },
      {
        key: 'project',
        header: 'Project',
        sortable: true,
        render: (entry) => entry.projects.name,
      },
      {
        key: 'date',
        header: 'Date',
        sortable: true,
        render: (entry) => formatDate(entry.started_at),
      },
      {
        key: 'duration',
        header: 'Duration',
        sortable: true,
        align: 'right',
        render: (entry) => (
          <Emphasis>
            <MonoText>{formatDuration(entry.duration_seconds)}</MonoText>
          </Emphasis>
        ),
      },
      {
        key: 'amount',
        header: 'Amount',
        sortable: true,
        align: 'right',
        render: (entry) => {
          const segments = segmentsByEntryId.get(entry.id) ?? []
          const amount = entry.billable
            ? entryBillableAmount(entry, segments)
            : 0

          return (
            <AmountCell>
              <Emphasis>
                {!entry.billable
                  ? '—'
                  : priced.uncovered.has(entry.id)
                    ? 'No contract'
                    : priced.notBilled.has(entry.id)
                      ? 'Not billed'
                      : isIncluded(segments)
                        ? 'Included'
                        : formatCurrency(amount)}
              </Emphasis>
              {entry.billable && (
                <EntryOverageIndicator
                  segments={segments}
                  totalSeconds={entry.duration_seconds}
                  align="right"
                />
              )}
            </AmountCell>
          )
        },
      },
    ],
    [segmentsByEntryId, priced],
  )

  const exportCsv = () => {
    const rows: string[][] = [
      ['Client', 'Project', 'Description', 'Date', 'Duration (hrs)', 'Billable', 'Overage', 'Rate', 'Amount'],
    ]

    for (const entry of entries) {
      const segments = segmentsByEntryId.get(entry.id) ?? []
      const amount = entry.billable ? entryBillableAmount(entry, segments) : 0
      // Hours covered by a flat fee have no rate of their own.
      const rates = segments.filter((segment) => !segment.included)
      const rateLabel = entry.billable
        ? rates.map((segment) => segment.rate.toFixed(2)).join(' / ')
        : '0'

      rows.push([
        entry.projects.clients.name,
        entry.projects.name,
        entry.description ?? '',
        formatDate(entry.started_at),
        formatHours(entry.duration_seconds),
        entry.billable ? 'Yes' : 'No',
        entry.billable && entryHasOverage(segments) ? 'Yes' : 'No',
        rateLabel,
        priced.uncovered.has(entry.id)
          ? 'No contract'
          : priced.notBilled.has(entry.id)
            ? 'Not billed'
            : isIncluded(segments)
              ? 'Included'
              : entry.billable
                ? amount.toFixed(2)
                : '0',
      ])
    }

    downloadCsv(`time-report-${startDate}-to-${endDate}.csv`, rows)
  }

  return (
    <PageContainer $maxWidth="56rem">
      <PageStack>
        <div>
          <PageTitle>Reports</PageTitle>
          <PageSubtitle>Filter and export your tracked time</PageSubtitle>
        </div>

        <FilterCard>
          <Grid $cols={3}>
            <Select
              label="Client"
              options={clientOptions}
              value={clientId}
              onChange={(e) => {
                setClientId(e.target.value)
                setProjectId('')
              }}
            />
            <Select
              label="Project"
              options={projectOptions}
              value={projectId}
              onChange={(e) => setProjectId(e.target.value)}
            />
            <Input
              label="Start date"
              type="date"
              value={startDate}
              onChange={(e) => setStartDate(e.target.value)}
            />
            <Input
              label="End date"
              type="date"
              value={endDate}
              onChange={(e) => setEndDate(e.target.value)}
            />
            <CheckboxLabel style={{ alignSelf: 'end', paddingBottom: '0.5rem' }}>
              <Checkbox
                checked={billableOnly}
                onChange={(e) => setBillableOnly(e.target.checked)}
              />
              Billable only
            </CheckboxLabel>
          </Grid>
        </FilterCard>

        {billing.isError && (
          <Text role="alert">Could not load contracts, so amounts are not shown correctly.</Text>
        )}

        {priced.uncovered.size > 0 && (
          <Text role="status" $color="muted">
            Billable entries with no contract (no amount): {priced.uncovered.size}
          </Text>
        )}

        {summaries.length > 0 && (
          <RetainerStack>
            {summaries.map((usage) => (
              <RetainerCard key={usage.key}>
                <RetainerCardHeader>
                  <RetainerTitle>{usage.title}</RetainerTitle>
                  <Text $size="xs" $color="muted">
                    {usage.terms}
                  </Text>
                </RetainerCardHeader>
                <RetainerCardBody>
                  {usage.usedPercent != null && (
                    <UsageBar>
                      <UsageBarFill $variant="retainer" $width={usage.usedPercent} />
                      {usage.overPercent > 0 && (
                        <UsageBarFill $variant="overage" $width={usage.overPercent} />
                      )}
                    </UsageBar>
                  )}
                  <Text>
                    {usage.usage} · {formatCurrency(usage.amount)}
                  </Text>
                </RetainerCardBody>
              </RetainerCard>
            ))}
          </RetainerStack>
        )}

        <Grid $cols={3}>
          <StatCard>
            <StatLabel>Total hours</StatLabel>
            <StatValue>{formatHours(summary.totalSeconds)}</StatValue>
          </StatCard>
          <StatCard>
            <StatLabel>Billable hours</StatLabel>
            <StatValue>{formatHours(summary.billableSeconds)}</StatValue>
          </StatCard>
          <StatCard>
            <StatLabel>Estimated revenue</StatLabel>
            <StatValue>{formatCurrency(summary.revenue)}</StatValue>
          </StatCard>
        </Grid>

        <ExportRow>
          <Button variant="secondary" onClick={exportCsv} disabled={entries.length === 0}>
            Export CSV
          </Button>
          <Button
            variant="secondary"
            onClick={() => setPreviewOpen(true)}
            disabled={entries.length === 0}
          >
            Preview PDF
          </Button>
          <Button
            onClick={() =>
              downloadReportPdf(reportPdfData, startDate, endDate)
            }
            disabled={entries.length === 0}
          >
            Download PDF
          </Button>
        </ExportRow>

        <Card>
          <BaseTable
            columns={columns}
            data={sortedEntries}
            rowKey={(entry) => entry.id}
            loading={isLoading}
            emptyMessage="No entries match your filters."
            sortKey={sortKey}
            sortDirection={sortDirection}
            onSort={toggleSort}
          />
        </Card>

        <ModalReportPreview
          open={previewOpen}
          report={reportPdfData}
          startDate={startDate}
          endDate={endDate}
          onClose={() => setPreviewOpen(false)}
        />
      </PageStack>
    </PageContainer>
  )
}

// Style Overrides
const FilterCard = styled(Card)`
  padding: 1.25rem;
`

const RetainerStack = styled.div`
  display: flex;
  flex-direction: column;
  gap: 1rem;
`

const RetainerCard = styled(Card)`
  overflow: hidden;
`

const RetainerCardHeader = styled.div`
  padding: 1rem 1.25rem;
  border-bottom: 1px solid ${({ theme }) => theme.colors.border};
`

const RetainerTitle = styled.h3`
  margin: 0 0 0.25rem;
  font-size: ${({ theme }) => theme.fontSizes.base};
  font-weight: ${({ theme }) => theme.fontWeights.medium};
  color: ${({ theme }) => theme.colors.secondary};
`

const RetainerCardBody = styled.div`
  padding: 1rem 1.25rem;
  display: flex;
  flex-direction: column;
  gap: 0.75rem;
`

const UsageBar = styled.div`
  display: flex;
  height: 0.5rem;
  border-radius: ${({ theme }) => theme.radii.full};
  background: ${({ theme }) => theme.colors.background};
  overflow: hidden;
`

const UsageBarFill = styled.div<{
  $variant: 'retainer' | 'overage'
  $width: number
}>`
  width: ${({ $width }) => $width}%;
  background: ${({ $variant, theme }) =>
    $variant === 'retainer' ? theme.colors.primary : theme.colors.accent};
`

const ExportRow = styled.div`
  display: flex;
  flex-wrap: wrap;
  justify-content: flex-end;
  gap: 0.75rem;
`

const Emphasis = styled.span`
  color: ${({ theme }) => theme.colors.secondary};
  font-weight: ${({ theme }) => theme.fontWeights.medium};
`

const AmountCell = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 0.25rem;
`

export default ReportsPage
