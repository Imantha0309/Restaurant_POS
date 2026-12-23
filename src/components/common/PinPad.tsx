import { useEffect, useRef } from 'react'

import './PinPad.css'

interface PinPadProps {
  value: string
  onChange: (next: string) => void
  onSubmit?: () => void
  minLength?: number
  maxLength?: number
  disabled?: boolean
  label?: string
  autoFocus?: boolean
}

const KEYS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', 'back', '0', 'submit'] as const

/**
 * POS-style numeric keypad for PIN entry. Works with mouse, touch and a
 * keyboard (digits, Backspace, Escape to clear, Enter to submit).
 */
export function PinPad({
  value,
  onChange,
  onSubmit,
  minLength = 4,
  maxLength = 6,
  disabled = false,
  label = 'PIN',
  autoFocus = false,
}: PinPadProps) {
  const displayRef = useRef<HTMLDivElement>(null)
  const canSubmit = !disabled && onSubmit !== undefined && value.length >= minLength

  useEffect(() => {
    if (autoFocus) displayRef.current?.focus()
  }, [autoFocus])

  useEffect(() => {
    if (disabled) return
    const onKeyDown = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return
      if (/^\d$/.test(event.key)) {
        event.preventDefault()
        if (value.length < maxLength) onChange(value + event.key)
        return
      }
      if (event.key === 'Backspace') {
        event.preventDefault()
        onChange(value.slice(0, -1))
        return
      }
      if (event.key === 'Escape') {
        event.preventDefault()
        onChange('')
        return
      }
      if (event.key === 'Enter' && onSubmit && value.length >= minLength) {
        event.preventDefault()
        onSubmit()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [disabled, value, onChange, onSubmit, minLength, maxLength])

  const press = (key: string) => {
    if (disabled) return
    if (key === 'back') {
      onChange(value.slice(0, -1))
      return
    }
    if (key === 'submit') {
      if (canSubmit) onSubmit?.()
      return
    }
    if (value.length >= maxLength) return
    onChange(value + key)
  }

  return (
    <div className="pin-pad">
      <div className="pin-pad-display-row">
        <div
          ref={displayRef}
          className="pin-pad-display"
          role="status"
          aria-live="polite"
          aria-label={label}
          tabIndex={0}
        >
          {value.length > 0 ? '•'.repeat(value.length) : `Enter ${label}`}
        </div>
        <button
          type="button"
          className="pin-pad-clear"
          disabled={disabled || value.length === 0}
          onClick={() => onChange('')}
        >
          Clear
        </button>
      </div>
      <div className="pin-pad-keys">
        {KEYS.map((key) => (
          <button
            key={key}
            type="button"
            className={
              key === 'submit' ? 'pin-pad-submit' : key === 'back' ? 'pin-pad-back' : undefined
            }
            disabled={
              disabled ||
              (key === 'back' && value.length === 0) ||
              (key === 'submit' && !canSubmit)
            }
            onClick={() => press(key)}
          >
            {key === 'back' ? '⌫' : key === 'submit' ? '✓' : key}
          </button>
        ))}
      </div>
    </div>
  )
}
