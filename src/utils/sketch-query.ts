import type { Stroke, StrokePoint } from 'sketch-svg-match'

const VERSION_PREFIX = 'v1.'
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'
const DECODE_MAP = new Map<string, number>(
  Array.from(ALPHABET, (ch, idx) => [ch, idx]),
)

const GRID = 127
const CENTER = 64
const DEFAULT_EPSILON = 0.005
const FALLBACK_EPSILONS = [
  0.01,
  0.015,
  0.025,
  0.04,
  0.06,
  0.09,
]
export const MAX_ENCODED_SKETCH_LENGTH = 1800
const MAX_DECODE_LENGTH = 4096
const MAX_DECODE_STROKES = Math.floor(MAX_ENCODED_SKETCH_LENGTH / 3)
const MAX_DECODE_POINTS = 2048

function clamp01(n: number): number {
  if (n < 0)
    return 0
  if (n > 1)
    return 1
  return n
}

function encodeZigZag(n: number): number {
  return n >= 0
    ? n * 2
    : (-n) * 2 - 1
}

function decodeZigZag(u: number): number {
  return (u & 1)
    ? -((u + 1) >>> 1)
    : (u >>> 1)
}

function encodeVlq(n: number): string {
  let v = encodeZigZag(n)
  let out = ''
  do {
    let digit = v & 31
    v >>>= 5
    if (v > 0)
      digit |= 32
    out += ALPHABET[digit]
  } while (v > 0)
  return out
}

function decodeVlq(str: string, pos: number): { value: number, nextPos: number } | null {
  let result = 0
  let shift = 0
  while (pos < str.length) {
    const idx = DECODE_MAP.get(str[pos++])
    if (idx === undefined)
      return null
    result |= (idx & 31) << shift
    if ((idx & 32) === 0) {
      return {
        value: decodeZigZag(result),
        nextPos: pos,
      }
    }
    shift += 5
    if (shift > 20)
      return null
  }
  return null
}

function pointToSegmentDistSq(p: StrokePoint, a: StrokePoint, b: StrokePoint): number {
  const dx = b.x - a.x
  const dy = b.y - a.y
  const lenSq = dx * dx + dy * dy
  if (lenSq < 1e-12)
    return (p.x - a.x) ** 2 + (p.y - a.y) ** 2
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / lenSq))
  const px = a.x + t * dx
  const py = a.y + t * dy
  return (p.x - px) ** 2 + (p.y - py) ** 2
}

/**
 * Iterative Ramer-Douglas-Peucker polyline simplification in normalized [0, 1] space.
 */
function simplifyPoints(points: readonly StrokePoint[], epsilon: number): StrokePoint[] {
  const n = points.length
  if (n <= 2 || epsilon <= 0)
    return points.slice()

  const epsSq = epsilon * epsilon
  const keep = new Uint8Array(n)
  keep[0] = 1
  keep[n - 1] = 1

  const stack: [number, number][] = [
    [0, n - 1],
  ]
  while (stack.length) {
    const [start, end] = stack.pop()!
    let maxDistSq = -1
    let maxIdx = -1
    const a = points[start]
    const b = points[end]

    for (let i = start + 1; i < end; i++) {
      const distSq = pointToSegmentDistSq(points[i], a, b)
      if (distSq > maxDistSq) {
        maxDistSq = distSq
        maxIdx = i
      }
    }

    if (maxIdx !== -1 && maxDistSq > epsSq) {
      keep[maxIdx] = 1
      if (maxIdx - start > 1)
        stack.push([start, maxIdx])
      if (end - maxIdx > 1)
        stack.push([maxIdx, end])
    }
  }

  const out: StrokePoint[] = []
  for (let i = 0; i < n; i++) {
    if (keep[i])
      out.push(points[i])
  }
  return out
}

function sanitizeStroke(stroke: Stroke): StrokePoint[] {
  const pts: StrokePoint[] = []
  for (const pt of stroke.points) {
    if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y))
      continue
    pts.push({
      x: clamp01(pt.x),
      y: clamp01(pt.y),
    })
  }
  return pts
}

function encodeStrokeSegment(points: readonly StrokePoint[], epsilon: number): string {
  const simplified = simplifyPoints(points, epsilon)
  let prevX = CENTER
  let prevY = CENTER
  let lastQx = -1
  let lastQy = -1
  let seg = ''

  for (const pt of simplified) {
    const qx = Math.round(pt.x * GRID)
    const qy = Math.round(pt.y * GRID)
    if (qx === lastQx && qy === lastQy)
      continue
    seg += encodeVlq(qx - prevX)
    seg += encodeVlq(qy - prevY)
    prevX = qx
    prevY = qy
    lastQx = qx
    lastQy = qy
  }

  return seg
}

function encodeWithEpsilon(sanitized: readonly StrokePoint[][], epsilon: number): string {
  const segments: string[] = []
  for (const pts of sanitized) {
    const seg = encodeStrokeSegment(pts, epsilon)
    if (seg)
      segments.push(seg)
  }
  if (!segments.length)
    return ''
  return `${VERSION_PREFIX}${segments.join('.')}`
}

/**
 * Encode normalized `[0, 1]` strokes into a compact, URL-safe query value
 * using only RFC 3986 unreserved characters (`A-Za-z0-9-_.`).
 */
export function encodeSketchStrokes(strokes: readonly Stroke[]): string {
  const sanitized: StrokePoint[][] = []
  for (const stroke of strokes) {
    const pts = sanitizeStroke(stroke)
    if (pts.length)
      sanitized.push(pts)
  }
  if (!sanitized.length)
    return ''

  let encoded = encodeWithEpsilon(sanitized, DEFAULT_EPSILON)
  if (encoded.length <= MAX_ENCODED_SKETCH_LENGTH)
    return encoded

  for (const eps of FALLBACK_EPSILONS) {
    encoded = encodeWithEpsilon(sanitized, eps)
    if (encoded.length <= MAX_ENCODED_SKETCH_LENGTH)
      return encoded
  }

  // Hard length budget fallback: keep as many complete strokes as fit cleanly
  const eps = FALLBACK_EPSILONS[FALLBACK_EPSILONS.length - 1]
  const kept: string[] = []
  let length = VERSION_PREFIX.length
  for (const pts of sanitized) {
    let seg = encodeStrokeSegment(pts, eps)
    if (!seg)
      continue
    const extra = kept.length > 0
      ? 1
      : 0
    if (length + extra + seg.length > MAX_ENCODED_SKETCH_LENGTH) {
      // Try keeping just endpoints of this stroke if it still fits
      const endpoints = pts.length > 1
        ? [pts[0], pts[pts.length - 1]]
        : [pts[0]]
      seg = encodeStrokeSegment(endpoints, 0)
      if (!seg || length + extra + seg.length > MAX_ENCODED_SKETCH_LENGTH)
        break
    }
    kept.push(seg)
    length += extra + seg.length
  }

  return kept.length
    ? `${VERSION_PREFIX}${kept.join('.')}`
    : ''
}

/**
 * Decode an encoded sketch query value back into normalized `[0, 1]` strokes.
 * Returns an empty array for missing, boolean (`0`, `1`, `true`, `false`), or malformed values.
 */
export function decodeSketchQuery(raw: unknown): Stroke[] {
  const value = Array.isArray(raw)
    ? raw[0]
    : raw
  if (typeof value !== 'string')
    return []
  if (!value.startsWith(VERSION_PREFIX) || value.length > MAX_DECODE_LENGTH)
    return []

  const payload = value.slice(VERSION_PREFIX.length)
  if (!payload)
    return []

  const segments = payload.split('.')
  if (segments.length > MAX_DECODE_STROKES)
    return []

  const strokes: Stroke[] = []
  let totalPoints = 0

  for (const seg of segments) {
    if (!seg)
      return []

    const points: StrokePoint[] = []
    let pos = 0
    let x = CENTER
    let y = CENTER

    while (pos < seg.length) {
      const dx = decodeVlq(seg, pos)
      if (!dx)
        return []
      const dy = decodeVlq(seg, dx.nextPos)
      if (!dy)
        return []

      pos = dy.nextPos
      x += dx.value
      y += dy.value

      if (++totalPoints > MAX_DECODE_POINTS)
        return []

      points.push({
        x: clamp01(x / GRID),
        y: clamp01(y / GRID),
      })
    }

    if (!points.length)
      return []
    strokes.push({ points })
  }

  return strokes
}

/**
 * Whether a query parameter value is a valid encoded sketch drawing.
 */
export function isEncodedSketchQuery(raw: unknown): boolean {
  return decodeSketchQuery(raw).length > 0
}

/**
 * Normalize strokes from an arbitrary coordinate space (e.g. `0..100` or `0..24`)
 * into `[0, 1]` canvas coordinates, keeping strokes already in `[0, 1]` untouched.
 */
export function normalizeStrokesToUnit(strokes: readonly Stroke[]): Stroke[] {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  let hasPoint = false

  for (const stroke of strokes) {
    for (const pt of stroke.points) {
      if (!Number.isFinite(pt.x) || !Number.isFinite(pt.y))
        continue
      hasPoint = true
      if (pt.x < minX)
        minX = pt.x
      if (pt.y < minY)
        minY = pt.y
      if (pt.x > maxX)
        maxX = pt.x
      if (pt.y > maxY)
        maxY = pt.y
    }
  }

  if (!hasPoint)
    return []

  if (minX >= 0 && minY >= 0 && maxX <= 1 && maxY <= 1) {
    return strokes
      .map(s => ({
        points: s.points.filter(p => Number.isFinite(p.x) && Number.isFinite(p.y)),
      }))
      .filter(s => s.points.length > 0)
  }

  const spanX = maxX - minX
  const spanY = maxY - minY
  const maxSpan = Math.max(spanX, spanY)
  const pad = 0.12
  const usable = 1 - pad * 2

  if (maxSpan < 1e-6) {
    return strokes
      .filter(s => s.points.some(p => Number.isFinite(p.x) && Number.isFinite(p.y)))
      .map(() => ({
        points: [
          { x: 0.5, y: 0.5 },
        ],
      }))
  }

  const scale = usable / maxSpan
  const offsetX = (1 - spanX * scale) / 2 - minX * scale
  const offsetY = (1 - spanY * scale) / 2 - minY * scale

  return strokes
    .map(s => ({
      points: s.points
        .filter(p => Number.isFinite(p.x) && Number.isFinite(p.y))
        .map(p => ({
          x: clamp01(p.x * scale + offsetX),
          y: clamp01(p.y * scale + offsetY),
        })),
    }))
    .filter(s => s.points.length > 0)
}
