import { lookup } from 'node:dns/promises'

import { AppError } from './error-handling'

export interface MenuImageSearchResult {
  id: string
  title: string
  thumbnailUrl: string
  imageUrl: string
  license: string
  licenseVersion: string
  creator: string
  landingUrl: string
  source: string
}

export interface MenuImageFetchResult {
  dataUrl: string
  mime: string
  bytes: number
}

const OPENVERSE_ENDPOINT = 'https://api.openverse.org/v1/images/'
/** Only licenses that allow commercial use and modification (no NC / ND). */
const ALLOWED_LICENSE_KEYS = new Set(['by', 'by-sa', 'cc0', 'pdm'])
const ALLOWED_LICENSES = 'by,by-sa,cc0,pdm'
const USER_AGENT = 'LankaServe-RMS/1.0 (menu image picker)'
const REQUEST_TIMEOUT_MS = 15_000
const MAX_QUERY_LENGTH = 80
const MAX_IMAGE_BYTES = 2 * 1024 * 1024
const MAX_REDIRECTS = 4
const SEARCH_PAGE_SIZE = 16

const SUPPORTED_MIME: Record<string, string> = {
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/webp': 'webp',
  'image/gif': 'gif',
}

function httpsUrl(value: unknown): string {
  if (typeof value !== 'string') return ''
  const trimmed = value.trim()
  if (!trimmed) return ''
  try {
    const url = new URL(trimmed)
    return url.protocol === 'https:' && url.hostname.includes('.') ? url.toString() : ''
  } catch {
    return ''
  }
}

function privateIpv4(address: string): boolean {
  const parts = address.split('.').map((part) => Number(part))
  if (parts.length !== 4 || parts.some((part) => !Number.isInteger(part) || part < 0 || part > 255)) {
    return true
  }
  const [a, b, c] = parts
  if (a === 0 || a === 10 || a === 127 || a >= 224) return true
  if (a === 100 && b >= 64 && b <= 127) return true
  if (a === 169 && b === 254) return true
  if (a === 172 && b >= 16 && b <= 31) return true
  if (a === 192 && b === 168) return true
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return true
  if (a === 203 && b === 0 && c === 113) return true
  return false
}

function privateAddress(address: string): boolean {
  const host = address.toLowerCase().split('%')[0]
  if (!host.includes(':')) return privateIpv4(host)
  if (host === '::' || host === '::1') return true
  if (host.startsWith('::ffff:')) return privateIpv4(host.slice('::ffff:'.length))
  // IPv6 unique-local (fc00::/7), link-local (fe80::/10) and multicast (ff00::/8).
  return /^f[cd]/.test(host) || /^fe[89ab]/.test(host) || /^ff/.test(host)
}

/**
 * Only remote https image locations on public hosts are allowed. Localhost,
 * private/loopback hosts, credentials in the URL and plain http are rejected
 * so the main process never fetches internal network resources.
 */
function parsePublicHttpsUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new AppError('VALIDATION_ERROR', 'The image address is not valid.')
  }
  if (url.protocol !== 'https:') {
    throw new AppError('VALIDATION_ERROR', 'Only secure https image addresses are allowed.')
  }
  if (url.username || url.password) {
    throw new AppError('VALIDATION_ERROR', 'The image address must not include sign-in details.')
  }
  const host = url.hostname.toLowerCase().replace(/^\[|\]$/g, '')
  const isIpLiteral = /^[0-9.]+$/.test(host) || host.includes(':')
  if (
    !host.includes('.') ||
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal') ||
    host.endsWith('.localdomain') ||
    isIpLiteral
  ) {
    throw new AppError('VALIDATION_ERROR', 'The image address must point to a public website.')
  }
  return url
}

/** Resolves the hostname and rejects names that point inside the local network. */
async function assertPublicHttpsUrl(raw: string): Promise<URL> {
  const url = parsePublicHttpsUrl(raw)
  let addresses: Array<{ address: string; family: number }>
  try {
    addresses = await lookup(url.hostname, { all: true, verbatim: true })
  } catch {
    throw new AppError('NETWORK_ERROR', 'The image site could not be found. Check the internet connection and try again.')
  }
  if (addresses.length === 0 || addresses.some((entry) => privateAddress(entry.address))) {
    throw new AppError('VALIDATION_ERROR', 'The image address must point to a public website.')
  }
  return url
}

function imageMatchesSignature(bytes: Buffer, mime: string): boolean {
  switch (mime) {
    case 'image/png':
      return bytes.length > 8 && bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47
    case 'image/jpeg':
      return bytes.length > 3 && bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff
    case 'image/gif':
      return bytes.length > 6 && bytes.subarray(0, 4).toString('ascii') === 'GIF8'
    case 'image/webp':
      return bytes.length > 12 && bytes.subarray(0, 4).toString('ascii') === 'RIFF' && bytes.subarray(8, 12).toString('ascii') === 'WEBP'
    default:
      return false
  }
}

function recordOf(value: unknown): Record<string, unknown> {
  return value && typeof value === 'object' && !Array.isArray(value) ? (value as Record<string, unknown>) : {}
}

function textField(record: Record<string, unknown>, key: string): string {
  const value = record[key]
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Searches Openverse for openly licensed food photos. Network failures are
 * reported as a user-facing error; the rest of the POS stays offline-first.
 */
export async function searchMenuImages(queryInput: unknown): Promise<MenuImageSearchResult[]> {
  if (typeof queryInput !== 'string') {
    throw new AppError('VALIDATION_ERROR', 'Enter what you want to search for.')
  }
  const query = queryInput.trim()
  if (query.length < 2) {
    throw new AppError('VALIDATION_ERROR', 'Enter at least 2 characters to search images.')
  }
  if (query.length > MAX_QUERY_LENGTH) {
    throw new AppError('VALIDATION_ERROR', `Search text must be ${MAX_QUERY_LENGTH} characters or fewer.`)
  }

  const url = new URL(OPENVERSE_ENDPOINT)
  url.searchParams.set('q', query)
  url.searchParams.set('license', ALLOWED_LICENSES)
  url.searchParams.set('page_size', String(SEARCH_PAGE_SIZE))
  url.searchParams.set('mature', 'false')

  let response: Response
  try {
    response = await fetch(url, {
      headers: { 'User-Agent': USER_AGENT, Accept: 'application/json' },
      signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
    })
  } catch {
    throw new AppError('NETWORK_ERROR', 'Image search needs an internet connection. Check the connection and try again.')
  }
  if (!response.ok) {
    throw new AppError('NETWORK_ERROR', 'Image search is unavailable right now. Try again in a moment.')
  }

  let payload: Record<string, unknown>
  try {
    payload = recordOf(await response.json())
  } catch {
    throw new AppError('NETWORK_ERROR', 'Image search returned an unexpected response.')
  }
  const results = Array.isArray(payload.results) ? payload.results : []
  const seen = new Set<string>()
  const images: MenuImageSearchResult[] = []
  for (const entry of results) {
    const record = recordOf(entry)
    const imageUrl = httpsUrl(record.url)
    const thumbnailUrl = httpsUrl(record.thumbnail)
    const id = textField(record, 'id')
    const licenseKey = textField(record, 'license').toLowerCase()
    if (!id || !imageUrl || !thumbnailUrl || !ALLOWED_LICENSE_KEYS.has(licenseKey) || seen.has(id)) continue
    seen.add(id)
    images.push({
      id,
      title: textField(record, 'title') || 'Untitled image',
      thumbnailUrl,
      imageUrl,
      license: licenseKey.toUpperCase(),
      licenseVersion: textField(record, 'license_version'),
      creator: textField(record, 'creator') || 'Unknown creator',
      landingUrl: httpsUrl(record.foreign_landing_url),
      source: textField(record, 'source') || 'Openverse',
    })
  }
  return images
}

async function readLimitedBody(response: Response): Promise<Buffer> {
  if (!response.body) {
    const buffer = Buffer.from(await response.arrayBuffer())
    if (buffer.length > MAX_IMAGE_BYTES) {
      throw new AppError('VALIDATION_ERROR', 'Image must be under 2MB.')
    }
    return buffer
  }
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    if (!value) continue
    total += value.byteLength
    if (total > MAX_IMAGE_BYTES) {
      await reader.cancel().catch(() => undefined)
      throw new AppError('VALIDATION_ERROR', 'Image must be under 2MB.')
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk)))
}

async function downloadImage(rawUrl: string): Promise<{ bytes: Buffer; mime: string }> {
  let current = await assertPublicHttpsUrl(rawUrl)

  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    let response: Response
    try {
      response = await fetch(current, {
        redirect: 'manual',
        headers: { 'User-Agent': USER_AGENT, Accept: 'image/png,image/jpeg,image/webp,image/gif' },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      })
    } catch {
      throw new AppError('NETWORK_ERROR', 'Unable to download the image. Check your internet connection and try again.')
    }

    if (response.status >= 300 && response.status < 400) {
      const location = response.headers.get('location')
      if (!location) throw new AppError('VALIDATION_ERROR', 'The image link is not valid.')
      await response.body?.cancel().catch(() => undefined)
      current = await assertPublicHttpsUrl(new URL(location, current).toString())
      continue
    }
    if (!response.ok) {
      await response.body?.cancel().catch(() => undefined)
      throw new AppError('NETWORK_ERROR', 'The image could not be downloaded from its source.')
    }

    const contentType = (response.headers.get('content-type') ?? '').split(';')[0].trim().toLowerCase()
    const mime = contentType === 'image/jpg' ? 'image/jpeg' : contentType
    if (!Object.prototype.hasOwnProperty.call(SUPPORTED_MIME, mime)) {
      await response.body?.cancel().catch(() => undefined)
      throw new AppError('VALIDATION_ERROR', 'The selected link is not a supported image (PNG, JPEG, WEBP or GIF).')
    }

    const declaredLength = Number(response.headers.get('content-length') ?? '')
    if (Number.isFinite(declaredLength) && declaredLength > MAX_IMAGE_BYTES) {
      await response.body?.cancel().catch(() => undefined)
      throw new AppError('VALIDATION_ERROR', 'Image must be under 2MB.')
    }

    let bytes: Buffer
    try {
      bytes = await readLimitedBody(response)
    } catch (cause) {
      if (cause instanceof AppError) throw cause
      throw new AppError('NETWORK_ERROR', 'Unable to download the image. Check your internet connection and try again.')
    }
    if (bytes.length === 0) {
      throw new AppError('VALIDATION_ERROR', 'The downloaded image file is empty.')
    }
    if (bytes.length > MAX_IMAGE_BYTES) {
      throw new AppError('VALIDATION_ERROR', 'Image must be under 2MB.')
    }
    if (!imageMatchesSignature(bytes, mime)) {
      throw new AppError('VALIDATION_ERROR', 'The downloaded file is not a valid image.')
    }
    return { bytes, mime }
  }

  throw new AppError('VALIDATION_ERROR', 'The image link redirected too many times.')
}

/**
 * Downloads an online image into memory and returns it as a data URL. The
 * renderer previews it before saving; saving stores it on this branch's disk.
 */
export async function fetchMenuImage(urlInput: unknown): Promise<MenuImageFetchResult> {
  if (typeof urlInput !== 'string' || !urlInput.trim()) {
    throw new AppError('VALIDATION_ERROR', 'Choose an image to download.')
  }
  if (urlInput.length > 2000) {
    throw new AppError('VALIDATION_ERROR', 'The image address is too long.')
  }
  const { bytes, mime } = await downloadImage(urlInput.trim())
  return {
    dataUrl: `data:${mime};base64,${bytes.toString('base64')}`,
    mime,
    bytes: bytes.length,
  }
}
