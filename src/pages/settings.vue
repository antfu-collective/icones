<script setup lang="ts">
import type { SketchAlgorithm } from 'sketch-svg-match'
import type {
  CollectionFilter,
  CollectionFilterCounts,
  SettingsCategory,
  SettingsTab,
  SettingsTheme,
} from '../sekiso/behavior/settings'
import { View } from '@sekiso/vue'
import {
  categories,
  clearCachedCollections,
  collections,
  downloadAndInstall,
  isCached,
  isDownloading,
  removeCachedCollection,
  syncCachedCollections,
} from '../data'
import { isLocalMode } from '../env'
import { themeOrder, themes } from '../sekiso/app'
import { COLLECTION_FILTERS, SETTINGS_TABS } from '../sekiso/behavior/settings'
import { settingsView } from '../sekiso/views/settings'
import {
  autoCacheFavorites,
  isExcludedByLicense,
  isExcludedCategory,
  isExcludedCollection,
  isFavoritedCollection,
  preferFullCollectionCache,
  savedLicenseIds,
  sketchAlgorithm,
  themeName,
  toggleExcludedCategory,
  toggleExcludedCollection,
  toggleFavoriteCollection,
  useCollectionIcons,
} from '../store'
import { getCollectionLicenseId } from '../utils/collection-license'
import { cleanupQuery } from '../utils/query'

const SKETCH_ALGORITHMS: readonly SketchAlgorithm[] = [
  'hybrid',
  'hog',
  'distance-grid',
  'dhash',
]

const route = useRoute()
const router = useRouter()

onMounted(() => {
  void syncCachedCollections()
})

function firstQuery(value: unknown): string {
  if (Array.isArray(value)) {
    return typeof value[0] === 'string'
      ? value[0]
      : ''
  }
  return typeof value === 'string'
    ? value
    : ''
}

const activeTab = computed<SettingsTab>({
  get() {
    const raw = firstQuery(route.query.tab)
    return (SETTINGS_TABS as readonly string[]).includes(raw)
      ? raw as SettingsTab
      : 'general'
  },
  set(tab) {
    router.replace({
      query: cleanupQuery({
        ...route.query,
        tab: tab === 'general'
          ? ''
          : tab,
        filter: tab === 'collections'
          ? firstQuery(route.query.filter)
          : '',
        q: tab === 'collections'
          ? firstQuery(route.query.q)
          : '',
      }),
    })
  },
})

const collectionFilter = computed<CollectionFilter>({
  get() {
    const raw = firstQuery(route.query.filter)
    return (COLLECTION_FILTERS as readonly string[]).includes(raw)
      ? raw as CollectionFilter
      : 'all'
  },
  set(filter) {
    router.replace({
      query: cleanupQuery({
        ...route.query,
        tab: 'collections',
        filter: filter === 'all'
          ? ''
          : filter,
      }),
    })
  },
})

const collectionSearch = computed<string>({
  get() {
    return firstQuery(route.query.q)
  },
  set(q) {
    router.replace({
      query: cleanupQuery({
        ...route.query,
        tab: 'collections',
        q: q.trim()
          ? q
          : '',
      }),
    })
  },
})

/** A few colors of each theme, to preview it by */
const themeChoices: SettingsTheme[] = themeOrder.map(name => ({
  name,
  swatches: ['surface', 'fg', 'accent', 'star'].map(token => themes[name]!.tokens[token]!),
}))

const licenseCounts: Record<string, number> = Object.create(null)
for (const collection of collections) {
  const id = getCollectionLicenseId(collection.license)
  licenseCounts[id] = (licenseCounts[id] ?? 0) + 1
}
const licenses = Object.keys(licenseCounts).sort()

const licenseMatchedCollections = computed(() =>
  collections.filter(collection => !isExcludedByLicense(collection)),
)

const cachedCount = computed(() =>
  collections.reduce((sum, collection) => sum + (isCached(collection.id)
    ? 1
    : 0), 0),
)

const collectionCounts = computed<CollectionFilterCounts>(() => {
  const list = licenseMatchedCollections.value
  let favorited = 0
  let cached = 0
  let hidden = 0
  for (const collection of list) {
    if (isFavoritedCollection(collection.id))
      favorited++
    if (isCached(collection.id))
      cached++
    if (isExcludedCollection(collection))
      hidden++
  }
  return {
    all: list.length,
    favorited,
    cached,
    hidden,
  }
})

const settingsCategories = computed<SettingsCategory[]>(() => {
  const query = collectionSearch.value.trim().toLowerCase()
  const filter = collectionFilter.value

  return categories.map((category) => {
    const items = licenseMatchedCollections.value
      .filter((collection) => {
        if (collection.category !== category)
          return false
        if (query) {
          const haystack = `${collection.name} ${collection.id} ${collection.category ?? ''} ${collection.author?.name ?? ''}`.toLowerCase()
          if (!haystack.includes(query))
            return false
        }
        const fav = isFavoritedCollection(collection.id)
        const cached = isCached(collection.id)
        const excluded = isExcludedCollection(collection)
        if (filter === 'favorited' && !fav)
          return false
        if (filter === 'cached' && !cached)
          return false
        if (filter === 'hidden' && !excluded)
          return false
        return true
      })
      .map(collection => ({
        id: collection.id,
        name: collection.name,
        total: collection.total,
        size: collection.size,
        favorite: isFavoritedCollection(collection.id),
        excluded: isExcludedCollection(collection),
        cached: isCached(collection.id),
        downloading: isDownloading(collection.id),
      }))

    return {
      name: category,
      hidden: Boolean(isExcludedCategory(category)),
      collections: items,
    }
  }).filter(category => category.collections.length > 0)
})

function toggleLicense(id: string) {
  const selected = new Set(savedLicenseIds.value ?? licenses)
  if (!selected.delete(id))
    selected.add(id)
  savedLicenseIds.value = licenses.every(license => selected.has(license))
    ? null
    : [...selected].sort()
}

const options = computed(() => ({
  tab: activeTab.value,
  collectionFilter: collectionFilter.value,
  collectionCounts: collectionCounts.value,
  cachedCount: cachedCount.value,
  canManageCache: !isLocalMode,
  search: collectionSearch.value,
  theme: themeName.value,
  themes: themeChoices,
  collectionIcons: useCollectionIcons.value,
  autoCacheFavorites: autoCacheFavorites.value,
  preferFullCache: preferFullCollectionCache.value,
  licenses,
  licenseCounts,
  selectedLicenses: savedLicenseIds.value ?? licenses,
  categories: settingsCategories.value,
  sketchAlgorithm: sketchAlgorithm.value,
  sketchAlgorithms: SKETCH_ALGORITHMS,
  setTab: (tab: SettingsTab) => activeTab.value = tab,
  setCollectionFilter: (filter: CollectionFilter) => collectionFilter.value = filter,
  setSearch: (search: string) => collectionSearch.value = search,
  setTheme: (name: string) => themeName.value = name,
  setSketchAlgorithm: (algo: string) => sketchAlgorithm.value = algo as SketchAlgorithm,
  toggleCollectionIcons: () => useCollectionIcons.value = !useCollectionIcons.value,
  toggleAutoCacheFavorites: () => autoCacheFavorites.value = !autoCacheFavorites.value,
  togglePreferFullCache: () => preferFullCollectionCache.value = !preferFullCollectionCache.value,
  downloadCollection: (id: string) => void downloadAndInstall(id),
  removeCachedCollection: (id: string) => void removeCachedCollection(id),
  clearCache: () => void clearCachedCollections(),
  toggleLicense,
  selectAllLicenses: () => savedLicenseIds.value = null,
  clearLicenses: () => savedLicenseIds.value = [],
  toggleCategory: toggleExcludedCategory,
  toggleFavorite: toggleFavoriteCollection,
  toggleCollection: toggleExcludedCollection,
}))
</script>

<template>
  <WithNavbar>
    <View :of="settingsView" :options="options" />
  </WithNavbar>
</template>
