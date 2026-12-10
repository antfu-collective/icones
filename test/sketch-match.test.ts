import type { IconifyJSONLike, SketchAlgorithm, Stroke } from 'sketch-svg-match'
import {
  createIndex,
  deserializeIndex,
  filterIndex,
  isSketchIndexBuffer,
  match,
  matchById,
  mergeIndexes,
  mergeMatches,
  prepareQuery,
  serializeIndex,
} from 'sketch-svg-match'
import { describe, expect, it } from 'vitest'
import { resolveIconifyIcon } from '../src/utils/iconify-alias'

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

describe('sketch-svg-match integration', () => {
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

  it.each<SketchAlgorithm>([
    'hybrid',
    'hog',
    'distance-grid',
    'dhash',
  ])(
    'matches basic sketches and round-trips binary serialization (%s)',
    (algorithm) => {
      const index = createIndex(sampleIcons, { algorithm })
      const buffer = serializeIndex(index)
      const restored = deserializeIndex(buffer)

      expect(restored.algorithm).toBe(algorithm)
      expect(restored.ids).toEqual(index.ids)
      expect(restored.dims).toBe(index.dims)

      const plusMatches = match(restored, [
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

      const circleMatches = match(restored, [
        circleStroke(50, 50, 35),
      ])
      expect(circleMatches[0].id).toBe('circle')

      const squareMatches = match(restored, [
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
    const index = createIndex(sampleIcons, { algorithm: 'hybrid' })

    // Draw a left-pointing chevron `<` and match against `chevron-right` with mirror=true
    const leftChevron = [
      poly([
        [66, 16],
        [32, 50],
        [66, 84],
      ]),
    ]
    const mirrored = match(index, leftChevron, { mirror: true })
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
    const rotated = match(index, downArrow, { rotate: true })
    expect(rotated[0].id).toBe('arrow-right')
  })

  it('supports merging indexes, filterIds, and icon-to-icon similarity', () => {
    const a = createIndex(sampleIcons.slice(0, 2), { algorithm: 'hybrid' })
    const b = createIndex(sampleIcons.slice(2), { algorithm: 'hybrid' })
    const merged = mergeIndexes([a, b])

    expect(merged.ids).toEqual(sampleIcons.map(i => i.id))

    const filtered = match(merged, sampleIcons[0], {
      filterIds: new Set(['plus', 'circle']),
    })
    expect(filtered.map(m => m.id)).toEqual(['plus', 'circle'])
  })

  it('rejects corrupt binary buffers cleanly', () => {
    expect(isSketchIndexBuffer(new ArrayBuffer(8))).toBe(false)
    expect(isSketchIndexBuffer(new ArrayBuffer(64))).toBe(false)
    expect(() => deserializeIndex(new ArrayBuffer(8))).toThrow()
    expect(() => deserializeIndex(new ArrayBuffer(64))).toThrow()

    const valid = serializeIndex(createIndex(sampleIcons, { algorithm: 'hybrid' }))
    expect(isSketchIndexBuffer(valid)).toBe(true)
  })

  it('matches standalone <svg> strings', () => {
    const svg = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path fill="none" stroke="currentColor" stroke-width="2" d="M12 5v14M5 12h14"/></svg>'
    const index = createIndex(sampleIcons, { algorithm: 'hybrid' })
    const matches = match(index, svg, { limit: 3 })
    expect(matches[0].id).toBe('plus')
  })

  it('supports multi-index matching, prepared queries, filterIndex, excludeIds, and mergeMatches', () => {
    const a = createIndex(sampleIcons.slice(0, 2), { algorithm: 'hybrid' })
    const b = createIndex(sampleIcons.slice(2), { algorithm: 'hybrid' })
    const merged = mergeIndexes([a, b])

    const strokes = [
      poly([
        [50, 10],
        [50, 90],
      ]),
      poly([
        [10, 50],
        [90, 50],
      ]),
    ]
    const fromMerged = match(merged, strokes, { limit: 5 })
    const fromChunks = match([a, b], strokes, { limit: 5 })
    expect(fromChunks).toEqual(fromMerged)

    // Prepared stroke query matches incrementally with mergeMatches
    const prepared = prepareQuery(strokes, { algorithm: 'hybrid' })!
    const incA = match(a, prepared, { limit: 5 })
    const incB = match(b, prepared, { limit: 5 })
    expect(mergeMatches(incA, incB, 5)).toEqual(fromMerged)

    // excludeIds removes specified entries
    const excluded = match([a, b], strokes, {
      limit: 5,
      excludeIds: new Set(['plus']),
    })
    expect(excluded.some(m => m.id === 'plus')).toBe(false)

    // prepareQuery with { index, id } and matchById work across chunks
    const idQuery = prepareQuery({
      index: [a, b],
      id: 'plus',
    })!
    const byIdMerged = matchById(merged, 'plus', { limit: 4 })
    const byIdChunks = matchById([a, b], 'plus', { limit: 4 })
    expect(byIdChunks).toEqual(byIdMerged)
    expect(match([a, b], idQuery, {
      limit: 4,
      excludeIds: new Set(['plus']),
    })).toEqual(byIdMerged)

    // filterIndex preserves matching entries for vector and dhash indexes
    const filtered = filterIndex(merged, id => id === 'plus' || id === 'circle')
    expect(filtered.ids).toEqual(['plus', 'circle'])
    expect(filtered.norms?.length).toBe(2)

    const dhashIdx = createIndex(sampleIcons, { algorithm: 'dhash' })
    const dhashFiltered = filterIndex(dhashIdx, id => id === 'circle')
    expect(dhashFiltered.ids).toEqual(['circle'])
    expect(dhashFiltered.vectors.length).toBe(dhashIdx.dims)

    // mergeMatches deduplicates keeping the higher score
    const deduped = mergeMatches(
      [
        { id: 'a', score: 0.9 },
        { id: 'b', score: 0.7 },
      ],
      [
        { id: 'b', score: 0.85 },
        { id: 'c', score: 0.6 },
      ],
      3,
    )
    expect(deduped).toEqual([
      { id: 'a', score: 0.9 },
      { id: 'b', score: 0.85 },
      { id: 'c', score: 0.6 },
    ])
  })

  it('resolves Iconify aliases including chained transforms and cycle protection', () => {
    const fakeSet: IconifyJSONLike = {
      prefix: 'demo',
      width: 24,
      height: 24,
      icons: {
        'chevron-right': {
          body: '<path fill="none" stroke="currentColor" stroke-width="2" d="m9 6 6 6-6 6"/>',
        },
        'chevron-left': {
          body: '<path fill="none" stroke="currentColor" stroke-width="2" d="m15 6-6 6 6 6"/>',
        },
      },
      aliases: {
        'next': { parent: 'chevron-right' },
        'prev': { parent: 'next', hFlip: true },
        'loop-a': { parent: 'loop-b' },
        'loop-b': { parent: 'loop-a' },
      },
    }

    const plain = resolveIconifyIcon(fakeSet, 'next')!
    expect(plain.canonicalName).toBe('chevron-right')
    expect(plain.hasTransform).toBe(false)
    expect(plain.icon.id).toBe('demo:next')

    const flipped = resolveIconifyIcon(fakeSet, 'prev')!
    expect(flipped.canonicalName).toBe('chevron-right')
    expect(flipped.hasTransform).toBe(true)
    expect(flipped.hFlip).toBe(true)

    // Matching the horizontally flipped alias should match chevron-left best
    const idx = createIndex(fakeSet, { algorithm: 'hybrid' })
    const q = prepareQuery({
      body: flipped.icon.body,
      width: flipped.icon.width,
      height: flipped.icon.height,
      left: flipped.icon.left,
      top: flipped.icon.top,
      hFlip: flipped.hFlip,
      vFlip: flipped.vFlip,
      rotate: flipped.rotate,
    }, { algorithm: 'hybrid' })!
    const matched = match(idx, q, { limit: 2 })
    expect(matched[0].id).toBe('chevron-left')

    // Cyclic aliases terminate cleanly
    expect(resolveIconifyIcon(fakeSet, 'loop-a')).toBeNull()
  })
})

describe('sketch-svg-match on real Iconify sets', () => {
  it('matches rough sketches in lucide (stroked icons)', async () => {
    const { default: lucide } = await import('@iconify/json/json/lucide.json') as unknown as { default: IconifyJSONLike }
    const index = createIndex(lucide, { algorithm: 'hybrid' })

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
      const top5 = match(index, c.strokes, { limit: 5 }).map(m => m.id)
      expect(top5.some(id => c.expected.test(id)), `Expected ${c.expected} in [${top5.join(', ')}]`).toBe(true)
    }
  })

  it('matches rough sketches in mdi (filled icons)', async () => {
    const { default: mdi } = await import('@iconify/json/json/mdi.json') as unknown as { default: IconifyJSONLike }
    const index = createIndex(mdi, { algorithm: 'hybrid' })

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
      const top5 = match(index, c.strokes, { limit: 5 }).map(m => m.id)
      expect(top5.some(id => c.expected.test(id)), `Expected ${c.expected} in [${top5.join(', ')}]`).toBe(true)
    }
  })

  it('finds visually similar icons within and across real collections', async () => {
    const { default: lucide } = await import('@iconify/json/json/lucide.json') as unknown as { default: IconifyJSONLike }
    const { default: tabler } = await import('@iconify/json/json/tabler.json') as unknown as { default: IconifyJSONLike }

    const lucideIdx = createIndex(lucide, { algorithm: 'hybrid', includePrefix: true })
    const tablerIdx = createIndex(tabler, { algorithm: 'hybrid', includePrefix: true })
    const merged = mergeIndexes([lucideIdx, tablerIdx])

    const heartIcon = lucide.icons.heart
    const crossMatches = match(merged, {
      body: heartIcon.body,
      width: heartIcon.width ?? lucide.width ?? 24,
      height: heartIcon.height ?? lucide.height ?? 24,
    }, { limit: 10 }).map(m => m.id)

    expect(crossMatches[0]).toBe('lucide:heart')
    expect(crossMatches.some(id => id.startsWith('tabler:heart'))).toBe(true)

    // matchById excludes self and finds visually similar icons in the same collection
    const localIdx = createIndex(lucide, { algorithm: 'hybrid' })
    const similar = matchById(localIdx, 'heart', { limit: 8 }).map(m => m.id)
    expect(similar).not.toContain('heart')
    expect(similar.length).toBe(8)
    expect(similar.some(id => id.startsWith('heart-'))).toBe(true)
  })

  it('matches Phosphor duotone (opacity=".2") icons and cross-style variants', { timeout: 15_000 }, async () => {
    const { default: ph } = await import('@iconify/json/json/ph.json') as unknown as { default: IconifyJSONLike }
    const phIdx = createIndex(ph, { algorithm: 'hybrid' })
    const phDuo = filterIndex(phIdx, id => id.endsWith('-duotone'))
    const clockStrokes = [
      circleStroke(50, 50, 36),
      poly([
        [50, 26],
        [50, 50],
        [68, 60],
      ]),
    ]
    const phClockTop5 = match(phDuo, clockStrokes, { limit: 5 }).map(m => m.id)
    expect(phClockTop5.some(id => id.startsWith('clock'))).toBe(true)

    // Cross-style Find Similar Icons: ph:clock-duotone should find ph:clock / ph:clock-fill, not unrelated circles
    const phClockSim = matchById(phIdx, 'clock-duotone', { limit: 5 }).map(m => m.id)
    expect(phClockSim.some(id => id === 'clock' || id === 'clock-fill' || id === 'clock-bold')).toBe(true)
  })

  it('matches Solar bold-duotone (opacity=".5") icons with their non-duotone counterparts', { timeout: 15_000 }, async () => {
    const { default: solar } = await import('@iconify/json/json/solar.json') as unknown as { default: IconifyJSONLike }
    const solarIdx = createIndex(solar, { algorithm: 'hybrid' })
    const solarClockSim = matchById(solarIdx, 'clock-circle-bold-duotone', { limit: 5 }).map(m => m.id)
    expect(solarClockSim.some(id => id.startsWith('clock-circle-'))).toBe(true)
    const solarCheckSim = matchById(solarIdx, 'check-circle-bold-duotone', { limit: 5 }).map(m => m.id)
    expect(solarCheckSim.some(id => id.startsWith('check-circle-'))).toBe(true)
  })

  it('matches mask-based twotone icons (icon-park-twotone)', { timeout: 15_000 }, async () => {
    const { default: iconPark } = await import('@iconify/json/json/icon-park-twotone.json') as unknown as { default: IconifyJSONLike }
    const parkIdx = createIndex(iconPark, { algorithm: 'hybrid' })
    const houseStrokes = [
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
    ]
    const parkHouseTop5 = match(parkIdx, houseStrokes, { limit: 5 }).map(m => m.id)
    expect(parkHouseTop5.some(id => id.includes('home'))).toBe(true)
  })
})
