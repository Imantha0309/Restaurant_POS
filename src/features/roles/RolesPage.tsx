import { useEffect, useMemo, useState } from 'react'

import { getElectronApi, unwrap, usingBrowserMock } from '../../services/ipc'
import type { PermissionCatalogGroup, RoleDetail } from '../../types/electron-api'
import '../rbac/rbac.css'

interface RolesPageProps {
  token: string | null
  permissions: string[]
}

interface Draft {
  id: number | null
  name: string
  description: string
  permissionKeys: Set<string>
  isActive: boolean
}

const EMPTY_DRAFT: Draft = {
  id: null,
  name: '',
  description: '',
  permissionKeys: new Set(),
  isActive: true,
}

export function RolesPage({ token, permissions }: RolesPageProps) {
  const mock = usingBrowserMock()
  const canManage = mock || permissions.includes('roles.manage')
  const [roles, setRoles] = useState<RoleDetail[]>([])
  const [catalog, setCatalog] = useState<PermissionCatalogGroup[]>([])
  const [draft, setDraft] = useState<Draft | null>(null)
  const [search, setSearch] = useState('')
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set())
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [reloadKey, setReloadKey] = useState(0)

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const api = getElectronApi()
        const [roleList, groups] = await Promise.all([
          api.rbac.listRolesDetailed(token ?? ''),
          api.rbac.permissionCatalog(token ?? ''),
        ])
        if (!active) return
        setRoles(unwrap(roleList))
        setCatalog(unwrap(groups))
        setError(null)
      } catch (cause) {
        if (!active) return
        setError(cause instanceof Error ? cause.message : 'Unable to load roles.')
      }
    })()
    return () => {
      active = false
    }
  }, [token, reloadKey])

  const allPermissions = useMemo(
    () => catalog.flatMap((group) => group.permissions.map((permission) => permission.key)),
    [catalog],
  )

  const filteredCatalog = useMemo(() => {
    const term = search.trim().toLowerCase()
    if (!term) return catalog
    return catalog
      .map((group) => ({
        ...group,
        permissions: group.permissions.filter(
          (permission) =>
            permission.key.toLowerCase().includes(term) ||
            permission.description.toLowerCase().includes(term) ||
            group.label.toLowerCase().includes(term),
        ),
      }))
      .filter((group) => group.permissions.length > 0)
  }, [catalog, search])

  const startCreate = () => {
    setDraft({ ...EMPTY_DRAFT, permissionKeys: new Set() })
    setNotice(null)
    setError(null)
  }

  const startEdit = (role: RoleDetail) => {
    setDraft({
      id: role.id,
      name: role.name,
      description: role.description ?? '',
      permissionKeys: new Set(role.permissionKeys),
      isActive: role.isActive,
    })
    setNotice(null)
    setError(null)
  }

  const setPermission = (key: string, checked: boolean) => {
    setDraft((current) => {
      if (!current) return current
      const next = new Set(current.permissionKeys)
      if (checked) next.add(key)
      else next.delete(key)
      return { ...current, permissionKeys: next }
    })
  }

  const toggleGroup = (group: PermissionCatalogGroup, checked: boolean) => {
    setDraft((current) => {
      if (!current) return current
      const next = new Set(current.permissionKeys)
      for (const permission of group.permissions) {
        if (checked) next.add(permission.key)
        else next.delete(permission.key)
      }
      return { ...current, permissionKeys: next }
    })
  }

  const toggleCollapse = (key: string) => {
    setCollapsed((current) => {
      const next = new Set(current)
      if (next.has(key)) next.delete(key)
      else next.add(key)
      return next
    })
  }

  const save = async () => {
    if (!draft || !canManage) return
    if (draft.name.trim().length === 0) {
      setError('Role name is required.')
      return
    }
    if (draft.id !== null) {
      const before = roles.find((role) => role.id === draft.id)
      const removed = (before?.permissionKeys ?? []).filter(
        (key) => !draft.permissionKeys.has(key),
      )
      if (
        removed.length > 0 &&
        !window.confirm(
          `Remove ${removed.length} permission(s) from this role? Employees with this role lose that access.`,
        )
      ) {
        return
      }
    }
    setBusy(true)
    setError(null)
    setNotice(null)
    try {
      const api = getElectronApi()
      const permissionKeys = [...draft.permissionKeys].sort()
      if (draft.id === null) {
        unwrap(
          await api.rbac.createRole(token ?? '', {
            name: draft.name.trim(),
            description: draft.description.trim() || undefined,
            permissionKeys,
            isActive: draft.isActive,
          }),
        )
        setNotice('Role created.')
      } else {
        unwrap(
          await api.rbac.updateRole(token ?? '', draft.id, {
            name: draft.name.trim(),
            description: draft.description.trim(),
            permissionKeys,
            isActive: draft.isActive,
          }),
        )
        setNotice('Role saved.')
      }
      setDraft(null)
      setReloadKey((key) => key + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to save the role.')
    } finally {
      setBusy(false)
    }
  }

  const duplicate = async (role: RoleDetail) => {
    if (!canManage) return
    setBusy(true)
    setError(null)
    try {
      unwrap(await getElectronApi().rbac.duplicateRole(token ?? '', role.id))
      setNotice(`Duplicated ${role.name}.`)
      setReloadKey((key) => key + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to duplicate the role.')
    } finally {
      setBusy(false)
    }
  }

  const remove = async (role: RoleDetail) => {
    if (!canManage) return
    if (!window.confirm(`Delete the role "${role.name}"? This cannot be undone.`)) return
    setBusy(true)
    setError(null)
    try {
      unwrap(await getElectronApi().rbac.deleteRole(token ?? '', role.id))
      setNotice(`Deleted ${role.name}.`)
      setReloadKey((key) => key + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to delete the role.')
    } finally {
      setBusy(false)
    }
  }

  const toggleActive = async (role: RoleDetail) => {
    if (!canManage) return
    setBusy(true)
    setError(null)
    try {
      unwrap(await getElectronApi().rbac.setRoleActive(token ?? '', role.id, !role.isActive))
      setNotice(`${role.name} ${role.isActive ? 'deactivated' : 'activated'}.`)
      setReloadKey((key) => key + 1)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to update the role.')
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="rbac-page">
      <header className="rbac-header">
        <div>
          <h1>Roles &amp; Permissions</h1>
          <p>Create custom roles and choose exactly what each role can do.</p>
        </div>
        {canManage ? (
          <button type="button" className="rbac-btn rbac-btn-primary" onClick={startCreate}>
            New role
          </button>
        ) : null}
      </header>

      {error ? <div className="rbac-banner rbac-banner-error" role="alert">{error}</div> : null}
      {notice ? <div className="rbac-banner rbac-banner-success" role="status">{notice}</div> : null}

      <div className="rbac-layout">
        <section className="rbac-card rbac-role-list">
          <h2>Roles</h2>
          {roles.map((role) => (
            <div key={role.id} className={`rbac-role-row${draft?.id === role.id ? ' is-selected' : ''}`}>
              <div className="rbac-role-info">
                <strong>{role.name}</strong>
                <span>
                  {role.isSystem ? 'Built-in' : 'Custom'} · {role.permissionKeys.length} permissions ·{' '}
                  {role.userCount} user(s){role.isActive ? '' : ' · Inactive'}
                </span>
              </div>
              <div className="rbac-role-actions">
                {canManage && !role.isSystem ? (
                  <>
                    <button type="button" className="rbac-btn" onClick={() => startEdit(role)}>
                      Edit
                    </button>
                    <button type="button" className="rbac-btn" disabled={busy} onClick={() => void duplicate(role)}>
                      Duplicate
                    </button>
                    <button type="button" className="rbac-btn" disabled={busy} onClick={() => void toggleActive(role)}>
                      {role.isActive ? 'Deactivate' : 'Activate'}
                    </button>
                    <button type="button" className="rbac-btn rbac-btn-danger" disabled={busy} onClick={() => void remove(role)}>
                      Delete
                    </button>
                  </>
                ) : (
                  <button type="button" className="rbac-btn" onClick={() => startEdit(role)}>
                    View
                  </button>
                )}
                {canManage && role.isSystem ? (
                  <button type="button" className="rbac-btn" disabled={busy} onClick={() => void duplicate(role)}>
                    Duplicate
                  </button>
                ) : null}
              </div>
            </div>
          ))}
        </section>

        {draft ? (
          <section className="rbac-card rbac-editor">
            <div className="rbac-editor-head">
              <h2>{draft.id === null ? 'New role' : `Edit ${draft.name}`}</h2>
              <button type="button" className="rbac-btn" onClick={() => setDraft(null)}>
                Cancel
              </button>
            </div>
            <div className="rbac-form-row">
              <label>
                <span>Name</span>
                <input
                  type="text"
                  value={draft.name}
                  disabled={!canManage || (draft.id !== null && (roles.find((r) => r.id === draft.id)?.isSystem ?? false))}
                  onChange={(event) => setDraft({ ...draft, name: event.target.value })}
                />
              </label>
              <label>
                <span>Description</span>
                <input
                  type="text"
                  value={draft.description}
                  disabled={!canManage || (draft.id !== null && (roles.find((r) => r.id === draft.id)?.isSystem ?? false))}
                  onChange={(event) => setDraft({ ...draft, description: event.target.value })}
                />
              </label>
            </div>

            <div className="rbac-toolbar">
              <input
                type="search"
                placeholder="Search permissions"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
              />
              <span className="rbac-count">{draft.permissionKeys.size} enabled</span>
              {canManage && draft.id === null ? (
                <>
                  <button type="button" className="rbac-btn" onClick={() => setDraft({ ...draft, permissionKeys: new Set(allPermissions) })}>
                    Select all
                  </button>
                  <button type="button" className="rbac-btn" onClick={() => setDraft({ ...draft, permissionKeys: new Set() })}>
                    Clear all
                  </button>
                </>
              ) : null}
            </div>

            <div className="rbac-groups">
              {filteredCatalog.map((group) => {
                const keys = group.permissions.map((permission) => permission.key)
                const enabledCount = keys.filter((key) => draft.permissionKeys.has(key)).length
                const allChecked = enabledCount === keys.length
                const isCollapsed = collapsed.has(group.key)
                return (
                  <div key={group.key} className="rbac-group">
                    <div className="rbac-group-head">
                      <button type="button" className="rbac-btn rbac-collapse" onClick={() => toggleCollapse(group.key)}>
                        {isCollapsed ? '▸' : '▾'}
                      </button>
                      <label className="rbac-check">
                        <input
                          type="checkbox"
                          checked={allChecked}
                          disabled={!canManage}
                          onChange={(event) => toggleGroup(group, event.target.checked)}
                        />
                        <strong>{group.label}</strong>
                      </label>
                      <span className="rbac-group-count">{enabledCount}/{keys.length}</span>
                    </div>
                    {!isCollapsed ? (
                      <div className="rbac-group-body">
                        {group.permissions.map((permission) => (
                          <label key={permission.key} className="rbac-check rbac-permission">
                            <input
                              type="checkbox"
                              checked={draft.permissionKeys.has(permission.key)}
                              disabled={!canManage}
                              onChange={(event) => setPermission(permission.key, event.target.checked)}
                            />
                            <span>{permission.description}</span>
                            <code>{permission.key}</code>
                          </label>
                        ))}
                      </div>
                    ) : null}
                  </div>
                )
              })}
            </div>

            {canManage ? (
              <div className="rbac-form-actions">
                <button type="button" className="rbac-btn" onClick={() => setDraft(null)} disabled={busy}>
                  Cancel
                </button>
                <button type="button" className="rbac-btn rbac-btn-primary" onClick={() => void save()} disabled={busy}>
                  {busy ? 'Saving...' : 'Save role'}
                </button>
              </div>
            ) : null}
          </section>
        ) : (
          <section className="rbac-card rbac-empty">
            <p>Select a role to view its permissions, or create a new custom role.</p>
          </section>
        )}
      </div>
    </div>
  )
}
