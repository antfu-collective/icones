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
export function normalizeBitmap(bitmap: RasterBitmap, size = CANONICAL_SIZE): RasterBitmap {
  const { width, height, data } = bitmap
  const out = new Float32Array(size * size)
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
  const scale = usable / Math.max(cropW, cropH)
  const dstW = cropW * scale
  const dstH = cropH * scale
  const dstOffX = (size - dstW) / 2
  const dstOffY = (size - dstH) / 2

  for (let py = 0; py < size; py++) {
    const sy = (py + 0.5 - dstOffY) / scale + minY - 0.5
    if (sy < -0.5 || sy > height - 0.5)
      continue
    const y0 = Math.max(0, Math.min(height - 1, Math.floor(sy)))
    const y1 = Math.max(0, Math.min(height - 1, y0 + 1))
    const fy = Math.max(0, Math.min(1, sy - y0))
    const rowOut = py * size

    for (let px = 0; px < size; px++) {
      const sx = (px + 0.5 - dstOffX) / scale + minX - 0.5
      if (sx < -0.5 || sx > width - 0.5)
        continue
      const x0 = Math.max(0, Math.min(width - 1, Math.floor(sx)))
      const x1 = Math.max(0, Math.min(width - 1, x0 + 1))
      const fx = Math.max(0, Math.min(1, sx - x0))

      const v00 = data[y0 * width + x0]
      const v10 = data[y0 * width + x1]
      const v01 = data[y1 * width + x0]
      const v11 = data[y1 * width + x1]

      const top = v00 + (v10 - v00) * fx
      const bot = v01 + (v11 - v01) * fx
      out[rowOut + px] = top + (bot - top) * fy
    }
  }

  return { width: size, height: size, data: out }
}

/**
 * Convert solid filled regions into clean contour outlines while leaving thin strokes intact.
 * Uses morphological internal gradient: `ink - erode3x3(ink)` blended with a faint interior
 * hint so both solid icons (e.g. MDI) and stroked icons (e.g. Lucide) live in the same visual domain.
 */
export function extractContours(bitmap: RasterBitmap, interiorWeight = 0.15): RasterBitmap {
  const { width, height, data } = bitmap
  const out = new Float32Array(width * height)

  for (let y = 0; y < height; y++) {
    const row = y * width
    for (let x = 0; x < width; x++) {
      const v = data[row + x]
      if (v <= 0.01)
        continue
      // 3x3 morphological erosion (minimum of 4- or 8-neighborhood)
      let minNeighbor = v
      const yMin = y > 0
        ? y - 1
        : 0
      const yMax = y < height - 1
        ? y + 1
        : height - 1
      const xMin = x > 0
        ? x - 1
        : 0
      const xMax = x < width - 1
        ? x + 1
        : width - 1
      for (let ny = yMin; ny <= yMax; ny++) {
        const nRow = ny * width
        for (let nx = xMin; nx <= xMax; nx++) {
          const nv = data[nRow + nx]
          if (nv < minNeighbor)
            minNeighbor = nv
        }
      }
      // If a pixel is deep inside a solid fill, minNeighbor ≈ v, so boundary ≈ 0.
      // If a pixel is on an outline or thin stroke, minNeighbor ≈ 0, so boundary ≈ v.
      const boundary = v - minNeighbor
      out[row + x] = Math.min(1, boundary + minNeighbor * interiorWeight)
    }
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
