import type { Stroke, StrokePoint } from 'sketch-svg-match'

type Interval = [start: number, end: number]

function axisInterval(start: number, delta: number, min: number, max: number): Interval | null {
  if (delta === 0) {
    return start > min && start < max
      ? [0, 1]
      : null
  }
  const enter = (min - start) / delta
  const exit = (max - start) / delta
  return [
    Math.max(0, Math.min(enter, exit)),
    Math.min(1, Math.max(enter, exit)),
  ]
}

function circleInterval(x: number, y: number, dx: number, dy: number, radius: number): Interval | null {
  const lengthSquared = dx * dx + dy * dy
  if (lengthSquared === 0) {
    return x * x + y * y < radius * radius
      ? [0, 1]
      : null
  }

  const projection = -(x * dx + y * dy) / lengthSquared
  const cross = x * dy - y * dx
  const halfSpanSquared = (radius * radius - cross * cross / lengthSquared) / lengthSquared
  if (halfSpanSquared <= 0)
    return null

  const halfSpan = Math.sqrt(halfSpanSquared)
  return [
    Math.max(0, projection - halfSpan),
    Math.min(1, projection + halfSpan),
  ]
}

function interpolate(a: StrokePoint, b: StrokePoint, t: number): StrokePoint {
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t }
}

/** Split strokes wherever they intersect the round eraser swept from `from` to `to`. */
export function eraseSketchStrokes(strokes: Stroke[], from: StrokePoint, to: StrokePoint, radius: number): Stroke[] {
  const travelX = to.x - from.x
  const travelY = to.y - from.y
  const length = Math.hypot(travelX, travelY)
  const cos = length
    ? travelX / length
    : 1
  const sin = length
    ? travelY / length
    : 0

  function erasedInterval(a: StrokePoint, b: StrokePoint): Interval | null {
    // In the eraser's coordinate space, its swept area is a rectangle with round caps.
    const offsetX = a.x - from.x
    const offsetY = a.y - from.y
    const x = offsetX * cos + offsetY * sin
    const y = offsetY * cos - offsetX * sin
    const dx = (b.x - a.x) * cos + (b.y - a.y) * sin
    const dy = (b.y - a.y) * cos - (b.x - a.x) * sin

    const startCap = circleInterval(x, y, dx, dy, radius)
    if (!length) {
      return startCap && startCap[0] < startCap[1]
        ? startCap
        : null
    }

    const along = axisInterval(x, dx, 0, length)
    const across = axisInterval(y, dy, -radius, radius)
    const middle: Interval | null = along && across
      ? [
          Math.max(along[0], across[0]),
          Math.min(along[1], across[1]),
        ]
      : null
    const endCap = circleInterval(x - length, y, dx, dy, radius)
    let start = 1
    let end = 0
    for (const interval of [startCap, middle, endCap]) {
      if (interval && interval[0] < interval[1]) {
        start = Math.min(start, interval[0])
        end = Math.max(end, interval[1])
      }
    }
    return start < end
      ? [start, end]
      : null
  }

  let changed = false
  const remaining = strokes.flatMap((stroke) => {
    const { points } = stroke
    if (points.length <= 1) {
      if (points.length && erasedInterval(points[0], points[0])) {
        changed = true
        return []
      }
      return [stroke]
    }

    let clipped = false
    let fragment = [points[0]]
    const fragments: Stroke[] = []
    for (let i = 1; i < points.length; i++) {
      const a = points[i - 1]
      const b = points[i]
      const interval = erasedInterval(a, b)
      if (!interval) {
        if (!fragment.length)
          fragment.push(a)
        fragment.push(b)
        continue
      }

      clipped = true
      const [start, end] = interval
      if (start > 0) {
        if (!fragment.length)
          fragment.push(a)
        fragment.push(interpolate(a, b, start))
      }
      if (fragment.length > 1)
        fragments.push({ ...stroke, points: fragment })
      fragment = end < 1
        ? [
            interpolate(a, b, end),
            b,
          ]
        : []
    }

    if (!clipped)
      return [stroke]
    if (fragment.length > 1)
      fragments.push({ ...stroke, points: fragment })
    changed = true
    return fragments
  })
  return changed ? remaining : strokes
}
