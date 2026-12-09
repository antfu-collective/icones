import type {
  BuildIndexOptions,
  IconifyJSONLike,
  IconSvgInput,
  MatchOptions,
  PreparedQuery,
  RasterBitmap,
  ResolvedIconifyIcon,
  SketchAlgorithm,
  SketchIndex,
  SketchMatch,
  Stroke,
} from './types'
import { ALGORITHM_DIMS, computeDescriptor, quantizeVector } from './descriptors'
import {
  extractContours,
  mirrorBitmapHorizontal,
  mirrorBitmapVertical,
  normalizeBitmap,
  rasterizeStrokes,
  rotateBitmap90CW,
} from './preprocess'
import { rasterizeIconSvg } from './svg-rasterizer'

const POPCOUNT_BYTE = new Uint8Array(256)
for (let i = 0; i < 256; i++)
  POPCOUNT_BYTE[i] = POPCOUNT_BYTE[i >> 1] + (i & 1)

const idLookupCache = new WeakMap<SketchIndex, Map<string, number>>()

/**
 * Look up the numeric position of an icon ID in a SketchIndex in O(1) amortized time
 * using a lazily populated WeakMap cache.
 */
export function getIconIndex(index: SketchIndex, id: string): number {
  let map = idLookupCache.get(index)
  if (!map) {
    map = new Map<string, number>()
    const ids = index.ids
    for (let i = 0; i < ids.length; i++)
      map.set(ids[i], i)
    idLookupCache.set(index, map)
  }
  return map.get(id) ?? -1
}

function prepareBitmap(
  raw: RasterBitmap,
  useContours: boolean,
  normBuf?: Float32Array,
  contourBuf?: Float32Array,
): RasterBitmap {
  const normalized = normalizeBitmap(raw, 32, normBuf)
  return useContours
    ? extractContours(normalized, 0.08, contourBuf)
    : normalized
}

/**
 * Apply optional Iconify-style flip and 90-degree rotation transforms to a bitmap.
 */
export function applyBitmapTransforms(
  bitmap: RasterBitmap,
  transforms: { hFlip?: boolean, vFlip?: boolean, rotate?: number },
): RasterBitmap {
  let out = bitmap
  if (transforms.hFlip)
    out = mirrorBitmapHorizontal(out)
  if (transforms.vFlip)
    out = mirrorBitmapVertical(out)
  const rot = ((transforms.rotate ?? 0) % 4 + 4) % 4
  for (let i = 0; i < rot; i++)
    out = rotateBitmap90CW(out)
  return out
}

/**
 * Resolve an icon name (including alias chains and alias transforms) from an IconifyJSON icon set.
 */
export function resolveIconifyIcon(
  set: IconifyJSONLike,
  name: string,
  options: { includePrefix?: boolean } = {},
): ResolvedIconifyIcon | null {
  let resolvedName = name
  let hFlip = false
  let vFlip = false
  let rotate = 0
  const seen = new Set<string>()

  while (!set.icons[resolvedName] && set.aliases?.[resolvedName] && !seen.has(resolvedName)) {
    seen.add(resolvedName)
    const alias = set.aliases[resolvedName]
    if (alias.hFlip)
      hFlip = !hFlip
    if (alias.vFlip)
      vFlip = !vFlip
    if (alias.rotate)
      rotate = (rotate + alias.rotate) % 4
    resolvedName = alias.parent
  }

  const entry = set.icons[resolvedName]
  if (!entry)
    return null

  const defaultHeight = set.height ?? set.width ?? 16
  const defaultWidth = set.width ?? defaultHeight
  const normalizedRotate = ((rotate % 4) + 4) % 4
  const includePrefix = options.includePrefix ?? true
  return {
    canonicalName: resolvedName,
    icon: {
      id: includePrefix
        ? `${set.prefix}:${name}`
        : name,
      body: entry.body,
      width: entry.width ?? defaultWidth,
      height: entry.height ?? defaultHeight,
      left: entry.left ?? set.left ?? 0,
      top: entry.top ?? set.top ?? 0,
    },
    hasTransform: hFlip || vFlip || normalizedRotate !== 0,
    hFlip,
    vFlip,
    rotate: normalizedRotate,
  }
}

/**
 * Build a searchable SketchIndex from a list of icon SVG definitions.
 */
export function buildIndexFromIcons(
  icons: readonly IconSvgInput[],
  options: BuildIndexOptions = {},
): SketchIndex {
  const algorithm: SketchAlgorithm = options.algorithm ?? 'hybrid'
  const useContours = options.extractContours ?? true
  const dims = ALGORITHM_DIMS[algorithm]
  const count = icons.length
  const ids: string[] = Array.from({ length: count })

  const rawBuf = new Float32Array(32 * 32)
  const normBuf = new Float32Array(32 * 32)
  const contourBuf = useContours
    ? new Float32Array(32 * 32)
    : undefined

  if (algorithm === 'dhash') {
    const vectors = new Uint8Array(count * dims)
    const hashBuf = new Uint8Array(dims)
    for (let i = 0; i < count; i++) {
      const icon = icons[i]
      ids[i] = icon.id
      const bmp = prepareBitmap(rasterizeIconSvg(icon, 32, rawBuf), useContours, normBuf, contourBuf)
      const hash = computeDescriptor(bmp, 'dhash', hashBuf) as Uint8Array
      vectors.set(hash, i * dims)
      if (options.onProgress && (i & 255) === 255)
        options.onProgress(i + 1, count)
    }
    options.onProgress?.(count, count)
    return { algorithm, dims, ids, vectors }
  }

  const vectors = new Int8Array(count * dims)
  const norms = new Float32Array(count)
  const descBuf = new Float32Array(dims)
  for (let i = 0; i < count; i++) {
    const icon = icons[i]
    ids[i] = icon.id
    const bmp = prepareBitmap(rasterizeIconSvg(icon, 32, rawBuf), useContours, normBuf, contourBuf)
    const vec = computeDescriptor(bmp, algorithm, descBuf) as Float32Array
    norms[i] = quantizeVector(vec, vectors, i * dims)
    if (options.onProgress && (i & 255) === 255)
      options.onProgress(i + 1, count)
  }
  options.onProgress?.(count, count)
  return { algorithm, dims, ids, vectors, norms }
}

/**
 * Build a SketchIndex directly from an IconifyJSON icon set object.
 */
export function buildIndexFromIconifyJSON(
  set: IconifyJSONLike,
  options: BuildIndexOptions & { includePrefix?: boolean } = {},
): SketchIndex {
  const includePrefix = options.includePrefix ?? false
  const defaultHeight = set.height ?? set.width ?? 16
  const defaultWidth = set.width ?? defaultHeight
  const defaultLeft = set.left ?? 0
  const defaultTop = set.top ?? 0

  const icons: IconSvgInput[] = Object.entries(set.icons).map(([name, icon]) => ({
    id: includePrefix
      ? `${set.prefix}:${name}`
      : name,
    body: icon.body,
    width: icon.width ?? defaultWidth,
    height: icon.height ?? defaultHeight,
    left: icon.left ?? defaultLeft,
    top: icon.top ?? defaultTop,
  }))

  return buildIndexFromIcons(icons, options)
}

function buildQueryVariants(base: RasterBitmap, mirror: boolean, rotate: boolean): RasterBitmap[] {
  const variants: RasterBitmap[] = [base]
  if (rotate) {
    const r90 = rotateBitmap90CW(base)
    const r180 = rotateBitmap90CW(r90)
    const r270 = rotateBitmap90CW(r180)
    variants.push(r90, r180, r270)
  }
  if (mirror) {
    const len = variants.length
    for (let i = 0; i < len; i++)
      variants.push(mirrorBitmapHorizontal(variants[i]))
  }
  return variants
}

/**
 * Precompute quantized query descriptor(s) from a bitmap so the same query
 * can be scored across multiple indexes or progressive chunks without re-extracting features.
 */
export function prepareBitmapQuery(
  bitmap: RasterBitmap,
  algorithm: SketchAlgorithm,
  options: Pick<MatchOptions, 'mirror' | 'rotate'> = {},
): PreparedQuery {
  const dims = ALGORITHM_DIMS[algorithm]
  const prepared = prepareBitmap(bitmap, true)
  const variants = buildQueryVariants(prepared, options.mirror ?? false, options.rotate ?? false)
  const variantCount = variants.length

  if (algorithm === 'dhash') {
    const vectors = new Uint8Array(variantCount * dims)
    for (let v = 0; v < variantCount; v++) {
      const hash = computeDescriptor(variants[v], 'dhash') as Uint8Array
      vectors.set(hash, v * dims)
    }
    return {
      algorithm,
      dims,
      variantCount,
      vectors,
    }
  }

  const vectors = new Int8Array(variantCount * dims)
  const norms = new Float32Array(variantCount)
  for (let v = 0; v < variantCount; v++) {
    const desc = computeDescriptor(variants[v], algorithm) as Float32Array
    norms[v] = quantizeVector(desc, vectors, v * dims)
  }
  return {
    algorithm,
    dims,
    variantCount,
    vectors,
    norms,
  }
}

/**
 * Precompute quantized query descriptor(s) from freehand strokes.
 */
export function prepareStrokeQuery(
  strokes: readonly Stroke[],
  algorithm: SketchAlgorithm,
  options: Pick<MatchOptions, 'mirror' | 'rotate'> = {},
): PreparedQuery | null {
  if (!strokes.length || !strokes.some(s => s.points.length > 0))
    return null
  const bmp = rasterizeStrokes(strokes, 32)
  return prepareBitmapQuery(bmp, algorithm, options)
}

/**
 * Precompute quantized query descriptor(s) from an SVG icon definition.
 */
export function prepareIconQuery(
  icon: IconSvgInput,
  algorithm: SketchAlgorithm,
  options: Pick<MatchOptions, 'mirror' | 'rotate'> & { hFlip?: boolean, vFlip?: boolean, iconRotate?: number } = {},
): PreparedQuery {
  let bmp = rasterizeIconSvg(icon, 32)
  if (options.hFlip || options.vFlip || options.iconRotate) {
    bmp = applyBitmapTransforms(bmp, {
      hFlip: options.hFlip,
      vFlip: options.vFlip,
      rotate: options.iconRotate,
    })
  }
  return prepareBitmapQuery(bmp, algorithm, options)
}

/**
 * Extract a precomputed `PreparedQuery` directly from an icon already present in `index`
 * (zero rasterization or descriptor computation).
 */
export function prepareIdQuery(
  indexOrIndexes: SketchIndex | readonly SketchIndex[],
  id: string,
): PreparedQuery | null {
  const indexes = Array.isArray(indexOrIndexes)
    ? indexOrIndexes as readonly SketchIndex[]
    : [indexOrIndexes as SketchIndex]

  for (let c = 0; c < indexes.length; c++) {
    const idx = indexes[c]
    const pos = getIconIndex(idx, id)
    if (pos < 0)
      continue
    const dims = idx.dims
    const base = pos * dims
    if (idx.algorithm === 'dhash') {
      const vectors = new Uint8Array(dims)
      vectors.set((idx.vectors as Uint8Array).subarray(base, base + dims))
      return {
        algorithm: idx.algorithm,
        dims,
        variantCount: 1,
        vectors,
      }
    }
    const vectors = new Int8Array(dims)
    vectors.set((idx.vectors as Int8Array).subarray(base, base + dims))
    const norms = new Float32Array(1)
    norms[0] = idx.norms ? idx.norms[pos] : 0
    return {
      algorithm: idx.algorithm,
      dims,
      variantCount: 1,
      vectors,
      norms,
    }
  }
  return null
}

function insertTopK(
  top: SketchMatch[],
  limit: number,
  id: string,
  score: number,
): number {
  const len = top.length
  if (len < limit) {
    top.push({ id, score })
    if (len + 1 === limit) {
      top.sort((a, b) => b.score - a.score)
      return top[limit - 1].score
    }
    return -Infinity
  }

  let pos = limit - 1
  while (pos > 0 && top[pos - 1].score < score) {
    top[pos] = top[pos - 1]
    pos--
  }
  top[pos] = { id, score }
  return top[limit - 1].score
}

function scoreIndexDHash(
  index: SketchIndex,
  query: PreparedQuery,
  top: SketchMatch[],
  limit: number,
  minTopScoreRef: { value: number },
  filterIds: ReadonlySet<string> | undefined,
  excludeIds: ReadonlySet<string> | undefined,
  excludeSelfId: string | undefined,
): void {
  const ids = index.ids
  const count = ids.length
  const dims = index.dims
  const vecs = index.vectors as Uint8Array
  const qVecs = query.vectors as Uint8Array
  const variantCount = query.variantCount
  const invBits = 1 / (dims * 8)

  if (variantCount === 1) {
    for (let i = 0; i < count; i++) {
      const id = ids[i]
      if (id === excludeSelfId)
        continue
      if (excludeIds && excludeIds.has(id))
        continue
      if (filterIds && !filterIds.has(id))
        continue
      const base = i * dims
      let diff = 0
      for (let j = 0; j < dims; j++)
        diff += POPCOUNT_BYTE[qVecs[j] ^ vecs[base + j]]
      const sim = 1 - diff * invBits
      if (sim > minTopScoreRef.value) {
        const nextMin = insertTopK(top, limit, id, sim)
        if (nextMin > minTopScoreRef.value)
          minTopScoreRef.value = nextMin
      }
    }
    return
  }

  for (let i = 0; i < count; i++) {
    const id = ids[i]
    if (id === excludeSelfId)
      continue
    if (excludeIds && excludeIds.has(id))
      continue
    if (filterIds && !filterIds.has(id))
      continue
    const base = i * dims
    let bestDiff = dims * 8 + 1
    for (let v = 0; v < variantCount; v++) {
      const qBase = v * dims
      let diff = 0
      for (let j = 0; j < dims; j++)
        diff += POPCOUNT_BYTE[qVecs[qBase + j] ^ vecs[base + j]]
      if (diff < bestDiff)
        bestDiff = diff
    }
    const sim = 1 - bestDiff * invBits
    if (sim > minTopScoreRef.value) {
      const nextMin = insertTopK(top, limit, id, sim)
      if (nextMin > minTopScoreRef.value)
        minTopScoreRef.value = nextMin
    }
  }
}

function scoreIndexVectors(
  index: SketchIndex,
  query: PreparedQuery,
  top: SketchMatch[],
  limit: number,
  minTopScoreRef: { value: number },
  filterIds: ReadonlySet<string> | undefined,
  excludeIds: ReadonlySet<string> | undefined,
  excludeSelfId: string | undefined,
): void {
  const ids = index.ids
  const count = ids.length
  const dims = index.dims
  const dims4 = dims & ~3
  const vecs = index.vectors as Int8Array
  const norms = index.norms!
  const qVecs = query.vectors as Int8Array
  const qNorms = query.norms!
  const variantCount = query.variantCount

  if (variantCount === 1) {
    const qNorm = qNorms[0]
    if (qNorm < 1e-8)
      return
    const invQNorm = 1 / qNorm
    let minCos = minTopScoreRef.value > -Infinity
      ? minTopScoreRef.value * 2 - 1
      : -Infinity

    const hasFilters = Boolean(filterIds || excludeIds || excludeSelfId)
    const dims8 = dims & ~7

    for (let i = 0; i < count; i++) {
      if (hasFilters) {
        const id = ids[i]
        if (id === excludeSelfId)
          continue
        if (excludeIds && excludeIds.has(id))
          continue
        if (filterIds && !filterIds.has(id))
          continue
      }
      const norm = norms[i]
      if (norm < 1e-8)
        continue
      const base = i * dims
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

      const cos = (dot * invQNorm) / norm
      if (cos > minCos) {
        const sim = (cos + 1) * 0.5
        const nextMin = insertTopK(top, limit, ids[i], sim)
        if (nextMin > minTopScoreRef.value) {
          minTopScoreRef.value = nextMin
          minCos = nextMin * 2 - 1
        }
      }
    }
    return
  }

  // Multi-variant cache-friendly loop: keep each icon's vector hot in L1 while testing all variants
  const invQNorms = new Float32Array(variantCount)
  for (let v = 0; v < variantCount; v++) {
    invQNorms[v] = qNorms[v] > 1e-8
      ? 1 / qNorms[v]
      : 0
  }

  let minCos = minTopScoreRef.value > -Infinity
    ? minTopScoreRef.value * 2 - 1
    : -Infinity

  for (let i = 0; i < count; i++) {
    const id = ids[i]
    if (id === excludeSelfId)
      continue
    if (excludeIds && excludeIds.has(id))
      continue
    if (filterIds && !filterIds.has(id))
      continue
    const norm = norms[i]
    if (norm < 1e-8)
      continue
    const invNorm = 1 / norm
    const base = i * dims
    let bestCos = -Infinity

    for (let v = 0; v < variantCount; v++) {
      const invQ = invQNorms[v]
      if (invQ === 0)
        continue
      const qBase = v * dims
      let dot = 0
      let j = 0
      for (; j < dims4; j += 4) {
        dot += qVecs[qBase + j] * vecs[base + j]
          + qVecs[qBase + j + 1] * vecs[base + j + 1]
          + qVecs[qBase + j + 2] * vecs[base + j + 2]
          + qVecs[qBase + j + 3] * vecs[base + j + 3]
      }
      for (; j < dims; j++)
        dot += qVecs[qBase + j] * vecs[base + j]

      const cos = dot * invQ * invNorm
      if (cos > bestCos)
        bestCos = cos
    }

    if (bestCos > minCos) {
      const sim = (bestCos + 1) * 0.5
      const nextMin = insertTopK(top, limit, id, sim)
      if (nextMin > minTopScoreRef.value) {
        minTopScoreRef.value = nextMin
        minCos = nextMin * 2 - 1
      }
    }
  }
}

/**
 * Score a `PreparedQuery` against one SketchIndex or a list of SketchIndexes without merging them.
 */
export function matchPrepared(
  indexOrIndexes: SketchIndex | readonly SketchIndex[],
  query: PreparedQuery,
  options: Pick<MatchOptions, 'limit' | 'minScore' | 'filterIds' | 'excludeIds'> & { excludeSelfId?: string } = {},
): SketchMatch[] {
  const indexes = Array.isArray(indexOrIndexes)
    ? indexOrIndexes as readonly SketchIndex[]
    : [indexOrIndexes as SketchIndex]

  let totalCount = 0
  for (let c = 0; c < indexes.length; c++)
    totalCount += indexes[c].ids.length
  if (totalCount === 0)
    return []

  const limit = Math.min(options.limit ?? 60, totalCount)
  if (limit <= 0)
    return []

  const top: SketchMatch[] = []
  const minTopScoreRef = { value: options.minScore ?? -Infinity }

  for (let c = 0; c < indexes.length; c++) {
    const idx = indexes[c]
    if (idx.ids.length === 0)
      continue
    if (idx.algorithm !== query.algorithm || idx.dims !== query.dims)
      throw new Error(`Query algorithm (${query.algorithm}) does not match index (${idx.algorithm})`)
    if (idx.algorithm === 'dhash') {
      scoreIndexDHash(idx, query, top, limit, minTopScoreRef, options.filterIds, options.excludeIds, options.excludeSelfId)
    }
    else {
      scoreIndexVectors(idx, query, top, limit, minTopScoreRef, options.filterIds, options.excludeIds, options.excludeSelfId)
    }
  }

  if (top.length < limit)
    top.sort((a, b) => b.score - a.score)

  return top
}

/**
 * Merge two sorted match lists into a single top-`limit` list, deduplicating by ID
 * and keeping the highest score per ID.
 */
export function mergeMatches(
  a: readonly SketchMatch[],
  b: readonly SketchMatch[],
  limit: number,
): SketchMatch[] {
  if (!a.length)
    return b.slice(0, limit)
  if (!b.length)
    return a.slice(0, limit)

  const out: SketchMatch[] = []
  const seen = new Set<string>()
  let ia = 0
  let ib = 0

  while (out.length < limit && (ia < a.length || ib < b.length)) {
    const pickA = ib >= b.length || (ia < a.length && a[ia].score >= b[ib].score)
    const item = pickA
      ? a[ia++]
      : b[ib++]
    if (seen.has(item.id))
      continue
    seen.add(item.id)
    out.push(item)
  }

  return out
}

function getAlgorithmFromTarget(indexOrIndexes: SketchIndex | readonly SketchIndex[]): SketchAlgorithm | null {
  if (Array.isArray(indexOrIndexes)) {
    return indexOrIndexes.length > 0
      ? indexOrIndexes[0].algorithm
      : null
  }
  return (indexOrIndexes as SketchIndex).algorithm
}

/**
 * Match a normalized (or raw) bitmap against one or more SketchIndexes.
 */
export function matchBitmap(
  indexOrIndexes: SketchIndex | readonly SketchIndex[],
  bitmap: RasterBitmap,
  options: MatchOptions = {},
): SketchMatch[] {
  const algorithm = getAlgorithmFromTarget(indexOrIndexes)
  if (!algorithm)
    return []
  const query = prepareBitmapQuery(bitmap, algorithm, {
    mirror: options.mirror,
    rotate: options.rotate,
  })
  return matchPrepared(indexOrIndexes, query, options)
}

/**
 * Find the closest icons to an icon already present in `indexOrIndexes` by comparing its
 * precomputed descriptor vector directly (no SVG re-rasterization, excludes self).
 */
export function matchById(
  indexOrIndexes: SketchIndex | readonly SketchIndex[],
  id: string,
  options: Pick<MatchOptions, 'limit' | 'minScore' | 'filterIds' | 'excludeIds'> = {},
): SketchMatch[] {
  const query = prepareIdQuery(indexOrIndexes, id)
  if (!query)
    return []
  return matchPrepared(indexOrIndexes, query, {
    limit: options.limit ?? 12,
    minScore: options.minScore,
    filterIds: options.filterIds,
    excludeIds: options.excludeIds,
    excludeSelfId: id,
  })
}

/**
 * Match freehand user strokes against one or more SketchIndexes.
 */
export function matchStrokes(
  indexOrIndexes: SketchIndex | readonly SketchIndex[],
  strokes: readonly Stroke[],
  options: MatchOptions = {},
): SketchMatch[] {
  const algorithm = getAlgorithmFromTarget(indexOrIndexes)
  if (!algorithm)
    return []
  const query = prepareStrokeQuery(strokes, algorithm, {
    mirror: options.mirror,
    rotate: options.rotate,
  })
  if (!query)
    return []
  return matchPrepared(indexOrIndexes, query, options)
}

/**
 * Match an SVG icon against one or more SketchIndexes (for "find visually similar icons").
 */
export function matchIcon(
  indexOrIndexes: SketchIndex | readonly SketchIndex[],
  icon: IconSvgInput,
  options: MatchOptions = {},
): SketchMatch[] {
  const algorithm = getAlgorithmFromTarget(indexOrIndexes)
  if (!algorithm)
    return []
  const query = prepareIconQuery(icon, algorithm, {
    mirror: options.mirror,
    rotate: options.rotate,
  })
  return matchPrepared(indexOrIndexes, query, options)
}

/**
 * Create a new SketchIndex keeping only icons where `predicate(id, i)` returns true.
 */
export function filterIndex(
  index: SketchIndex,
  predicate: (id: string, idx: number) => boolean,
): SketchIndex {
  const keptIndices: number[] = []
  for (let i = 0; i < index.ids.length; i++) {
    if (predicate(index.ids[i], i))
      keptIndices.push(i)
  }

  if (keptIndices.length === index.ids.length)
    return index

  const { dims, algorithm } = index
  const ids = keptIndices.map(i => index.ids[i])

  if (index.vectors instanceof Uint8Array) {
    const vectors = new Uint8Array(keptIndices.length * dims)
    for (let k = 0; k < keptIndices.length; k++) {
      const src = keptIndices[k] * dims
      vectors.set(index.vectors.subarray(src, src + dims), k * dims)
    }
    return { algorithm, dims, ids, vectors }
  }

  const vectors = new Int8Array(keptIndices.length * dims)
  const norms = index.norms
    ? new Float32Array(keptIndices.length)
    : undefined
  for (let k = 0; k < keptIndices.length; k++) {
    const srcIdx = keptIndices[k]
    const src = srcIdx * dims
    vectors.set(index.vectors.subarray(src, src + dims), k * dims)
    if (norms && index.norms)
      norms[k] = index.norms[srcIdx]
  }
  return { algorithm, dims, ids, vectors, norms }
}

/**
 * Merge multiple SketchIndexes of the same algorithm into one unified index.
 */
export function mergeIndexes(indexes: readonly SketchIndex[]): SketchIndex {
  if (!indexes.length)
    throw new Error('Cannot merge empty index list')

  const algorithm = indexes[0].algorithm
  const dims = indexes[0].dims
  let totalCount = 0
  for (const idx of indexes) {
    if (idx.algorithm !== algorithm || idx.dims !== dims)
      throw new Error('All indexes must share the same algorithm and dimensions')
    totalCount += idx.ids.length
  }

  const ids: string[] = Array.from({ length: totalCount })
  if (algorithm === 'dhash') {
    const vectors = new Uint8Array(totalCount * dims)
    let idOffset = 0
    for (const idx of indexes) {
      for (let i = 0; i < idx.ids.length; i++)
        ids[idOffset + i] = idx.ids[i]
      vectors.set(idx.vectors as Uint8Array, idOffset * dims)
      idOffset += idx.ids.length
    }
    return { algorithm, dims, ids, vectors }
  }

  const vectors = new Int8Array(totalCount * dims)
  const norms = new Float32Array(totalCount)
  let iconOffset = 0
  for (const idx of indexes) {
    for (let i = 0; i < idx.ids.length; i++)
      ids[iconOffset + i] = idx.ids[i]
    vectors.set(idx.vectors as Int8Array, iconOffset * dims)
    if (idx.norms)
      norms.set(idx.norms, iconOffset)
    iconOffset += idx.ids.length
  }
  return { algorithm, dims, ids, vectors, norms }
}
