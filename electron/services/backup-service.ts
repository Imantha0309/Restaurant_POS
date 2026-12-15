import crypto from 'node:crypto'
import fs from 'node:fs'
import path from 'node:path'
import Database from 'better-sqlite3'

import {
  closeDatabase,
  getDatabase,
  getDatabasePath,
  openDatabase,
  runMigrations,
  runSeeds,
} from '../database/index'
import { recordAudit } from './audit-service'
import { sqliteAdapter } from './database-adapter'
import { AppError } from './error-handling'
import {
  requirePermission as requireContextPermission,
  type ActorContext,
} from './rbac-service'

export interface BackupInfo {
  filePath: string
  sizeBytes: number
  validated: boolean
  createdAt: string
}

function timestamp(): string {
  const now = new Date()
  const pad = (value: number) => String(value).padStart(2, '0')
  return (
    `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}` +
    `_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}`
  )
}

function validateBackup(filePath: string): { migrations: number } {
  if (!fs.existsSync(filePath)) {
    throw new AppError('NOT_FOUND', 'Backup file was not found.')
  }
  let check: InstanceType<typeof Database> | undefined
  try {
    check = new Database(filePath, { readonly: true })
    const integrity = check.pragma('integrity_check', { simple: true })
    if (integrity !== 'ok') {
      throw new AppError('INVALID_BACKUP', 'Backup failed its integrity check.')
    }
    const migrationRow = check
      .prepare('SELECT COUNT(*) AS count FROM schema_migrations')
      .get() as { count: number }
    return { migrations: migrationRow.count }
  } catch (error) {
    if (error instanceof AppError) throw error
    throw new AppError('INVALID_BACKUP', 'Backup failed its integrity check.')
  } finally {
    check?.close()
  }
}

export async function createBackup(
  backupDir: string,
  actor: ActorContext,
): Promise<BackupInfo> {
  requireContextPermission(actor, 'backup.create')
  fs.mkdirSync(backupDir, { recursive: true })

  const suffix = crypto.randomBytes(4).toString('hex')
  const filePath = path.join(backupDir, `restaurant_pos_${timestamp()}_${suffix}.db`)
  await getDatabase().backup(filePath)

  const validation = validateBackup(filePath)
  const sizeBytes = fs.statSync(filePath).size
  const createdAt = new Date().toISOString()

  sqliteAdapter.execute(
    `INSERT INTO backup_history (file_path, size_bytes, validated, created_at)
     VALUES (?, ?, 1, ?)`,
    [filePath, sizeBytes, createdAt],
  )
  recordAudit({
    userId: actor.userId,
    action: 'backup.created',
    module: 'backup',
    recordRef: filePath,
    after: { filePath, sizeBytes, migrations: validation.migrations },
  })
  return { filePath, sizeBytes, validated: true, createdAt }
}

export function listBackups(): BackupInfo[] {
  return sqliteAdapter
    .query<{ file_path: string; size_bytes: number; validated: number; created_at: string }>(
      'SELECT file_path, size_bytes, validated, created_at FROM backup_history ORDER BY id DESC',
    )
    .map((row) => ({
      filePath: row.file_path,
      sizeBytes: row.size_bytes,
      validated: row.validated === 1,
      createdAt: row.created_at,
    }))
}

export function restoreBackup(
  filePath: string,
  allowedDir: string,
  actor: ActorContext,
): { message: string; restoredAt: string } {
  requireContextPermission(actor, 'backup.restore')

  const resolvedFile = path.resolve(filePath)
  const resolvedDir = path.resolve(allowedDir)
  if (path.dirname(resolvedFile) !== resolvedDir) {
    throw new AppError('VALIDATION_ERROR', 'Restore is only allowed from the configured backup folder.')
  }

  // Validate before touching the live database.
  validateBackup(resolvedFile)
  const databasePath = getDatabasePath()
  const originalCopy = `${databasePath}.pre-restore`

  closeDatabase()
  fs.copyFileSync(databasePath, originalCopy)
  // Keep the pre-restore copy until a database handle is open again. If reopen
  // itself fails, the copy must survive so the data can still be recovered.
  let databaseReopened = false
  try {
    fs.copyFileSync(resolvedFile, databasePath)
    for (const suffix of ['-wal', '-shm']) {
      const sideFile = `${databasePath}${suffix}`
      if (fs.existsSync(sideFile)) {
        fs.rmSync(sideFile, { force: true })
      }
    }
    const db = openDatabase(databasePath)
    runMigrations(db)
    runSeeds(db)
    validateBackup(databasePath)
    databaseReopened = true
  } catch (error) {
    fs.copyFileSync(originalCopy, databasePath)
    openDatabase(databasePath)
    databaseReopened = true
    throw error
  } finally {
    if (databaseReopened) {
      fs.rmSync(originalCopy, { force: true })
    }
  }

  const restoredAt = new Date().toISOString()
  recordAudit({
    userId: actor.userId,
    action: 'backup.restored',
    module: 'backup',
    recordRef: resolvedFile,
    after: { restoredAt },
  })
  return { message: 'Backup restored successfully.', restoredAt }
}
