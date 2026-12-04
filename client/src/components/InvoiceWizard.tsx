import { useMemo, useState } from 'react'
import styled from 'styled-components'

// Hooks
import { useBillingData } from '../hooks/useBillingData'
import { useClients } from '../hooks/useClients'
import { useInvoiceMutations } from '../hooks/useInvoices'
import { useTimeEntries } from '../hooks/useTimeEntries'

// Components
import { Button } from './Button'
import { Input, Select, Textarea, InlineInput } from './FormFields'
import { Inline } from './ui/Layout'
import {
  BaseTable,
  ButtonRow,
  Grid,
  OverageBadge,
  Text,
  type TableColumn,
} from './ui'

// Utils
import {
  draftInvoice,
  isOverageLineItem,
  lastDayOfMonth,
  wholeMonths,
} from '../lib/billing'
import { errorMessage } from '../lib/contracts'
import { formatCurrency, toDateInputValue } from '../lib/utils'

// Types
import type { DraftLineItem } from '../types/database'

interface InvoiceWizardProps {
  onClose: () => void
}

export const InvoiceWizard = ({ onClose }: InvoiceWizardProps) => {
  const { data: clients = [] } = useClients()
  const { create } = useInvoiceMutations()

  const [clientId, setClientId] = useState('')
  const [firstMonth, setFirstMonth] = useState(() => toDateInputValue(new Date()).slice(0, 7))
  const [lastMonth, setLastMonth] = useState(() => toDateInputValue(new Date()).slice(0, 7))
  const [notes, setNotes] = useState('')
  const [lineItems, setLineItems] = useState<DraftLineItem[]>([])
  const [loaded, setLoaded] = useState(false)

  // A saved period counts as charged, so a month that has not started must not be in it.
  const futurePeriod = lastMonth > toDateInputValue(new Date()).slice(0, 7)
  const validPeriod =
    /^\d{4}-\d{2}$/.test(firstMonth) &&
    /^\d{4}-\d{2}$/.test(lastMonth) &&
    firstMonth <= lastMonth &&
    !futurePeriod
  const periodStart = validPeriod ? `${firstMonth}-01` : ''
  const periodEnd = validPeriod ? lastDayOfMonth(`${lastMonth}-01`) : ''

  // Invoiced entries are loaded too: they have already used up part of the allowance.
  const {
    data: entries,
    isError,
  } = useTimeEntries({
    clientId: clientId || undefined,
    ...(validPeriod ? wholeMonths(periodStart, periodEnd) : {}),
    billableOnly: true,
  })
  const billing = useBillingData()

  const draft = useMemo(
    () =>
      clientId && validPeriod && billing.isReady && entries && !isError
        ? draftInvoice({
            ...billing.data,
            entries,
            clientId,
            from: periodStart,
            to: periodEnd,
          })
        : null,
    [clientId, validPeriod, billing.isReady, billing.data, isError, entries, periodStart, periodEnd],
  )

  const loadLineItems = () => {
    setLineItems(draft?.lines ?? [])
    setLoaded(true)
  }

  const subtotal = useMemo(
    () => lineItems.reduce((sum, li) => sum + li.amount, 0),
    [lineItems],
  )

  const updateLineItem = (index: number, field: keyof DraftLineItem, value: string | number) => {
    setLineItems((items) => {
      const updated = [...items]
      const item = { ...updated[index], [field]: value }
      if (field === 'hours' || field === 'rate') {
        item.amount = Math.round(Number(item.hours) * Number(item.rate) * 100) / 100
      }
      updated[index] = item
      return updated
    })
  }

  const handleCreate = async () => {
    if (!clientId || lineItems.length === 0) return
    try {
      await create.mutateAsync({
        client_id: clientId,
        period_start: periodStart,
        period_end: periodEnd,
        notes: notes || undefined,
        line_items: lineItems,
      })
      onClose()
    } catch (err) {
      alert(errorMessage(err, 'Failed to create invoice'))
    }
  }

  const clientOptions = [
    { value: '', label: 'Select client...' },
    ...clients.map((c) => ({ value: c.id, label: c.name })),
  ]

  const lineItemColumns = useMemo<TableColumn<DraftLineItem>[]>(
    () => [
      {
        key: 'description',
        header: 'Description',
        render: (item) => {
          const index = lineItems.indexOf(item)
          return (
            <DescriptionCell>
              <InlineInput
                value={item.description}
                onChange={(event) =>
                  updateLineItem(index, 'description', event.target.value)
                }
              />
              {isOverageLineItem(item) && <OverageBadge />}
            </DescriptionCell>
          )
        },
      },
      {
        key: 'hours',
        header: 'Hours',
        align: 'right',
        render: (item) => {
          if (item.is_flat_fee) return '—'
          const index = lineItems.indexOf(item)
          return (
            <NumericInput
              type="number"
              step="0.01"
              value={item.hours}
              onChange={(event) =>
                updateLineItem(index, 'hours', parseFloat(event.target.value) || 0)
              }
            />
          )
        },
      },
      {
        key: 'rate',
        header: 'Rate',
        align: 'right',
        render: (item) => {
          if (item.is_flat_fee) return '—'
          const index = lineItems.indexOf(item)
          return (
            <NumericInput
              type="number"
              step="0.01"
              value={item.rate}
              onChange={(event) =>
                updateLineItem(index, 'rate', parseFloat(event.target.value) || 0)
              }
            />
          )
        },
      },
      {
        key: 'amount',
        header: 'Amount',
        align: 'right',
        render: (item) => <AmountCell>{formatCurrency(item.amount)}</AmountCell>,
      },
    ],
    [lineItems],
  )

  return (
    <>
      <Grid $cols={2} style={{ marginBottom: '1rem' }}>
        <Select
          label="Client"
          options={clientOptions}
          value={clientId}
          onChange={(e) => {
            setClientId(e.target.value)
            setLoaded(false)
            setLineItems([])
          }}
        />
        <Inline>
          <Input
            label="First month"
            type="month"
            value={firstMonth}
            onChange={(e) => {
              setFirstMonth(e.target.value)
              setLoaded(false)
            }}
          />
          <Input
            label="Last month"
            type="month"
            value={lastMonth}
            onChange={(e) => {
              setLastMonth(e.target.value)
              setLoaded(false)
            }}
          />
        </Inline>
      </Grid>

      {clientId && (
        <Button
          variant="secondary"
          onClick={loadLineItems}
          disabled={!draft || draft.lines.length === 0}
          style={{ marginBottom: '1rem' }}
        >
          {billing.isError
            ? 'Could not load contracts'
            : isError
              ? 'Could not load time entries'
              : futurePeriod
                ? 'Future months cannot be invoiced'
                : !validPeriod
                  ? 'Choose a valid period'
                  : !draft
                    ? 'Loading entries...'
                    : draft.lines.length === 0
                      ? 'Nothing to invoice'
                      : 'Load line items'}
        </Button>
      )}

      {draft && draft.uncovered > 0 && (
        <Text role="status" $size="xs">
          Entries with no contract, left off: {draft.uncovered}
        </Text>
      )}
      {draft && draft.notBilled > 0 && (
        <Text role="status" $size="xs">
          Entries in a month marked not billed, left off: {draft.notBilled}
        </Text>
      )}

      {loaded && lineItems.length > 0 && (
        <>
          <LineItemsTable>
            <BaseTable
              columns={lineItemColumns}
              data={lineItems}
              rowKey={(item) =>
                `${item.description}:${item.rate}:${item.project_id}:${item.time_entry_ids.join('-')}`
              }
              emptyMessage="No line items."
            />
          </LineItemsTable>

          <Textarea
            label="Notes (optional)"
            value={notes}
            onChange={(e) => setNotes(e.target.value)}
            rows={3}
          />

          <TotalRow>
            <TotalLabel>Total: {formatCurrency(subtotal)}</TotalLabel>
            <ButtonRow>
              <Button variant="secondary" onClick={onClose}>
                Cancel
              </Button>
              <Button onClick={handleCreate} disabled={create.isPending}>
                {create.isPending ? 'Creating...' : 'Create Invoice'}
              </Button>
            </ButtonRow>
          </TotalRow>
        </>
      )}
    </>
  )
}

// Style Overrides
const LineItemsTable = styled.div`
  margin-bottom: 1rem;
`

const DescriptionCell = styled.div`
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 0.375rem;
`

const NumericInput = styled(InlineInput)`
  width: 5rem;
  text-align: right;
`

const AmountCell = styled.span`
  font-weight: ${({ theme }) => theme.fontWeights.medium};
`

const TotalRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 1rem;
`

const TotalLabel = styled.p`
  margin: 0;
  font-size: ${({ theme }) => theme.fontSizes.lg};
  font-weight: ${({ theme }) => theme.fontWeights.semibold};
  color: ${({ theme }) => theme.colors.secondary};
`
