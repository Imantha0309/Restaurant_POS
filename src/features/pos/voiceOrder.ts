import type { LineSelection } from './hooks/usePosOrder'
import type { Product, ProductOptionChoice, ProductSize } from './types'

export type VoiceLineStatus = 'matched' | 'needs_options' | 'ambiguous' | 'unavailable' | 'unknown'

export interface VoiceOrderLine {
  id: string
  source: string
  quantity: number
  status: VoiceLineStatus
  productId?: string
  productName?: string
  product?: Product
  candidates: Product[]
  selection?: LineSelection
  modifiers: string[]
  unitPrice?: number
  note?: string
}

export type VoiceOrderLineDraft = Omit<VoiceOrderLine, 'id'>

const MAX_VOICE_LINES = 25
const MAX_LINE_QUANTITY = 50
const MIN_MATCH_SCORE = 0.5
const AMBIGUITY_TOLERANCE = 0.1

const NUMBER_WORDS: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  six: 6,
  seven: 7,
  eight: 8,
  nine: 9,
  ten: 10,
  eleven: 11,
  twelve: 12,
  thirteen: 13,
  fourteen: 14,
  fifteen: 15,
  sixteen: 16,
  seventeen: 17,
  eighteen: 18,
  nineteen: 19,
  twenty: 20,
}

// Words that carry no product identity once leading filler and quantities are stripped.
const QUERY_STOP_WORDS = new Set([
  'with',
  'and',
  'plus',
  'please',
  'some',
  'a',
  'an',
  'the',
  'of',
  'i',
  'want',
  'would',
  'like',
  'get',
  'me',
  'can',
  'could',
  'have',
  'to',
])

const LEADING_FILLERS: RegExp[] = [
  /^please\s+/,
  /^kindly\s+/,
  /^can\s+i\s+(?:get|have|order)\s+/,
  /^could\s+i\s+(?:get|have|order)\s+/,
  /^i\s+would\s+like\s+/,
  /^id\s+like\s+/,
  /^i\s+want\s+/,
  /^i\s+need\s+/,
  /^give\s+me\s+/,
  /^get\s+me\s+/,
  /^add\s+/,
  /^order\s+/,
  /^some\s+/,
]

interface IndexedProduct {
  product: Product
  nameTokens: string[]
  codeCompact: string
  idCompact: string
}

interface ProductIndex {
  products: Product[]
  entries: IndexedProduct[]
  descriptorSequences: string[][]
}

type MatchResult =
  | { kind: 'none' }
  | { kind: 'product'; product: Product; score: number }
  | { kind: 'ambiguous'; candidates: Product[]; score: number }

interface SegmentAnalysis {
  source: string
  quantity: number
  body: string
}

function normalizeText(value: string): string {
  return value
    .toLowerCase()
    .replace(/['’]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function tokenizeAll(value: string): string[] {
  const normalized = normalizeText(value)
  return normalized ? normalized.split(' ') : []
}

function tokenizeQuery(value: string): string[] {
  return tokenizeAll(value).filter((token) => !QUERY_STOP_WORDS.has(token))
}

function normalizeCompact(value: string): string {
  return normalizeText(value).replace(/\s+/g, '')
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}

function editDistanceAtMostOne(a: string, b: string): boolean {
  if (a === b) return true
  if (Math.abs(a.length - b.length) > 1) return false
  let i = 0
  let j = 0
  let edits = 0
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i += 1
      j += 1
      continue
    }
    edits += 1
    if (edits > 1) return false
    if (a.length > b.length) i += 1
    else if (b.length > a.length) j += 1
    else {
      i += 1
      j += 1
    }
  }
  if (i < a.length || j < b.length) edits += 1
  return edits <= 1
}

function tokenMatches(queryToken: string, productToken: string): boolean {
  if (queryToken === productToken) return true
  const shorter = queryToken.length <= productToken.length ? queryToken : productToken
  const longer = queryToken.length <= productToken.length ? productToken : queryToken
  if (shorter.length >= 4 && longer.startsWith(shorter)) return true
  if (queryToken.length >= 6 && productToken.length >= 6) {
    return editDistanceAtMostOne(queryToken, productToken)
  }
  return false
}

function containsSequence(haystack: string[], needle: string[]): boolean {
  if (needle.length === 0 || needle.length > haystack.length) return false
  for (let i = 0; i <= haystack.length - needle.length; i += 1) {
    let matches = true
    for (let j = 0; j < needle.length; j += 1) {
      if (haystack[i + j] !== needle[j]) {
        matches = false
        break
      }
    }
    if (matches) return true
  }
  return false
}

function buildProductIndex(products: Product[]): ProductIndex {
  const entries: IndexedProduct[] = products.map((product) => ({
    product,
    nameTokens: tokenizeQuery(product.name),
    codeCompact: normalizeCompact(product.code),
    idCompact: normalizeCompact(product.id),
  }))

  const rawNameTokens = products.map((product) => tokenizeAll(product.name))
  const descriptorMap = new Map<string, string[]>()

  const addDescriptor = (phrase: string) => {
    const tokens = tokenizeAll(phrase).filter((token) => !QUERY_STOP_WORDS.has(token))
    if (tokens.length === 0) return
    const key = tokens.join(' ')
    if (!descriptorMap.has(key)) descriptorMap.set(key, tokens)
  }

  for (const product of products) {
    for (const modifier of product.modifiers) addDescriptor(modifier)
    for (const size of product.sizes) addDescriptor(size.name)
    for (const group of product.optionGroups) {
      for (const choice of group.choices) addDescriptor(choice.name)
    }
  }

  const descriptorSequences = [...descriptorMap.values()]
    .filter((sequence) => !rawNameTokens.some((tokens) => containsSequence(tokens, sequence)))
    .sort((a, b) => b.length - a.length)

  return { products, entries, descriptorSequences }
}

function stripDescriptorSequences(tokens: string[], sequences: string[][]): string[] {
  const result = [...tokens]
  let changed = true
  while (changed) {
    changed = false
    for (const sequence of sequences) {
      if (sequence.length === 0 || sequence.length > result.length) continue
      let removed = false
      for (let i = 0; i <= result.length - sequence.length; i += 1) {
        let matches = true
        for (let j = 0; j < sequence.length; j += 1) {
          if (result[i + j] !== sequence[j]) {
            matches = false
            break
          }
        }
        if (matches) {
          result.splice(i, sequence.length)
          removed = true
          changed = true
          break
        }
      }
      if (removed) break
    }
  }
  return result
}

function scoreTokens(queryTokens: string[], productTokens: string[]): number {
  if (queryTokens.length === 0 || productTokens.length === 0) return 0
  let matchedQuery = 0
  for (const queryToken of queryTokens) {
    if (productTokens.some((productToken) => tokenMatches(queryToken, productToken))) {
      matchedQuery += 1
    }
  }
  let matchedProduct = 0
  for (const productToken of productTokens) {
    if (queryTokens.some((queryToken) => tokenMatches(queryToken, productToken))) {
      matchedProduct += 1
    }
  }
  const queryCoverage = matchedQuery / queryTokens.length
  const productCoverage = matchedProduct / productTokens.length
  return productCoverage + 0.5 * queryCoverage
}

function matchProduct(body: string, index: ProductIndex): MatchResult {
  const rawQueryTokens = tokenizeQuery(body)
  const queryTokens = stripDescriptorSequences(rawQueryTokens, index.descriptorSequences)
  if (queryTokens.length === 0) return { kind: 'none' }
  const queryCompact = queryTokens.join('')

  const scored: Array<{ product: Product; score: number }> = []
  let bestScore = 0

  for (const entry of index.entries) {
    let score = 0
    if (entry.codeCompact.length > 0 && queryCompact === entry.codeCompact) score = Math.max(score, 3)
    if (entry.idCompact.length > 0 && queryCompact === entry.idCompact) score = Math.max(score, 2.5)
    score = Math.max(score, scoreTokens(queryTokens, entry.nameTokens))
    if (score <= 0) continue
    scored.push({ product: entry.product, score })
    if (score > bestScore) bestScore = score
  }

  if (bestScore < MIN_MATCH_SCORE) return { kind: 'none' }

  const top = scored
    .filter((entry) => entry.score >= bestScore - AMBIGUITY_TOLERANCE)
    .sort((a, b) => b.score - a.score)

  if (top.length === 1) {
    return { kind: 'product', product: top[0].product, score: top[0].score }
  }
  return {
    kind: 'ambiguous',
    candidates: top.slice(0, 6).map((entry) => entry.product),
    score: top[0].score,
  }
}

function productProtectionPhrases(product: Product): string[] {
  const base = product.name.replace(/\s+/g, ' ').trim()
  const variants = new Set<string>()
  const queue = [base]
  while (queue.length > 0) {
    const phrase = queue.shift() as string
    if (variants.has(phrase)) continue
    variants.add(phrase)
    const next: Array<string | null> = [
      phrase.includes('&') ? phrase.replace(/&/g, 'and') : null,
      /\band\b/i.test(phrase) ? phrase.replace(/\band\b/gi, '&') : null,
      /^sri lankan\s+/i.test(phrase) ? phrase.replace(/^sri lankan\s+/i, '') : null,
    ]
    for (const candidate of next) {
      if (!candidate) continue
      const cleaned = candidate.replace(/\s+/g, ' ').trim()
      if (cleaned && !variants.has(cleaned)) queue.push(cleaned)
    }
  }
  return [...variants].filter((phrase) => phrase.length > 0)
}

function protectProductPhrases(
  text: string,
  products: Product[],
): { protectedText: string; placeholderMap: Map<string, string> } {
  const entries: Array<{ phrase: string; token: string }> = []
  const placeholderMap = new Map<string, string>()
  let counter = 0

  for (const product of products) {
    for (const phrase of productProtectionPhrases(product)) {
      const token = `voxphrase${counter}x`
      counter += 1
      entries.push({ phrase, token })
      placeholderMap.set(token, product.name)
    }
  }

  entries.sort((a, b) => b.phrase.length - a.phrase.length)
  let protectedText = text
  for (const entry of entries) {
    const pattern = new RegExp(
      `(^|[^a-z0-9])(${escapeRegExp(entry.phrase)})(?=$|[^a-z0-9])`,
      'gi',
    )
    protectedText = protectedText.replace(pattern, (_match, lead: string) => `${lead} ${entry.token} `)
  }
  return { protectedText, placeholderMap }
}

function restorePlaceholders(text: string, placeholderMap: Map<string, string>): string {
  return text.replace(/voxphrase\d+x/g, (token) => placeholderMap.get(token) ?? token)
}

function normalizeChunk(text: string): string {
  return normalizeText(text)
}

function stripLeadingFillers(value: string): string {
  let current = value.trim()
  let changed = true
  let guard = 0
  while (changed && guard < 8) {
    changed = false
    guard += 1
    for (const pattern of LEADING_FILLERS) {
      const next = current.replace(pattern, '')
      if (next !== current) {
        current = next.trim()
        changed = true
        break
      }
    }
  }
  return current
}

function extractQuantity(input: string): { quantity: number; body: string } {
  let text = input.trim()
  let quantity = 1
  let matched = false

  let match = text.match(/^x\s*(\d+)\b\s*/)
  if (match) {
    quantity = Number(match[1])
    text = text.slice(match[0].length)
    matched = true
  }

  if (!matched) {
    match = text.match(/^(\d+)\s*x\b\s*/)
    if (match) {
      quantity = Number(match[1])
      text = text.slice(match[0].length)
      matched = true
    }
  }

  if (!matched) {
    match = text.match(/^(\d+)\s+/)
    if (match) {
      quantity = Number(match[1])
      text = text.slice(match[0].length)
      matched = true
    }
  }

  if (!matched) {
    match = text.match(/^([a-z]+)\b\s*/)
    if (match) {
      const word = match[1]
      if (word in NUMBER_WORDS) {
        quantity = NUMBER_WORDS[word]
        text = text.slice(match[0].length)
        matched = true
      } else if (word === 'a' || word === 'an') {
        quantity = 1
        text = text.slice(match[0].length)
        matched = true
      }
    }
  }

  if (!matched) {
    match = text.match(/\s+(?:x\s*(\d+)|(\d+)\s*x|(\d+)\s+times|times\s+(\d+))\s*$/)
    if (match) {
      const raw = match[1] ?? match[2] ?? match[3] ?? match[4]
      const parsed = Number(raw)
      if (Number.isFinite(parsed)) {
        quantity = parsed
        text = text.slice(0, match.index).trim()
        matched = true
      }
    }
  }

  text = text.replace(/^of\s+/, '').trim()
  text = text.replace(/\s+please\s*$/, '').trim()
  const safeQuantity = Number.isFinite(quantity)
    ? Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.floor(quantity)))
    : 1
  return { quantity: safeQuantity, body: text }
}

function analyzeSource(source: string): SegmentAnalysis {
  const normalized = normalizeChunk(source)
  const withoutFiller = stripLeadingFillers(normalized)
  const extracted = extractQuantity(withoutFiller)
  const body = stripLeadingFillers(extracted.body).replace(/\s+please\s*$/, '').trim()
  return { source: normalized, quantity: extracted.quantity, body }
}

function startsWithQuantityToken(text: string): boolean {
  const first = text.split(' ')[0] ?? ''
  if (/^\d+$/.test(first)) return true
  if (first in NUMBER_WORDS) return true
  if (first === 'a' || first === 'an') return true
  if (/^x\d+$/.test(first)) return true
  if (/^\d+x$/.test(first)) return true
  return false
}

function startsNewOrderItem(
  rightTokens: string[],
  index: ProductIndex,
  placeholderMap: Map<string, string>,
): boolean {
  const restored = restorePlaceholders(rightTokens.join(' '), placeholderMap)
  const cleaned = normalizeChunk(restored)
  const stripped = stripLeadingFillers(cleaned)
  if (!stripped) return false
  if (startsWithQuantityToken(stripped)) return true
  return matchProduct(stripped, index).kind !== 'none'
}

function splitOnConjunction(
  rawChunk: string,
  index: ProductIndex,
  placeholderMap: Map<string, string>,
): string[] {
  const normalized = normalizeChunk(rawChunk)
  if (!normalized) return []
  const tokens = normalized.split(' ')
  const groups: string[][] = []
  let current: string[] = []

  for (let i = 0; i < tokens.length; i += 1) {
    const token = tokens[i]
    if (token === 'and') {
      const right = tokens.slice(i + 1)
      if (right.length > 0 && startsNewOrderItem(right, index, placeholderMap)) {
        groups.push(current)
        current = []
        continue
      }
    }
    current.push(token)
  }
  groups.push(current)

  return groups.map((group) => group.join(' ').trim()).filter(Boolean)
}

function splitPrimaryChunks(text: string): string[] {
  return text
    .replace(/\r?\n+/g, ',')
    .replace(/[;,]+/g, ',')
    .replace(/[.!?]+(?=\s|$)/g, ',')
    .split(',')
    .flatMap((part) => part.split(/\s+(?:then|plus)\s+/i))
    .map((part) => part.trim())
    .filter(Boolean)
}

function findAndConsumePhrase(
  tokens: Array<{ token: string; used: boolean }>,
  phraseTokens: string[],
): number | null {
  if (phraseTokens.length === 0 || phraseTokens.length > tokens.length) return null
  for (let i = 0; i <= tokens.length - phraseTokens.length; i += 1) {
    let matches = true
    for (let j = 0; j < phraseTokens.length; j += 1) {
      const entry = tokens[i + j]
      if (entry.used || !tokenMatches(entry.token, phraseTokens[j])) {
        matches = false
        break
      }
    }
    if (!matches) continue
    for (let j = 0; j < phraseTokens.length; j += 1) {
      tokens[i + j].used = true
    }
    return i
  }
  return null
}

function tokenCount(phrase: string): number {
  return tokenizeAll(phrase).length
}

function extractOptions(
  body: string,
  product: Product,
): { variantId?: number; choiceIds: number[]; modifiers: string[]; missing: string[] } {
  const bodyTokens = tokenizeAll(body)
  const consumed = new Array<boolean>(bodyTokens.length).fill(false)

  let cursor = 0
  for (const productToken of tokenizeQuery(product.name)) {
    for (let i = cursor; i < bodyTokens.length; i += 1) {
      if (consumed[i]) continue
      if (tokenMatches(bodyTokens[i], productToken)) {
        consumed[i] = true
        cursor = i + 1
        break
      }
    }
  }

  const remaining = bodyTokens
    .map((token, position) => ({ token, position, used: consumed[position] }))
    .filter((entry) => !entry.used)
    .map((entry) => ({ token: entry.token, used: false }))

  const missing: string[] = []

  const sizeMatches: Array<{ size: ProductSize; position: number }> = []
  const sizesByLength = [...product.sizes].sort((a, b) => tokenCount(b.name) - tokenCount(a.name))
  for (const size of sizesByLength) {
    const position = findAndConsumePhrase(remaining, tokenizeAll(size.name))
    if (position !== null) sizeMatches.push({ size, position })
  }

  let variantId: number | undefined
  if (product.sizes.length > 0) {
    if (sizeMatches.length > 0) {
      const first = [...sizeMatches].sort((a, b) => a.position - b.position)[0]
      variantId = first.size.id
    } else {
      missing.push('a size')
    }
  }

  const choiceIds: number[] = []
  for (const group of product.optionGroups) {
    const choiceMatches: Array<{ choice: ProductOptionChoice; position: number }> = []
    const choicesByLength = [...group.choices].sort(
      (a, b) => tokenCount(b.name) - tokenCount(a.name),
    )
    for (const choice of choicesByLength) {
      const position = findAndConsumePhrase(remaining, tokenizeAll(choice.name))
      if (position !== null) choiceMatches.push({ choice, position })
    }
    const count = choiceMatches.length
    if (count < group.minSelect) {
      missing.push(group.name)
    } else if (count > group.maxSelect) {
      missing.push(`${group.name} (max ${group.maxSelect})`)
    }
    const ordered = [...choiceMatches].sort((a, b) => a.position - b.position)
    for (const match of ordered) choiceIds.push(match.choice.id)
  }

  const modifierMatches: Array<{ modifier: string; position: number }> = []
  const modifiersByLength = [...product.modifiers].sort(
    (a, b) => tokenCount(b) - tokenCount(a),
  )
  for (const modifier of modifiersByLength) {
    const position = findAndConsumePhrase(remaining, tokenizeAll(modifier))
    if (position !== null) modifierMatches.push({ modifier, position })
  }
  const modifiers = [...modifierMatches]
    .sort((a, b) => a.position - b.position)
    .map((match) => match.modifier)

  return { variantId, choiceIds, modifiers, missing }
}

export function calculateVoiceSelectionPrice(
  product: Product,
  selection?: LineSelection,
): number {
  const variant =
    selection?.variantId === undefined
      ? undefined
      : product.sizes.find((size) => size.id === selection.variantId)
  const choiceIds = new Set(selection?.optionChoiceIds ?? [])
  const choices = product.optionGroups.flatMap((group) =>
    group.choices.filter((choice) => choiceIds.has(choice.id)),
  )
  const cents =
    Math.round(product.price * 100) +
    Math.round((variant?.priceDelta ?? 0) * 100) +
    choices.reduce((sum, choice) => sum + Math.round(choice.priceDelta * 100), 0)
  return cents / 100
}

function resolveAnalyzed(
  analysis: SegmentAnalysis,
  index: ProductIndex,
  forcedProduct?: Product,
): VoiceOrderLineDraft {
  const quantity = Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.floor(analysis.quantity)))
  const base = {
    source: analysis.source,
    quantity,
    candidates: [] as Product[],
    modifiers: [] as string[],
  }

  if (!analysis.body) {
    return {
      ...base,
      status: 'unknown',
      productName: analysis.source,
      note: 'No dish name found.',
    }
  }

  const match: MatchResult = forcedProduct
    ? { kind: 'product', product: forcedProduct, score: 1 }
    : matchProduct(analysis.body, index)

  if (match.kind === 'none') {
    return {
      ...base,
      status: 'unknown',
      productName: analysis.body,
      note: 'No matching menu item.',
    }
  }

  if (match.kind === 'ambiguous') {
    return {
      ...base,
      status: 'ambiguous',
      candidates: match.candidates,
      productName: analysis.body,
      note: 'Choose a matching dish.',
    }
  }

  const product = match.product
  const options = extractOptions(analysis.body, product)
  const selection: LineSelection = {
    variantId: options.variantId,
    optionChoiceIds: options.choiceIds,
  }
  const unitPrice = calculateVoiceSelectionPrice(product, selection)
  const status: VoiceLineStatus = product.isSoldOut
    ? 'unavailable'
    : options.missing.length > 0
      ? 'needs_options'
      : 'matched'
  const note = product.isSoldOut
    ? 'Sold out'
    : options.missing.length > 0
      ? `Choose ${options.missing.join(', ')}`
      : undefined

  return {
    ...base,
    status,
    productId: product.id,
    productName: product.name,
    product,
    selection,
    modifiers: options.modifiers,
    unitPrice,
    note,
  }
}

export function resolveVoiceLine(
  source: string,
  quantity: number,
  products: Product[],
  forcedProduct?: Product,
): VoiceOrderLineDraft {
  const index = buildProductIndex(products)
  const analysis = analyzeSource(source)
  const safeQuantity = Math.min(MAX_LINE_QUANTITY, Math.max(1, Math.floor(quantity)))
  return resolveAnalyzed({ ...analysis, quantity: safeQuantity }, index, forcedProduct)
}

function voiceDedupeKey(draft: VoiceOrderLineDraft): string | null {
  if (!draft.productId) return null
  const choices = [...(draft.selection?.optionChoiceIds ?? [])].sort((a, b) => a - b)
  const modifiers = [...draft.modifiers].map((modifier) => modifier.toLowerCase()).sort()
  return [
    draft.productId,
    draft.selection?.variantId ?? 'base',
    choices.join('_'),
    modifiers.join('+'),
    draft.status,
  ].join('|')
}

export function parseVoiceOrder(transcript: string, products: Product[]): VoiceOrderLine[] {
  const text = transcript.trim()
  if (!text) return []

  const index = buildProductIndex(products)
  const { protectedText, placeholderMap } = protectProductPhrases(text, products)
  const primaryChunks = splitPrimaryChunks(protectedText)
  const drafts: VoiceOrderLineDraft[] = []
  const dedupeIndex = new Map<string, number>()

  for (const chunk of primaryChunks) {
    const pieces = splitOnConjunction(chunk, index, placeholderMap)
    for (const piece of pieces) {
      const restored = restorePlaceholders(piece, placeholderMap)
      const analysis = analyzeSource(restored)
      const draft = resolveAnalyzed(analysis, index)
      const dedupeKey = voiceDedupeKey(draft)

      if (dedupeKey) {
        const existingIndex = dedupeIndex.get(dedupeKey)
        if (existingIndex !== undefined) {
          const merged = Math.min(
            MAX_LINE_QUANTITY,
            drafts[existingIndex].quantity + draft.quantity,
          )
          drafts[existingIndex] = { ...drafts[existingIndex], quantity: merged }
          continue
        }
      }

      if (drafts.length >= MAX_VOICE_LINES) break
      if (dedupeKey) dedupeIndex.set(dedupeKey, drafts.length)
      drafts.push(draft)
    }
    if (drafts.length >= MAX_VOICE_LINES) break
  }

  return drafts.map((draft, lineIndex) => ({
    ...draft,
    id: `voice-${lineIndex + 1}`,
  }))
}
