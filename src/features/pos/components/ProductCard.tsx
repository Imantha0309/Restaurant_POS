import { formatLkr } from '../../../utils/currency'
import type { Product } from '../types'
import { FoodImage } from './FoodImage'
import { PosIcon } from './PosIcon'

interface ProductCardProps {
  product: Product
  onAdd: (product: Product) => void
  isSoldOut?: boolean
}

export function ProductCard({ product, onAdd, isSoldOut = false }: ProductCardProps) {
  return (
    <article className={`product-card${isSoldOut ? ' is-sold-out' : ''}`} title={product.description}>
      <div className="product-image-wrap">
        <FoodImage className="product-image" src={product.image} alt={product.name} />
        {product.badge ? <span className="product-badge">{product.badge}</span> : null}
        {isSoldOut ? <span className="product-badge is-sold-out-badge">Sold out</span> : null}
      </div>

      <div className="product-info">
        <h3 className="product-name">{product.name}</h3>
        <p className="product-price-line">{formatLkr(product.price)}</p>
        <button
          type="button"
          className="add-button"
          disabled={isSoldOut}
          onClick={() => onAdd(product)}
          title={isSoldOut ? 'Sold out' : `Add ${product.name} to order`}
          aria-label={isSoldOut ? 'Sold out' : `Add ${product.name} to order`}
        >
          <PosIcon name="cart" size={16} />
          {isSoldOut ? 'Sold out' : 'Add'}
        </button>
      </div>
    </article>
  )
}
