import { useCallback, useEffect, useMemo, useState } from 'react'

import { formatLkr } from '../../../utils/currency'
import type { AddProductInput, LineSelection } from '../hooks/usePosOrder'
import { useVoiceOrder } from '../hooks/useVoiceOrder'
import type { Product } from '../types'
import {
  calculateVoiceSelectionPrice,
  parseVoiceOrder,
  resolveVoiceLine,
  type VoiceLineStatus,
  type VoiceOrderLine,
} from '../voiceOrder'
import { PosIcon } from './PosIcon'
import { ProductOptionsDialog } from './ProductOptionsDialog'

interface VoiceOrderDialogProps {
  products: Product[]
  onClose: () => void
  onConfirm: (items: AddProductInput[]) => void
}

interface ReadyVoiceLine {
  line: VoiceOrderLine
  product: Product
  selection: LineSelection
  unitPrice: number
}

const STATUS_LABELS: Record<VoiceLineStatus, string> = {
  matched: 'Ready',
  needs_options: 'Choose options',
  ambiguous: 'Choose dish',
  unavailable: 'Sold out',
  unknown: 'Not recognised',
}

function selectionLabels(product: Product | undefined, line: VoiceOrderLine): string[] {
  if (!product) return []
  const labels: string[] = []
  if (line.selection?.variantId !== undefined) {
    const size = product.sizes.find((entry) => entry.id === line.selection?.variantId)
    if (size) labels.push(size.name)
  }
  const choiceIds = new Set(line.selection?.optionChoiceIds ?? [])
  for (const group of product.optionGroups) {
    for (const choice of group.choices) {
      if (choiceIds.has(choice.id)) labels.push(choice.name)
    }
  }
  labels.push(...line.modifiers)
  return labels
}

export function VoiceOrderDialog({ products, onClose, onConfirm }: VoiceOrderDialogProps) {
  const [text, setText] = useState('')
  const [lines, setLines] = useState<VoiceOrderLine[]>([])
  const [optionsLineId, setOptionsLineId] = useState<string | null>(null)
  const applyTranscript = useCallback(
    (value: string) => {
      setText(value)
      setLines(parseVoiceOrder(value, products))
    },
    [products],
  )
  const speech = useVoiceOrder({ onTranscript: applyTranscript })

  const { supported, listening, transcript, interimTranscript, error } = speech
  const startSpeech = speech.start
  const stopSpeech = speech.stop
  const resetSpeech = speech.reset
  const clearSpeechError = speech.clearError

  useEffect(() => {
    if (!supported) return
    startSpeech()
    return () => {
      stopSpeech()
    }
  }, [supported, startSpeech, stopSpeech])

  const handleClose = useCallback(() => {
    stopSpeech()
    onClose()
  }, [onClose, stopSpeech])

  const handleTextChange = (value: string) => {
    if (listening) stopSpeech()
    clearSpeechError()
    applyTranscript(value)
  }

  const handleClear = () => {
    if (listening) stopSpeech()
    resetSpeech()
    clearSpeechError()
    setText('')
    setLines([])
    setOptionsLineId(null)
  }

  const changeQuantity = (lineId: string, delta: number) => {
    setLines((current) =>
      current.map((line) =>
        line.id === lineId
          ? { ...line, quantity: Math.min(50, Math.max(1, line.quantity + delta)) }
          : line,
      ),
    )
  }

  const removeLine = (lineId: string) => {
    setLines((current) => current.filter((line) => line.id !== lineId))
  }

  const chooseCandidate = (lineId: string, product: Product) => {
    setLines((current) =>
      current.map((line) => {
        if (line.id !== lineId) return line
        const resolved = resolveVoiceLine(line.source, line.quantity, products, product)
        return { ...resolved, id: line.id }
      }),
    )
  }

  const readyLines = useMemo<ReadyVoiceLine[]>(() => {
    const ready: ReadyVoiceLine[] = []
    for (const line of lines) {
      if (line.status !== 'matched') continue
      const product = products.find((entry) => entry.id === line.productId) ?? line.product
      if (!product) continue
      const selection: LineSelection = {
        ...(line.selection?.variantId !== undefined
          ? { variantId: line.selection.variantId }
          : {}),
        optionChoiceIds: line.selection?.optionChoiceIds ?? [],
        ...(line.modifiers.length > 0 ? { modifiers: line.modifiers } : {}),
      }
      ready.push({
        line,
        product,
        selection,
        unitPrice: calculateVoiceSelectionPrice(product, selection),
      })
    }
    return ready
  }, [lines, products])

  const itemCount = useMemo(
    () => readyLines.reduce((total, entry) => total + entry.line.quantity, 0),
    [readyLines],
  )
  const estimatedTotal = useMemo(
    () => readyLines.reduce((total, entry) => total + entry.unitPrice * entry.line.quantity, 0),
    [readyLines],
  )

  const optionsLine = optionsLineId
    ? lines.find((line) => line.id === optionsLineId) ?? null
    : null
  const optionsProduct = optionsLine
    ? products.find((product) => product.id === optionsLine.productId) ??
      optionsLine.product ??
      null
    : null

  const handleOptionsConfirm = (selection: LineSelection) => {
    if (!optionsLine || !optionsProduct) return
    const nextSelection: LineSelection = {
      variantId: selection.variantId,
      optionChoiceIds: selection.optionChoiceIds,
    }
    setLines((current) =>
      current.map((line) => {
        if (line.id !== optionsLine.id) return line
        return {
          ...line,
          status: 'matched',
          selection: nextSelection,
          modifiers: selection.modifiers ?? line.modifiers,
          unitPrice: calculateVoiceSelectionPrice(optionsProduct, nextSelection),
          note: undefined,
        }
      }),
    )
    setOptionsLineId(null)
  }

  const handleConfirm = () => {
    if (readyLines.length === 0) return
    stopSpeech()
    onConfirm(
      readyLines.map((entry) => ({
        product: entry.product,
        quantity: entry.line.quantity,
        selection: entry.selection,
      })),
    )
  }

  const readyCount = readyLines.length

  return (
    <>
      <div
        className="pos-dialog-backdrop"
        role="dialog"
        aria-modal="true"
        aria-label="Voice order"
        onMouseDown={handleClose}
      >
        <div
          className="pos-dialog voice-order-dialog"
          onMouseDown={(event) => event.stopPropagation()}
        >
          <header className="pos-dialog-header">
            <div>
              <h2>Voice Order</h2>
              <p>Speak or type dishes with quantities, sizes and options. Review before adding to the cart.</p>
            </div>
            <button
              type="button"
              className="pos-dialog-close"
              onClick={handleClose}
              aria-label="Close voice order"
            >
              Close
            </button>
          </header>

          <div className="pos-dialog-body voice-order-body">
            <div className="voice-order-controls">
              {supported ? (
                <button
                  type="button"
                  className={`voice-order-mic${listening ? ' is-listening' : ''}`}
                  aria-pressed={listening}
                  onClick={() => {
                    if (listening) stopSpeech()
                    else startSpeech()
                  }}
                >
                  <PosIcon name="mic" size={16} />
                  <span>
                    {listening ? 'Stop listening' : transcript ? 'Listen again' : 'Start listening'}
                  </span>
                </button>
              ) : (
                <span className="voice-order-unsupported">
                  Voice recognition is not supported in this browser. Type the order below.
                </span>
              )}

              {listening ? (
                <span className="voice-order-listening" role="status" aria-live="polite">
                  {interimTranscript ? `Hearing: ${interimTranscript}` : 'Listening…'}
                </span>
              ) : null}

              {text || lines.length > 0 ? (
                <button type="button" className="pos-dialog-btn voice-order-clear" onClick={handleClear}>
                  Clear
                </button>
              ) : null}
            </div>

            {error ? (
              <div className="voice-order-error" role="alert">
                {error}
              </div>
            ) : null}

            <label className="voice-order-transcript">
              <span>Order text</span>
              <textarea
                value={text}
                onChange={(event) => handleTextChange(event.target.value)}
                placeholder="e.g. two chicken kottu roti with extra cheese, one large seafood cheese kottu and one fresh lime juice"
                rows={3}
                aria-label="Voice order transcript"
              />
            </label>

            <div className="voice-order-draft">
              <div className="voice-order-draft-head">
                <h3>Draft order</h3>
                <span>{lines.length} line{lines.length === 1 ? '' : 's'}</span>
              </div>

              {lines.length === 0 ? (
                <p className="voice-order-empty">
                  Speak or type an order. Quantities, sizes and options are matched against the live menu.
                </p>
              ) : (
                <ul className="voice-order-lines">
                  {lines.map((line) => {
                    const product = line.productId
                      ? products.find((entry) => entry.id === line.productId) ?? line.product
                      : undefined
                    const displayName =
                      line.status === 'ambiguous'
                        ? `“${line.productName ?? line.source}”`
                        : line.productName ?? line.source
                    const labels = selectionLabels(product, line)
                    const unitPrice =
                      line.unitPrice ??
                      (product ? calculateVoiceSelectionPrice(product, line.selection) : undefined)
                    const hasConfigurableOptions =
                      product !== undefined &&
                      (product.sizes.length > 0 || product.optionGroups.length > 0)
                    return (
                      <li key={line.id} className={`voice-order-line is-${line.status}`}>
                        <div className="voice-order-line-main">
                          <div className="voice-order-qty">
                            <button
                              type="button"
                              onClick={() => changeQuantity(line.id, -1)}
                              disabled={line.quantity <= 1}
                              aria-label={`Decrease quantity for ${displayName}`}
                            >
                              −
                            </button>
                            <span aria-label={`Quantity for ${displayName}`}>{line.quantity}</span>
                            <button
                              type="button"
                              onClick={() => changeQuantity(line.id, 1)}
                              disabled={line.quantity >= 50}
                              aria-label={`Increase quantity for ${displayName}`}
                            >
                              +
                            </button>
                          </div>

                          <div className="voice-order-line-info">
                            <div className="voice-order-line-title">
                              <strong>{displayName}</strong>
                              <span className={`voice-order-badge is-${line.status}`}>
                                {STATUS_LABELS[line.status]}
                              </span>
                            </div>
                            {labels.length > 0 ? (
                              <span className="voice-order-line-options">{labels.join(' · ')}</span>
                            ) : null}
                            {line.note && line.status !== 'matched' ? (
                              <span className="voice-order-line-note">{line.note}</span>
                            ) : null}
                            {unitPrice !== undefined && (line.status === 'matched' || line.status === 'needs_options') ? (
                              <span className="voice-order-line-price">
                                {line.status === 'needs_options'
                                  ? `from ${formatLkr(unitPrice)}`
                                  : `${formatLkr(unitPrice)} each`}
                              </span>
                            ) : null}
                          </div>

                          <div className="voice-order-line-actions">
                            {hasConfigurableOptions &&
                            (line.status === 'needs_options' || line.status === 'matched') ? (
                              <button
                                type="button"
                                className="pos-dialog-btn voice-order-option-btn"
                                onClick={() => setOptionsLineId(line.id)}
                              >
                                {line.status === 'needs_options' ? 'Choose options' : 'Edit options'}
                              </button>
                            ) : null}
                            <button
                              type="button"
                              className="pos-dialog-btn voice-order-remove"
                              onClick={() => removeLine(line.id)}
                              aria-label={`Remove ${displayName}`}
                            >
                              Remove
                            </button>
                          </div>
                        </div>

                        {line.status === 'ambiguous' && line.candidates.length > 0 ? (
                          <div className="voice-order-candidates">
                            <span className="voice-order-candidates-label">Choose a dish:</span>
                            {line.candidates.map((candidate) => (
                              <button
                                key={candidate.id}
                                type="button"
                                className="voice-order-candidate"
                                onClick={() => chooseCandidate(line.id, candidate)}
                              >
                                {candidate.name}
                                {candidate.isSoldOut ? ' (sold out)' : ''}
                              </button>
                            ))}
                          </div>
                        ) : null}
                      </li>
                    )
                  })}
                </ul>
              )}
            </div>

            <div className="voice-order-summary" aria-live="polite">
              <span>
                {readyCount} ready line{readyCount === 1 ? '' : 's'} · {itemCount} item
                {itemCount === 1 ? '' : 's'}
              </span>
              <strong>Estimated total {formatLkr(estimatedTotal)}</strong>
            </div>
          </div>

          <footer className="pos-dialog-footer">
            <button type="button" className="pos-dialog-btn" onClick={handleClose}>
              Cancel
            </button>
            <button
              type="button"
              className="pos-dialog-btn primary"
              disabled={readyLines.length === 0}
              onClick={handleConfirm}
            >
              Add to order{itemCount > 0 ? ` (${itemCount})` : ''}
            </button>
          </footer>
        </div>
      </div>

      {optionsLine && optionsProduct ? (
        <ProductOptionsDialog
          product={optionsProduct}
          initialSelection={{
            variantId: optionsLine.selection?.variantId,
            optionChoiceIds: optionsLine.selection?.optionChoiceIds ?? [],
            modifiers: optionsLine.modifiers,
          }}
          onClose={() => setOptionsLineId(null)}
          onConfirm={handleOptionsConfirm}
        />
      ) : null}
    </>
  )
}
