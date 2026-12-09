import type {
  BuildIndexOptions,
  IconifyJSONLike,
  IconSvgInput,
  MatchOptions,
  RasterBitmap,
  SketchAlgorithm,
  SketchIndex,
  SketchMatch,
  Stroke,
} from './types'
import { ALGORITHM_DIMS, computeDescriptor, quantizeVector } from './descriptors'
import {
  extractContours,
  mirrorBitmapHorizontal,
  normalizeBitmap,
  rasterizeStrokes,
  rotateBitmap90CW,
} from './preprocess'
import { rasterizeIconSvg } from './svg-rasterizer'

const POPCOUNT_BYTE = new Uint8Array(256)
for (let i = 0; i < 256; i++)
  POPCOUNT_BYTE[i] = POPCOUNT_BYTE[i >> 1] + (i & 1)

function prepareBitmap(raw: RasterBitmap, useContours: boolean): RasterBitmap {
  const normalized = normalizeBitmap(raw, 32)
  return useContours
    ? extractContours(normalized)
    : normalized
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

  if (algorithm === 'dhash') {
    const vectors = new Uint8Array(count * dims)
    for (let i = 0; i < count; i++) {
      const icon = icons[i]
      ids[i] = icon.id
      const bmp = prepareBitmap(rasterizeIconSvg(icon, 32), useContours)
      const hash = computeDescriptor(bmp, 'dhash') as Uint8Array
      vectors.set(hash, i * dims)
      if (options.onProgress && (i & 255) === 255)
        options.onProgress(i + 1, count)
    }
    options.onProgress?.(count, count)
    return { algorithm, dims, ids, vectors }
  }

  const vectors = new Int8Array(count * dims)
  const norms = new Float32Array(count)
  for (let i = 0; i < count; i++) {
    const icon = icons[i]
    ids[i] = icon.id
    const bmp = prepareBitmap(rasterizeIconSvg(icon, 32), useContours)
    const vec = computeDescriptor(bmp, algorithm) as Float32Array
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
  const defaultWidth = set.width ?? 24
  const defaultHeight = set.height ?? 24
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

function scoreSingleDescriptor(
  index: SketchIndex,
  queryDesc: Float32Array | Uint8Array,
  scores: Float32Array,
  filterIds?: ReadonlySet<string>,
): void {
  const count = index.ids.length
  const dims = index.dims

  if (index.algorithm === 'dhash') {
    const q = queryDesc as Uint8Array
    const vecs = index.vectors as Uint8Array
    const totalBits = dims * 8
    const invBits = 1 / totalBits

    for (let i = 0; i < count; i++) {
      if (filterIds && !filterIds.has(index.ids[i]))
        continue
      const base = i * dims
      let diff = 0
      for (let j = 0; j < dims; j++)
        diff += POPCOUNT_BYTE[q[j] ^ vecs[base + j]]
      const sim = 1 - diff * invBits
      if (sim > scores[i])
        scores[i] = sim
    }
    return
  }

  const qFloat = queryDesc as Float32Array
  const qInt = new Int8Array(dims)
  const qNorm = quantizeVector(qFloat, qInt, 0)
  if (qNorm < 1e-8)
    return

  const vecs = index.vectors as Int8Array
  const norms = index.norms!

  for (let i = 0; i < count; i++) {
    if (filterIds && !filterIds.has(index.ids[i]))
      continue
    const norm = norms[i]
    if (norm < 1e-8)
      continue
    const base = i * dims
    let dot = 0
    for (let j = 0; j < dims; j++)
      dot += qInt[j] * vecs[base + j]
    // Cosine similarity in [-1, 1], mapped smoothly to [0, 1]
    const cos = dot / (qNorm * norm)
    const sim = (cos + 1) * 0.5
    if (sim > scores[i])
      scores[i] = sim
  }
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

function selectTopK(
  ids: readonly string[],
  scores: Float32Array,
  limit: number,
  minScore: number,
): SketchMatch[] {
  const top: SketchMatch[] = []
  let minTopScore = minScore

  for (let i = 0; i < ids.length; i++) {
    const s = scores[i]
    if (!Number.isFinite(s) || s <= minTopScore)
      continue
    if (top.length < limit) {
      top.push({ id: ids[i], score: s })
      if (top.length === limit) {
        top.sort((a, b) => b.score - a.score)
        minTopScore = top[top.length - 1].score
      }
    }
    else {
      let pos = top.length - 1
      while (pos > 0 && top[pos - 1].score < s) {
        top[pos] = top[pos - 1]
        pos--
      }
      top[pos] = { id: ids[i], score: s }
      minTopScore = top[top.length - 1].score
    }
  }

  if (top.length < limit)
    top.sort((a, b) => b.score - a.score)

  return top
}

/**
 * Match a normalized (or raw) bitmap against a SketchIndex.
 */
export function matchBitmap(
  index: SketchIndex,
  bitmap: RasterBitmap,
  options: MatchOptions = {},
): SketchMatch[] {
  const count = index.ids.length
  if (count === 0)
    return []

  const limit = Math.min(options.limit ?? 60, count)
  const minScore = options.minScore ?? -Infinity
  const prepared = prepareBitmap(bitmap, true)
  const variants = buildQueryVariants(prepared, options.mirror ?? false, options.rotate ?? false)

  const scores = new Float32Array(count)
  scores.fill(-Infinity)

  for (const variant of variants) {
    const desc = computeDescriptor(variant, index.algorithm)
    scoreSingleDescriptor(index, desc, scores, options.filterIds)
  }

  return selectTopK(index.ids, scores, limit, minScore)
}

/**
 * Find the closest icons to an icon already present in `index` by comparing its
 * precomputed descriptor vector directly (no SVG re-rasterization, excludes self).
 */
export function matchById(
  index: SketchIndex,
  id: string,
  options: Pick<MatchOptions, 'limit' | 'minScore' | 'filterIds'> = {},
): SketchMatch[] {
  const count = index.ids.length
  if (count <= 1)
    return []

  const targetIdx = index.ids.indexOf(id)
  if (targetIdx < 0)
    return []

  const dims = index.dims
  const limit = Math.min(options.limit ?? 12, count - 1)
  const minScore = options.minScore ?? -Infinity
  const filterIds = options.filterIds
  const scores = new Float32Array(count)
  scores.fill(-Infinity)

  if (index.algorithm === 'dhash') {
    const vecs = index.vectors as Uint8Array
    const qBase = targetIdx * dims
    const invBits = 1 / (dims * 8)

    for (let i = 0; i < count; i++) {
      if (i === targetIdx)
        continue
      if (filterIds && !filterIds.has(index.ids[i]))
        continue
      const base = i * dims
      let diff = 0
      for (let j = 0; j < dims; j++)
        diff += POPCOUNT_BYTE[vecs[qBase + j] ^ vecs[base + j]]
      scores[i] = 1 - diff * invBits
    }
    return selectTopK(index.ids, scores, limit, minScore)
  }

  const vecs = index.vectors as Int8Array
  const norms = index.norms!
  const qNorm = norms[targetIdx]
  if (qNorm < 1e-8)
    return []
  const qBase = targetIdx * dims

  for (let i = 0; i < count; i++) {
    if (i === targetIdx)
      continue
    if (filterIds && !filterIds.has(index.ids[i]))
      continue
    const norm = norms[i]
    if (norm < 1e-8)
      continue
    const base = i * dims
    let dot = 0
    for (let j = 0; j < dims; j++)
      dot += vecs[qBase + j] * vecs[base + j]
    scores[i] = ((dot / (qNorm * norm)) + 1) * 0.5
  }

  return selectTopK(index.ids, scores, limit, minScore)
}

/**
 * Match freehand user strokes against a SketchIndex.
 */
export function matchStrokes(
  index: SketchIndex,
  strokes: readonly Stroke[],
  options: MatchOptions = {},
): SketchMatch[] {
  if (!strokes.length || !strokes.some(s => s.points.length > 0))
    return []
  const bmp = rasterizeStrokes(strokes, 32)
  return matchBitmap(index, bmp, options)
}

/**
 * Match an SVG icon against a SketchIndex (for "find visually similar icons").
 */
export function matchIcon(
  index: SketchIndex,
  icon: IconSvgInput,
  options: MatchOptions = {},
): SketchMatch[] {
  const bmp = rasterizeIconSvg(icon, 32)
  return matchBitmap(index, bmp, options)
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

  const ids: string[] = []
  if (algorithm === 'dhash') {
    const vectors = new Uint8Array(totalCount * dims)
    let offset = 0
    for (const idx of indexes) {
      for (const id of idx.ids)
        ids.push(id)
      vectors.set(idx.vectors as Uint8Array, offset)
      offset += idx.ids.length * dims
    }
    return { algorithm, dims, ids, vectors }
  }

  const vectors = new Int8Array(totalCount * dims)
  const norms = new Float32Array(totalCount)
  let iconOffset = 0
  for (const idx of indexes) {
    for (const id of idx.ids)
      ids.push(id)
    vectors.set(idx.vectors as Int8Array, iconOffset * dims)
    if (idx.norms)
      norms.set(idx.norms, iconOffset)
    iconOffset += idx.ids.length
  }
  return { algorithm, dims, ids, vectors, norms }
}
