import type { CollectionMeta } from '../data'
import {
  cacheFavoritedCollections,
  collections,
  downloadAndInstall,
  enabledCollections,
  getCollectionMeta,
  getFullMeta,
  isInstalled,
  isMetaLoaded,
  restoreFavoritedCollectionsFromLocal,
  tryInstallFromLocal,
} from '../data'
import { buildAllIconsCollection, buildFavoritedCollection } from '../data/all-filters'
import { isLocalMode } from '../env'
import { useSearch } from '../hooks'
import {
  autoCacheFavorites,
  favoritedCollectionIds,
  isExcludedByLicense,
  isExcludedCollection,
  preferFullCollectionCache,
  recentIconIds,
  savedLicenseIds,
} from './localstorage'

const currentCollectionId = ref('')
const loaded = ref(false)
const installed = ref(false)
const collection = shallowRef<CollectionMeta | null>(null)
const allMeta = shallowRef<readonly CollectionMeta[] | null>(null)

export const getSearchResults = createSharedComposable(() => {
  return useSearch(collection)
})

export function useCurrentCollection() {
  return collection
}

export function isCurrentCollectionLoading() {
  return computed(() => !loaded.value)
}

const allIconsCollection = computed((): CollectionMeta | null => {
  if (!allMeta.value)
    return null
  const active = allMeta.value.filter(c => !isExcludedCollection(c))
  return markRaw(buildAllIconsCollection(active))
})

watch(allIconsCollection, (value) => {
  if (currentCollectionId.value === 'all' && value)
    collection.value = value
})

const favoritedEnabledIds = computed(() => {
  const index = new Map(favoritedCollectionIds.value.map((id, i) => [id, i]))
  return enabledCollections.value
    .filter(c => index.has(c.id))
    .sort((a, b) => index.get(b.id)! - index.get(a.id)!)
    .map(c => c.id)
})

let favoritedRequestId = 0

async function refreshFavoritedCollection() {
  const requestId = ++favoritedRequestId
  const ids = favoritedEnabledIds.value
  const metas = (await Promise.all(
    ids.map(id => getCollectionMeta(id).catch(() => null)),
  )).filter((meta): meta is CollectionMeta => Boolean(meta))
  if (currentCollectionId.value !== 'favorited' || requestId !== favoritedRequestId)
    return collection.value
  collection.value = buildFavoritedCollection(metas)
  loaded.value = true
  return collection.value
}

watch(favoritedEnabledIds, () => {
  if (currentCollectionId.value === 'favorited')
    void refreshFavoritedCollection()
})

const recentIconsCollection = computed((): CollectionMeta => {
  const categories: Record<string, string[]> = Object.create(null)
  const icons = recentIconIds.value.filter((icon) => {
    const id = icon.split(':')[0]
    const info = collections.find(c => c.id === id)
    if (isExcludedByLicense(info ?? {}))
      return false
    const group = categories[info?.name || id] ??= []
    group.push(icon)
    return true
  })
  return {
    id: 'recent',
    name: 'Recent',
    icons,
    categories,
  }
})

export const recentIconCount = computed(() => recentIconsCollection.value.icons.length)

watch(savedLicenseIds, () => {
  if (currentCollectionId.value === 'recent')
    collection.value = recentIconsCollection.value
})

export async function setCurrentCollection(id: string) {
  currentCollectionId.value = id

  if (!id) {
    loaded.value = false
    installed.value = false
    collection.value = null
    return collection.value
  }

  loaded.value = isMetaLoaded(id)
  installed.value = isInstalled(id)

  if (!installed.value) {
    if (isLocalMode) {
      installed.value = await downloadAndInstall(id)
    }
    else {
      installed.value = await tryInstallFromLocal(id)
      if (!installed.value && preferFullCollectionCache.value)
        installed.value = await downloadAndInstall(id)
    }
  }

  if (currentCollectionId.value !== id)
    return collection.value

  if (id === 'all') {
    allMeta.value = await getFullMeta()
    if (currentCollectionId.value !== 'all')
      return collection.value
    collection.value = allIconsCollection.value
    loaded.value = true
  }
  else if (id === 'favorited') {
    if (autoCacheFavorites.value)
      void cacheFavoritedCollections()
    else
      void restoreFavoritedCollectionsFromLocal()
    await refreshFavoritedCollection()
  }
  else if (id === 'recent') {
    collection.value = recentIconsCollection.value
    loaded.value = true
  }
  else {
    const meta = await getCollectionMeta(id)
    if (currentCollectionId.value !== id)
      return collection.value
    collection.value = meta
    loaded.value = true
  }

  return collection.value
}
