import { useCallback, useEffect, useState } from 'react'

import { AppIcon } from '../../components/common/AppIcon'
import { getElectronApi, unwrap, usingBrowserMock } from '../../services/ipc'
import type {
  AvailabilityInput,
  AvailabilityRecord,
  AuthIdentity,
  BranchRecord,
  PositionInput,
  PositionRecord,
  StaffInput,
  StaffRecord,
} from '../../types/electron-api'
import './staff.css'

interface StaffPageProps {
  token: string | null
  identity: AuthIdentity | null
}

type TabKey = 'staff' | 'positions' | 'availability'

const DAY_LABELS = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday']

interface StaffDraft {
  name: string
  email: string
  phone: string
  positionId: number | null
  branch: string
  branchId: number | null
  active: boolean
}

const EMPTY_STAFF_DRAFT: StaffDraft = {
  name: '',
  email: '',
  phone: '',
  positionId: null,
  branch: '',
  branchId: null,
  active: true,
}

interface PositionDraft {
  name: string
  description: string
  sortOrder: number
}

const EMPTY_POSITION_DRAFT: PositionDraft = {
  name: '',
  description: '',
  sortOrder: 0,
}

interface AvailabilityDraft {
  staffId: number
  dayOfWeek: number
  startTime: string
  endTime: string
}

const EMPTY_AVAILABILITY_DRAFT: AvailabilityDraft = {
  staffId: 0,
  dayOfWeek: 0,
  startTime: '09:00',
  endTime: '17:00',
}

export function StaffPage({ token, identity }: StaffPageProps) {
  const [tab, setTab] = useState<TabKey>('staff')
  const [staff, setStaff] = useState<StaffRecord[]>([])
  const [positions, setPositions] = useState<PositionRecord[]>([])
  const [availability, setAvailability] = useState<AvailabilityRecord[]>([])
  const [branches, setBranches] = useState<BranchRecord[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [selectedStaff, setSelectedStaff] = useState<StaffRecord | null>(null)

  const isDemoMode = usingBrowserMock()
  const canManage = isDemoMode || (token !== null && (identity?.permissions.includes('staff.manage') ?? false))

  // Staff editor
  const [staffEditorOpen, setStaffEditorOpen] = useState(false)
  const [editingStaff, setEditingStaff] = useState<StaffRecord | null>(null)
  const [staffDraft, setStaffDraft] = useState<StaffDraft>(EMPTY_STAFF_DRAFT)
  const [staffFormError, setStaffFormError] = useState<string | null>(null)
  const [savingStaff, setSavingStaff] = useState(false)

  // Position editor
  const [positionEditorOpen, setPositionEditorOpen] = useState(false)
  const [editingPosition, setEditingPosition] = useState<PositionRecord | null>(null)
  const [positionDraft, setPositionDraft] = useState<PositionDraft>(EMPTY_POSITION_DRAFT)
  const [positionFormError, setPositionFormError] = useState<string | null>(null)
  const [savingPosition, setSavingPosition] = useState(false)

  // Availability editor
  const [availabilityEditorOpen, setAvailabilityEditorOpen] = useState(false)
  const [editingAvailability, setEditingAvailability] = useState<AvailabilityRecord | null>(null)
  const [availabilityDraft, setAvailabilityDraft] = useState<AvailabilityDraft>(EMPTY_AVAILABILITY_DRAFT)
  const [availabilityFormError, setAvailabilityFormError] = useState<string | null>(null)
  const [savingAvailability, setSavingAvailability] = useState(false)

  const fetchStaffData = useCallback(async (): Promise<{
    staff: StaffRecord[]
    positions: PositionRecord[]
    availability: AvailabilityRecord[]
    branches: BranchRecord[]
    error: string | null
  }> => {
    const api = getElectronApi()

    // Load each dropdown independently so one failure does not block the others.
    const [
      staffResult,
      positionsResult,
      availabilityResult,
      branchesResult,
    ] = await Promise.allSettled([
      token ? api.staff.list(token) : api.staff.preview(),
      token ? api.staff.positions.list(token) : api.staff.positions.preview(),
      token ? api.staff.availability.list(token) : api.staff.availability.preview(),
      token ? api.staff.branches() : api.staff.branches(),
    ])

    const errors: string[] = []

    const staff: StaffRecord[] = []
    if (staffResult.status === 'fulfilled' && staffResult.value.ok) {
      staffResult.value.data.forEach((s: StaffRecord) => staff.push(s))
    } else {
      errors.push('Unable to load staff members.')
    }

    const positions: PositionRecord[] = []
    if (positionsResult.status === 'fulfilled' && positionsResult.value.ok) {
      positionsResult.value.data.forEach((p: PositionRecord) => positions.push(p))
    } else {
      errors.push('Unable to load positions.')
    }

    const availability: AvailabilityRecord[] = []
    if (availabilityResult.status === 'fulfilled' && availabilityResult.value.ok) {
      availabilityResult.value.data.forEach((a: AvailabilityRecord) => availability.push(a))
    } else {
      errors.push('Unable to load availability shifts.')
    }

    const branches: BranchRecord[] = []
    if (branchesResult.status === 'fulfilled' && branchesResult.value.ok) {
      branchesResult.value.data.forEach((b: BranchRecord) => branches.push(b))
    } else {
      errors.push('Unable to load branches.')
    }

    return {
      staff,
      positions,
      availability,
      branches,
      error: errors.length > 0 ? errors.join(' ') : null,
    }
  }, [token])

  const load = useCallback(async () => {
    try {
      const data = await fetchStaffData()
      setStaff(data.staff)
      setPositions(data.positions)
      setAvailability(data.availability)
      setBranches(data.branches)
      setError(data.error)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to load staff data.')
    } finally {
      setLoading(false)
    }
  }, [fetchStaffData])

  useEffect(() => {
    let active = true
    void (async () => {
      try {
        const data = await fetchStaffData()
        if (!active) return
        setStaff(data.staff)
        setPositions(data.positions)
        setAvailability(data.availability)
        setBranches(data.branches)
        setError(data.error)
      } catch (cause) {
        if (!active) return
        setError(cause instanceof Error ? cause.message : 'Unable to load staff data.')
      } finally {
        if (active) setLoading(false)
      }
    })()
    return () => {
      active = false
    }
  }, [fetchStaffData])

  const openStaffCreate = () => {
    setEditingStaff(null)
    setStaffDraft(EMPTY_STAFF_DRAFT)
    setStaffFormError(null)
    setStaffEditorOpen(true)
  }

  const openStaffEdit = (item: StaffRecord) => {
    setEditingStaff(item)
    setStaffDraft({
      name: item.name,
      email: item.email ?? '',
      phone: item.phone,
      positionId: item.positionId,
      branch: item.branch,
      branchId: item.branchId,
      active: item.active,
    })
    setStaffFormError(null)
    setStaffEditorOpen(true)
  }

  const closeStaffEditor = () => {
    if (savingStaff) return
    setStaffEditorOpen(false)
    setEditingStaff(null)
    setStaffFormError(null)
  }

  const saveStaff = async () => {
    if (!canManage || (!isDemoMode && !token)) return
    if (!staffDraft.name.trim()) {
      setStaffFormError('Name is required.')
      return
    }
    const input: StaffInput = {
      name: staffDraft.name.trim(),
      email: staffDraft.email.trim() !== '' ? staffDraft.email.trim() : null,
      phone: staffDraft.phone.trim(),
      positionId: staffDraft.positionId,
      branch: staffDraft.branch.trim(),
      branchId: staffDraft.branchId,
      active: staffDraft.active,
    }
    setStaffFormError(null)
    setSavingStaff(true)
    try {
      const api = getElectronApi()
      const result = editingStaff
        ? await api.staff.update(token ?? '', editingStaff.id, input)
        : await api.staff.create(token ?? '', input)
      const updated = unwrap(result)
      setStaff((prev) => (editingStaff ? prev.map((s) => (s.id === updated.id ? updated : s)) : [...prev, updated]))
      setStaffEditorOpen(false)
      setEditingStaff(null)
      setNotice(editingStaff ? `"${updated.name}" updated.` : `"${updated.name}" added.`)
    } catch (cause) {
      setStaffFormError(cause instanceof Error ? cause.message : 'Unable to save staff.')
    } finally {
      setSavingStaff(false)
    }
  }

  const removeStaff = async (item: StaffRecord) => {
    if (!canManage || (!isDemoMode && !token)) return
    const confirmed = window.confirm(`Remove "${item.name}"? Availability shifts will also be removed.`)
    if (!confirmed) return
    try {
      const api = getElectronApi()
      unwrap(await api.staff.remove(token ?? '', item.id))
      setStaff((prev) => prev.filter((s) => s.id !== item.id))
      setAvailability((prev) => prev.filter((a) => a.staffId !== item.id))
      setNotice(`"${item.name}" removed.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to remove staff.')
    }
  }

  const openPositionCreate = () => {
    setEditingPosition(null)
    setPositionDraft(EMPTY_POSITION_DRAFT)
    setPositionFormError(null)
    setPositionEditorOpen(true)
  }

  const openPositionEdit = (item: PositionRecord) => {
    setEditingPosition(item)
    setPositionDraft({ name: item.name, description: item.description, sortOrder: item.sortOrder })
    setPositionFormError(null)
    setPositionEditorOpen(true)
  }

  const closePositionEditor = () => {
    if (savingPosition) return
    setPositionEditorOpen(false)
    setEditingPosition(null)
    setPositionFormError(null)
  }

  const savePosition = async () => {
    if (!canManage || (!isDemoMode && !token)) return
    if (!positionDraft.name.trim()) {
      setPositionFormError('Name is required.')
      return
    }
    const input: PositionInput = {
      name: positionDraft.name.trim(),
      description: positionDraft.description.trim(),
      sortOrder: positionDraft.sortOrder,
    }
    setPositionFormError(null)
    setSavingPosition(true)
    try {
      const api = getElectronApi()
      const result = editingPosition
        ? await api.staff.positions.update(token ?? '', editingPosition.id, input)
        : await api.staff.positions.create(token ?? '', input)
      const updated = unwrap(result)
      setPositions((prev) => (editingPosition ? prev.map((p) => (p.id === updated.id ? updated : p)) : [...prev, updated]))
      setPositionEditorOpen(false)
      setEditingPosition(null)
      setNotice(editingPosition ? `"${updated.name}" updated.` : `"${updated.name}" added.`)
    } catch (cause) {
      setPositionFormError(cause instanceof Error ? cause.message : 'Unable to save position.')
    } finally {
      setSavingPosition(false)
    }
  }

  const removePosition = async (item: PositionRecord) => {
    if (!canManage || (!isDemoMode && !token)) return
    const confirmed = window.confirm(`Remove position "${item.name}"? Staff members will lose the position link.`)
    if (!confirmed) return
    try {
      const api = getElectronApi()
      unwrap(await api.staff.positions.remove(token ?? '', item.id))
      setPositions((prev) => prev.filter((p) => p.id !== item.id))
      setStaff((prev) => prev.map((s) => (s.positionId === item.id ? { ...s, positionId: null } : s)))
      setNotice(`"${item.name}" removed.`)
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to remove position.')
    }
  }

  const openAvailabilityCreate = () => {
    setEditingAvailability(null)
    setAvailabilityDraft({ staffId: staff[0]?.id ?? 0, dayOfWeek: 0, startTime: '09:00', endTime: '17:00' })
    setAvailabilityFormError(null)
    setAvailabilityEditorOpen(true)
  }

  const openAvailabilityEdit = (item: AvailabilityRecord) => {
    setEditingAvailability(item)
    setAvailabilityDraft({
      staffId: item.staffId,
      dayOfWeek: item.dayOfWeek,
      startTime: item.startTime,
      endTime: item.endTime,
    })
    setAvailabilityFormError(null)
    setAvailabilityEditorOpen(true)
  }

  const closeAvailabilityEditor = () => {
    if (savingAvailability) return
    setAvailabilityEditorOpen(false)
    setEditingAvailability(null)
    setAvailabilityFormError(null)
  }

  const saveAvailability = async () => {
    if (!canManage || (!isDemoMode && !token)) return
    if (!Number.isInteger(availabilityDraft.staffId) || availabilityDraft.staffId <= 0) {
      setAvailabilityFormError('Select a staff member.')
      return
    }
    if (!/^\d{2}:\d{2}$/.test(availabilityDraft.startTime) || !/^\d{2}:\d{2}$/.test(availabilityDraft.endTime) || availabilityDraft.startTime >= availabilityDraft.endTime) {
      setAvailabilityFormError('Start time must be before end time (HH:MM).')
      return
    }
    const input: AvailabilityInput = {
      staffId: availabilityDraft.staffId,
      dayOfWeek: availabilityDraft.dayOfWeek,
      startTime: availabilityDraft.startTime,
      endTime: availabilityDraft.endTime,
    }
    setAvailabilityFormError(null)
    setSavingAvailability(true)
    try {
      const api = getElectronApi()
      const result = editingAvailability
        ? await api.staff.availability.update(token ?? '', editingAvailability.id, input)
        : await api.staff.availability.create(token ?? '', input)
      const updated = unwrap(result)
      setAvailability((prev) => (editingAvailability ? prev.map((a) => (a.id === updated.id ? updated : a)) : [...prev, updated]))
      setAvailabilityEditorOpen(false)
      setEditingAvailability(null)
      setNotice(editingAvailability ? 'Availability shift updated.' : 'Availability shift added.')
    } catch (cause) {
      setAvailabilityFormError(cause instanceof Error ? cause.message : 'Unable to save availability.')
    } finally {
      setSavingAvailability(false)
    }
  }

  const removeAvailability = async (item: AvailabilityRecord) => {
    if (!canManage || (!isDemoMode && !token)) return
    const confirmed = window.confirm('Remove this availability shift?')
    if (!confirmed) return
    try {
      const api = getElectronApi()
      unwrap(await api.staff.availability.remove(token ?? '', item.id))
      setAvailability((prev) => prev.filter((a) => a.id !== item.id))
      setNotice('Availability shift removed.')
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : 'Unable to remove availability.')
    }
  }

  const handleStaffSelect = (item: StaffRecord) => {
    setSelectedStaff(item)
  }

  const closeStaffProfile = () => {
    setSelectedStaff(null)
  }

  return (
    <div className="staff-page">
      <header className="staff-header staff-header-row">
        <div>
          <h1>Staff</h1>
          <p>Manage staff members, positions and weekly availability shifts.</p>
        </div>
        <div className="staff-header-actions">
          <button
            type="button"
            className="staff-action"
            onClick={() => {
              setLoading(true)
              setError(null)
              void load()
            }}
            disabled={loading}
          >
            <AppIcon name="refresh" size={14} />
            Refresh
          </button>
          {tab === 'staff' ? (
            <button type="button" className="staff-action primary" onClick={openStaffCreate} disabled={!canManage}>
              <AppIcon name="plus" size={14} />
              Add staff
            </button>
          ) : null}
          {tab === 'positions' ? (
            <button type="button" className="staff-action primary" onClick={openPositionCreate} disabled={!canManage}>
              <AppIcon name="plus" size={14} />
              Add position
            </button>
          ) : null}
          {tab === 'availability' ? (
            <button type="button" className="staff-action primary" onClick={openAvailabilityCreate} disabled={!canManage}>
              <AppIcon name="plus" size={14} />
              Add shift
            </button>
          ) : null}
        </div>
      </header>

      {error ? <div className="staff-banner is-error" role="alert">{error}</div> : null}
      {notice ? <div className="staff-banner is-success" role="status">{notice}</div> : null}

      <div className="staff-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'staff'}
          className={tab === 'staff' ? 'staff-tab is-active' : 'staff-tab'}
          onClick={() => setTab('staff')}
        >
          Staff
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'positions'}
          className={tab === 'positions' ? 'staff-tab is-active' : 'staff-tab'}
          onClick={() => setTab('positions')}
        >
          Positions
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={tab === 'availability'}
          className={tab === 'availability' ? 'staff-tab is-active' : 'staff-tab'}
          onClick={() => setTab('availability')}
        >
          Availability
        </button>
      </div>

      <div className="staff-table-wrap">
        <table className="staff-table">
          <thead>
            {tab === 'staff' ? (
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Phone</th>
                <th>Position</th>
                <th>Branch</th>
                <th>Active</th>
                <th>Actions</th>
              </tr>
            ) : tab === 'positions' ? (
              <tr>
                <th>Name</th>
                <th>Description</th>
                <th>Sort order</th>
                <th>Actions</th>
              </tr>
            ) : (
              <tr>
                <th>Staff</th>
                <th>Day</th>
                <th>Shift</th>
                <th>Actions</th>
              </tr>
            )}
          </thead>
          <tbody>
            {loading ? (
              <tr><td colSpan={tab === 'staff' ? 7 : tab === 'positions' ? 4 : 4} className="staff-empty">Loading staff data...</td></tr>
            ) : tab === 'staff' ? (
              staff.length === 0 ? (
                <tr><td colSpan={7} className="staff-empty">No staff members yet.</td></tr>
              ) : staff.map((item) => (
                <tr key={item.id} onClick={() => handleStaffSelect(item)} style={{ cursor: 'pointer' }}>
                  <td>{item.name}</td>
                  <td>{item.email ?? '—'}</td>
                  <td>{item.phone || '—'}</td>
                  <td>{item.positionId != null ? (positions.find((p) => p.id === item.positionId)?.name ?? '—') : '—'}</td>
                  <td>{item.branch || '—'}</td>
                  <td>{item.active ? 'Yes' : 'No'}</td>
                  <td>
                    <div className="staff-row-actions">
                      <button type="button" className="staff-action" onClick={() => openStaffEdit(item)} disabled={!canManage}>Edit</button>
                      <button type="button" className="staff-action danger" onClick={() => void removeStaff(item)} disabled={!canManage}>Remove</button>
                    </div>
                  </td>
                </tr>
              ))
            ) : tab === 'positions' ? (
              positions.length === 0 ? (
                <tr><td colSpan={4} className="staff-empty">No positions yet.</td></tr>
              ) : positions.map((item) => (
                <tr key={item.id}>
                  <td>{item.name}</td>
                  <td>{item.description || '—'}</td>
                  <td>{item.sortOrder}</td>
                  <td>
                    <div className="staff-row-actions">
                      <button type="button" className="staff-action" onClick={() => openPositionEdit(item)} disabled={!canManage}>Edit</button>
                      <button type="button" className="staff-action danger" onClick={() => void removePosition(item)} disabled={!canManage}>Remove</button>
                    </div>
                  </td>
                </tr>
              ))
            ) : availability.length === 0 ? (
              <tr><td colSpan={4} className="staff-empty">No availability shifts yet.</td></tr>
            ) : availability.map((item) => (
              <tr key={item.id}>
                <td>{item.staffName ?? `Staff #${item.staffId}`}</td>
                <td>{DAY_LABELS[item.dayOfWeek] ?? item.dayOfWeek}</td>
                <td>{`${item.startTime}–${item.endTime}`}</td>
                <td>
                  <div className="staff-row-actions">
                    <button type="button" className="staff-action" onClick={() => openAvailabilityEdit(item)} disabled={!canManage}>Edit</button>
                    <button type="button" className="staff-action danger" onClick={() => void removeAvailability(item)} disabled={!canManage}>Remove</button>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {staffEditorOpen ? (
        <div className="staff-modal-backdrop" role="dialog" aria-modal="true" aria-label={editingStaff ? 'Edit staff member' : 'Add staff member'}>
          <div className="staff-modal">
            <header className="staff-modal-head">
              <div>
                <h2>{editingStaff ? 'Edit staff member' : 'Add staff member'}</h2>
                <p>{editingStaff ? `Update ${editingStaff.name}.` : 'Add a staff member.'}</p>
              </div>
              <button type="button" className="staff-action ghost" onClick={closeStaffEditor} disabled={savingStaff}>Close</button>
            </header>
            {staffFormError ? <div className="staff-banner is-error" role="alert">{staffFormError}</div> : null}
            <div className="staff-form-grid">
              <label className="staff-field">
                <span>Name *</span>
                <input value={staffDraft.name} onChange={(e) => setStaffDraft((d) => ({ ...d, name: e.target.value }))} placeholder="Full name" />
              </label>
              <label className="staff-field">
                <span>Email</span>
                <input value={staffDraft.email} onChange={(e) => setStaffDraft((d) => ({ ...d, email: e.target.value }))} placeholder="name@example.com" />
              </label>
              <label className="staff-field">
                <span>Phone</span>
                <input value={staffDraft.phone} onChange={(e) => setStaffDraft((d) => ({ ...d, phone: e.target.value }))} placeholder="0771234567" />
              </label>
              <label className="staff-field">
                <span>Position</span>
                <select
                  value={staffDraft.positionId ?? ''}
                  onChange={(e) => setStaffDraft((d) => ({ ...d, positionId: e.target.value === '' ? null : Number(e.target.value) }))}
                >
                  <option value="">None</option>
                  {positions.map((p) => (
                    <option key={p.id} value={p.id}>{p.name}</option>
                  ))}
                </select>
              </label>
              <label className="staff-field">
                <span>Branch</span>
                <select
                  value={staffDraft.branchId ?? ''}
                  onChange={(e) => {
                    const val = e.target.value
                    const branch = branches.find((b) => String(b.id) === val)
                    setStaffDraft((d) => ({
                      ...d,
                      branchId: val === '' ? null : Number(val),
                      branch: branch ? branch.name : '',
                    }))
                  }}
                >
                  <option value="">Select branch</option>
                  {branches.map((b) => (
                    <option key={b.id} value={String(b.id)}>
                      <AppIcon name="store" size={12} className="branch-option-icon" />
                      {b.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="staff-field staff-field-check">
                <input
                  type="checkbox"
                  checked={staffDraft.active}
                  onChange={(e) => setStaffDraft((d) => ({ ...d, active: e.target.checked }))}
                />
                <span>Active</span>
              </label>
            </div>
            <footer className="staff-modal-foot">
              <button type="button" className="staff-action ghost" onClick={closeStaffEditor} disabled={savingStaff}>Cancel</button>
              <button type="button" className="staff-action primary" onClick={() => void saveStaff()} disabled={savingStaff}>
                {savingStaff ? 'Saving...' : editingStaff ? 'Save changes' : 'Add staff'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {positionEditorOpen ? (
        <div className="staff-modal-backdrop" role="dialog" aria-modal="true" aria-label={editingPosition ? 'Edit position' : 'Add position'}>
          <div className="staff-modal">
            <header className="staff-modal-head">
              <div>
                <h2>{editingPosition ? 'Edit position' : 'Add position'}</h2>
                <p>{editingPosition ? `Update ${editingPosition.name}.` : 'Add a job position.'}</p>
              </div>
              <button type="button" className="staff-action ghost" onClick={closePositionEditor} disabled={savingPosition}>Close</button>
            </header>
            {positionFormError ? <div className="staff-banner is-error" role="alert">{positionFormError}</div> : null}
            <div className="staff-form-grid">
              <label className="staff-field">
                <span>Name *</span>
                <input value={positionDraft.name} onChange={(e) => setPositionDraft((d) => ({ ...d, name: e.target.value }))} placeholder="e.g. Waiter" />
              </label>
              <label className="staff-field">
                <span>Description</span>
                <input value={positionDraft.description} onChange={(e) => setPositionDraft((d) => ({ ...d, description: e.target.value }))} placeholder="What this role does" />
              </label>
              <label className="staff-field">
                <span>Sort order</span>
                <input type="number" value={positionDraft.sortOrder} onChange={(e) => setPositionDraft((d) => ({ ...d, sortOrder: Number(e.target.value) || 0 }))} />
              </label>
            </div>
            <footer className="staff-modal-foot">
              <button type="button" className="staff-action ghost" onClick={closePositionEditor} disabled={savingPosition}>Cancel</button>
              <button type="button" className="staff-action primary" onClick={() => void savePosition()} disabled={savingPosition}>
                {savingPosition ? 'Saving...' : editingPosition ? 'Save changes' : 'Add position'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {availabilityEditorOpen ? (
        <div className="staff-modal-backdrop" role="dialog" aria-modal="true" aria-label={editingAvailability ? 'Edit availability shift' : 'Add availability shift'}>
          <div className="staff-modal">
            <header className="staff-modal-head">
              <div>
                <h2>{editingAvailability ? 'Edit availability shift' : 'Add availability shift'}</h2>
                <p>Assign a staff member a weekly shift.</p>
              </div>
              <button type="button" className="staff-action ghost" onClick={closeAvailabilityEditor} disabled={savingAvailability}>Close</button>
            </header>
            {availabilityFormError ? <div className="staff-banner is-error" role="alert">{availabilityFormError}</div> : null}
            <div className="staff-form-grid">
              <label className="staff-field">
                <span>Staff *</span>
                <select
                  value={availabilityDraft.staffId}
                  onChange={(e) => setAvailabilityDraft((d) => ({ ...d, staffId: Number(e.target.value) }))}
                >
                  <option value={0}>Select staff</option>
                  {staff.map((s) => (
                    <option key={s.id} value={s.id}>{s.name}</option>
                  ))}
                </select>
              </label>
              <label className="staff-field">
                <span>Day</span>
                <select
                  value={availabilityDraft.dayOfWeek}
                  onChange={(e) => setAvailabilityDraft((d) => ({ ...d, dayOfWeek: Number(e.target.value) }))}
                >
                  {DAY_LABELS.map((label, index) => (
                    <option key={label} value={index}>{label}</option>
                  ))}
                </select>
              </label>
              <label className="staff-field">
                <span>Start time</span>
                <input type="time" value={availabilityDraft.startTime} onChange={(e) => setAvailabilityDraft((d) => ({ ...d, startTime: e.target.value }))} />
              </label>
              <label className="staff-field">
                <span>End time</span>
                <input type="time" value={availabilityDraft.endTime} onChange={(e) => setAvailabilityDraft((d) => ({ ...d, endTime: e.target.value }))} />
              </label>
            </div>
            <footer className="staff-modal-foot">
              <button type="button" className="staff-action ghost" onClick={closeAvailabilityEditor} disabled={savingAvailability}>Cancel</button>
              <button type="button" className="staff-action primary" onClick={() => void saveAvailability()} disabled={savingAvailability}>
                {savingAvailability ? 'Saving...' : editingAvailability ? 'Save changes' : 'Add shift'}
              </button>
            </footer>
          </div>
        </div>
      ) : null}

      {selectedStaff ? (
        <div className="staff-modal-backdrop" role="dialog" aria-modal="true" aria-label={`Staff profile - ${selectedStaff.name}`}>
          <div className="staff-modal staff-modal-wide">
            <header className="staff-modal-head">
              <div>
                <h2>Staff Profile</h2>
                <p>Employee details</p>
              </div>
              <button type="button" className="staff-action ghost" onClick={closeStaffProfile}>Close</button>
            </header>
            
            <div className="staff-profile-content">
              <div className="staff-profile-image">
                <AppIcon name="user" size={64} />
              </div>
              <div className="staff-profile-details">
                <div className="staff-profile-field">
                  <span>Name</span>
                  <strong>{selectedStaff.name}</strong>
                </div>
                <div className="staff-profile-field">
                  <span>Email</span>
                  <strong>{selectedStaff.email ?? 'Not provided'}</strong>
                </div>
                <div className="staff-profile-field">
                  <span>Phone</span>
                  <strong>{selectedStaff.phone}</strong>
                </div>
                <div className="staff-profile-field">
                  <span>Position</span>
                  <strong>{selectedStaff.positionId != null ? (positions.find((p) => p.id === selectedStaff.positionId)?.name ?? '—') : 'No position'}</strong>
                </div>
                <div className="staff-profile-field">
                  <span>Branch</span>
                  <strong>{selectedStaff.branch}</strong>
                </div>
                <div className="staff-profile-field">
                  <span>Status</span>
                  <strong>{selectedStaff.active ? 'Active' : 'Inactive'}</strong>
                </div>
                <div className="staff-profile-field">
                  <span>Joined on</span>
                  <strong>{selectedStaff.createdAt ? new Date(selectedStaff.createdAt).toLocaleDateString() : '—'}</strong>
                </div>
                <div className="staff-profile-field">
                  <span>Last updated</span>
                  <strong>{selectedStaff.updatedAt ? new Date(selectedStaff.updatedAt).toLocaleDateString() : '—'}</strong>
                </div>
              </div>
            </div>
            
            <footer className="staff-modal-foot">
              <button type="button" className="staff-action ghost" onClick={closeStaffProfile}>Close</button>
            </footer>
          </div>
        </div>
      ) : null}
    </div>
  )
}
