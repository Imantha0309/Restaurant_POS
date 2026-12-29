import fs from 'node:fs'
import path from 'node:path'

import { describe, expect, it } from 'vitest'

const ROOT = path.resolve(__dirname, '..')

function filesUnder(dir: string, extension: string): string[] {
  const base = path.join(ROOT, dir)
  if (!fs.existsSync(base)) return []
  return fs
    .readdirSync(base)
    .filter((file) => file.endsWith(extension))
    .map((file) => path.join(base, file))
}

function readSource(relativePath: string): string {
  return fs.readFileSync(path.join(ROOT, relativePath), 'utf8')
}

describe('Step 1 architecture boundaries', () => {
  it('keeps Electron imports out of business services', () => {
    const files = filesUnder('electron/services', '.ts')
    expect(files.length).toBeGreaterThan(10)
    for (const file of files) {
      const source = fs.readFileSync(file, 'utf8')
      expect(source, path.relative(ROOT, file)).not.toMatch(/from ['"]electron['"]|require\(['"]electron['"]\)/)
    }
  })

  it('keeps platform contracts free of Electron, Node and runtime imports', () => {
    const source = readSource('electron/platform/contracts.ts')
    expect(source).not.toMatch(/from ['"]electron['"]|from ['"]node:|from ['"]\.\//)
  })

  it('keeps the renderer off the raw Electron bridge outside the shared ipc service', () => {
    function collect(relativeDir: string): string[] {
      const base = path.join(ROOT, relativeDir)
      return fs.readdirSync(base, { withFileTypes: true }).flatMap((entry) => {
        const full = path.join(base, entry.name)
        if (entry.isDirectory()) return collect(path.join(relativeDir, entry.name))
        if (!entry.name.endsWith('.ts') && !entry.name.endsWith('.tsx')) return []
        return [full]
      })
    }
    for (const file of collect('src')) {
      if (path.relative(ROOT, file) === path.join('src', 'services', 'ipc.ts')) continue
      const source = fs
        .readFileSync(file, 'utf8')
        .replace(/\/\*[\s\S]*?\*\//g, '')
        .replace(/\/\/[^\n]*/g, '')
      expect(source, path.relative(ROOT, file)).not.toMatch(/window\.electronAPI/)
    }
  })

  it('provides the five multi-device documents', () => {
    const documents = [
      'CURRENT_ARCHITECTURE.md',
      'TARGET_ARCHITECTURE.md',
      'ARCHITECTURE_GAPS.md',
      'DATABASE_COMPATIBILITY.md',
      'STEP_1_IMPLEMENTATION.md',
    ]
    for (const name of documents) {
      expect(fs.existsSync(path.join(ROOT, 'docs', 'multi-device', name)), name).toBe(true)
    }
  })
})
