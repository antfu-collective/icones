export type SearchGroupId = '95' | '90' | '75' | '50' | '30'

export interface SearchGroupConfig {
  id: SearchGroupId
  /** Minimum normalized score in [0, 1] for this group. */
  min: number
  /** Display label for the score tier. */
  label: string
  /** Maximum number of icons displayed in this group (`Infinity` for unlimited). */
  limit: number
}

/**
 * Matches below 30% have a limit of 0 and are hidden from search results.
 */
export const SEARCH_MIN_SCORE = 0.3

/**
 * Relevance score tiers for text search and drawing search results.
 * - `>95%`: unlimited
 * - `>90%`: limited to 150
 * - `>75%`: limited to 100
 * - `>50%`: limited to 60
 * - `>30%`: limited to 30
 * - `<30%`: limit 0 (hidden)
 */
export const SEARCH_GROUPS: readonly SearchGroupConfig[] = [
  {
    id: '95',
    min: 0.95,
    label: '>95%',
    limit: Number.POSITIVE_INFINITY,
  },
  {
    id: '90',
    min: 0.9,
    label: '>90%',
    limit: 150,
  },
  {
    id: '75',
    min: 0.75,
    label: '>75%',
    limit: 100,
  },
  {
    id: '50',
    min: 0.5,
    label: '>50%',
    limit: 60,
  },
  {
    id: '30',
    min: 0.3,
    label: '>30%',
    limit: 30,
  },
] as const

export interface SearchPredictedFrom {
  from: string
  word: string
  kind: 'related' | 'correction' | 'completion'
}

export interface SearchMatchDetail {
  /** Final normalized score in [0, 1] used for ordering and grouping. */
  score: number
  /** Text search score in [0, 1] when text search is active. */
  textScore?: number
  /** Drawing similarity score in [0, 1] when drawing search is active. */
  sketchScore?: number
  /** Normalized words that matched this icon (used for highlighting). */
  matchedTerms?: readonly string[]
  /** Present when the winning text score came from a predicted word. */
  predictedFrom?: SearchPredictedFrom
}

export interface SearchResultGroup {
  id: SearchGroupId
  label: string
  min: number
  limit: number
  /** Displayed icon IDs in this tier, capped to `limit`. */
  icons: string[]
  /** Total matched icons in this tier (may exceed `icons.length` when capped). */
  total: number
}

export interface GroupedSearchResults {
  groups: SearchResultGroup[]
  /** Flattened displayed icons across all non-empty groups, highest score first. */
  icons: string[]
  /** Detailed score breakdown for every displayed icon (and matched icons). */
  scores: Map<string, SearchMatchDetail>
  /** Total matched icons >= 30% across all groups (before per-group limits). */
  totalMatched: number
}

export interface HighlightSegment {
  text: string
  match: boolean
}

export interface RichTooltipPayload {
  name: string
  terms?: readonly string[]
  score?: number
  textScore?: number
  sketchScore?: number
  predictedWord?: string
  predictedKind?: 'related' | 'correction' | 'completion'
}

export function getSearchGroupId(score: number): SearchGroupId | null {
  if (score >= 0.95)
    return '95'
  if (score >= 0.9)
    return '90'
  if (score >= 0.75)
    return '75'
  if (score >= 0.5)
    return '50'
  if (score >= SEARCH_MIN_SCORE)
    return '30'
  return null
}

/**
 * Combine text search score and drawing similarity score into a unified [0, 1] score.
 */
export function combineSearchAndSketchScores(textScore: number, sketchScore: number): number {
  return Math.max(0, Math.min(1, (textScore + sketchScore) * 0.5))
}

/**
 * Group scored matches into `>90%`, `>75%`, `>50%`, `>30%`, dropping `<30%`
 * and applying each group's display limit (`>90%` is unlimited).
 */
export function groupScoredMatches(
  entries: Iterable<[string, SearchMatchDetail]>,
  options: {
    groups?: readonly SearchGroupConfig[]
    groupTotals?: Partial<Record<SearchGroupId, number>>
    /** When true, input entries are already sorted by `score` descending. */
    presorted?: boolean
  } = {},
): GroupedSearchResults {
  const configs = options.groups ?? SEARCH_GROUPS
  const buckets = new Map<SearchGroupId, [string, SearchMatchDetail][]>()
  const counts = new Map<SearchGroupId, number>()
  for (const cfg of configs) {
    buckets.set(cfg.id, [])
    counts.set(cfg.id, 0)
  }

  for (const [id, detail] of entries) {
    if (detail.score < SEARCH_MIN_SCORE)
      continue
    const groupId = getSearchGroupId(detail.score)
    if (!groupId)
      continue
    const bucket = buckets.get(groupId)
    if (!bucket)
      continue
    counts.set(groupId, (counts.get(groupId) ?? 0) + 1)
    bucket.push([id, detail])
  }

  const groups: SearchResultGroup[] = []
  const icons: string[] = []
  const scores = new Map<string, SearchMatchDetail>()
  let totalMatched = 0

  for (const cfg of configs) {
    const bucket = buckets.get(cfg.id)!
    const count = Math.max(counts.get(cfg.id) ?? 0, options.groupTotals?.[cfg.id] ?? 0)
    totalMatched += count
    if (!bucket.length || cfg.limit <= 0)
      continue

    if (!options.presorted && bucket.length > 1)
      bucket.sort((a, b) => b[1].score - a[1].score)

    const limit = Number.isFinite(cfg.limit)
      ? Math.min(cfg.limit, bucket.length)
      : bucket.length
    const groupIcons: string[] = []
    for (let i = 0; i < limit; i++) {
      const [id, detail] = bucket[i]
      groupIcons.push(id)
      icons.push(id)
      scores.set(id, detail)
    }

    groups.push({
      id: cfg.id,
      label: cfg.label,
      min: cfg.min,
      limit: cfg.limit,
      icons: groupIcons,
      total: Math.max(count, groupIcons.length),
    })
  }

  return {
    groups,
    icons,
    scores,
    totalMatched,
  }
}

/**
 * Format a normalized [0, 1] score as a clean percentage string (e.g. `100%`, `94.2%`, `90%`).
 */
export function formatScorePercent(score: number): string {
  const clamped = Math.max(0, Math.min(1, score)) * 100
  if (clamped >= 99.95)
    return '100%'
  const fixed = clamped.toFixed(1)
  return fixed.endsWith('.0')
    ? `${fixed.slice(0, -2)}%`
    : `${fixed}%`
}

/**
 * Extract positive lowercase highlight terms from a search query string (stripping fzf operators).
 */
export function extractHighlightTerms(search: string): string[] {
  if (!search)
    return []
  const terms: string[] = []
  const seen = new Set<string>()
  for (const raw of search.trim().toLowerCase().split(/[\s|]+/)) {
    if (!raw || raw.startsWith('!'))
      continue
    const cleaned = raw.replace(/^['^]+/, '').replace(/\$+$/, '')
    if (!cleaned)
      continue
    const colon = cleaned.indexOf(':')
    const piece = colon >= 0
      ? cleaned.slice(colon + 1)
      : cleaned
    for (const part of piece.split('-')) {
      if (part && !seen.has(part)) {
        seen.add(part)
        terms.push(part)
      }
    }
  }
  return terms
}

/**
 * Split `text` into matched and unmatched segments for case-insensitive multi-term highlighting.
 * When `text` includes a `prefix:`, highlighting focuses on the icon name portion unless the term matches the prefix.
 */
export function splitHighlightSegments(
  text: string,
  terms: readonly string[],
): HighlightSegment[] {
  if (!text || !terms.length) {
    return [
      { text, match: false },
    ]
  }

  const lower = text.toLowerCase()
  const colon = text.indexOf(':')
  const searchStart = colon >= 0
    ? colon + 1
    : 0
  const spans: [number, number][] = []

  for (const raw of terms) {
    const term = raw.toLowerCase()
    if (!term)
      continue
    let pos = lower.indexOf(term, searchStart)
    if (pos < 0 && searchStart > 0)
      pos = lower.indexOf(term, 0)
    while (pos >= 0) {
      spans.push([pos, pos + term.length])
      pos = lower.indexOf(term, pos + term.length)
    }
  }

  if (!spans.length) {
    return [
      { text, match: false },
    ]
  }

  spans.sort((a, b) => a[0] - b[0] || b[1] - a[1])
  const merged: [number, number][] = [spans[0]]
  for (let i = 1; i < spans.length; i++) {
    const [start, end] = spans[i]
    const last = merged[merged.length - 1]
    if (start <= last[1]) {
      if (end > last[1])
        last[1] = end
    }
    else {
      merged.push([start, end])
    }
  }

  const segments: HighlightSegment[] = []
  let cursor = 0
  for (const [start, end] of merged) {
    if (start > cursor) {
      segments.push({
        text: text.slice(cursor, start),
        match: false,
      })
    }
    segments.push({
      text: text.slice(start, end),
      match: true,
    })
    cursor = end
  }
  if (cursor < text.length) {
    segments.push({
      text: text.slice(cursor),
      match: false,
    })
  }

  return segments
}

export function resolveIconHighlightTerms(
  search: string,
  detail?: SearchMatchDetail,
): string[] {
  const fromQuery = extractHighlightTerms(search)
  const fromDetail = detail?.matchedTerms
  if (!fromDetail?.length)
    return fromQuery
  if (!fromQuery.length)
    return Array.from(fromDetail)
  const merged = new Set<string>(fromQuery)
  for (const t of fromDetail) {
    if (t)
      merged.add(t)
  }
  return Array.from(merged)
}

export function formatScoreBreakdown(detail: SearchMatchDetail): string {
  const parts: string[] = []
  if (detail.textScore !== undefined)
    parts.push(`Text ${formatScorePercent(detail.textScore)}`)
  if (detail.sketchScore !== undefined)
    parts.push(`Draw ${formatScorePercent(detail.sketchScore)}`)
  if (detail.predictedFrom)
    parts.push(`via "${detail.predictedFrom.word}"`)
  return parts.join(' · ')
}

export function buildRichTooltipPayload(
  name: string,
  search: string,
  detail?: SearchMatchDetail,
): RichTooltipPayload | null {
  const terms = resolveIconHighlightTerms(search, detail)
  if (!detail && !terms.length)
    return null
  const payload: RichTooltipPayload = { name }
  if (terms.length)
    payload.terms = terms
  if (detail) {
    payload.score = detail.score
    if (detail.textScore !== undefined)
      payload.textScore = detail.textScore
    if (detail.sketchScore !== undefined)
      payload.sketchScore = detail.sketchScore
    if (detail.predictedFrom) {
      payload.predictedWord = detail.predictedFrom.word
      payload.predictedKind = detail.predictedFrom.kind
    }
  }
  return payload
}

export function parseRichTooltipPayload(raw: string | undefined): RichTooltipPayload | null {
  if (!raw)
    return null
  try {
    const parsed = JSON.parse(raw) as RichTooltipPayload
    if (!parsed || typeof parsed.name !== 'string')
      return null
    return parsed
  }
  catch {
    return null
  }
}
