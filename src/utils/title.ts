export const APP_TITLE = 'Icônes'

const SPECIAL_COLLECTION_TITLES: Record<string, string> = {
  all: 'All',
  favorited: 'Favorited',
  recent: 'Recent',
}

export interface PageTitleOptions {
  collection?: string
  categories?: readonly string[]
  variants?: readonly string[]
  section?: string
}

export function resolveCollectionTitle(
  id: string,
  loaded?: { id: string, name: string } | null,
  lookup?: (id: string) => { name: string } | undefined,
): string {
  if (!id)
    return ''
  if (loaded?.id === id && loaded.name)
    return loaded.name
  if (id in SPECIAL_COLLECTION_TITLES)
    return SPECIAL_COLLECTION_TITLES[id]
  return lookup?.(id)?.name || id
}

export function formatPageTitle(options: PageTitleOptions): string {
  const parts: string[] = []
  if (options.section) {
    parts.push(options.section.trim())
  }
  else if (options.collection?.trim()) {
    parts.push(options.collection.trim())
    const categories = (options.categories ?? []).map(item => item.trim()).filter(Boolean)
    const variants = (options.variants ?? []).map(item => item.trim()).filter(Boolean)
    if (categories.length)
      parts.push(categories.join(', '))
    if (variants.length)
      parts.push(variants.join(', '))
  }
  return parts.length
    ? `${parts.join(' · ')} - ${APP_TITLE}`
    : APP_TITLE
}
