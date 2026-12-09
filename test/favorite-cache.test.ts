import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

class MemoryStorage {
  private store = new Map<string, string>()

  get length() {
    return this.store.size
  }

  clear() {
    this.store.clear()
  }

  reset(initial: Record<string, string> = {}) {
    this.store.clear()
    for (const [k, v] of Object.entries(initial))
      this.store.set(k, v)
  }

  getItem(key: string) {
    return this.store.get(key) ?? null
  }

  key(index: number) {
    return Array.from(this.store.keys())[index] ?? null
  }

  removeItem(key: string) {
    this.store.delete(key)
  }

  setItem(key: string, value: string) {
    this.store.set(key, String(value))
  }
}

class MockStorageEvent {
  type: string
  key: string | null
  oldValue: string | null
  newValue: string | null
  storageArea: Storage | null

  constructor(type: string, init: Record<string, any> = {}) {
    this.type = type
    this.key = init.key ?? null
    this.oldValue = init.oldValue ?? null
    this.newValue = init.newValue ?? null
    this.storageArea = init.storageArea ?? null
  }
}

function createIconSet(prefix: string, icons: string[], categories?: Record<string, string[]>) {
  return {
    prefix,
    icons: Object.fromEntries(icons.map(name => [
      name,
      { body: '<path d="M0 0h24v24H0z"/>' },
    ])),
    categories,
    width: 24,
    height: 24,
  }
}

const idbStore = new Map<string, any>()
const loadCollectionMock = vi.fn(async (id: string) => idbStore.get(id))
const saveCollectionMock = vi.fn(async (id: string, data: any) => {
  idbStore.set(id, { id, data })
})
const addCollectionMock = vi.fn()

vi.mock('../src/store/indexedDB', () => ({
  loadCollection: loadCollectionMock,
  saveCollection: saveCollectionMock,
  loadSketchIndex: vi.fn(async () => null),
  saveSketchIndex: vi.fn(async () => {}),
}))

vi.mock('iconify-icon', () => ({
  addCollection: addCollectionMock,
}))

const sharedLocalStorage = new MemoryStorage()
const windowListeners = new Map<string, Set<(...args: any[]) => void>>()
const sharedWindow = {
  localStorage: sharedLocalStorage,
  addEventListener: vi.fn((event: string, fn: (...args: any[]) => void) => {
    if (!windowListeners.has(event))
      windowListeners.set(event, new Set())
    windowListeners.get(event)!.add(fn)
  }),
  removeEventListener: vi.fn((event: string, fn: (...args: any[]) => void) => {
    windowListeners.get(event)?.delete(fn)
  }),
  dispatchEvent: vi.fn(),
  matchMedia: vi.fn(() => ({
    matches: false,
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })),
}

function setupBrowser(initialStorage: Record<string, string> = {}) {
  sharedLocalStorage.reset(initialStorage)
  windowListeners.clear()
  vi.stubGlobal('Storage', MemoryStorage)
  vi.stubGlobal('StorageEvent', MockStorageEvent)
  vi.stubGlobal('localStorage', sharedLocalStorage)
  vi.stubGlobal('location', {
    protocol: 'https:',
    origin: 'https://icones.js.org',
    href: 'https://icones.js.org/',
  })
  vi.stubGlobal('window', sharedWindow)
  vi.stubGlobal('document', {
    createElement: vi.fn(() => ({})),
    documentElement: {
      classList: {
        toggle: vi.fn(),
      },
      setAttribute: vi.fn(),
    },
  })
}

function emitWindowEvent(event: string) {
  for (const fn of windowListeners.get(event) ?? [])
    fn()
}

async function flushAsync() {
  await Promise.resolve()
  await new Promise(resolve => setTimeout(resolve, 10))
}

describe('automatic caching of favorited collections', () => {
  beforeEach(() => {
    vi.resetModules()
    idbStore.clear()
    loadCollectionMock.mockClear()
    saveCollectionMock.mockClear()
    addCollectionMock.mockClear()
    setupBrowser()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('restores cached favorites from IndexedDB and downloads missing ones on startup', async () => {
    const lucideData = createIconSet('lucide', ['home', 'star'])
    const carbonData = createIconSet('carbon', ['add', 'search'])
    idbStore.set('carbon', { id: 'carbon', data: carbonData })

    setupBrowser({
      'icones-fav-collections': JSON.stringify(['carbon', 'lucide']),
    })

    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/collections/lucide.json') {
        return {
          ok: true,
          json: async () => lucideData,
        }
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const data = await import('../src/data')
    const stop = data.setupFavoriteCollectionAutoCache()
    await flushAsync()

    expect(data.isInstalled('carbon')).toBe(true)
    expect(data.isInstalled('lucide')).toBe(true)
    expect(data.isMetaLoaded('carbon')).toBe(true)
    expect(data.isMetaLoaded('lucide')).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/collections/lucide.json')
    expect(saveCollectionMock).toHaveBeenCalledTimes(1)
    expect(saveCollectionMock).toHaveBeenCalledWith('lucide', lucideData)
    expect(idbStore.get('lucide')?.data).toEqual(lucideData)

    stop()
  })

  it('automatically caches a collection when favorited via toggleFavoriteCollection', async () => {
    const mdiData = createIconSet('mdi', ['home', 'account'], {
      Home: ['home'],
    })

    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/collections/mdi.json') {
        return {
          ok: true,
          json: async () => mdiData,
        }
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const storage = await import('../src/store/localstorage')
    const data = await import('../src/data')
    const stop = data.setupFavoriteCollectionAutoCache()

    expect(data.isInstalled('mdi')).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()

    storage.toggleFavoriteCollection('mdi')
    await flushAsync()

    expect(data.isInstalled('mdi')).toBe(true)
    expect(saveCollectionMock).toHaveBeenCalledWith('mdi', mdiData)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    // Meta is already populated from the cached collection data with no extra fetch
    const meta = await data.getCollectionMeta('mdi')
    expect(meta?.icons).toEqual(['home', 'account'])
    expect(meta?.categories).toEqual({
      Home: ['home'],
    })
    expect(fetchMock).toHaveBeenCalledTimes(1)

    stop()
  })

  it('deduplicates concurrent downloads and skips items unfavorited while queued', async () => {
    const lucideData = createIconSet('lucide', ['home'])
    const carbonData = createIconSet('carbon', ['add'])

    let resolveLucide!: (value: any) => void
    const lucidePromise = new Promise((resolve) => {
      resolveLucide = resolve
    })

    const fetchMock = vi.fn((url: string) => {
      if (url === '/collections/lucide.json')
        return lucidePromise
      if (url === '/collections/carbon.json') {
        return Promise.resolve({
          ok: true,
          json: async () => carbonData,
        })
      }
      return Promise.reject(new Error(`Unexpected fetch: ${url}`))
    })
    vi.stubGlobal('fetch', fetchMock)

    const storage = await import('../src/store/localstorage')
    const data = await import('../src/data')

    // Most recently favorited ('lucide') is downloaded first; 'carbon' waits in queue
    storage.favoritedCollectionIds.value = ['carbon', 'lucide']
    const cacheTask = data.cacheFavoritedCollections()
    // Concurrent explicit download of 'lucide' reuses the same in-flight fetch
    const concurrentDownload = data.downloadAndInstall('lucide')
    await Promise.resolve()

    // Unfavorite 'carbon' while 'lucide' is still downloading
    storage.toggleFavoriteCollection('carbon')

    resolveLucide({
      ok: true,
      json: async () => lucideData,
    })
    await Promise.all([cacheTask, concurrentDownload])

    expect(data.isInstalled('lucide')).toBe(true)
    expect(data.isInstalled('carbon')).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/collections/lucide.json')
  })

  it('skips excluded or deprecated favorites until enabled', async () => {
    const featherData = createIconSet('feather', ['home'])
    setupBrowser({
      'icones-fav-collections': JSON.stringify(['feather']),
    })

    const fetchMock = vi.fn(async (url: string) => {
      if (url === '/collections/feather.json') {
        return {
          ok: true,
          json: async () => featherData,
        }
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const storage = await import('../src/store/localstorage')
    const data = await import('../src/data')
    const stop = data.setupFavoriteCollectionAutoCache()
    await flushAsync()

    // Deprecated sets are excluded by default so feather is not downloaded
    expect(data.isInstalled('feather')).toBe(false)
    expect(fetchMock).not.toHaveBeenCalled()

    // Enabling deprecated sets triggers caching for the favorited deprecated set
    storage.toggleExcludedCategory(storage.DEPRECATED_CATEGORY)
    await flushAsync()

    expect(data.isInstalled('feather')).toBe(true)
    expect(fetchMock).toHaveBeenCalledTimes(1)
    expect(fetchMock).toHaveBeenCalledWith('/collections/feather.json')

    stop()
  })

  it('retries caching favorited collections when the browser comes back online', async () => {
    const lucideData = createIconSet('lucide', ['home'])

    let online = false
    const fetchMock = vi.fn(async (url: string) => {
      if (!online)
        throw new Error('Offline')
      if (url === '/collections/lucide.json') {
        return {
          ok: true,
          json: async () => lucideData,
        }
      }
      throw new Error(`Unexpected fetch: ${url}`)
    })
    vi.stubGlobal('fetch', fetchMock)

    const storage = await import('../src/store/localstorage')
    const data = await import('../src/data')
    const stop = data.setupFavoriteCollectionAutoCache()

    storage.toggleFavoriteCollection('lucide')
    await flushAsync()

    expect(data.isInstalled('lucide')).toBe(false)
    expect(fetchMock).toHaveBeenCalledTimes(1)

    online = true
    emitWindowEvent('online')
    await flushAsync()

    expect(data.isInstalled('lucide')).toBe(true)
    expect(saveCollectionMock).toHaveBeenCalledWith('lucide', lucideData)
    expect(fetchMock).toHaveBeenCalledTimes(2)

    stop()
  })

  it('falls back to IndexedDB cached collection data for metadata and /collection/favorited offline', async () => {
    const lucideData = createIconSet('lucide', ['home', 'search'])
    idbStore.set('lucide', { id: 'lucide', data: lucideData })

    setupBrowser({
      'icones-fav-collections': JSON.stringify(['lucide']),
    })

    const fetchMock = vi.fn(async () => {
      throw new Error('Offline')
    })
    vi.stubGlobal('fetch', fetchMock)

    const data = await import('../src/data')
    const collectionStore = await import('../src/store/collection')

    const meta = await data.getCollectionMeta('lucide')
    expect(meta?.id).toBe('lucide')
    expect(meta?.icons).toEqual(['home', 'search'])

    await collectionStore.setCurrentCollection('favorited')
    await flushAsync()

    expect(data.isInstalled('lucide')).toBe(true)
    expect(collectionStore.useCurrentCollection().value?.icons).toEqual([
      'lucide:home',
      'lucide:search',
    ])
  })
})
