import { memo } from 'react'

import { formatLkr } from '../../../utils/currency'
import type { Product } from '../types'
import { FoodImage } from './FoodImage'

interface ProductCardProps {
  product: Product
  onAdd: (product: Product) => void
  isSoldOut?: boolean
}

/** One tap anywhere on the tile adds the item (no separate Add button). */
export const ProductCard = memo(function ProductCard({ product, onAdd, isSoldOut = false }: ProductCardProps) {
  return (
    <button
      type="button"
      className={`product-card${isSoldOut ? ' is-sold-out' : ''}`}
      title={product.description}
      disabled={isSoldOut}
      onClick={() => onAdd(product)}
      aria-label={isSoldOut ? `${product.name} is sold out` : `Add ${product.name} to order`}
    >
      {product.image ? (
        <span className="product-image-wrap">
          <FoodImage className="product-image" src={product.image} alt="" />
        </span>
      ) : null}
      <span className="product-info">
        <span className="product-name">{product.name}</span>
        <span className="product-price-line">{formatLkr(product.price)}</span>
        {isSoldOut ? (
          <span className="product-flag is-sold-out-badge">Sold out</span>
        ) : product.badge ? (
          <span className="product-flag">{product.badge}</span>
        ) : null}
      </span>
    </button>
  )
})
