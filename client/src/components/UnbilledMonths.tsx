import { useState } from 'react'
import styled from 'styled-components'

// Hooks
import { useUnbilledMonths } from '../hooks/useBillingData'

// Components
import { Button } from './Button'
import { Input } from './FormFields'
import { Text } from './ui'

// Utils
import { errorMessage, formatContractMonth } from '../lib/contracts'

export const UnbilledMonths = ({ clientId }: { clientId: string }) => {
  const { months, add, remove } = useUnbilledMonths(clientId)
  const [month, setMonth] = useState('')
  const [error, setError] = useState<string | null>(null)

  const run = async (action: () => Promise<unknown>) => {
    setError(null)
    try {
      await action()
      setMonth('')
    } catch (cause) {
      setError(errorMessage(cause, 'Could not update the month.'))
    }
  }

  return (
    <Wrap>
      <Row>
        <Input
          label="Month not billed"
          type="month"
          value={month}
          onChange={(event) => setMonth(event.target.value)}
        />
        <Button
          size="sm"
          variant="secondary"
          disabled={!/^\d{4}-\d{2}$/.test(month) || add.isPending}
          onClick={() => run(() => add.mutateAsync(`${month}-01`))}
        >
          Mark not billed
        </Button>
      </Row>
      {error && (
        <Text role="alert" $size="xs">
          {error}
        </Text>
      )}
      {months.map((item) => (
        <Row key={item.id}>
          <Text $size="xs" $color="muted">
            {formatContractMonth(item.month)} · not billed
          </Text>
          <Button variant="ghost" size="sm" onClick={() => run(() => remove.mutateAsync(item.id))}>
            Undo
          </Button>
        </Row>
      ))}
    </Wrap>
  )
}

// Style Overrides
const Wrap = styled.div`
  display: flex;
  flex-direction: column;
  gap: 0.5rem;
  margin-top: 0.75rem;
`

const Row = styled.div`
  display: flex;
  align-items: flex-end;
  gap: 0.75rem;
`
