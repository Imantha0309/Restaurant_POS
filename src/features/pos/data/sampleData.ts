import kottuImage from '../../../assets/food/seafood-cheese-kottu.jpg'
import friedRiceImage from '../../../assets/food/chicken-fried-rice.jpg'
import prawnsImage from '../../../assets/food/devilled-prawns.jpg'
import icedCoffeeImage from '../../../assets/food/spiced-iced-coffee.jpg'
import biriyaniImage from '../../../assets/food/mutton-dum-biriyani.jpg'
import wattalappamImage from '../../../assets/food/kithul-wattalappam.jpg'
import fishRollImage from '../../../assets/food/fish-roll.jpg'
import muttonRollImage from '../../../assets/food/mutton-roll.jpg'
import gingerBeerImage from '../../../assets/food/ginger-beer.jpg'
import plainTeaImage from '../../../assets/food/plain-tea.jpg'

import type {
  CategoryOption,
  FilterChip,
  Product,
  QuickServeItem,
} from '../types'

/** Clearly labelled demo values. These are not connected to the settings service yet. */
export const DEMO_CONFIG = {
  serviceChargeRate: 0.1,
  governmentTaxRate: 0.08,
  loyaltyRewardRate: 0.05,
  serviceChargeLabel: '10%',
  governmentTaxLabel: '8%',
  loyaltyRewardLabel: '-5%',
} as const

export const PRODUCTS: Product[] = [
  {
    id: 'seafood-cheese-kottu',
    code: 'KT-101',
    name: 'Seafood Cheese Kottu',
    description: 'Chopped roti, prawns, calamari, melting cheese',
    price: 2450,
    image: kottuImage,
    badge: 'Chef’s Pick',
    categories: ['hot-dishes'],
    tags: ['most-ordered', 'spiced'],
    modifiers: ['Extra cheese', 'Extra spicy'],
    sizes: [],
    optionGroups: [],
  },
  {
    id: 'chicken-fried-rice-combo',
    code: 'FR-204',
    name: 'Chicken Fried Rice Combo',
    description: 'Wok fried rice, crispy chicken, garlic sauce',
    price: 1850,
    image: friedRiceImage,
    badge: 'Combo',
    categories: ['hot-dishes'],
    tags: ['most-ordered', 'quick'],
    modifiers: ['Extra egg', 'No onion'],
    sizes: [],
    optionGroups: [],
  },
  {
    id: 'devilled-negombo-prawns',
    code: 'PR-318',
    name: 'Devilled Negombo Prawns',
    description: 'Tiger prawns, capsicum, chilli and tomato glaze',
    price: 2200,
    image: prawnsImage,
    badge: 'Popular',
    categories: ['appetizer'],
    tags: ['most-ordered', 'spiced'],
    modifiers: ['Medium spice', 'Extra chilli'],
    sizes: [],
    optionGroups: [],
  },
  {
    id: 'ceylon-spiced-iced-coffee',
    code: 'DR-402',
    name: 'Ceylon Spiced Iced Coffee',
    description: 'Cold brewed coffee, cinnamon, cardamom, milk',
    price: 850,
    image: icedCoffeeImage,
    badge: 'Artisan',
    categories: ['cold-dishes'],
    tags: ['beverage', 'plant-based'],
    modifiers: ['Less sugar', 'Extra ice'],
    sizes: [],
    optionGroups: [],
  },
  {
    id: 'mutton-dum-biriyani',
    code: 'BR-511',
    name: 'Mutton Dum Biriyani',
    description: 'Slow-cooked mutton, basmati rice, fried shallots',
    price: 3100,
    image: biriyaniImage,
    badge: 'Signature',
    categories: ['hot-dishes'],
    tags: ['most-ordered'],
    modifiers: ['Extra gravy', 'Extra raisins'],
    sizes: [],
    optionGroups: [],
  },
  {
    id: 'steamed-kithul-wattalappam',
    code: 'DS-607',
    name: 'Steamed Kithul Wattalappam',
    description: 'Kithul treacle custard, coconut, cardamom',
    price: 650,
    image: wattalappamImage,
    badge: 'Local Classic',
    categories: ['dessert'],
    tags: ['plant-based', 'quick'],
    modifiers: ['Extra kithul drizzle'],
    sizes: [],
    optionGroups: [],
  },
]

export const QUICK_SERVE_ITEMS: QuickServeItem[] = [
  { id: 'fish-roll', name: 'Fish Roll', price: 320, image: fishRollImage, shortcut: 'F8' },
  { id: 'mutton-roll', name: 'Mutton Roll', price: 380, image: muttonRollImage, shortcut: 'F5' },
  { id: 'ginger-beer', name: 'Ginger Beer', price: 280, image: gingerBeerImage, shortcut: 'F6' },
  { id: 'plain-tea', name: 'Plain Tea / Kithul', price: 180, image: plainTeaImage, shortcut: 'F7' },
]

export const ORDER_TYPES = [
  { key: 'dine-in', label: 'Dine-In', shortcut: 'F1' },
  { key: 'takeaway', label: 'Takeaway', shortcut: 'F2' },
  { key: 'delivery', label: 'Delivery', shortcut: 'F3' },
  { key: 'express-bar', label: 'Express Bar', shortcut: 'F4' },
] as const

export const FILTER_CHIPS: FilterChip[] = [
  { key: 'most-ordered', label: 'Most Ordered', tag: 'most-ordered' },
  { key: 'ready-10m', label: 'Ready ~10m', tag: 'quick' },
  { key: 'plant-based', label: 'Ceylon Plant-Based', tag: 'plant-based' },
  { key: 'spiced', label: 'Jaffna & Hill Country Spiced', tag: 'spiced' },
  { key: 'beverages', label: 'Artisan Beverages', tag: 'beverage' },
]

export const CATEGORIES: CategoryOption[] = [
  { key: 'all', label: 'All Dishes' },
  { key: 'hot-dishes', label: 'Hot Dishes' },
  { key: 'cold-dishes', label: 'Cold Dishes' },
  { key: 'soup', label: 'Soup' },
  { key: 'grill', label: 'Grill' },
  { key: 'appetizer', label: 'Appetizer' },
  { key: 'dessert', label: 'Dessert' },
]
