import { memo } from 'react'

import foodPlaceholder from '../../../assets/food-placeholder.svg'
import { formatLkr } from '../../../utils/currency'
import type { Product } from '../types'
import { FoodImage } from './FoodImage'

interface ProductCardProps {
  product: Product
  onAdd: (product: Product) => void
  isSoldOut?: boolean
  isSelected?: boolean
}

/** Compact square tile. One tap anywhere adds the item. */
export const ProductCard = memo(function ProductCard({
  product,
  onAdd,
  isSoldOut = false,
  isSelected = false,
}: ProductCardProps) {
  const label = isSoldOut ? `${product.name} is sold out` : `Add ${product.name} to order`
  return (
    <button
      type="button"
      className={`product-card${isSoldOut ? ' is-sold-out' : ''}${isSelected ? ' is-selected' : ''}`}
      title={product.description}
      disabled={isSoldOut}
      onClick={() => onAdd(product)}
      aria-label={label}
      aria-pressed={isSelected}
    >
      <span className="product-image-wrap">
        <FoodImage className="product-image" src={product.image || foodPlaceholder} alt="" />
        {isSoldOut ? (
          <span className="product-flag is-sold-out-badge">Sold out</span>
        ) : product.badge ? (
          <span className="product-flag">{product.badge}</span>
        ) : null}
        <span
          className={`product-availability${isSoldOut ? ' is-sold-out' : ''}`}
          aria-hidden="true"
        />
      </span>
      <span className="product-info">
        <span className="product-name">{product.name}</span>
        <span className="product-price-line">{formatLkr(product.price)}</span>
      </span>
    </button>
  )
})
