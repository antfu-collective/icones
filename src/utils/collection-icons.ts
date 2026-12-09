import type { IconifyIcon } from 'iconify-icon'
import type { icons as schemaIcons } from '../sekiso/schema'
import { buildIcon } from 'iconify-icon'

export type UiIconName = (typeof schemaIcons)[number]

export interface CollectionIconSource {
  id: string
  icons: readonly string[]
  category?: string
}

export interface ResolveCollectionUiIconsOptions {
  /**
   * Minimum fraction of overridable UI icons that must match before applying
   * collection overrides. Collections below this threshold fall back completely
   * to the active theme's default icons.
   *
   * @default 0.8
   */
  minCoverage?: number
}

/**
 * Minimum matched UI icon coverage required to override the theme's default UI icons.
 */
export const MIN_COLLECTION_ICON_COVERAGE = 0.8

const SPECIAL_COLLECTION_IDS = new Set(['all', 'recent'])

/**
 * Icon names that represent brands rather than generic UI controls.
 * For logo-only collections, only these icons are eligible to override UI icons.
 */
const BRAND_UI_ICONS = new Set<UiIconName>([
  'github',
  'npm',
])

const STANDARD_SUFFIXES = [
  '',
  '-outline',
  '-outlined',
  '-line',
  '-linear',
  '-regular',
  '-24-regular',
  '-20-regular',
  '-16-regular',
  '-24',
  '-16',
  '-20',
  '-01',
  '-1',
  '-1-line',
  '-2-line',
  '-light',
  '-solid',
  '-filled',
  '-fill',
  '-bold',
  '-24-filled',
  '-20-filled',
  '-16-filled',
  '-20-solid',
  '-16-solid',
  '-fill-24',
  '-fill-16',
  '-duotone',
  '-twotone',
  '-o',
  '-1-fill',
  '-2-fill',
  '-sharp',
  '-rounded',
] as const

const STANDARD_PREFIXES = [
  '',
  'outline-',
  'baseline-',
  'round-',
  'sharp-',
  'bx-',
  'ios-',
  'md-',
  'bxs-',
] as const

const OUTLINE_FIRST_SUFFIXES = [
  '-outline',
  '-outlined',
  '-line',
  '-linear',
  '-regular',
  '-24-regular',
  '-20-regular',
  '-16-regular',
  '-empty',
  '-border',
  '',
  '-24',
  '-16',
  '-20',
  '-01',
  '-1',
  '-1-line',
  '-2-line',
  '-light',
  '-o',
] as const

const FILLED_SUFFIXES = [
  '-filled',
  '-fill',
  '-solid',
  '-full',
  '-bold',
  '-24-filled',
  '-20-filled',
  '-16-filled',
  '-20-solid',
  '-16-solid',
  '-fill-24',
  '-fill-16',
  '-1-fill',
  '-2-fill',
  '-duotone',
  '-twotone',
  '',
] as const

const FILLED_PREFIXES = [
  '',
  'bxs-',
  'baseline-',
  'round-',
  'sharp-',
] as const

/**
 * Candidate base icon names for each overridable Sekiso UI icon, ordered from
 * most specific to fallback synonyms. Package manager brand logos (`manager-*`)
 * are intentionally excluded so the install tabs keep uniform brand icons and
 * dimensions across collections.
 */
const UI_ICON_CANDIDATES: Partial<Record<UiIconName, readonly string[]>> = {
  'back': [
    'arrow-left',
    'arrow-back',
    'left-arrow',
    'arrow-narrow-left',
    'arrow-small-left',
    'back',
    'chevron-left',
    'caret-left',
  ],
  'github': [
    'logo-github',
    'github-logo',
    'brand-github',
    'github',
    'github-icon',
    'github-original',
    'mark-github',
    'social-github',
  ],
  'settings': [
    'settings',
    'setting',
    'gear',
    'gear-six',
    'cog',
    'settings-gear',
    'cogwheel',
    'preferences',
  ],
  'light': [
    'sun',
    'sunny',
    'wb-sunny',
    'light-mode',
    'brightness-high',
    'brightness-7',
    'sun-light',
    'day-sunny',
    'weather-sunny',
  ],
  'dark': [
    'moon',
    'crescent-moon',
    'dark-mode',
    'weather-night',
    'weather-moon',
    'nightlight',
    'half-moon',
    'moon-stars',
    'moon-clear',
    'night',
  ],
  'search': [
    'search',
    'magnifying-glass',
    'magnifier',
    'magnifer',
    'magnify',
    'magnifying-glass-tilted-left',
    'loupe',
    'find',
  ],
  'clear': [
    'close',
    'x',
    'x-mark',
    'xmark',
    'times',
    'multiply',
    'cross',
    'dismiss',
    'cancel',
  ],
  'help': [
    'help',
    'help-circle',
    'circle-help',
    'question',
    'question-circle',
    'question-mark-circle',
    'circle-question',
    'question-mark',
  ],
  'search-all': [
    'corner-down-right',
    'arrow-bend-down-right',
    'direction-right-01',
    'subdirectory-arrow-right',
    'return-down-forward',
    'arrow-right',
  ],
  'star': ['star'],
  'starred': ['star', 'glowing-star'],
  'remove': [
    'trash',
    'trash-2',
    'delete',
    'delete-bin',
    'trash-bin-trash',
    'trash-bin',
    'bin',
    'trash-can',
    'wastebasket',
  ],
  'hidden': [
    'eye-off',
    'eye-slash',
    'view-off',
    'eye-closed',
    'visibility-off',
    'browse-off',
    'eye-invisible',
    'hide',
  ],
  'visible': [
    'eye',
    'view',
    'visibility',
    'browse',
    'eye-open',
    'show',
  ],
  'cached': [
    'cloud-check',
    'cloud-done',
    'cloud-auditing',
    'hard-drive-download',
    'archive',
    'database-check',
    'database',
    'cloud-download',
    'save',
    'floppy-disk',
  ],
  'deprecated': [
    'ban',
    'prohibit',
    'forbid',
    'block',
    'do-not-disturb',
    'information-disabled',
    'alert-triangle',
    'warning',
    'exclamation-triangle',
    'error-warning',
  ],
  'empty': [
    'search-x',
    'search-off',
    'x-circle',
    'circle-x',
    'close-circle',
    'inbox',
    'wind',
    'folder-open',
  ],
  'drawer': [
    'chevron-left',
    'caret-left',
    'angle-left',
    'nav-arrow-left',
    'arrow-left-s',
    'left',
    'arrow-left',
  ],
  'website': [
    'external-link',
    'arrow-square-out',
    'open-in-new',
    'arrow-top-right-on-square',
    'arrow-up-right-from-square',
    'box-arrow-up-right',
    'external-link-square-alt',
    'globe',
    'world',
  ],
  'npm': [
    'npm',
    'npm-icon',
    'brand-npm',
    'package',
    'box',
    'cube',
    'archive-box',
  ],
  'size': [
    'zoom-in',
    'magnifying-glass-plus',
    'magnifier-plus',
    'magnifer-zoom-in',
    'search-plus',
    'resize',
    'maximize',
  ],
  'menu': [
    'menu',
    'ellipsis',
    'dots-horizontal',
    'dots-vertical',
    'ellipsis-horizontal',
    'ellipsis-vertical',
    'more-horizontal',
    'more-vertical',
    'more',
    'bars',
    'list',
  ],
  'bag': [
    'shopping-bag',
    'handbag',
    'bag',
    'shopping-cart',
    'cart',
    'briefcase',
    'basket',
  ],
  'check': [
    'check',
    'checkmark',
    'done',
    'tick',
    'check-mark',
  ],
  'color': [
    'palette',
    'color-palette',
    'swatch',
    'color-swatch',
    'artist-palette',
    'paint-brush',
    'brush',
    'eyedropper',
    'droplet',
  ],
  'copy': [
    'copy',
    'content-copy',
    'document-duplicate',
    'duplicate',
    'clipboard',
    'files',
    'clone',
  ],
  'case': [
    'chevron-up',
    'caret-up',
    'angle-up',
    'nav-arrow-up',
    'arrow-up-s',
    'keyboard-arrow-up',
    'up',
    'arrow-up',
  ],
  'add': [
    'plus',
    'add',
    'plus-circle',
    'add-circle',
  ],
  'select': [
    'list-checks',
    'list-checked',
    'checklist',
    'list-check',
    'select-all',
    'check-all',
    'done-all',
    'tasks',
    'queue-list',
  ],
  'checked': [
    'checkbox-checked',
    'check-square',
    'square-check',
    'checkbox-marked',
    'check-box',
    'checkbox-on',
    'checkbox-circle',
    'check-circle',
  ],
  'unchecked': [
    'checkbox-unchecked',
    'checkbox-blank-outline',
    'checkbox-blank',
    'check-box-outline-blank',
    'square',
    'checkbox',
  ],
  'link': [
    'link',
    'link-2',
    'chain',
    'hyperlink',
    'paperclip',
  ],
  'download': [
    'download',
    'download-simple',
    'arrow-download',
    'arrow-down-tray',
    'arrow-down-to-line',
    'cloud-download',
    'get-app',
    'file-download',
  ],
  'font': [
    'type',
    'text-aa',
    'font',
    'typography',
    'format-size',
    'text',
    'letter-t',
    'function',
    'case-sensitive',
  ],
  'sprite': [
    'layout-grid',
    'apps',
    'squares-four',
    'squares-2x2',
    'grid',
    'grid-2x2',
    'view-grid',
    'widgets',
    'th-large',
  ],
  'busy': [
    'loader',
    'loader-2',
    'loader-circle',
    'circle-notch',
    'circle-dash',
    'spinner',
    'spinner-ios',
    'progress-activity',
    'loading',
    'arrow-path',
    'refresh',
    'sync',
  ],
}

export const OVERRIDABLE_UI_ICON_COUNT = Object.keys(UI_ICON_CANDIDATES).length

function findMatchingIcon(
  iconSet: ReadonlySet<string>,
  candidates: readonly string[],
  prefixes: readonly string[],
  suffixes: readonly string[],
  disallow?: string,
): string | undefined {
  for (const base of candidates) {
    for (const suffix of suffixes) {
      for (const prefix of prefixes) {
        const candidate = `${prefix}${base}${suffix}`
        if (candidate !== disallow && iconSet.has(candidate))
          return candidate
      }
    }
  }
  return undefined
}

/**
 * Resolve matching Iconify icon IDs (`prefix:name`) for each Sekiso UI icon
 * available in the given collection. When matched coverage is below
 * `minCoverage` (80% by default), returns `{}` so the active theme's default
 * icons are used instead of partial overrides.
 */
export function resolveCollectionUiIcons(
  collection: CollectionIconSource | null | undefined,
  options: ResolveCollectionUiIconsOptions = {},
): Partial<Record<UiIconName, string>> {
  if (!collection || !collection.id || SPECIAL_COLLECTION_IDS.has(collection.id) || !collection.icons.length)
    return {}

  const { minCoverage = MIN_COLLECTION_ICON_COVERAGE } = options
  const iconSet = new Set(collection.icons)
  const logosOnly = collection.category === 'Logos'
  const matchedNames: Partial<Record<UiIconName, string>> = {}

  const entries = Object.entries(UI_ICON_CANDIDATES) as [UiIconName, readonly string[]][]
  for (const [uiIcon, candidates] of entries) {
    if (logosOnly && !BRAND_UI_ICONS.has(uiIcon))
      continue

    let match: string | undefined
    if (uiIcon === 'star')
      match = findMatchingIcon(iconSet, candidates, STANDARD_PREFIXES, OUTLINE_FIRST_SUFFIXES)
    else if (uiIcon === 'starred')
      match = findMatchingIcon(iconSet, candidates, FILLED_PREFIXES, FILLED_SUFFIXES, matchedNames.star)
    else if (uiIcon === 'unchecked')
      match = findMatchingIcon(iconSet, candidates, STANDARD_PREFIXES, OUTLINE_FIRST_SUFFIXES, matchedNames.checked)
    else
      match = findMatchingIcon(iconSet, candidates, STANDARD_PREFIXES, STANDARD_SUFFIXES)

    if (match)
      matchedNames[uiIcon] = match
  }

  const matchedEntries = Object.entries(matchedNames) as [UiIconName, string][]
  if (matchedEntries.length / entries.length < minCoverage)
    return {}

  const resolved: Partial<Record<UiIconName, string>> = {}
  for (const [uiIcon, name] of matchedEntries)
    resolved[uiIcon] = `${collection.id}:${name}`

  return resolved
}

/**
 * Build an inline SVG string for a Sekiso UI icon from Iconify icon data.
 */
export function buildUiIconSvg(data: IconifyIcon): string | undefined {
  const built = buildIcon(data, { width: '1em', height: '1em' })
  if (!built)
    return undefined
  const xlink = built.body.includes('xlink:')
    ? ' xmlns:xlink="http://www.w3.org/1999/xlink"'
    : ''
  const attrs = Object.entries(built.attributes)
    .map(([k, v]) => `${k}="${v}"`)
    .join(' ')
  return `<svg xmlns="http://www.w3.org/2000/svg"${xlink} ${attrs}>${built.body}</svg>`
}
