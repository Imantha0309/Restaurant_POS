import type { PlatformRuntime } from './contracts'
import { createNodePlatformRuntime } from './node-runtime'

let runtime: PlatformRuntime | null = null

/**
 * The Electron main process registers its runtime before opening the database.
 * Tests and other hosts keep the Node fallback, which behaves like the old
 * built-in fallbacks (environment variables and temp directories).
 */
export function setPlatformRuntime(next: PlatformRuntime): void {
  runtime = next
}

export function getPlatform(): PlatformRuntime {
  if (!runtime) {
    runtime = createNodePlatformRuntime()
  }
  return runtime
}
