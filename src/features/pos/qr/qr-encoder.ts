/**
 * QR Code encoder: builds a QR matrix from alphanumeric data.
 *
 * Supports QR Code versions 1-6 with alphanumeric encoding and error
 * correction level M. Outputs a boolean matrix (true = dark module) that
 * can be rendered as SVG or bitmap.
 */

import {
  encodeAlphanumeric,
  isAlphanumeric,
  toBits,
  getVersionForData,
  matrixSizeForVersion,
  rsEncode,
  formatInfoBits,
  applyMask,
} from './qr-util'

function createMatrix(size: number): (boolean | undefined)[][] {
  return Array.from({ length: size }, () => Array(size).fill(undefined))
}

/** Place a finder pattern (7x7) at (topLeftX, topLeftY). */
function placeFinderPattern(matrix: (boolean | undefined)[][], x: number, y: number): void {
  const pattern = [
    [1, 1, 1, 1, 1, 1, 1],
    [1, 0, 0, 0, 0, 0, 1],
    [1, 0, 1, 1, 1, 0, 1],
    [1, 0, 1, 1, 1, 0, 1],
    [1, 0, 1, 1, 1, 0, 1],
    [1, 0, 0, 0, 0, 0, 1],
    [1, 1, 1, 1, 1, 1, 1],
  ]
  for (let dy = 0; dy < 7; dy++) {
    for (let dx = 0; dx < 7; dx++) {
      matrix[y + dy][x + dx] = pattern[dy][dx] === 1
    }
  }
}

/** Place an alignment pattern (5x5) at (centerX, centerY). */
function placeAlignmentPattern(
  matrix: (boolean | undefined)[][],
  x: number,
  y: number,
): void {
  const pattern = [
    [1, 1, 1, 1, 1],
    [1, 0, 0, 0, 1],
    [1, 0, 1, 0, 1],
    [1, 0, 0, 0, 1],
    [1, 1, 1, 1, 1],
  ]
  for (let dy = 0; dy < 5; dy++) {
    for (let dx = 0; dx < 5; dx++) {
      const ny = y - 2 + dy
      const nx = x - 2 + dx
      if (ny >= 0 && ny < matrix.length && nx >= 0 && nx < matrix[0].length) {
        matrix[ny][nx] = pattern[dy][dx] === 1
      }
    }
  }
}

/** Place timing patterns (alternating dark/light) across row 6 and col 6. */
function placeTimingPatterns(matrix: (boolean | undefined)[][]): void {
  const size = matrix.length
  for (let i = 8; i < size - 8; i++) {
    const val = i % 2 === 0
    if (matrix[6][i] === undefined) matrix[6][i] = val
    if (matrix[i][6] === undefined) matrix[i][6] = val
  }
}

/** Place the dark module (always at column 6, row size-8? No: row size-8? Actually (4*version+9, size-8)... let me use the correct position: version 1 puts it at (8, size-8)). */
function placeDarkModule(matrix: (boolean | undefined)[][], version: number): void {
  const size = matrix.length
  const y = 4 * version + 9
  const x = size - 8
  if (y >= 0 && y < size && x >= 0 && x < size) {
    matrix[y][x] = true
  }
}

/** Place version info for versions 7+. Not needed for versions 1-6. */
function placeVersionInfo(): void {
  // Versions 1-6 have no version info block.
  return
}

/** Place format info bits around the finder patterns. */
function placeFormatInfo(
  matrix: (boolean | undefined)[][],
  formatBits: number[],
): void {
  const size = matrix.length
  const bits = [...formatBits].reverse() // QR reads from LSB first

  // Place around top-left finder pattern (row 8, col 8 area)
  // Module (8, 0)-(8, 6): bits 0-5 (not 7), then (8,7), (8,8)
  // Module (7,8),(5,8),(4,8),(3,8),(2,8),(1,8),(0,8): bits 7-13

  // Top-left horizontal: bits 0..5 at (8,0)-(8,6)
  for (let i = 0; i < 7; i++) {
    matrix[8][i] = bits[i] === 1
  }
  // Bit 6 at (8,7)
  matrix[8][7] = bits[6] === 1
  // Bit 7 at (8,8)
  matrix[8][8] = bits[7] === 1
  // Bit 8 at (7,8)
  matrix[7][8] = bits[8] === 1
  // Bits 9..14 at (6,8)-(0,8)
  for (let i = 0; i < 6; i++) {
    matrix[6 - i][8] = bits[9 + i] === 1
  }

  // Same pattern mirrored for top-right and bottom-left finder patterns.
  // Top-right: horizontal at (size-8+1 ... size-1, 8) and vertical at (8, size-1 ... size-8+1)... 
  // Actually the standard placement:
  // - Right side: bits 0-7 at (size-1, 8) going left, bit 8 at (size-8, 8)? No...
  // Let me use the standard mirror:
  
  // Bottom-left: vertical bits at (8, size-1) going up, then horizontal
  // Top-right: horizontal bits at (size-1, 8) going left

  // Standard format info placement around top-right finder:
  // Row 8: columns size-1 down to size-7 -> bits 0..7
  // Column 8: rows size-8 down to size-1 -> bits 8..14
  for (let i = 0; i < 8; i++) {
    matrix[8][size - 1 - i] = bits[i] === 1
  }
  for (let i = 0; i < 7; i++) {
    matrix[size - 8 + i][8] = bits[8 + i] === 1
  }

  // Standard format info placement around bottom-left finder:
  // Column 8: rows size-1 down to size-7 -> bits 0..7
  // Row 8: columns size-8 down to size-1 -> bits 8..14
  for (let i = 0; i < 8; i++) {
    matrix[size - 1 - i][8] = bits[i] === 1
  }
  for (let i = 0; i < 7; i++) {
    matrix[8][size - 8 + i] = bits[8 + i] === 1
  }
}

/** Place alignment patterns for versions 2+. */
function placeAllAlignmentPatterns(matrix: (boolean | undefined)[][], version: number): void {
  const size = matrix.length
  if (version < 2) return

  // Alignment pattern positions per version (QR spec table)
  const alignPositions: Record<number, number[]> = {
    2: [6, 18],
    3: [6, 22],
    4: [6, 26],
    5: [6, 30],
    6: [6, 34],
  }
  const positions = alignPositions[version]
  if (!positions) return

  for (const py of positions) {
    for (const px of positions) {
      // Skip if overlapping with finder patterns (6,6), (6,size-7), (size-7,6)
      if (
        (px === 6 && py === 6) ||
        (px === size - 7 && py === 6) ||
        (px === 6 && py === size - 7)
      ) {
        continue
      }
      placeAlignmentPattern(matrix, px, py)
    }
  }
}

/** Convert data string to raw codewords (8-bit) for alphanumeric mode. */
function dataToCodewords(bits: number[]): number[] {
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

/** Build the complete QR matrix for a data string. */
export interface QRCodeResult {
  matrix: boolean[][]
  version: number
  size: number
  maskPattern: number
}

export function encodeQRCode(data: string): QRCodeResult {
  if (!isAlphanumeric(data)) {
    throw new Error('Only alphanumeric data is supported.')
  }
  if (data.length === 0) throw new Error('Data cannot be empty.')

  const versionInfo = getVersionForData(data.length)
  if (!versionInfo) {
    throw new Error('Data too long for QR code (max version 6).')
  }

  const version = versionInfo.version
  const size = matrixSizeForVersion(version)
  const matrix = createMatrix(size)

  // 1. Build data bit stream.
  // Mode indicator: alphanumeric = 0010 (4 bits)
  const modeBits = toBits(0b0010, 4)
  // Character count indicator: version-dependent bit length
  const countBitsLen = version <= 9 ? 9 : 0
  const countBits = toBits(data.length, countBitsLen)
  const dataBits = encodeAlphanumeric(data)
  const headerBits = [...modeBits, ...countBits, ...dataBits]

  // 2. Add terminator (up to 4 zero bits)
  let bitStream = [...headerBits]
  const capacityBits = versionInfo.dataCodewords * 8
  const remaining = capacityBits - bitStream.length
  const terminatorLen = Math.min(4, remaining)
  bitStream.push(...toBits(0, terminatorLen))

  // 3. Pad to byte boundary
  while (bitStream.length % 8 !== 0 && bitStream.length < capacityBits) {
    bitStream.push(0)
  }

  // 4. Pad with alternating pad codewords (0xEC, 0x11) to fill capacity
  while (bitStream.length < capacityBits) {
    const padWord = bitStream.length % 2 === 0 ? 0xec : 0x11
    bitStream.push(...toBits(padWord, 8))
  }

  // 5. Convert to codewords
  const codewords = dataToCodewords(bitStream)
  if (codewords.length > versionInfo.dataCodewords) {
    throw new Error('Encoded data exceeds version capacity.')
  }

  // 6. Split into blocks and compute ECC
  const { blockCount1, blockSize1, blockCount2, blockSize2, ecCodewords } = versionInfo
  const blocks: number[][] = []
  let idx = 0
  for (let b = 0; b < blockCount1; b++) {
    blocks.push(codewords.slice(idx, idx + blockSize1))
    idx += blockSize1
  }
  for (let b = 0; b < blockCount2; b++) {
    blocks.push(codewords.slice(idx, idx + blockSize2))
    idx += blockSize2
  }

  const eccPerBlock: number[][] = blocks.map((block) => rsEncode(block, ecCodewords))

  // 7. Interleave: data codewords first (block by block, byte by byte), then ECC
  const finalCodewords: number[] = []
  const maxDataLen = Math.max(blockSize1, blockSize2)
  for (let i = 0; i < maxDataLen; i++) {
    for (const block of blocks) {
      if (i < block.length) finalCodewords.push(block[i])
    }
  }
  for (const ecc of eccPerBlock) {
    finalCodewords.push(...ecc)
  }

  // 8. Convert final codewords to bit stream
  const finalBits: number[] = []
  for (const cw of finalCodewords) {
    finalBits.push(...toBits(cw, 8))
  }

  // 9. Place finder patterns
  placeFinderPattern(matrix, 0, 0)
  placeFinderPattern(matrix, size - 7, 0)
  placeFinderPattern(matrix, 0, size - 7)

  // 10. Place separators and alignment/timing/dark/version
  placeTimingPatterns(matrix)
  placeAllAlignmentPatterns(matrix, version)
  placeDarkModule(matrix, version)
  placeVersionInfo()

  // 11. Place data bits in zigzag pattern
  let bitIdx = 0
  let direction = -1 // start going up
  let x = size - 1

  while (bitIdx < finalBits.length && x >= 0) {
    // Process column pair (right column then left column)
    for (let col = 0; col < 2; col++) {
      const cx = x - col
      if (cx < 0) break
      // Vertical direction alternates
      const colYs = direction === -1
        ? Array.from({ length: size }, (_, i) => size - 1 - i)
        : Array.from({ length: size }, (_, i) => i)
      for (const cy of colYs) {
        if (matrix[cy][cx] !== undefined && matrix[cy][cx] !== false) continue
        if (matrix[cy][cx] === false) continue // skip reserved/light modules
        if (bitIdx < finalBits.length) {
          matrix[cy][cx] = finalBits[bitIdx] === 1
          bitIdx++
        }
      }
    }
    x -= 2
    direction *= -1
    // Skip timing pattern column (column 6)
    if (x === 6) x -= 1
  }

  // 12. Find best mask pattern (minimize penalty)
  let bestMask = 0
  let bestPenalty = Infinity
  let bestMatrix: boolean[][] = matrix.map((row) => row.map((v) => v ?? false))

  for (let mask = 0; mask < 8; mask++) {
    const trialMatrix = matrix.map((row) => row.map((v) => v ?? false))
    applyMask(trialMatrix, mask)
    const penalty = calculatePenalty(trialMatrix)
    if (penalty < bestPenalty) {
      bestPenalty = penalty
      bestMask = mask
      bestMatrix = trialMatrix
    }
  }

  // 13. Place format info with best mask
  const formatBits = formatInfoBits('M', bestMask)
  placeFormatInfo(bestMatrix, formatBits)

  // 14. Apply best mask to format info area too? Format info is masked too.
  // The format info bits we placed were pre-masked. Good.

  return {
    matrix: bestMatrix,
    version,
    size,
    maskPattern: bestMask,
  }
}

/** Calculate QR Code mask penalty (ISO/IEC 18004). */
function calculatePenalty(matrix: boolean[][]): number {
  const size = matrix.length
  let penalty = 0

  // Penalty 1: adjacent same color in row/col
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      // Horizontal runs
      let runX = 1
      while (x + runX < size && matrix[y][x + runX] === matrix[y][x]) runX++
      if (runX >= 5) penalty += 3 + (runX - 5)
      x += runX - 1

      // Vertical runs
      let runY = 1
      while (y + runY < size && matrix[y + runY][x] === matrix[y][x]) runY++
      if (runY >= 5) penalty += 3 + (runY - 5)
      y += runY - 1
    }
  }

  // Penalty 2: 2x2 blocks of same color
  for (let y = 0; y < size - 1; y++) {
    for (let x = 0; x < size - 1; x++) {
      const v = matrix[y][x]
      if (v === matrix[y][x + 1] && v === matrix[y + 1][x] && v === matrix[y + 1][x + 1]) {
        penalty += 3
      }
    }
  }

  // Penalty 3: finder-like pattern (1:1:3:1:1 ratio) in rows/cols
  // Simplified check: dark:light:dark:light:dark with 1:1:3:1:1 module widths
  // Pattern: dark(1), light(1), dark(3), light(1), dark(1) surrounded by light(4) on both sides
  const pattern = [1, 0, 1, 1, 1, 0, 1]
  for (let y = 0; y < size; y++) {
    for (let x = 0; x <= size - 7; x++) {
      let match = true
      for (let i = 0; i < 7; i++) {
        if ((matrix[y][x + i] ? 1 : 0) !== pattern[i]) { match = false; break }
      }
      if (match) {
        // Check surrounding light modules (4 before, 4 after)
        const beforeOk = x >= 4 && [...Array(4)].every((_, j) => matrix[y][x - 4 + j] === false)
        const afterOk = x + 7 + 3 < size && [...Array(4)].every((_, j) => matrix[y][x + 7 + j] === false)
        if ((x < 4 || beforeOk) && (x + 7 + 3 >= size || afterOk)) penalty += 40
      }
    }
  }
  for (let x = 0; x < size; x++) {
    for (let y = 0; y <= size - 7; y++) {
      let match = true
      for (let i = 0; i < 7; i++) {
        if ((matrix[y + i][x] ? 1 : 0) !== pattern[i]) { match = false; break }
      }
      if (match) {
        const beforeOk = y >= 4 && [...Array(4)].every((_, j) => matrix[y - 4 + j][x] === false)
        const afterOk = y + 7 + 3 < size && [...Array(4)].every((_, j) => matrix[y + 7 + j][x] === false)
        if ((y < 4 || beforeOk) && (y + 7 + 3 >= size || afterOk)) penalty += 40
      }
    }
  }

  // Penalty 4: proportion of dark modules
  let darkCount = 0
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (matrix[y][x]) darkCount++
    }
  }
  const ratio = darkCount / (size * size)
  const prevMultiple = Math.floor(ratio * 100 / 5) * 5
  const nextMultiple = prevMultiple + 5
  const toPrev = Math.abs(prevMultiple - 50)
  const toNext = Math.abs(nextMultiple - 50)
  penalty += 10 * Math.min(toPrev, toNext)

  return penalty
}
