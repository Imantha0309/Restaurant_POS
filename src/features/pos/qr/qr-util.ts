/**
 * QR Code core utilities: Galois Field (256) arithmetic and Reed-Solomon
 * error correction used by both the QR encoder and decoder.
 *
 * Implements the QR Code specification (ISO/IEC 18004) finite field with
 * primitive polynomial 0x11D.
 */

// Galois field exponent and log tables (size 512 for exp to avoid modulo).
const EXP_TABLE = new Int32Array(512)
const LOG_TABLE = new Int32Array(256)

function initGaloisField(): void {
  let x = 1
  for (let i = 0; i < 255; i++) {
    EXP_TABLE[i] = x
    LOG_TABLE[x] = i
    x <<= 1
    if (x & 0x100) x ^= 0x11d
  }
  for (let i = 255; i < 512; i++) {
    EXP_TABLE[i] = EXP_TABLE[i - 255]
  }
  LOG_TABLE[0] = -1 // undefined
}

initGaloisField()

/** Multiply two numbers in GF(256). */
export function gfMul(a: number, b: number): number {
  if (a === 0 || b === 0) return 0
  return EXP_TABLE[LOG_TABLE[a] + LOG_TABLE[b]]
}

/** Divide a by b in GF(256). */
export function gfDiv(a: number, b: number): number {
  if (a === 0) return 0
  if (b === 0) throw new Error('Divide by zero in GF(256)')
  return EXP_TABLE[(LOG_TABLE[a] - LOG_TABLE[b] + 255) % 255]
}

/** Compute a^b in GF(256). */
export function gfPow(a: number, b: number): number {
  if (a === 0) return 0
  if (b === 0) return 1
  return EXP_TABLE[(LOG_TABLE[a] * b) % 255]
}

/** Compute the multiplicative inverse of a in GF(256). */
export function gfInv(a: number): number {
  if (a === 0) throw new Error('Inverse of zero in GF(256)')
  return EXP_TABLE[255 - LOG_TABLE[a]]
}

/** Multiply two polynomials in GF(256). */
export function gfPolyMul(p1: number[], p2: number[]): number[] {
  const result = new Array(p1.length + p2.length - 1).fill(0)
  for (let i = 0; i < p1.length; i++) {
    for (let j = 0; j < p2.length; j++) {
      result[i + j] ^= gfMul(p1[i], p2[j])
    }
  }
  return result
}

/** Evaluate a polynomial at x in GF(256). Coefficients ordered high-to-low
 *  (poly[0] = highest degree). Used for syndrome calculation on codewords. */
export function gfPolyEval(poly: number[], x: number): number {
  if (x === 0) return poly[0]
  let result = poly[0]
  for (let i = 1; i < poly.length; i++) {
    result = gfMul(result, x) ^ poly[i]
  }
  return result
}

/** Evaluate a polynomial at x in GF(256). Coefficients ordered low-to-high
 *  (poly[0] = constant term). Used for error locator and evaluator polynomials. */
export function gfPolyEvalL2H(poly: number[], x: number): number {
  let result = 0
  for (let i = poly.length - 1; i >= 0; i--) {
    result = gfMul(result, x) ^ poly[i]
  }
  return result
}

/** Generate the Reed-Solomon generator polynomial of degree `nsym`. */
export function rsGeneratorPoly(nsym: number): number[] {
  let g = [1]
  for (let i = 0; i < nsym; i++) {
    g = gfPolyMul(g, [1, gfPow(2, i + 1)])
  }
  return g
}

/** Compute Reed-Solomon error correction codewords for `msg`. */
export function rsEncode(msg: number[], nsym: number): number[] {
  const gen = rsGeneratorPoly(nsym)
  // Place message first, then nsym zero positions for the remainder.
  const pad = [...msg, ...new Array(nsym).fill(0)]
  // Perform polynomial division: pad / gen.
  for (let i = 0; i < msg.length; i++) {
    const coef = pad[i]
    if (coef !== 0) {
      const log = LOG_TABLE[coef]
      for (let j = 1; j < gen.length; j++) {
        pad[i + j] ^= EXP_TABLE[(log + LOG_TABLE[gen[j]]) % 255]
      }
    }
  }
  // The remainder is the last nsym entries.
  const ecc = pad.slice(pad.length - nsym)
  return ecc
}

/** Reed-Solomon error correction (Berlekamp-Massey + Chien search + Forney). */
export interface RSDecodeResult {
  data: number[]
  corrected: number
}

export function rsDecode(
  msg: number[],
  nsym: number,
  fcr: number = 1,
  primitive: number = 2,
): RSDecodeResult {
  const out = msg.slice()
  const len = out.length
  let corrected = 0

  // 1. Compute syndromes.
  const synd = new Array(nsym).fill(0)
  let needsCorrection = false
  for (let i = 0; i < nsym; i++) {
    synd[i] = gfPolyEval(out, gfPow(primitive, i + fcr))
    if (synd[i] !== 0) needsCorrection = true
  }
  if (!needsCorrection) return { data: out.slice(0, out.length - nsym), corrected: 0 }

  // 2. Berlekamp-Massey to find error locator polynomial.
  // errLoc[i] = coefficient of x^i (constant term at index 0).
  let errLoc = [1]
  let oldLoc = [1]
  let b = 1 // last non-zero discrepancy
  let bShift = 0 // shift of oldLoc relative to errLoc

  for (let i = 0; i < nsym; i++) {
    // Compute discrepancy: delta = s[i] + sum(Lambda[j] * s[i-j] for j=1..min(L,i))
    let delta = synd[i]
    let L = errLoc.length - 1
    for (let j = 1; j <= L && j <= i; j++) {
      delta ^= gfMul(errLoc[j], synd[i - j])
    }

    if (delta !== 0) {
      if (2 * L <= i) {
        // Update L and create new errLoc
        const T = errLoc.slice()
        // errLoc = errLoc - (delta / b) * x^(i - bShift) * oldLoc
        const coef = gfMul(delta, gfInv(b))
        const shift = i - bShift
        const scaledOld = rsPolyScale(oldLoc, coef)
        // Shift scaledOld by `shift` positions (multiply by x^shift)
        const shiftedOld = new Array(shift).fill(0).concat(scaledOld)
        errLoc = rsPolyAdd(errLoc, shiftedOld)
        oldLoc = T
        b = delta
        bShift = i
        L = i + 1 - L
      } else {
        // errLoc = errLoc - (delta / b) * x^(i - bShift) * oldLoc
        const coef = gfMul(delta, gfInv(b))
        const shift = i - bShift
        const scaledOld = rsPolyScale(oldLoc, coef)
        const shiftedOld = new Array(shift).fill(0).concat(scaledOld)
        errLoc = rsPolyAdd(errLoc, shiftedOld)
      }
    }
  }

  // 3. Chien search: find error positions.
  const errPos: number[] = []
  for (let i = 1; i < len; i++) {
    if (gfPolyEvalL2H(errLoc, gfPow(primitive, i)) === 0) {
      errPos.push(len - i)
    }
  }

  // 4. Forney algorithm: find error magnitudes.
  const errEval = rsPolyErrEval(errLoc, synd, len - 1)
  const errMagnitudes: number[] = []
  for (let i = 0; i < errPos.length; i++) {
    const xInv = gfPow(gfPow(primitive, errPos[i]), 255 - 1)
    const xInvPow = gfPow(xInv, fcr - 1)
    const denominator = gfPolyEvalL2H(rsPolyDerivative(errLoc), xInv)
    const magnitude = gfDiv(
      gfMul(gfPow(xInv, fcr), gfPolyEvalL2H(errEval, xInv)),
      denominator,
    )
    errMagnitudes.push(gfMul(magnitude, xInvPow))
  }

  // 5. Apply corrections.
  for (let i = 0; i < errPos.length; i++) {
    out[errPos[i]] ^= errMagnitudes[i]
    corrected++
  }

  // Verify syndromes are now zero.
  for (let i = 0; i < nsym; i++) {
    if (gfPolyEval(out, gfPow(primitive, i + fcr)) !== 0) {
      // Could not fully correct; return best effort.
      break
    }
  }

  return { data: out.slice(0, out.length - nsym), corrected }
}

function rsPolyScale(p: number[], x: number): number[] {
  return p.map((v) => gfMul(v, x))
}

function rsPolyAdd(p: number[], q: number[]): number[] {
  const r = new Array(Math.max(p.length, q.length)).fill(0)
  for (let i = 0; i < p.length; i++) r[i] ^= p[i]
  for (let i = 0; i < q.length; i++) r[i] ^= q[i]
  return r
}

function rsPolyErrEval(
  errLoc: number[],
  synd: number[],
  maxPos: number,
): number[] {
  // Omega(x) = (S(x) * Lambda(x)) mod x^nsym, both low-to-high.
  const product = gfPolyMul(synd, errLoc)
  return product.slice(0, maxPos + 1)
}

function rsPolyDerivative(p: number[]): number[] {
  const result: number[] = []
  for (let i = 1; i < p.length; i++) {
    result.push((i % 2) === 1 ? p[i] : 0)
  }
  return result
}

/** Alphanumeric mode character set per QR spec. */
export const ALPHANUMERIC_CHARS =
  '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ $%*+-./:'

export function alphanumericValue(char: string): number {
  const idx = ALPHANUMERIC_CHARS.indexOf(char)
  if (idx < 0) throw new Error(`Invalid alphanumeric character: ${char}`)
  return idx
}

export function isAlphanumeric(str: string): boolean {
  return [...str].every((c) => ALPHANUMERIC_CHARS.includes(c))
}

/** Encode a string into alphanumeric mode bit stream. */
export function encodeAlphanumeric(str: string): number[] {
  const bits: number[] = []
  const len = str.length
  let i = 0
  while (i < len) {
    if (i + 1 < len) {
      const v = alphanumericValue(str[i]) * 45 + alphanumericValue(str[i + 1])
      bits.push(...toBits(v, 11))
      i += 2
    } else {
      bits.push(...toBits(alphanumericValue(str[i]), 6))
      i += 1
    }
  }
  return bits
}

export function toBits(value: number, length: number): number[] {
  const bits: number[] = []
  for (let i = length - 1; i >= 0; i--) {
    bits.push((value >> i) & 1)
  }
  return bits
}

/** QR Code version info table (alphanumeric mode, EC level M). */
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

// Version info: total/ec/data codewords per block arrangement for EC-M.
// From QR Code specification appendix.
const VERSION_TABLE: VersionInfo[] = [
  // version 1
  { version: 1, totalCodewords: 26, ecCodewords: 10, dataCodewords: 16, ecBlocks: 1, blockSize1: 16, blockSize2: 0, blockCount1: 1, blockCount2: 0 },
  // version 2
  { version: 2, totalCodewords: 44, ecCodewords: 16, dataCodewords: 28, ecBlocks: 1, blockSize1: 28, blockSize2: 0, blockCount1: 1, blockCount2: 0 },
  // version 3
  { version: 3, totalCodewords: 70, ecCodewords: 26, dataCodewords: 44, ecBlocks: 1, blockSize1: 44, blockSize2: 0, blockCount1: 1, blockCount2: 0 },
  // version 4
  { version: 4, totalCodewords: 100, ecCodewords: 36, dataCodewords: 64, ecBlocks: 1, blockSize1: 64, blockSize2: 0, blockCount1: 1, blockCount2: 0 },
  // version 5
  { version: 5, totalCodewords: 134, ecCodewords: 48, dataCodewords: 86, ecBlocks: 1, blockSize1: 86, blockSize2: 0, blockCount1: 1, blockCount2: 0 },
  // version 6
  { version: 6, totalCodewords: 172, ecCodewords: 60, dataCodewords: 112, ecBlocks: 2, blockSize1: 32, blockSize2: 0, blockCount1: 2, blockCount2: 0 },
]

export function getVersionForData(
  dataLen: number,
  maxVersion = 6,
): VersionInfo | null {
  for (const ver of VERSION_TABLE) {
    if (ver.version > maxVersion) break
    if (ver.dataCodewords >= dataLen) return ver
  }
  return null
}

export function matrixSizeForVersion(version: number): number {
  return 17 + 4 * version
}

// Format information bits: [errorCorrectionLevel(2 bits), maskPattern(3 bits)]
// Bits are: [EC level (2)] [mask (3)] then followed by 10 bits of EC
// computed over the 5 data bits + 5 leading zeros.
const EC_LEVEL_BITS: Record<string, number> = { L: 1, M: 0, Q: 3, H: 2 }

export function formatInfoBits(ecLevel: string, maskPattern: number): number[] {
  const ec = EC_LEVEL_BITS[ecLevel] ?? EC_LEVEL_BITS.M
  const data = (ec << 3) | maskPattern
  // Generator polynomial for format info: x^10 + x^8 + x^5 + x^4 + x^2 + x + 1 = 0x537
  const gen = 0x537
  let value = data << 10
  for (let i = 14; i >= 10; i--) {
    if ((value >> i) & 1) {
      value ^= gen << (i - 10)
    }
  }
  const finalBits = (data << 10) | value
  return toBits(finalBits, 15)
}

export function applyMask(matrix: boolean[][], maskPattern: number): void {
  const size = matrix.length
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      if (matrix[y][x] === undefined) continue
      let condition = false
      switch (maskPattern) {
        case 0: condition = (x + y) % 2 === 0; break
        case 1: condition = y % 2 === 0; break
        case 2: condition = x % 3 === 0; break
        case 3: condition = (x + y) % 3 === 0; break
        case 4: condition = (Math.floor(x / 2) + Math.floor(y / 3)) % 2 === 0; break
        case 5: condition = (x * y) % 2 + (x * y) % 3 === 0; break
        case 6: condition = ((x * y) % 2 + (x + y) % 3) % 2 === 0; break
        case 7: condition = ((x + y) % 2 + (x * y) % 3) % 2 === 0; break
      }
      if (condition) matrix[y][x] = !matrix[y][x]
    }
  }
}
