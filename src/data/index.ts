import type { IconifyJSON } from 'iconify-icon'
import type { CollectionLicense } from '../utils/collection-license'
import { notNullish } from '@antfu/utils'
import { AsyncFzf } from 'fzf'
import { addCollection } from 'iconify-icon'
import { isLocalMode, staticPath } from '../env'
import { clearCollections, deleteCollection, listCachedCollectionIds, loadCollection, saveCollection } from '../store/indexedDB'
import {
  autoCacheFavorites,
  favoritedCollectionIds,
  isExcludedCollection,
  recentCollectionIds,
} from '../store/localstorage'
import { inProgress, progressMessage } from '../store/progress'
import { flushLoadedSubscribers, setPrepackedResolver } from '../utils/icon-render'
import infoJSON from './collections-info.json'
import { getVariantCategories } from './variant-category'

export const specialTabs = ['all', 'favorited', 'recent']

export type PresentType = 'favorite' | 'recent' | 'normal'

export interface CollectionInfo {
  id: string
  name: string
  author?: { name: string, url: string }
  license?: CollectionLicense
  url?: string
  samples?: string[]
  sampleIcons?: string[]
  category?: string
  tags?: string[]
  palette?: boolean | string
  total?: number
  size?: string
  prepacked?: IconifyJSON
  /**
   * The icon set was deprecated and is no longer available
   */
  hidden?: boolean
}

export interface CollectionMeta extends CollectionInfo {
  icons: string[]
  categories?: Record<string, string[]>
  prefixes?: Record<string, string>
  suffixes?: Record<string, string>
  variants?: Record<string, string[]>
}

const loadedMeta = shallowRef<readonly CollectionMeta[]>([])
const loadedMetaMap = new Map<string, CollectionMeta>()
const variantsComputed = new WeakSet<CollectionMeta>()
const installed = shallowRef<string[]>([])
const installedSet = new Set<string>()
const cachedInDB = shallowRef<string[]>([])
const cachedInDBSet = new Set<string>()
const downloading = shallowRef<string[]>([])
const downloadingSet = new Set<string>()
const localInstallInFlight = new Map<string, Promise<boolean>>()
const downloadInFlight = new Map<string, Promise<boolean>>()

export const collections = infoJSON.map(c => markRaw(Object.freeze(c as any as CollectionInfo)))
const collectionMap = new Map(collections.map(c => [c.id, c]))
const prepackedMap = new Map<string, IconifyJSON>()
for (const collection of collections) {
  if (collection.prepacked)
    prepackedMap.set(collection.id, collection.prepacked)
}

/**
 * Lazily installs the prepacked preview icons of a single collection on first demand.
 */
export function ensurePrepacked(prefix: string) {
  const prepacked = prepackedMap.get(prefix)
  if (!prepacked)
    return
  prepackedMap.delete(prefix)
  addCollection(prepacked as any)
}

setPrepackedResolver(ensurePrepacked)
export const enabledCollections = computed(() => collections.filter(c => !isExcludedCollection(c)))

export const categories = Array.from(new Set(collections.map(i => i.category).filter(notNullish)))

export const categorySearch = ref('')

const fzf = computed(() => markRaw(new AsyncFzf(enabledCollections.value, {
  casing: 'case-insensitive',
  fuzzy: 'v1',
  selector: v => `${v.name} ${v.id} ${v.category ?? ''} ${v.author?.name ?? ''}`,
})))

export const filteredCollections = shallowRef<CollectionInfo[]>(enabledCollections.value)

let searchId = 0
watch([categorySearch, enabledCollections], ([q]) => {
  const id = ++searchId
  const query = q.trim()
  if (!query) {
    filteredCollections.value = enabledCollections.value
  }
  else {
    fzf.value.find(query).then((result) => {
      if (id === searchId)
        filteredCollections.value = result.map(i => i.item)
    }).catch(() => {
      // The search is canceled
    })
  }
})

function indexMap(ids: string[]) {
  return new Map(ids.map((id, index) => [id, index]))
}

const favoritedIndex = computed(() => indexMap(favoritedCollectionIds.value))
const recentIndex = computed(() => indexMap(recentCollectionIds.value))

export const sortedCollectionsInfo = computed(() => {
  const index = favoritedIndex.value
  // Copy before sorting, to keep `filteredCollections` in the fzf order
  return [...filteredCollections.value]
    .sort((a, b) => (index.get(b.id) ?? -1) - (index.get(a.id) ?? -1))
})

export const favoritedCollections = computed(() => {
  const index = favoritedIndex.value
  return filteredCollections.value.filter(i => index.has(i.id))
    .sort((a, b) => index.get(b.id)! - index.get(a.id)!)
})

export const recentCollections = computed(() => {
  const index = recentIndex.value
  return filteredCollections.value.filter(i => index.has(i.id))
    .sort((a, b) => index.get(b.id)! - index.get(a.id)!)
})

export function isInstalled(id: string) {
  // Touch reactive ref so computeds re-run when a collection gets installed
  void installed.value
  return installedSet.has(id)
}
export function isCached(id: string) {
  void installed.value
  void cachedInDB.value
  return installedSet.has(id) || cachedInDBSet.has(id)
}
export function isDownloading(id: string) {
  void downloading.value
  return downloadingSet.has(id)
}
export function isMetaLoaded(id: string) {
  void loadedMeta.value
  return loadedMetaMap.has(id)
}

function markInstalled(id: string) {
  if (!installedSet.has(id)) {
    installedSet.add(id)
    installed.value = [...installed.value, id]
  }
}

function markCached(id: string) {
  if (!cachedInDBSet.has(id)) {
    cachedInDBSet.add(id)
    cachedInDB.value = [...cachedInDB.value, id]
  }
}

function setDownloading(id: string, active: boolean) {
  if (active) {
    if (!downloadingSet.has(id)) {
      downloadingSet.add(id)
      downloading.value = [...downloading.value, id]
    }
  }
  else if (downloadingSet.delete(id)) {
    downloading.value = downloading.value.filter(item => item !== id)
  }
}

export async function syncCachedCollections() {
  if (isLocalMode)
    return
  const ids = await listCachedCollectionIds()
  let changed = false
  for (const id of ids) {
    if (!collectionMap.has(id))
      continue
    if (!cachedInDBSet.has(id)) {
      cachedInDBSet.add(id)
      changed = true
    }
  }
  if (changed)
    cachedInDB.value = Array.from(cachedInDBSet)
}

export async function removeCachedCollection(id: string) {
  if (isLocalMode)
    return
  await deleteCollection(id)
  if (cachedInDBSet.delete(id))
    cachedInDB.value = cachedInDB.value.filter(item => item !== id)
  if (installedSet.delete(id))
    installed.value = installed.value.filter(item => item !== id)
}

export async function clearCachedCollections() {
  if (isLocalMode)
    return
  await clearCollections()
  cachedInDBSet.clear()
  cachedInDB.value = []
  installedSet.clear()
  installed.value = []
}

// install any remaining preview icons (used only when eager preload is requested)
export function preInstall() {
  for (const [id, prepacked] of prepackedMap) {
    addCollection(prepacked as any)
    prepackedMap.delete(id)
  }
}

function registerMeta(meta: CollectionMeta) {
  if (loadedMetaMap.has(meta.id))
    return
  const frozen = markRaw(Object.freeze(meta))
  loadedMetaMap.set(frozen.id, frozen)
  loadedMeta.value = [
    ...loadedMeta.value,
    frozen,
  ]
}

function buildMetaFromCollectionData(id: string, data: IconifyJSON): CollectionMeta | null {
  const info = collectionMap.get(id)
  if (!info || !data || typeof data.icons !== 'object' || !data.icons)
    return null
  const ext = data as IconifyJSON & {
    categories?: Record<string, string[]>
    prefixes?: Record<string, string>
    suffixes?: Record<string, string>
  }
  const icons = Object.keys(data.icons).filter(name => !(data.icons[name] as { hidden?: boolean } | undefined)?.hidden)
  const meta: CollectionMeta = {
    ...info,
    icons,
    categories: ext.categories,
    prefixes: ext.prefixes,
    suffixes: ext.suffixes,
  }
  meta.variants ||= getVariantCategories(meta)
  variantsComputed.add(meta)
  return meta
}

function installCollectionData(id: string, data: IconifyJSON) {
  addCollection(data)
  markInstalled(id)
  flushLoadedSubscribers()
  const meta = buildMetaFromCollectionData(id, data)
  if (meta)
    registerMeta(meta)
}

function isCacheableFavorite(id: string) {
  if (specialTabs.includes(id))
    return false
  const info = collectionMap.get(id)
  return Boolean(info && !isExcludedCollection(info))
}

export async function tryInstallFromLocal(id: string) {
  if (specialTabs.includes(id) || !collectionMap.has(id))
    return false

  if (isLocalMode)
    return true

  if (installedSet.has(id))
    return true

  const existing = localInstallInFlight.get(id)
  if (existing)
    return existing

  const task = (async () => {
    const result = await loadCollection(id)
    if (!result || !result.data || typeof result.data.icons !== 'object' || !result.data.icons)
      return false

    markCached(id)
    installCollectionData(id, result.data)
    return true
  })()

  localInstallInFlight.set(id, task)
  try {
    return await task
  }
  finally {
    localInstallInFlight.delete(id)
  }
}

// load full iconset
export async function downloadAndInstall(id: string) {
  if (specialTabs.includes(id) || !collectionMap.has(id))
    return false

  if (installedSet.has(id))
    return true

  const existing = downloadInFlight.get(id)
  if (existing)
    return existing

  const task = (async () => {
    setDownloading(id, true)
    try {
      const res = await fetch(`${staticPath}/collections/${id}.json`)
      if (res.ok === false)
        return false

      const data = Object.freeze(await res.json()) as IconifyJSON
      if (!data || typeof data.icons !== 'object' || !data.icons)
        return false

      installCollectionData(id, data)

      if (!isLocalMode) {
        markCached(id)
        void saveCollection(id, data)
      }

      return true
    }
    catch {
      return false
    }
    finally {
      setDownloading(id, false)
    }
  })()

  downloadInFlight.set(id, task)
  try {
    return await task
  }
  finally {
    downloadInFlight.delete(id)
  }
}

export async function cacheCollection(id: string) {
  progressMessage.value = 'Downloading...'
  inProgress.value = true
  try {
    await nextTick()
    return await downloadAndInstall(id)
  }
  finally {
    inProgress.value = false
  }
}

let favoriteCachePromise: Promise<void> | null = null
let favoriteCacheDirty = false

/**
 * Automatically install favorited icon sets from IndexedDB, or download and cache
 * any that are not yet stored locally. Most recently favorited sets are prioritized.
 */
export function cacheFavoritedCollections(): Promise<void> {
  favoriteCacheDirty = true
  if (favoriteCachePromise)
    return favoriteCachePromise

  favoriteCachePromise = (async () => {
    while (favoriteCacheDirty) {
      favoriteCacheDirty = false
      const targets = Array.from(new Set([...favoritedCollectionIds.value].reverse()))
        .filter(id => isCacheableFavorite(id) && !installed.value.includes(id))

      if (!targets.length)
        continue

      const toDownload = new Set<string>()
      if (!isLocalMode) {
        await Promise.all(targets.map(async (id) => {
          const loaded = await tryInstallFromLocal(id)
          if (!loaded)
            toDownload.add(id)
        }))
      }
      else {
        for (const id of targets)
          toDownload.add(id)
      }

      for (const id of targets) {
        if (!toDownload.has(id))
          continue
        if (!autoCacheFavorites.value)
          break
        if (!favoritedCollectionIds.value.includes(id) || !isCacheableFavorite(id) || installed.value.includes(id))
          continue
        await downloadAndInstall(id)
      }
    }
  })().finally(() => {
    favoriteCachePromise = null
  })

  return favoriteCachePromise
}

/**
 * Restore any already-cached favorited icon sets from IndexedDB without fetching from the network.
 */
export async function restoreFavoritedCollectionsFromLocal(): Promise<void> {
  if (isLocalMode)
    return
  const targets = Array.from(new Set([...favoritedCollectionIds.value].reverse()))
    .filter(id => isCacheableFavorite(id) && !installedSet.has(id))
  if (!targets.length)
    return
  await Promise.all(targets.map(id => tryInstallFromLocal(id)))
}

/**
 * Watch favorited collections and automatically cache them in the browser
 * when enabled, retrying when the browser regains network connectivity.
 */
export function setupFavoriteCollectionAutoCache() {
  const stopWatch = watch(
    () => autoCacheFavorites.value
      ? favoritedCollectionIds.value.filter(isCacheableFavorite)
      : [],
    (ids) => {
      if (ids.length > 0)
        void cacheFavoritedCollections()
    },
    { immediate: true },
  )

  const onOnline = () => {
    if (autoCacheFavorites.value && favoritedCollectionIds.value.some(isCacheableFavorite))
      void cacheFavoritedCollections()
  }

  if (typeof window !== 'undefined' && typeof window.addEventListener === 'function')
    window.addEventListener('online', onOnline)

  return () => {
    stopWatch()
    if (typeof window !== 'undefined' && typeof window.removeEventListener === 'function')
      window.removeEventListener('online', onOnline)
  }
}

export async function getCollectionMeta(id: string): Promise<CollectionMeta | null> {
  let meta: CollectionMeta | undefined | null = loadedMetaMap.get(id)
  if (meta) {
    if (!variantsComputed.has(meta)) {
      variantsComputed.add(meta)
      const variants = meta.variants ?? getVariantCategories(meta)
      if (variants && variants !== meta.variants) {
        const updated = markRaw(Object.freeze({ ...meta, variants }))
        variantsComputed.add(updated)
        loadedMetaMap.set(id, updated)
        return updated
      }
    }
    return meta
  }

  try {
    const res = await fetch(`${staticPath}/collections/${id}-meta.json`)
    if (res.ok !== false)
      meta = await res.json()
  }
  catch {
    // Fall back to IndexedDB cache when offline or fetch fails
  }

  if (!meta && !isLocalMode) {
    const cached = await loadCollection(id)
    if (cached?.data)
      meta = buildMetaFromCollectionData(id, cached.data) ?? undefined
  }

  if (!meta)
    return null

  if (!variantsComputed.has(meta)) {
    meta.variants ||= getVariantCategories(meta)
    variantsComputed.add(meta)
  }

  const frozen = markRaw(Object.freeze(meta))
  registerMeta(frozen)

  return frozen
}

/**
 * Names of the categories that contain an icon, for example `['Home Automation', 'Places']` for `mdi:home`.
 */
export async function getIconCategories(icon: string): Promise<string[]> {
  const [prefix, name] = icon.split(':')
  const meta = await getCollectionMeta(prefix).catch(() => null)
  return Object.entries(meta?.categories || {})
    .filter(([, icons]) => icons.includes(name))
    .map(([category]) => category)
}

export async function getFullMeta() {
  if (loadedMeta.value.length === collections.length)
    return loadedMeta.value

  const full: CollectionMeta[] = await fetch(`${staticPath}/collections-meta.json`).then(r => r.json())
  for (const meta of full) {
    const frozen = markRaw(Object.freeze(meta))
    loadedMetaMap.set(frozen.id, frozen)
  }
  loadedMeta.value = markRaw(Object.freeze(full)) as CollectionMeta[]

  return loadedMeta.value
}
