import os from 'node:os'
import path from 'node:path'

/** Fallback locations that predate the platform layer. Kept for compatibility. */
export function fallbackDataDir(): string {
  return process.env.LANKASERVE_USER_DATA || path.join(os.tmpdir(), 'lankaserve-pos')
}

export function fallbackMenuImagesDir(): string {
  return process.env.LANKASERVE_MENU_IMAGES || path.join(os.tmpdir(), 'lankaserve-menu-images')
}
