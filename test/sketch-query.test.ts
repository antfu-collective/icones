import type { Stroke } from '../src/sketch-match'
import { describe, expect, it } from 'vitest'
import { buildIndexFromIcons, matchStrokes } from '../src/sketch-match'
import {
  decodeSketchQuery,
  encodeSketchStrokes,
  isEncodedSketchQuery,
  MAX_ENCODED_SKETCH_LENGTH,
  normalizeStrokesToUnit,
} from '../src/utils/sketch-query'

function circleStroke(cx: number, cy: number, r: number, steps = 48): Stroke {
  return {
    points: Array.from({ length: steps + 1 }, (_, i) => {
      const a = (i / steps) * Math.PI * 2
      return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }
    }),
  }
}

describe('sketch query codec', () => {
  it('returns empty string for empty or invalid strokes', () => {
    expect(encodeSketchStrokes([])).toBe('')
    expect(encodeSketchStrokes([
      { points: [] },
    ])).toBe('')
    expect(encodeSketchStrokes([
      {
        points: [
          { x: Number.NaN, y: 0.5 },
        ],
      },
    ])).toBe('')
  })

  it('uses only RFC 3986 unreserved characters that never percent-encode in URLSearchParams', () => {
    const strokes: Stroke[] = [
      {
        points: [
          { x: 0.1, y: 0.2 },
          { x: 0.5, y: 0.8 },
          { x: 0.9, y: 0.2 },
        ],
      },
      circleStroke(0.5, 0.5, 0.35),
    ]
    const encoded = encodeSketchStrokes(strokes)
    expect(encoded).toMatch(/^v1\.[\w.-]+$/)
    expect(new URLSearchParams({ draw: encoded }).toString()).toBe(`draw=${encoded}`)
    expect(isEncodedSketchQuery(encoded)).toBe(true)
  })

  it('roundtrips single-point dots, straight lines, and multi-stroke drawings accurately', () => {
    const original: Stroke[] = [
      {
        points: [
          { x: 0.5, y: 0.2 },
        ],
      },
      {
        points: [
          { x: 0.2, y: 0.5 },
          { x: 0.35, y: 0.5 },
          { x: 0.5, y: 0.5 },
          { x: 0.65, y: 0.5 },
          { x: 0.8, y: 0.5 },
        ],
      },
      {
        points: [
          { x: 0.2, y: 0.8 },
          { x: 0.5, y: 0.6 },
          { x: 0.8, y: 0.8 },
        ],
      },
    ]

    const encoded = encodeSketchStrokes(original)
    expect(encoded.length).toBeLessThan(40)

    const decoded = decodeSketchQuery(encoded)
    expect(decoded).toHaveLength(3)
    // Dot preserved
    expect(decoded[0].points).toHaveLength(1)
    expect(decoded[0].points[0].x).toBeCloseTo(0.5, 2)
    expect(decoded[0].points[0].y).toBeCloseTo(0.2, 2)
    // Collinear line simplified to endpoints
    expect(decoded[1].points).toHaveLength(2)
    expect(decoded[1].points[0].x).toBeCloseTo(0.2, 2)
    expect(decoded[1].points[1].x).toBeCloseTo(0.8, 2)
    // Corner preserved
    expect(decoded[2].points).toHaveLength(3)
    expect(decoded[2].points[1].x).toBeCloseTo(0.5, 2)
    expect(decoded[2].points[1].y).toBeCloseTo(0.6, 2)
  })

  it('clamps out-of-bounds pointer coordinates into [0, 1]', () => {
    const encoded = encodeSketchStrokes([
      {
        points: [
          { x: -0.2, y: -0.5 },
          { x: 1.4, y: 1.8 },
        ],
      },
    ])
    const decoded = decodeSketchQuery(encoded)
    expect(decoded).toHaveLength(1)
    expect(decoded[0].points[0]).toEqual({ x: 0, y: 0 })
    expect(decoded[0].points[1]).toEqual({ x: 1, y: 1 })
  })

  it('keeps huge scribbles within the URL length budget and valid to decode', () => {
    const strokes: Stroke[] = Array.from({ length: 40 }, (_, s) => ({
      points: Array.from({ length: 80 }, (_, i) => ({
        x: ((i / 79) + Math.sin(i * 0.7 + s) * 0.08 + 1) % 1,
        y: ((s / 39) + Math.cos(i * 0.9 + s) * 0.08 + 1) % 1,
      })),
    }))

    const encoded = encodeSketchStrokes(strokes)
    expect(encoded.length).toBeGreaterThan(0)
    expect(encoded.length).toBeLessThanOrEqual(MAX_ENCODED_SKETCH_LENGTH)
    expect(decodeSketchQuery(encoded).length).toBeGreaterThan(0)
  })

  it('gracefully rejects boolean flags, missing, and malformed query values', () => {
    const invalid: unknown[] = [
      undefined,
      null,
      '',
      '0',
      '1',
      'true',
      'false',
      'v1.',
      'v1..AA',
      'v1.AA.',
      'v2.AA',
      'v1.!!!',
      'v1.A', // odd coordinate count (missing dy)
      'v1.gggggggggggg', // unterminated VLQ continuation bits
      `v1.${'A'.repeat(5000)}`, // exceeds max decode length
    ]
    for (const value of invalid) {
      expect(decodeSketchQuery(value)).toEqual([])
      expect(isEncodedSketchQuery(value)).toBe(false)
    }

    // Array query values use the first item
    const valid = encodeSketchStrokes([
      {
        points: [
          { x: 0.2, y: 0.2 },
          { x: 0.8, y: 0.8 },
        ],
      },
    ])
    expect(decodeSketchQuery([valid, 'ignored'])).toHaveLength(1)
  })

  it('normalizes arbitrary coordinate spaces to unit canvas coordinates while preserving [0, 1] strokes', () => {
    const unit: Stroke[] = [
      {
        points: [
          { x: 0.2, y: 0.3 },
          { x: 0.8, y: 0.7 },
        ],
      },
    ]
    expect(normalizeStrokesToUnit(unit)).toEqual(unit)

    const scaled = normalizeStrokesToUnit([
      {
        points: [
          { x: 10, y: 20 },
          { x: 90, y: 60 },
        ],
      },
    ])
    expect(scaled).toHaveLength(1)
    for (const pt of scaled[0].points) {
      expect(pt.x).toBeGreaterThanOrEqual(0.1)
      expect(pt.x).toBeLessThanOrEqual(0.9)
      expect(pt.y).toBeGreaterThanOrEqual(0.1)
      expect(pt.y).toBeLessThanOrEqual(0.9)
    }
    // Aspect ratio 80:40 = 2:1 preserved
    const dx = scaled[0].points[1].x - scaled[0].points[0].x
    const dy = scaled[0].points[1].y - scaled[0].points[0].y
    expect(dx / dy).toBeCloseTo(2, 5)
  })

  it('preserves sketch-match top matches across encode/decode roundtrip', () => {
    const index = buildIndexFromIcons([
      {
        id: 'plus',
        body: '<path fill="none" stroke="currentColor" stroke-width="2" d="M12 5v14M5 12h14"/>',
        width: 24,
        height: 24,
      },
      {
        id: 'circle',
        body: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/>',
        width: 24,
        height: 24,
      },
      {
        id: 'arrow-right',
        body: '<path fill="none" stroke="currentColor" stroke-width="2" d="M5 12h14m-6-6 6 6-6 6"/>',
        width: 24,
        height: 24,
      },
    ])

    const sketches: [string, Stroke[]][] = [
      [
        'circle',
        [
          circleStroke(0.5, 0.5, 0.36, 60),
        ],
      ],
      [
        'plus',
        [
          {
            points: [
              { x: 0.5, y: 0.2 },
              { x: 0.5, y: 0.8 },
            ],
          },
          {
            points: [
              { x: 0.2, y: 0.5 },
              { x: 0.8, y: 0.5 },
            ],
          },
        ],
      ],
      [
        'arrow-right',
        [
          {
            points: [
              { x: 0.2, y: 0.5 },
              { x: 0.8, y: 0.5 },
            ],
          },
          {
            points: [
              { x: 0.55, y: 0.25 },
              { x: 0.8, y: 0.5 },
              { x: 0.55, y: 0.75 },
            ],
          },
        ],
      ],
    ]

    for (const [expectedId, strokes] of sketches) {
      const encoded = encodeSketchStrokes(strokes)
      const decoded = decodeSketchQuery(encoded)
      const [topBefore] = matchStrokes(index, strokes, { limit: 1 })
      const [topAfter] = matchStrokes(index, decoded, { limit: 1 })
      expect(topBefore.id).toBe(expectedId)
      expect(topAfter.id).toBe(expectedId)
    }
  })
})
