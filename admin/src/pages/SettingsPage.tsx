import { useEffect, useState, type FormEvent } from 'react'
import { api } from '../api'

interface BillingSettings {
  'billing.taxEnabled': boolean
  'billing.taxRate': number
  'billing.serviceChargeEnabled': boolean
  'billing.serviceChargeRate': number
  'billing.cashRounding': 'none' | 'up' | 'down' | 'nearest'
}

const DEFAULTS: BillingSettings = {
  'billing.taxEnabled': true,
  'billing.taxRate': 8,
  'billing.serviceChargeEnabled': true,
  'billing.serviceChargeRate': 10,
  'billing.cashRounding': 'none',
}

export function SettingsPage() {
  const [settings, setSettings] = useState<BillingSettings>(DEFAULTS)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const result = await api<{ settings: Partial<BillingSettings> }>('/v1/admin/settings')
        if (active) {
          setSettings({ ...DEFAULTS, ...result.settings })
          setError(null)
        }
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : 'Unable to load settings')
      }
    })()
    return () => {
      active = false
    }
  }, [])

  const save = async (event: FormEvent) => {
    event.preventDefault()
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const result = await api<{ settings: Partial<BillingSettings> }>('/v1/admin/settings', {
        method: 'PUT',
        body: JSON.stringify({ settings }),
      })
      setSettings({ ...DEFAULTS, ...result.settings })
      setNotice('Tax, service charge and rounding saved. Branches receive it at their next sync.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save settings')
    } finally {
      setBusy(false)
    }
  }

  return (
    <section>
      <h2>Tax, service charge and rounding</h2>
      <p className="muted">
        These are the head office rates. A branch can only override them when its
        billing.overrideRates switch is on.
      </p>
      {error ? <div className="error">{error}</div> : null}
      {notice ? <div className="notice">{notice}</div> : null}
      <form className="card form-grid" onSubmit={(event) => void save(event)}>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={settings['billing.taxEnabled']}
            onChange={(event) =>
              setSettings((current) => ({ ...current, 'billing.taxEnabled': event.target.checked }))
            }
          />
          Government tax on
        </label>
        <label>
          Tax rate (%)
          <input
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={settings['billing.taxRate']}
            onChange={(event) =>
              setSettings((current) => ({
                ...current,
                'billing.taxRate': Number(event.target.value),
              }))
            }
          />
        </label>
        <label className="checkbox">
          <input
            type="checkbox"
            checked={settings['billing.serviceChargeEnabled']}
            onChange={(event) =>
              setSettings((current) => ({
                ...current,
                'billing.serviceChargeEnabled': event.target.checked,
              }))
            }
          />
          Service charge on
        </label>
        <label>
          Service charge rate (%)
          <input
            type="number"
            min="0"
            max="100"
            step="0.01"
            value={settings['billing.serviceChargeRate']}
            onChange={(event) =>
              setSettings((current) => ({
                ...current,
                'billing.serviceChargeRate': Number(event.target.value),
              }))
            }
          />
        </label>
        <label>
          Cash rounding
          <select
            value={settings['billing.cashRounding']}
            onChange={(event) =>
              setSettings((current) => ({
                ...current,
                'billing.cashRounding': event.target.value as BillingSettings['billing.cashRounding'],
              }))
            }
          >
            <option value="none">No rounding</option>
            <option value="up">Round up</option>
            <option value="down">Round down</option>
            <option value="nearest">Nearest</option>
          </select>
        </label>
        <button type="submit" disabled={busy}>
          {busy ? 'Saving...' : 'Save settings'}
        </button>
      </form>
    </section>
  )
}
