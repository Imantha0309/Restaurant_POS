import type { Product } from '../types'
import { ProductCard } from './ProductCard'

interface ProductGridProps {
  products: Product[]
  onAdd: (product: Product) => void
  selectedIds?: ReadonlySet<string>
}

export function ProductGrid({ products, onAdd, selectedIds }: ProductGridProps) {
  if (products.length === 0) {
    return (
      <div className="product-grid is-empty">
        <div className="empty-state">
          <strong>No matching dishes</strong>
          <span>Try a different search or clear the current filter.</span>
        </div>
      </div>
    )
  }

  return (
    <div className="product-grid">
      {products.map((product) => (
        <ProductCard
          key={product.id}
          product={product}
          onAdd={onAdd}
          isSoldOut={product.isSoldOut === true}
          isSelected={selectedIds?.has(product.id) === true}
        />
      ))}
    </div>
  )
}
