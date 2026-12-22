/**
 * QR Code decoder: decodes QR codes from image data (e.g. camera frames).
 *
 * Implements finder pattern detection, module sampling, Reed-Solomon error
 * correction, and alphanumeric data extraction per ISO/IEC 18004.
 */

import {
  rsDecode,
  ALPHANUMERIC_CHARS,
} from './qr-util'

interface Point {
  x: number
  y: number
}

interface FinderPattern {
  center: Point
  size: number
  moduleSize: number
}

interface DecodeResult {
  text: string
  success: boolean
  error?: string
}

/** Convert ImageData to grayscale (Uint8Array). */
function toGrayscale(data: Uint8ClampedArray, width: number, height: number): Uint8Array {
  const gray = new Uint8Array(width * height)
  for (let i = 0, j = 0; i < width * height; i++, j += 4) {
    // Standard luminance formula
    gray[i] = (data[j] * 299 + data[j + 1] * 587 + data[j + 2] * 114) / 1000
  }
  return gray
}

/** Binarize grayscale using a simple adaptive threshold (local mean). */
function binarize(
  gray: Uint8Array,
  width: number,
  height: number,
): Uint8Array {
  const binary = new Uint8Array(width * height)
  const radius = 15
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let sum = 0
      let count = 0
      for (let dy = -radius; dy <= radius; dy++) {
        const ny = y + dy
        if (ny < 0 || ny >= height) continue
        for (let dx = -radius; dx <= radius; dx++) {
          const nx = x + dx
          if (nx < 0 || nx >= width) continue
          sum += gray[ny * width + nx]
          count++
        }
      }
      const threshold = sum / count
      binary[y * width + x] = gray[y * width + x] < threshold ? 1 : 0
    }
  }
  return binary
}

/** Find sequences of 1:1:3:1:1 in a row of binary data. */
function findRatioPattern(
  row: Uint8Array,
  startX: number,
  endX: number,
): number[] | null {
  const stateCounts = new Uint8Array(5)
  let i = startX
  let state = 0

  // Skip leading light pixels
  while (i < endX && row[i] === 0) i++

  for (; i < endX; i++) {
    if (row[i] === 1) {
      if (state === 1) { // transitioning from light to dark
        stateCounts[state]++
        state++
      } else if (state === 0 || state === 2 || state === 4) {
        stateCounts[state]++
      } else {
        // Unexpected transition
        stateCounts[0] = stateCounts[2]
        stateCounts[1] = stateCounts[3]
        stateCounts[2] = stateCounts[4]
        stateCounts[3] = 1
        stateCounts[4] = 0
        state = 3
      }
    } else {
      if (state === 0) {
        stateCounts[0]++
      } else if (state === 1 || state === 3) {
        stateCounts[state]++
        state++
      } else {
        stateCounts[0] = stateCounts[2]
        stateCounts[1] = stateCounts[3]
        stateCounts[2] = stateCounts[4]
        stateCounts[3] = 1
        stateCounts[4] = 0
        state = 3
      }
    }
  }
  stateCounts[4]++ // count last run

  // Check if we found 5 runs matching 1:1:3:1:1
  if (state !== 4) return null

  const total = stateCounts[0] + stateCounts[1] + stateCounts[2] + stateCounts[3] + stateCounts[4]
  if (total < 7) return null

  const expected = [1, 1, 3, 1, 1]
  let matched = true
  for (let k = 0; k < 5; k++) {
    const ratio = stateCounts[k] / total
    const expRatio = expected[k] / 7
    if (Math.abs(ratio - expRatio) > 0.3) { matched = false; break }
  }
  if (!matched) return null

  // Center of the pattern
  const center = i - stateCounts[4] - stateCounts[3] / 2 - stateCounts[2] / 2
  return [center, total / 7]
}

/** Scan rows for vertical finder pattern candidates. */
function findVerticalFinderPattern(
  binary: Uint8Array,
  width: number,
  height: number,
): FinderPattern[] {
  const patterns: FinderPattern[] = []
  const scanned = new Set<string>()

  for (let y = 0; y < height; y++) {
    const rowStart = y * width
    for (let x = 0; x < width; x++) {
      // Only scan dark pixels as potential starts
      if (binary[rowStart + x] === 0) continue

      const result = findRatioPattern(binary.subarray(rowStart + x), 0, width - x)
      if (!result) continue

      const [centerX, moduleSize] = result
      const absX = x + centerX

      // Check vertical ratio through this center
      const verticalResult = findVerticalRatio(binary, width, absX, y, height)
      if (!verticalResult) continue

      const [centerY, verticalModuleSize] = verticalResult
      const key = `${Math.round(absX)},${Math.round(centerY)}`
      if (scanned.has(key)) continue
      scanned.add(key)

      // Verify module sizes match
      if (Math.abs(moduleSize - verticalModuleSize) / moduleSize > 0.3) continue

      patterns.push({
        center: { x: absX, y: centerY },
        size: moduleSize,
        moduleSize,
      })
    }
  }
  return patterns
}

/** Check vertical 1:1:3:1:1 ratio at column x around row y. */
function findVerticalRatio(
  binary: Uint8Array,
  width: number,
  x: number,
  y: number,
  height: number,
): [number, number] | null {
  const stateCounts = new Uint8Array(5)
  let state = 0
  let i = y

  // Skip leading light
  while (i >= 0 && binary[i * width] === 0) i--
  // Actually let's scan forward from y
  i = y
  while (i < height && binary[i * width + x] === 0) i++

  for (; i < height; i++) {
    const val = binary[i * width + x]
    if (val === 1) {
      if (state === 1) { stateCounts[state]++; state++ }
      else if (state === 0 || state === 2 || state === 4) { stateCounts[state]++ }
      else {
        stateCounts[0] = stateCounts[2]
        stateCounts[1] = stateCounts[3]
        stateCounts[2] = stateCounts[4]
        stateCounts[3] = 1
        stateCounts[4] = 0
        state = 3
      }
    } else {
      if (state === 0) { stateCounts[0]++ }
      else if (state === 1 || state === 3) { stateCounts[state]++; state++ }
      else {
        stateCounts[0] = stateCounts[2]
        stateCounts[1] = stateCounts[3]
        stateCounts[2] = stateCounts[4]
        stateCounts[3] = 1
        stateCounts[4] = 0
        state = 3
      }
    }
  }
  stateCounts[4]++

  if (state !== 4) return null
  const total = stateCounts.reduce((a, b) => a + b, 0)
  if (total < 7) return null

  const expected = [1, 1, 3, 1, 1]
  for (let k = 0; k < 5; k++) {
    const ratio = stateCounts[k] / total
    const expRatio = expected[k] / 7
    if (Math.abs(ratio - expRatio) > 0.3) return null
  }

  const centerY = i - stateCounts[4] - stateCounts[3] / 2 - stateCounts[2] / 2
  return [centerY, total / 7]
}

/** Group three finder patterns into a QR code (top-left, top-right, bottom-left). */
function groupFinderPatterns(patterns: FinderPattern[]): FinderPattern[] | null {
  if (patterns.length < 3) return null

  // Sort by module size
  patterns.sort((a, b) => a.moduleSize - b.moduleSize)

  // Try combinations of 3 patterns
  for (let i = 0; i < patterns.length; i++) {
    for (let j = i + 1; j < patterns.length; j++) {
      for (let k = j + 1; k < patterns.length; k++) {
        const p1 = patterns[i]
        const p2 = patterns[j]
        const p3 = patterns[k]

        // Check distances: the three corners should form a right triangle
        // with two shorter sides roughly equal and one longer (hypotenuse)
        const d12 = dist(p1.center, p2.center)
        const d13 = dist(p1.center, p3.center)
        const d23 = dist(p2.center, p3.center)

        const dists = [d12, d13, d23].sort((a, b) => a - b)
        const hyp = dists[2]
        const leg1 = dists[0]
        const leg2 = dists[1]

        // Legs should be roughly equal
        if (leg1 === 0 || Math.abs(leg1 - leg2) / leg1 > 0.3) continue
        // Hypotenuse should be ~sqrt(2) * leg
        const expectedHyp = Math.sqrt(2) * leg1
        if (Math.abs(hyp - expectedHyp) / expectedHyp > 0.2) continue

        // Module sizes should be similar
        const avgSize = (p1.moduleSize + p2.moduleSize + p3.moduleSize) / 3
        if (
          Math.abs(p1.moduleSize - avgSize) / avgSize > 0.2 ||
          Math.abs(p2.moduleSize - avgSize) / avgSize > 0.2 ||
          Math.abs(p3.moduleSize - avgSize) / avgSize > 0.2
        ) {
          continue
        }

        // Determine which is top-left (the one at the intersection of legs)
        // Top-left is the one that has the shortest distance to the other two
        const dP1 = d12 + d13
        const dP2 = d12 + d23
        const dP3 = d13 + d23
        let topLeft: FinderPattern, topRight: FinderPattern, bottomLeft: FinderPattern

        if (dP1 <= dP2 && dP1 <= dP3) {
          topLeft = p1
          // The one further from topLeft is top-right (smaller y), other is bottom-left
          if (dist(topLeft.center, p2.center) > dist(topLeft.center, p3.center)) {
            topRight = p2
            bottomLeft = p3
          } else {
            topRight = p3
            bottomLeft = p2
          }
        } else if (dP2 <= dP3) {
          topLeft = p2
          if (dist(topLeft.center, p1.center) > dist(topLeft.center, p3.center)) {
            topRight = p1
            bottomLeft = p3
          } else {
            topRight = p3
            bottomLeft = p1
          }
        } else {
          topLeft = p3
          if (dist(topLeft.center, p1.center) > dist(topLeft.center, p2.center)) {
            topRight = p1
            bottomLeft = p2
          } else {
            topRight = p2
            bottomLeft = p1
          }
        }

        return [topLeft, topRight, bottomLeft]
      }
    }
  }
  return null
}

function dist(a: Point, b: Point): number {
  return Math.sqrt((a.x - b.x) ** 2 + (a.y - b.y) ** 2)
}

/** Sample a module from the binary image using perspective transform from finder patterns. */
function sampleModule(
  binary: Uint8Array,
  width: number,
  height: number,
  topLeft: FinderPattern,
  topRight: FinderPattern,
  bottomLeft: FinderPattern,
  _moduleSize: number,
  version: number,
  x: number,
  y: number,
): boolean {
  const size = matrixSizeForVersion(version)

  // Compute center of module (x, y) using perspective from the three finder centers
  // The finder centers are at the centers of their respective finder patterns
  // Module (x,y) in QR matrix maps to image coordinates via perspective transform

  // Simplified affine transform (assumes no significant perspective distortion):
  // The QR code is roughly a square in the image
  const tl = topLeft.center
  const tr = topRight.center
  const bl = bottomLeft.center

  // Compute the image coordinates of module (x,y)
  // Use bilinear interpolation from the three corners
  // Module positions in QR matrix: topLeft finder is at (3,3), topRight at (size-4, 3), bottomLeft at (3, size-4)
  // We compute the perspective transform mapping matrix coords to image coords

  // Simple approach: use the three finder centers to build an affine transform
  // This works well for minimal perspective distortion

  // In matrix coordinates:
  // Top-left finder center: (3, 3)
  // Top-right finder center: (size - 4, 3)
  // Bottom-left finder center: (3, size - 4)

  // In image coordinates:
  // tl, tr, bl

  // Affine transform: x_img = a*x_mat + b*y_mat + c, y_img = d*x_mat + e*y_mat + f
  const matX1 = 3
  const matY1 = 3
  const matX2 = size - 4
  const matY2 = 3
  const matX3 = 3
  const matY3 = size - 4

  // Solve for the affine transform
  // x_img = a*x_mat + b*y_mat + c
  // y_img = d*x_mat + e*y_mat + f
  const det = (matX2 - matX1) * (matY3 - matY1) - (matX3 - matX1) * (matY2 - matY1)
  if (Math.abs(det) < 0.001) return false

  const a = ((tl.x - tr.x) * (matY3 - matY1) - (tl.x - bl.x) * (matY2 - matY1)) / det
  const b = ((matX2 - matX1) * (tl.x - bl.x) - (matX3 - matX1) * (tl.x - tr.x)) / det
  const cx = tl.x - a * matX1 - b * matY1

  const d = ((tl.y - tr.y) * (matY3 - matY1) - (tl.y - bl.y) * (matY2 - matY1)) / det
  const e = ((matX2 - matX1) * (tl.y - bl.y) - (matX3 - matX1) * (tl.y - tr.y)) / det
  const cy = tl.y - d * matX1 - e * matY1

  const imgX = a * x + b * y + cx
  const imgY = d * x + e * y + cy

  const ix = Math.round(imgX)
  const iy = Math.round(imgY)

  if (ix < 0 || ix >= width || iy < 0 || iy >= height) return false

  return binary[iy * width + ix] === 1
}

/** Extract format info from the QR matrix around finder patterns. */
function extractFormatInfo(
  binary: Uint8Array,
  width: number,
  height: number,
  topLeft: FinderPattern,
  topRight: FinderPattern,
  bottomLeft: FinderPattern,
  moduleSize: number,
  version: number,
): { ecLevel: string; maskPattern: number } | null {
  const size = matrixSizeForVersion(version)

  // Format info is located around the finder patterns:
  // Around top-left: (8,0)-(8,8) horizontal, (0,8)-(8,8) vertical
  // Around top-right: (size-1..size-8, 8) horizontal
  // Around bottom-left: (8, size-1..size-8) vertical

  // We sample from the top-left area (around column/row 8)
  const samplePoints: [number, number][] = []
  // Horizontal: (x, 8) for x in 0..8
  for (let x = 0; x < 9; x++) samplePoints.push([x, 8])
  // Vertical: (8, y) for y in 0..7 (excluding (8,8) which is already covered)
  for (let y = 0; y < 8; y++) samplePoints.push([8, y])

  const bits: number[] = []
  for (const [mx, my] of samplePoints) {
    const val = sampleModule(binary, width, height, topLeft, topRight, bottomLeft, moduleSize, version, mx, my)
    bits.push(val ? 1 : 0)
  }

  // 15 bits total
  if (bits.length < 15) return null

  // Reconstruct the 15-bit format info (LSB first in QR)
  let formatValue = 0
  for (let i = 0; i < 15; i++) {
    formatValue |= (bits[i] << i)
  }

  // XOR with mask pattern (format info is XORed with 0x5412)
  const masked = formatValue ^ 0x5412

  // Compute generator polynomial division to check
  const gen = 0x537
  let value = masked
  for (let i = 14; i >= 10; i--) {
    if ((value >> i) & 1) {
      value ^= gen << (i - 10)
    }
  }
  if (value !== 0) {
    // Try alternative: maybe bits are reversed
    // Try reading from top-right instead
    const altBits: number[] = []
    for (let x = size - 1; x >= size - 8; x--) {
      altBits.push(sampleModule(binary, width, height, topLeft, topRight, bottomLeft, moduleSize, version, x, 8) ? 1 : 0)
    }
    for (let y = size - 8; y < size; y++) {
      altBits.push(sampleModule(binary, width, height, topLeft, topRight, bottomLeft, moduleSize, version, 8, y) ? 1 : 0)
    }
    if (altBits.length >= 15) {
      let altValue = 0
      for (let i = 0; i < 15; i++) {
        altValue |= (altBits[i] << i)
      }
      const maskedAlt = altValue ^ 0x5412
      let v = maskedAlt
      for (let i = 14; i >= 10; i--) {
        if ((v >> i) & 1) v ^= gen << (i - 10)
      }
      if (v !== 0) return null
    } else {
      return null
    }
  }

  // Extract EC level (bits 1-2) and mask pattern (bits 3-5)
  // Format info: [ec_level(2 bits)] [mask_pattern(3 bits)] [ecc(10 bits)]
  const ecBits = (formatValue >> 3) & 0b11
  const maskBits = formatValue & 0b111

  const ecLevelMap: Record<number, string> = { 1: 'L', 0: 'M', 3: 'Q', 2: 'H' }
  const ecLevel = ecLevelMap[ecBits]
  if (!ecLevel) return null

  return { ecLevel, maskPattern: maskBits }
}

/** Read data codewords from the QR matrix using the zigzag pattern. */
function readDataCodewords(
  binary: Uint8Array,
  width: number,
  height: number,
  topLeft: FinderPattern,
  topRight: FinderPattern,
  bottomLeft: FinderPattern,
  moduleSize: number,
  version: number,
  dataCodewords: number,
  ecCodewordsPerBlock: number,
  blockCount1: number,
  _blockSize1: number,
  blockCount2: number,
  _blockSize2: number,
): number[] | null {
  const size = matrixSizeForVersion(version)
  const bits: number[] = []

  let direction = -1
  let x = size - 1

  const totalBits = (dataCodewords + ecCodewordsPerBlock * (blockCount1 + blockCount2)) * 8

  // Skip format info modules around finder patterns
  const skipModules = new Set<string>()
  const fmtSkip = [8, 0, 1, 2, 3, 4, 5, 6, 7]
  for (const m of fmtSkip) {
    skipModules.add(`${m},8`)
    skipModules.add(`${8},${m}`)
  }

  while (x >= 0 && bits.length < totalBits) {
    for (let col = 0; col < 2; col++) {
      const cx = x - col
      if (cx < 0) break
      const colYs = direction === -1
        ? Array.from({ length: size }, (_, i) => size - 1 - i)
        : Array.from({ length: size }, (_, i) => i)
      for (const cy of colYs) {
        const key = `${cx},${cy}`
        if (skipModules.has(key)) continue
        if (bits.length >= totalBits) break
        const val = sampleModule(binary, width, height, topLeft, topRight, bottomLeft, moduleSize, version, cx, cy)
        bits.push(val ? 1 : 0)
      }
    }
    x -= 2
    direction *= -1
    if (x === 6) x -= 1
  }

  if (bits.length < totalBits) return null

  // Convert bits to codewords
  const codewords: number[] = []
  for (let i = 0; i < bits.length; i += 8) {
    let byte = 0
    for (let j = 0; j < 8; j++) {
      byte = (byte << 1) | (bits[i + j] ?? 0)
    }
    codewords.push(byte)
  }
  return codewords
}

/** Deinterleave codewords from blocks. */
function deinterleaveCodewords(
  codewords: number[],
  ecCodewordsPerBlock: number,
  blockCount1: number,
  blockSize1: number,
  blockCount2: number,
  blockSize2: number,
): number[] {
  const result: number[] = []
  const maxDataLen = Math.max(blockSize1, blockSize2)

  // Data codewords (interleaved)
  let idx = 0
  for (let i = 0; i < maxDataLen; i++) {
    for (let b = 0; b < blockCount1; b++) {
      if (i < blockSize1) {
        result.push(codewords[idx])
        idx++
      }
    }
    for (let b = 0; b < blockCount2; b++) {
      if (i < blockSize2) {
        result.push(codewords[idx])
        idx++
      }
    }
  }

  // ECC codewords (interleaved)
  for (let i = 0; i < ecCodewordsPerBlock; i++) {
    for (let b = 0; b < blockCount1 + blockCount2; b++) {
      if (idx < codewords.length) {
        result.push(codewords[idx])
        idx++
      }
    }
  }

  return result
}

/** Decode alphanumeric data from bit stream. */
function decodeAlphanumericFromBits(bits: number[]): string {
  let result = ''
  let i = 0
  while (i + 11 <= bits.length) {
    const v = (bits[i] << 10) | (bits[i + 1] << 9) | (bits[i + 2] << 8) |
              (bits[i + 3] << 7) | (bits[i + 4] << 6) | (bits[i + 5] << 5) |
              (bits[i + 6] << 4) | (bits[i + 7] << 3) | (bits[i + 8] << 2) |
              (bits[i + 9] << 1) | bits[i + 10]
    const c1 = ALPHANUMERIC_CHARS[Math.floor(v / 45)]
    const c2 = ALPHANUMERIC_CHARS[v % 45]
    result += c1
    result += c2
    i += 11
  }
  if (i + 6 <= bits.length) {
    const v = (bits[i] << 5) | (bits[i + 1] << 4) | (bits[i + 2] << 3) |
              (bits[i + 3] << 2) | (bits[i + 4] << 1) | bits[i + 5]
    result += ALPHANUMERIC_CHARS[v]
  }
  return result
}

/** Version info table (same as encoder, needed for decoding). */
interface VersionInfo {
  version: number
  totalCodewords: number
  ecCodewords: number
  dataCodewords: number
  ecBlocks: number
  blockSize1: number
  blockSize2: number
  blockCount1: number
  blockCount2: number
}

const VERSION_TABLE: VersionInfo[] = [
  { version: 1, totalCodewords: 26, ecCodewords: 10, dataCodewords: 16, ecBlocks: 1, blockSize1: 16, blockSize2: 0, blockCount1: 1, blockCount2: 0 },
  { version: 2, totalCodewords: 44, ecCodewords: 16, dataCodewords: 28, ecBlocks: 1, blockSize1: 28, blockSize2: 0, blockCount1: 1, blockCount2: 0 },
  { version: 3, totalCodewords: 70, ecCodewords: 26, dataCodewords: 44, ecBlocks: 1, blockSize1: 44, blockSize2: 0, blockCount1: 1, blockCount2: 0 },
  { version: 4, totalCodewords: 100, ecCodewords: 36, dataCodewords: 64, ecBlocks: 1, blockSize1: 64, blockSize2: 0, blockCount1: 1, blockCount2: 0 },
  { version: 5, totalCodewords: 134, ecCodewords: 48, dataCodewords: 86, ecBlocks: 1, blockSize1: 86, blockSize2: 0, blockCount1: 1, blockCount2: 0 },
  { version: 6, totalCodewords: 172, ecCodewords: 60, dataCodewords: 112, ecBlocks: 2, blockSize1: 32, blockSize2: 0, blockCount1: 2, blockCount2: 0 },
]

export function matrixSizeForVersion(version: number): number {
  return 17 + 4 * version
}

/** Main decode function: takes ImageData and returns decoded text. */
export function decodeQRCode(
  imageData: ImageData,
): DecodeResult {
  const { data, width, height } = imageData

  try {
    const gray = toGrayscale(data, width, height)
    const binary = binarize(gray, width, height)

    const patterns = findVerticalFinderPattern(binary, width, height)
    if (patterns.length < 3) {
      return { success: false, text: '', error: 'No QR code found' }
    }

    const grouped = groupFinderPatterns(patterns)
    if (!grouped) {
      return { success: false, text: '', error: 'Could not group finder patterns' }
    }

    const [topLeft, topRight, bottomLeft] = grouped
    const moduleSize = topLeft.moduleSize

    // Estimate version from module size and image dimensions
    // QR matrix size = 17 + 4*version
    // QR code physical size = matrixSize * moduleSize
    // Use the distance between top-left and top-right finders to estimate size
    const finderDistance = dist(topLeft.center, topRight.center)
    // Finders are separated by (size - 7) modules
    const estimatedMatrixSize = finderDistance / moduleSize + 7
    let version = 1
    for (let v = 1; v <= 6; v++) {
      if (matrixSizeForVersion(v) <= estimatedMatrixSize + 2) version = v
    }

    const verInfo = VERSION_TABLE.find((v) => v.version === version)
    if (!verInfo) {
      return { success: false, text: '', error: 'Unknown QR version' }
    }

    // Extract format info
    const fmtInfo = extractFormatInfo(binary, width, height, topLeft, topRight, bottomLeft, moduleSize, version)
    if (!fmtInfo) {
      return { success: false, text: '', error: 'Could not read format info' }
    }

    // Read raw data bits from matrix
    const rawCodewords = readDataCodewords(
      binary, width, height, topLeft, topRight, bottomLeft, moduleSize, version,
      verInfo.dataCodewords, verInfo.ecCodewords,
      verInfo.blockCount1, verInfo.blockSize1, verInfo.blockCount2, verInfo.blockSize2,
    )
    if (!rawCodewords) {
      return { success: false, text: '', error: 'Could not read data modules' }
    }

    // Deinterleave
    const deinterleaved = deinterleaveCodewords(
      rawCodewords,
      verInfo.ecCodewords,
      verInfo.blockCount1, verInfo.blockSize1, verInfo.blockCount2, verInfo.blockSize2,
    )

    // Split into data + ECC per block and apply RS error correction
    const correctedData: number[] = []
    let dataIdx = 0
    for (let b = 0; b < verInfo.blockCount1; b++) {
      const block = deinterleaved.slice(dataIdx, dataIdx + verInfo.blockSize1)
      dataIdx += verInfo.blockSize1
      const ecc = deinterleaved.slice(dataIdx, dataIdx + verInfo.ecCodewords)
      dataIdx += verInfo.ecCodewords
      const combined = [...block, ...ecc]
      const decoded = rsDecode(combined, verInfo.ecCodewords)
      correctedData.push(...decoded.data)
    }
    for (let b = 0; b < verInfo.blockCount2; b++) {
      const block = deinterleaved.slice(dataIdx, dataIdx + verInfo.blockSize2)
      dataIdx += verInfo.blockSize2
      const ecc = deinterleaved.slice(dataIdx, dataIdx + verInfo.ecCodewords)
      dataIdx += verInfo.ecCodewords
      const combined = [...block, ...ecc]
      const decoded = rsDecode(combined, verInfo.ecCodewords)
      correctedData.push(...decoded.data)
    }

    // Convert corrected data to bit stream
    const bits: number[] = []
    for (const cw of correctedData) {
      for (let j = 7; j >= 0; j--) {
        bits.push((cw >> j) & 1)
      }
    }

    // Read mode indicator (first 4 bits)
    if (bits.length < 4) {
      return { success: false, text: '', error: 'No mode indicator' }
    }
    const mode = (bits[0] << 3) | (bits[1] << 2) | (bits[2] << 1) | bits[3]
    if (mode !== 0b0010) {
      // Not alphanumeric mode
      return { success: false, text: '', error: `Unsupported QR mode: ${mode}` }
    }

    // Read character count indicator (9 bits for versions 1-9)
    let bitIdx = 4
    const countBitsLen = 9
    let charCount = 0
    for (let j = 0; j < countBitsLen; j++) {
      charCount = (charCount << 1) | bits[bitIdx++]
    }

    // Decode alphanumeric data
    const text = decodeAlphanumericFromBits(bits.slice(bitIdx, bitIdx + charCount * 11 / 2 + 10))

    return { success: true, text }
  } catch (error) {
    return {
      success: false,
      text: '',
      error: error instanceof Error ? error.message : 'Decode failed',
    }
  }
}
