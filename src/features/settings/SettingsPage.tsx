import { useEffect, useMemo, useState } from 'react'

import { AppIcon } from '../../components/common/AppIcon'
import { getElectronApi, unwrap, usingBrowserMock } from '../../services/ipc'
import type { AuthIdentity } from '../../types/electron-api'
import { AdminAudit } from './AdminAudit'
import { AdminBackups } from './AdminBackups'
import { AdminDevices } from './AdminDevices'
import { AdminFeatures } from './AdminFeatures'
import { AdminPinAccount } from './AdminPinAccount'
import { AdminUsers } from './AdminUsers'
import { SettingsField } from './SettingsField'
import { SECTIONS, validateSetting, type SettingsMap } from './settings-fields'
import { SyncConnect } from './SyncConnect'
import { usePolicies } from '../../hooks/usePolicies'
import './settings.css'

interface SettingsPageProps {
  token: string | null
  identity: AuthIdentity | null
  onSaved: (settings: Record<string, unknown>) => void
  onRequestSignIn?: () => void
}

/** Permissions granted by the browser mock so the demo can exercise every section. */
const MOCK_PERMISSIONS = [
  'settings.view',
  'settings.manage',
  'users.view',
  'users.manage',
  'roles.manage',
  'features.manage',
  'devices.manage',
  'backup.create',
  'backup.restore',
  'audit.view',
]

export function SettingsPage({ token, identity, onSaved, onRequestSignIn }: SettingsPageProps) {
  const mock = usingBrowserMock()
  const canLoad = token !== null || mock
  const permissions = identity?.permissions ?? (mock ? MOCK_PERMISSIONS : [])
  const canManage = permissions.includes('settings.manage')
  const { policies } = usePolicies(token)
  const ratesLocked = policies.find((policy) => policy.key === 'billing.overrideRates')?.enabled === false

  const [settings, setSettings] = useState<SettingsMap>({})
  const [draft, setDraft] = useState<SettingsMap>({})
  const [loadedToken, setLoadedToken] = useState<string | null | undefined>(undefined)
  const loading = canLoad && loadedToken !== token
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)

  useEffect(() => {
    let active = true
    if (!canLoad) {
      // Signed out of the desktop app: show the empty page until sign-in.
      void Promise.resolve().then(() => {
        if (!active) return
        setSettings({})
        setDraft({})
        setLoadedToken(token)
      })
      return () => {
        active = false
      }
    }

    void (async () => {
      try {
        const data = unwrap(await getElectronApi().settings.get(token ?? ''))
        if (!active) return
        setSettings(data)
        setDraft(data)
        setError(null)
      } catch (cause) {
        if (!active) return
        setError(cause instanceof Error ? cause.message : 'Unable to load settings.')
      } finally {
        if (active) setLoadedToken(token)
      }
    })()

    return () => {
      active = false
    }
  }, [token, canLoad])

  const dirtyKeys = useMemo(
    () => Object.keys(draft).filter((key) => draft[key] !== settings[key]),
    [draft, settings],
  )
  const fieldErrors = useMemo(() => {
    const errors: Record<string, string> = {}
    for (const key of dirtyKeys) {
      const message = validateSetting(key, draft[key])
      if (message) errors[key] = message
    }
    return errors
  }, [dirtyKeys, draft])

  const isDirty = dirtyKeys.length > 0
  const hasErrors = Object.keys(fieldErrors).length > 0

  const updateField = (key: string, value: unknown) => {
    setDraft((prev) => ({ ...prev, [key]: value }))
    setNotice(null)
  }

  const handleSave = async () => {
    if (!isDirty) return
    if (hasErrors) {
      setError('Fix the highlighted fields before saving.')
      return
    }
    setSaving(true)
    setError(null)
    setNotice(null)
    try {
      const changes: SettingsMap = {}
      for (const key of dirtyKeys) {
        const value = draft[key]
        changes[key] = typeof value === 'string' ? value.trim() : value
      }
      const updated = unwrap(await getElectronApi().settings.update(token ?? '', changes))
      setSettings(updated)
      setDraft(updated)
      onSaved(updated)
      setNotice('Settings saved.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save settings.')
    } finally {
      setSaving(false)
    }
  }

  const handleReset = () => {
    setDraft(settings)
    setNotice(null)
    setError(null)
  }

  return (
    <div className="settings-page">
      <header className="settings-header">
        <div>
          <h1>Settings</h1>
          <p>
            Restaurant, billing, devices and administration.
            {canLoad && !canManage ? ' You have view-only access.' : ''}
          </p>
        </div>
        <div className="settings-header-actions">
          {!canLoad && onRequestSignIn ? (
            <button type="button" className="settings-btn settings-btn-primary" onClick={onRequestSignIn}>
              <AppIcon name="signIn" size={15} />
              Sign in to manage
            </button>
          ) : null}
          {isDirty ? (
            <button type="button" className="settings-btn settings-btn-ghost" onClick={handleReset} disabled={saving}>
              Discard
            </button>
          ) : null}
          <button
            type="button"
            className="settings-btn settings-btn-primary"
            onClick={() => void handleSave()}
            disabled={!canManage || !isDirty || saving || hasErrors}
          >
            <AppIcon name={saving ? 'refresh' : 'save'} size={15} />
            {saving ? 'Saving...' : 'Save changes'}
          </button>
        </div>
      </header>

      {error ? <div className="settings-banner settings-banner-error" role="alert">{error}</div> : null}
      {notice ? <div className="settings-banner settings-banner-success" role="status">{notice}</div> : null}

      {!canLoad ? (
        <div className="settings-preview" role="status">
          <div className="settings-preview-icon">
            <AppIcon name="info" size={18} />
          </div>
          <div className="settings-preview-body">
            <h2>Sign in to view and edit settings</h2>
            <p>
              Settings are stored in this branch&apos;s local database. Sign in as the owner to load real values and make
              changes. The form is hidden until then so it never shows placeholder values.
            </p>
            {onRequestSignIn ? (
              <button type="button" className="settings-btn settings-btn-primary" onClick={onRequestSignIn}>
                <AppIcon name="signIn" size={15} />
                Sign in
              </button>
            ) : null}
          </div>
        </div>
      ) : loading ? (
        <div className="settings-loading">Loading settings...</div>
      ) : (
        <div className="settings-sections">
          {SECTIONS.map((section) => (
            <section className="settings-section" key={section.title}>
              <div className="settings-section-head">
                <h2>{section.title}</h2>
                <p>{section.description}</p>
              </div>
              <div className="settings-fields">
                {section.fields.map((field) => {
                  const lockedByHeadOffice = field.key.startsWith('billing.') && ratesLocked
                  return (
                    <SettingsField
                      key={field.key}
                      field={field}
                      value={draft[field.key]}
                      disabled={!canManage || saving || lockedByHeadOffice}
                      hint={lockedByHeadOffice ? 'Controlled by head office' : null}
                      error={fieldErrors[field.key]}
                      onChange={updateField}
                    />
                  )
                })}
              </div>
            </section>
          ))}

          {permissions.includes('settings.manage') ? <SyncConnect token={token ?? ''} /> : null}
          {permissions.includes('settings.manage') ? (
            <AdminPinAccount
              token={token ?? ''}
              value={
                typeof settings['security.pinLoginUserId'] === 'number'
                  ? settings['security.pinLoginUserId']
                  : 0
              }
              canManage={canManage}
              onSaved={onSaved}
            />
          ) : null}
          {permissions.includes('users.view') ? (
            <AdminUsers token={token ?? ''} canManage={permissions.includes('users.manage')} />
          ) : null}
          {permissions.includes('devices.manage') ? <AdminDevices token={token ?? ''} /> : null}
          {permissions.includes('features.manage') ? (
            <AdminFeatures token={token ?? ''} canManage={permissions.includes('features.manage')} />
          ) : null}
          {permissions.includes('backup.create') ? (
            <AdminBackups token={token ?? ''} canRestore={permissions.includes('backup.restore')} />
          ) : null}
          {permissions.includes('audit.view') ? <AdminAudit token={token ?? ''} /> : null}
        </div>
      )}
    </div>
  )
}
