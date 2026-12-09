import type { IconifyJSONLike, SketchAlgorithm, Stroke } from '../src/sketch-match'
import { describe, expect, it } from 'vitest'
import {
  buildIndexFromIconifyJSON,
  buildIndexFromIcons,
  deserializeIndex,
  extractContours,
  matchById,
  matchIcon,
  matchStrokes,
  mergeIndexes,
  normalizeBitmap,
  rasterizeIconSvg,
  serializeIndex,
} from '../src/sketch-match'

function poly(pts: [number, number][]): Stroke {
  return {
    points: pts.map(([x, y]) => ({ x, y })),
  }
}

function circleStroke(cx: number, cy: number, r: number, steps = 20): Stroke {
  return {
    points: Array.from({ length: steps + 1 }, (_, i) => {
      const a = (i / steps) * Math.PI * 2
      return { x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r }
    }),
  }
}

describe('sketch-match core', () => {
  const sampleIcons = [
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
      id: 'chevron-right',
      body: '<path fill="none" stroke="currentColor" stroke-width="2" d="m9 6 6 6-6 6"/>',
      width: 24,
      height: 24,
    },
    {
      id: 'square-filled',
      body: '<rect x="4" y="4" width="16" height="16" fill="currentColor"/>',
      width: 24,
      height: 24,
    },
    {
      id: 'arrow-right',
      body: '<path fill="none" stroke="currentColor" stroke-width="2" d="M5 12h14m-6-6 6 6-6 6"/>',
      width: 24,
      height: 24,
    },
  ]

  it('rasterizes stroked and filled SVG icons cleanly', () => {
    const plusBmp = rasterizeIconSvg(sampleIcons[0], 32)
    const filledBmp = rasterizeIconSvg(sampleIcons[3], 32)

    expect(plusBmp.data.some(v => v > 0.5)).toBe(true)
    expect(filledBmp.data.some(v => v > 0.8)).toBe(true)

    // Contour extraction turns solid interior down while preserving boundary edges
    const contours = extractContours(normalizeBitmap(filledBmp, 32))
    const center = contours.data[16 * 32 + 16]
    const edge = contours.data[4 * 32 + 16]
    expect(edge).toBeGreaterThan(center)
  })

  it.each<SketchAlgorithm>([
    'hybrid',
    'hog',
    'distance-grid',
    'dhash',
  ])(
    'matches basic sketches and round-trips binary serialization (%s)',
    (algorithm) => {
      const index = buildIndexFromIcons(sampleIcons, { algorithm })
      const buffer = serializeIndex(index)
      const restored = deserializeIndex(buffer)

      expect(restored.algorithm).toBe(algorithm)
      expect(restored.ids).toEqual(index.ids)
      expect(restored.dims).toBe(index.dims)

      const plusMatches = matchStrokes(restored, [
        poly([
          [50, 10],
          [50, 90],
        ]),
        poly([
          [10, 50],
          [90, 50],
        ]),
      ])
      expect(plusMatches[0].id).toBe('plus')

      const circleMatches = matchStrokes(restored, [
        circleStroke(50, 50, 35),
      ])
      expect(circleMatches[0].id).toBe('circle')

      const squareMatches = matchStrokes(restored, [
        poly([
          [15, 15],
          [85, 15],
          [85, 85],
          [15, 85],
          [15, 15],
        ]),
      ])
      expect(squareMatches[0].id).toBe('square-filled')
    },
  )

  it('supports mirror and 90-degree rotation matching', () => {
    const index = buildIndexFromIcons(sampleIcons, { algorithm: 'hybrid' })

    // Draw a left-pointing chevron `<` and match against `chevron-right` with mirror=true
    const leftChevron = [
      poly([
        [66, 16],
        [32, 50],
        [66, 84],
      ]),
    ]
    const mirrored = matchStrokes(index, leftChevron, { mirror: true })
    expect(mirrored[0].id).toBe('chevron-right')

    // Draw a downward arrow and match against `arrow-right` with rotate=true
    const downArrow = [
      poly([
        [50, 14],
        [50, 84],
      ]),
      poly([
        [24, 58],
        [50, 84],
        [76, 58],
      ]),
    ]
    const rotated = matchStrokes(index, downArrow, { rotate: true })
    expect(rotated[0].id).toBe('arrow-right')
  })

  it('supports merging indexes, filterIds, and icon-to-icon similarity', () => {
    const a = buildIndexFromIcons(sampleIcons.slice(0, 2), { algorithm: 'hybrid' })
    const b = buildIndexFromIcons(sampleIcons.slice(2), { algorithm: 'hybrid' })
    const merged = mergeIndexes([a, b])

    expect(merged.ids).toEqual(sampleIcons.map(i => i.id))

    const filtered = matchIcon(merged, sampleIcons[0], {
      filterIds: new Set(['plus', 'circle']),
    })
    expect(filtered.map(m => m.id)).toEqual(['plus', 'circle'])
  })

  it('rejects corrupt binary buffers cleanly', () => {
    expect(() => deserializeIndex(new ArrayBuffer(8))).toThrow()
    expect(() => deserializeIndex(new ArrayBuffer(64))).toThrow()
  })
})

describe('sketch-match on real Iconify sets', () => {
  it('matches rough sketches in lucide (stroked icons)', async () => {
    const { default: lucide } = await import('@iconify/json/json/lucide.json') as unknown as { default: IconifyJSONLike }
    const index = buildIndexFromIconifyJSON(lucide, { algorithm: 'hybrid' })

    const cases: { expected: RegExp, strokes: Stroke[] }[] = [
      {
        expected: /^plus$/,
        strokes: [
          poly([
            [50, 12],
            [51, 88],
          ]),
          poly([
            [14, 51],
            [87, 49],
          ]),
        ],
      },
      {
        expected: /^check$/,
        strokes: [
          poly([
            [16, 54],
            [40, 78],
            [86, 22],
          ]),
        ],
      },
      {
        expected: /^chevron-right$/,
        strokes: [
          poly([
            [34, 16],
            [68, 50],
            [33, 84],
          ]),
        ],
      },
      {
        expected: /^arrow-right$/,
        strokes: [
          poly([
            [14, 50],
            [84, 50],
          ]),
          poly([
            [56, 22],
            [84, 50],
            [56, 78],
          ]),
        ],
      },
      {
        expected: /^download$/,
        strokes: [
          poly([
            [50, 14],
            [50, 62],
          ]),
          poly([
            [32, 46],
            [50, 64],
            [68, 46],
          ]),
          poly([
            [16, 66],
            [16, 84],
            [84, 84],
            [84, 66],
          ]),
        ],
      },
      {
        expected: /^house$/,
        strokes: [
          poly([
            [14, 48],
            [50, 16],
            [86, 48],
          ]),
          poly([
            [24, 46],
            [24, 86],
            [76, 86],
            [76, 46],
          ]),
        ],
      },
      {
        expected: /^clock/,
        strokes: [
          circleStroke(50, 50, 36),
          poly([
            [50, 26],
            [50, 50],
            [68, 60],
          ]),
        ],
      },
      {
        expected: /^heart$/,
        strokes: [
          poly([
            [50, 82],
            [18, 52],
            [16, 32],
            [30, 18],
            [44, 22],
            [50, 32],
            [56, 22],
            [70, 18],
            [84, 32],
            [82, 52],
            [50, 82],
          ]),
        ],
      },
    ]

    for (const c of cases) {
      const top5 = matchStrokes(index, c.strokes, { limit: 5 }).map(m => m.id)
      expect(top5.some(id => c.expected.test(id)), `Expected ${c.expected} in [${top5.join(', ')}]`).toBe(true)
    }
  })

  it('matches rough sketches in mdi (filled icons)', async () => {
    const { default: mdi } = await import('@iconify/json/json/mdi.json') as unknown as { default: IconifyJSONLike }
    const index = buildIndexFromIconifyJSON(mdi, { algorithm: 'hybrid' })

    const cases: { expected: RegExp, strokes: Stroke[] }[] = [
      {
        expected: /^plus$/,
        strokes: [
          poly([
            [50, 12],
            [51, 88],
          ]),
          poly([
            [14, 51],
            [87, 49],
          ]),
        ],
      },
      {
        expected: /^check$/,
        strokes: [
          poly([
            [16, 54],
            [40, 78],
            [86, 22],
          ]),
        ],
      },
      {
        expected: /^magnify/,
        strokes: [
          circleStroke(42, 42, 26),
          poly([
            [62, 62],
            [86, 86],
          ]),
        ],
      },
      {
        expected: /^clock/,
        strokes: [
          circleStroke(50, 50, 36),
          poly([
            [50, 26],
            [50, 50],
            [68, 60],
          ]),
        ],
      },
      {
        expected: /^play/,
        strokes: [
          poly([
            [26, 16],
            [82, 50],
            [26, 84],
            [26, 16],
          ]),
        ],
      },
    ]

    for (const c of cases) {
      const top5 = matchStrokes(index, c.strokes, { limit: 5 }).map(m => m.id)
      expect(top5.some(id => c.expected.test(id)), `Expected ${c.expected} in [${top5.join(', ')}]`).toBe(true)
    }
  })

  it('finds visually similar icons within and across real collections', async () => {
    const { default: lucide } = await import('@iconify/json/json/lucide.json') as unknown as { default: IconifyJSONLike }
    const { default: tabler } = await import('@iconify/json/json/tabler.json') as unknown as { default: IconifyJSONLike }

    const lucideIdx = buildIndexFromIconifyJSON(lucide, { algorithm: 'hybrid', includePrefix: true })
    const tablerIdx = buildIndexFromIconifyJSON(tabler, { algorithm: 'hybrid', includePrefix: true })
    const merged = mergeIndexes([lucideIdx, tablerIdx])

    const heartIcon = lucide.icons.heart
    const crossMatches = matchIcon(merged, {
      id: 'lucide:heart',
      body: heartIcon.body,
      width: heartIcon.width ?? lucide.width ?? 24,
      height: heartIcon.height ?? lucide.height ?? 24,
    }, { limit: 10 }).map(m => m.id)

    expect(crossMatches[0]).toBe('lucide:heart')
    expect(crossMatches.some(id => id.startsWith('tabler:heart'))).toBe(true)

    // matchById excludes self and finds visually similar icons in the same collection
    const localIdx = buildIndexFromIconifyJSON(lucide, { algorithm: 'hybrid' })
    const similar = matchById(localIdx, 'heart', { limit: 8 }).map(m => m.id)
    expect(similar).not.toContain('heart')
    expect(similar.length).toBe(8)
    expect(similar.some(id => id.startsWith('heart-'))).toBe(true)
  })
})
