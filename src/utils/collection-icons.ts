import type { IconifyIcon } from 'iconify-icon'
import type { icons as schemaIcons } from '../sekiso/schema'
import { buildIcon } from 'iconify-icon'
import { COLLECTION_ICON_OVERRIDES } from './collection-icon-overrides'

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

const SPECIAL_COLLECTION_IDS = new Set(['all', 'favorited', 'recent'])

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
  '-stroke-rounded',
  '-stroke-standard',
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
  '-alt',
  '-remix',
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
  'sign-',
  'mode-',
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
  '-stroke-rounded',
  '-o',
  '-alt',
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

const STYLE_TOKENS = new Set([
  'outline',
  'outlined',
  'line',
  'linear',
  'regular',
  'solid',
  'filled',
  'fill',
  'bold',
  'light',
  'thin',
  'duotone',
  'twotone',
  'sharp',
  'rounded',
  'baseline',
  'round',
  'stroke',
  'standard',
  'remix',
  'broken',
  '24',
  '20',
  '16',
  '12',
  '01',
  '02',
  '1',
  '2',
  'o',
  'lg',
  'sm',
  'alt',
  'bx',
  'bxs',
  'bxl',
  'ios',
  'md',
  'ic',
  'icon',
])

const OUTLINE_STYLE_TOKENS = new Set([
  'outline',
  'outlined',
  'line',
  'linear',
  'regular',
  'light',
  'thin',
  'stroke',
  'empty',
  'border',
  'o',
])

const FILLED_STYLE_TOKENS = new Set([
  'filled',
  'fill',
  'solid',
  'bold',
  'full',
  'bxs',
  'duotone',
  'twotone',
])

/**
 * Candidate base icon names for each overridable Sekiso UI icon, ordered from
 * most specific to fallback synonyms. Package manager (`manager-*`) and
 * framework/format (`format-*`) icons are intentionally excluded so they keep
 * uniform brand and format icons independent of the active collection.
 */
const UI_ICON_CANDIDATES: Partial<Record<UiIconName, readonly string[]>> = {
  'back': [
    'arrow-left',
    'arrow-back',
    'left-arrow',
    'arrow-narrow-left',
    'arrow-small-left',
    'arrow-round-left',
    'arrow-big-left',
    'back',
    'left',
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
    'bxl-github',
    'social-github',
    'github-one',
    'github-cat',
    'octocat',
  ],
  'settings': [
    'settings',
    'setting',
    'gear',
    'gear-six',
    'cog',
    'settings-gear',
    'cogwheel',
    'options',
    'preferences',
  ],
  'light': [
    'sun',
    'sunny',
    'wb-sunny',
    'light-mode',
    'mode-light',
    'brightness-high',
    'brightness-7',
    'brightness',
    'sun-light',
    'sun-bright',
    'day-sunny',
    'weather-sunny',
    'light',
  ],
  'dark': [
    'moon',
    'crescent-moon',
    'dark-mode',
    'mode-dark',
    'weather-night',
    'weather-moon',
    'nightlight',
    'half-moon',
    'moon-stars',
    'moon-clear',
    'clear-night',
    'bedtime',
    'night',
    'dark',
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
  'draw': [
    'brush-freehand',
    'draw',
    'drawing',
    'scribble',
    'scribble-loop',
    'paint-brush',
    'paintbrush',
    'brush',
    'pencil-line',
    'pen-line',
    'signature',
    'pen-tool',
    'pen-nib',
    'pen',
    'pencil',
    'pencil-writing',
    'pencil-single',
    'edit',
    'create',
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
    'close-small',
    'close-one',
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
    'info-circle',
    'info',
  ],
  'search-all': [
    'corner-down-right',
    'arrow-bend-down-right',
    'direction-right-01',
    'subdirectory-arrow-right',
    'subdirectory-right',
    'arrow-turn-down-right',
    'return-down-forward',
    'return-right',
    'enter',
    'arrow-forward',
    'arrow-right',
  ],
  'all': [
    'apps',
    'layout-grid',
    'squares-four',
    'grid-2x2',
    'grid-four',
    'grid',
    'layers',
    'all-application',
    'applications',
    'appstore',
    'view-grid',
    'dashboard',
    'widgets',
    'widget',
  ],
  'recent': [
    'recently-viewed',
    'history',
    'clock-counter-clockwise',
    'rotate-ccw-clock',
    'clock-history',
    'time-history',
    'recent',
    'clock',
    'time',
    'schedule',
    'watch-later',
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
    'remove',
  ],
  'hidden': [
    'eye-off',
    'eye-slash',
    'view-off',
    'eye-closed',
    'visibility-off',
    'browse-off',
    'eye-invisible',
    'eye-hide',
    'hide-eye',
    'watch-off',
    'eye-disable',
    'eye-blocked',
    'eye-crossed',
    'preview-close',
    'preview-close-one',
    'low-vision',
    'blind',
    'unseen',
    'hide',
  ],
  'visible': [
    'eye',
    'view',
    'visibility',
    'browse',
    'eye-open',
    'eye-opened',
    'eye-show',
    'eye-optic',
    'watch',
    'preview-open',
    'seen',
    'show',
    'eyes',
  ],
  'cached': [
    'cloud-check',
    'cloud-done',
    'cloud-auditing',
    'hard-drive-download',
    'archive-box',
    'archive',
    'database-check',
    'database',
    'cloud-download',
    'cloud-alt-download',
    'folder-checked',
    'hard-drive',
    'hdd',
    'save',
    'floppy-disk',
  ],
  'deprecated': [
    'ban',
    'prohibit',
    'prohibition',
    'forbid',
    'forbid-2',
    'forbidden',
    'block',
    'blocked',
    'disable',
    'no-entry',
    'do-not-disturb',
    'information-disabled',
    'slash',
    'circle-slash',
    'alert-triangle',
    'warning',
    'exclamation-triangle',
    'exclamation-circle',
    'alert-circle',
    'warning-circle',
    'attention-circle',
    'error-warning',
    'error-circle',
    'alert',
    'close-circle',
  ],
  'empty': [
    'search-x',
    'search-off',
    'x-circle',
    'circle-x',
    'circle-xmark',
    'close-circle',
    'circle-close',
    'cross-circled',
    'times-circle',
    'cancel-circle',
    'inbox',
    'wind',
    'folder-open',
  ],
  'drawer': [
    'panel-left',
    'open-panel-left',
    'sidebar-simple',
    'sidebar',
    'sidebar-left',
    'layout-sidebar',
    'layout-sidebar-left',
    'dock-left',
    'side-panel-open',
    'left-panel-open',
    'chevron-left',
    'chevron-back',
    'caret-left',
    'caret-back',
    'angle-left',
    'nav-arrow-left',
    'arrow-left-s',
    'left',
    'arrow-left',
    'arrow-back',
  ],
  'website': [
    'external-link',
    'link-external',
    'external',
    'arrow-square-out',
    'open-in-new',
    'arrow-top-right-on-square',
    'arrow-up-right-from-square',
    'box-arrow-up-right',
    'external-link-square-alt',
    'share-box',
    'export',
    'launch',
    'jump',
    'top-right',
    'arrow-up-right',
    'globe',
    'global',
    'internet',
    'world',
  ],
  'npm': [
    'npm',
    'npm-icon',
    'brand-npm',
    'package',
    'packing-box',
    'box',
    'box-seam',
    'cube',
    'archive-box',
    'archive',
    'bundle',
    'appstore',
    'inbox',
  ],
  'size': [
    'zoom-in',
    'magnifying-glass-plus',
    'magnifier-plus',
    'magnifer-zoom-in',
    'search-plus',
    'magnify-plus',
    'resize',
    'maximize',
    'maximize-2',
    'arrows-maximize',
    'fullscreen',
    'expand',
  ],
  'menu': [
    'menu',
    'menu-burger-horizontal',
    'burger-classic',
    'hamburger-button',
    'hamburger',
    'ellipsis',
    'circle-ellipsis',
    'ellipsis-h',
    'ellipsis-v',
    'dots-horizontal',
    'dots-vertical',
    'ellipsis-horizontal',
    'ellipsis-vertical',
    'more-horizontal',
    'more-vertical',
    'three-dots',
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
    'backpack',
    'basket',
  ],
  'check': [
    'check',
    'checkmark',
    'confirm',
    'done',
    'tick',
    'check-mark',
    'correct',
  ],
  'color': [
    'palette',
    'color-palette',
    'swatch',
    'color-swatch',
    'artist-palette',
    'paint-pallet',
    'color-picker',
    'color-wheel',
    'color-lens',
    'color-filter',
    'bg-colors',
    'format-painter',
    'paint-drop',
    'paint-brush',
    'paintbrush',
    'paintcan',
    'symbol-color',
    'brush',
    'eyedropper',
    'pipette',
    'droplet',
  ],
  'copy': [
    'copy',
    'content-copy',
    'copy-paste',
    'document-duplicate',
    'duplicate',
    'clipboard',
    'files',
    'clone',
  ],
  'case': [
    'chevron-up',
    'chevron-top',
    'caret-up',
    'caret-top',
    'angle-up',
    'nav-arrow-up',
    'arrow-up-s',
    'keyboard-arrow-up',
    'up',
    'arrow-up',
    'arrow-big-up',
    'arrow-top',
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
    'check-list',
    'check-list-3',
    'checkbox-list',
    'list-check',
    'list-select',
    'task-list',
    'list-todo',
    'select-all',
    'check-all',
    'checkmark-done',
    'check-double',
    'done-all',
    'checks',
    'tasks',
    'task',
    'queue-list',
    'list-bullet',
    'list-bulleted',
    'format-list-bullets',
    'ordered-list',
    'finished',
  ],
  'checked': [
    'checkbox-checked',
    'check-square',
    'square-check',
    'checked-box',
    'checkbox-marked',
    'check-box',
    'confirm-square',
    'checkbox-on',
    'checkbox-circle',
    'check-circle',
    'circle-check',
    'checkmark-circle',
    'check-one',
    'checkbox',
  ],
  'unchecked': [
    'checkbox-unchecked',
    'checkbox-blank-outline',
    'checkbox-blank',
    'check-box-outline-blank',
    'square',
    'primitive-square',
    'border',
    'rectangle',
    'stop',
    'box',
    'checkbox',
  ],
  'link': [
    'link',
    'link-2',
    'chain',
    'hyperlink',
    'paperclip',
    'attach',
  ],
  'download': [
    'download',
    'download-simple',
    'arrow-download',
    'arrow-down-tray',
    'arrow-down-to-line',
    'cloud-download',
    'cloud-arrow-down',
    'download-box',
    'download-cloud',
    'download-circle',
    'software-download',
    'get-app',
    'file-download',
    'import',
  ],
  'font': [
    'type',
    'text-aa',
    'font',
    'font-size',
    'typography',
    'format-size',
    'text-size',
    'text-t',
    'text',
    'letter-t',
    'a-large-small',
    'bold',
    'format-bold',
    'function',
    'case-sensitive',
    'document-text',
    'doc-text',
    'document',
  ],
  'sprite': [
    'layout-grid',
    'apps',
    'all-application',
    'applications',
    'appstore',
    'squares-four',
    'squares-2x2',
    'grid',
    'grid-2x2',
    'grid-3',
    'grid-4',
    'view-grid',
    'view-module',
    'layout-cells',
    'dashboard',
    'darhboard',
    'widgets',
    'widget',
    'blocks',
    'extensions',
    'th-large',
    'app',
  ],
  'busy': [
    'loader',
    'loader-2',
    'loader-circle',
    'loader-dots',
    'loader-lines',
    'circle-notch',
    'circle-dash',
    'spinner',
    'spinner-ios',
    'loading-loop',
    'loading-twotone-loop',
    'progress-activity',
    'loading',
    'arrow-path',
    'arrow-clockwise',
    'arrow-repeat',
    'arrows-rotate-right',
    'rotate-cw',
    'refresh-cw',
    'refresh',
    'reload',
    'retry',
    'repeat',
    'sync',
    'loop',
    'hourglass',
  ],
}

export const OVERRIDABLE_UI_ICON_COUNT = Object.keys(UI_ICON_CANDIDATES).length

interface StemBucket {
  regular?: string
  outline?: string
  filled?: string
}

function normalizeStem(name: string): { stem: string, isOutline: boolean, isFilled: boolean } {
  const parts = name.split('-')
  const core: string[] = []
  let isOutline = false
  let isFilled = false

  for (const part of parts) {
    if (STYLE_TOKENS.has(part)) {
      if (OUTLINE_STYLE_TOKENS.has(part))
        isOutline = true
      if (FILLED_STYLE_TOKENS.has(part))
        isFilled = true
    }
    else {
      core.push(part)
    }
  }

  return {
    stem: core.length
      ? core.join('-')
      : name,
    isOutline,
    isFilled,
  }
}

function buildStemIndex(icons: readonly string[]): Map<string, StemBucket> {
  const index = new Map<string, StemBucket>()

  for (const icon of icons) {
    const { stem, isOutline, isFilled } = normalizeStem(icon)
    let bucket = index.get(stem)
    if (!bucket) {
      bucket = {}
      index.set(stem, bucket)
    }
    if (isFilled && !isOutline) {
      if (!bucket.filled || icon.length < bucket.filled.length)
        bucket.filled = icon
    }
    else if (isOutline) {
      if (!bucket.outline || icon.length < bucket.outline.length)
        bucket.outline = icon
    }
    else {
      if (!bucket.regular || icon.length < bucket.regular.length)
        bucket.regular = icon
    }
  }

  return index
}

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

function findNormalizedMatch(
  stemIndex: ReadonlyMap<string, StemBucket>,
  candidates: readonly string[],
  preference: 'standard' | 'outline' | 'filled',
  disallow?: string,
): string | undefined {
  const pickOrder = preference === 'filled'
    ? (['filled', 'regular', 'outline'] as const)
    : preference === 'outline'
      ? (['outline', 'regular', 'filled'] as const)
      : (['regular', 'outline', 'filled'] as const)

  for (const base of candidates) {
    const { stem } = normalizeStem(base)
    const bucket = stemIndex.get(stem)
    if (!bucket)
      continue
    for (const key of pickOrder) {
      const match = bucket[key]
      if (match && match !== disallow)
        return match
    }
  }
  return undefined
}

/**
 * Resolve matching Iconify icon IDs (`prefix:name`) for each Sekiso UI icon
 * available in the given collection. Applies curated manual overrides first,
 * then exact variant matching, then normalized-stem matching. When matched
 * coverage is below `minCoverage` (80% by default), returns `{}` so the active
 * theme's default icons are used instead of partial overrides.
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
  const manualOverrides = COLLECTION_ICON_OVERRIDES[collection.id]
  const matchedNames: Partial<Record<UiIconName, string>> = {}
  let stemIndex: Map<string, StemBucket> | undefined

  const entries = Object.entries(UI_ICON_CANDIDATES) as [UiIconName, readonly string[]][]
  for (const [uiIcon, candidates] of entries) {
    if (logosOnly && !BRAND_UI_ICONS.has(uiIcon))
      continue

    const manual = manualOverrides?.[uiIcon]
    if (manual && iconSet.has(manual)) {
      matchedNames[uiIcon] = manual
      continue
    }

    let match: string | undefined
    if (uiIcon === 'star')
      match = findMatchingIcon(iconSet, candidates, STANDARD_PREFIXES, OUTLINE_FIRST_SUFFIXES)
    else if (uiIcon === 'starred')
      match = findMatchingIcon(iconSet, candidates, FILLED_PREFIXES, FILLED_SUFFIXES, matchedNames.star)
    else if (uiIcon === 'unchecked')
      match = findMatchingIcon(iconSet, candidates, STANDARD_PREFIXES, OUTLINE_FIRST_SUFFIXES, matchedNames.checked)
    else
      match = findMatchingIcon(iconSet, candidates, STANDARD_PREFIXES, STANDARD_SUFFIXES)

    if (!match) {
      stemIndex ??= buildStemIndex(collection.icons)
      if (uiIcon === 'star')
        match = findNormalizedMatch(stemIndex, candidates, 'outline')
      else if (uiIcon === 'starred')
        match = findNormalizedMatch(stemIndex, candidates, 'filled', matchedNames.star)
      else if (uiIcon === 'unchecked')
        match = findNormalizedMatch(stemIndex, candidates, 'outline', matchedNames.checked)
      else
        match = findNormalizedMatch(stemIndex, candidates, 'standard')
    }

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
