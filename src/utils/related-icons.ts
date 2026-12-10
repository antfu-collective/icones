import type { AliasTable } from 'gpu-icons-search/fallback'
import type { MatchQuery, SketchIndex, SketchMatch } from 'sketch-svg-match'
import { match, matchById } from 'sketch-svg-match'

/**
 * Pure visual/style/variant tokens that do not define an icon's core concept.
 * Stripped when extracting core semantic tokens unless every token is a style token.
 */
const STYLE_TOKENS = new Set([
  'outline',
  'outlined',
  'fill',
  'filled',
  'solid',
  'line',
  'linear',
  'regular',
  'bold',
  'light',
  'thin',
  'heavy',
  'medium',
  'semibold',
  'duotone',
  'twotone',
  'duocolor',
  'multicolor',
  'mono',
  'monochrome',
  'color',
  'colored',
  'flat',
  'sharp',
  'round',
  'rounded',
  'baseline',
  'broken',
  'bulk',
  'stroke',
  'standard',
  'simple',
  'fine',
  'alt',
  'variant',
  'v1',
  'v2',
  'v3',
  'o',
  's',
  'r',
  'l',
  'f',
  'bx',
  'bxs',
  'bxl',
  'ios',
  'md',
  'remix',
  'icon',
  'icons',
])

/**
 * Geometric wrapper shapes/containers that frame a subject (e.g. `circle-user`, `triangle-alert`).
 */
const CONTAINER_TOKENS = new Set([
  'circle',
  'square',
  'box',
  'badge',
  'frame',
  'border',
  'ring',
  'pill',
  'capsule',
  'card',
  'tile',
  'panel',
  'dot',
  'triangle',
  'octagon',
  'hexagon',
  'pentagon',
  'diamond',
  'rectangle',
  'oval',
  'rhombus',
])

/**
 * Action/symbol tokens that act as modifiers on a subject (`user-plus`, `eye-check`),
 * yet serve as the primary concept when paired only with a container (`circle-plus`, `square-check`).
 */
const ACTION_MODIFIER_TOKENS = new Set([
  'plus',
  'minus',
  'add',
  'remove',
  'check',
  'checked',
  'x',
  'cancel',
  'cross',
  'exclamation',
  'question',
  'ban',
  'close',
  'open',
])

/**
 * Common UI state, direction, polarity, size, and badge qualifiers.
 * They refine ranking between related icons without causing unrelated icons
 * (like `eye-off` and `wifi-off`) to match on their own.
 */
const MODIFIER_TOKENS = new Set([
  ...ACTION_MODIFIER_TOKENS,
  'off',
  'on',
  'opened',
  'closed',
  'slash',
  'slashed',
  'crossed',
  'dashed',
  'dotted',
  'disabled',
  'enabled',
  'active',
  'inactive',
  'empty',
  'full',
  'half',
  'zero',
  'none',
  'all',
  'auto',
  'new',
  'old',
  'big',
  'small',
  'large',
  'mini',
  'micro',
  'tiny',
  'wide',
  'narrow',
  'tall',
  'short',
  'double',
  'triple',
  'single',
  'multiple',
  'multi',
  'reverse',
  'reversed',
  'flip',
  'flipped',
  'invert',
  'inverted',
  'left',
  'right',
  'up',
  'down',
  'top',
  'bottom',
  'start',
  'end',
  'in',
  'out',
  'horizontal',
  'vertical',
  'diagonal',
  'center',
  'centered',
  'middle',
  'back',
  'forward',
  'next',
  'prev',
  'previous',
  'from',
  'to',
  'with',
  'without',
  'no',
  'not',
])

const NO_UN_STRIP = new Set([
  'union',
  'unique',
  'united',
  'uniform',
  'unicorn',
  'universe',
  'universal',
  'university',
  'under',
])

const KEEP_TRAILING_S = new Set([
  'news',
  'lens',
  'series',
  'species',
  'yes',
  'ios',
  'macos',
  'sms',
  'gps',
  'rss',
  'css',
  'usd',
  'bus',
  'gas',
  'plus',
  'minus',
  'canvas',
  'atlas',
  'status',
  'focus',
  'virus',
  'torus',
  'radius',
  'axis',
])

const RE_NON_ALNUM = /[^a-z0-9]+/
const RE_PURE_DIGITS = /^\d+$/
const RE_ES_PLURAL = /(?:ch|sh|[xzo])es$/
const RE_KEEP_S_ENDING = /(?:ss|us|is|os|as)$/

export interface ParsedIconName {
  /** Core subject tokens (raw lowercase words, before stemming). */
  core: string[]
  /** Deduplicated stemmed core tokens. */
  coreStems: string[]
  /** Deduplicated stemmed modifier/container tokens. */
  modStems: string[]
}

export interface AliasIndex {
  readonly table: AliasTable
  readonly reverse: ReadonlyMap<string, readonly [string, number][]>
}

export interface NameIndex {
  readonly ids: readonly string[]
  readonly parsed: ReadonlyMap<string, ParsedIconName>
  readonly inverted: ReadonlyMap<string, readonly string[]>
}

export type RelationKind = 'both' | 'semantic' | 'visual'
export type RelationMode = 'all' | 'semantic' | 'visual'

export interface RelatedIconDetail {
  id: string
  score: number
  semanticScore: number
  visualScore: number
  kind: RelationKind
}

export interface RelatedMatchOptions {
  /** Maximum number of matches to return. Defaults to `20`. */
  limit?: number
  /** Minimum visual similarity score for pure visual-only matches. Defaults to `0.65`. */
  minVisualScore?: number
  /** Minimum name similarity score to count as a name/semantic match. Defaults to `0.48`. */
  minNameScore?: number
  /** Optional allowlist of candidate icon IDs. */
  filterIds?: ReadonlySet<string>
  /** Optional denylist of icon IDs to exclude. */
  excludeIds?: ReadonlySet<string>
  /** Optional alias index for semantic/synonym matching. Defaults to the cached global alias index. */
  aliasIndex?: AliasIndex | null
  /** Optional extra query names (e.g. an Iconify alias alongside its canonical name). */
  extraQueryNames?: readonly string[]
  /** Optional relation filter mode for detailed matching. Defaults to `'all'`. */
  relationMode?: RelationMode
  /** Skip the secondary visual rescore pass over name-only matches for faster graph expansion. */
  skipVisualRescore?: boolean
}

const NAME_WEIGHT = 0.68
const VISUAL_WEIGHT_WITH_NAME = 0.32
const VISUAL_ONLY_WEIGHT = 0.58
const DEFAULT_MIN_NAME_SCORE = 0.48
const DEFAULT_MIN_VISUAL_SCORE = 0.65
const MAX_NAME_CANDIDATES_FOR_VISUAL_RESCORE = 80

let cachedAliasIndex: AliasIndex | null = null
let aliasLoadPromise: Promise<AliasIndex | null> | undefined

const sketchNameIndexCache = new WeakMap<SketchIndex, NameIndex>()
const arrayNameIndexCache = new WeakMap<readonly string[], NameIndex>()
const synonymStemsCache = new WeakMap<AliasIndex, Map<string, Map<string, number>>>()

/**
 * Normalize common English icon token inflections and prefixes into a stable stem.
 * E.g. `settings` -> `setting`, `users` -> `user`, `eyes` -> `eye`, `unlock` -> `lock`, `email` -> `mail`.
 */
export function stemToken(word: string): string {
  let w = word
  if (w === 'email' || w === 'emails')
    return 'mail'
  if (w === 'ebook' || w === 'ebooks')
    return 'book'
  if (w.startsWith('un') && w.length >= 5 && !NO_UN_STRIP.has(w))
    w = w.slice(2)
  if (w.length <= 3 || KEEP_TRAILING_S.has(w))
    return w
  if (w.endsWith('ies') && w.length >= 5)
    return `${w.slice(0, -3)}y`
  if (RE_ES_PLURAL.test(w) && w.length >= 5)
    return w.slice(0, -2)
  if (w.endsWith('s') && !RE_KEEP_S_ENDING.test(w))
    return w.slice(0, -1)
  return w
}

function isNonSubjectToken(word: string): boolean {
  return STYLE_TOKENS.has(word) || MODIFIER_TOKENS.has(word) || CONTAINER_TOKENS.has(word)
}

/**
 * Parse an icon ID (`prefix:name` or bare `name`) into core subject stems and modifier stems.
 */
export function parseIconName(id: string): ParsedIconName {
  const colon = id.indexOf(':')
  const bare = (colon >= 0
    ? id.slice(colon + 1)
    : id).toLowerCase()
  const raw = bare.split(RE_NON_ALNUM).filter(Boolean)
  const meaningful = raw.filter(t => !STYLE_TOKENS.has(t) && !RE_PURE_DIGITS.test(t))
  const tokens = meaningful.length > 0
    ? meaningful
    : raw

  let core = tokens.filter(t => !CONTAINER_TOKENS.has(t) && !MODIFIER_TOKENS.has(t))
  if (core.length === 0)
    core = tokens.filter(t => ACTION_MODIFIER_TOKENS.has(t))
  if (core.length === 0)
    core = tokens.filter(t => CONTAINER_TOKENS.has(t))
  if (core.length === 0)
    core = tokens

  const coreSet = new Set(core)
  const mods = tokens.filter(t => !coreSet.has(t))
  const coreStems = Array.from(new Set(core.map(stemToken)))
  const modStems = Array.from(new Set(mods.map(stemToken)))
  return { core, coreStems, modStems }
}

/**
 * Precompute a bidirectional alias lookup structure from a `gpu-icons-search` alias table.
 */
export function createAliasIndex(table: AliasTable): AliasIndex {
  const reverse = new Map<string, [string, number][]>()
  for (const [key, list] of Object.entries(table)) {
    for (let i = 0; i < list.length; i++) {
      const target = list[i]
      let entries = reverse.get(target)
      if (!entries) {
        entries = []
        reverse.set(target, entries)
      }
      entries.push([key, i])
    }
  }
  return { table, reverse }
}

/**
 * Return the already-loaded global alias index synchronously, or `null` if not loaded yet.
 */
export function getCachedAliasIndex(): AliasIndex | null {
  return cachedAliasIndex
}

/**
 * Lazily load and cache the static `gpu-icons-search` alias table for semantic icon matching.
 * Resolves to `null` if loading fails.
 */
export function ensureAliasIndex(): Promise<AliasIndex | null> {
  if (cachedAliasIndex)
    return Promise.resolve(cachedAliasIndex)
  aliasLoadPromise ??= import('gpu-icons-search/fallback')
    .then(({ loadAliasTable }) => loadAliasTable())
    .then((table) => {
      cachedAliasIndex = createAliasIndex(table)
      return cachedAliasIndex
    })
    .catch(() => null)
  return aliasLoadPromise
}

/**
 * Build an inverted token index over a list of icon IDs for sub-millisecond name matching.
 */
export function createNameIndex(ids: readonly string[]): NameIndex {
  const parsed = new Map<string, ParsedIconName>()
  const inverted = new Map<string, string[]>()
  for (let i = 0; i < ids.length; i++) {
    const id = ids[i]
    const p = parseIconName(id)
    parsed.set(id, p)
    for (let j = 0; j < p.coreStems.length; j++) {
      const stem = p.coreStems[j]
      let list = inverted.get(stem)
      if (!list) {
        list = []
        inverted.set(stem, list)
      }
      list.push(id)
    }
  }
  return { ids, parsed, inverted }
}

function getNameIndexForSketch(index: SketchIndex): NameIndex {
  let cached = sketchNameIndexCache.get(index)
  if (!cached) {
    cached = createNameIndex(index.ids)
    sketchNameIndexCache.set(index, cached)
  }
  return cached
}

function getNameIndexForIds(ids: readonly string[]): NameIndex {
  let cached = arrayNameIndexCache.get(ids)
  if (!cached) {
    cached = createNameIndex(ids)
    arrayNameIndexCache.set(ids, cached)
  }
  return cached
}

function getSynonymStems(rawWord: string, stem: string, aliasIndex: AliasIndex | null): Map<string, number> {
  if (!aliasIndex) {
    const map = new Map<string, number>()
    map.set(stem, 1)
    return map
  }

  let cache = synonymStemsCache.get(aliasIndex)
  if (!cache) {
    cache = new Map()
    synonymStemsCache.set(aliasIndex, cache)
  }
  const cacheKey = `${rawWord}\0${stem}`
  const hit = cache.get(cacheKey)
  if (hit)
    return hit

  const map = new Map<string, number>()
  map.set(stem, 1)

  const { table, reverse } = aliasIndex
  const pluralForm = `${stem}s`
  const primaryForm = table[rawWord]
    ? rawWord
    : table[stem]
      ? stem
      : table[pluralForm]
        ? pluralForm
        : null

  if (primaryForm) {
    const fwd = table[primaryForm]!
    const fwdSet = new Set(fwd)
    for (let rank = 0; rank < fwd.length; rank++) {
      const w = fwd[rank]
      if (isNonSubjectToken(w))
        continue
      const s = stemToken(w)
      const isMutual = (table[w] ?? []).some(x => x === primaryForm || stemToken(x) === stem)
      const score = isMutual
        ? Math.max(0.75, 0.86 - rank * 0.025)
        : Math.max(0.55, 0.74 - rank * 0.04)
      if (score > (map.get(s) ?? 0))
        map.set(s, score)
    }

    const revEntries = reverse.get(primaryForm)
    if (revEntries) {
      for (let i = 0; i < revEntries.length; i++) {
        const [k, rank] = revEntries[i]
        if (k.length < 3 || rank > 3 || isNonSubjectToken(k))
          continue
        const kFwd = table[k]
        if (!kFwd)
          continue
        let overlap = 0
        for (let j = 0; j < kFwd.length; j++) {
          if (fwdSet.has(kFwd[j]))
            overlap++
        }
        if (overlap >= 1) {
          const s = stemToken(k)
          const score = Math.max(0.50, 0.66 - rank * 0.04 + Math.min(0.08, overlap * 0.025))
          if (score > (map.get(s) ?? 0))
            map.set(s, score)
        }
      }
    }
  }

  // Pull mutual aliases from singular/plural sibling forms (e.g. `setting` -> `settings` <-> `cog`, `gear`)
  for (const altForm of [stem, pluralForm]) {
    if (altForm === primaryForm || !table[altForm])
      continue
    const list = table[altForm]
    for (let rank = 0; rank < list.length; rank++) {
      const w = list[rank]
      if (isNonSubjectToken(w))
        continue
      const isMutual = (table[w] ?? []).some(x => x === altForm || stemToken(x) === stem)
      if (!isMutual)
        continue
      const s = stemToken(w)
      const score = Math.max(0.72, 0.82 - rank * 0.025)
      if (score > (map.get(s) ?? 0))
        map.set(s, score)
    }
  }

  cache.set(cacheKey, map)
  return map
}

function scoreNameMatchesForQuery(
  nameIndex: NameIndex,
  queryName: string,
  aliasIndex: AliasIndex | null,
  minNameScore: number,
  excludeIds: ReadonlySet<string> | undefined,
  filterIds: ReadonlySet<string> | undefined,
  outScores: Map<string, number>,
): void {
  const q = parseIconName(queryName)
  if (q.core.length === 0)
    return

  const qSynMaps = q.core.map((w, i) => getSynonymStems(w, q.coreStems[i] ?? stemToken(w), aliasIndex))

  const candidateIds = new Set<string>()
  for (let i = 0; i < qSynMaps.length; i++) {
    for (const stem of qSynMaps[i].keys()) {
      const ids = nameIndex.inverted.get(stem)
      if (!ids)
        continue
      for (let j = 0; j < ids.length; j++) {
        const id = ids[j]
        if (id === queryName)
          continue
        if (excludeIds?.has(id))
          continue
        if (filterIds && !filterIds.has(id))
          continue
        candidateIds.add(id)
      }
    }
  }

  const qModSet = new Set(q.modStems)
  for (const id of candidateIds) {
    const c = nameIndex.parsed.get(id)
    if (!c || c.coreStems.length === 0)
      continue

    let qSum = 0
    const matchedC = new Map<string, number>()
    let primaryMatch = false

    for (let i = 0; i < qSynMaps.length; i++) {
      const synMap = qSynMaps[i]
      let best = 0
      let bestC = ''
      for (let j = 0; j < c.coreStems.length; j++) {
        const cs = c.coreStems[j]
        const s = synMap.get(cs) ?? 0
        if (s > best) {
          best = s
          bestC = cs
          if (i === 0 && j === 0 && s >= 0.7)
            primaryMatch = true
        }
      }
      if (best > 0) {
        qSum += best
        if (best > (matchedC.get(bestC) ?? 0))
          matchedC.set(bestC, best)
      }
    }

    if (qSum === 0)
      continue

    const covQ = qSum / qSynMaps.length
    let cSum = 0
    for (const v of matchedC.values())
      cSum += v
    const covC = cSum / c.coreStems.length
    let score = (2 * covQ * covC) / (covQ + covC)

    let sharedMods = 0
    for (let i = 0; i < c.modStems.length; i++) {
      if (qModSet.has(c.modStems[i]))
        sharedMods++
    }
    const totalMods = q.modStems.length + c.modStems.length
    const unmatchedMods = totalMods - 2 * sharedMods
    if (q.modStems.length === c.modStems.length && sharedMods === q.modStems.length)
      score = Math.min(1, score + 0.04)
    else if (sharedMods > 0)
      score = Math.min(1, score + 0.025 * (sharedMods / Math.max(q.modStems.length, c.modStems.length)))
    score -= Math.min(0.10, unmatchedMods * 0.025)
    if (primaryMatch)
      score = Math.min(1, score + 0.02)
    score = Math.max(0, Math.min(1, score))

    if (score >= minNameScore && score > (outScores.get(id) ?? 0))
      outScores.set(id, score)
  }
}

function collectNameScores(
  nameIndex: NameIndex,
  queryId: string,
  options: RelatedMatchOptions,
): Map<string, number> {
  const aliasIndex = options.aliasIndex !== undefined
    ? options.aliasIndex
    : cachedAliasIndex
  const minNameScore = options.minNameScore ?? DEFAULT_MIN_NAME_SCORE
  const excludeIds = new Set<string>(options.excludeIds)
  excludeIds.add(queryId)

  const scores = new Map<string, number>()
  const names = options.extraQueryNames?.length
    ? Array.from(new Set([queryId, ...options.extraQueryNames]))
    : [queryId]
  for (const name of names) {
    scoreNameMatchesForQuery(
      nameIndex,
      name,
      aliasIndex,
      minNameScore,
      excludeIds,
      options.filterIds,
      scores,
    )
  }
  return scores
}

/**
 * Find related icons using icon name structure and semantic aliases alone,
 * preserving per-dimension score breakdown.
 */
export function matchRelatedByNameDetailed(
  idsOrIndex: readonly string[] | NameIndex,
  queryId: string,
  options: RelatedMatchOptions = {},
): RelatedIconDetail[] {
  const limit = options.limit ?? 20
  const nameIndex = Array.isArray(idsOrIndex)
    ? getNameIndexForIds(idsOrIndex)
    : idsOrIndex as NameIndex
  const scores = collectNameScores(nameIndex, queryId, options)
  const matches: RelatedIconDetail[] = []
  for (const [id, score] of scores) {
    matches.push({
      id,
      score,
      semanticScore: score,
      visualScore: 0,
      kind: 'semantic',
    })
  }
  matches.sort((a, b) => b.score - a.score)
  return matches.slice(0, limit)
}

/**
 * Find related icons using icon name structure and semantic aliases alone (no visual index required).
 */
export function matchRelatedByName(
  idsOrIndex: readonly string[] | NameIndex,
  queryId: string,
  options: RelatedMatchOptions = {},
): SketchMatch[] {
  return matchRelatedByNameDetailed(idsOrIndex, queryId, options)
    .map(({ id, score }) => ({ id, score }))
}

function classifyRelationKind(semanticScore: number, visualScore: number): RelationKind {
  if (semanticScore >= 0.45 && visualScore >= 0.56)
    return 'both'
  if (semanticScore > 0)
    return 'semantic'
  return 'visual'
}

function fuseVisualAndNameDetailed(
  nameScores: Map<string, number>,
  visualTop: SketchMatch[],
  scoreMissingVisual: ((missingIds: ReadonlySet<string>) => SketchMatch[]) | null,
  limit: number,
): RelatedIconDetail[] {
  const topName = Array.from(nameScores.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, Math.max(limit * 3, MAX_NAME_CANDIDATES_FOR_VISUAL_RESCORE))

  const visualMap = new Map<string, number>()
  for (let i = 0; i < visualTop.length; i++)
    visualMap.set(visualTop[i].id, visualTop[i].score)

  if (scoreMissingVisual) {
    const missingVisual = new Set<string>()
    for (let i = 0; i < topName.length; i++) {
      const id = topName[i][0]
      if (!visualMap.has(id))
        missingVisual.add(id)
    }
    if (missingVisual.size > 0) {
      const extra = scoreMissingVisual(missingVisual)
      for (let i = 0; i < extra.length; i++)
        visualMap.set(extra[i].id, extra[i].score)
    }
  }

  const allIds = new Set<string>()
  for (const id of visualMap.keys())
    allIds.add(id)
  for (let i = 0; i < topName.length; i++)
    allIds.add(topName[i][0])

  const fused: RelatedIconDetail[] = []
  for (const id of allIds) {
    const semanticScore = nameScores.get(id) ?? 0
    const visualScore = visualMap.get(id) ?? 0
    const score = semanticScore > 0
      ? NAME_WEIGHT * semanticScore + VISUAL_WEIGHT_WITH_NAME * visualScore
      : VISUAL_ONLY_WEIGHT * visualScore
    fused.push({
      id,
      score,
      semanticScore,
      visualScore,
      kind: classifyRelationKind(semanticScore, visualScore),
    })
  }
  fused.sort((a, b) => b.score - a.score)
  return fused.slice(0, limit)
}

function fuseVisualAndName(
  nameScores: Map<string, number>,
  visualTop: SketchMatch[],
  scoreMissingVisual: (missingIds: ReadonlySet<string>) => SketchMatch[],
  limit: number,
): SketchMatch[] {
  return fuseVisualAndNameDetailed(nameScores, visualTop, scoreMissingVisual, limit)
    .map(({ id, score }) => ({ id, score }))
}

/**
 * Find related icons inside a `SketchIndex` with full semantic/visual score breakdown
 * and relation kind classification (`both`, `semantic`, or `visual`).
 */
export function findRelatedIconsDetailed(
  index: SketchIndex,
  iconId: string,
  options: RelatedMatchOptions = {},
): RelatedIconDetail[] {
  const limit = options.limit ?? 20
  const mode = options.relationMode ?? 'all'
  const nameIndex = getNameIndexForSketch(index)

  if (mode === 'semantic')
    return matchRelatedByNameDetailed(nameIndex, iconId, options)

  const minVisualScore = options.minVisualScore ?? (mode === 'visual'
    ? 0.45
    : DEFAULT_MIN_VISUAL_SCORE)
  const visualTop = matchById(index, iconId, {
    limit: Math.max(limit * 2, 40),
    minScore: minVisualScore,
    filterIds: options.filterIds,
    excludeIds: options.excludeIds,
  })

  if (mode === 'visual') {
    const topVisual = visualTop.slice(0, limit)
    if (!topVisual.length)
      return []
    const topVisualIds = new Set(topVisual.map(v => v.id))
    const nameScores = collectNameScores(nameIndex, iconId, {
      ...options,
      filterIds: topVisualIds,
    })
    return topVisual.map(({ id, score }) => {
      const semanticScore = nameScores.get(id) ?? 0
      return {
        id,
        score,
        semanticScore,
        visualScore: score,
        kind: classifyRelationKind(semanticScore, score),
      }
    })
  }

  const nameScores = collectNameScores(nameIndex, iconId, options)
  return fuseVisualAndNameDetailed(
    nameScores,
    visualTop,
    options.skipVisualRescore
      ? null
      : missingIds => matchById(index, iconId, {
        filterIds: missingIds,
        excludeIds: options.excludeIds,
        limit: missingIds.size,
      }),
    limit,
  )
}

/**
 * Find related icons inside a `SketchIndex` by combining visual similarity (`matchById`),
 * structural name matching, and semantic aliases.
 */
export function findRelatedIconsInIndex(
  index: SketchIndex,
  iconId: string,
  options: RelatedMatchOptions = {},
): SketchMatch[] {
  const limit = options.limit ?? 20
  const minVisualScore = options.minVisualScore ?? DEFAULT_MIN_VISUAL_SCORE
  const nameIndex = getNameIndexForSketch(index)
  const nameScores = collectNameScores(nameIndex, iconId, options)

  const visualTop = matchById(index, iconId, {
    limit: Math.max(limit * 2, 40),
    minScore: minVisualScore,
    filterIds: options.filterIds,
    excludeIds: options.excludeIds,
  })

  return fuseVisualAndName(
    nameScores,
    visualTop,
    missingIds => matchById(index, iconId, {
      filterIds: missingIds,
      excludeIds: options.excludeIds,
      limit: missingIds.size,
    }),
    limit,
  )
}

/**
 * Find related icons inside a `SketchIndex` using a prepared visual query (or SVG input)
 * combined with structural name matching and semantic aliases.
 */
export function findRelatedIconsWithQuery(
  index: SketchIndex,
  iconId: string,
  query: MatchQuery,
  options: RelatedMatchOptions = {},
): SketchMatch[] {
  const limit = options.limit ?? 20
  const minVisualScore = options.minVisualScore ?? DEFAULT_MIN_VISUAL_SCORE
  const nameIndex = getNameIndexForSketch(index)
  const nameScores = collectNameScores(nameIndex, iconId, options)

  const visualTop = match(index, query, {
    limit: Math.max(limit * 2, 40),
    minScore: minVisualScore,
    filterIds: options.filterIds,
    excludeIds: options.excludeIds,
  })

  return fuseVisualAndName(
    nameScores,
    visualTop,
    missingIds => match(index, query, {
      filterIds: missingIds,
      excludeIds: options.excludeIds,
      limit: missingIds.size,
    }),
    limit,
  )
}
