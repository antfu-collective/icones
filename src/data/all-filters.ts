import type { CollectionInfo, CollectionMeta } from './index'
import type { VariantRuleCollection } from './variant-category'
import { getVariantRules } from './variant-category'

export const ALL_VARIANT_ORDER = [
  'Line',
  'Filled',
  'Duotone',
  'Color',
  'Pixel',
  'Animated',
] as const

export type AllVariantName = (typeof ALL_VARIANT_ORDER)[number]

/** Collections whose icons are pixel-art styled. */
const PIXEL_COLLECTIONS = new Set([
  'pixelarticons',
  'pixel',
  'streamline-pixel',
  'memory',
  'dinkie-icons',
])

/** Monochrome collections whose base icons are duotone / two-tone by default. */
const DUOTONE_COLLECTIONS = new Set([
  'icon-park-twotone',
  'duo-icons',
  'kubai-duotone',
  'uim',
  'pepicons-print',
])

/** Monochrome collections whose unmarked base icons are filled / solid by default. */
const FILLED_DEFAULT_COLLECTIONS = new Set([
  'mdi',
  'material-symbols',
  'material-symbols-light',
  'ic',
  'ion',
  'famicons',
  'majesticons',
  'eos-icons',
  'fa7-solid',
  'fa6-solid',
  'fa-solid',
  'fa',
  'fa7-brands',
  'fa6-brands',
  'fa-brands',
  'heroicons-solid',
  'icon-park-solid',
  'uis',
  'bxs',
  'bxl',
  'uix-solid',
  'simple-icons',
  'cib',
  'brandico',
  'entypo-social',
  'thesvg',
  'cbi',
  'token',
  'cryptocurrency',
  'devicon-plain',
  'file-icons',
  'game-icons',
  'maki',
  'temaki',
  'pinhead',
  'roentgen',
  'gis',
  'map',
  'geo',
  'osmic',
  'foundation',
  'entypo',
  'dashicons',
  'icomoon-free',
  'subway',
  'el',
  'zondicons',
  'gridicons',
  'typcn',
  'la',
  'wpf',
  'vaadin',
  'ooui',
  'fluent-emoji-high-contrast',
  'emojione-monotone',
  'fad',
  'academicons',
  'medical-icon',
  'streamline-block',
  'streamline-logos',
  'nonicons',
  'picon',
  'fontisto',
  'oi',
  'raphael',
  'healthicons',
  'weui',
  'energy-icons',
  'glyphs',
  'icons8',
  'iwwa',
  'et',
  'uiw',
])

/** Collections whose `-duo` suffix denotes a duotone variant (not the "Google Duo" icon). */
const DUO_SUFFIX_COLLECTIONS = new Set([
  'glyphs',
  'iconaut',
  'withicons',
])

/** Collections whose `-o` suffix denotes an outline variant. */
const OUTLINE_O_SUFFIX_COLLECTIONS = new Set([
  'fa',
  'gis',
  'uiw',
  'vaadin',
])

/** Animated icons in `eos-icons` (the set has no `Contains Animations` tag). */
const EOS_ANIMATED_ICONS = new Set([
  'arrow-rotate',
  'atom-electron',
  'bubble-loading',
  'compass',
  'hourglass',
  'installing',
  'loading',
  'rotating-gear',
  'three-dots-loading',
  'typing',
])

const RE_DUOTONE_SUFFIX = /-(?:duotone|twotone|two-tone|duocolor)(?:-|$)/
const RE_LINE_SUFFIX = /-(?:outline|outlined|line|lines|linear|stroke)(?:-\d+(?:px)?)?$|-(?:outline|thin|light|broken)-/
const RE_FILLED_SUFFIX = /-(?:fill|filled|solid|bulk)(?:-\d+)?$|-bold(?:-|$)/
const RE_LEADING_DIGIT = /^(?:baseline-|outline-|round-|sharp-|twotone-)?\d/

const PREFERRED_VARIANT_STEMS = [
  'heart',
  'star',
  'home',
  'house',
  'bell',
  'bookmark',
  'user',
  'account',
  'sun',
  'moon',
  'shield',
  'folder',
  'mail',
  'chat',
  'message',
  'settings',
  'cog',
  'gear',
  'search',
  'eye',
  'lock',
  'check-circle',
  'circle',
  'square',
  'cloud',
  'fire',
  'bolt',
  'thumbs-up',
  'thumb-up',
  'clap',
  'wave',
  'hand',
]

/** Curated preview icons for each `/collection/all` collection category pill. */
export const ALL_CATEGORY_PREVIEW_ICONS: Record<string, string> = {
  'Material': 'material-symbols:home',
  'UI 24px': 'lucide:layout-grid',
  'UI 16px / 32px': 'carbon:apps',
  'UI Other / Mixed Grid': 'ph:squares-four',
  'UI Multicolor': 'fluent-color:home-24',
  'Programming': 'vscode-icons:file-type-typescript-official',
  'Logos': 'logos:vue',
  'Emoji': 'twemoji:grinning-face',
  'Location': 'maki:marker',
  'Flags': 'circle-flags:united-nations',
  'Holiday / Seasonal': 'withicons-christmas:gift',
  'Apps': 'withicons-dock:compass',
  'Thematic': 'game-icons:crossed-swords',
  'High Detail': 'healthicons:stethoscope',
  'High Detail Multicolor': 'meteocons:clear-day-fill',
  'Archive / Unmaintained': 'la:archive',
}

/** Curated preview icons for each `/collection/all` variation pill. */
export const ALL_VARIANT_PREVIEW_ICONS: Record<AllVariantName, string> = {
  Line: 'ph:heart',
  Filled: 'ph:heart-fill',
  Duotone: 'ph:heart-duotone',
  Color: 'fluent-color:heart-24',
  Pixel: 'pixelarticons:heart',
  Animated: 'line-md:loading-twotone-loop',
}

function isAnimatedIcon(
  collectionId: string,
  name: string,
  hasAnimatedTag: boolean,
): boolean {
  if (collectionId === 'eos-icons')
    return EOS_ANIMATED_ICONS.has(name) || name.endsWith('loading')
  if (collectionId === 'struq')
    return name.endsWith('-draw') || name === 'loader-spin'
  return hasAnimatedTag
}

function classifyRuleVariantName(
  collectionId: string,
  variantName: string,
  defaultStyle: 'Line' | 'Filled',
): 'Line' | 'Filled' | 'Duotone' | undefined {
  const lower = variantName.toLowerCase()
  if (
    lower.includes('duotone')
    || lower.includes('twotone')
    || lower.includes('two-tone')
    || lower.includes('two tone')
    || lower.includes('duocolor')
    || /\bduo\b/.test(lower)
  ) {
    return 'Duotone'
  }
  if (
    lower.includes('outline')
    || lower.includes('line')
    || lower.includes('linear')
    || lower.includes('stroke')
    || lower.includes('broken')
    || lower.includes('thin')
    || lower.includes('light')
  ) {
    return 'Line'
  }
  if (
    lower.includes('fill')
    || lower.includes('solid')
    || lower.includes('bulk')
    || lower.includes('thick')
    || lower.includes('block')
    || (collectionId === 'solar' && lower === 'bold')
  ) {
    return 'Filled'
  }
  if (/\bbold\b/.test(lower))
    return defaultStyle
  return undefined
}

function classifyMonochromeIcon(
  collectionId: string,
  name: string,
  defaultStyle: 'Line' | 'Filled',
): 'Line' | 'Filled' | 'Duotone' {
  if (RE_DUOTONE_SUFFIX.test(name) || (DUO_SUFFIX_COLLECTIONS.has(collectionId) && name.endsWith('-duo')))
    return 'Duotone'
  if (
    RE_LINE_SUFFIX.test(name)
    || (OUTLINE_O_SUFFIX_COLLECTIONS.has(collectionId) && name.endsWith('-o'))
    || (collectionId === 'fluent' && name.endsWith('-regular'))
    || (collectionId === 'stash' && name.endsWith('-light'))
    || (collectionId === 'lets-icons' && name.endsWith('-light'))
  ) {
    return 'Line'
  }
  if (
    RE_FILLED_SUFFIX.test(name)
    || (collectionId === 'jam' && name.endsWith('-f'))
  ) {
    return 'Filled'
  }
  return defaultStyle
}

/**
 * Group all icons of the enabled collections by their collection category,
 * preserving the order in which categories appear.
 */
export function getAllCollectionCategories(
  collections: readonly CollectionMeta[],
): Record<string, string[]> {
  const categories: Record<string, string[]> = {}
  for (const c of collections) {
    const category = c.category
    if (!category || !c.icons.length)
      continue
    const list = (categories[category] ||= [])
    for (const icon of c.icons)
      list.push(`${c.id}:${icon}`)
  }
  return categories
}

/**
 * Group all icons of the enabled collections by universal visual variation
 * (`Line`, `Filled`, `Duotone`, `Color`, `Pixel`, `Animated`).
 */
export function getAllCollectionVariants(
  collections: readonly CollectionMeta[],
): Record<string, string[]> {
  const buckets: Record<AllVariantName, string[]> = {
    Line: [],
    Filled: [],
    Duotone: [],
    Color: [],
    Pixel: [],
    Animated: [],
  }

  for (const c of collections) {
    if (!c.icons.length)
      continue

    const isColor = c.palette === true
    const isAnimatedCol = Boolean(c.tags?.includes('Contains Animations'))
    const isPixel = PIXEL_COLLECTIONS.has(c.id)
    const isDuotoneCol = DUOTONE_COLLECTIONS.has(c.id)
    const defaultStyle: 'Line' | 'Filled' = FILLED_DEFAULT_COLLECTIONS.has(c.id)
      ? 'Filled'
      : 'Line'
    const resolvedRules = getVariantRules(c)
    const rules = resolvedRules?.rules
    const ruleStyleCache = rules
      ? rules.map(r => classifyRuleVariantName(c.id, r[0], defaultStyle))
      : undefined
    const fallbackStyle = resolvedRules
      ? classifyRuleVariantName(c.id, resolvedRules.fallbackName, defaultStyle)
      : undefined

    for (const name of c.icons) {
      const id = `${c.id}:${name}`

      if (isAnimatedIcon(c.id, name, isAnimatedCol))
        buckets.Animated.push(id)

      if (isPixel)
        buckets.Pixel.push(id)

      if (isColor) {
        buckets.Color.push(id)
        continue
      }

      if (isDuotoneCol) {
        buckets.Duotone.push(id)
        continue
      }

      if (rules && ruleStyleCache) {
        let bucket = fallbackStyle
        for (let r = 0; r < rules.length; r++) {
          const matcher = rules[r][1]
          if (typeof matcher === 'string'
            ? name.endsWith(matcher)
            : matcher.test(name)) {
            bucket = ruleStyleCache[r]
            break
          }
        }
        buckets[bucket ?? classifyMonochromeIcon(c.id, name, defaultStyle)].push(id)
      }
      else {
        buckets[classifyMonochromeIcon(c.id, name, defaultStyle)].push(id)
      }
    }
  }

  const variants: Record<string, string[]> = {}
  for (const name of ALL_VARIANT_ORDER) {
    if (buckets[name].length > 0)
      variants[name] = buckets[name]
  }
  return variants
}

/**
 * Build the virtual `/collection/all` meta in a single pass, sharing each
 * `prefix:name` string reference across `icons`, `categories`, and `variants`
 * to minimize memory and startup latency.
 */
export function buildAllIconsCollection(
  collections: readonly CollectionMeta[],
): CollectionMeta {
  const icons: string[] = []
  const categories: Record<string, string[]> = {}
  const buckets: Record<AllVariantName, string[]> = {
    Line: [],
    Filled: [],
    Duotone: [],
    Color: [],
    Pixel: [],
    Animated: [],
  }

  for (const c of collections) {
    const iconNames = c.icons
    if (!iconNames.length)
      continue

    const prefix = `${c.id}:`
    const catList = c.category
      ? (categories[c.category] ||= [])
      : undefined
    const isColor = c.palette === true
    const isAnimatedCol = Boolean(c.tags?.includes('Contains Animations'))
    const isPixel = PIXEL_COLLECTIONS.has(c.id)
    const isDuotoneCol = DUOTONE_COLLECTIONS.has(c.id)
    const defaultStyle: 'Line' | 'Filled' = FILLED_DEFAULT_COLLECTIONS.has(c.id)
      ? 'Filled'
      : 'Line'
    const resolvedRules = getVariantRules(c)
    const rules = resolvedRules?.rules
    const ruleStyleCache = rules
      ? rules.map(r => classifyRuleVariantName(c.id, r[0], defaultStyle))
      : undefined
    const fallbackStyle = resolvedRules
      ? classifyRuleVariantName(c.id, resolvedRules.fallbackName, defaultStyle)
      : undefined

    for (let i = 0; i < iconNames.length; i++) {
      const name = iconNames[i]
      const id = prefix + name
      icons.push(id)
      if (catList)
        catList.push(id)

      if (isAnimatedIcon(c.id, name, isAnimatedCol))
        buckets.Animated.push(id)

      if (isPixel)
        buckets.Pixel.push(id)

      if (isColor) {
        buckets.Color.push(id)
        continue
      }

      if (isDuotoneCol) {
        buckets.Duotone.push(id)
        continue
      }

      if (rules && ruleStyleCache) {
        let bucket = fallbackStyle
        for (let r = 0; r < rules.length; r++) {
          const matcher = rules[r][1]
          if (typeof matcher === 'string'
            ? name.endsWith(matcher)
            : matcher.test(name)) {
            bucket = ruleStyleCache[r]
            break
          }
        }
        buckets[bucket ?? classifyMonochromeIcon(c.id, name, defaultStyle)].push(id)
      }
      else {
        buckets[classifyMonochromeIcon(c.id, name, defaultStyle)].push(id)
      }
    }
  }

  const variants: Record<string, string[]> = {}
  for (const name of ALL_VARIANT_ORDER) {
    if (buckets[name].length > 0)
      variants[name] = buckets[name]
  }

  return {
    id: 'all',
    name: 'All',
    icons,
    categories,
    variants,
  }
}

/**
 * Build the virtual `/collection/favorited` meta from the loaded favorited collections.
 */
export function buildFavoritedCollection(metas: readonly CollectionMeta[]): CollectionMeta {
  return {
    id: 'favorited',
    name: 'Favorited',
    icons: metas.flatMap(c => c.icons.map(i => `${c.id}:${i}`)),
    categories: Object.fromEntries(
      metas
        .filter(c => c.icons.length > 0)
        .map(c => [
          c.name,
          c.icons.map(i => `${c.id}:${i}`),
        ]),
    ),
    variants: getAllCollectionVariants(metas),
  }
}

/**
 * Pick one representative icon for a category pill inside a single collection (or `recent`).
 */
export function pickCategoryPreviewIcon(
  categoryName: string,
  icons: readonly string[],
  namespace = '',
): string | undefined {
  if (!icons.length)
    return undefined

  // For `recent`, icon entries are already `prefix:name` from the same collection
  if (!namespace)
    return icons[0]

  const words = categoryName
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(w => w.length >= 3)
    .flatMap(w => w.endsWith('ies')
      ? [w, `${w.slice(0, -3)}y`]
      : w.endsWith('s')
        ? [
            w,
            w.slice(0, -1),
          ]
        : [w])

  for (const word of words) {
    const exact = icons.find(icon => icon === word)
    if (exact)
      return namespace + exact
  }
  for (const word of words) {
    const partial = icons.find(icon => icon.startsWith(`${word}-`) || icon.endsWith(`-${word}`))
    if (partial)
      return namespace + partial
  }

  const clean = icons.find(icon => !RE_LEADING_DIGIT.test(icon))
  return namespace + (clean || icons[0])
}

/**
 * Pick one representative preview icon for each variant pill of a single collection,
 * preferring a shared base icon (such as `heart` or `star`) across variants so their
 * styles can be compared side by side.
 */
export function pickVariantPreviewIcons(
  collection: string | VariantRuleCollection,
  variants: Record<string, string[]>,
): Record<string, string> {
  const variantNames = Object.keys(variants)
  if (!variantNames.length)
    return {}

  const collectionId = typeof collection === 'string'
    ? collection
    : collection.id
  const rules = getVariantRules(typeof collection === 'string'
    ? { id: collection }
    : collection)?.rules
  const stemMaps = new Map<string, Map<string, string>>()

  for (const variantName of variantNames) {
    const rule = rules?.find(r => r[0] === variantName)?.[1]
    const map = new Map<string, string>()
    for (const icon of variants[variantName] || []) {
      let stem = icon
      if (typeof rule === 'string' && rule)
        stem = icon.slice(0, -rule.length)
      else if (rule instanceof RegExp)
        stem = icon.replace(rule, '')
      if (!map.has(stem))
        map.set(stem, icon)
    }
    stemMaps.set(variantName, map)
  }

  let bestStem = ''
  let bestCount = 0

  for (const stem of PREFERRED_VARIANT_STEMS) {
    let count = 0
    for (const variantName of variantNames) {
      if (stemMaps.get(variantName)?.has(stem))
        count++
    }
    if (count === variantNames.length) {
      bestStem = stem
      bestCount = count
      break
    }
    if (count > bestCount) {
      bestStem = stem
      bestCount = count
    }
  }

  if (bestCount < variantNames.length) {
    const firstMap = stemMaps.get(variantNames[0])
    if (firstMap) {
      for (const stem of firstMap.keys()) {
        if (!RE_LEADING_DIGIT.test(stem) && variantNames.every(v => stemMaps.get(v)?.has(stem))) {
          bestStem = stem
          bestCount = variantNames.length
          break
        }
      }
    }
  }

  const result: Record<string, string> = {}
  for (const variantName of variantNames) {
    const icons = variants[variantName] || []
    const matched = bestStem
      ? stemMaps.get(variantName)?.get(bestStem)
      : undefined
    const fallback = icons.find(icon => !RE_LEADING_DIGIT.test(icon)) || icons[0]
    const picked = matched || fallback
    if (picked)
      result[variantName] = `${collectionId}:${picked}`
  }
  return result
}

/**
 * Pick one representative preview icon for a `/collection/all` category pill.
 */
export function pickAllCategoryPreviewIcon(
  category: string,
  collections: readonly CollectionInfo[],
  icons: readonly string[],
): string | undefined {
  if (!icons.length)
    return undefined

  const curated = ALL_CATEGORY_PREVIEW_ICONS[category]
  if (curated) {
    const prefix = curated.slice(0, curated.indexOf(':'))
    if (collections.some(c => c.id === prefix && c.category === category))
      return curated
  }

  const firstCollection = collections.find(c => c.category === category)
  const sample = firstCollection?.sampleIcons?.[0] || firstCollection?.samples?.[0]
  if (firstCollection && sample)
    return `${firstCollection.id}:${sample}`

  return icons[0]
}

/**
 * Pick one representative preview icon for a `/collection/all` variation pill.
 */
export function pickAllVariantPreviewIcon(
  variant: string,
  collections: readonly CollectionInfo[],
  icons: readonly string[],
): string | undefined {
  if (!icons.length)
    return undefined

  const curated = ALL_VARIANT_PREVIEW_ICONS[variant as AllVariantName]
  if (curated) {
    const prefix = curated.slice(0, curated.indexOf(':'))
    if (collections.some(c => c.id === prefix))
      return curated
  }

  return icons[0]
}
