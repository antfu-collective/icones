import type { IconNameFormat, IconNameFormatContent, IconNameFormatSaveResult } from '../utils/case'
import { DEFAULT_NAME_FORMAT, defaultIconNameFormats, formatIconName, migrateIconNameFormats, sameIconNameFormatContent } from '../utils/case'

interface NameFormatPreferences {
  formats: IconNameFormat[]
  selectedId: string
  hiddenIds: string[]
}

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

const storageKey = 'icones-icon-name-formats'
const defaultPreferences: NameFormatPreferences = {
  ...migrateIconNameFormats(previousCase, previousNamePreferences.prefixText, previousNamePreferences.selectedPrefix),
  hiddenIds: [],
}
const preferences = useStorage(storageKey, defaultPreferences, undefined, { mergeDefaults: true, flush: 'sync' })
const nameFormatDefaults = new Map(defaultIconNameFormats.map(format => [format.id, format]))

function resolveFormats(overrides: IconNameFormat[]) {
  const saved = new Map(overrides.map(format => [format.id, format]))
  return [
    ...defaultIconNameFormats.map(format => saved.get(format.id) ?? format),
    ...overrides.filter(format => !nameFormatDefaults.has(format.id)),
  ]
}

function visibleFormats(formats: readonly IconNameFormat[], hiddenIds: readonly string[]) {
  const hidden = new Set(hiddenIds)
  return formats.filter(format => !hidden.has(format.id))
}

function selectVisibleFormat(id: string, formats: readonly IconNameFormat[]) {
  return formats.find(format => format.id === id)?.id ?? formats[0]?.id ?? ''
}

export const customIconNameFormats = computed(() => preferences.value.formats)
export const iconNameFormats = computed(() => resolveFormats(customIconNameFormats.value))
export const hiddenIconNameFormatIds = computed(() => preferences.value.hiddenIds ?? [])
export const visibleIconNameFormats = computed(() => visibleFormats(iconNameFormats.value, hiddenIconNameFormatIds.value))
export const preferredNameFormat = computed(() => selectVisibleFormat(preferences.value.selectedId, visibleIconNameFormats.value))

async function updatePreferences(update: (current: NameFormatPreferences) => NameFormatPreferences | 'unchanged' | 'conflict'): Promise<IconNameFormatSaveResult> {
  function commit(): IconNameFormatSaveResult {
    const storage = globalThis.window?.localStorage
    const stored = storage?.getItem(storageKey)
    const current = stored === undefined
      ? preferences.value
      : {
          ...defaultPreferences,
          ...(stored === null
            ? {}
            : JSON.parse(stored)),
        } as NameFormatPreferences
    const next = update(current)
    if (typeof next === 'string')
      return next

    // Persist before releasing the lock so the next tab reads the committed changes.
    storage?.setItem(storageKey, JSON.stringify(next))
    preferences.value = next
    return 'saved'
  }

  try {
    const locks = globalThis.navigator?.locks
    return locks
      ? await locks.request(storageKey, commit)
      : commit()
  }
  catch {
    return 'failed'
  }
}

export function selectIconNameFormat(id: string) {
  return updatePreferences((current) => {
    const visible = visibleFormats(resolveFormats(current.formats), current.hiddenIds)
    return current.selectedId !== id && visible.some(format => format.id === id)
      ? { ...current, selectedId: id }
      : 'unchanged'
  })
}

export function toggleIconNameFormatVisibility(id: string) {
  return updatePreferences((current) => {
    const formats = resolveFormats(current.formats)
    if (!formats.some(format => format.id === id))
      return 'unchanged'

    const hidden = new Set(current.hiddenIds)
    if (!hidden.delete(id))
      hidden.add(id)

    const hiddenIds = Array.from(hidden)
    return {
      ...current,
      hiddenIds,
      selectedId: selectVisibleFormat(current.selectedId, visibleFormats(formats, hiddenIds)),
    }
  })
}

export async function saveIconNameFormat(original: IconNameFormat | null, changes: IconNameFormatContent): Promise<IconNameFormatSaveResult> {
  const content = {
    name: changes.name?.trim(),
    template: changes.template,
  }
  if (!content.template.trim() || (!original && !content.name))
    return 'unchanged'
  if (sameIconNameFormatContent(original, content))
    return 'unchanged'

  return updatePreferences((current) => {
    if (!original) {
      return {
        ...current,
        formats: current.formats.concat({
          id: crypto.randomUUID(),
          ...content,
        }),
      }
    }

    const saved = current.formats.find(format => format.id === original.id) ?? nameFormatDefaults.get(original.id)
    if (sameIconNameFormatContent(saved, content))
      return 'unchanged'
    if (!sameIconNameFormatContent(saved, original))
      return 'conflict'

    const index = current.formats.findIndex(format => format.id === original.id)
    const format = { id: original.id, ...content }
    const formats = [...current.formats]
    if (index === -1)
      formats.push(format)
    else
      formats[index] = format
    return { ...current, formats }
  })
}

export function clearIconNameFormat(id: string) {
  return updatePreferences((current) => {
    const formats = current.formats.filter(format => format.id !== id)
    const hiddenIds = nameFormatDefaults.has(id)
      ? current.hiddenIds
      : current.hiddenIds.filter(hiddenId => hiddenId !== id)
    return {
      formats,
      hiddenIds,
      selectedId: selectVisibleFormat(current.selectedId, visibleFormats(resolveFormats(formats), hiddenIds)),
    }
  })
}

export function resetIconNameFormats() {
  return updatePreferences(() => ({ selectedId: DEFAULT_NAME_FORMAT, formats: [], hiddenIds: [] }))
}

export function getTransformedId(icon: string, id = preferredNameFormat.value) {
  const template = visibleIconNameFormats.value.find(format => format.id === id)?.template
  return template === undefined
    ? icon
    : formatIconName(icon, template)
}
