import type { SketchAlgorithm } from 'sketch-svg-match'
import type { CollectionInfo } from '../data'
import type { IdCase } from '../utils/case'
import { StorageSerializers } from '@vueuse/core'
import { idCases } from '../utils/case'
import { getCollectionLicenseId } from '../utils/collection-license'
import { ICON_SIZE_DEFAULT, parseIconSize } from '../utils/icon-size'

const RECENT_COLLECTION_CAPACITY = 10
const RECENT_ICONS_CAPACITY = 100

export type ActiveMode = 'normal' | 'select' | 'copy'
export type DetailMode = 'modal' | 'dock'
export type DetailDirection = 'bottom' | 'left' | 'right'

export * from '../utils/icon-size'

export const themeColor = useStorage('icones-theme-color', '#329672')
/**
 * Size of the icons in the grid, in px
 */
export const iconSize = useStorage<number>('icones-icon-size', ICON_SIZE_DEFAULT, undefined, {
  serializer: {
    read: parseIconSize,
    write: v => String(v),
  },
})
export const previewColor = useStorage('icones-preview-color', '#888888')
export const copyPreviewColor = useStorage('icones-copy-preview-color', false)
export const listType = useStorage('icones-list-type', 'grid')
/** Opt-in experimental setting enabling the interactive fisheye relation graph mode. */
export const experimentalGraphMode = useStorage<boolean>('icones-experimental-graph', false)
/** Remembers whether the user toggled the experimental fisheye graph mode on across collection navigations. */
export const preferGraphView = ref(false)
export const favoritedCollectionIds = useStorage<string[]>('icones-fav-collections', [])
export const recentCollectionIds = useStorage<string[]>('icones-recent-collections', [])
export const recentIconIds = useStorage<string[]>('icones-recent-icons', [])
export const bags = useStorage<string[]>('icones-bags', [])
export const activeMode = useStorage<ActiveMode>('active-mode', 'normal')
export const preferredCase = useStorage<IdCase>('icones-preferfed-case', 'iconify')
export const useCollectionIcons = useStorage<boolean>('icones-use-collection-icons', true)
export const autoCacheFavorites = useStorage<boolean>('icones-auto-cache-favorites', true)
export const preferFullCollectionCache = useStorage<boolean>('icones-prefer-full-cache', false)
export const drawerCollapsed = useStorage<boolean>('icones-drawer-collapsed', false)
/** The width of the sidebar of an icon set's page, in px */
export const drawerWidth = useStorage<number>('icones-drawer-width', 280)
export const detailMode = useStorage<DetailMode>('icones-detail-mode', 'modal', undefined, {
  serializer: {
    read: value => value === 'dock'
      ? 'dock'
      : 'modal',
    write: value => value,
  },
})
export const detailDirection = useStorage<DetailDirection>('icones-detail-direction', 'bottom', undefined, {
  serializer: {
    read: value => (value === 'left' || value === 'right')
      ? value
      : 'bottom',
    write: value => value,
  },
})
export const selectedPackageManager = useStorage<string>('icones-package-manager', 'pnpm')
export const sketchAlgorithm = useStorage<SketchAlgorithm>('icones-sketch-algorithm', 'hybrid')

export const DEPRECATED_CATEGORY = 'Deprecated / Unavailable'

export const DEFAULT_EXCLUDED_CATEGORIES = [
  'Archive / Unmaintained',
  DEPRECATED_CATEGORY,
] as const

export const showDeprecated = useStorage<boolean>('icones-show-deprecated', false)
export const excludedCollectionIds = useStorage<string[]>('icones-excluded-collections', [])
export const savedLicenseIds = useStorage<string[] | null>('icones-included-licenses', null, undefined, {
  serializer: StorageSerializers.object,
})
export const excludedCategories = useStorage<string[]>('icones-excluded-categories', [
  ...DEFAULT_EXCLUDED_CATEGORIES,
])

export function resetSettings() {
  themeColor.value = '#329672'
  iconSize.value = ICON_SIZE_DEFAULT
  previewColor.value = '#888888'
  copyPreviewColor.value = false
  listType.value = 'grid'
  experimentalGraphMode.value = false
  preferGraphView.value = false
  activeMode.value = 'normal'
  preferredCase.value = 'iconify'
  useCollectionIcons.value = true
  autoCacheFavorites.value = true
  preferFullCollectionCache.value = false
  drawerCollapsed.value = false
  drawerWidth.value = 280
  detailMode.value = 'modal'
  detailDirection.value = 'bottom'
  selectedPackageManager.value = 'pnpm'
  sketchAlgorithm.value = 'hybrid'
  showDeprecated.value = false
  excludedCollectionIds.value = []
  savedLicenseIds.value = null
  excludedCategories.value = [...DEFAULT_EXCLUDED_CATEGORIES]
}

export function getTransformedId(icon: string) {
  return idCases[preferredCase.value]?.(icon) || icon
}

export function isFavoritedCollection(id: string) {
  return favoritedCollectionIds.value.includes(id)
}

export function isDeprecatedCollection(collection: Pick<CollectionInfo, 'hidden' | 'category'>) {
  return Boolean(collection.hidden || collection.category === DEPRECATED_CATEGORY)
}

export function isExcludedCollection(collection: CollectionInfo) {
  if (isDeprecatedCollection(collection) && !showDeprecated.value)
    return true
  return excludedCollectionIds.value.includes(collection.id)
    || isExcludedCategory(collection.category)
    || isExcludedByLicense(collection)
}

export function isExcludedByLicense(collection: Pick<CollectionInfo, 'license'>) {
  const allowed = savedLicenseIds.value
  return allowed !== null && !allowed.includes(getCollectionLicenseId(collection.license))
}

export function isExcludedCategory(category: string | undefined) {
  if (!category)
    return false
  if (category === DEPRECATED_CATEGORY)
    return !showDeprecated.value
  return excludedCategories.value.includes(category)
}

export function isRecentCollection(id: string) {
  return recentCollectionIds.value.includes(id)
}

export function pushRecentCollection(id: string) {
  recentCollectionIds.value = [
    id,
    ...recentCollectionIds.value.filter(i => i !== id),
  ].slice(0, RECENT_COLLECTION_CAPACITY)
}

export function removeRecentCollection(id: string) {
  recentCollectionIds.value = recentCollectionIds.value.filter(i => i !== id)
}

export function isRecentIcon(id: string) {
  return recentIconIds.value.includes(id)
}

export function pushRecentIcon(id: string) {
  recentIconIds.value = [
    id,
    ...recentIconIds.value.filter(i => i !== id),
  ].slice(0, RECENT_ICONS_CAPACITY)
}

export function removeRecentIcon(id: string) {
  recentIconIds.value = recentIconIds.value.filter(i => i !== id)
}

export function toggleFavoriteCollection(id: string) {
  const index = favoritedCollectionIds.value.indexOf(id)
  if (index >= 0)
    favoritedCollectionIds.value.splice(index, 1)
  else
    favoritedCollectionIds.value.push(id)
}

export function toggleExcludedCollection(id: string) {
  const index = excludedCollectionIds.value.indexOf(id)
  if (index >= 0)
    excludedCollectionIds.value.splice(index, 1)
  else
    excludedCollectionIds.value.push(id)
}

export function toggleExcludedCategory(category: string) {
  if (category === DEPRECATED_CATEGORY) {
    showDeprecated.value = !showDeprecated.value
    const index = excludedCategories.value.indexOf(category)
    if (showDeprecated.value && index >= 0)
      excludedCategories.value.splice(index, 1)
    else if (!showDeprecated.value && index < 0)
      excludedCategories.value.push(category)
    return
  }
  const index = excludedCategories.value.indexOf(category)
  if (index >= 0)
    excludedCategories.value.splice(index, 1)
  else
    excludedCategories.value.push(category)
}

export function addToBag(id: string) {
  if (!bags.value.includes(id))
    bags.value.push(id)
}

export function removeFromBag(id: string) {
  const index = bags.value.indexOf(id)
  if (index >= 0)
    bags.value.splice(index, 1)
}

export function inBag(id: string) {
  return bags.value.includes(id)
}

export function toggleBag(id: string) {
  const index = bags.value.indexOf(id)
  if (index >= 0)
    bags.value.splice(index, 1)
  else
    bags.value.push(id)
}

export function clearBag() {
  bags.value = []
}
