import type { RasterBitmap, Stroke } from './types'
import { drawSegment } from './svg-rasterizer'

const CANONICAL_SIZE = 32
const CANONICAL_PADDING = 3

/**
 * Rasterize user freehand strokes onto a canonical centered square bitmap.
 */
export function rasterizeStrokes(strokes: readonly Stroke[], size = CANONICAL_SIZE): RasterBitmap {
  const data = new Float32Array(size * size)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let pointCount = 0

  for (const stroke of strokes) {
    for (const pt of stroke.points) {
      if (pt.x < minX)
        minX = pt.x
      if (pt.y < minY)
        minY = pt.y
      if (pt.x > maxX)
        maxX = pt.x
      if (pt.y > maxY)
        maxY = pt.y
      pointCount++
    }
  }

  if (pointCount === 0 || !Number.isFinite(minX))
    return { width: size, height: size, data }

  const spanX = Math.max(1e-3, maxX - minX)
  const spanY = Math.max(1e-3, maxY - minY)
  const maxSpan = Math.max(spanX, spanY)
  const usable = size - CANONICAL_PADDING * 2
  const scale = usable / maxSpan
  const offsetX = (size - spanX * scale) / 2 - minX * scale
  const offsetY = (size - spanY * scale) / 2 - minY * scale
  const radius = Math.max(0.85, size / 28)

  for (const stroke of strokes) {
    const pts = stroke.points
    if (pts.length === 1) {
      const x = pts[0].x * scale + offsetX
      const y = pts[0].y * scale + offsetY
      drawSegment(data, size, x, y, x, y, radius)
    }
    else {
      for (let i = 0; i < pts.length - 1; i++) {
        drawSegment(
          data,
          size,
          pts[i].x * scale + offsetX,
          pts[i].y * scale + offsetY,
          pts[i + 1].x * scale + offsetX,
          pts[i + 1].y * scale + offsetY,
          radius,
        )
      }
    }
  }

  return { width: size, height: size, data }
}

/**
 * Crop a bitmap to its tight non-empty ink bounding box, then uniformly center
 * and scale it into a canonical `size x size` grid with consistent padding.
 */
export function normalizeBitmap(bitmap: RasterBitmap, size = CANONICAL_SIZE, outBuf?: Float32Array): RasterBitmap {
  const { width, height, data } = bitmap
  const out = outBuf && outBuf.length === size * size
    ? outBuf.fill(0)
    : new Float32Array(size * size)
  const threshold = 0.08

  let minX = width
  let minY = height
  let maxX = -1
  let maxY = -1

  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      if (data[row + x] > threshold) {
        if (x < minX)
          minX = x
        if (x > maxX)
          maxX = x
        if (y < minY)
          minY = y
        if (y > maxY)
          maxY = y
      }
    }
  }

  if (maxX < minX || maxY < minY)
    return { width: size, height: size, data: out }

  const cropW = maxX - minX + 1
  const cropH = maxY - minY + 1
  const usable = size - CANONICAL_PADDING * 2
  const scale = usable / (cropW > cropH
    ? cropW
    : cropH)
  const invScale = 1 / scale
  const dstW = cropW * scale
  const dstH = cropH * scale
  const dstOffX = (size - dstW) * 0.5
  const dstOffY = (size - dstH) * 0.5
  const maxWidth = width - 1
  const maxHeight = height - 1

  for (let py = 0; py < size; py++) {
    const sy = (py + 0.5 - dstOffY) * invScale + minY - 0.5
    if (sy < -0.5 || sy > height - 0.5)
      continue
    const yFloor = Math.floor(sy)
    const y0 = yFloor < 0
      ? 0
      : (yFloor > maxHeight
          ? maxHeight
          : yFloor)
    const y1 = y0 < maxHeight
      ? y0 + 1
      : maxHeight
    const fyRaw = sy - y0
    const fy = fyRaw < 0
      ? 0
      : (fyRaw > 1
          ? 1
          : fyRaw)
    const row0 = y0 * width
    const row1 = y1 * width
    const rowOut = py * size

    for (let px = 0; px < size; px++) {
      const sx = (px + 0.5 - dstOffX) * invScale + minX - 0.5
      if (sx < -0.5 || sx > width - 0.5)
        continue
      const xFloor = Math.floor(sx)
      const x0 = xFloor < 0
        ? 0
        : (xFloor > maxWidth
            ? maxWidth
            : xFloor)
      const x1 = x0 < maxWidth
        ? x0 + 1
        : maxWidth
      const fxRaw = sx - x0
      const fx = fxRaw < 0
        ? 0
        : (fxRaw > 1
            ? 1
            : fxRaw)

      const v00 = data[row0 + x0]
      const v10 = data[row0 + x1]
      const v01 = data[row1 + x0]
      const v11 = data[row1 + x1]

      const top = v00 + (v10 - v00) * fx
      const bot = v01 + (v11 - v01) * fx
      out[rowOut + px] = top + (bot - top) * fy
    }
  }

  return { width: size, height: size, data: out }
}

/**
 * Convert solid filled regions and multi-tone duotone layers into clean contour outlines
 * while leaving thin strokes intact.
 * Uses morphological internal gradient `(ink - erode3x3(ink)) * edgeGain` blended with a faint
 * interior hint and peak-normalized to `[0, 1]`, so filled icons, duotone icons, stroked icons,
 * and freehand sketches live in the same visual domain without subpixel edge attenuation.
 */
export function extractContours(
  bitmap: RasterBitmap,
  interiorWeight = 0.08,
  outBuf?: Float32Array,
  edgeGain = 1.8,
): RasterBitmap {
  const { width, height, data } = bitmap
  const n = width * height
  const out = outBuf && outBuf.length === n
    ? outBuf.fill(0)
    : new Float32Array(n)

  const h1 = height - 1
  const w1 = width - 1
  let maxVal = 0

  // Interior pixels: direct 8-neighbor reads without inner loop / bounds checks
  for (let y = 1; y < h1; y++) {
    const rowPrev = (y - 1) * width
    const row = y * width
    const rowNext = (y + 1) * width
    for (let x = 1; x < w1; x++) {
      const v = data[row + x]
      if (v <= 0.01)
        continue
      let minN = v
      let nv = data[rowPrev + x - 1]
      if (nv < minN)
        minN = nv
      nv = data[rowPrev + x]
      if (nv < minN)
        minN = nv
      nv = data[rowPrev + x + 1]
      if (nv < minN)
        minN = nv
      nv = data[row + x - 1]
      if (nv < minN)
        minN = nv
      nv = data[row + x + 1]
      if (nv < minN)
        minN = nv
      nv = data[rowNext + x - 1]
      if (nv < minN)
        minN = nv
      nv = data[rowNext + x]
      if (nv < minN)
        minN = nv
      nv = data[rowNext + x + 1]
      if (nv < minN)
        minN = nv

      const edge = (v - minN) * edgeGain
      const clampedEdge = edge > 1
        ? 1
        : edge
      const res = clampedEdge + minN * interiorWeight
      const finalVal = res > 1
        ? 1
        : res
      out[row + x] = finalVal
      if (finalVal > maxVal)
        maxVal = finalVal
    }
  }

  // Border pixels (top, bottom, left, right)
  for (let y = 0; y < height; y++) {
    const isEdgeRow = y === 0 || y === h1
    const yMin = y > 0
      ? y - 1
      : 0
    const yMax = y < h1
      ? y + 1
      : h1
    const row = y * width
    const stepX = isEdgeRow ? 1 : w1
    for (let x = 0; x < width; x += stepX || 1) {
      const v = data[row + x]
      if (v <= 0.01)
        continue
      let minN = v
      const xMin = x > 0
        ? x - 1
        : 0
      const xMax = x < w1
        ? x + 1
        : w1
      for (let ny = yMin; ny <= yMax; ny++) {
        const nRow = ny * width
        for (let nx = xMin; nx <= xMax; nx++) {
          const nv = data[nRow + nx]
          if (nv < minN)
            minN = nv
        }
      }
      const edge = (v - minN) * edgeGain
      const clampedEdge = edge > 1
        ? 1
        : edge
      const res = clampedEdge + minN * interiorWeight
      const finalVal = res > 1
        ? 1
        : res
      out[row + x] = finalVal
      if (finalVal > maxVal)
        maxVal = finalVal
    }
  }

  // Peak-normalize dim duotone/translucent icons so their contours match full-contrast icons
  if (maxVal > 0.05 && maxVal < 0.99) {
    const inv = 1 / maxVal
    for (let i = 0; i < n; i++)
      out[i] *= inv
  }

  return { width, height, data: out }
}

/**
 * Flip a bitmap horizontally (for optional mirror-invariant matching).
 */
export function mirrorBitmapHorizontal(bitmap: RasterBitmap): RasterBitmap {
  const { width, height, data } = bitmap
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++)
      out[row + (width - 1 - x)] = data[row + x]
  }
  return { width, height, data: out }
}

/**
 * Flip a bitmap vertically (used for Iconify `vFlip` alias transforms).
 */
export function mirrorBitmapVertical(bitmap: RasterBitmap): RasterBitmap {
  const { width, height, data } = bitmap
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    const srcRow = y * width
    const dstRow = (height - 1 - y) * width
    for (let x = 0; x < width; x++)
      out[dstRow + x] = data[srcRow + x]
  }
  return { width, height, data: out }
}

/**
 * Rotate a square bitmap 90 degrees clockwise.
 */
export function rotateBitmap90CW(bitmap: RasterBitmap): RasterBitmap {
  const { width, height, data } = bitmap
  const out = new Float32Array(width * height)
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++)
      out[x * height + (height - 1 - y)] = data[y * width + x]
  }
  return { width: height, height: width, data: out }
}
