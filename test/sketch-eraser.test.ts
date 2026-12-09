import { describe, expect, it } from 'vitest'
import { eraseSketchStrokes } from '../src/utils/sketch-eraser'
import { decodeSketchQuery, encodeSketchStrokes } from '../src/utils/sketch-query'

describe('sketch eraser', () => {
  const center = { x: 0.5, y: 0.5 }
  const start = { x: 0.125, y: 0.5 }
  const end = { x: 0.875, y: 0.5 }
  const line = {
    points: [start, end],
  }
  const radius = 0.125

  it('splits a shared line even when neither saved endpoint touches the eraser', () => {
    const restored = decodeSketchQuery(encodeSketchStrokes([line]))
    const [left, right] = eraseSketchStrokes(restored, center, center, radius)
    expect(left.points.at(-1)?.x).toBeCloseTo(0.375, 3)
    expect(right.points[0].x).toBeCloseTo(0.625, 3)
    expect(left.points[0]).toEqual(restored[0].points[0])
    expect(right.points.at(-1)).toEqual(restored[0].points.at(-1))
  })

  it('erases continuously between fast pointer moves and skips marks outside the drag', () => {
    const untouched = {
      points: [
        { x: 0.25, y: 0.25 },
      ],
    }
    const strokes = [
      line,
      {
        points: [center],
      },
      untouched,
    ]
    const result = eraseSketchStrokes(strokes, { x: 0.5, y: 0.25 }, { x: 0.5, y: 0.75 }, radius)
    expect(result).toEqual([
      {
        points: [
          start,
          { x: 0.375, y: 0.5 },
        ],
      },
      {
        points: [
          { x: 0.625, y: 0.5 },
          end,
        ],
      },
      untouched,
    ])
    expect(result[2]).toBe(untouched)
  })

  it('preserves the original drawing on a miss and removes a dot with a tap', () => {
    const strokes = [
      {
        points: [center],
      },
    ]
    expect(eraseSketchStrokes(strokes, start, start, radius)).toBe(strokes)
    expect(eraseSketchStrokes(strokes, center, center, radius)).toEqual([])
  })

  it('leaves a stroke beside the eraser when their edges only touch', () => {
    const strokes = [line]
    const from = { x: start.x, y: start.y + radius }
    const to = { x: end.x, y: end.y + radius }
    expect(eraseSketchStrokes(strokes, from, to, radius)).toBe(strokes)
  })

  it('keeps dense shared sketches decodable when erasing creates many fragments', () => {
    const shortLine = {
      points: [
        { x: 0.39, y: 0.5 },
        { x: 0.61, y: 0.5 },
      ],
    }
    const strokes = Array.from<typeof shortLine>({ length: 130 }).fill(shortLine)
    const remaining = eraseSketchStrokes(strokes, center, center, 0.04)
    expect(remaining).toHaveLength(260)
    expect(decodeSketchQuery(encodeSketchStrokes(remaining))).toHaveLength(260)
  })
})
