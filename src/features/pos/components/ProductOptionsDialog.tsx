import { useState } from 'react'

import type { LineSelection } from '../hooks/usePosOrder'
import type { Product } from '../types'

interface ProductOptionsDialogProps {
  product: Product
  initialSelection?: LineSelection
  onClose: () => void
  onConfirm: (selection: LineSelection) => void
}

function formatPrice(value: number): string {
  return `LKR ${value.toFixed(2)}`
}

export function ProductOptionsDialog({
  product,
  initialSelection,
  onClose,
  onConfirm,
}: ProductOptionsDialogProps) {
  const [variantId, setVariantId] = useState<number | undefined>(() => {
    const initialVariant = initialSelection?.variantId
    if (initialVariant !== undefined && product.sizes.some((size) => size.id === initialVariant)) {
      return initialVariant
    }
    return initialSelection ? undefined : product.sizes[0]?.id
  })
  const [choiceIds, setChoiceIds] = useState<Set<number>>(() => {
    if (!initialSelection) return new Set()
    const validChoiceIds = new Set(
      product.optionGroups.flatMap((group) => group.choices.map((choice) => choice.id)),
    )
    return new Set(
      initialSelection.optionChoiceIds.filter((choiceId) => validChoiceIds.has(choiceId)),
    )
  })

  const variant = product.sizes.find((size) => size.id === variantId)
  const chosenChoices = product.optionGroups.flatMap((group) =>
    group.choices.filter((choice) => choiceIds.has(choice.id)),
  )
  const unitPrice =
    product.price +
    (variant?.priceDelta ?? 0) +
    chosenChoices.reduce((sum, choice) => sum + choice.priceDelta, 0)
  const incomplete =
    (product.sizes.length > 0 && variantId === undefined) ||
    product.optionGroups.some((group) => {
      const count = group.choices.filter((choice) => choiceIds.has(choice.id)).length
      return count < group.minSelect || count > group.maxSelect
    })

  const toggleChoice = (choiceId: number) => {
    setChoiceIds((current) => {
      const next = new Set(current)
      if (next.has(choiceId)) next.delete(choiceId)
      else next.add(choiceId)
      return next
    })
  }

  return (
    <div
      className="pos-dialog-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label={`Options for ${product.name}`}
      onMouseDown={onClose}
    >
      <div className="pos-dialog product-options-dialog" onMouseDown={(event) => event.stopPropagation()}>
        <header className="pos-dialog-header">
          <div>
            <h2>{product.name}</h2>
            <p>{product.description || 'Choose a size and options.'}</p>
          </div>
          <button type="button" className="pos-dialog-close" onClick={onClose} aria-label="Close options">
            Close
          </button>
        </header>

        <div className="pos-dialog-body product-options-body">
          {product.sizes.length > 0 ? (
            <fieldset className="product-options-group">
              <legend>
                Size <small>choose 1</small>
              </legend>
              {product.sizes.map((size) => (
                <label key={size.id} className="product-options-choice">
                  <input
                    type="radio"
                    name="product-size"
                    checked={variantId === size.id}
                    onChange={() => setVariantId(size.id)}
                  />
                  <span>{size.name}</span>
                  <span className="product-options-delta">
                    {size.priceDelta === 0 ? '' : `+ ${formatPrice(size.priceDelta)}`}
                  </span>
                </label>
              ))}
            </fieldset>
          ) : null}

          {product.optionGroups.map((group) => {
            const selectedCount = group.choices.filter((choice) => choiceIds.has(choice.id)).length
            const atMax = selectedCount >= group.maxSelect
            return (
              <fieldset className="product-options-group" key={group.id}>
                <legend>
                  {group.name}{' '}
                  <small>
                    choose{' '}
                    {group.minSelect === group.maxSelect
                      ? group.minSelect
                      : `${group.minSelect}-${group.maxSelect}`}
                  </small>
                </legend>
                {group.choices.map((choice) => {
                  const selected = choiceIds.has(choice.id)
                  return (
                    <label key={choice.id} className="product-options-choice">
                      <input
                        type="checkbox"
                        checked={selected}
                        disabled={!selected && atMax}
                        onChange={() => toggleChoice(choice.id)}
                      />
                      <span>{choice.name}</span>
                      <span className="product-options-delta">
                        {choice.priceDelta === 0 ? '' : `+ ${formatPrice(choice.priceDelta)}`}
                      </span>
                    </label>
                  )
                })}
              </fieldset>
            )
          })}
        </div>

        <footer className="pos-dialog-footer">
          <button type="button" className="pos-dialog-btn" onClick={onClose}>
            Cancel
          </button>
          <button
            type="button"
            className="pos-dialog-btn primary"
            disabled={incomplete}
            onClick={() =>
              onConfirm({
                variantId,
                optionChoiceIds: [...choiceIds],
                ...(initialSelection?.modifiers !== undefined
                  ? { modifiers: initialSelection.modifiers }
                  : {}),
              })
            }
          >
            Add · {formatPrice(unitPrice)}
          </button>
        </footer>
      </div>
    </div>
  )
}
