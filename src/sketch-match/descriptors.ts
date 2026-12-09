import type { RasterBitmap, SketchAlgorithm } from './types'

export const ALGORITHM_DIMS: Record<SketchAlgorithm, number> = {
  // 4x4x8 unsigned edge-orientation HOG (128) + 6x6 soft distance-field spatial layout (36) = 164
  'hybrid': 164,
  // 12x12 soft distance-field spatial layout = 144
  'distance-grid': 144,
  // 4x4 spatial cells x 8 unsigned orientation bins = 128
  'hog': 128,
  // 512 bits (16x16 horizontal + 16x16 vertical difference hash) = 64 bytes
  'dhash': 64,
}

/**
 * Fast two-pass Chamfer distance transform (3-4 approximation to Euclidean distance)
 * converted into a smooth soft proximity field `exp(-dist / sigma)`.
 * Makes matching tolerant to hand-drawn stroke offsets and wobble.
 */
function computeDistanceField(bitmap: RasterBitmap, sigma = 2.6): Float32Array {
  const { width, height, data } = bitmap
  const n = width * height
  const dist = new Float32Array(n)
  const INF = 1e4
  const threshold = 0.22

  for (let i = 0; i < n; i++) {
    dist[i] = data[i] >= threshold
      ? 0
      : INF
  }

  // Forward pass
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      let d = dist[row + x]
      if (d === 0)
        continue
      if (x > 0)
        d = Math.min(d, dist[row + x - 1] + 1)
      if (y > 0) {
        const prev = (y - 1) * width
        d = Math.min(d, dist[prev + x] + 1)
        if (x > 0)
          d = Math.min(d, dist[prev + x - 1] + 1.414)
        if (x < width - 1)
          d = Math.min(d, dist[prev + x + 1] + 1.414)
      }
      dist[row + x] = d
    }
  }

  // Backward pass
  for (let y = height - 1; y >= 0; y--) {
    const row = y * width
    for (let x = width - 1; x >= 0; x--) {
      let d = dist[row + x]
      if (x < width - 1)
        d = Math.min(d, dist[row + x + 1] + 1)
      if (y < height - 1) {
        const next = (y + 1) * width
        d = Math.min(d, dist[next + x] + 1)
        if (x > 0)
          d = Math.min(d, dist[next + x - 1] + 1.414)
        if (x < width - 1)
          d = Math.min(d, dist[next + x + 1] + 1.414)
      }
      dist[row + x] = d
    }
  }

  const out = new Float32Array(n)
  const invSigma = 1 / sigma
  for (let i = 0; i < n; i++) {
    out[i] = dist[i] >= INF
      ? 0
      : Math.exp(-dist[i] * invSigma)
  }
  return out
}

function downsampleGrid(
  field: Float32Array,
  srcW: number,
  srcH: number,
  dstW: number,
  dstH: number,
): Float32Array {
  const out = new Float32Array(dstW * dstH)
  const cellW = srcW / dstW
  const cellH = srcH / dstH

  for (let gy = 0; gy < dstH; gy++) {
    const y0 = Math.floor(gy * cellH)
    const y1 = Math.min(srcH, Math.ceil((gy + 1) * cellH))
    for (let gx = 0; gx < dstW; gx++) {
      const x0 = Math.floor(gx * cellW)
      const x1 = Math.min(srcW, Math.ceil((gx + 1) * cellW))
      let sum = 0
      let count = 0
      for (let y = y0; y < y1; y++) {
        const row = y * srcW
        for (let x = x0; x < x1; x++) {
          sum += field[row + x]
          count++
        }
      }
      out[gy * dstW + gx] = count > 0
        ? sum / count
        : 0
    }
  }
  return out
}

function zeroMeanNormalize(vec: Float32Array): Float32Array {
  let mean = 0
  for (let i = 0; i < vec.length; i++)
    mean += vec[i]
  mean /= vec.length

  let normSq = 0
  for (let i = 0; i < vec.length; i++) {
    const v = vec[i] - mean
    vec[i] = v
    normSq += v * v
  }
  const inv = normSq > 1e-10
    ? 1 / Math.sqrt(normSq)
    : 0
  for (let i = 0; i < vec.length; i++)
    vec[i] *= inv
  return vec
}

function l2Normalize(vec: Float32Array): Float32Array {
  let normSq = 0
  for (let i = 0; i < vec.length; i++)
    normSq += vec[i] * vec[i]
  const inv = normSq > 1e-10
    ? 1 / Math.sqrt(normSq)
    : 0
  for (let i = 0; i < vec.length; i++)
    vec[i] *= inv
  return vec
}

/**
 * Soft 3x3 Gaussian blur used before gradient computation to stabilize HOG orientations.
 */
function blur3x3(data: Float32Array, width: number, height: number): Float32Array {
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const ym = y > 0
      ? y - 1
      : 0
    const yp = y < height - 1
      ? y + 1
      : height - 1
    for (let x = 0; x < width; x++) {
      const xm = x > 0
        ? x - 1
        : 0
      const xp = x < width - 1
        ? x + 1
        : width - 1
      out[y * width + x] = (
        data[ym * width + xm] + 2 * data[ym * width + x] + data[ym * width + xp]
        + 2 * data[y * width + xm] + 4 * data[y * width + x] + 2 * data[y * width + xp]
        + data[yp * width + xm] + 2 * data[yp * width + x] + data[yp * width + xp]
      ) * 0.0625
    }
  }
  return out
}

/**
 * Compute spatial Histogram of Oriented Gradients (4x4 cells x 8 unsigned orientation bins = 128 dims)
 * with trilinear soft voting across spatial cells and orientation bins.
 */
export function computeHogDescriptor(bitmap: RasterBitmap, cells = 4, bins = 8): Float32Array {
  const { width, height, data } = bitmap
  const smooth = blur3x3(data, width, height)
  const hist = new Float32Array(cells * cells * bins)
  const cellW = width / cells
  const cellH = height / cells

  for (let y = 1; y < height - 1; y++) {
    const cy = (y + 0.5) / cellH - 0.5
    const cy0 = Math.floor(cy)
    const fy = cy - cy0

    for (let x = 1; x < width - 1; x++) {
      // Sobel gradients
      const tl = smooth[(y - 1) * width + (x - 1)]
      const tc = smooth[(y - 1) * width + x]
      const tr = smooth[(y - 1) * width + (x + 1)]
      const ml = smooth[y * width + (x - 1)]
      const mr = smooth[y * width + (x + 1)]
      const bl = smooth[(y + 1) * width + (x - 1)]
      const bc = smooth[(y + 1) * width + x]
      const br = smooth[(y + 1) * width + (x + 1)]

      const gx = -tl - 2 * ml - bl + tr + 2 * mr + br
      const gy = -tl - 2 * tc - tr + bl + 2 * bc + br
      const mag = Math.hypot(gx, gy)
      if (mag < 1e-4)
        continue

      // Unsigned orientation in [0, PI)
      let angle = Math.atan2(gy, gx)
      if (angle < 0)
        angle += Math.PI
      if (angle >= Math.PI)
        angle -= Math.PI

      const binF = (angle / Math.PI) * bins
      const b0 = Math.floor(binF) % bins
      const b1 = (b0 + 1) % bins
      const fb = binF - Math.floor(binF)

      const cx = (x + 0.5) / cellW - 0.5
      const cx0 = Math.floor(cx)
      const fx = cx - cx0

      // Trilinear soft voting into up to 4 neighboring spatial cells x 2 orientation bins
      for (let dy = 0; dy <= 1; dy++) {
        const ny = cy0 + dy
        if (ny < 0 || ny >= cells)
          continue
        const wy = dy === 0
          ? 1 - fy
          : fy
        for (let dx = 0; dx <= 1; dx++) {
          const nx = cx0 + dx
          if (nx < 0 || nx >= cells)
            continue
          const w = mag * wy * (dx === 0
            ? 1 - fx
            : fx)
          const base = (ny * cells + nx) * bins
          hist[base + b0] += w * (1 - fb)
          hist[base + b1] += w * fb
        }
      }
    }
  }

  return l2Normalize(hist)
}

/**
 * Compute zero-mean L2-normalized soft distance-field grid descriptor.
 */
export function computeDistanceGridDescriptor(bitmap: RasterBitmap, gridSize = 12, sigma = 2.6): Float32Array {
  const field = computeDistanceField(bitmap, sigma)
  const grid = downsampleGrid(field, bitmap.width, bitmap.height, gridSize, gridSize)
  return zeroMeanNormalize(grid)
}

/**
 * Compute 512-bit (64-byte) horizontal + vertical perceptual difference hash (dHash).
 */
export function computeDHashDescriptor(bitmap: RasterBitmap): Uint8Array {
  const field = computeDistanceField(bitmap, 1.4)
  const gridH = downsampleGrid(field, bitmap.width, bitmap.height, 17, 16)
  const gridV = downsampleGrid(field, bitmap.width, bitmap.height, 16, 17)
  const bytes = new Uint8Array(64)

  let bit = 0
  // 16 x 16 horizontal differences (256 bits)
  for (let y = 0; y < 16; y++) {
    const row = y * 17
    for (let x = 0; x < 16; x++) {
      if (gridH[row + x] > gridH[row + x + 1])
        bytes[bit >> 3] |= 1 << (bit & 7)
      bit++
    }
  }
  // 16 x 16 vertical differences (256 bits)
  for (let y = 0; y < 16; y++) {
    const row = y * 16
    const nextRow = (y + 1) * 16
    for (let x = 0; x < 16; x++) {
      if (gridV[row + x] > gridV[nextRow + x])
        bytes[bit >> 3] |= 1 << (bit & 7)
      bit++
    }
  }

  return bytes
}

/**
 * Compute hybrid descriptor combining spatial edge-orientation HOG (4x4x8 = 128 dims)
 * and coarse spatial distance-field layout (6x6 = 36 dims), L2-normalized to unit length.
 */
export function computeHybridDescriptor(
  bitmap: RasterBitmap,
  hogWeight = 0.78,
  gridWeight = 0.22,
): Float32Array {
  const hog = computeHogDescriptor(bitmap, 4, 8)
  const grid = computeDistanceGridDescriptor(bitmap, 6, 2.8)
  const out = new Float32Array(hog.length + grid.length)

  const hw = Math.sqrt(hogWeight)
  const gw = Math.sqrt(gridWeight)

  for (let i = 0; i < hog.length; i++)
    out[i] = hog[i] * hw
  for (let i = 0; i < grid.length; i++)
    out[hog.length + i] = grid[i] * gw

  return l2Normalize(out)
}

/**
 * Quantize a unit Float32 vector into Int8 [-127, 127] scaled to the vector's max abs value
 * to maximize quantization precision, and return its quantized L2 norm.
 */
export function quantizeVector(vec: Float32Array, out: Int8Array, offset: number): number {
  let maxAbs = 0
  for (let i = 0; i < vec.length; i++) {
    const a = Math.abs(vec[i])
    if (a > maxAbs)
      maxAbs = a
  }
  if (maxAbs < 1e-8) {
    out.fill(0, offset, offset + vec.length)
    return 0
  }
  const scale = 127 / maxAbs
  let normSq = 0
  for (let i = 0; i < vec.length; i++) {
    const q = Math.max(-127, Math.min(127, Math.round(vec[i] * scale)))
    out[offset + i] = q
    normSq += q * q
  }
  return Math.sqrt(normSq)
}

/**
 * Compute descriptor for a canonical bitmap using the chosen algorithm.
 */
export function computeDescriptor(bitmap: RasterBitmap, algorithm: SketchAlgorithm): Float32Array | Uint8Array {
  switch (algorithm) {
    case 'dhash':
      return computeDHashDescriptor(bitmap)
    case 'distance-grid':
      return computeDistanceGridDescriptor(bitmap)
    case 'hog':
      return computeHogDescriptor(bitmap)
    case 'hybrid':
    default:
      return computeHybridDescriptor(bitmap)
  }
}
