import type { SketchAlgorithm } from 'sketch-svg-match'
import type { CollectionInfo } from '../data'
import { StorageSerializers } from '@vueuse/core'
import { DEFAULT_NAME_FORMAT, defaultIconNameFormats, formatIconName, migrateIconNameFormats } from '../utils/case'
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
/** Remembers whether the user enabled the experimental fisheye graph view across collection navigations. */
export const preferGraphView = ref(false)
export const favoritedCollectionIds = useStorage<string[]>('icones-fav-collections', [])
export const recentCollectionIds = useStorage<string[]>('icones-recent-collections', [])
export const recentIconIds = useStorage<string[]>('icones-recent-icons', [])
export const bags = useStorage<string[]>('icones-bags', [])
export const activeMode = useStorage<ActiveMode>('active-mode', 'normal')
const migrationStorageOptions = {
  listenToStorageChanges: false,
  writeDefaults: false,
}
const previousCase = useStorage('icones-preferfed-case', DEFAULT_NAME_FORMAT, undefined, migrationStorageOptions).value
const previousPrefix = useStorage('icones-icon-name-prefix', '', undefined, migrationStorageOptions).value
const previousNamePreferences = useStorage<{ prefixText: string, selectedPrefix: string | null }>('icones-icon-name-preferences', {
  prefixText: previousPrefix,
  selectedPrefix: null,
}, undefined, migrationStorageOptions).value
const nameFormatDefaults = new Map(defaultIconNameFormats.map(format => [format.id, format]))
const iconNameFormatPreferences = useStorage('icones-icon-name-formats', {
  ...migrateIconNameFormats(previousCase, previousNamePreferences.prefixText, previousNamePreferences.selectedPrefix),
  hiddenIds: [] as string[],
}, undefined, { mergeDefaults: true })
export const customIconNameFormats = computed(() => iconNameFormatPreferences.value.formats)
export const iconNameFormats = computed(() => {
  const overrides = new Map(customIconNameFormats.value.map(format => [format.id, format]))
  return [
    ...defaultIconNameFormats.map(format => overrides.get(format.id) ?? format),
    ...customIconNameFormats.value.filter(format => !nameFormatDefaults.has(format.id)),
  ]
})
export const hiddenIconNameFormatIds = computed(() => iconNameFormatPreferences.value.hiddenIds ?? [])
export const visibleIconNameFormats = computed(() => {
  const hidden = new Set(hiddenIconNameFormatIds.value)
  return iconNameFormats.value.filter(format => !hidden.has(format.id))
})
export const preferredNameFormat = computed(() => {
  const { selectedId } = iconNameFormatPreferences.value
  const formats = visibleIconNameFormats.value
  return formats.some(format => format.id === selectedId)
    ? selectedId
    : formats[0]?.id ?? ''
})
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

export function selectIconNameFormat(id: string) {
  if (visibleIconNameFormats.value.some(format => format.id === id))
    iconNameFormatPreferences.value.selectedId = id
}

export function toggleIconNameFormatVisibility(id: string) {
  const formats = iconNameFormats.value
  if (!formats.some(format => format.id === id))
    return

  const hidden = new Set(hiddenIconNameFormatIds.value)
  if (!hidden.delete(id))
    hidden.add(id)

  const selected = preferredNameFormat.value
  iconNameFormatPreferences.value = {
    formats: iconNameFormatPreferences.value.formats,
    hiddenIds: Array.from(hidden),
    selectedId: selected && !hidden.has(selected)
      ? selected
      : formats.find(format => !hidden.has(format.id))?.id ?? '',
  }
}

export function saveIconNameFormat(id: string | null, name: string, template: string) {
  if (!name.trim() || !template.trim())
    return
  if (id && !iconNameFormats.value.some(format => format.id === id))
    return
  const format = {
    id: id ?? crypto.randomUUID(),
    name: name.trim(),
    template,
  }
  const formats = customIconNameFormats.value
  const index = formats.findIndex(item => item.id === format.id)
  if (index === -1)
    formats.push(format)
  else
    formats.splice(index, 1, format)
}

export function clearIconNameFormat(id: string) {
  const selected = preferredNameFormat.value
  const builtIn = nameFormatDefaults.has(id)
  iconNameFormatPreferences.value = {
    formats: customIconNameFormats.value.filter(format => format.id !== id),
    hiddenIds: builtIn
      ? hiddenIconNameFormatIds.value
      : hiddenIconNameFormatIds.value.filter(hiddenId => hiddenId !== id),
    selectedId: selected === id && !builtIn
      ? visibleIconNameFormats.value.find(format => format.id !== id)?.id ?? ''
      : selected,
  }
}

export function resetSettings() {
  themeColor.value = '#329672'
  iconSize.value = ICON_SIZE_DEFAULT
  previewColor.value = '#888888'
  copyPreviewColor.value = false
  listType.value = 'grid'
  activeMode.value = 'normal'
  iconNameFormatPreferences.value = { selectedId: DEFAULT_NAME_FORMAT, formats: [], hiddenIds: [] }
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

export function getTransformedId(icon: string, id = preferredNameFormat.value) {
  const template = visibleIconNameFormats.value.find(format => format.id === id)?.template
  return template === undefined
    ? icon
    : formatIconName(icon, template)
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
