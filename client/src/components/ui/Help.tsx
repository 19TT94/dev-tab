import { useId, useState } from 'react'
import styled from 'styled-components'

interface HelpProps {
  /** Accessible name of the question-mark button, e.g. "About retainers". */
  label: string
  children: React.ReactNode
}

export const Help = ({ label, children }: HelpProps) => {
  const id = useId()
  const [open, setOpen] = useState(false)

  return (
    <Wrapper onMouseEnter={() => setOpen(true)} onMouseLeave={() => setOpen(false)}>
      <Trigger
        type="button"
        aria-label={label}
        aria-describedby={open ? id : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen(true)}
        onKeyDown={(event) => {
          if (event.key !== 'Escape' || !open) return
          event.nativeEvent.stopImmediatePropagation()
          setOpen(false)
        }}
      >
        ?
      </Trigger>
      {open && (
        <Bubble id={id} role="tooltip">
          {children}
        </Bubble>
      )}
    </Wrapper>
  )
}

// Style Overrides
const Wrapper = styled.span`
  position: relative;
  display: inline-flex;
`

const Trigger = styled.button`
  width: 1.1rem;
  height: 1.1rem;
  padding: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  border-radius: 50%;
  border: 1px solid ${({ theme }) => theme.colors.border};
  background: none;
  cursor: help;
  font-size: ${({ theme }) => theme.fontSizes.xs};
  color: ${({ theme }) => theme.colors.muted};
`

const Bubble = styled.span`
  position: absolute;
  bottom: calc(100% + 0.25rem);
  left: 0;
  z-index: 10;
  width: 16rem;
  padding: 0.5rem 0.75rem;
  border-radius: ${({ theme }) => theme.radii.lg};
  border: 1px solid ${({ theme }) => theme.colors.border};
  background: #fff;
  font-size: ${({ theme }) => theme.fontSizes.xs};
  color: ${({ theme }) => theme.colors.secondary};
`
