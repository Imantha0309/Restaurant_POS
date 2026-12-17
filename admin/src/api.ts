export interface AdminUser {
  id?: string
  uid?: string
  username: string
  fullName?: string
  name?: string
  role?: string
  branchId?: string
}

export interface ApiResponse<T> {
  ok: boolean
  error?: string
  data: T
}

export async function api<T = Record<string, unknown>>(
  path: string,
  options: RequestInit = {},
): Promise<T> {
  const headers = new Headers(options.headers)
  if (options.body && !headers.has('content-type')) headers.set('content-type', 'application/json')
  const response = await fetch(path, { ...options, headers, credentials: 'include' })
  const payload = (await response.json().catch(() => null)) as (T & { ok?: boolean; error?: string }) | null
  if (!response.ok || !payload || payload.ok === false) {
    throw new Error(payload?.error || `Request failed (${response.status})`)
  }
  return payload as T
}

export function money(cents: number | string | null | undefined): string {
  const value = Number(cents ?? 0) / 100
  return `LKR ${value.toLocaleString('en-LK', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`
}

export function formatDate(value: unknown): string {
  if (typeof value !== 'string' || !value) return '—'
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString()
}
