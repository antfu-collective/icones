import type { SketchAlgorithm, SketchIndex } from './types'

export const SKETCH_INDEX_MAGIC = 0x314D4B53 // 'SKM1' in little-endian
const VERSION = 1

const ALGO_TO_CODE: Record<SketchAlgorithm, number> = {
  'hybrid': 0,
  'distance-grid': 1,
  'hog': 2,
  'dhash': 3,
}

const CODE_TO_ALGO: Record<number, SketchAlgorithm> = {
  0: 'hybrid',
  1: 'distance-grid',
  2: 'hog',
  3: 'dhash',
}

/**
 * Check whether an ArrayBuffer starts with a valid `SKM1` sketch index header.
 */
export function isSketchIndexBuffer(buffer: ArrayBuffer): boolean {
  if (buffer.byteLength < 16)
    return false
  const view = new DataView(buffer)
  return view.getUint32(0, true) === SKETCH_INDEX_MAGIC
    && view.getUint8(4) === VERSION
    && CODE_TO_ALGO[view.getUint8(5)] !== undefined
}

/**
 * Serialize a SketchIndex into a compact binary ArrayBuffer (`SKM1` format).
 *
 * Layout:
 * - [0..3]   uint32 magic ('SKM1')
 * - [4]      uint8  version (1)
 * - [5]      uint8  algorithm code
 * - [6..7]   uint16 dims per icon
 * - [8..11]  uint32 icon count
 * - [12..15] uint32 byte length of UTF-8 newline-delimited IDs
 * - [16..]   UTF-8 icon IDs, padded to 4-byte boundary
 * - [..]     contiguous Int8Array (vector algorithms) or Uint8Array (dhash)
 */
export function serializeIndex(index: SketchIndex): ArrayBuffer {
  const encoder = new TextEncoder()
  const idsBytes = encoder.encode(index.ids.join('\n'))
  const idsPaddedLen = (idsBytes.byteLength + 3) & ~3
  const vecBytes = new Uint8Array(index.vectors.buffer, index.vectors.byteOffset, index.vectors.byteLength)

  const totalBytes = 16 + idsPaddedLen + vecBytes.byteLength
  const buffer = new ArrayBuffer(totalBytes)
  const view = new DataView(buffer)

  view.setUint32(0, SKETCH_INDEX_MAGIC, true)
  view.setUint8(4, VERSION)
  view.setUint8(5, ALGO_TO_CODE[index.algorithm])
  view.setUint16(6, index.dims, true)
  view.setUint32(8, index.ids.length, true)
  view.setUint32(12, idsBytes.byteLength, true)

  const out = new Uint8Array(buffer)
  out.set(idsBytes, 16)
  out.set(vecBytes, 16 + idsPaddedLen)

  return buffer
}

/**
 * Deserialize a `SKM1` binary ArrayBuffer back into a SketchIndex with precomputed norms.
 */
export function deserializeIndex(buffer: ArrayBuffer): SketchIndex {
  if (buffer.byteLength < 16)
    throw new Error('Invalid sketch index: buffer too small')

  const view = new DataView(buffer)
  const magic = view.getUint32(0, true)
  if (magic !== SKETCH_INDEX_MAGIC)
    throw new Error('Invalid sketch index: bad magic header')

  const version = view.getUint8(4)
  if (version !== VERSION)
    throw new Error(`Unsupported sketch index version: ${version}`)

  const algorithm = CODE_TO_ALGO[view.getUint8(5)]
  if (!algorithm)
    throw new Error('Invalid sketch index: unknown algorithm')

  const dims = view.getUint16(6, true)
  const count = view.getUint32(8, true)
  const idsLen = view.getUint32(12, true)
  const idsPaddedLen = (idsLen + 3) & ~3
  const vecOffset = 16 + idsPaddedLen

  const decoder = new TextDecoder()
  const idsText = idsLen > 0
    ? decoder.decode(new Uint8Array(buffer, 16, idsLen))
    : ''
  const ids = idsText
    ? idsText.split('\n')
    : []
  if (ids.length !== count)
    throw new Error(`Invalid sketch index: expected ${count} ids, got ${ids.length}`)

  const expectedVecBytes = count * dims
  if (buffer.byteLength < vecOffset + expectedVecBytes)
    throw new Error('Invalid sketch index: truncated descriptor payload')

  if (algorithm === 'dhash') {
    const vectors = new Uint8Array(buffer, vecOffset, expectedVecBytes)
    return { algorithm, dims, ids, vectors }
  }

  const vectors = new Int8Array(buffer, vecOffset, expectedVecBytes)
  const norms = new Float32Array(count)
  const dims4 = dims & ~3
  for (let i = 0; i < count; i++) {
    const base = i * dims
    let sumSq = 0
    let j = 0
    for (; j < dims4; j += 4) {
      const v0 = vectors[base + j]
      const v1 = vectors[base + j + 1]
      const v2 = vectors[base + j + 2]
      const v3 = vectors[base + j + 3]
      sumSq += v0 * v0 + v1 * v1 + v2 * v2 + v3 * v3
    }
    for (; j < dims; j++) {
      const v = vectors[base + j]
      sumSq += v * v
    }
    norms[i] = Math.sqrt(sumSq)
  }

  return { algorithm, dims, ids, vectors, norms }
}
