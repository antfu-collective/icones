import type { AliasTable } from 'gpu-icons-search/fallback'
import type { IconifyJSONLike } from 'sketch-svg-match'
import { createRequire } from 'node:module'
import { createIndex } from 'sketch-svg-match'
import { describe, expect, it } from 'vitest'
import {
  buildFisheyeDomeGrid,
  buildIconRelationGraph,
  expandIconGraphFromNodes,
  pickDefaultGraphRoot,
  projectFisheye,
  sampleFisheyeEdgePath,
} from '../src/utils/icon-graph'
import { createAliasIndex, findRelatedIconsDetailed } from '../src/utils/related-icons'

const require = createRequire(import.meta.url)
const fallbackEntry = require.resolve('gpu-icons-search/fallback')
const aliasesJson = require(fallbackEntry.replace(/fallback\.mjs$/, 'aliases.json')) as AliasTable
const realAliasIndex = createAliasIndex(aliasesJson)

const SAMPLE_SET: IconifyJSONLike = {
  prefix: 'test',
  width: 24,
  height: 24,
  icons: {
    'home': { body: '<path d="M3 10l9-7 9 7v11H3z"/>' },
    'home-outline': { body: '<path d="M3 10l9-7 9 7v11H3z" fill="none" stroke="currentColor"/>' },
    'house': { body: '<path d="M4 11l8-6 8 6v10H4z"/>' },
    'house-plus': { body: '<path d="M4 11l8-6 8 6v10H4z M12 13v4 M10 15h4"/>' },
    'building': { body: '<path d="M5 3h14v18H5z"/>' },
    'door-open': { body: '<path d="M6 3h12v18H6z"/>' },
    'arrow-right': { body: '<path d="M5 12h14 M13 6l6 6-6 6"/>' },
    'arrow-left': { body: '<path d="M19 12H5 M11 6l-6 6 6 6"/>' },
    'arrow-up': { body: '<path d="M12 19V5 M6 11l6-6 6 6"/>' },
    'arrow-down': { body: '<path d="M12 5v14 M6 13l6 6 6-6"/>' },
    'chevron-right': { body: '<path d="M9 6l6 6-6 6"/>' },
    'tent': { body: '<path d="M3 20L12 4l9 16z"/>' },
    'triangle': { body: '<path d="M3 20L12 4l9 16z"/>' },
    'star': { body: '<path d="M12 2l3 7h7l-5.5 4 2 7L12 16l-6.5 4 2-7L2 9h7z"/>' },
    'sparkle': { body: '<path d="M12 2l2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z"/>' },
  },
}

describe('pickDefaultGraphRoot', () => {
  const pool = [
    '0-box',
    'alpha',
    'home',
    'arrow-right',
    'star',
  ]

  it('prefers explicit focus, then current, then top search match, then hub icon', () => {
    expect(pickDefaultGraphRoot(pool, { focus: 'alpha', current: 'star', search: 'box' })).toBe('alpha')
    expect(pickDefaultGraphRoot(pool, { focus: 'missing', current: 'star', search: 'box' })).toBe('star')
    expect(pickDefaultGraphRoot(pool, { search: 'box' })).toBe('0-box')
    expect(pickDefaultGraphRoot(pool)).toBe('home')
    expect(pickDefaultGraphRoot([])).toBeNull()
  })
})

describe('buildIconRelationGraph', () => {
  const pool = Object.keys(SAMPLE_SET.icons)
  const sketchIndex = createIndex(SAMPLE_SET, { algorithm: 'hybrid', includePrefix: false })

  it('builds a multi-level network centered on rootId with both semantic and visual relations', () => {
    const graph = buildIconRelationGraph({
      rootId: 'home',
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      maxDepth: 3,
      relationMode: 'all',
    })

    expect(graph.rootId).toBe('home')
    expect(graph.nodes[0]).toMatchObject({
      id: 'home',
      depth: 0,
      worldX: 0,
      worldY: 0,
      kind: 'root',
    })

    const depths = new Set(graph.nodes.map(n => n.depth))
    expect(depths.has(0)).toBe(true)
    expect(depths.has(1)).toBe(true)

    const nodeIds = new Set(graph.nodes.map(n => n.id))
    expect(nodeIds.has('home-outline')).toBe(true)
    expect(nodeIds.has('house')).toBe(true)

    // All edge endpoints must reference existing nodes
    for (const edge of graph.edges) {
      expect(nodeIds.has(edge.source)).toBe(true)
      expect(nodeIds.has(edge.target)).toBe(true)
    }

    // Non-root nodes should be placed radially away from the origin
    for (const node of graph.nodes.slice(1)) {
      expect(Math.hypot(node.worldX, node.worldY)).toBeGreaterThan(80)
    }
  })

  it('surfaces search hints near the center when searching', () => {
    const graph = buildIconRelationGraph({
      rootId: 'arrow-right',
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      searchHints: ['arrow-right', 'arrow-left', 'chevron-right'],
      maxDepth: 2,
    })

    const l1Ids = graph.nodes.filter(n => n.depth === 1).map(n => n.id)
    expect(l1Ids).toEqual(expect.arrayContaining(['arrow-left', 'chevron-right']))
  })

  it('supports semantic-only and visual-only relation modes', () => {
    const visualOnly = findRelatedIconsDetailed(sketchIndex, 'tent', {
      relationMode: 'visual',
      aliasIndex: realAliasIndex,
      limit: 5,
    })
    expect(visualOnly.length).toBeGreaterThan(0)
    expect(visualOnly[0].id).toBe('triangle')
    expect(visualOnly[0].visualScore).toBeGreaterThan(0.5)

    const semanticGraph = buildIconRelationGraph({
      rootId: 'home',
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      relationMode: 'semantic',
      maxDepth: 2,
    })
    for (const edge of semanticGraph.edges)
      expect(edge.kind).toBe('semantic')
  })

  it('expands outward from frontier nodes while keeping existing node positions fixed', () => {
    const initial = buildIconRelationGraph({
      rootId: 'home',
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      maxDepth: 1,
      maxNodes: 8,
    })
    const initialCoords = new Map(initial.nodes.map(n => [
      n.id,
      { x: n.worldX, y: n.worldY },
    ]))
    const frontierIds = initial.nodes.filter(n => n.depth === 1).map(n => n.id)
    const expandedIds = new Set<string>(['home'])

    const expanded = expandIconGraphFromNodes({
      graph: initial,
      frontierIds,
      expandedIds,
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      branchCap: 4,
      maxTotalNodes: 40,
    })

    expect(expanded).not.toBeNull()
    expect(expanded!.addedNodes.length).toBeGreaterThan(0)
    expect(expanded!.graph.nodes.length).toBe(initial.nodes.length + expanded!.addedNodes.length)

    // Existing nodes stay pinned at their exact coordinates
    for (const node of expanded!.graph.nodes) {
      const prev = initialCoords.get(node.id)
      if (prev) {
        expect(node.worldX).toBe(prev.x)
        expect(node.worldY).toBe(prev.y)
      }
    }

    // Re-expanding the same already-visited frontier yields no duplicate work
    const repeat = expandIconGraphFromNodes({
      graph: expanded!.graph,
      frontierIds,
      expandedIds,
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
    })
    expect(repeat).toBeNull()
  })
})

describe('fisheye projection & geodesic edge curves', () => {
  const viewport = { width: 1000, height: 700 }
  const camera = { x: 0, y: 0, zoom: 1 }

  it('keeps the focal center magnified and compresses outer nodes monotonically', () => {
    const center = projectFisheye(0, 0, camera, viewport, 2.2)
    const mid = projectFisheye(220, 0, camera, viewport, 2.2)
    const far = projectFisheye(560, 0, camera, viewport, 2.2)

    expect(center.x).toBeCloseTo(500, 1)
    expect(center.y).toBeCloseTo(350, 1)
    expect(center.scale).toBeGreaterThan(mid.scale)
    expect(mid.scale).toBeGreaterThan(far.scale)
    expect(mid.x).toBeGreaterThan(center.x)
    expect(far.x).toBeGreaterThan(mid.x)
    expect(Math.abs(far.tiltY)).toBeGreaterThan(Math.abs(mid.tiltY))
    expect(center.tiltX).toBe(0)
    expect(center.tiltY).toBe(0)
  })

  it('behaves as a flat planar projection when distortion is 0', () => {
    const p = projectFisheye(120, -80, camera, viewport, 0)
    expect(p.x).toBeCloseTo(620, 1)
    expect(p.y).toBeCloseTo(270, 1)
    expect(p.tiltX).toBe(0)
    expect(p.tiltY).toBe(0)
  })

  it('produces curved geodesic SVG paths and dome grid lines', () => {
    const edge = sampleFisheyeEdgePath(-300, -240, 300, -240, camera, viewport, 2.4)
    expect(edge.visible).toBe(true)
    expect(edge.path.startsWith('M ')).toBe(true)
    expect(edge.path).toContain(' Q ')
    expect(Number.isFinite(edge.tipX)).toBe(true)
    expect(Number.isFinite(edge.tipY)).toBe(true)

    const grid = buildFisheyeDomeGrid(camera, viewport, 2.2)
    expect(grid.rings).toHaveLength(5)
    expect(grid.meridians).toHaveLength(8)
  })
})
