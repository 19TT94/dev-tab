import styled from 'styled-components'

// Components
import { Button } from './Button'
import { ButtonRow, StatCard, StatLabel, StatValue } from './ui'

// Utils
import { paidRevenue, revenuePeriod, type RevenueView } from '../lib/revenue'
import { formatCurrency } from '../lib/utils'

// Types
import type { Invoice } from '../types/database'

const VIEWS: { value: RevenueView; label: string }[] = [
  { value: 'month', label: 'Month' },
  { value: 'quarter', label: 'Quarter' },
  { value: 'year', label: 'Year' },
]

export interface RevenueSelection {
  view: RevenueView
  offset: number
}

interface RevenueSummaryProps {
  invoices: Invoice[]
  selection: RevenueSelection
  onSelectionChange: (selection: RevenueSelection) => void
}

export const RevenueSummary = ({ invoices, selection, onSelectionChange }: RevenueSummaryProps) => {
  const { view, offset } = selection
  const period = revenuePeriod(view, offset)

  return (
    <StatCard role="group" aria-label="Paid revenue">
      <Header>
        <div>
          <StatLabel>Paid revenue</StatLabel>
          <StatValue>{formatCurrency(paidRevenue(invoices, period))}</StatValue>
        </div>
        <ViewSwitch role="group" aria-label="Revenue view">
          {VIEWS.map(({ value, label }) => (
            <Button
              key={value}
              size="sm"
              variant={view === value ? 'secondary' : 'ghost'}
              aria-pressed={view === value}
              onClick={() => onSelectionChange({ view: value, offset: 0 })}
            >
              {label}
            </Button>
          ))}
        </ViewSwitch>
      </Header>
      <PeriodRow>
        <Button
          size="sm"
          variant="secondary"
          aria-label="Previous period"
          onClick={() => onSelectionChange({ view, offset: offset - 1 })}
        >
          ‹
        </Button>
        <PeriodName aria-live="polite">
          <span>{period.label}</span>
          {period.range && <span> · {period.range}</span>}
        </PeriodName>
        <Button
          size="sm"
          variant="secondary"
          aria-label="Next period"
          onClick={() => onSelectionChange({ view, offset: offset + 1 })}
        >
          ›
        </Button>
      </PeriodRow>
    </StatCard>
  )
}

// Style Overrides
const Header = styled.div`
  display: flex;
  flex-wrap: wrap;
  align-items: flex-start;
  justify-content: space-between;
  gap: 0.75rem;
`

const ViewSwitch = styled(ButtonRow)`
  gap: 0.25rem;
  padding: 0.25rem;
  border-radius: ${({ theme }) => theme.radii.xl};
  background: ${({ theme }) => theme.colors.border};

  /* Muted text is too faint on the track. */
  button[aria-pressed='false'] {
    color: ${({ theme }) => theme.colors.secondary};
  }
`

const PeriodRow = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  margin-top: 1rem;
  padding-top: 0.75rem;
  border-top: 1px solid ${({ theme }) => theme.colors.border};
`

const PeriodName = styled.p`
  margin: 0;
  font-size: ${({ theme }) => theme.fontSizes.sm};
  color: ${({ theme }) => theme.colors.muted};
`
