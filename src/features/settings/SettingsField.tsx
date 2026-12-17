import { asBool, asNumber, asString, type FieldDef } from './settings-fields'

interface SettingsFieldProps {
  field: FieldDef
  value: unknown
  disabled: boolean
  error?: string | null
  hint?: string | null
  onChange: (key: string, value: unknown) => void
}

export function SettingsField({ field, value, disabled, error, hint, onChange }: SettingsFieldProps) {
  const errorNode = error ? (
    <span className="settings-field-error" role="alert">
      {error}
    </span>
  ) : null

  if (field.type === 'boolean') {
    return (
      <label className="settings-toggle">
        <div className="settings-field-meta">
          <span className="settings-field-label">{field.label}</span>
          {field.description ? <span className="settings-field-desc">{field.description}</span> : null}
          {hint ? <span className="settings-field-desc">{hint}</span> : null}
        </div>
        <input
          type="checkbox"
          checked={asBool(value)}
          disabled={disabled}
          onChange={(e) => onChange(field.key, e.target.checked)}
        />
      </label>
    )
  }

  if (field.type === 'fixed') {
    const display = typeof value === 'string' && value.trim().length > 0 ? value : (field.fixedValue ?? '')
    return (
      <label className="settings-field">
        <span className="settings-field-label">{field.label}</span>
        {field.description ? <span className="settings-field-desc">{field.description}</span> : null}
        {hint ? <span className="settings-field-desc">{hint}</span> : null}
        <input type="text" value={display} readOnly />
      </label>
    )
  }

  const className = error ? 'settings-field settings-field-invalid' : 'settings-field'

  if (field.type === 'select') {
    return (
      <label className={className}>
        <span className="settings-field-label">{field.label}</span>
        {field.description ? <span className="settings-field-desc">{field.description}</span> : null}
        {hint ? <span className="settings-field-desc">{hint}</span> : null}
        <select
          value={asString(value)}
          disabled={disabled}
          onChange={(e) => onChange(field.key, e.target.value)}
        >
          {(field.options ?? []).map((option) => (
            <option key={option.value} value={option.value}>
              {option.label}
            </option>
          ))}
        </select>
        {errorNode}
      </label>
    )
  }

  if (field.type === 'number') {
    return (
      <label className={className}>
        <span className="settings-field-label">{field.label}</span>
        {field.description ? <span className="settings-field-desc">{field.description}</span> : null}
        {hint ? <span className="settings-field-desc">{hint}</span> : null}
        <input
          type="number"
          value={asNumber(value)}
          min={field.min}
          max={field.max}
          step={field.step ?? 1}
          disabled={disabled}
          onChange={(e) => onChange(field.key, e.target.value === '' ? 0 : Number(e.target.value))}
        />
        {errorNode}
      </label>
    )
  }

  return (
    <label className={className}>
      <span className="settings-field-label">{field.label}</span>
      {field.description ? <span className="settings-field-desc">{field.description}</span> : null}
      {hint ? <span className="settings-field-desc">{hint}</span> : null}
      <input
        type="text"
        value={asString(value)}
        disabled={disabled}
        onChange={(e) => onChange(field.key, e.target.value)}
      />
      {errorNode}
    </label>
  )
}
