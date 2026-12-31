// TODO: add ability to edit invoices
// TODO: add a link to report build a report for the invoice
// TODO: don't allow duplicate line items in invoices
import { useState } from 'react'
import styled from 'styled-components'

// Hooks
import {
  useInvoices,
  useInvoice,
  useInvoiceMutations,
} from '../hooks/useInvoices'

// Components
import { ModalAddInvoice } from '../components/ModalAddInvoice'
import { ModalInvoicePreview } from '../components/ModalInvoicePreview'
import { RevenueSummary, type RevenueSelection } from '../components/RevenueSummary'
import { Button } from '../components/Button'
import { downloadInvoicePdf } from '../components/InvoicePdf'
import {
  Badge,
  BaseTable,
  ButtonRow,
  Card,
  CardBody,
  LinkButton,
  List,
  ListButton,
  OverageBadge,
  PageContainer,
  PageHeader,
  PageStack,
  PageSubtitle,
  PageTitle,
  Panel,
  Text,
  type TableColumn,
} from '../components/ui'

// Utils
import {
  formatCurrency,
  formatDate,
} from '../lib/utils'
import { isFlatFeeLine, isOverageLineItem } from '../lib/billing'

// Types
import type { InvoiceWithDetails } from '../types/database'

type InvoiceLineItemRow = InvoiceWithDetails['invoice_line_items'][number]

const LINE_ITEM_COLUMNS: TableColumn<InvoiceLineItemRow>[] = [
  {
    key: 'description',
    header: 'Description',
    render: (item) => (
      <>
        {item.description}
        {isOverageLineItem(item) && (
          <>
            <br />
            <OverageBadge />
          </>
        )}
      </>
    ),
  },
  {
    key: 'hours',
    header: 'Hours',
    align: 'right',
    render: (item) => (isFlatFeeLine(item) ? '—' : Number(item.hours).toFixed(2)),
  },
  {
    key: 'rate',
    header: 'Rate',
    align: 'right',
    render: (item) => (isFlatFeeLine(item) ? '—' : formatCurrency(Number(item.rate))),
  },
  {
    key: 'amount',
    header: 'Amount',
    align: 'right',
    render: (item) => formatCurrency(Number(item.amount)),
  },
]

const STATUS_MESSAGES = {
  draft: 'Invoice reverted to draft',
  sent: 'Invoice marked as sent',
  paid: 'Invoice marked as paid',
} as const

const InvoiceDetail = ({ invoiceId, onBack }: { invoiceId: string; onBack: () => void }) => {
  const { data: invoice, isLoading } = useInvoice(invoiceId)
  const { updateStatus, remove } = useInvoiceMutations()
  const [previewOpen, setPreviewOpen] = useState(false)
  const [statusMessage, setStatusMessage] = useState<string | null>(null)

  if (isLoading || !invoice) {
    return <Text $color="muted">Loading invoice...</Text>
  }

  const invoiceDetails = invoice as InvoiceWithDetails

  const handleDownload = async () => {
    await downloadInvoicePdf(invoiceDetails)
  }

  const handleStatusChange = async (status: 'draft' | 'sent' | 'paid') => {
    await updateStatus.mutateAsync({ id: invoice.id, status })
    setStatusMessage(STATUS_MESSAGES[status])
  }

  const handleDelete = async () => {
    if (!confirm('Delete this invoice? Linked time entries will become uninvoiced.')) return
    await remove.mutateAsync(invoice.id)
    onBack()
  }

  return (
    <PageStack>
      <LinkButton onClick={onBack}>← Back to invoices</LinkButton>

      <Card>
        <CardBody>
          <DetailHeader>
            <div>
              <InvoiceNumber>{invoice.invoice_number}</InvoiceNumber>
              <InvoiceMeta>
                {invoice.clients.name} · {formatDate(invoice.period_start)} —{' '}
                {formatDate(invoice.period_end)}
              </InvoiceMeta>
            </div>
            <Badge $variant={invoice.status as 'draft' | 'sent' | 'paid'}>
              {invoice.status}
            </Badge>
          </DetailHeader>

          <LineItemsTable>
            <BaseTable
              columns={LINE_ITEM_COLUMNS}
              data={invoice.invoice_line_items}
              rowKey={(item) => item.id}
              emptyMessage="No line items."
            />
          </LineItemsTable>

          <div style={{ marginBottom: '1.5rem', textAlign: 'right' }}>
            <TotalLabel>Total: {formatCurrency(Number(invoice.subtotal))}</TotalLabel>
          </div>

          {invoice.notes && (
            <NotesPanel>
              <NotesTitle>Notes</NotesTitle>
              <Text>{invoice.notes}</Text>
            </NotesPanel>
          )}

          {statusMessage && (
            <Text role="status" $color="muted" style={{ marginBottom: '0.75rem', textAlign: 'right' }}>
              {statusMessage}
            </Text>
          )}

          <ButtonRow style={{ flexWrap: 'wrap' }}>
            <Button variant="secondary" onClick={() => setPreviewOpen(true)}>
              Preview PDF
            </Button>
            <Button onClick={handleDownload}>Download PDF</Button>
            {invoice.status === 'draft' && (
              <Button variant="secondary" onClick={() => handleStatusChange('sent')}>
                Mark as Sent
              </Button>
            )}
            {invoice.status === 'sent' && (
              <Button variant="secondary" onClick={() => handleStatusChange('paid')}>
                Mark as Paid
              </Button>
            )}
            {invoice.status !== 'draft' && invoice.status !== 'paid' && (
              <Button variant="ghost" onClick={() => handleStatusChange('draft')}>
                Revert to Draft
              </Button>
            )}
            <Button variant="danger" onClick={handleDelete}>
              Delete
            </Button>
          </ButtonRow>
        </CardBody>
      </Card>

      <ModalInvoicePreview
        open={previewOpen}
        invoice={invoiceDetails}
        onClose={() => setPreviewOpen(false)}
      />
    </PageStack>
  )
}

const InvoicesPage = () => {
  const { data, isLoading, isError } = useInvoices()
  const invoices = data ?? []
  const [modalOpen, setModalOpen] = useState(false)
  const [selectedId, setSelectedId] = useState<string | null>(null)
  // Held here so it survives opening an invoice and coming back.
  const [revenue, setRevenue] = useState<RevenueSelection>({ view: 'quarter', offset: 0 })

  if (selectedId) {
    return (
      <PageContainer $maxWidth="48rem">
        <InvoiceDetail invoiceId={selectedId} onBack={() => setSelectedId(null)} />
      </PageContainer>
    )
  }

  return (
    <PageContainer $maxWidth="48rem">
      <PageStack>
        <PageHeader>
          <div>
            <PageTitle>Invoices</PageTitle>
            <PageSubtitle>Create and manage client invoices</PageSubtitle>
          </div>
          <Button onClick={() => setModalOpen(true)}>New Invoice</Button>
        </PageHeader>

        <ModalAddInvoice open={modalOpen} onClose={() => setModalOpen(false)} />

        {isError && !data && <Text role="alert">Could not load invoices, so revenue is not shown.</Text>}
        {data && (
          <RevenueSummary invoices={data} selection={revenue} onSelectionChange={setRevenue} />
        )}

        <Card>
          {isLoading ? (
            <Text $color="muted" style={{ padding: '1.25rem' }}>Loading...</Text>
          ) : isError && !data ? null : invoices.length === 0 ? (
            <Text $color="muted" style={{ padding: '1.25rem' }}>No invoices yet.</Text>
          ) : (
            <List>
              {invoices.map((invoice) => (
                <li key={invoice.id}>
                  <ListButton onClick={() => setSelectedId(invoice.id)}>
                    <div>
                      <ListPrimary>{invoice.invoice_number}</ListPrimary>
                      <ListSecondary>
                        {invoice.clients.name} · {formatDate(invoice.period_start)} —{' '}
                        {formatDate(invoice.period_end)}
                      </ListSecondary>
                    </div>
                    <ListRight>
                      <Badge $variant={invoice.status as 'draft' | 'sent' | 'paid'} $size="sm">
                        {invoice.status}
                      </Badge>
                      <ListAmount>{formatCurrency(Number(invoice.subtotal))}</ListAmount>
                    </ListRight>
                  </ListButton>
                </li>
              ))}
            </List>
          )}
        </Card>
      </PageStack>
    </PageContainer>
  )
}

// Style Overrides
const DetailHeader = styled.div`
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  margin-bottom: 1.5rem;
`

const InvoiceNumber = styled.h3`
  margin: 0;
  font-size: ${({ theme }) => theme.fontSizes.xl};
  font-weight: ${({ theme }) => theme.fontWeights.semibold};
  color: ${({ theme }) => theme.colors.secondary};
`

const InvoiceMeta = styled.p`
  margin: 0;
  font-size: ${({ theme }) => theme.fontSizes.sm};
  color: ${({ theme }) => theme.colors.muted};
`

const LineItemsTable = styled.div`
  margin-bottom: 1.5rem;
`

const TotalLabel = styled.p`
  margin: 0;
  font-size: ${({ theme }) => theme.fontSizes.lg};
  font-weight: ${({ theme }) => theme.fontWeights.semibold};
  color: ${({ theme }) => theme.colors.secondary};
`

const NotesPanel = styled(Panel)`
  margin-bottom: 1.5rem;
`

const NotesTitle = styled.p`
  margin: 0 0 0.25rem;
  font-size: ${({ theme }) => theme.fontSizes.sm};
  font-weight: ${({ theme }) => theme.fontWeights.medium};
  color: ${({ theme }) => theme.colors.secondary};
`

const ListPrimary = styled.p`
  margin: 0;
  font-weight: ${({ theme }) => theme.fontWeights.medium};
  color: ${({ theme }) => theme.colors.secondary};
`

const ListSecondary = styled.p`
  margin: 0;
  font-size: ${({ theme }) => theme.fontSizes.sm};
  color: ${({ theme }) => theme.colors.muted};
`

const ListRight = styled.div`
  display: flex;
  align-items: center;
  gap: 1rem;
`

const ListAmount = styled.span`
  font-weight: ${({ theme }) => theme.fontWeights.medium};
  color: ${({ theme }) => theme.colors.secondary};
`

export default InvoicesPage
