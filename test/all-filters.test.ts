import type { CollectionMeta } from '../src/data'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  ALL_VARIANT_ORDER,
  buildAllIconsCollection,
  buildFavoritedCollection,
  getAllCollectionCategories,
  getAllCollectionVariants,
  pickAllCategoryPreviewIcon,
  pickAllVariantPreviewIcon,
  pickCategoryPreviewIcon,
  pickVariantPreviewIcons,
} from '../src/data/all-filters'

const sampleCollections: CollectionMeta[] = [
  {
    id: 'material-symbols',
    name: 'Material Symbols',
    category: 'Material',
    palette: false,
    icons: [
      'home',
      'home-outline',
      'duo',
      'border-color',
    ],
  },
  {
    id: 'lucide',
    name: 'Lucide',
    category: 'UI 24px',
    palette: false,
    tags: ['Uses Stroke'],
    icons: ['home', 'bold', 'chart-line'],
  },
  {
    id: 'ph',
    name: 'Phosphor',
    category: 'UI Other / Mixed Grid',
    palette: false,
    icons: [
      'heart',
      'heart-fill',
      'heart-duotone',
      'heart-bold',
    ],
  },
  {
    id: 'fluent-color',
    name: 'Fluent Color',
    category: 'UI Multicolor',
    palette: true,
    icons: ['heart-24', 'home-24'],
  },
  {
    id: 'pixelarticons',
    name: 'Pixelarticons',
    category: 'UI 24px',
    palette: false,
    icons: ['heart', 'home'],
  },
  {
    id: 'line-md',
    name: 'Material Line Icons',
    category: 'Material',
    palette: false,
    tags: ['Uses Stroke', 'Contains Animations'],
    icons: ['loading-loop', 'bell-filled', 'bell-twotone'],
  },
  {
    id: 'ic',
    name: 'Google Material Icons',
    category: 'Material',
    palette: false,
    icons: ['baseline-loop', 'outline-home', 'twotone-home'],
  },
]

describe('getAllCollectionCategories', () => {
  it('groups icons by collection category while preserving category order', () => {
    const categories = getAllCollectionCategories(sampleCollections)
    expect(Object.keys(categories)).toEqual([
      'Material',
      'UI 24px',
      'UI Other / Mixed Grid',
      'UI Multicolor',
    ])
    expect(categories.Material).toContain('material-symbols:home')
    expect(categories.Material).toContain('line-md:loading-loop')
    expect(categories['UI 24px']).toEqual([
      'lucide:home',
      'lucide:bold',
      'lucide:chart-line',
      'pixelarticons:heart',
      'pixelarticons:home',
    ])
  })
})

describe('getAllCollectionVariants', () => {
  it('classifies icons into universal variations without false positives', () => {
    const variants = getAllCollectionVariants(sampleCollections)
    expect(Object.keys(variants)).toEqual([...ALL_VARIANT_ORDER])

    // Line: stroked sets, outline variants, regular ph
    expect(variants.Line).toContain('material-symbols:home-outline')
    expect(variants.Line).toContain('lucide:home')
    expect(variants.Line).toContain('lucide:bold')
    expect(variants.Line).toContain('ph:heart')
    expect(variants.Line).toContain('ph:heart-bold')
    expect(variants.Line).toContain('ic:outline-home')

    // Filled: filled defaults and fill variants
    expect(variants.Filled).toContain('material-symbols:home')
    expect(variants.Filled).toContain('material-symbols:duo')
    expect(variants.Filled).toContain('material-symbols:border-color')
    expect(variants.Filled).toContain('ph:heart-fill')
    expect(variants.Filled).toContain('line-md:bell-filled')

    // Duotone: real duotone/twotone icons, NOT material-symbols:duo
    expect(variants.Duotone).toContain('ph:heart-duotone')
    expect(variants.Duotone).toContain('line-md:bell-twotone')
    expect(variants.Duotone).toContain('ic:twotone-home')
    expect(variants.Duotone).not.toContain('material-symbols:duo')

    // Color: palette: true collections only, NOT material-symbols:border-color
    expect(variants.Color).toEqual(['fluent-color:heart-24', 'fluent-color:home-24'])

    // Pixel: pixel-art collections
    expect(variants.Pixel).toEqual(['pixelarticons:heart', 'pixelarticons:home'])

    // Animated: sets with Contains Animations tag, NOT ic:baseline-loop
    expect(variants.Animated).toEqual([
      'line-md:loading-loop',
      'line-md:bell-filled',
      'line-md:bell-twotone',
    ])
    expect(variants.Animated).not.toContain('ic:baseline-loop')
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.restoreAllMocks()
  })

  it('supports interactive category and variant filtering in WebMCP searchIcons', async () => {
    vi.resetModules()
    const storage = new Map<string, string>()
    const localStorage = {
      get length() { return storage.size },
      clear: () => storage.clear(),
      getItem: (key: string) => storage.get(key) ?? null,
      key: (index: number) => Array.from(storage.keys())[index] ?? null,
      removeItem: (key: string) => storage.delete(key),
      setItem: (key: string, value: string) => storage.set(key, String(value)),
    }
    vi.stubGlobal('Storage', class {})
    vi.stubGlobal('localStorage', localStorage)
    vi.stubGlobal('location', {
      protocol: 'https:',
      origin: 'https://icones.js.org',
      href: 'https://icones.js.org/',
    })
    vi.stubGlobal('window', {
      localStorage,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      matchMedia: vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    })
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({})),
      documentElement: {
        classList: {
          toggle: vi.fn(),
        },
        setAttribute: vi.fn(),
      },
    })
    vi.stubGlobal('fetch', vi.fn(async () => ({
      json: async () => sampleCollections,
    })))

    const { searchIcons } = await import('../src/utils/agent-tools')

    const duotoneHomes = await searchIcons({
      query: 'home',
      variant: 'Duotone',
    })
    expect(duotoneHomes.icons).toContain('ic:twotone-home')
    expect(duotoneHomes.icons).not.toContain('lucide:home')

    const ui24Homes = await searchIcons({
      query: 'home',
      category: 'UI 24px',
      variant: 'Pixel',
    })
    expect(ui24Homes.icons).toEqual(['pixelarticons:home'])
  })

  it('builds a virtual favorited collection with prefixed icons, set categories, and universal variants', () => {
    const subset = sampleCollections.filter(c => c.id === 'lucide' || c.id === 'pixelarticons')
    const fav = buildFavoritedCollection(subset)
    expect(fav.id).toBe('favorited')
    expect(fav.name).toBe('Favorited')
    expect(fav.icons).toEqual([
      'lucide:home',
      'lucide:bold',
      'lucide:chart-line',
      'pixelarticons:heart',
      'pixelarticons:home',
    ])
    expect(Object.keys(fav.categories || {})).toEqual(['Lucide', 'Pixelarticons'])
    expect(fav.categories?.Lucide).toEqual(['lucide:home', 'lucide:bold', 'lucide:chart-line'])
    expect(Object.keys(fav.variants || {})).toEqual(['Line', 'Pixel'])
    expect(fav.variants?.Pixel).toEqual(['pixelarticons:heart', 'pixelarticons:home'])
  })

  it('searches only favorited collections in WebMCP searchIcons when collection is "favorited"', async () => {
    vi.resetModules()
    const storage = new Map<string, string>()
    const localStorage = {
      get length() { return storage.size },
      clear: () => storage.clear(),
      getItem: (key: string) => storage.get(key) ?? null,
      key: (index: number) => Array.from(storage.keys())[index] ?? null,
      removeItem: (key: string) => storage.delete(key),
      setItem: (key: string, value: string) => storage.set(key, String(value)),
    }
    vi.stubGlobal('Storage', class {})
    vi.stubGlobal('localStorage', localStorage)
    vi.stubGlobal('location', {
      protocol: 'https:',
      origin: 'https://icones.js.org',
      href: 'https://icones.js.org/',
    })
    vi.stubGlobal('window', {
      localStorage,
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
      matchMedia: vi.fn(() => ({
        matches: false,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
      })),
    })
    vi.stubGlobal('document', {
      createElement: vi.fn(() => ({})),
      documentElement: {
        classList: {
          toggle: vi.fn(),
        },
        setAttribute: vi.fn(),
      },
    })
    const metaById = new Map(sampleCollections.map(c => [c.id, c]))
    vi.stubGlobal('fetch', vi.fn(async (url: string) => {
      const match = /\/collections\/([^/]+)-meta\.json$/.exec(url)
      if (match) {
        const found = metaById.get(match[1])
        return {
          json: async () => found
            ? {
                ...found,
                icons: [...found.icons],
              }
            : null,
        }
      }
      return {
        json: async () => sampleCollections,
      }
    }))

    const { favoritedCollectionIds } = await import('../src/store/localstorage')
    const { searchIcons } = await import('../src/utils/agent-tools')

    favoritedCollectionIds.value = []
    const emptyFav = await searchIcons({
      query: 'home',
      collection: 'favorited',
    })
    expect(emptyFav.icons).toEqual([])

    favoritedCollectionIds.value = ['lucide', 'pixelarticons']
    const favHomes = await searchIcons({
      query: 'home',
      collection: 'favorited',
    })
    expect(favHomes.icons).toContain('lucide:home')
    expect(favHomes.icons).toContain('pixelarticons:home')
    expect(favHomes.icons).not.toContain('material-symbols:home')
    expect(favHomes.icons).not.toContain('fluent-color:home-24')

    const favLucideHomes = await searchIcons({
      query: 'home',
      collection: 'favorited',
      category: 'Lucide',
    })
    expect(favLucideHomes.icons).toEqual(['lucide:home'])

    const favPixelHomes = await searchIcons({
      query: 'home',
      collection: 'favorited',
      variant: 'Pixel',
    })
    expect(favPixelHomes.icons).toEqual(['pixelarticons:home'])
  })

  it('omits empty variations', () => {
    const variants = getAllCollectionVariants([
      {
        id: 'lucide',
        name: 'Lucide',
        category: 'UI 24px',
        palette: false,
        tags: ['Uses Stroke'],
        icons: ['home'],
      },
    ])
    expect(Object.keys(variants)).toEqual(['Line'])
  })

  it('classifies size-variant sets, duotone sets, -o outline sets, and animated sets accurately', () => {
    const variants = getAllCollectionVariants([
      {
        id: 'octicon',
        name: 'Octicons',
        category: 'UI Other / Mixed Grid',
        palette: false,
        suffixes: { 16: '16', 24: '24' },
        icons: ['heart-16', 'heart-fill-16', 'alert-fill-24'],
      },
      {
        id: 'garden',
        name: 'Garden SVG Icons',
        category: 'UI Other / Mixed Grid',
        palette: false,
        suffixes: { 16: '16', 20: '20' },
        icons: ['123-stroke-16', 'bookmark-fill-20'],
      },
      {
        id: 'kubai-duotone',
        name: 'Kubai Two-tone',
        category: 'UI 24px',
        palette: false,
        icons: ['home'],
      },
      {
        id: 'uiw',
        name: 'uiw icons',
        category: 'UI Other / Mixed Grid',
        palette: false,
        icons: ['android', 'android-o'],
      },
      {
        id: 'eos-icons',
        name: 'EOS Icons',
        category: 'UI 24px',
        palette: false,
        icons: ['arrow-rotate', 'atom-electron', 'home'],
      },
      {
        id: 'struq',
        name: 'Struq Icons',
        category: 'UI 24px',
        palette: false,
        tags: ['Contains Animations'],
        icons: ['home', 'home-draw', 'loader-spin'],
      },
      {
        id: 'coolicons',
        name: 'coolicons',
        category: 'UI 24px',
        palette: false,
        suffixes: {
          '': 'Line Regular',
          'bulk-round': 'Bulk Round',
          'duocolor-sharp': 'Duocolor Sharp',
        },
        icons: ['home', 'home-bulk-round', 'home-duocolor-sharp'],
      },
    ])

    expect(variants.Line).toContain('octicon:heart-16')
    expect(variants.Filled).toContain('octicon:heart-fill-16')
    expect(variants.Filled).toContain('octicon:alert-fill-24')
    expect(variants.Line).toContain('garden:123-stroke-16')
    expect(variants.Filled).toContain('garden:bookmark-fill-20')
    expect(variants.Duotone).toContain('kubai-duotone:home')
    expect(variants.Filled).toContain('uiw:android')
    expect(variants.Line).toContain('uiw:android-o')
    expect(variants.Animated).toContain('eos-icons:arrow-rotate')
    expect(variants.Animated).toContain('eos-icons:atom-electron')
    expect(variants.Animated).not.toContain('eos-icons:home')
    expect(variants.Animated).toContain('struq:home-draw')
    expect(variants.Animated).toContain('struq:loader-spin')
    expect(variants.Animated).not.toContain('struq:home')
    expect(variants.Line).toContain('coolicons:home')
    expect(variants.Filled).toContain('coolicons:home-bulk-round')
    expect(variants.Duotone).toContain('coolicons:home-duocolor-sharp')
  })

  it('resolves shared variant preview icons from Iconify suffixes', () => {
    const icons = pickVariantPreviewIcons(
      {
        id: 'coolicons',
        suffixes: {
          '': 'Line Regular',
          'fill': 'Fill Regular',
          'duotone': 'Duotone Regular',
        },
      },
      {
        'Line Regular': ['acorn', 'heart'],
        'Fill Regular': ['acorn-fill', 'heart-fill'],
        'Duotone Regular': ['acorn-duotone', 'heart-duotone'],
      },
    )
    expect(icons).toEqual({
      'Line Regular': 'coolicons:heart',
      'Fill Regular': 'coolicons:heart-fill',
      'Duotone Regular': 'coolicons:heart-duotone',
    })
  })
})

describe('preview icon pickers', () => {
  it('picks a keyword-matching or non-digit icon for single-collection categories', () => {
    expect(pickCategoryPreviewIcon('Arrows', ['10k', 'arrow-left', 'chevron-up'], 'mdi:')).toBe('mdi:arrow-left')
    expect(pickCategoryPreviewIcon('Audio & Video', ['10k', '3d-rotation', 'audio-capture'], 'material-symbols:')).toBe('material-symbols:audio-capture')
    expect(pickCategoryPreviewIcon('Action', ['baseline-123', 'baseline-accessibility'], 'ic:')).toBe('ic:baseline-accessibility')
    expect(pickCategoryPreviewIcon('Lucide', ['lucide:home', 'lucide:star'], '')).toBe('lucide:home')
  })

  it('picks the same shared base icon across variants of a collection', () => {
    const icons = pickVariantPreviewIcons('ph', {
      Regular: ['acorn', 'heart'],
      Bold: ['acorn-bold', 'heart-bold'],
      Fill: ['acorn-fill', 'heart-fill'],
      Duotone: ['acorn-duotone', 'heart-duotone'],
    })
    expect(icons).toEqual({
      Regular: 'ph:heart',
      Bold: 'ph:heart-bold',
      Fill: 'ph:heart-fill',
      Duotone: 'ph:heart-duotone',
    })
  })

  it('uses curated icons for /collection/all filters and falls back when a set is excluded', () => {
    expect(
      pickAllCategoryPreviewIcon('Material', sampleCollections, ['material-symbols:home']),
    ).toBe('material-symbols:home')

    expect(
      pickAllCategoryPreviewIcon('Material', [
        {
          id: 'ic',
          name: 'IC',
          category: 'Material',
          samples: ['baseline-home'],
        },
      ], ['ic:baseline-home']),
    ).toBe('ic:baseline-home')

    expect(
      pickAllVariantPreviewIcon('Line', sampleCollections, ['lucide:home', 'ph:heart']),
    ).toBe('ph:heart')

    expect(
      pickAllVariantPreviewIcon('Line', [
        { id: 'lucide', name: 'Lucide', category: 'UI 24px' },
      ], ['lucide:home']),
    ).toBe('lucide:home')
  })
})

describe('buildAllIconsCollection', () => {
  it('matches getAllCollectionCategories and getAllCollectionVariants in a single pass', () => {
    const built = buildAllIconsCollection(sampleCollections)
    expect(built.id).toBe('all')
    expect(built.icons).toEqual(sampleCollections.flatMap(c => c.icons.map(i => `${c.id}:${i}`)))
    expect(built.categories).toEqual(getAllCollectionCategories(sampleCollections))
    expect(built.variants).toEqual(getAllCollectionVariants(sampleCollections))
  })
})
