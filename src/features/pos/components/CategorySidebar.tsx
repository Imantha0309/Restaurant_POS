import type { CategoryKey, CategoryOption } from '../types'

interface CategorySidebarProps {
  categories: CategoryOption[]
  activeCategory: CategoryKey
  onCategoryChange: (key: CategoryKey) => void
}

export function CategorySidebar({
  categories,
  activeCategory,
  onCategoryChange,
}: CategorySidebarProps) {
  return (
    <aside className="pos-category-sidebar" aria-label="Menu categories">
      <div className="pos-category-sidebar-head">
        <strong>Menu</strong>
        <span>Categories</span>
      </div>

      <div className="pos-category-list" role="tablist" aria-label="Categories">
        {categories.map((category) => {
          const active = activeCategory === category.key
          return (
            <button
              key={category.key}
              type="button"
              role="tab"
              aria-selected={active}
              className={`pos-category-tab${active ? ' is-active' : ''}`}
              onClick={() => onCategoryChange(category.key)}
            >
              <span className="pos-category-tab-label">{category.label}</span>
            </button>
          )
        })}
      </div>
    </aside>
  )
}
