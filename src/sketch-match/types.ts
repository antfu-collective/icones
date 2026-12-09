export interface StrokePoint {
  x: number
  y: number
}

export interface Stroke {
  points: StrokePoint[]
  /** Optional relative stroke width (in canvas pixels). */
  width?: number
}

export interface IconSvgInput {
  id: string
  body: string
  width?: number
  height?: number
  left?: number
  top?: number
}

export interface IconifyAliasLike {
  parent: string
  hFlip?: boolean
  vFlip?: boolean
  rotate?: number
}

export interface IconifyJSONLike {
  prefix: string
  width?: number
  height?: number
  left?: number
  top?: number
  icons: Record<string, {
    body: string
    width?: number
    height?: number
    left?: number
    top?: number
  }>
  aliases?: Record<string, IconifyAliasLike>
}

export interface ResolvedIconifyIcon {
  /** Resolved canonical icon name inside `set.icons`. */
  canonicalName: string
  /** Icon SVG input ready for rasterization/matching. */
  icon: IconSvgInput
  /** Whether any alias in the chain applied a flip or rotation transform. */
  hasTransform: boolean
  /** Horizontal flip from alias chain. */
  hFlip: boolean
  /** Vertical flip from alias chain. */
  vFlip: boolean
  /** Clockwise 90-degree rotation steps (0..3) from alias chain. */
  rotate: number
}

export interface RasterBitmap {
  width: number
  height: number
  /** Row-major ink intensity values in [0, 1]. */
  data: Float32Array
}

export type SketchAlgorithm = 'hybrid' | 'distance-grid' | 'hog' | 'dhash'

export interface SketchMatch {
  id: string
  /** Normalized similarity score, roughly in [0, 1] (higher is better). */
  score: number
}

export interface SketchIndex {
  readonly algorithm: SketchAlgorithm
  readonly dims: number
  readonly ids: readonly string[]
  /**
   * Contiguous descriptors for all icons in `ids`:
   * - For vector algorithms (`hybrid`, `distance-grid`, `hog`): Int8Array of length `ids.length * dims`.
   * - For `dhash`: Uint8Array bit-packed hashes of length `ids.length * dims` (where `dims` is bytes per hash).
   */
  readonly vectors: Int8Array | Uint8Array
  /** Precomputed L2 norms of quantized int8 vectors for exact cosine similarity. */
  readonly norms?: Float32Array
}

export interface BuildIndexOptions {
  algorithm?: SketchAlgorithm
  /**
   * Convert filled icons into contour outlines so they match freehand stroked sketches.
   * Defaults to true.
   */
  extractContours?: boolean
  /** Optional progress callback invoked periodically during indexing. */
  onProgress?: (done: number, total: number) => void
}

export interface MatchOptions {
  /** Maximum number of matches to return. Defaults to 60. */
  limit?: number
  /** Also test a horizontally mirrored version of the sketch. Defaults to false. */
  mirror?: boolean
  /** Also test 90°, 180°, 270° rotations of the sketch. Defaults to false. */
  rotate?: boolean
  /** Optional allowlist of icon IDs to score. */
  filterIds?: ReadonlySet<string>
  /** Optional denylist of icon IDs to exclude from results. */
  excludeIds?: ReadonlySet<string>
  /** Minimum score threshold. */
  minScore?: number
}

/**
 * Precomputed query descriptors for a chosen algorithm, reusable across
 * multiple indexes or progressive chunks without re-rasterizing the query.
 */
export interface PreparedQuery {
  readonly algorithm: SketchAlgorithm
  readonly dims: number
  readonly variantCount: number
  /** Contiguous quantized query vectors (Int8Array for vector algorithms, Uint8Array for dhash). */
  readonly vectors: Int8Array | Uint8Array
  /** L2 norms per variant for vector algorithms. */
  readonly norms?: Float32Array
}
