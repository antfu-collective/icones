import type { SketchAlgorithm, Stroke } from 'sketch-svg-match'
import type { Router } from 'vue-router'
import type { CollectionInfo, CollectionMeta } from '../data'
import type { SimilarScope } from './sketch-search'
import { match } from 'sketch-svg-match'
import { collections, getCollectionMeta, getFullMeta, getIconCategories } from '../data'
import { ALL_VARIANT_ORDER, getAllCollectionCategories, getAllCollectionVariants } from '../data/all-filters'
import { themeOrder } from '../sekiso/app'
import { addToBag, bags, favoritedCollectionIds, isDeprecatedCollection, removeFromBag } from '../store/localstorage'
import { themeName } from '../store/theme'
import { getBagShareUrl } from './bag'
import { getCollectionLicenseId, resolveLicenseUrl } from './collection-license'
import { resolveCollectionLinks } from './collection-links'
import { arrayIntersection, arrayUnion } from './filters'
import { isGraphViewSupported } from './icon-graph'
import { getIconSnippet, SnippetMap } from './icons'
import { predictWords } from './predict'
import { parseQueryList } from './query'
import { encodeSketchStrokes, normalizeStrokesToUnit } from './sketch-query'
import { findSimilarIcons, getCollectionSketchIndex, loadAllSketchIndex, loadFavoriteSketchIndex } from './sketch-search'

/**
 * Tools for AI agents in the browser, with the WebMCP API.
 * https://webmachinelearning.github.io/webmcp/
 */

interface AgentTool {
  name: string
  title: string
  description: string
  inputSchema: object
  annotations?: {
    readOnlyHint?: boolean
  }
  execute: (input: any) => Promise<unknown>
}

interface ModelContext {
  registerTool: (tool: AgentTool, options?: { signal?: AbortSignal }) => unknown
}

export const ICON_FORMATS = Array.from(new Set([
  'id',
  'url',
  'css',
  ...Object.values(SnippetMap).flatMap(group => Object.keys(group)),
]))

const MAX_LIMIT = 500

function clampLimit(limit: unknown, fallback = 50) {
  const value = Number(limit)
  if (!Number.isFinite(value) || value <= 0)
    return fallback
  return Math.min(Math.floor(value), MAX_LIMIT)
}

export function summarizeCollection(c: CollectionInfo) {
  return {
    id: c.id,
    name: c.name,
    total: c.total,
    category: c.category,
    author: c.author?.name,
    license: c.license?.title,
    licenseId: getCollectionLicenseId(c.license),
    palette: c.palette,
    deprecated: c.hidden || undefined,
  }
}

function findCollection(id: string) {
  const collection = collections.find(c => c.id === id)
  if (!collection)
    throw new Error(`Unknown collection "${id}". Use list_collections to find the ids.`)
  return collection
}

function parseIconId(id: string) {
  const match = /^([a-z0-9-]+):([a-z0-9-]+)$/.exec(String(id || '').trim())
  if (!match)
    throw new Error(`Invalid icon id "${id}". Use the "prefix:name" form, for example "mdi:home".`)
  findCollection(match[1])
  return `${match[1]}:${match[2]}`
}

export function listCollections({
  query = '',
  category = '',
  license,
  limit,
  includeDeprecated = false,
}: {
  query?: string
  category?: string
  license?: string | string[]
  limit?: number
  includeDeprecated?: boolean
} = {}) {
  const words = String(query).toLowerCase().split(/\s+/).filter(Boolean)
  const licenses = parseQueryList(license)
  const source = includeDeprecated
    ? collections
    : collections.filter(c => !isDeprecatedCollection(c))
  const matched = source.filter((c) => {
    if (category && c.category?.toLowerCase() !== String(category).toLowerCase())
      return false
    if (licenses.length && !licenses.includes(getCollectionLicenseId(c.license)))
      return false
    const text = `${c.id} ${c.name} ${c.category} ${c.author?.name}`.toLowerCase()
    return words.every(w => text.includes(w))
  })
  return {
    total: matched.length,
    categories: Array.from(new Set(source.map(c => c.category).filter(Boolean))),
    collections: matched.slice(0, clampLimit(limit, 300)).map(summarizeCollection),
  }
}

export async function getCollection({ id }: { id: string }) {
  const info = findCollection(id)
  const meta = await getCollectionMeta(info.id)
  const count = (groups?: Record<string, string[]>) => groups
    ? Object.fromEntries(Object.entries(groups).map(([k, v]) => [k, v.length]))
    : undefined
  const links = resolveCollectionLinks(info)
  return {
    ...summarizeCollection(info),
    url: links.website,
    github: links.github,
    npm: `https://npmx.dev/package/@iconify-json/${info.id}`,
    licenseUrl: resolveLicenseUrl(info.license),
    page: `${location.origin}/collection/${info.id}`,
    categories: count(meta?.categories),
    variants: count(meta?.variants),
    sampleIcons: info.sampleIcons?.map(i => `${info.id}:${i}`),
  }
}

let allIconIds: Promise<string[]> | undefined
let allIconIdsWithDeprecated: Promise<string[]> | undefined

function findGroupIcons(groups: Record<string, string[]> | undefined, query: string): string[] {
  if (!groups)
    return []
  if (groups[query])
    return groups[query]
  const lower = query.toLowerCase()
  const entry = Object.entries(groups).find(([key]) => key.toLowerCase() === lower)
  return entry
    ? entry[1]
    : []
}

function unionGroupIcons(groups: Record<string, string[]> | undefined, queries: readonly string[]): string[] {
  return arrayUnion(queries.map(query => findGroupIcons(groups, query)))
}

async function getIconIds({
  collection,
  category,
  variant,
  license,
  includeDeprecated = false,
}: {
  collection?: string
  category?: string | string[]
  variant?: string | string[]
  license?: string | string[]
  includeDeprecated?: boolean
}) {
  const categories = parseQueryList(category)
  const variants = parseQueryList(variant)
  const licenses = parseQueryList(license)
  const matchesLicense = (c: CollectionInfo) => !licenses.length || licenses.includes(getCollectionLicenseId(c.license))

  if (collection === 'favorited') {
    const favIndex = new Map(favoritedCollectionIds.value.map((id, i) => [id, i]))
    const source = (includeDeprecated
      ? collections
      : collections.filter(c => !isDeprecatedCollection(c)))
      .filter(c => favIndex.has(c.id) && matchesLicense(c))
      .sort((a, b) => favIndex.get(b.id)! - favIndex.get(a.id)!)
    if (!source.length)
      return []
    const metas = (await Promise.all(
      source.map(c => getCollectionMeta(c.id).catch(() => null)),
    )).filter((meta): meta is CollectionMeta => Boolean(meta))
    if (categories.length || variants.length) {
      const categoryGroups = Object.fromEntries(
        metas
          .filter(c => c.icons.length > 0)
          .map(c => [
            c.name,
            c.icons.map(i => `${c.id}:${i}`),
          ]),
      )
      const categoryIds = categories.length
        ? unionGroupIcons(categoryGroups, categories)
        : undefined
      const variantIds = variants.length
        ? unionGroupIcons(getAllCollectionVariants(metas), variants)
        : undefined
      if (categoryIds && variantIds)
        return arrayIntersection(categoryIds, variantIds)
      return categoryIds || variantIds || []
    }
    return metas.flatMap(c => c.icons.map(i => `${c.id}:${i}`))
  }

  if (collection && collection !== 'all') {
    const info = findCollection(collection)
    if (!matchesLicense(info))
      return []
    const meta = await getCollectionMeta(info.id)
    let names = meta?.icons || []
    if (categories.length)
      names = arrayIntersection(names, unionGroupIcons(meta?.categories, categories))
    if (variants.length)
      names = arrayIntersection(names, unionGroupIcons(meta?.variants, variants))
    return names.map(i => `${info.id}:${i}`)
  }

  if (categories.length || variants.length || licenses.length) {
    const meta = await getFullMeta()
    const source = meta.filter(c => (includeDeprecated || !isDeprecatedCollection(c)) && matchesLicense(c))
    if (!categories.length && !variants.length)
      return source.flatMap(c => c.icons.map(i => `${c.id}:${i}`))
    const categoryIds = categories.length
      ? unionGroupIcons(getAllCollectionCategories(source), categories)
      : undefined
    const variantIds = variants.length
      ? unionGroupIcons(getAllCollectionVariants(source), variants)
      : undefined
    if (categoryIds && variantIds)
      return arrayIntersection(categoryIds, variantIds)
    return categoryIds || variantIds || []
  }

  if (includeDeprecated) {
    allIconIdsWithDeprecated ??= getFullMeta().then(meta => meta
      .flatMap(c => c.icons.map(i => `${c.id}:${i}`)))
    return allIconIdsWithDeprecated
  }
  allIconIds ??= getFullMeta().then(meta => meta
    .filter(c => !isDeprecatedCollection(c))
    .flatMap(c => c.icons.map(i => `${c.id}:${i}`)))
  return allIconIds
}

function matchWords(ids: string[], words: string[]) {
  return ids.filter((id) => {
    const name = id.slice(id.indexOf(':') + 1)
    return words.every(w => name.includes(w))
  })
}

function rank(ids: string[], words: string[]) {
  const typed = words.join('-')
  const score = (id: string) => {
    const name = id.slice(id.indexOf(':') + 1)
    if (name === typed)
      return 0
    if (name.startsWith(typed))
      return 1
    if (name.split('-').some(part => words.includes(part)))
      return 2
    return 3
  }
  return ids
    .map(id => [
      id,
      score(id),
    ] as const)
    .sort((a, b) => a[1] - b[1] || a[0].length - b[0].length)
    .map(([id]) => id)
}

export async function searchIcons({
  query,
  collection,
  category,
  variant,
  license,
  limit,
  includeDeprecated = false,
}: {
  query: string
  collection?: string
  category?: string | string[]
  variant?: string | string[]
  license?: string | string[]
  limit?: number
  includeDeprecated?: boolean
}) {
  const words = String(query || '').trim().toLowerCase().split(/[\s:]+/).filter(Boolean)
  if (!words.length)
    throw new Error('The query is empty.')
  const ids = await getIconIds({
    collection: collection || undefined,
    category: category || undefined,
    variant: variant || undefined,
    license,
    includeDeprecated,
  })
  const results = rank(matchWords(ids, words), words)

  // Add the matches of related words from the search model, after the direct matches
  const seen = new Set(results)
  const related: string[] = []
  try {
    const predictions = await predictWords(words.join(' '), new AbortController().signal)
    for (const p of predictions) {
      const replaced = words.map(w => w === p.from
        ? p.word
        : w)
      for (const id of rank(matchWords(ids, words.includes(p.from)
        ? replaced
        : [p.word]), replaced)) {
        if (!seen.has(id)) {
          seen.add(id)
          related.push(id)
        }
      }
    }
  }
  catch {
    // Predictions are optional
  }

  const max = clampLimit(limit)
  const icons = [
    ...results,
    ...related,
  ]
  return {
    total: icons.length,
    icons: icons.slice(0, max),
  }
}

export async function getIcon({ id, format = 'svg', color }: { id: string, format?: string, color?: string }) {
  const icon = parseIconId(id)
  if (!ICON_FORMATS.includes(format))
    throw new Error(`Unknown format "${format}". Use one of: ${ICON_FORMATS.join(', ')}.`)
  const collection = findCollection(icon.split(':')[0])
  // `loadIcon()` of Iconify rejects with the icon name, when the icon does not exist or the network fails
  const code = await getIconSnippet(collections, icon, format, true, color || 'currentColor')
    .catch(() => undefined)
  if (code === undefined)
    throw new Error(`Can not load icon "${icon}". Check the name with search_icons.`)
  const categories = await getIconCategories(icon)
  return {
    id: icon,
    format,
    code,
    collection: collection.name,
    categories: categories.length ? categories : undefined,
    license: collection.license?.title,
    licenseUrl: resolveLicenseUrl(collection.license),
    author: collection.author?.name,
  }
}

function toIdList(ids: unknown) {
  const list = Array.isArray(ids)
    ? ids
    : [ids]
  return list.map(i => parseIconId(String(i)))
}

export function createAgentTools(router: Router): AgentTool[] {
  const licenseFilterSchema = {
    anyOf: [
      { type: 'string' },
      {
        type: 'array',
        items: { type: 'string' },
      },
    ],
    description: 'Match any of these license IDs, as a comma-separated string or an array (e.g. "MIT,ISC"). Use licenseId from list_collections.',
  }
  return [
    {
      name: 'list_collections',
      title: 'List icon collections',
      description: 'List the icon collections (icon sets) of Icônes, like Material Design Icons (mdi) or Carbon (carbon). Excludes deprecated icon sets by default. Filter by words in the id, name, category or author.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words to match, for example "material" or "brand"' },
          category: { type: 'string', description: 'Exact category name, for example "Material" or "Logos"' },
          license: licenseFilterSchema,
          limit: { type: 'number', description: 'Maximum number of collections, 300 by default' },
          includeDeprecated: { type: 'boolean', description: 'Include deprecated icon sets (false by default)' },
        },
      },
      annotations: { readOnlyHint: true },
      execute: async input => listCollections(input),
    },
    {
      name: 'get_collection',
      title: 'Get collection details',
      description: 'Get the details of one icon collection: license, author, icon count, and the icon count of each category and variant.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Collection id (the icon prefix), for example "mdi"' },
        },
        required: ['id'],
      },
      annotations: { readOnlyHint: true },
      execute: async input => getCollection(input),
    },
    {
      name: 'search_icons',
      title: 'Search icons',
      description: 'Search icons by name across all collections, in favorited collections ("favorited"), or in one collection. Excludes deprecated icon sets by default when searching all or favorited collections. Returns icon ids in the "prefix:name" form, best matches first. Matches of related words (synonyms) come after the direct matches.',
      inputSchema: {
        type: 'object',
        properties: {
          query: { type: 'string', description: 'Words of the icon name, for example "arrow left" or "home"' },
          collection: { type: 'string', description: 'Collection id to search in, for example "mdi", or "favorited" for favorited collections. Omit (or pass "all") to search all collections.' },
          category: {
            anyOf: [
              { type: 'string' },
              {
                type: 'array',
                items: { type: 'string' },
              },
            ],
            description: 'Optional category filter (single name, comma-separated names, or array of names). In one collection, matches icon categories (e.g. "Navigation" or ["Navigation", "Arrows"]); in "favorited", matches favorited collection names (e.g. "Lucide"); across all collections, matches collection categories (e.g. "UI 24px", "Logos").',
          },
          variant: {
            anyOf: [
              { type: 'string' },
              {
                type: 'array',
                items: { type: 'string' },
              },
            ],
            description: `Optional variation filter (single name, comma-separated names, or array of names). In one collection, matches set variants (e.g. "Outline", "Duotone"); across all or favorited collections, any of: ${ALL_VARIANT_ORDER.join(', ')}.`,
          },
          license: licenseFilterSchema,
          limit: { type: 'number', description: `Maximum number of icons, 50 by default, ${MAX_LIMIT} at most` },
          includeDeprecated: { type: 'boolean', description: 'Include deprecated icon sets when searching all collections (false by default)' },
        },
        required: ['query'],
      },
      annotations: { readOnlyHint: true },
      execute: async input => searchIcons(input),
    },
    {
      name: 'get_icon',
      title: 'Get icon code',
      description: 'Get the code of an icon: SVG markup, a component for a framework, a CSS rule or a URL. Includes the license and the categories of the icon.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Icon id in the "prefix:name" form, for example "mdi:home"' },
          format: { type: 'string', enum: ICON_FORMATS, description: 'Output format, "svg" by default. "id" uses the selected visible icon name template, or the original Iconify ID when all templates are hidden.' },
          color: { type: 'string', description: 'CSS color to replace "currentColor", for example "#ff0000"' },
        },
        required: ['id'],
      },
      annotations: { readOnlyHint: true },
      execute: async input => getIcon(input),
    },
    {
      name: 'open_icon',
      title: 'Show icon',
      description: 'Open the page of an icon in Icônes, so the user can see it. Pass view="graph" to open the experimental interactive fisheye relation graph centered on the icon.',
      inputSchema: {
        type: 'object',
        properties: {
          id: { type: 'string', description: 'Icon id in the "prefix:name" form, for example "mdi:home"' },
          view: {
            type: 'string',
            enum: ['grid', 'list', 'graph'],
            description: 'Optional view mode. Pass "graph" for the experimental fisheye relation graph.',
          },
        },
        required: ['id'],
      },
      execute: async ({ id, view }) => {
        const icon = parseIconId(id)
        const prefix = icon.split(':')[0]
        const info = findCollection(prefix)
        const query: Record<string, string> = { icon }
        if (view === 'graph' && isGraphViewSupported({ collectionId: prefix, collectionCategory: info.category }))
          query.view = 'graph'
        await router.push({
          path: `/collection/${prefix}`,
          query,
        })
        return { opened: icon, url: location.href }
      },
    },
    {
      name: 'get_bag',
      title: 'Get bag',
      description: 'List the icons in the bag. The user collects icons in the bag to download them together as an icon font, an SVG sprite or a zip of components. `shareUrl` is a link that shows these icons to other people, so they can add them to their own bag.',
      inputSchema: { type: 'object', properties: {} },
      annotations: { readOnlyHint: true },
      execute: async () => ({
        icons: [...bags.value],
        shareUrl: bags.value.length
          ? getBagShareUrl(bags.value, location.origin)
          : undefined,
      }),
    },
    {
      name: 'add_to_bag',
      title: 'Add icons to bag',
      description: 'Add icons to the bag.',
      inputSchema: {
        type: 'object',
        properties: {
          ids: {
            type: 'array',
            items: { type: 'string' },
            description: 'Icon ids in the "prefix:name" form',
          },
        },
        required: ['ids'],
      },
      execute: async ({ ids }) => {
        toIdList(ids).forEach(addToBag)
        return {
          icons: [...bags.value],
        }
      },
    },
    {
      name: 'remove_from_bag',
      title: 'Remove icons from bag',
      description: 'Remove icons from the bag.',
      inputSchema: {
        type: 'object',
        properties: {
          ids: {
            type: 'array',
            items: { type: 'string' },
            description: 'Icon ids in the "prefix:name" form',
          },
        },
        required: ['ids'],
      },
      execute: async ({ ids }) => {
        toIdList(ids).forEach(removeFromBag)
        return {
          icons: [...bags.value],
        }
      },
    },
    ...(themeOrder.length > 1
      ? [
          {
            name: 'set_theme',
            title: 'Set theme',
            description: `Change the look of the whole app. Available themes: ${themeOrder.join(', ')}.`,
            inputSchema: {
              type: 'object',
              properties: {
                name: { type: 'string', enum: themeOrder, description: 'The name of the theme' },
              },
              required: ['name'],
            },
            execute: async ({ name }: Record<string, any>) => {
              if (!themeOrder.includes(name))
                throw new Error(`Unknown theme "${name}". Use one of: ${themeOrder.join(', ')}`)
              themeName.value = name
              return { theme: name, shareUrl: `${location.origin}/?theme=${name}` }
            },
          },
        ]
      : []),
    {
      name: 'match_icons_by_sketch',
      title: 'Match icons by sketch',
      description: 'Find visually similar icons from freehand polyline strokes, in one collection, across favorited collections ("favorited"), or across popular collections ("all").',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          strokes: {
            type: 'array',
            description: 'Array of strokes, each with points: [{ x, y }]',
            items: {
              type: 'object',
              properties: {
                points: {
                  type: 'array',
                  items: {
                    type: 'object',
                    properties: {
                      x: { type: 'number' },
                      y: { type: 'number' },
                    },
                    required: ['x', 'y'],
                  },
                },
              },
              required: ['points'],
            },
          },
          collection: {
            type: 'string',
            description: 'Collection id (e.g. "lucide", "mdi"), "favorited" for favorited sets, or "all" for popular sets. Defaults to "all".',
          },
          algorithm: {
            type: 'string',
            enum: [
              'hybrid',
              'hog',
              'distance-grid',
              'dhash',
            ],
            description: 'Visual matching algorithm. Defaults to "hybrid".',
          },
          mirror: {
            type: 'boolean',
            description: 'Also match horizontally mirrored shapes.',
          },
          rotate: {
            type: 'boolean',
            description: 'Also match 90° rotated shapes.',
          },
          limit: {
            type: 'number',
            description: 'Maximum number of matches (default 20, max 500).',
          },
        },
        required: ['strokes'],
      },
      execute: async ({ strokes, collection = 'all', algorithm = 'hybrid', mirror = false, rotate = false, limit }) => {
        const parsedStrokes = Array.isArray(strokes)
          ? strokes as Stroke[]
          : []
        if (!parsedStrokes.length)
          throw new Error('Provide at least one stroke with points.')
        const algo = ([
          'hybrid',
          'hog',
          'distance-grid',
          'dhash',
        ].includes(algorithm)
          ? algorithm
          : 'hybrid') as SketchAlgorithm
        const maxResults = clampLimit(limit, 20)
        const target = String(collection || 'all')
        const encoded = encodeSketchStrokes(normalizeStrokesToUnit(parsedStrokes))
        const shareUrl = encoded
          ? `${location.origin}/collection/${target}?draw=${encoded}`
          : undefined

        if (target === 'all') {
          const index = await loadAllSketchIndex(algo, {
            onUpdate: () => {},
          })
          const matches = index
            ? match(index, parsedStrokes, {
                limit: maxResults,
                mirror: Boolean(mirror),
                rotate: Boolean(rotate),
              })
            : []
          return {
            collection: 'all',
            algorithm: algo,
            matches,
            shareUrl,
          }
        }

        if (target === 'favorited') {
          const index = await loadFavoriteSketchIndex(favoritedCollectionIds.value, algo, {
            onUpdate: () => {},
          })
          const matches = index
            ? match(index, parsedStrokes, {
                limit: maxResults,
                mirror: Boolean(mirror),
                rotate: Boolean(rotate),
              })
            : []
          return {
            collection: 'favorited',
            algorithm: algo,
            matches,
            shareUrl,
          }
        }

        findCollection(target)
        const index = await getCollectionSketchIndex(target, algo, false)
        const matches = match(index, parsedStrokes, {
          limit: maxResults,
          mirror: Boolean(mirror),
          rotate: Boolean(rotate),
        })
          .map(m => ({ id: `${target}:${m.id}`, score: m.score }))
        return {
          collection: target,
          algorithm: algo,
          matches,
          shareUrl,
        }
      },
    },
    {
      name: 'find_similar_icons',
      title: 'Find similar icons',
      description: 'Find related and similar icons to a given "prefix:name" icon by visual shape, name, and meaning, within the same collection, favorited collections, or all popular collections.',
      annotations: { readOnlyHint: true },
      inputSchema: {
        type: 'object',
        properties: {
          id: {
            type: 'string',
            description: 'Source icon id in the "prefix:name" form, for example "lucide:home".',
          },
          scope: {
            type: 'string',
            enum: ['collection', 'favorites', 'all'],
            description: 'Where to search for similar icons. Defaults to "collection".',
          },
          algorithm: {
            type: 'string',
            enum: [
              'hybrid',
              'hog',
              'distance-grid',
              'dhash',
            ],
            description: 'Visual matching algorithm. Defaults to "hybrid".',
          },
          limit: {
            type: 'number',
            description: 'Maximum number of similar icons to return (default 24, max 500).',
          },
        },
        required: ['id'],
      },
      execute: async ({ id, scope = 'collection', algorithm = 'hybrid', limit }) => {
        const iconId = parseIconId(id)
        const resolvedScope: SimilarScope = (scope === 'all' || scope === 'favorites')
          ? scope
          : 'collection'
        const algo = ([
          'hybrid',
          'hog',
          'distance-grid',
          'dhash',
        ].includes(algorithm)
          ? algorithm
          : 'hybrid') as SketchAlgorithm
        const maxResults = clampLimit(limit, 24)
        const matches = await findSimilarIcons(iconId, resolvedScope, algo, { limit: maxResults })
        return {
          id: iconId,
          scope: resolvedScope,
          algorithm: algo,
          matches,
        }
      },
    },
  ]
}

/**
 * Register the agent tools, when the browser supports WebMCP.
 */
export function registerAgentTools(router: Router) {
  const context: ModelContext | undefined = (document as any).modelContext ?? (navigator as any).modelContext
  if (!context?.registerTool)
    return
  for (const tool of createAgentTools(router)) {
    Promise.resolve()
      .then(() => context.registerTool({
        ...tool,
        // WebMCP turns a rejection into an `OperationError` without the message,
        // so return the error as a result, for the agent to fix the input
        execute: input => tool.execute(input ?? {})
          .catch((error: unknown) => ({
            error: error instanceof Error
              ? error.message
              : String(error),
          })),
      }))
      .catch(error => console.warn(`[icones] Can not register the WebMCP tool "${tool.name}"`, error))
  }
}
