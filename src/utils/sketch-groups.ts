import type { SketchIndex, SketchMatch, Stroke } from 'sketch-svg-match'
import type { SearchGroupConfig, SearchGroupId } from './search-groups'
import { prepareQuery } from 'sketch-svg-match'
import { SEARCH_GROUPS, SEARCH_MIN_SCORE } from './search-groups'

export interface SketchSearchResult {
  matches: SketchMatch[]
  /** Total matched icons per score tier before per-group limits (when scored directly into groups). */
  groupTotals?: Partial<Record<SearchGroupId, number>>
}

const POPCOUNT_BYTE = new Uint8Array(256)
for (let i = 0; i < 256; i++)
  POPCOUNT_BYTE[i] = (i & 1) + POPCOUNT_BYTE[i >> 1]

function insertTopK(top: SketchMatch[], limit: number, id: string, score: number): number {
  if (top.length < limit) {
    top.push({ id, score })
    if (top.length === limit) {
      top.sort((a, b) => b.score - a.score)
      return top[limit - 1].score
    }
    return Number.NEGATIVE_INFINITY
  }
  let pos = limit - 1
  while (pos > 0 && top[pos - 1].score < score) {
    top[pos] = top[pos - 1]
    pos--
  }
  top[pos] = { id, score }
  return top[limit - 1].score
}

function dotInt8(qVecs: Int8Array, vecs: Int8Array, base: number, dims: number, dims8: number): number {
  let dot = 0
  let j = 0
  for (; j < dims8; j += 8) {
    dot += qVecs[j] * vecs[base + j]
      + qVecs[j + 1] * vecs[base + j + 1]
      + qVecs[j + 2] * vecs[base + j + 2]
      + qVecs[j + 3] * vecs[base + j + 3]
      + qVecs[j + 4] * vecs[base + j + 4]
      + qVecs[j + 5] * vecs[base + j + 5]
      + qVecs[j + 6] * vecs[base + j + 6]
      + qVecs[j + 7] * vecs[base + j + 7]
  }
  for (; j < dims; j++)
    dot += qVecs[j] * vecs[base + j]
  return dot
}

function hammingDistance(qVecs: Uint8Array, vecs: Uint8Array, base: number, dims: number): number {
  let diff = 0
  for (let j = 0; j < dims; j++)
    diff += POPCOUNT_BYTE[qVecs[j] ^ vecs[base + j]]
  return diff
}

/**
 * Match freehand sketch strokes against one or more `SketchIndex` chunks in a single pass,
 * removing the fixed global 150-icon limit and applying per-tier limits instead:
 * - `>95%`: unlimited
 * - `>90%`, `>75%`, `>50%`, `>30%`: capped to each group's configured limit
 * - `<30%`: excluded (`limit: 0`)
 *
 * When `includeBelowMinScore` is true (used alongside an active text search with `filterIds`),
 * returns all scored matches inside `filterIds` so text + drawing scores can be combined
 * accurately before final grouping.
 */
export function matchSketchByGroups(
  indexOrIndexes: SketchIndex | readonly SketchIndex[],
  strokes: readonly Stroke[],
  options: {
    filterIds?: ReadonlySet<string>
    includeBelowMinScore?: boolean
    groups?: readonly SearchGroupConfig[]
  } = {},
): SketchSearchResult {
  const indexes = Array.isArray(indexOrIndexes)
    ? indexOrIndexes
    : [indexOrIndexes]
  const first = indexes.find(idx => idx.ids.length > 0)
  if (!first)
    return { matches: [] }

  const query = prepareQuery(strokes, { algorithm: first.algorithm })
  if (!query)
    return { matches: [] }

  const filterIds = options.filterIds
  const includeAll = Boolean(options.includeBelowMinScore)

  const configs = options.groups ?? SEARCH_GROUPS
  const limit90 = configs.find(g => g.id === '90')?.limit ?? 150
  const limit75 = configs.find(g => g.id === '75')?.limit ?? 100
  const limit50 = configs.find(g => g.id === '50')?.limit ?? 60
  const limit30 = configs.find(g => g.id === '30')?.limit ?? 30

  const allMatches: SketchMatch[] = []
  const bucket95: SketchMatch[] = []
  const bucket90: SketchMatch[] = []
  const bucket75: SketchMatch[] = []
  const bucket50: SketchMatch[] = []
  const bucket30: SketchMatch[] = []
  let min90 = Number.NEGATIVE_INFINITY
  let min75 = Number.NEGATIVE_INFINITY
  let min50 = Number.NEGATIVE_INFINITY
  let min30 = Number.NEGATIVE_INFINITY
  let total95 = 0
  let total90 = 0
  let total75 = 0
  let total50 = 0
  let total30 = 0

  const record = (id: string, sim: number) => {
    if (includeAll) {
      allMatches.push({ id, score: sim })
      return
    }
    if (sim < SEARCH_MIN_SCORE)
      return
    if (sim >= 0.95) {
      total95++
      bucket95.push({ id, score: sim })
    }
    else if (sim >= 0.9) {
      total90++
      if (limit90 > 0 && sim > min90)
        min90 = insertTopK(bucket90, limit90, id, sim)
    }
    else if (sim >= 0.75) {
      total75++
      if (limit75 > 0 && sim > min75)
        min75 = insertTopK(bucket75, limit75, id, sim)
    }
    else if (sim >= 0.5) {
      total50++
      if (limit50 > 0 && sim > min50)
        min50 = insertTopK(bucket50, limit50, id, sim)
    }
    else {
      total30++
      if (limit30 > 0 && sim > min30)
        min30 = insertTopK(bucket30, limit30, id, sim)
    }
  }

  for (let c = 0; c < indexes.length; c++) {
    const idx = indexes[c]
    const count = idx.ids.length
    if (count === 0)
      continue
    if (idx.algorithm !== query.algorithm || idx.dims !== query.dims)
      continue

    const ids = idx.ids
    const dims = idx.dims

    if (idx.algorithm === 'dhash') {
      const vecs = idx.vectors as Uint8Array
      const qVecs = query.vectors as Uint8Array
      const invBits = 1 / (dims * 8)
      for (let i = 0; i < count; i++) {
        const id = ids[i]
        if (filterIds && !filterIds.has(id))
          continue
        const sim = 1 - hammingDistance(qVecs, vecs, i * dims, dims) * invBits
        record(id, sim)
      }
    }
    else {
      const vecs = idx.vectors as Int8Array
      const norms = idx.norms
      const qVecs = query.vectors as Int8Array
      const qNorm = query.norms?.[0] ?? 0
      if (!norms || qNorm < 1e-8)
        continue
      const invQNorm = 1 / qNorm
      const dims8 = dims & -8
      for (let i = 0; i < count; i++) {
        const id = ids[i]
        if (filterIds && !filterIds.has(id))
          continue
        const norm = norms[i]
        if (norm < 1e-8)
          continue
        const cos = dotInt8(qVecs, vecs, i * dims, dims, dims8) * invQNorm / norm
        const sim = (cos + 1) * 0.5
        record(id, sim)
      }
    }
  }

  if (includeAll) {
    allMatches.sort((a, b) => b.score - a.score)
    return { matches: allMatches }
  }

  bucket95.sort((a, b) => b.score - a.score)
  if (bucket90.length < limit90)
    bucket90.sort((a, b) => b.score - a.score)
  if (bucket75.length < limit75)
    bucket75.sort((a, b) => b.score - a.score)
  if (bucket50.length < limit50)
    bucket50.sort((a, b) => b.score - a.score)
  if (bucket30.length < limit30)
    bucket30.sort((a, b) => b.score - a.score)

  return {
    matches: [
      ...bucket95,
      ...bucket90,
      ...bucket75,
      ...bucket50,
      ...bucket30,
    ],
    groupTotals: {
      95: total95,
      90: total90,
      75: total75,
      50: total50,
      30: total30,
    },
  }
}
