export interface FilterableCollection {
  icons: string[]
  categories?: Record<string, string[]>
  variants?: Record<string, string[]>
}

export function arrayUnion<T>(lists: readonly (readonly T[])[]): T[] {
  if (lists.length === 0)
    return []
  if (lists.length === 1)
    return lists[0] as T[]
  const seen = new Set<T>()
  const result: T[] = []
  for (const list of lists) {
    for (const item of list) {
      if (!seen.has(item)) {
        seen.add(item)
        result.push(item)
      }
    }
  }
  return result
}

export function arrayIntersection<T>(a: readonly T[], b: readonly T[]): T[] {
  const set = new Set(b)
  return a.filter(i => set.has(i))
}

export function filterCollectionIcons(
  collection: FilterableCollection,
  categories: readonly string[],
  variants: readonly string[],
): string[] {
  const hasCategories = categories.length > 0
  const hasVariants = variants.length > 0

  if (!hasCategories && !hasVariants)
    return collection.icons

  const categoryIcons = hasCategories
    ? arrayUnion(categories.map(c => collection.categories?.[c] || []))
    : undefined
  const variantIcons = hasVariants
    ? arrayUnion(variants.map(v => collection.variants?.[v] || []))
    : undefined

  if (categoryIcons && variantIcons)
    return arrayIntersection(categoryIcons, variantIcons)
  return categoryIcons || variantIcons || []
}
