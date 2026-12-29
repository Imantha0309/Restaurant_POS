/** Category-based SKU prefix: "hot-dishes" -> HD, "dessert" -> DES. */
export function productCodePrefix(categoryKey: string): string {
  const words = categoryKey.toLowerCase().split(/[^a-z0-9]+/).filter(Boolean)
  if (words.length === 0) return 'MN'
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase()
  return words.map((word) => word[0]).join('').slice(0, 4).toUpperCase()
}

/**
 * Suggests the next free code for a category from the codes already on screen.
 * The main process re-checks uniqueness inside the save transaction.
 */
export function suggestProductCode(categoryKey: string, existingCodes: Iterable<string>): string {
  const prefix = productCodePrefix(categoryKey)
  const pattern = new RegExp(`^${prefix}-(\\d+)$`)
  const taken = new Set<string>()
  let max = 0
  for (const raw of existingCodes) {
    const code = raw.trim().toUpperCase()
    taken.add(code)
    const match = pattern.exec(code)
    if (match) max = Math.max(max, Number(match[1]))
  }
  let next = max + 1
  let code = `${prefix}-${String(next).padStart(3, '0')}`
  while (taken.has(code)) {
    next += 1
    code = `${prefix}-${String(next).padStart(3, '0')}`
  }
  return code
}
