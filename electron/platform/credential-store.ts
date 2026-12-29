import fs from 'node:fs'
import path from 'node:path'

import type { CredentialStore, SecretCipher } from './contracts'

/**
 * File-backed secret storage inside the local data directory.
 *
 * Preserves the original sync token format: when encryption is available the
 * bytes are encrypted with the platform cipher; otherwise the UTF-8 token is
 * stored with owner-only permissions. Reading falls back to plain UTF-8 when a
 * legacy plain file sits behind an available cipher.
 */
export function createFileCredentialStore(
  baseDirectory: () => string,
  cipher: SecretCipher,
): CredentialStore {
  function filePath(name: string): string {
    return path.join(baseDirectory(), name)
  }

  return {
    read(name: string): string | null {
      try {
        const file = filePath(name)
        if (!fs.existsSync(file)) return null
        const data = fs.readFileSync(file)
        if (data.length === 0) return null
        if (cipher.isAvailable()) {
          try {
            return cipher.decrypt(data)
          } catch {
            return data.toString('utf8').trim() || null
          }
        }
        return data.toString('utf8').trim() || null
      } catch {
        return null
      }
    },

    write(name: string, value: string): void {
      const file = filePath(name)
      fs.mkdirSync(path.dirname(file), { recursive: true })
      if (cipher.isAvailable()) {
        fs.writeFileSync(file, cipher.encrypt(value))
        return
      }
      fs.writeFileSync(file, Buffer.from(value, 'utf8'), { mode: 0o600 })
    },

    remove(name: string): void {
      try {
        const file = filePath(name)
        if (fs.existsSync(file)) {
          fs.rmSync(file, { force: true })
        }
      } catch {
        // Removing an absent or locked token is not an error for callers.
      }
    },
  }
}

export const unavailableCipher: SecretCipher = {
  isAvailable: () => false,
  encrypt: () => {
    throw new Error('Secret encryption is not available in this environment.')
  },
  decrypt: () => {
    throw new Error('Secret decryption is not available in this environment.')
  },
}
