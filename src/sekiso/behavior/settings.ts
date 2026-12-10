import { defineBehavior, link, option, port } from '@sekiso/core/behavior'
import { createDraft } from './draft'

export const SETTINGS_TABS = ['general', 'collections', 'licenses'] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

export const COLLECTION_FILTERS = ['all', 'favorited', 'cached', 'hidden'] as const
export type CollectionFilter = (typeof COLLECTION_FILTERS)[number]

/** A theme to pick, with a few of its colors to preview it by. */
export interface SettingsTheme {
  name: string
  swatches: readonly string[]
}

export interface SettingsCollection {
  id: string
  name: string
  total?: number
  size?: string
  favorite: boolean
  /** The user hid the set, or its whole category. */
  excluded: boolean
  /** The set is stored in the browser, for use offline. */
  cached: boolean
  /** The set is currently being downloaded to the browser cache. */
  downloading: boolean
}

export interface SettingsCategory {
  name: string
  hidden: boolean
  collections: readonly SettingsCollection[]
}

export interface CollectionFilterCounts {
  all: number
  favorited: number
  cached: number
  hidden: number
}

interface LicenseSelection {
  licenses: readonly string[]
  selectedLicenses: readonly string[]
}

export function selectedLicenseCount({ licenses, selectedLicenses }: LicenseSelection) {
  return licenses.filter(id => selectedLicenses.includes(id)).length
}

function allLicensesChecked(state: LicenseSelection) {
  const count = selectedLicenseCount(state)
  if (count === 0)
    return 'false'
  return count === state.licenses.length
    ? 'true'
    : 'mixed'
}

/** The settings page: appearance, offline caching, licenses, and icon sets. */
export const settings = defineBehavior({
  name: 'settings',
  inputs: {
    tab: 'general' as SettingsTab,
    collectionFilter: 'all' as CollectionFilter,
    collectionCounts: {
      all: 0,
      favorited: 0,
      cached: 0,
      hidden: 0,
    } as CollectionFilterCounts,
    cachedCount: 0,
    canManageCache: true,
    theme: '',
    themes: [] as readonly SettingsTheme[],
    collectionIcons: true,
    autoCacheFavorites: true,
    preferFullCache: false,
    licenses: [] as readonly string[],
    licenseCounts: {} as Readonly<Record<string, number>>,
    selectedLicenses: [] as readonly string[],
    categories: [] as readonly SettingsCategory[],
    sketchAlgorithm: 'hybrid',
    sketchAlgorithms: [] as readonly string[],
  },
  options: {
    search: option.string(),
  },
  ports: {
    setTab: port<(tab: SettingsTab) => void>(),
    setCollectionFilter: port<(filter: CollectionFilter) => void>(),
    setSearch: port<(search: string) => void>(),
    setTheme: port<(name: string) => void>(),
    setSketchAlgorithm: port<(algorithm: string) => void>(),
    toggleCollectionIcons: port<() => void>(),
    toggleAutoCacheFavorites: port<() => void>(),
    togglePreferFullCache: port<() => void>(),
    downloadCollection: port<(id: string) => void>(),
    removeCachedCollection: port<(id: string) => void>(),
    clearCache: port<() => void>(),
    toggleLicense: port<(id: string) => void>(),
    selectAllLicenses: port<() => void>(),
    clearLicenses: port<() => void>(),
    toggleCategory: port<(name: string) => void>(),
    toggleFavorite: port<(id: string) => void>(),
    toggleCollection: port<(id: string) => void>(),
  },
  state: options => ({
    draft: options.search ?? '',
  }),
  api: context => ({
    ...createDraft(context),
  }),
  slots: slot => ({
    'root': slot({}),
    'nav-tab': slot<{ value: SettingsTab }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-current': state.tab === part.key
          ? 'page'
          : undefined,
        'aria-pressed': String(state.tab === part.key),
      }),
      press: ({ api, key }) => api.setTab(key as SettingsTab),
    }),
    'theme': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.theme === part.key),
      }),
      press: ({ api, key }) => api.setTheme(key),
    }),
    'matcher': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.sketchAlgorithm === part.key),
      }),
      press: ({ api, key }) => api.setSketchAlgorithm(key),
    }),
    'collection-icons': slot({
      attrs: state => ({
        'role': 'switch',
        'aria-checked': String(state.collectionIcons),
        'aria-pressed': String(state.collectionIcons),
      }),
      press: ({ api }) => api.toggleCollectionIcons(),
    }),
    'auto-cache-favorites': slot({
      attrs: state => ({
        'role': 'switch',
        'aria-checked': String(state.autoCacheFavorites),
        'aria-pressed': String(state.autoCacheFavorites),
      }),
      press: ({ api }) => api.toggleAutoCacheFavorites(),
    }),
    'prefer-full-cache': slot({
      attrs: state => ({
        'role': 'switch',
        'aria-checked': String(state.preferFullCache),
        'aria-pressed': String(state.preferFullCache),
      }),
      press: ({ api }) => api.togglePreferFullCache(),
    }),
    'manage-collections': slot({
      press: ({ api }) => api.setTab('collections'),
    }),
    'clear-cache': slot({
      present: state => state.canManageCache && state.cachedCount > 0,
      press: ({ api }) => api.clearCache(),
    }),
    'search': slot({
      on: {
        submit: event => event.preventDefault(),
      },
    }),
    'search-input': slot<{ label: string }>({
      props: { label: 'string' },
      attrs: (state, part) => ({
        type: 'text',
        value: state.draft,
        placeholder: part.props.label,
        autocomplete: 'off',
      }),
      on: {
        input: (event, { api }) => api.type((event.target as HTMLInputElement).value),
      },
    }),
    'search-clear': slot<{ label: string }>({
      props: { label: 'string' },
      present: state => state.draft !== '',
      attrs: (_state, part) => ({ 'data-tooltip': part.props.label }),
      press: ({ api }) => api.clear(),
    }),
    'filter': slot<{ value: CollectionFilter }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.collectionFilter === part.key),
      }),
      press: ({ api, key }) => api.setCollectionFilter(key as CollectionFilter),
    }),
    'license': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'role': 'checkbox',
        'aria-checked': String(state.selectedLicenses.includes(part.key)),
      }),
      press: ({ api, key }) => api.toggleLicense(key),
    }),
    'all-licenses': slot({
      attrs: state => ({
        'role': 'checkbox',
        'aria-checked': allLicensesChecked(state),
      }),
      press: ({ api, store }) => {
        if (allLicensesChecked(store.get()) === 'true')
          api.clearLicenses()
        else
          api.selectAllLicenses()
      },
    }),
    'category-toggle': slot<{ value: string, label: string }>({
      props: { value: 'key', label: 'string' },
      attrs: (state, part) => ({
        'data-tooltip': part.props.label,
        'aria-pressed': String(!state.categories.find(category => category.name === part.key)?.hidden),
      }),
      press: ({ api, key }) => api.toggleCategory(key),
    }),
    'collection': slot<{ value: string }>({
      props: { value: 'key' },
      ...link((_state, part) => `/collection/${part.key}`),
    }),
    'download': slot<{ value: string, label: string, cached: boolean, downloading: boolean }>({
      props: {
        value: 'key',
        label: 'string',
        cached: 'boolean',
        downloading: 'boolean',
      },
      attrs: (state, part) => ({
        'data-tooltip': part.props.label,
        'aria-pressed': String(part.props.cached),
        'aria-busy': part.props.downloading ? 'true' : undefined,
        'disabled': (part.props.downloading || (!state.canManageCache && part.props.cached))
          ? ''
          : undefined,
      }),
      press: ({ api, key, props, store }) => {
        if (props.downloading)
          return
        if (props.cached) {
          if (store.get().canManageCache)
            api.removeCachedCollection(key)
        }
        else {
          api.downloadCollection(key)
        }
      },
    }),
    'favorite': slot<{ value: string, label: string, pressed: boolean }>({
      props: { value: 'key', label: 'string', pressed: 'boolean' },
      attrs: (_state, part) => ({
        'data-tooltip': part.props.label,
        'aria-pressed': String(part.props.pressed),
      }),
      press: ({ api, key }) => api.toggleFavorite(key),
    }),
    'visible': slot<{ value: string, label: string, pressed: boolean }>({
      props: { value: 'key', label: 'string', pressed: 'boolean' },
      attrs: (_state, part) => ({
        'data-tooltip': part.props.label,
        'aria-pressed': String(part.props.pressed),
      }),
      press: ({ api, key }) => api.toggleCollection(key),
    }),
  }),
  agent: {
    actions: [
      'setTab',
      'setCollectionFilter',
      'type',
      'clear',
      'setTheme',
      'setSketchAlgorithm',
      'toggleCollectionIcons',
      'toggleAutoCacheFavorites',
      'togglePreferFullCache',
      'downloadCollection',
      'removeCachedCollection',
      'clearCache',
      'toggleLicense',
      'selectAllLicenses',
      'clearLicenses',
      'toggleCategory',
      'toggleFavorite',
      'toggleCollection',
    ],
  },
})
