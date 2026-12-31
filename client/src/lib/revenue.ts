// Types
import type { Invoice } from '../types/database'

type RevenueInvoice = Pick<Invoice, 'period_end' | 'status' | 'subtotal'>

export type RevenueView = 'month' | 'quarter' | 'year'

const VIEW_MONTHS: Record<RevenueView, number> = { month: 1, quarter: 3, year: 12 }

const toMonth = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}`

/**
 * The calendar month, quarter or year `offset` periods from the one holding today,
 * as inclusive `YYYY-MM` bounds.
 */
export function revenuePeriod(view: RevenueView, offset = 0, today = new Date()) {
  const length = VIEW_MONTHS[view]
  const current = Math.floor(today.getMonth() / length) * length
  const start = new Date(today.getFullYear(), current + offset * length, 1)
  const firstMonth = start.getMonth()
  const year = start.getFullYear()
  const labels: Record<RevenueView, string> = {
    month: start.toLocaleDateString('en-US', { month: 'long', year: 'numeric' }),
    quarter: `Q${firstMonth / 3 + 1} ${year}`,
    year: String(year),
  }
  const end = new Date(year, firstMonth + length - 1, 1)
  const shortMonth = (date: Date) => date.toLocaleDateString('en-US', { month: 'short' })
  return {
    label: labels[view],
    /** The months a quarter covers; the other views' names already say it. */
    range: view === 'quarter' ? `${shortMonth(start)} – ${shortMonth(end)}` : null,
    startMonth: toMonth(start),
    endMonth: toMonth(end),
  }
}

export function paidRevenue(
  invoices: RevenueInvoice[],
  { startMonth, endMonth }: ReturnType<typeof revenuePeriod>,
) {
  return invoices.reduce((total, invoice) => {
    const month = invoice.period_end.slice(0, 7)
    const counts = invoice.status === 'paid' && month >= startMonth && month <= endMonth
    return counts ? total + Number(invoice.subtotal) : total
  }, 0)
}
