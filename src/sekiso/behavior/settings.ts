import type { IconNameFormat, IconNameFormatContent, IconNameFormatSaveResult } from '../../utils/case'
import type { LicenseGroupId } from '../../utils/collection-license'
import type { DetailDirection, DetailMode } from './detail'
import { defineBehavior, link, option, port } from '@sekiso/core/behavior'
import { sameIconNameFormatContent } from '../../utils/case'
import { createDraft } from './draft'

export const SETTINGS_TABS = ['general', 'collections', 'licenses'] as const
export type SettingsTab = (typeof SETTINGS_TABS)[number]

export const COLLECTION_FILTERS = ['all', 'favorited', 'cached', 'hidden'] as const
export type CollectionFilter = (typeof COLLECTION_FILTERS)[number]

export const LIST_TYPES = ['grid', 'list'] as const
export type ListType = (typeof LIST_TYPES)[number]

/** A theme to pick, with a few of its colors to preview it by. */
export interface SettingsTheme {
  name: string
  swatches: readonly string[]
}

export interface SettingsLicenseGroup {
  id: LicenseGroupId
  licenses: readonly string[]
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

function licensesCheckedState(licenses: readonly string[], selectedLicenses: readonly string[]) {
  const count = licenses.filter(id => selectedLicenses.includes(id)).length
  if (count === 0)
    return 'false'
  return count === licenses.length
    ? 'true'
    : 'mixed'
}

function allLicensesChecked(state: LicenseSelection) {
  return licensesCheckedState(state.licenses, state.selectedLicenses)
}

interface SettingsNameFormat extends IconNameFormat {
  custom: boolean
  edited: boolean
  visible: boolean
}

interface NameFormatDraft {
  id: string | null
  original: IconNameFormat | null
  wasCustomized: boolean
  initialName: string
  name: string
  template: string
  error?: 'conflict' | 'failed'
}

function canSaveNameFormat(draft: NameFormatDraft | null) {
  return Boolean(draft?.name.trim() && draft.template.trim())
}

function nameFormatDraftChanged(draft: NameFormatDraft) {
  return draft.name.trim() !== draft.initialName || draft.template !== (draft.original?.template ?? '')
}

function nameFormatDraftContent(draft: NameFormatDraft): IconNameFormatContent {
  const name = draft.name.trim()
  return {
    name: draft.original && name === draft.initialName
      ? draft.original.name
      : name,
    template: draft.template,
  }
}

export function hasNameFormatConflict(draft: NameFormatDraft | null, formats: readonly IconNameFormat[]) {
  if (!draft?.original)
    return false
  const saved = formats.find(format => format.id === draft.id)
  return draft.error === 'conflict' || !saved
    || (nameFormatDraftChanged(draft) && !sameIconNameFormatContent(saved, draft.original) && !sameIconNameFormatContent(saved, nameFormatDraftContent(draft)))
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
    iconSize: 24,
    iconSizeMin: 16,
    iconSizeMax: 128,
    iconSizeStep: 4,
    nameFormats: [] as readonly SettingsNameFormat[],
    listType: 'grid' as ListType,
    detailMode: 'modal' as DetailMode,
    detailDirection: 'bottom' as DetailDirection,
    collectionIcons: true,
    autoCacheFavorites: true,
    preferFullCache: false,
    licenses: [] as readonly string[],
    licenseGroups: [] as readonly SettingsLicenseGroup[],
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
    setIconSize: port<(size: number) => void>(),
    saveNameFormat: port<(original: IconNameFormat | null, changes: IconNameFormatContent) => Promise<IconNameFormatSaveResult>>(),
    clearNameFormat: port<(id: string) => void>(),
    toggleNameFormatVisibility: port<(id: string) => void>(),
    setListType: port<(listType: ListType) => void>(),
    setDetailMode: port<(mode: DetailMode) => void>(),
    setDetailDirection: port<(direction: DetailDirection) => void>(),
    setSketchAlgorithm: port<(algorithm: string) => void>(),
    toggleCollectionIcons: port<() => void>(),
    toggleAutoCacheFavorites: port<() => void>(),
    togglePreferFullCache: port<() => void>(),
    downloadCollection: port<(id: string) => void>(),
    removeCachedCollection: port<(id: string) => void>(),
    clearCache: port<() => void>(),
    toggleLicense: port<(id: string) => void>(),
    toggleLicenseGroup: port<(group: LicenseGroupId) => void>(),
    selectAllLicenses: port<() => void>(),
    clearLicenses: port<() => void>(),
    toggleCategory: port<(name: string) => void>(),
    toggleFavorite: port<(id: string) => void>(),
    toggleCollection: port<(id: string) => void>(),
    resetAllSettings: port<() => void>(),
  },
  state: options => ({
    draft: options.search ?? '',
    nameFormatDraft: null as NameFormatDraft | null,
    parkedNameFormatDrafts: [] as readonly NameFormatDraft[],
    savingNameFormat: false,
    confirmReset: false,
  }),
  api: context => ({
    ...createDraft(context),
    editNameFormat(id: string | null, name = ''): void {
      const state = context.store.get()
      const current = state.nameFormatDraft
      if (state.savingNameFormat || current?.id === id)
        return

      const parkedDraft = state.parkedNameFormatDrafts.find(draft => draft.id === id)
      const format = state.nameFormats.find(item => item.id === id)
      if (id !== null && !format && !parkedDraft)
        return
      const original = format
        ? { id: format.id, name: format.name, template: format.template }
        : null
      const parkedNameFormatDrafts = state.parkedNameFormatDrafts.filter(draft => draft.id !== id)
      if (current && nameFormatDraftChanged(current))
        parkedNameFormatDrafts.push(current)

      context.store.set({
        parkedNameFormatDrafts,
        nameFormatDraft: {
          ...(parkedDraft ?? {
            id,
            original,
            initialName: name,
            name,
            template: original?.template ?? '',
          }),
          wasCustomized: format?.edited ?? parkedDraft?.wasCustomized ?? false,
        },
      })
    },
    typeNameFormat(field: 'name' | 'template', value: string): void {
      const { nameFormatDraft, savingNameFormat } = context.store.get()
      if (nameFormatDraft && !savingNameFormat) {
        context.store.set({
          nameFormatDraft: { ...nameFormatDraft, [field]: value, error: undefined },
        })
      }
    },
    closeNameFormat(): void {
      if (!context.store.get().savingNameFormat)
        context.store.set({ nameFormatDraft: null })
    },
    async submitNameFormat(asCopy = false): Promise<void> {
      const { nameFormatDraft: draft, savingNameFormat } = context.store.get()
      const save = context.options().saveNameFormat
      if (!draft || !save || savingNameFormat || !canSaveNameFormat(draft))
        return

      const original = asCopy ? null : draft.original
      const content = asCopy
        ? {
            name: draft.name.trim(),
            template: draft.template,
          }
        : nameFormatDraftContent(draft)
      context.store.set({ savingNameFormat: true })
      const result = await save(original, content).catch(() => 'failed' as const)
      const state = context.store.get()
      if (state.nameFormatDraft !== draft)
        return
      context.store.set({
        savingNameFormat: false,
        nameFormatDraft: result === 'conflict' || result === 'failed'
          ? { ...draft, error: result }
          : null,
      })
    },
    requestReset(): void {
      context.store.set({ confirmReset: true })
    },
    cancelReset(): void {
      if (context.store.get().confirmReset)
        context.store.set({ confirmReset: false })
    },
    confirmResetSettings(): void {
      context.store.set({
        confirmReset: false,
        nameFormatDraft: null,
        parkedNameFormatDrafts: [],
        savingNameFormat: false,
      })
      context.options().resetAllSettings?.()
    },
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
      press: ({ api, key }) => {
        api.cancelReset()
        api.setTab(key as SettingsTab)
      },
    }),
    'theme': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.theme === part.key),
      }),
      press: ({ api, key }) => api.setTheme(key),
    }),
    'icon-size': slot<{ label: string, text: string }>({
      props: { label: 'string', text: 'string' },
      attrs: (state, part) => ({
        'type': 'range',
        'min': String(state.iconSizeMin),
        'max': String(state.iconSizeMax),
        'step': String(state.iconSizeStep),
        'value': String(state.iconSize),
        'aria-label': part.props.label,
        'aria-valuetext': part.props.text,
      }),
      on: {
        input: (event, { api }) => api.setIconSize(Number((event.target as HTMLInputElement).value)),
      },
    }),
    'name-format-form': slot({
      on: {
        submit: (event, { api }) => {
          event.preventDefault()
          api.submitNameFormat()
        },
      },
    }),
    'name-format-name': slot<{ label: string, placeholder: string }>({
      props: { label: 'string', placeholder: 'string' },
      attrs: (state, part) => ({
        'type': 'text',
        'value': state.nameFormatDraft?.name ?? '',
        'placeholder': part.props.placeholder,
        'aria-label': part.props.label,
        'autocomplete': 'off',
        'disabled': state.savingNameFormat ? '' : undefined,
      }),
      on: {
        input: (event, { api }) => api.typeNameFormat('name', (event.target as HTMLInputElement).value),
      },
      bind: (el) => {
        const frame = requestAnimationFrame(() => (el as HTMLInputElement).focus())
        return () => cancelAnimationFrame(frame)
      },
    }),
    'name-format-template': slot<{ label: string, placeholder: string }>({
      props: { label: 'string', placeholder: 'string' },
      attrs: (state, part) => ({
        'type': 'text',
        'value': state.nameFormatDraft?.template ?? '',
        'placeholder': part.props.placeholder,
        'aria-label': part.props.label,
        'autocomplete': 'off',
        'autocapitalize': 'off',
        'spellcheck': 'false',
        'disabled': state.savingNameFormat ? '' : undefined,
      }),
      on: {
        input: (event, { api }) => api.typeNameFormat('template', (event.target as HTMLInputElement).value),
      },
    }),
    'name-format-token': slot<{ description: string }>({
      props: { description: 'string' },
      attrs: (_state, part) => ({
        'tabindex': '0',
        'data-tooltip': part.props.description,
        'aria-description': part.props.description,
      }),
    }),
    'name-format-message': slot({
      attrs: () => ({ role: 'alert' }),
    }),
    'save-name-format': slot({
      attrs: state => ({
        type: 'submit',
        disabled: canSaveNameFormat(state.nameFormatDraft) && !state.savingNameFormat && !hasNameFormatConflict(state.nameFormatDraft, state.nameFormats)
          ? undefined
          : '',
      }),
    }),
    'copy-name-format-draft': slot({
      attrs: state => ({
        disabled: canSaveNameFormat(state.nameFormatDraft) && !state.savingNameFormat
          ? undefined
          : '',
      }),
      press: ({ api }) => api.submitNameFormat(true),
    }),
    'cancel-name-format': slot({
      attrs: state => ({
        disabled: state.savingNameFormat ? '' : undefined,
      }),
      press: ({ api }) => api.closeNameFormat(),
    }),
    'add-name-format': slot({
      press: ({ api }) => api.editNameFormat(null),
    }),
    'edit-name-format': slot<{ value: string, name: string, label: string }>({
      props: { value: 'key', name: 'string', label: 'string' },
      attrs: (_state, part) => ({ 'data-tooltip': part.props.label }),
      press: ({ api, key, props }) => api.editNameFormat(key, props.name),
    }),
    'toggle-name-format': slot<{ value: string, label: string, tooltip: string }>({
      props: { value: 'key', label: 'string', tooltip: 'string' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.nameFormats.some(format => format.id === part.key && format.visible)),
        'data-tooltip': part.props.tooltip,
      }),
      press: ({ api, key }) => api.toggleNameFormatVisibility(key),
    }),
    'clear-name-format': slot<{ value: string, label: string }>({
      props: { value: 'key', label: 'string' },
      attrs: (_state, part) => ({ 'data-tooltip': part.props.label }),
      press: ({ api, key }) => api.clearNameFormat(key),
    }),
    'list-type': slot<{ value: ListType }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.listType === part.key),
      }),
      press: ({ api, key }) => api.setListType(key as ListType),
    }),
    'detail-mode': slot<{ value: DetailMode }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.detailMode === part.key),
      }),
      press: ({ api, key }) => api.setDetailMode(key as DetailMode),
    }),
    'detail-direction': slot<{ value: DetailDirection }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.detailDirection === part.key),
      }),
      press: ({ api, key }) => api.setDetailDirection(key as DetailDirection),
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
      press: ({ api }) => {
        api.cancelReset()
        api.setTab('collections')
      },
    }),
    'clear-cache': slot({
      present: state => state.canManageCache && state.cachedCount > 0,
      press: ({ api }) => api.clearCache(),
    }),
    'reset': slot({
      present: state => !state.confirmReset,
      press: ({ api }) => api.requestReset(),
    }),
    'reset-confirm': slot({
      present: state => state.confirmReset,
      press: ({ api }) => api.confirmResetSettings(),
    }),
    'reset-cancel': slot({
      present: state => state.confirmReset,
      press: ({ api }) => api.cancelReset(),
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
    'license-group': slot<{ value: LicenseGroupId }>({
      props: { value: 'key' },
      attrs: (state, part) => {
        const group = state.licenseGroups.find(g => g.id === part.key)
        return {
          'role': 'checkbox',
          'aria-checked': group
            ? licensesCheckedState(group.licenses, state.selectedLicenses)
            : 'false',
        }
      },
      press: ({ api, key }) => api.toggleLicenseGroup(key as LicenseGroupId),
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
        'aria-busy': part.props.downloading
          ? 'true'
          : undefined,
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
      'setIconSize',
      'setListType',
      'setDetailMode',
      'setDetailDirection',
      'setSketchAlgorithm',
      'toggleCollectionIcons',
      'toggleAutoCacheFavorites',
      'togglePreferFullCache',
      'downloadCollection',
      'removeCachedCollection',
      'clearCache',
      'toggleLicense',
      'toggleLicenseGroup',
      'selectAllLicenses',
      'clearLicenses',
      'toggleCategory',
      'toggleFavorite',
      'toggleCollection',
      'requestReset',
      'cancelReset',
      'confirmResetSettings',
    ],
  },
})
