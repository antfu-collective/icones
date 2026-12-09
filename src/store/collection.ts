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
  tryInstallFromLocal,
} from '../data'
import { buildFavoritedCollection, getAllCollectionCategories, getAllCollectionVariants } from '../data/all-filters'
import { isLocalMode } from '../env'
import { useSearch } from '../hooks'
import { favoritedCollectionIds, isExcludedCollection, recentIconIds } from './localstorage'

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
  return {
    id: 'all',
    name: 'All',
    icons: active.flatMap(c => c.icons.map(i => `${c.id}:${i}`)),
    categories: getAllCollectionCategories(active),
    variants: getAllCollectionVariants(active),
  }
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

const recentIconsCollection = computed((): CollectionMeta => ({
  id: 'recent',
  name: 'Recent',
  icons: recentIconIds.value,
  categories: Object.fromEntries(
    Array.from(new Set(
      recentIconIds.value.map(i => i.split(':')[0]),
    ))
      .map(id => [
        collections.find(i => i.id === id)?.name || id,
        recentIconIds.value.filter(i => i.startsWith(`${id}:`)),
      ]),
  ),
}))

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
    if (isLocalMode)
      installed.value = await downloadAndInstall(id)
    else
      installed.value = await tryInstallFromLocal(id)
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
    void cacheFavoritedCollections()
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
