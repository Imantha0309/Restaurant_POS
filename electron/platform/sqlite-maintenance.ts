import fs from 'node:fs'
import Database from 'better-sqlite3'

import {
  closeDatabase,
  getDatabase,
  getDatabasePath,
  openDatabase,
  runMigrations,
  runSeeds,
} from '../database/index'
import type { BackupFileValidation, LocalDatabaseMaintenance } from './contracts'

/**
 * SQLite maintenance operations for backup/restore. This is the only place
 * outside the database module that opens the SQLite file for validation.
 */
export const sqliteMaintenance: LocalDatabaseMaintenance = {
  async backupTo(filePath: string): Promise<void> {
    await getDatabase().backup(filePath)
  },

  validateBackupFile(filePath: string): BackupFileValidation {
    if (!fs.existsSync(filePath)) {
      return { ok: false, reason: 'missing' }
    }
    let check: InstanceType<typeof Database> | undefined
    try {
      check = new Database(filePath, { readonly: true })
      const integrity = check.pragma('integrity_check', { simple: true })
      if (integrity !== 'ok') {
        return { ok: false, reason: 'invalid' }
      }
      const migrationRow = check
        .prepare('SELECT COUNT(*) AS count FROM schema_migrations')
        .get() as { count: number }
      return { ok: true, migrations: migrationRow.count }
    } catch {
      return { ok: false, reason: 'invalid' }
    } finally {
      check?.close()
    }
  },

  getActiveDatabasePath(): string {
    return getDatabasePath()
  },

  close(): void {
    closeDatabase()
  },

  open(databasePath: string): void {
    openDatabase(databasePath)
  },

  migrateAndSeed(): void {
    const db = getDatabase()
    runMigrations(db)
    runSeeds(db)
  },
}
