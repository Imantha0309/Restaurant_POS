import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import { assertFeatureWritable } from './feature-service'
import { assertPolicy } from './policy-service'
import { requirePermission as requireContextPermission, type ActorContext } from './rbac-service'

export interface PositionRecord {
  id: number
  uid: string | null
  name: string
  description: string
  sortOrder: number
  createdAt: string
  updatedAt: string
}

export interface BranchRecord {
  id: number
  uid: string | null
  name: string
  code: string
  createdAt: string
  updatedAt: string
}

export interface PositionInput {
  name: string
  description: string
  sortOrder: number
}

export interface StaffRecord {
  id: number
  uid: string | null
  name: string
  email: string | null
  phone: string
  positionId: number | null
  branch: string
  branchId: number | null
  active: boolean
  createdAt: string
  updatedAt: string
}

export interface StaffInput {
  name: string
  email: string | null
  phone: string
  positionId: number | null
  branch: string
  branchId: number | null
  active: boolean
}

export interface AvailabilityRecord {
  id: number
  uid: string | null
  staffId: number
  staffName: string | null
  dayOfWeek: number
  startTime: string
  endTime: string
  createdAt: string
  updatedAt: string
}

export interface AvailabilityInput {
  staffId: number
  dayOfWeek: number
  startTime: string
  endTime: string
}

interface PositionRow {
  id: number
  uid: string | null
  name: string
  description: string
  sort_order: number
  created_at: string
  updated_at: string
}

interface StaffRow {
  id: number
  uid: string | null
  name: string
  email: string | null
  phone: string
  position_id: number | null
  branch: string
  branch_id: number | null
  active: number
  created_at: string
  updated_at: string
}

interface BranchRow {
  id: number
  uid: string | null
  name: string
  code: string
  created_at: string
  updated_at: string
}

interface AvailabilityRow {
  id: number
  uid: string | null
  staff_id: number
  day_of_week: number
  start_time: string
  end_time: string
  created_at: string
  updated_at: string
  staff_name: string | null
}

const MAX_NAME = 120
const MAX_EMAIL = 120
const MAX_PHONE = 30
const MAX_DESCRIPTION = 240

function objectInput(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    throw new AppError('VALIDATION_ERROR', 'Staff details are required.')
  }
  return value as Record<string, unknown>
}

function text(value: unknown, label: string, max: number, required = true): string {
  if (typeof value !== 'string') {
    if (!required && (value === null || value === undefined)) return ''
    throw new AppError('VALIDATION_ERROR', `${label} must be text.`)
  }
  const trimmed = value.trim()
  if (required && trimmed.length === 0) {
    throw new AppError('VALIDATION_ERROR', `${label} is required.`)
  }
  if (trimmed.length > max) {
    throw new AppError('VALIDATION_ERROR', `${label} must be ${max} characters or fewer.`)
  }
  return trimmed
}

function bool(value: unknown, label: string): boolean {
  if (typeof value !== 'boolean') {
    throw new AppError('VALIDATION_ERROR', `${label} must be true or false.`)
  }
  return value
}

function intNumber(value: unknown, label: string, min?: number): number {
  const n = typeof value === 'number' ? value : Number(value)
  if (!Number.isInteger(n)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be a whole number.`)
  }
  if (min !== undefined && n < min) {
    throw new AppError('VALIDATION_ERROR', `${label} must be ${min} or greater.`)
  }
  return n
}

function requireId(value: unknown): number {
  if (typeof value !== 'number' || !Number.isInteger(value) || value <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid id is required.')
  }
  return value
}

function timeValue(value: unknown, label: string): string {
  if (typeof value !== 'string') {
    throw new AppError('VALIDATION_ERROR', `${label} must be text.`)
  }
  const t = value.trim()
  if (!/^([01]\d|2[0-3]):[0-5]\d$/.test(t)) {
    throw new AppError('VALIDATION_ERROR', `${label} must be in HH:MM format.`)
  }
  return t
}

function normalizePositionInput(raw: unknown): PositionInput {
  const value = objectInput(raw)
  return {
    name: text(value.name, 'Name', MAX_NAME),
    description: text(value.description, 'Description', MAX_DESCRIPTION, false),
    sortOrder: intNumber(value.sortOrder ?? 0, 'Sort order', 0),
  }
}

function normalizeStaffInput(raw: unknown): StaffInput {
  const value = objectInput(raw)
  const name = text(value.name, 'Name', MAX_NAME)
  let email: string | null = null
  if (value.email !== null && value.email !== undefined && value.email !== '') {
    if (typeof value.email !== 'string') {
      throw new AppError('VALIDATION_ERROR', 'Email must be text.')
    }
    const trimmed = value.email.trim()
    if (trimmed.length > MAX_EMAIL) {
      throw new AppError('VALIDATION_ERROR', `Email must be ${MAX_EMAIL} characters or fewer.`)
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      throw new AppError('VALIDATION_ERROR', 'Email must be a valid email address.')
    }
    email = trimmed
  }
  const phone = text(value.phone, 'Phone', MAX_PHONE, false)
  let positionId: number | null = null
  if (value.positionId !== null && value.positionId !== undefined && value.positionId !== '') {
    if (typeof value.positionId !== 'number') {
      throw new AppError('VALIDATION_ERROR', 'Position id must be a whole number.')
    }
    positionId = value.positionId
  }
  let branch = ''
  if (value.branch !== null && value.branch !== undefined && value.branch !== '') {
    if (typeof value.branch !== 'string') {
      throw new AppError('VALIDATION_ERROR', 'Branch must be text.')
    }
    branch = value.branch.trim()
  }
  const active = value.active === undefined ? true : bool(value.active, 'Active')

  let branchId: number | null = null
  if (value.branchId !== null && value.branchId !== undefined && value.branchId !== '') {
    if (typeof value.branchId !== 'number' || !Number.isInteger(value.branchId)) {
      throw new AppError('VALIDATION_ERROR', 'Branch id must be a whole number.')
    }
    branchId = value.branchId
  }

  return { name, email, phone, positionId, branch, branchId, active }
}

function normalizeAvailabilityInput(raw: unknown): AvailabilityInput {
  const value = objectInput(raw)
  if (typeof value.staffId !== 'number' || !Number.isInteger(value.staffId) || value.staffId <= 0) {
    throw new AppError('VALIDATION_ERROR', 'A valid staff id is required.')
  }
  const dayOfWeek = intNumber(value.dayOfWeek, 'Day of week', 0)
  if (dayOfWeek > 6) {
    throw new AppError('VALIDATION_ERROR', 'Day of week must be 0 (Monday) to 6 (Sunday).')
  }
  const startTime = timeValue(value.startTime, 'Start time')
  const endTime = timeValue(value.endTime, 'End time')
  if (startTime >= endTime) {
    throw new AppError('VALIDATION_ERROR', 'Start time must be before end time.')
  }
  return { staffId: value.staffId, dayOfWeek, startTime, endTime }
}

function toPositionRecord(row: PositionRow): PositionRecord {
  return {
    id: row.id,
    uid: row.uid,
    name: row.name,
    description: row.description,
    sortOrder: row.sort_order,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toStaffRecord(row: StaffRow): StaffRecord {
  return {
    id: row.id,
    uid: row.uid,
    name: row.name,
    email: row.email,
    phone: row.phone,
    positionId: row.position_id,
    branch: row.branch,
    branchId: row.branch_id,
    active: row.active === 1,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

function toAvailabilityRecord(row: AvailabilityRow): AvailabilityRecord {
  return {
    id: row.id,
    uid: row.uid,
    staffId: row.staff_id,
    staffName: row.staff_name,
    dayOfWeek: row.day_of_week,
    startTime: row.start_time,
    endTime: row.end_time,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

const SELECT_POSITIONS = `SELECT id, uid, name, description, sort_order, created_at, updated_at
  FROM positions
 ORDER BY sort_order ASC, name COLLATE NOCASE ASC, id ASC`

const SELECT_STAFF = `SELECT id, uid, name, email, phone, position_id, branch, branch_id, active, created_at, updated_at
  FROM staff
 ORDER BY name COLLATE NOCASE ASC, id ASC`

const SELECT_AVAILABILITY = `SELECT a.id, a.uid, a.staff_id, a.day_of_week, a.start_time, a.end_time,
         a.created_at, a.updated_at, s.name AS staff_name
  FROM staff_availability a
  LEFT JOIN staff s ON s.id = a.staff_id
 ORDER BY a.staff_id ASC, a.day_of_week ASC`

function requirePosition(id: number): PositionRecord {
  const row = sqliteAdapter.queryOne<PositionRow>(
    `SELECT id, uid, name, description, sort_order, created_at, updated_at
       FROM positions WHERE id = ?`,
    [id],
  )
  if (!row) {
    throw new AppError('NOT_FOUND', 'Position not found.')
  }
  return toPositionRecord(row)
}

function requireStaff(id: number): StaffRecord {
  const row = sqliteAdapter.queryOne<StaffRow>(
    `SELECT id, uid, name, email, phone, position_id, branch, branch_id, active, created_at, updated_at
       FROM staff WHERE id = ?`,
    [id],
  )
  if (!row) {
    throw new AppError('NOT_FOUND', 'Staff member not found.')
  }
  return toStaffRecord(row)
}

function requireAvailability(id: number): AvailabilityRecord {
  const row = sqliteAdapter.queryOne<AvailabilityRow>(
    `SELECT a.id, a.uid, a.staff_id, a.day_of_week, a.start_time, a.end_time,
            a.created_at, a.updated_at, s.name AS staff_name
       FROM staff_availability a
       LEFT JOIN staff s ON s.id = a.staff_id
      WHERE a.id = ?`,
    [id],
  )
  if (!row) {
    throw new AppError('NOT_FOUND', 'Availability entry not found.')
  }
  return toAvailabilityRecord(row)
}

function requirePositionById(id: number): void {
  if (!sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM positions WHERE id = ?', [id])) {
    throw new AppError('NOT_FOUND', 'Position not found.')
  }
}

function requireStaffById(id: number): void {
  if (!sqliteAdapter.queryOne<{ id: number }>('SELECT id FROM staff WHERE id = ?', [id])) {
    throw new AppError('NOT_FOUND', 'Staff member not found.')
  }
}

function assertUniquePositionName(name: string, excludeId?: number): void {
  const row = sqliteAdapter.queryOne<{ id: number }>(
    'SELECT id FROM positions WHERE lower(name) = lower(?) LIMIT 1',
    [name],
  )
  if (row && row.id !== excludeId) {
    throw new AppError('VALIDATION_ERROR', `Position "${name}" is already in use.`)
  }
}

function assertUniqueEmail(email: string, excludeId?: number): void {
  const row = sqliteAdapter.queryOne<{ id: number }>(
    'SELECT id FROM staff WHERE email IS NOT NULL AND lower(email) = lower(?) LIMIT 1',
    [email],
  )
  if (row && row.id !== excludeId) {
    throw new AppError('VALIDATION_ERROR', `Email "${email}" is already in use.`)
  }
}

function listBranchesFromDb(): BranchRow[] {
  try {
    return sqliteAdapter.query<BranchRow>(
      'SELECT id, uid, name, code, created_at, updated_at FROM branches ORDER BY name COLLATE NOCASE ASC, id ASC',
    )
  } catch {
    return []
  }
}

export function listBranches(): BranchRecord[] {
  return listBranchesFromDb().map((row) => ({
    id: row.id,
    uid: row.uid,
    name: row.name,
    code: row.code,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }))
}

export function ensureBranches(): BranchRecord[] {
  const existing = listBranchesFromDb()
  const byName = new Map(existing.map((row) => [row.name, row]))

  const standard: Array<{ name: string; code: string }> = [
    { name: 'Main Branch', code: 'BR1' },
    { name: 'Colombo Fort Branch', code: 'BR2' },
    { name: 'Kandy Branch', code: 'BR3' },
  ]

  const created: BranchRecord[] = []
  for (const branch of standard) {
    if (!byName.has(branch.name)) {
      const result = sqliteAdapter.execute(
        `INSERT INTO branches (name, code) VALUES (?, ?)`,
        [branch.name, branch.code],
      )
      const row = sqliteAdapter.queryOne<BranchRow>(
        'SELECT id, uid, name, code, created_at, updated_at FROM branches WHERE id = ?',
        [result.lastInsertRowid],
      )!
      created.push({
        id: row.id,
        uid: row.uid,
        name: row.name,
        code: row.code,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      })
    }
  }
  return listBranches()
}

function validateBranch(branch: string): void {
  if (branch === '') return
  const branches = listBranchesFromDb()
  if (!branches.some((row) => row.name === branch || row.code === branch)) {
    throw new AppError('VALIDATION_ERROR', `Unknown branch "${branch}".`)
  }
}

// ---------------------------------------------------------------------------
// Positions
// ---------------------------------------------------------------------------

export function listPositions(actor: ActorContext): PositionRecord[] {
  requireContextPermission(actor, 'staff.view')
  return sqliteAdapter.query<PositionRow>(SELECT_POSITIONS).map(toPositionRecord)
}

/** Read-only preview for signed-out desktop demo mode (no session required). */
export function previewPositions(): PositionRecord[] {
  return sqliteAdapter.query<PositionRow>(SELECT_POSITIONS).map(toPositionRecord)
}

export function createPosition(input: unknown, actor: ActorContext): PositionRecord {
  requireContextPermission(actor, 'staff.manage')
  assertFeatureWritable('staff')
  assertPolicy('staff.manageLocal')
  const data = normalizePositionInput(input)
  assertUniquePositionName(data.name)

  const result = sqliteAdapter.execute(
    `INSERT INTO positions (name, description, sort_order, created_at, updated_at)
     VALUES (?, ?, ?, datetime('now'), datetime('now'))`,
    [data.name, data.description, data.sortOrder],
  )
  const created = requirePosition(result.lastInsertRowid)
  recordAudit({
    userId: actor.userId,
    action: 'position.created',
    module: 'staff',
    recordRef: `position:${created.id}`,
    before: null,
    after: created,
  })
  return created
}

export function updatePosition(idInput: unknown, input: unknown, actor: ActorContext): PositionRecord {
  requireContextPermission(actor, 'staff.manage')
  assertFeatureWritable('staff')
  assertPolicy('staff.manageLocal')
  const id = requireId(idInput)
  const before = requirePosition(id)
  const data = normalizePositionInput(input)
  assertUniquePositionName(data.name, id)

  sqliteAdapter.execute(
    `UPDATE positions
        SET name = ?, description = ?, sort_order = ?, updated_at = datetime('now')
      WHERE id = ?`,
    [data.name, data.description, data.sortOrder, id],
  )
  const after = requirePosition(id)
  recordAudit({
    userId: actor.userId,
    action: 'position.updated',
    module: 'staff',
    recordRef: `position:${id}`,
    before,
    after,
  })
  return after
}

export function removePosition(idInput: unknown, actor: ActorContext): { deleted: boolean; id: number } {
  requireContextPermission(actor, 'staff.manage')
  assertFeatureWritable('staff')
  assertPolicy('staff.manageLocal')
  const id = requireId(idInput)
  const before = requirePosition(id)

  // Staff keep their row; the position link is cleared first.
  sqliteAdapter.execute('UPDATE staff SET position_id = NULL WHERE position_id = ?', [id])
  sqliteAdapter.execute('DELETE FROM positions WHERE id = ?', [id])
  recordAudit({
    userId: actor.userId,
    action: 'position.deleted',
    module: 'staff',
    recordRef: `position:${id}`,
    before,
    after: null,
  })
  return { deleted: true, id }
}

// ---------------------------------------------------------------------------
// Staff
// ---------------------------------------------------------------------------

export function listStaff(actor: ActorContext): StaffRecord[] {
  requireContextPermission(actor, 'staff.view')
  return sqliteAdapter.query<StaffRow>(SELECT_STAFF).map(toStaffRecord)
}

/** Read-only preview for signed-out desktop demo mode (no session required). */
export function previewStaff(): StaffRecord[] {
  return sqliteAdapter.query<StaffRow>(SELECT_STAFF).map(toStaffRecord)
}

export function createStaff(input: unknown, actor: ActorContext): StaffRecord {
  requireContextPermission(actor, 'staff.manage')
  assertFeatureWritable('staff')
  assertPolicy('staff.manageLocal')
  const data = normalizeStaffInput(input)
  if (data.positionId !== null) {
    requirePositionById(data.positionId)
  }
  validateBranch(data.branch)
  if (data.email !== null) {
    assertUniqueEmail(data.email)
  }

  const result = sqliteAdapter.execute(
    `INSERT INTO staff (name, email, phone, position_id, branch, branch_id, active, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, datetime('now'), datetime('now'))`,
    [data.name, data.email, data.phone, data.positionId, data.branch, data.branchId, data.active ? 1 : 0],
  )
  const created = requireStaff(result.lastInsertRowid)
  recordAudit({
    userId: actor.userId,
    action: 'staff.created',
    module: 'staff',
    recordRef: `staff:${created.id}`,
    before: null,
    after: created,
  })
  return created
}

export function updateStaff(idInput: unknown, input: unknown, actor: ActorContext): StaffRecord {
  requireContextPermission(actor, 'staff.manage')
  assertFeatureWritable('staff')
  assertPolicy('staff.manageLocal')
  const id = requireId(idInput)
  const before = requireStaff(id)
  const data = normalizeStaffInput(input)
  if (data.positionId !== null) {
    requirePositionById(data.positionId)
  }
  validateBranch(data.branch)
  if (data.email !== null) {
    assertUniqueEmail(data.email, id)
  }

  sqliteAdapter.execute(
    `UPDATE staff
        SET name = ?, email = ?, phone = ?, position_id = ?, branch = ?, branch_id = ?, active = ?, updated_at = datetime('now')
      WHERE id = ?`,
    [data.name, data.email, data.phone, data.positionId, data.branch, data.branchId, data.active ? 1 : 0, id],
  )
  const after = requireStaff(id)
  recordAudit({
    userId: actor.userId,
    action: 'staff.updated',
    module: 'staff',
    recordRef: `staff:${id}`,
    before,
    after,
  })
  return after
}

export function removeStaff(idInput: unknown, actor: ActorContext): { deleted: boolean; id: number } {
  requireContextPermission(actor, 'staff.manage')
  assertFeatureWritable('staff')
  assertPolicy('staff.manageLocal')
  const id = requireId(idInput)
  const before = requireStaff(id)

  // Availability shifts belong to the staff member; remove them first.
  sqliteAdapter.execute('DELETE FROM staff_availability WHERE staff_id = ?', [id])
  sqliteAdapter.execute('DELETE FROM staff WHERE id = ?', [id])
  recordAudit({
    userId: actor.userId,
    action: 'staff.deleted',
    module: 'staff',
    recordRef: `staff:${id}`,
    before,
    after: null,
  })
  return { deleted: true, id }
}

// ---------------------------------------------------------------------------
// Availability
// ---------------------------------------------------------------------------

export function listAvailability(actor: ActorContext): AvailabilityRecord[] {
  requireContextPermission(actor, 'staff.view')
  return sqliteAdapter.query<AvailabilityRow>(SELECT_AVAILABILITY).map(toAvailabilityRecord)
}

/** Read-only preview for signed-out desktop demo mode (no session required). */
export function previewAvailability(): AvailabilityRecord[] {
  return sqliteAdapter.query<AvailabilityRow>(SELECT_AVAILABILITY).map(toAvailabilityRecord)
}

export function createAvailability(input: unknown, actor: ActorContext): AvailabilityRecord {
  requireContextPermission(actor, 'staff.manage')
  assertFeatureWritable('staff')
  assertPolicy('staff.manageLocal')
  const data = normalizeAvailabilityInput(input)
  requireStaffById(data.staffId)
  const dup = sqliteAdapter.queryOne<{ id: number }>(
    'SELECT id FROM staff_availability WHERE staff_id = ? AND day_of_week = ? LIMIT 1',
    [data.staffId, data.dayOfWeek],
  )
  if (dup) {
    throw new AppError('VALIDATION_ERROR', 'This staff member already has a shift for that day.')
  }

  const result = sqliteAdapter.execute(
    `INSERT INTO staff_availability (staff_id, day_of_week, start_time, end_time, created_at, updated_at)
     VALUES (?, ?, ?, ?, datetime('now'), datetime('now'))`,
    [data.staffId, data.dayOfWeek, data.startTime, data.endTime],
  )
  const created = requireAvailability(result.lastInsertRowid)
  recordAudit({
    userId: actor.userId,
    action: 'availability.created',
    module: 'staff',
    recordRef: `availability:${created.id}`,
    before: null,
    after: created,
  })
  return created
}

export function updateAvailability(idInput: unknown, input: unknown, actor: ActorContext): AvailabilityRecord {
  requireContextPermission(actor, 'staff.manage')
  assertFeatureWritable('staff')
  assertPolicy('staff.manageLocal')
  const id = requireId(idInput)
  const before = requireAvailability(id)
  const data = normalizeAvailabilityInput(input)
  requireStaffById(data.staffId)
  const dup = sqliteAdapter.queryOne<{ id: number }>(
    'SELECT id FROM staff_availability WHERE staff_id = ? AND day_of_week = ? AND id <> ? LIMIT 1',
    [data.staffId, data.dayOfWeek, id],
  )
  if (dup) {
    throw new AppError('VALIDATION_ERROR', 'This staff member already has a shift for that day.')
  }

  sqliteAdapter.execute(
    `UPDATE staff_availability
        SET staff_id = ?, day_of_week = ?, start_time = ?, end_time = ?, updated_at = datetime('now')
      WHERE id = ?`,
    [data.staffId, data.dayOfWeek, data.startTime, data.endTime, id],
  )
  const after = requireAvailability(id)
  recordAudit({
    userId: actor.userId,
    action: 'availability.updated',
    module: 'staff',
    recordRef: `availability:${id}`,
    before,
    after,
  })
  return after
}

export function removeAvailability(idInput: unknown, actor: ActorContext): { deleted: boolean; id: number } {
  requireContextPermission(actor, 'staff.manage')
  assertFeatureWritable('staff')
  assertPolicy('staff.manageLocal')
  const id = requireId(idInput)
  const before = requireAvailability(id)

  sqliteAdapter.execute('DELETE FROM staff_availability WHERE id = ?', [id])
  recordAudit({
    userId: actor.userId,
    action: 'availability.deleted',
    module: 'staff',
    recordRef: `availability:${id}`,
    before,
    after: null,
  })
  return { deleted: true, id }
}
