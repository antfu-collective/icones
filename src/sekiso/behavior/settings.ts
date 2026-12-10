import { defineBehavior, link, port } from '@sekiso/core/behavior'

/** A theme to pick, with a few of its colors to preview it by. */
export interface SettingsTheme {
  name: string
  swatches: readonly string[]
}

export interface SettingsCollection {
  id: string
  name: string
  favorite: boolean
  /** The user hid the set, or its whole category. */
  excluded: boolean
  /** The set is stored in the browser, for use offline. */
  cached: boolean
}

export interface SettingsCategory {
  name: string
  hidden: boolean
  collections: readonly SettingsCollection[]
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

/** The settings page: the theme, and which icon sets the app lists. */
export const settings = defineBehavior({
  name: 'settings',
  inputs: {
    theme: '',
    themes: [] as readonly SettingsTheme[],
    collectionIcons: true,
    licenses: [] as readonly string[],
    selectedLicenses: [] as readonly string[],
    categories: [] as readonly SettingsCategory[],
    sketchAlgorithm: 'hybrid',
    sketchAlgorithms: [] as readonly string[],
  },
  ports: {
    setTheme: port<(name: string) => void>(),
    setSketchAlgorithm: port<(algorithm: string) => void>(),
    toggleCollectionIcons: port<() => void>(),
    toggleLicense: port<(id: string) => void>(),
    selectAllLicenses: port<() => void>(),
    clearLicenses: port<() => void>(),
    toggleCategory: port<(name: string) => void>(),
    toggleFavorite: port<(id: string) => void>(),
    toggleCollection: port<(id: string) => void>(),
  },
  slots: slot => ({
    'root': slot({}),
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
        'aria-pressed': String(state.collectionIcons),
      }),
      press: ({ api }) => api.toggleCollectionIcons(),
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
      'setTheme',
      'setSketchAlgorithm',
      'toggleCollectionIcons',
      'toggleLicense',
      'selectAllLicenses',
      'clearLicenses',
      'toggleCategory',
      'toggleFavorite',
      'toggleCollection',
    ],
  },
})
