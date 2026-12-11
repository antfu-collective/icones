import type { SketchIndex } from 'sketch-svg-match'
import type { AliasIndex, RelatedIconDetail, RelationKind, RelationMode } from './related-icons'
import {
  findRelatedIconsDetailed,
  matchRelatedByNameDetailed,
  parseIconName,
} from './related-icons'

export type { RelationKind, RelationMode }

export interface IconGraphNode {
  id: string
  depth: number
  parentId: string | null
  score: number
  semanticScore: number
  visualScore: number
  kind: RelationKind | 'root'
  /** True when this icon matches the active search or sketch query. */
  isSearchMatch: boolean
  isSearchHint: boolean
  worldX: number
  worldY: number
  angle: number
}

export interface IconGraphEdge {
  id: string
  source: string
  target: string
  depth: number
  score: number
  semanticScore: number
  visualScore: number
  kind: RelationKind
  isCrossLink: boolean
}

export interface IconGraphData {
  rootId: string
  rootIds: string[]
  nodes: IconGraphNode[]
  edges: IconGraphEdge[]
  maxDepth: number
  worldRadius: number
  /** True when showing a multi-cluster collection overview with no icon selected. */
  isOverview?: boolean
}

export interface BuildIconGraphOptions {
  rootId: string
  /** Optional list of multiple confident center icon IDs (e.g. for search or sketch results). */
  rootIds?: readonly string[]
  /** When true and multiple roots are provided, arrange roots in an open symmetrical ring (no single selected icon at origin). */
  overview?: boolean
  pool: readonly string[]
  /** True when `pool` is filtered by search, category, variant, or sketch matches. */
  isFiltered?: boolean
  sketchIndex?: SketchIndex | null
  categories?: Record<string, string[]>
  searchHints?: readonly string[]
  /**
   * Ordered list of icons matching the active search or sketch query.
   * When provided alongside a broader `pool` (and `searchOnly` is false), search matches
   * are prioritized ahead of non-matching related icons from `pool`.
   */
  searchMatches?: readonly string[]
  /** When true and `searchMatches` is provided, restrict the graph strictly to `searchMatches`. */
  searchOnly?: boolean
  relationMode?: RelationMode
  maxDepth?: number
  maxNodes?: number
  aliasIndex?: AliasIndex | null
  /** Optional wall-clock budget (ms) for neighbor discovery to prevent main-thread freezes on huge sets. */
  timeBudgetMs?: number
}

export interface ExpandIconGraphOptions {
  graph: IconGraphData
  frontierIds: readonly string[]
  expandedIds: Set<string>
  pool: readonly string[]
  sketchIndex?: SketchIndex | null
  categories?: Record<string, string[]>
  searchMatches?: readonly string[]
  searchOnly?: boolean
  relationMode?: RelationMode
  aliasIndex?: AliasIndex | null
  branchCap?: number
  maxTotalNodes?: number
  /** Optional wall-clock budget (ms) for frontier expansion. */
  timeBudgetMs?: number
}

export interface ExpandIconGraphResult {
  graph: IconGraphData
  addedNodes: IconGraphNode[]
  addedEdges: IconGraphEdge[]
}

export interface PruneGraphOptions {
  graph: IconGraphData
  cameraX: number
  cameraY: number
  /** World-space distance from the camera beyond which offscreen nodes are offloaded. */
  offloadRadius: number
  /** Keep at least this many nodes before pruning distant offscreen nodes. Defaults to `180`. */
  softMaxNodes?: number
  /** Frontier expansion tracker; pruned nodes and their remaining neighbors are unmarked so dragging back reloads them. */
  expandedIds: Set<string>
}

export interface PruneGraphResult {
  graph: IconGraphData
  removedCount: number
}

export interface GraphCamera {
  x: number
  y: number
  zoom: number
}

export interface GraphViewport {
  width: number
  height: number
}

export interface ProjectedPoint {
  x: number
  y: number
  scale: number
  /** Subtle 3D spherical tilt around X axis (degrees). */
  tiltX: number
  /** Subtle 3D spherical tilt around Y axis (degrees). */
  tiltY: number
  /** Normalized radial distance from viewport center (`0` at center, `~1` near lens rim). */
  radialDist: number
  opacity: number
  visible: boolean
}

export interface ScreenNodeBox {
  id: string
  x: number
  y: number
  halfW: number
  halfH: number
  pinned?: boolean
}

export interface EdgeEndpointOffset {
  startDx: number
  startDy: number
  endDx: number
  endDy: number
}

export interface ProjectedEdgeGeometry {
  path: string
  tipX: number
  tipY: number
  tipAngle: number
  opacity: number
  visible: boolean
}

const DEFAULT_HUB_CANDIDATES = [
  'home',
  'house',
  'search',
  'star',
  'heart',
  'user',
  'arrow-right',
  'settings',
  'bell',
  'folder',
  'mail',
  'check',
  'compass',
  'sun',
  'cloud',
]

const RING_RADII = [0, 146, 282, 418, 554, 690]
const LEVEL_BRANCH_CAPS = [14, 5, 3, 2, 2]
const LEVEL_TOTAL_CAPS = [1, 14, 56, 118, 175, 230]
const NEIGHBOR_CACHE_LIMIT = 2400
const VISUAL_CACHE_LIMIT = 1200
const BUILT_GRAPH_CACHE_LIMIT = 64
const DEFAULT_BUILD_TIME_BUDGET_MS = 45
const DEFAULT_EXPAND_TIME_BUDGET_MS = 16

function nowMs(): number {
  return typeof performance !== 'undefined'
    ? performance.now()
    : Date.now()
}

// WeakMap caches so repeated navigations, expansions, and searches avoid re-indexing
const categoryLookupCache = new WeakMap<Record<string, string[]>, Map<string, string[]>>()
const neighborCache = new WeakMap<object, Map<string, RelatedIconDetail[]>>()
const visualNeighborCache = new WeakMap<SketchIndex, Map<string, RelatedIconDetail[]>>()
const builtGraphCache = new WeakMap<object, Map<string, IconGraphData>>()
const poolSliceCache = new WeakMap<readonly string[], readonly string[]>()

// Flat typed-array spatial hash grid (O(N), zero JS allocations, zero Map hashing)
const HASH_TABLE_SIZE = 1024
const HASH_TABLE_MASK = HASH_TABLE_SIZE - 1
const cellHead = new Int32Array(HASH_TABLE_SIZE)
let nodeNext = new Int32Array(512)

function ensureGridCapacity(count: number) {
  if (nodeNext.length < count)
    nodeNext = new Int32Array(Math.max(count, nodeNext.length * 2))
}

function hashCell(cx: number, cy: number): number {
  return ((Math.imul(cx, 73856093) ^ Math.imul(cy, 19349663)) & HASH_TABLE_MASK)
}

function getBuiltGraphCacheMap(owner: object): Map<string, IconGraphData> {
  let map = builtGraphCache.get(owner)
  if (!map) {
    map = new Map()
    builtGraphCache.set(owner, map)
  }
  else if (map.size > BUILT_GRAPH_CACHE_LIMIT) {
    map.clear()
  }
  return map
}

function getPoolSlice(pool: readonly string[]): readonly string[] {
  if (pool.length <= 4000)
    return pool
  let sliced = poolSliceCache.get(pool)
  if (!sliced) {
    sliced = pool.slice(0, 4000)
    poolSliceCache.set(pool, sliced)
  }
  return sliced
}

function getNeighborCacheMap(owner: object): Map<string, RelatedIconDetail[]> {
  let map = neighborCache.get(owner)
  if (!map) {
    map = new Map()
    neighborCache.set(owner, map)
  }
  else if (map.size > NEIGHBOR_CACHE_LIMIT) {
    map.clear()
  }
  return map
}

function getVisualCacheMap(index: SketchIndex): Map<string, RelatedIconDetail[]> {
  let map = visualNeighborCache.get(index)
  if (!map) {
    map = new Map()
    visualNeighborCache.set(index, map)
  }
  else if (map.size > VISUAL_CACHE_LIMIT) {
    map.clear()
  }
  return map
}

function queryVisualNeighborsCached(
  index: SketchIndex,
  sourceId: string,
  minVisualScore: number,
  limit: number,
  filterIds: ReadonlySet<string> | undefined,
  aliasIndex: AliasIndex | null | undefined,
  visualBudget: { remaining: number },
  deadline: number,
): RelatedIconDetail[] {
  const cache = getVisualCacheMap(index)
  const key = `${aliasIndex ? 1 : 0}:${sourceId}`
  let full = cache.get(key)

  if (!full) {
    if (visualBudget.remaining <= 0 || nowMs() > deadline)
      return []
    visualBudget.remaining--
    full = findRelatedIconsDetailed(index, sourceId, {
      limit: 48,
      minVisualScore: 0.44,
      aliasIndex,
      relationMode: 'visual',
      skipVisualRescore: true,
    })
    cache.set(key, full)
  }

  const out: RelatedIconDetail[] = []
  for (let i = 0; i < full.length && out.length < limit; i++) {
    const item = full[i]
    if (item.visualScore < minVisualScore)
      continue
    if (filterIds && !filterIds.has(item.id))
      continue
    out.push(item)
  }

  // If filtering reduced cached hits to nothing and we still have budget, run a targeted filtered query
  if (filterIds && out.length === 0 && visualBudget.remaining > 0 && nowMs() <= deadline) {
    visualBudget.remaining--
    return findRelatedIconsDetailed(index, sourceId, {
      limit,
      minVisualScore,
      filterIds,
      aliasIndex,
      relationMode: 'visual',
      skipVisualRescore: true,
    })
  }

  return out
}

function stripPrefix(id: string): string {
  const colon = id.indexOf(':')
  return colon >= 0
    ? id.slice(colon + 1)
    : id
}

/**
 * Whether the experimental fisheye relation graph view is enabled for the given page/collection.
 * Disabled on the home index, `/collection/all`, and flag collections (`category === 'Flags'`).
 */
export function isGraphViewSupported(options: {
  isHome?: boolean
  collectionId?: string | null
  collectionCategory?: string | null
}): boolean {
  if (options.isHome)
    return false
  if (!options.collectionId || options.collectionId === 'all')
    return false
  if (options.collectionCategory?.toLowerCase() === 'flags')
    return false
  return true
}

/**
 * Pick an informative default focal icon when none is explicitly selected.
 */
export function pickDefaultGraphRoot(
  pool: readonly string[],
  options: {
    focus?: string | null
    current?: string | null
    search?: string
  } = {},
): string | null {
  if (!pool.length)
    return null

  const poolSet = new Set(pool)
  if (options.focus && poolSet.has(options.focus))
    return options.focus
  if (options.current && poolSet.has(options.current))
    return options.current
  if (options.search?.trim())
    return pool[0]

  // Prefer a recognizable, well-connected hub icon when browsing an unfiltered set
  for (const candidate of DEFAULT_HUB_CANDIDATES) {
    if (poolSet.has(candidate))
      return candidate
  }
  for (let i = 0; i < Math.min(pool.length, 400); i++) {
    const bare = stripPrefix(pool[i])
    if (DEFAULT_HUB_CANDIDATES.includes(bare))
      return pool[i]
  }
  return pool[0]
}

const HUB_CONCEPT_ALIASES: Record<string, string> = {
  house: 'home',
  cog: 'setting',
  gear: 'setting',
  envelope: 'mail',
  magnifying: 'search',
  person: 'user',
  account: 'user',
}

function hubConceptKey(id: string): string {
  const stem = parseIconName(id).coreStems[0] ?? stripPrefix(id).toLowerCase()
  return HUB_CONCEPT_ALIASES[stem] ?? stem
}

/**
 * Pick a diverse set of representative landmark icons across a collection for the
 * unselected overview constellation (spanning categories or distinct concepts).
 */
export function pickCollectionHubs(
  pool: readonly string[],
  options: {
    categories?: Record<string, string[]>
    maxHubs?: number
  } = {},
): string[] {
  if (!pool.length)
    return []

  const maxHubs = Math.max(1, Math.min(7, options.maxHubs ?? 6))
  if (pool.length <= maxHubs)
    return pool.slice()

  const poolSet = new Set(pool)
  const picked: string[] = []
  const pickedSet = new Set<string>()
  const usedConcepts = new Set<string>()

  const tryAdd = (id: string, enforceDistinctConcept = true): boolean => {
    if (!id || pickedSet.has(id) || !poolSet.has(id))
      return false
    const concept = hubConceptKey(id)
    if (enforceDistinctConcept && usedConcepts.has(concept))
      return false
    picked.push(id)
    pickedSet.add(id)
    usedConcepts.add(concept)
    return true
  }

  // 1. Prefer one recognizable landmark icon from each of the largest categories
  const categories = options.categories
  if (categories) {
    const entries = Object.entries(categories)
      .filter(([, members]) => members.length >= 4)
      .sort((a, b) => b[1].length - a[1].length)

    if (entries.length >= 2) {
      const hubSet = new Set(DEFAULT_HUB_CANDIDATES)
      for (let i = 0; i < entries.length && picked.length < maxHubs; i++) {
        const members = entries[i][1]
        let chosen: string | null = null
        let bestScore = Number.POSITIVE_INFINITY
        const scanLimit = Math.min(members.length, 60)

        for (let j = 0; j < scanLimit; j++) {
          const candidate = members[j]
          if (!poolSet.has(candidate) || pickedSet.has(candidate))
            continue
          const concept = hubConceptKey(candidate)
          if (usedConcepts.has(concept))
            continue
          const bare = stripPrefix(candidate)
          if (hubSet.has(bare)) {
            chosen = candidate
            break
          }
          // Prefer clean, short, single-concept icon names as category landmarks
          const segments = bare.split('-').length
          const score = segments * 10 + bare.length
          if (score < bestScore) {
            bestScore = score
            chosen = candidate
          }
        }
        if (chosen)
          tryAdd(chosen, true)
      }
    }
  }

  // 2. Fill remaining slots with diverse recognizable hub candidates
  if (picked.length < maxHubs) {
    for (const candidate of DEFAULT_HUB_CANDIDATES) {
      if (picked.length >= maxHubs)
        break
      tryAdd(candidate, true)
    }
  }

  if (picked.length < maxHubs) {
    const hubSet = new Set(DEFAULT_HUB_CANDIDATES)
    const scanLimit = Math.min(pool.length, 600)
    for (let i = 0; i < scanLimit && picked.length < maxHubs; i++) {
      const bare = stripPrefix(pool[i])
      if (hubSet.has(bare))
        tryAdd(pool[i], true)
    }
  }

  // 3. Evenly sample across the pool (distinct concepts first, then any remaining)
  if (picked.length < maxHubs) {
    const step = Math.max(1, Math.floor(pool.length / (maxHubs * 3)))
    for (let i = 0; i < pool.length && picked.length < maxHubs; i += step)
      tryAdd(pool[i], true)
  }
  if (picked.length < maxHubs) {
    const step = Math.max(1, Math.floor(pool.length / maxHubs))
    for (let i = 0; i < pool.length && picked.length < maxHubs; i += step)
      tryAdd(pool[i], false)
  }

  return picked
}

/**
 * Select the most confident center icon(s) for the current browsing, search, or drawing state.
 * Picks score-ranked top matches (not capped at 5 icons) for active text search or sketch drawing,
 * diverse landmark hubs for an unselected collection overview (`overview: true`),
 * and a single focal icon for direct selection.
 */
export function pickCenterMatches(
  pool: readonly string[],
  options: {
    focus?: string | null
    current?: string | null
    search?: string
    isSketch?: boolean
    searchDriven?: boolean
    maxCenters?: number
    /** Optional per-icon match scores in [0, 1] used to pick all top-tier matches cleanly. */
    scores?: ReadonlyMap<string, number>
    /** When true and nothing is selected or searched, return diverse landmark hubs for an overview constellation. */
    overview?: boolean
    categories?: Record<string, string[]>
    /** Broader pool (e.g. full collection) allowed for explicit focus/current when showing related icons with search. */
    fallbackPool?: readonly string[]
  } = {},
): string[] {
  if (!pool.length)
    return []

  const maxOverviewHubs = Math.max(1, Math.min(7, options.maxCenters ?? 6))
  const maxSearchCenters = Math.max(1, options.maxCenters ?? 36)
  const hasQuery = Boolean(options.search?.trim() || options.isSketch)
  const inAllowedPool = (id: string) => pool.includes(id) || Boolean(options.fallbackPool?.includes(id))

  // Explicit user click/focus always centers on that single icon
  if (options.focus && inAllowedPool(options.focus))
    return [options.focus]

  // Active search or sketch drawing: place all top-tier confident matches in the center cluster
  if (hasQuery && (options.searchDriven || !options.current || !inAllowedPool(options.current))) {
    const scoreMap = options.scores
    if (scoreMap && scoreMap.size > 0) {
      const scored: { id: string, score: number }[] = []
      for (let i = 0; i < pool.length; i++) {
        const id = pool[i]
        const s = scoreMap.get(id)
        if (s !== undefined)
          scored.push({ id, score: s })
      }
      if (scored.length > 0) {
        const topScore = scored[0].score
        // When `>90%` matches exist, include all of them up to `maxSearchCenters`
        if (topScore >= 0.9) {
          const centers: string[] = []
          for (let i = 0; i < scored.length && centers.length < maxSearchCenters; i++) {
            if (scored[i].score >= 0.9)
              centers.push(scored[i].id)
            else
              break
          }
          if (centers.length > 0)
            return centers
        }

        // Otherwise pick the highest populated score tier; if sparse (<6), also pull close next-tier matches
        const tierMin = topScore >= 0.75
          ? 0.75
          : (topScore >= 0.5
              ? 0.5
              : 0.3)
        const centers: string[] = []
        for (let i = 0; i < scored.length && centers.length < maxSearchCenters; i++) {
          if (scored[i].score >= tierMin)
            centers.push(scored[i].id)
          else
            break
        }
        if (centers.length < 6 && centers.length < scored.length) {
          const softFloor = Math.max(0.3, topScore - 0.18)
          const softCap = Math.min(maxSearchCenters, 16)
          for (let i = centers.length; i < scored.length && centers.length < softCap; i++) {
            if (scored[i].score >= softFloor)
              centers.push(scored[i].id)
            else
              break
          }
        }
        if (centers.length > 0)
          return centers
      }
    }

    if (options.isSketch)
      return pool.slice(0, Math.min(maxSearchCenters, pool.length))

    const queryWords = (options.search ?? '')
      .trim()
      .toLowerCase()
      .split(/[\s\-_]+/)
      .filter(w => w.length > 0 && !/^['^$!|]/.test(w))

    const centers: string[] = [pool[0]]
    const limit = Math.min(maxSearchCenters, pool.length)
    for (let i = 1; i < limit; i++) {
      const candidate = pool[i]
      const bare = stripPrefix(candidate).toLowerCase()
      if (!queryWords.length || queryWords.some(w => bare.includes(w)))
        centers.push(candidate)
    }
    return centers
  }

  if (options.current && inAllowedPool(options.current))
    return [options.current]

  if (options.overview) {
    return pickCollectionHubs(pool, {
      categories: options.categories,
      maxHubs: maxOverviewHubs,
    })
  }

  const single = pickDefaultGraphRoot(pool, {
    focus: options.focus,
    current: options.current,
    search: options.search,
  })
  return single
    ? [single]
    : []
}

function getCategoryLookup(categories?: Record<string, string[]>): Map<string, string[]> | null {
  if (!categories)
    return null
  const cached = categoryLookupCache.get(categories)
  if (cached) {
    return cached.size > 0
      ? cached
      : null
  }
  const map = new Map<string, string[]>()
  for (const [cat, list] of Object.entries(categories)) {
    for (let i = 0; i < list.length; i++) {
      const id = list[i]
      let cats = map.get(id)
      if (!cats) {
        cats = []
        map.set(id, cats)
      }
      cats.push(cat)
    }
  }
  categoryLookupCache.set(categories, map)
  return map.size > 0
    ? map
    : null
}

function getCategorySiblings(
  iconId: string,
  categories: Record<string, string[]>,
  iconToCats: Map<string, string[]>,
  filterIds: ReadonlySet<string> | undefined,
  excludeIds: ReadonlySet<string>,
  limit: number,
): RelatedIconDetail[] {
  const cats = iconToCats.get(iconId)
  if (!cats?.length)
    return []
  const out: RelatedIconDetail[] = []
  const seen = new Set<string>()
  for (const cat of cats) {
    const members = categories[cat]
    if (!members)
      continue
    const idx = members.indexOf(iconId)
    const start = idx >= 0
      ? Math.max(0, idx - limit)
      : 0
    for (let step = 1; step < members.length && out.length < limit; step++) {
      const candidates = idx >= 0
        ? [members[idx + step], members[idx - step]]
        : [members[start + step - 1]]
      for (const candidate of candidates) {
        if (!candidate || candidate === iconId || seen.has(candidate) || excludeIds.has(candidate))
          continue
        if (filterIds && !filterIds.has(candidate))
          continue
        seen.add(candidate)
        out.push({
          id: candidate,
          score: 0.36,
          semanticScore: 0.36,
          visualScore: 0,
          kind: 'semantic',
        })
        if (out.length >= limit)
          break
      }
    }
  }
  return out
}

function edgeKey(a: string, b: string): string {
  return a < b
    ? `${a}\0${b}`
    : `${b}\0${a}`
}

interface NeighborQueryContext {
  pool: readonly string[]
  namePool: readonly string[]
  effectiveSketch: SketchIndex | null
  sketchFilterIds: ReadonlySet<string> | undefined
  categories: Record<string, string[]> | undefined
  iconToCats: Map<string, string[]> | null
  relationMode: RelationMode
  aliasIndex: AliasIndex | null | undefined
  cacheMap: Map<string, RelatedIconDetail[]> | null
  hasAliases: boolean
  visualBudget: { remaining: number }
  deadline: number
}

function queryNodeNeighbors(
  ctx: NeighborQueryContext,
  sourceId: string,
  limit: number,
  depth: number,
): RelatedIconDetail[] {
  const {
    effectiveSketch,
    sketchFilterIds,
    namePool,
    relationMode,
    aliasIndex,
    cacheMap,
    hasAliases,
    visualBudget,
    deadline,
  } = ctx

  const wantsVisual = Boolean(effectiveSketch && relationMode !== 'semantic')
  const cacheKey = cacheMap
    ? `${relationMode}:${depth === 0
      ? '0'
      : '1'}:${hasAliases ? 1 : 0}:${sourceId}`
    : ''
  if (cacheMap) {
    const cached = cacheMap.get(cacheKey)
    if (cached)
      return cached
  }

  const fetchLimit = depth >= 2
    ? Math.max(limit * 2, 10)
    : Math.max(limit * 3, 18)

  let results: RelatedIconDetail[]

  if (relationMode === 'visual' && effectiveSketch) {
    results = queryVisualNeighborsCached(
      effectiveSketch,
      sourceId,
      0.44,
      fetchLimit,
      sketchFilterIds,
      aliasIndex,
      visualBudget,
      deadline,
    )
  }
  else if (depth === 0 && effectiveSketch && relationMode === 'all') {
    // Center node(s): fast semantic lookup + cached visual neighbors (avoids redundant full-index scans)
    const semanticMatches = findRelatedIconsDetailed(effectiveSketch, sourceId, {
      limit: fetchLimit,
      minNameScore: 0.42,
      filterIds: sketchFilterIds,
      aliasIndex,
      relationMode: 'semantic',
    })
    const visualMatches = queryVisualNeighborsCached(
      effectiveSketch,
      sourceId,
      0.50,
      fetchLimit,
      sketchFilterIds,
      aliasIndex,
      visualBudget,
      deadline,
    )
    if (visualMatches.length > 0) {
      const byId = new Map<string, RelatedIconDetail>()
      for (let i = 0; i < semanticMatches.length; i++)
        byId.set(semanticMatches[i].id, semanticMatches[i])
      for (let i = 0; i < visualMatches.length; i++) {
        const v = visualMatches[i]
        const existing = byId.get(v.id)
        if (existing) {
          const score = 0.68 * existing.semanticScore + 0.32 * v.visualScore
          byId.set(v.id, {
            id: v.id,
            score,
            semanticScore: existing.semanticScore,
            visualScore: v.visualScore,
            kind: existing.semanticScore >= 0.45 && v.visualScore >= 0.56
              ? 'both'
              : 'semantic',
          })
        }
        else {
          byId.set(v.id, {
            ...v,
            score: 0.58 * v.visualScore,
          })
        }
      }
      results = Array.from(byId.values())
        .sort((a, b) => b.score - a.score)
        .slice(0, fetchLimit)
    }
    else {
      results = semanticMatches
    }
  }
  else {
    // Fast semantic-first path via cached inverted NameIndex (sub-0.1ms per node)
    results = effectiveSketch
      ? findRelatedIconsDetailed(effectiveSketch, sourceId, {
          limit: fetchLimit,
          minNameScore: depth === 0
            ? 0.40
            : 0.48,
          filterIds: sketchFilterIds,
          aliasIndex,
          relationMode: 'semantic',
        })
      : matchRelatedByNameDetailed(namePool, sourceId, {
          limit: fetchLimit,
          minNameScore: depth === 0
            ? 0.40
            : 0.48,
          filterIds: sketchFilterIds,
          aliasIndex,
        })

    // Only pay for a visual SketchIndex scan on deeper nodes when semantic results are sparse
    if (wantsVisual && effectiveSketch && results.length < Math.min(limit, 3) && visualBudget.remaining > 0 && nowMs() <= deadline) {
      const visualMatches = queryVisualNeighborsCached(
        effectiveSketch,
        sourceId,
        0.56,
        Math.max(limit * 2, 10),
        sketchFilterIds,
        aliasIndex,
        visualBudget,
        deadline,
      )
      if (visualMatches.length > 0) {
        const seen = new Set(results.map(r => r.id))
        for (const v of visualMatches) {
          if (!seen.has(v.id)) {
            seen.add(v.id)
            results.push(v)
          }
        }
      }
    }
  }

  // Category fallback when a node still has sparse neighbors (semantic/all modes only)
  if (relationMode !== 'visual' && depth <= 1 && results.length < Math.min(4, limit) && ctx.categories && ctx.iconToCats) {
    const exclude = new Set<string>([
      sourceId,
      ...results.map(r => r.id),
    ])
    const siblings = getCategorySiblings(
      sourceId,
      ctx.categories,
      ctx.iconToCats,
      sketchFilterIds,
      exclude,
      limit - results.length,
    )
    if (siblings.length > 0) {
      results = [
        ...results,
        ...siblings,
      ]
    }
  }

  if (cacheMap && cacheKey)
    cacheMap.set(cacheKey, results)
  return results
}

function buildSearchMatchRank(
  searchMatches: readonly string[] | undefined,
  filterIds: ReadonlySet<string> | undefined,
): Map<string, number> {
  const rank = new Map<string, number>()
  if (!searchMatches?.length)
    return rank
  for (let i = 0; i < searchMatches.length; i++) {
    const id = searchMatches[i]
    if (!rank.has(id) && (!filterIds || filterIds.has(id)))
      rank.set(id, rank.size)
  }
  return rank
}

function mergeNeighborLists(
  primary: readonly RelatedIconDetail[],
  extra: readonly RelatedIconDetail[],
): RelatedIconDetail[] {
  if (!extra.length)
    return primary.slice()
  if (!primary.length)
    return extra.slice()
  const byId = new Map<string, RelatedIconDetail>()
  for (let i = 0; i < primary.length; i++)
    byId.set(primary[i].id, primary[i])
  for (let i = 0; i < extra.length; i++) {
    const item = extra[i]
    const existing = byId.get(item.id)
    if (!existing || item.score > existing.score)
      byId.set(item.id, item)
  }
  return Array.from(byId.values())
}

/**
 * Prioritize icons matching the active search ahead of non-matching related icons,
 * while keeping related icons available in remaining slots and outer rings.
 */
function prioritizeSearchNeighbors(
  neighbors: readonly RelatedIconDetail[],
  searchMatchRank: ReadonlyMap<string, number>,
): RelatedIconDetail[] {
  if (!searchMatchRank.size || neighbors.length <= 1)
    return neighbors.slice()
  return neighbors.slice().sort((a, b) => {
    const rankA = searchMatchRank.get(a.id)
    const rankB = searchMatchRank.get(b.id)
    const matchA = rankA !== undefined
    const matchB = rankB !== undefined
    if (matchA !== matchB) {
      return matchA
        ? -1
        : 1
    }
    if (matchA && matchB) {
      const prioA = a.score + Math.max(0, 0.25 - rankA * 0.005)
      const prioB = b.score + Math.max(0, 0.25 - rankB * 0.005)
      return prioB - prioA
    }
    return b.score - a.score
  })
}

/**
 * Build a multi-level semantic & visual icon relation network centered on one or more
 * root icons (`rootId` / `rootIds`) and compute a deterministic, collision-free radial layout.
 */
export function buildIconRelationGraph(options: BuildIconGraphOptions): IconGraphData {
  const {
    rootId,
    pool,
    sketchIndex = null,
    categories,
    searchHints,
    searchMatches,
    relationMode = 'all',
    aliasIndex,
  } = options
  const maxDepth = Math.max(1, Math.min(5, options.maxDepth ?? 4))

  const searchOnly = Boolean(options.searchOnly && searchMatches !== undefined)
  const effectivePool = searchOnly
    ? searchMatches!
    : pool

  const requestedRoots = options.rootIds?.length
    ? Array.from(new Set(options.rootIds.filter(Boolean)))
    : (rootId
        ? [rootId]
        : [])
  const effectivePoolSet = searchOnly
    ? new Set(effectivePool)
    : null
  let rawRoots = effectivePoolSet
    ? requestedRoots.filter(id => effectivePoolSet.has(id))
    : requestedRoots
  if (searchOnly && !rawRoots.length && effectivePool.length > 0)
    rawRoots = [effectivePool[0]]
  const primaryRoot = rawRoots[0] ?? ''
  const baseMaxNodes = options.maxNodes ?? LEVEL_TOTAL_CAPS[maxDepth] ?? 175
  const maxNodes = Math.max(8, Math.min(320, Math.max(baseMaxNodes, rawRoots.length + 24)))

  if (!primaryRoot || !effectivePool.length) {
    return {
      rootId: primaryRoot,
      rootIds: [],
      nodes: [],
      edges: [],
      maxDepth,
      worldRadius: RING_RADII[maxDepth] ?? 554,
    }
  }

  const effectiveSketch = sketchIndex && sketchIndex.ids.length > 0
    ? sketchIndex
    : null
  const needsFilter = searchOnly
    ? true
    : (options.isFiltered ?? Boolean(effectiveSketch && effectivePool.length < effectiveSketch.ids.length * 0.96))
  const filterIds = needsFilter
    ? (effectivePoolSet ?? new Set(effectivePool))
    : undefined
  if (filterIds) {
    for (const r of rawRoots)
      filterIds.add(r)
  }

  const searchMatchRank = buildSearchMatchRank(searchMatches, filterIds)
  const hasSearchPriority = !searchOnly && searchMatchRank.size > 0

  const namePool = getPoolSlice(effectivePool)
  const iconToCats = getCategoryLookup(categories)
  const cacheOwner = effectiveSketch ?? namePool
  const canCache = !needsFilter && !searchHints?.length && !searchMatches?.length && !searchOnly
  const graphCacheMap = canCache
    ? getBuiltGraphCacheMap(cacheOwner)
    : null
  const isOverview = Boolean(options.overview && rawRoots.length > 1)
  const graphCacheKey = graphCacheMap
    ? `${relationMode}:${maxDepth}:${maxNodes}:${aliasIndex ? 1 : 0}:${isOverview ? 1 : 0}:${rawRoots.join(',')}`
    : ''
  if (graphCacheMap) {
    const cachedGraph = graphCacheMap.get(graphCacheKey)
    if (cachedGraph)
      return cachedGraph
  }

  // Only cache unfiltered neighbor lookups (filtered search subsets change frequently)
  const cacheMap = needsFilter
    ? null
    : getNeighborCacheMap(cacheOwner)

  const timeBudgetMs = options.timeBudgetMs ?? DEFAULT_BUILD_TIME_BUDGET_MS
  const deadline = Number.isFinite(timeBudgetMs)
    ? nowMs() + timeBudgetMs
    : Number.POSITIVE_INFINITY

  const queryCtx: NeighborQueryContext = {
    pool: effectivePool,
    namePool,
    effectiveSketch,
    sketchFilterIds: filterIds,
    categories,
    iconToCats,
    relationMode,
    aliasIndex,
    cacheMap,
    hasAliases: Boolean(aliasIndex),
    visualBudget: {
      remaining: relationMode === 'visual'
        ? (rawRoots.length > 1
            ? 10
            : 8)
        : (rawRoots.length > 1
            ? 8
            : 6),
    },
    deadline,
  }

  const rootSet = new Set(rawRoots)
  let searchQueryCtx: NeighborQueryContext | null = null
  if (hasSearchPriority) {
    const topSearchPool: string[] = []
    for (const id of searchMatchRank.keys()) {
      topSearchPool.push(id)
      if (topSearchPool.length >= 200)
        break
    }
    const searchFilterIds = new Set(topSearchPool)
    for (const r of rawRoots)
      searchFilterIds.add(r)
    searchQueryCtx = {
      pool: topSearchPool,
      namePool,
      effectiveSketch,
      sketchFilterIds: searchFilterIds,
      categories,
      iconToCats,
      relationMode,
      aliasIndex,
      cacheMap: null,
      hasAliases: Boolean(aliasIndex),
      visualBudget: {
        remaining: rawRoots.length > 1
          ? 4
          : 2,
      },
      deadline,
    }
  }

  const rawHints = searchHints ?? searchMatches?.slice(0, 16)
  const searchHintList = (rawHints ?? [])
    .filter(id => !rootSet.has(id) && (!filterIds || filterIds.has(id)))
    .slice(0, 16)
  const searchHintSet = new Set(searchHintList)

  const nodeMap = new Map<string, IconGraphNode>()
  const nodeCluster = new Map<string, number>()
  const edges: IconGraphEdge[] = []
  const seenEdges = new Set<string>()
  const crossLinkCount = new Map<string, number>()

  const rootNodes: IconGraphNode[] = []
  for (let i = 0; i < rawRoots.length; i++) {
    const id = rawRoots[i]
    const isMatch = searchMatchRank.size > 0
      ? searchMatchRank.has(id)
      : Boolean(searchHints?.includes(id))
    const node: IconGraphNode = {
      id,
      depth: 0,
      parentId: null,
      score: 1 - i * 0.04,
      semanticScore: 1 - i * 0.04,
      visualScore: 1 - i * 0.04,
      kind: 'root',
      isSearchMatch: isMatch,
      isSearchHint: isMatch,
      worldX: 0,
      worldY: 0,
      angle: 0,
    }
    nodeMap.set(id, node)
    nodeCluster.set(id, i)
    rootNodes.push(node)
  }

  let frontier: IconGraphNode[] = rootNodes
  let timedOut = false

  for (let depth = 0; depth < maxDepth; depth++) {
    if (depth > 0 && nowMs() > deadline) {
      timedOut = true
      break
    }
    const nextFrontier: IconGraphNode[] = []
    const baseBranchCap = LEVEL_BRANCH_CAPS[depth] ?? 2
    // Distribute level-1 branch budget evenly when multiple center roots share depth 0
    const branchCap = depth === 0 && rootNodes.length > 1
      ? Math.max(2, Math.ceil(24 / rootNodes.length))
      : baseBranchCap
    const baseLevelTotalCap = Math.min(maxNodes, (LEVEL_TOTAL_CAPS[depth + 1] ?? maxNodes) + (rootNodes.length - 1))
    const levelTotalCap = depth === 0 && rootNodes.length > 1
      ? Math.min(maxNodes, Math.max(baseLevelTotalCap, rootNodes.length * (1 + branchCap)))
      : baseLevelTotalCap

    if (hasSearchPriority && depth > 0 && frontier.length > 1) {
      frontier.sort((a, b) => {
        if (a.isSearchMatch !== b.isSearchMatch) {
          return a.isSearchMatch
            ? -1
            : 1
        }
        return b.score - a.score
      })
    }

    for (let fIdx = 0; fIdx < frontier.length; fIdx++) {
      const parent = frontier[fIdx]
      if (depth > 0 && nodeMap.size >= levelTotalCap)
        break
      if (depth > 0 && nowMs() > deadline) {
        timedOut = true
        break
      }

      let neighbors = queryNodeNeighbors(queryCtx, parent.id, branchCap, depth)

      // When showing search results alongside related icons, ensure related search matches
      // aren't crowded out of top neighbors in large collections
      if (searchQueryCtx && (depth === 0 || (depth === 1 && parent.isSearchMatch))) {
        let unvisitedSearchNeighbors = 0
        for (let i = 0; i < neighbors.length; i++) {
          const id = neighbors[i].id
          if (!nodeMap.has(id) && searchMatchRank.has(id))
            unvisitedSearchNeighbors++
        }
        if (unvisitedSearchNeighbors < branchCap) {
          const searchNeighbors = queryNodeNeighbors(searchQueryCtx, parent.id, branchCap, depth)
          neighbors = mergeNeighborLists(neighbors, searchNeighbors)
        }
      }

      // Blend top remaining search hits around center match(es) (except in pure visual mode)
      if (depth === 0 && relationMode !== 'visual' && searchHintList.length > 0 && (fIdx === 0 || rootNodes.length > 1)) {
        const byId = new Map<string, RelatedIconDetail>()
        for (const r of neighbors)
          byId.set(r.id, r)
        const maxHintsForParent = rootNodes.length === 1
          ? 8
          : Math.min(branchCap, 4)
        let blended = 0
        for (let i = 0; i < searchHintList.length && blended < maxHintsForParent; i++) {
          const hintId = searchHintList[i]
          if (nodeMap.has(hintId))
            continue
          const boost = Math.max(0.55, 0.88 - i * 0.035)
          const existing = byId.get(hintId)
          if (existing) {
            byId.set(hintId, {
              ...existing,
              score: Math.max(existing.score, boost),
              semanticScore: Math.max(existing.semanticScore, boost),
            })
          }
          else {
            byId.set(hintId, {
              id: hintId,
              score: boost,
              semanticScore: boost,
              visualScore: 0,
              kind: 'semantic',
            })
          }
          blended++
        }
        neighbors = Array.from(byId.values()).sort((a, b) => b.score - a.score)
      }

      if (hasSearchPriority)
        neighbors = prioritizeSearchNeighbors(neighbors, searchMatchRank)

      // Last-resort pool fallback only if the primary center has almost no neighbors
      if (relationMode !== 'visual' && depth === 0 && fIdx === 0 && neighbors.length < Math.min(6, effectivePool.length - rawRoots.length)) {
        const exclude = new Set<string>([
          ...rawRoots,
          ...neighbors.map(r => r.id),
        ])
        const rootIdx = effectivePool.indexOf(parent.id)
        const extras: RelatedIconDetail[] = []
        for (let step = 1; step < effectivePool.length && neighbors.length + extras.length < Math.min(8, branchCap); step++) {
          const candidates = rootIdx >= 0
            ? [effectivePool[rootIdx + step], effectivePool[rootIdx - step]]
            : [effectivePool[step - 1]]
          for (const candidate of candidates) {
            if (!candidate || exclude.has(candidate))
              continue
            exclude.add(candidate)
            extras.push({
              id: candidate,
              score: 0.25,
              semanticScore: 0.25,
              visualScore: 0,
              kind: 'semantic',
            })
            if (neighbors.length + extras.length >= Math.min(8, branchCap))
              break
          }
        }
        if (extras.length > 0) {
          neighbors = [
            ...neighbors,
            ...extras,
          ]
          if (hasSearchPriority)
            neighbors = prioritizeSearchNeighbors(neighbors, searchMatchRank)
        }
      }

      let addedForParent = 0

      for (let nIdx = 0; nIdx < neighbors.length; nIdx++) {
        const neighbor = neighbors[nIdx]
        if (neighbor.id === parent.id)
          continue

        const existing = nodeMap.get(neighbor.id)
        if (existing) {
          const key = edgeKey(parent.id, existing.id)
          const parentLinks = crossLinkCount.get(parent.id) ?? 0
          const targetLinks = crossLinkCount.get(existing.id) ?? 0
          if (
            !seenEdges.has(key)
            && ((depth >= 1 && existing.depth >= 1 && Math.abs(existing.depth - parent.depth) <= 1)
              || (depth === 0 && existing.depth === 0))
            && neighbor.score >= 0.58
            && parentLinks < 2
            && targetLinks < 2
          ) {
            seenEdges.add(key)
            crossLinkCount.set(parent.id, parentLinks + 1)
            crossLinkCount.set(existing.id, targetLinks + 1)
            edges.push({
              id: `${parent.id}->${existing.id}`,
              source: parent.id,
              target: existing.id,
              depth: Math.max(parent.depth, existing.depth),
              score: neighbor.score,
              semanticScore: neighbor.semanticScore,
              visualScore: neighbor.visualScore,
              kind: neighbor.kind,
              isCrossLink: true,
            })
          }
          continue
        }

        if (addedForParent >= branchCap || nodeMap.size >= levelTotalCap)
          continue

        const isMatch = searchMatchRank.size > 0
          ? searchMatchRank.has(neighbor.id)
          : searchHintSet.has(neighbor.id)
        const child: IconGraphNode = {
          id: neighbor.id,
          depth: depth + 1,
          parentId: parent.id,
          score: neighbor.score,
          semanticScore: neighbor.semanticScore,
          visualScore: neighbor.visualScore,
          kind: neighbor.kind,
          isSearchMatch: isMatch,
          isSearchHint: isMatch,
          worldX: 0,
          worldY: 0,
          angle: 0,
        }
        nodeMap.set(child.id, child)
        nodeCluster.set(child.id, nodeCluster.get(parent.id) ?? 0)
        nextFrontier.push(child)
        addedForParent++

        const key = edgeKey(parent.id, child.id)
        seenEdges.add(key)
        edges.push({
          id: `${parent.id}->${child.id}`,
          source: parent.id,
          target: child.id,
          depth: depth + 1,
          score: neighbor.score,
          semanticScore: neighbor.semanticScore,
          visualScore: neighbor.visualScore,
          kind: neighbor.kind,
          isCrossLink: false,
        })
      }
    }

    // Interleave multi-root frontier round-robin by cluster so all sectors expand evenly around 360deg
    if (rootNodes.length > 1 && nextFrontier.length > 1) {
      const buckets: IconGraphNode[][] = Array.from({ length: rootNodes.length }, () => [])
      for (let i = 0; i < nextFrontier.length; i++) {
        const node = nextFrontier[i]
        buckets[nodeCluster.get(node.id) ?? 0].push(node)
      }
      const interleaved: IconGraphNode[] = []
      let more = true
      for (let idx = 0; more; idx++) {
        more = false
        for (let c = 0; c < buckets.length; c++) {
          if (idx < buckets[c].length) {
            interleaved.push(buckets[c][idx])
            more = true
          }
        }
      }
      frontier = interleaved
    }
    else {
      frontier = nextFrontier
    }
    if (!frontier.length || nodeMap.size >= maxNodes)
      break
  }

  const nodes = Array.from(nodeMap.values())
  layoutIconGraph(nodes, edges, maxDepth, isOverview)

  let worldRadius = RING_RADII[Math.min(maxDepth, RING_RADII.length - 1)]
  for (let i = 0; i < nodes.length; i++) {
    const r = Math.hypot(nodes[i].worldX, nodes[i].worldY)
    if (r + 80 > worldRadius)
      worldRadius = r + 80
  }

  const built: IconGraphData = {
    rootId: primaryRoot,
    rootIds: rawRoots,
    nodes,
    edges,
    maxDepth,
    worldRadius,
    isOverview,
  }
  if (graphCacheMap && graphCacheKey && !timedOut)
    graphCacheMap.set(graphCacheKey, built)
  return built
}

/**
 * Incrementally expand an existing graph outward from frontier nodes that have
 * entered the viewport during drag/scroll navigation, keeping existing node
 * positions fixed so the canvas stays stable while new icons bloom outward.
 */
export function expandIconGraphFromNodes(options: ExpandIconGraphOptions): ExpandIconGraphResult | null {
  const {
    graph,
    frontierIds,
    expandedIds,
    pool,
    sketchIndex = null,
    categories,
    searchMatches,
    relationMode = 'all',
    aliasIndex,
    branchCap = 4,
    maxTotalNodes = 420,
  } = options

  const searchOnly = Boolean(options.searchOnly && searchMatches !== undefined)
  const effectivePool = searchOnly
    ? searchMatches!
    : pool

  if (!frontierIds.length || !graph.nodes.length || !effectivePool.length || graph.nodes.length >= maxTotalNodes)
    return null

  const nodeMap = new Map<string, IconGraphNode>()
  for (let i = 0; i < graph.nodes.length; i++)
    nodeMap.set(graph.nodes[i].id, graph.nodes[i])

  const seenEdges = new Set<string>()
  const crossLinkCount = new Map<string, number>()
  for (let i = 0; i < graph.edges.length; i++) {
    const edge = graph.edges[i]
    seenEdges.add(edgeKey(edge.source, edge.target))
    if (edge.isCrossLink) {
      crossLinkCount.set(edge.source, (crossLinkCount.get(edge.source) ?? 0) + 1)
      crossLinkCount.set(edge.target, (crossLinkCount.get(edge.target) ?? 0) + 1)
    }
  }

  const effectiveSketch = sketchIndex && sketchIndex.ids.length > 0
    ? sketchIndex
    : null
  const needsFilter = searchOnly
    ? true
    : Boolean(effectiveSketch && effectivePool.length < effectiveSketch.ids.length * 0.96)
  const filterIds = needsFilter
    ? new Set(effectivePool)
    : undefined
  const searchMatchRank = buildSearchMatchRank(searchMatches, filterIds)
  const hasSearchPriority = !searchOnly && searchMatchRank.size > 0
  const namePool = getPoolSlice(effectivePool)
  const iconToCats = getCategoryLookup(categories)
  const cacheOwner = effectiveSketch ?? namePool
  const cacheMap = needsFilter
    ? null
    : getNeighborCacheMap(cacheOwner)

  const timeBudgetMs = options.timeBudgetMs ?? DEFAULT_EXPAND_TIME_BUDGET_MS
  const deadline = Number.isFinite(timeBudgetMs)
    ? nowMs() + timeBudgetMs
    : Number.POSITIVE_INFINITY

  const queryCtx: NeighborQueryContext = {
    pool: effectivePool,
    namePool,
    effectiveSketch,
    sketchFilterIds: filterIds,
    categories,
    iconToCats,
    relationMode,
    aliasIndex,
    cacheMap,
    hasAliases: Boolean(aliasIndex),
    visualBudget: { remaining: 2 },
    deadline,
  }

  const addedNodes: IconGraphNode[] = []
  const addedEdges: IconGraphEdge[] = []
  let totalCount = graph.nodes.length

  for (let fIdx = 0; fIdx < frontierIds.length; fIdx++) {
    const frontierId = frontierIds[fIdx]
    if (totalCount >= maxTotalNodes || (fIdx > 0 && nowMs() > deadline))
      break
    if (expandedIds.has(frontierId))
      continue
    const parent = nodeMap.get(frontierId)
    if (!parent)
      continue
    expandedIds.add(frontierId)

    let results = queryNodeNeighbors(queryCtx, frontierId, branchCap, Math.max(2, parent.depth))
    if (hasSearchPriority)
      results = prioritizeSearchNeighbors(results, searchMatchRank)

    const newForParent: RelatedIconDetail[] = []
    for (let i = 0; i < results.length; i++) {
      const neighbor = results[i]
      if (neighbor.id === frontierId)
        continue
      const existing = nodeMap.get(neighbor.id)
      if (existing) {
        const key = edgeKey(frontierId, existing.id)
        const pLinks = crossLinkCount.get(frontierId) ?? 0
        const tLinks = crossLinkCount.get(existing.id) ?? 0
        if (
          !seenEdges.has(key)
          && existing.depth >= 1
          && neighbor.score >= 0.62
          && pLinks < 2
          && tLinks < 2
        ) {
          seenEdges.add(key)
          crossLinkCount.set(frontierId, pLinks + 1)
          crossLinkCount.set(existing.id, tLinks + 1)
          addedEdges.push({
            id: `${frontierId}->${existing.id}`,
            source: frontierId,
            target: existing.id,
            depth: Math.max(parent.depth, existing.depth),
            score: neighbor.score,
            semanticScore: neighbor.semanticScore,
            visualScore: neighbor.visualScore,
            kind: neighbor.kind,
            isCrossLink: true,
          })
        }
        continue
      }

      if (newForParent.length >= branchCap || totalCount + newForParent.length >= maxTotalNodes)
        continue
      newForParent.push(neighbor)
    }

    if (!newForParent.length)
      continue

    const parentDist = Math.hypot(parent.worldX, parent.worldY)
    const outAngle = parentDist > 1
      ? Math.atan2(parent.worldY, parent.worldX)
      : parent.angle
    const count = newForParent.length
    const fanSpread = Math.min(1.15, (count - 1) * 0.34)

    for (let i = 0; i < count; i++) {
      const neighbor = newForParent[i]
      const offset = count === 1
        ? 0
        : -fanSpread * 0.5 + (i / (count - 1)) * fanSpread
      const angle = outAngle + offset
      const step = 128 + (1 - Math.min(1, neighbor.score)) * 20
      const isMatch = searchMatchRank.has(neighbor.id)
      const child: IconGraphNode = {
        id: neighbor.id,
        depth: parent.depth + 1,
        parentId: parent.id,
        score: neighbor.score,
        semanticScore: neighbor.semanticScore,
        visualScore: neighbor.visualScore,
        kind: neighbor.kind,
        isSearchMatch: isMatch,
        isSearchHint: isMatch,
        worldX: parent.worldX + Math.cos(angle) * step,
        worldY: parent.worldY + Math.sin(angle) * step,
        angle,
      }
      nodeMap.set(child.id, child)
      addedNodes.push(child)
      totalCount++

      const key = edgeKey(parent.id, child.id)
      seenEdges.add(key)
      addedEdges.push({
        id: `${parent.id}->${child.id}`,
        source: parent.id,
        target: child.id,
        depth: child.depth,
        score: neighbor.score,
        semanticScore: neighbor.semanticScore,
        visualScore: neighbor.visualScore,
        kind: neighbor.kind,
        isCrossLink: false,
      })
    }
  }

  if (!addedNodes.length && !addedEdges.length)
    return null

  // Spatial-hash local relaxation ONLY on newly added nodes so existing nodes stay fixed
  if (addedNodes.length > 0) {
    const allNodes = [
      ...graph.nodes,
      ...addedNodes,
    ]
    const existingCount = graph.nodes.length
    const fx = new Float64Array(addedNodes.length)
    const fy = new Float64Array(addedNodes.length)
    const invCell = 1 / 80
    const minDist = 74
    const minDistSq = minDist * minDist
    ensureGridCapacity(allNodes.length)

    for (let iter = 0; iter < 12; iter++) {
      fx.fill(0)
      fy.fill(0)
      const damping = 0.32 * (1 - iter / 16)

      cellHead.fill(-1)
      for (let i = 0; i < allNodes.length; i++) {
        const h = hashCell(Math.floor(allNodes[i].worldX * invCell), Math.floor(allNodes[i].worldY * invCell))
        nodeNext[i] = cellHead[h]
        cellHead[h] = i
      }

      for (let i = 0; i < addedNodes.length; i++) {
        const a = addedNodes[i]
        const selfIdx = existingCount + i
        const cx = Math.floor(a.worldX * invCell)
        const cy = Math.floor(a.worldY * invCell)

        for (let ox = -1; ox <= 1; ox++) {
          for (let oy = -1; oy <= 1; oy++) {
            for (let j = cellHead[hashCell(cx + ox, cy + oy)]; j !== -1; j = nodeNext[j]) {
              if (j === selfIdx)
                continue
              const b = allNodes[j]
              let dx = a.worldX - b.worldX
              let dy = a.worldY - b.worldY
              const distSq = dx * dx + dy * dy
              if (distSq >= minDistSq)
                continue
              let dist = Math.sqrt(distSq)
              if (dist < 0.01) {
                dx = Math.cos(i + j) * 0.5
                dy = Math.sin(i + j) * 0.5
                dist = 0.5
              }
              const push = ((minDist - dist) / dist) * 0.88
              fx[i] += dx * push
              fy[i] += dy * push
            }
          }
        }

        const parent = a.parentId
          ? nodeMap.get(a.parentId)
          : undefined
        if (parent) {
          const pdx = a.worldX - parent.worldX
          const pdy = a.worldY - parent.worldY
          const pdist = Math.hypot(pdx, pdy) || 1
          const spring = ((130 - pdist) / pdist) * 0.16
          fx[i] += pdx * spring
          fy[i] += pdy * spring

          const parentR = Math.hypot(parent.worldX, parent.worldY)
          const nodeR = Math.hypot(a.worldX, a.worldY) || 1
          const minOutR = parentR + 92
          if (nodeR < minOutR) {
            const outPush = (minOutR - nodeR) * 0.24
            fx[i] += (a.worldX / nodeR) * outPush
            fy[i] += (a.worldY / nodeR) * outPush
          }
        }
      }

      for (let i = 0; i < addedNodes.length; i++) {
        const n = addedNodes[i]
        n.worldX += fx[i] * damping
        n.worldY += fy[i] * damping
        n.angle = Math.atan2(n.worldY, n.worldX)
      }
    }
  }

  const nextNodes = [
    ...graph.nodes,
    ...addedNodes,
  ]
  const nextEdges = [
    ...graph.edges,
    ...addedEdges,
  ]

  let worldRadius = graph.worldRadius
  let maxDepth = graph.maxDepth
  for (let i = 0; i < addedNodes.length; i++) {
    const node = addedNodes[i]
    const r = Math.hypot(node.worldX, node.worldY)
    if (r + 80 > worldRadius)
      worldRadius = r + 80
    if (node.depth > maxDepth)
      maxDepth = node.depth
  }

  return {
    graph: {
      rootId: graph.rootId,
      rootIds: graph.rootIds,
      nodes: nextNodes,
      edges: nextEdges,
      maxDepth,
      worldRadius,
      isOverview: graph.isOverview,
    },
    addedNodes,
    addedEdges,
  }
}

/**
 * Offload far-offscreen nodes behind the current camera viewport so dragging across
 * large icon sets maintains a lean sliding window and constant DOM/render cost.
 * Unmarks remaining boundary nodes in `expandedIds` so panning back reloads them seamlessly.
 */
export function pruneDistantGraphNodes(options: PruneGraphOptions): PruneGraphResult | null {
  const {
    graph,
    cameraX,
    cameraY,
    offloadRadius,
    softMaxNodes = 180,
    expandedIds,
  } = options

  if (graph.nodes.length <= softMaxNodes)
    return null

  const offloadSq = offloadRadius * offloadRadius
  const candidates: { id: string, distSq: number }[] = []

  for (let i = 0; i < graph.nodes.length; i++) {
    const node = graph.nodes[i]
    if (node.depth === 0)
      continue
    const dx = node.worldX - cameraX
    const dy = node.worldY - cameraY
    const distSq = dx * dx + dy * dy
    if (distSq > offloadSq)
      candidates.push({ id: node.id, distSq })
  }

  if (!candidates.length)
    return null

  candidates.sort((a, b) => b.distSq - a.distSq)
  const maxRemovable = graph.nodes.length - softMaxNodes
  const toRemoveCount = Math.min(candidates.length, maxRemovable)
  if (toRemoveCount <= 0)
    return null

  const removedIds = new Set<string>()
  for (let i = 0; i < toRemoveCount; i++) {
    const id = candidates[i].id
    removedIds.add(id)
    expandedIds.delete(id)
  }

  // Re-open any remaining node that lost a neighbor so dragging back smoothly re-expands it
  const nextEdges: IconGraphEdge[] = []
  for (let i = 0; i < graph.edges.length; i++) {
    const edge = graph.edges[i]
    const sRemoved = removedIds.has(edge.source)
    const tRemoved = removedIds.has(edge.target)
    if (!sRemoved && !tRemoved) {
      nextEdges.push(edge)
    }
    else if (!sRemoved && tRemoved) {
      expandedIds.delete(edge.source)
    }
    else if (sRemoved && !tRemoved) {
      expandedIds.delete(edge.target)
    }
  }

  const nextNodes: IconGraphNode[] = []
  let worldRadius = RING_RADII[Math.min(graph.maxDepth, RING_RADII.length - 1)]
  let maxDepth = 0
  for (let i = 0; i < graph.nodes.length; i++) {
    const node = graph.nodes[i]
    if (removedIds.has(node.id))
      continue
    nextNodes.push(node)
    const r = Math.hypot(node.worldX, node.worldY)
    if (r + 80 > worldRadius)
      worldRadius = r + 80
    if (node.depth > maxDepth)
      maxDepth = node.depth
  }

  return {
    graph: {
      rootId: graph.rootId,
      rootIds: graph.rootIds,
      nodes: nextNodes,
      edges: nextEdges,
      maxDepth,
      worldRadius,
      isOverview: graph.isOverview,
    },
    removedCount: removedIds.size,
  }
}

/**
 * Compute deterministic O(N) spatial-hashed radial-sector + force-relaxed world coordinates.
 * Supports both single-root and multi-root center clusters (for search/drawing results).
 */
export function layoutIconGraph(
  nodes: IconGraphNode[],
  edges: IconGraphEdge[],
  _maxDepth: number,
  overviewRing = false,
): void {
  if (!nodes.length)
    return

  const childrenMap = new Map<string, IconGraphNode[]>()
  const roots: IconGraphNode[] = []

  for (let i = 0; i < nodes.length; i++) {
    const node = nodes[i]
    if (node.depth === 0)
      roots.push(node)
    if (node.parentId) {
      let list = childrenMap.get(node.parentId)
      if (!list) {
        list = []
        childrenMap.set(node.parentId, list)
      }
      list.push(node)
    }
  }

  // Place center root(s) cleanly around (0, 0) using concentric core rings for large match clusters
  const rootCount = roots.length
  const pinnedCoords: { x: number, y: number }[] = []
  let maxCoreRadius = 0
  if (rootCount === 1) {
    roots[0].worldX = 0
    roots[0].worldY = 0
    roots[0].angle = 0
  }
  else if (rootCount === 2) {
    roots[0].worldX = -46
    roots[0].worldY = 0
    roots[0].angle = Math.PI
    roots[1].worldX = 46
    roots[1].worldY = 0
    roots[1].angle = 0
    maxCoreRadius = 46
  }
  else if (overviewRing) {
    // Open symmetrical ring with no single "selected" icon at the origin
    const ringR = rootCount <= 3
      ? 64
      : 96
    maxCoreRadius = ringR
    for (let i = 0; i < rootCount; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI * 2) / rootCount
      roots[i].worldX = Math.cos(a) * ringR
      roots[i].worldY = Math.sin(a) * ringR
      roots[i].angle = a
    }
  }
  else if (rootCount === 3) {
    const r = 54
    maxCoreRadius = r
    for (let i = 0; i < 3; i++) {
      const a = -Math.PI * 0.5 + (i * Math.PI * 2) / 3
      roots[i].worldX = Math.cos(a) * r
      roots[i].worldY = Math.sin(a) * r
      roots[i].angle = a
    }
  }
  else {
    // Primary match at exact origin; remaining top matches fill concentric hexagonal core rings
    roots[0].worldX = 0
    roots[0].worldY = 0
    roots[0].angle = 0
    let placed = 1
    let ringIdx = 1
    while (placed < rootCount) {
      const capacity = 6 * ringIdx
      const countInRing = Math.min(capacity, rootCount - placed)
      const r = 92 * ringIdx
      maxCoreRadius = r
      const phaseOffset = ringIdx % 2 === 0
        ? Math.PI / countInRing
        : 0
      for (let k = 0; k < countInRing; k++) {
        const a = -Math.PI * 0.5 + phaseOffset + (k * Math.PI * 2) / countInRing
        const node = roots[placed + k]
        node.worldX = Math.cos(a) * r
        node.worldY = Math.sin(a) * r
        node.angle = a
      }
      placed += countInRing
      ringIdx++
    }
  }
  for (let i = 0; i < roots.length; i++)
    pinnedCoords.push({ x: roots[i].worldX, y: roots[i].worldY })

  // Compute subtree weights so larger branches get proportionally wider angular sectors
  const subtreeWeight = new Map<string, number>()
  function computeWeight(id: string): number {
    const kids = childrenMap.get(id)
    if (!kids?.length) {
      subtreeWeight.set(id, 1)
      return 1
    }
    let sum = 0.35
    for (let i = 0; i < kids.length; i++)
      sum += computeWeight(kids[i].id)
    subtreeWeight.set(id, sum)
    return sum
  }
  for (let i = 0; i < roots.length; i++)
    computeWeight(roots[i].id)

  const kindOrder: Record<string, number> = {
    both: 0,
    semantic: 1,
    visual: 2,
    root: 0,
  }
  const ringOffset = rootCount >= 4
    ? Math.max(48, maxCoreRadius - 44)
    : (rootCount > 1
        ? 26
        : 0)
  const hasMixedSearch = nodes.some(n => n.isSearchMatch) && nodes.some(n => !n.isSearchMatch)

  function placeSubtree(parent: IconGraphNode, startAngle: number, endAngle: number): void {
    const kids = childrenMap.get(parent.id)
    if (!kids?.length)
      return

    if (parent.depth === 0) {
      kids.sort((a, b) =>
        (a.isSearchMatch === b.isSearchMatch
          ? 0
          : a.isSearchMatch
            ? -1
            : 1)
          || (kindOrder[a.kind] ?? 1) - (kindOrder[b.kind] ?? 1)
          || b.score - a.score,
      )
    }

    let totalWeight = 0
    for (let i = 0; i < kids.length; i++)
      totalWeight += subtreeWeight.get(kids[i].id) ?? 1

    const span = endAngle - startAngle
    let cursor = startAngle

    for (let i = 0; i < kids.length; i++) {
      const child = kids[i]
      const w = subtreeWeight.get(child.id) ?? 1
      const share = (w / totalWeight) * span
      const mid = cursor + share / 2
      const baseRadius = (RING_RADII[child.depth] ?? (146 * child.depth)) + ringOffset
      const strengthPull = (1 - Math.min(1, child.score)) * 18
      const searchRadiusOffset = hasMixedSearch
        ? (child.isSearchMatch
            ? -8
            : 14)
        : 0
      const radius = baseRadius + strengthPull + searchRadiusOffset
      child.angle = mid
      child.worldX = Math.cos(mid) * radius
      child.worldY = Math.sin(mid) * radius

      const childSpan = Math.min(share * 1.12, Math.PI * 0.72)
      placeSubtree(child, mid - childSpan / 2, mid + childSpan / 2)
      cursor += share
    }
  }

  if (rootCount === 1) {
    placeSubtree(roots[0], -Math.PI * 0.62, Math.PI * 1.38)
  }
  else if (overviewRing || rootCount < 4) {
    const span = (Math.PI * 2) / rootCount
    for (let i = 0; i < rootCount; i++) {
      const root = roots[i]
      placeSubtree(root, root.angle - span * 0.46, root.angle + span * 0.46)
    }
  }
  else {
    // Keep outer-ring center peers evenly spaced; fan each peer's subtree around its own angle
    const ringCount = rootCount - 1
    const peerSpan = (Math.PI * 2) / ringCount
    for (let i = 1; i < rootCount; i++) {
      const root = roots[i]
      placeSubtree(root, root.angle - peerSpan * 0.48, root.angle + peerSpan * 0.48)
    }
    // Primary root's own children weave cleanly around the full circle
    placeSubtree(roots[0], -Math.PI * 0.5 + peerSpan * 0.5, Math.PI * 1.5 + peerSpan * 0.5)
  }

  // O(N) spatial-hashed force relaxation (14 iterations + 4 overlap passes)
  const nLen = nodes.length
  const fx = new Float64Array(nLen)
  const fy = new Float64Array(nLen)
  const indexById = new Map<string, number>()
  for (let i = 0; i < nLen; i++)
    indexById.set(nodes[i].id, i)

  const invCell = 1 / 116
  const iterations = 12
  ensureGridCapacity(nLen)

  for (let iter = 0; iter < iterations; iter++) {
    fx.fill(0)
    fy.fill(0)
    const damping = 0.34 * (1 - iter / (iterations * 1.3))

    cellHead.fill(-1)
    for (let i = 0; i < nLen; i++) {
      const h = hashCell(Math.floor(nodes[i].worldX * invCell), Math.floor(nodes[i].worldY * invCell))
      nodeNext[i] = cellHead[h]
      cellHead[h] = i
    }

    for (let i = 0; i < nLen; i++) {
      const a = nodes[i]
      const cx = Math.floor(a.worldX * invCell)
      const cy = Math.floor(a.worldY * invCell)

      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          for (let j = cellHead[hashCell(cx + ox, cy + oy)]; j !== -1; j = nodeNext[j]) {
            if (j <= i)
              continue
            const b = nodes[j]
            let dx = b.worldX - a.worldX
            let dy = b.worldY - a.worldY
            const minDist = a.depth === 0 || b.depth === 0
              ? 106
              : (a.depth === 1 && b.depth === 1)
                  ? 86
                  : 74
            const distSq = dx * dx + dy * dy
            if (distSq >= minDist * minDist)
              continue
            let dist = Math.sqrt(distSq)
            if (dist < 0.01) {
              dx = Math.cos(i + j) * 0.5
              dy = Math.sin(i + j) * 0.5
              dist = 0.5
            }
            const push = ((minDist - dist) / dist) * 0.85
            const px = dx * push
            const py = dy * push
            fx[i] -= px
            fy[i] -= py
            fx[j] += px
            fy[j] += py
          }
        }
      }
    }

    for (let e = 0; e < edges.length; e++) {
      const edge = edges[e]
      const si = indexById.get(edge.source)
      const ti = indexById.get(edge.target)
      if (si === undefined || ti === undefined)
        continue
      const a = nodes[si]
      const b = nodes[ti]
      const dx = b.worldX - a.worldX
      const dy = b.worldY - a.worldY
      const dist = Math.hypot(dx, dy) || 1
      const targetLen = edge.isCrossLink ? 124 : 134
      const k = edge.isCrossLink ? 0.04 : 0.075
      const force = ((dist - targetLen) / dist) * k
      fx[si] += dx * force
      fy[si] += dy * force
      fx[ti] -= dx * force
      fy[ti] -= dy * force
    }

    for (let i = 0; i < nLen; i++) {
      const n = nodes[i]
      if (n.depth === 0)
        continue
      const r = Math.hypot(n.worldX, n.worldY) || 1
      const targetR = (RING_RADII[n.depth] ?? (146 * n.depth)) + ringOffset
      const radialPull = (targetR - r) * 0.12
      fx[i] += (n.worldX / r) * radialPull
      fy[i] += (n.worldY / r) * radialPull

      n.worldX += fx[i] * damping
      n.worldY += fy[i] * damping
    }

    for (let i = 0; i < roots.length; i++) {
      roots[i].worldX = pinnedCoords[i].x
      roots[i].worldY = pinnedCoords[i].y
    }
  }

  // O(N) spatial-hashed hard separation pass for guaranteed minimal clearance
  for (let pass = 0; pass < 4; pass++) {
    let anyMoved = false
    cellHead.fill(-1)
    for (let i = 0; i < nLen; i++) {
      const h = hashCell(Math.floor(nodes[i].worldX * invCell), Math.floor(nodes[i].worldY * invCell))
      nodeNext[i] = cellHead[h]
      cellHead[h] = i
    }

    for (let i = 0; i < nLen; i++) {
      const a = nodes[i]
      const cx = Math.floor(a.worldX * invCell)
      const cy = Math.floor(a.worldY * invCell)

      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          for (let j = cellHead[hashCell(cx + ox, cy + oy)]; j !== -1; j = nodeNext[j]) {
            if (j <= i)
              continue
            const b = nodes[j]
            if (a.depth === 0 && b.depth === 0)
              continue
            let dx = b.worldX - a.worldX
            let dy = b.worldY - a.worldY
            const minDist = a.depth === 0 || b.depth === 0
              ? 100
              : 72
            const distSq = dx * dx + dy * dy
            if (distSq >= minDist * minDist)
              continue
            anyMoved = true
            let dist = Math.sqrt(distSq)
            if (dist < 0.01) {
              dx = Math.cos(i + j)
              dy = Math.sin(i + j)
              dist = 1
            }
            const overlap = (minDist - dist) + 0.5
            const ux = dx / dist
            const uy = dy / dist
            if (a.depth === 0) {
              b.worldX += ux * overlap
              b.worldY += uy * overlap
            }
            else if (b.depth === 0) {
              a.worldX -= ux * overlap
              a.worldY -= uy * overlap
            }
            else {
              a.worldX -= ux * overlap * 0.5
              a.worldY -= uy * overlap * 0.5
              b.worldX += ux * overlap * 0.5
              b.worldY += uy * overlap * 0.5
            }
          }
        }
      }
    }
    if (!anyMoved)
      break
  }

  for (let i = 0; i < nLen; i++) {
    if (nodes[i].depth > 0)
      nodes[i].angle = Math.atan2(nodes[i].worldY, nodes[i].worldX)
  }
}

/**
 * Project a world-space point into viewport screen coordinates using a gentle polar
 * fisheye lens spanning the full canvas.
 */
export function projectFisheye(
  worldX: number,
  worldY: number,
  camera: GraphCamera,
  viewport: GraphViewport,
  distortion: number,
): ProjectedPoint {
  const cx = viewport.width * 0.5
  const cy = viewport.height * 0.5
  const dx = (worldX - camera.x) * camera.zoom
  const dy = (worldY - camera.y) * camera.zoom

  const d = distortion > 0
    ? distortion
    : 0
  const rx = viewport.width * 0.56 > 220
    ? viewport.width * 0.56
    : 220
  const ry = viewport.height * 0.56 > 180
    ? viewport.height * 0.56
    : 180

  if (d <= 0.01) {
    const x = cx + dx
    const y = cy + dy
    const margin = 96
    const visible = x > -margin && x < viewport.width + margin && y > -margin && y < viewport.height + margin
    return {
      x,
      y,
      scale: Math.max(0.45, Math.min(1.6, camera.zoom)),
      tiltX: 0,
      tiltY: 0,
      radialDist: Math.hypot(dx / rx, dy / ry),
      opacity: 1,
      visible,
    }
  }

  const domainX = rx * 1.08
  const domainY = ry * 1.08
  const nx = dx / domainX
  const ny = dy / domainY
  const u = Math.sqrt(nx * nx + ny * ny)
  const zoomPow = camera.zoom ** 0.42

  if (u < 1e-6) {
    return {
      x: cx,
      y: cy,
      scale: Math.min(1.45, (1 + d * 0.10) * zoomPow),
      tiltX: 0,
      tiltY: 0,
      radialDist: 0,
      opacity: 1,
      visible: true,
    }
  }

  const mappedU = ((d + 1) * u) / (d * u + 1)
  const invU = 1 / u
  const ux = nx * invU
  const uy = ny * invU

  const x = cx + ux * mappedU * rx
  const y = cy + uy * mappedU * ry

  const centerBoost = 1 + d * 0.10
  const lensCompression = (1 / (d * u * 0.62 + 1)) ** 0.62
  const scale = Math.max(0.42, Math.min(1.45, centerBoost * lensCompression * zoomPow))

  const tiltStart = u > 0.24
    ? u - 0.24
    : 0
  const tiltMag = Math.min(18, tiltStart * d * 8.5)
  const tiltY = -ux * tiltMag
  const tiltX = uy * tiltMag

  const opacity = u <= 1.55
    ? 1
    : Math.max(0, 1 - (u - 1.55) / 0.9)

  const margin = 72
  const visible = opacity > 0.03
    && x > -margin
    && x < viewport.width + margin
    && y > -margin
    && y < viewport.height + margin

  return {
    x,
    y,
    scale,
    tiltX,
    tiltY,
    radialDist: mappedU,
    opacity,
    visible,
  }
}

/**
 * Compute a smooth `[0, 1]` edge fade multiplier relative to the rectangular canvas bounds
 * so nodes and links dissolve softly near all four viewport borders.
 */
export function computeViewportEdgeFade(
  screenX: number,
  screenY: number,
  viewport: GraphViewport,
  topInset = 0,
  fadeMargin = 84,
): number {
  const leftDist = screenX
  const rightDist = viewport.width - screenX
  const topDist = screenY - topInset * 0.72
  const bottomDist = viewport.height - screenY
  let minDist = leftDist < rightDist
    ? leftDist
    : rightDist
  if (topDist < minDist)
    minDist = topDist
  if (bottomDist < minDist)
    minDist = bottomDist
  if (minDist <= 0)
    return 0
  if (minDist >= fadeMargin)
    return 1
  const t = minDist / fadeMargin
  return t * t * (3 - 2 * t)
}

/**
 * Resolve remaining screen-space bounding-box overlaps in O(N) via a pooled spatial hash
 * grid so icons (including wide non-1:1 aspect-ratio icons) keep a clean minimum gap.
 */
export function resolveScreenOverlaps(
  boxes: ScreenNodeBox[],
  minGap = 10,
  iterations = 4,
): void {
  const len = boxes.length
  if (len < 2)
    return

  // Cell size sized to cover the widest possible icon + gap in a 3x3 neighborhood
  const invCell = 1 / 96
  ensureGridCapacity(len)

  for (let iter = 0; iter < iterations; iter++) {
    let anyMoved = false
    cellHead.fill(-1)
    for (let i = 0; i < len; i++) {
      const h = hashCell(Math.floor(boxes[i].x * invCell), Math.floor(boxes[i].y * invCell))
      nodeNext[i] = cellHead[h]
      cellHead[h] = i
    }

    for (let i = 0; i < len; i++) {
      const a = boxes[i]
      const cx = Math.floor(a.x * invCell)
      const cy = Math.floor(a.y * invCell)

      for (let ox = -1; ox <= 1; ox++) {
        for (let oy = -1; oy <= 1; oy++) {
          for (let j = cellHead[hashCell(cx + ox, cy + oy)]; j !== -1; j = nodeNext[j]) {
            if (j <= i)
              continue
            const b = boxes[j]
            const dx = b.x - a.x
            const dy = b.y - a.y
            const reqX = a.halfW + b.halfW + minGap
            const reqY = a.halfH + b.halfH + minGap
            const overlapX = reqX - (dx < 0
              ? -dx
              : dx)
            if (overlapX <= 0)
              continue
            const overlapY = reqY - (dy < 0
              ? -dy
              : dy)
            if (overlapY <= 0)
              continue

            anyMoved = true
            // Continuous radial projection onto the Minkowski sum rectangle (zero 90-deg flip jitter)
            const absDx = dx < 0
              ? -dx
              : dx
            const absDy = dy < 0
              ? -dy
              : dy
            let pushX: number
            let pushY: number
            if (absDx < 0.01 && absDy < 0.01) {
              const angle = (i + j) * 2.39996
              pushX = Math.cos(angle) * (reqX + 0.5)
              pushY = Math.sin(angle) * (reqY + 0.5)
            }
            else {
              const tx = absDx > 1e-4
                ? (reqX + 0.4) / absDx
                : 1e6
              const ty = absDy > 1e-4
                ? (reqY + 0.4) / absDy
                : 1e6
              const scale = (tx < ty
                ? tx
                : ty) - 1
              pushX = dx * scale
              pushY = dy * scale
            }

            if (a.pinned && !b.pinned) {
              b.x += pushX
              b.y += pushY
            }
            else if (b.pinned && !a.pinned) {
              a.x -= pushX
              a.y -= pushY
            }
            else if (!a.pinned && !b.pinned) {
              a.x -= pushX * 0.5
              a.y -= pushY * 0.5
              b.x += pushX * 0.5
              b.y += pushY * 0.5
            }
          }
        }
      }
    }
    if (!anyMoved)
      break
  }
}

/**
 * Fast 1-midpoint quadratic Bezier geodesic edge path: projects the endpoints and world
 * midpoint, solving the exact quadratic control point passing through the fisheye midpoint.
 */
export function sampleFisheyeEdgePath(
  x1: number,
  y1: number,
  x2: number,
  y2: number,
  camera: GraphCamera,
  viewport: GraphViewport,
  distortion: number,
  _samples = 3,
  targetRadiusPx = 28,
  offset?: EdgeEndpointOffset,
): ProjectedEdgeGeometry {
  const p0 = projectFisheye(x1, y1, camera, viewport, distortion)
  const p2 = projectFisheye(x2, y2, camera, viewport, distortion)
  if (!p0.visible && !p2.visible) {
    return {
      path: '',
      tipX: 0,
      tipY: 0,
      tipAngle: 0,
      opacity: 0,
      visible: false,
    }
  }

  let sx = p0.x
  let sy = p0.y
  let tx = p2.x
  let ty = p2.y
  if (offset) {
    sx += offset.startDx
    sy += offset.startDy
    tx += offset.endDx
    ty += offset.endDy
  }

  let cx: number
  let cy: number
  let path: string
  let minOpacity = p0.opacity < p2.opacity
    ? p0.opacity
    : p2.opacity

  if (distortion <= 0.01) {
    cx = (sx + tx) * 0.5
    cy = (sy + ty) * 0.5
    path = `M ${sx.toFixed(1)} ${sy.toFixed(1)} L ${tx.toFixed(1)} ${ty.toFixed(1)}`
  }
  else {
    const pm = projectFisheye((x1 + x2) * 0.5, (y1 + y2) * 0.5, camera, viewport, distortion)
    let mx = pm.x
    let my = pm.y
    if (offset) {
      mx += (offset.startDx + offset.endDx) * 0.5
      my += (offset.startDy + offset.endDy) * 0.5
    }
    if (pm.opacity < minOpacity)
      minOpacity = pm.opacity
    // Exact quadratic Bezier control point so B(0.5) === (mx, my)
    cx = 2 * mx - 0.5 * (sx + tx)
    cy = 2 * my - 0.5 * (sy + ty)
    path = `M ${sx.toFixed(1)} ${sy.toFixed(1)} Q ${cx.toFixed(1)} ${cy.toFixed(1)} ${tx.toFixed(1)} ${ty.toFixed(1)}`
  }

  // Exact tangent at t=1 of quadratic Bezier is (tx - cx, ty - cy)
  const segDx = tx - cx
  const segDy = ty - cy
  const segLen = Math.sqrt(segDx * segDx + segDy * segDy) || 1
  const pullBack = Math.min(segLen * 0.7, targetRadiusPx * p2.scale)
  const tipX = tx - (segDx / segLen) * pullBack
  const tipY = ty - (segDy / segLen) * pullBack
  const tipAngle = (Math.atan2(segDy, segDx) * 180) / Math.PI

  return {
    path,
    tipX,
    tipY,
    tipAngle,
    opacity: minOpacity,
    visible: true,
  }
}

/**
 * Zero-allocation fast edge solver for the hot rAF render loop when endpoint screen
 * positions are already projected and overlap-resolved.
 */
export function writeFastFisheyeEdge(
  out: ProjectedEdgeGeometry,
  sx: number,
  sy: number,
  tx: number,
  ty: number,
  midWorldX: number,
  midWorldY: number,
  midShiftX: number,
  midShiftY: number,
  targetRadiusPx: number,
  camera: GraphCamera,
  viewport: GraphViewport,
  distortion: number,
): void {
  let cx: number
  let cy: number

  if (distortion <= 0.01) {
    cx = (sx + tx) * 0.5
    cy = (sy + ty) * 0.5
    out.path = `M${Math.round(sx)} ${Math.round(sy)}L${Math.round(tx)} ${Math.round(ty)}`
  }
  else {
    const halfW = viewport.width * 0.5
    const halfH = viewport.height * 0.5
    const dx = (midWorldX - camera.x) * camera.zoom
    const dy = (midWorldY - camera.y) * camera.zoom
    const rx = viewport.width * 0.56 > 220
      ? viewport.width * 0.56
      : 220
    const ry = viewport.height * 0.56 > 180
      ? viewport.height * 0.56
      : 180
    const nx = dx / (rx * 1.08)
    const ny = dy / (ry * 1.08)
    const u = Math.sqrt(nx * nx + ny * ny)

    let mx = halfW + midShiftX
    let my = halfH + midShiftY
    if (u >= 1e-6) {
      const mappedU = ((distortion + 1) * u) / (distortion * u + 1)
      const invU = 1 / u
      mx = halfW + nx * invU * mappedU * rx + midShiftX
      my = halfH + ny * invU * mappedU * ry + midShiftY
    }

    cx = 2 * mx - 0.5 * (sx + tx)
    cy = 2 * my - 0.5 * (sy + ty)
    out.path = `M${Math.round(sx)} ${Math.round(sy)}Q${Math.round(cx)} ${Math.round(cy)} ${Math.round(tx)} ${Math.round(ty)}`
  }

  const segDx = tx - cx
  const segDy = ty - cy
  const segLen = Math.sqrt(segDx * segDx + segDy * segDy) || 1
  const pullBack = Math.min(segLen * 0.7, targetRadiusPx)
  out.tipX = tx - (segDx / segLen) * pullBack
  out.tipY = ty - (segDy / segLen) * pullBack
  out.tipAngle = (Math.atan2(segDy, segDx) * 180) / Math.PI
  out.opacity = 1
  out.visible = true
}

export interface FisheyeDomeGrid {
  rings: string[]
  meridians: string[]
}

/**
 * Generate subtle concentric latitude rings and meridian arcs in screen space
 * that bend with the active fisheye lens and shift smoothly as the camera pans.
 */
export function buildFisheyeDomeGrid(
  camera: GraphCamera,
  viewport: GraphViewport,
  distortion: number,
): FisheyeDomeGrid {
  const rings: string[] = []
  const meridians: string[] = []

  const ringRadii = [146, 282, 418, 554, 690]
  const segments = 28

  for (let rIdx = 0; rIdx < ringRadii.length; rIdx++) {
    const r = ringRadii[rIdx]
    let d = ''
    for (let i = 0; i <= segments; i++) {
      const a = (i / segments) * Math.PI * 2
      const p = projectFisheye(Math.cos(a) * r, Math.sin(a) * r, camera, viewport, distortion)
      d += i === 0
        ? `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
        : ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
    }
    rings.push(`${d} Z`)
  }

  const meridianCount = 8
  const maxR = 720
  const radialSteps = 6
  for (let m = 0; m < meridianCount; m++) {
    const a = (m / meridianCount) * Math.PI
    let d = ''
    for (let s = -radialSteps; s <= radialSteps; s++) {
      const r = (s / radialSteps) * maxR
      const p = projectFisheye(Math.cos(a) * r, Math.sin(a) * r, camera, viewport, distortion)
      d += s === -radialSteps
        ? `M ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
        : ` L ${p.x.toFixed(1)} ${p.y.toFixed(1)}`
    }
    meridians.push(d)
  }

  return { rings, meridians }
}
