const foodImages = import.meta.glob('../../../assets/food/*.{jpg,jpeg,png,webp}', {
  eager: true,
  import: 'default',
}) as Record<string, string>

const imageByName = new Map<string, string>()
for (const [filePath, url] of Object.entries(foodImages)) {
  const file = filePath.split('/').pop() ?? ''
  imageByName.set(file.replace(/\.[^.]+$/, ''), url)
}

/** Seeded products use old asset slugs; uploaded pictures already arrive as data URLs. */
export function resolveMenuImage(value: string): string {
  if (!value) return ''
  if (/^(data:|https?:|blob:)/i.test(value)) return value
  return imageByName.get(value) ?? value
}
