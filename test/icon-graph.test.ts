import type { AliasTable } from 'gpu-icons-search/fallback'
import type { IconifyJSONLike } from 'sketch-svg-match'
import { createRequire } from 'node:module'
import { createIndex } from 'sketch-svg-match'
import { describe, expect, it } from 'vitest'
import {
  buildFisheyeDomeGrid,
  buildIconRelationGraph,
  computeViewportEdgeFade,
  expandIconGraphFromNodes,
  isGraphViewSupported,
  pickCenterMatches,
  pickCollectionHubs,
  pickDefaultGraphRoot,
  projectFisheye,
  pruneDistantGraphNodes,
  resolveScreenOverlaps,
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

describe('isGraphViewSupported', () => {
  it('disables graph view on home index, collection/all, and Flags collections', () => {
    expect(isGraphViewSupported({ isHome: true, collectionId: 'all' })).toBe(false)
    expect(isGraphViewSupported({ isHome: true, collectionId: 'lucide' })).toBe(false)
    expect(isGraphViewSupported({ isHome: false, collectionId: 'all' })).toBe(false)
    expect(isGraphViewSupported({ isHome: false, collectionId: 'flag', collectionCategory: 'Flags' })).toBe(false)
    expect(isGraphViewSupported({ isHome: false, collectionId: 'circle-flags', collectionCategory: 'Flags' })).toBe(false)
    expect(isGraphViewSupported({ isHome: false, collectionId: 'lucide', collectionCategory: 'UI 24px' })).toBe(true)
    expect(isGraphViewSupported({ isHome: false, collectionId: 'logos', collectionCategory: 'Logos' })).toBe(true)
    expect(isGraphViewSupported({ isHome: false, collectionId: 'favorited' })).toBe(true)
  })
})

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

describe('pickCenterMatches', () => {
  const pool = [
    'arrow-right',
    'arrow-left',
    'arrow-up',
    'arrow-down',
    'chevron-right',
    'move',
    'home',
  ]

  it('selects multiple top confident matches for active search or sketch drawing (not capped at 5)', () => {
    const searchCenters = pickCenterMatches(pool, { search: 'arrow', searchDriven: true })
    expect(searchCenters).toEqual([
      'arrow-right',
      'arrow-left',
      'arrow-up',
      'arrow-down',
    ])

    const sketchCenters = pickCenterMatches(pool, { isSketch: true, searchDriven: true })
    expect(sketchCenters).toEqual(pool)

    // With scores: picks all >90% matches even when more than 5 exist
    const manyPool = Array.from({ length: 16 }, (_, i) => `match-${i}`)
    const manyScores = new Map<string, number>()
    for (let i = 0; i < 12; i++)
      manyScores.set(`match-${i}`, 0.99 - i * 0.005)
    for (let i = 12; i < 16; i++)
      manyScores.set(`match-${i}`, 0.72 - (i - 12) * 0.05)

    const topScoredCenters = pickCenterMatches(manyPool, {
      search: 'match',
      searchDriven: true,
      scores: manyScores,
    })
    expect(topScoredCenters.length).toBe(12)
    expect(topScoredCenters).toEqual(manyPool.slice(0, 12))

    // Explicit focus collapses back to a single centered icon
    expect(pickCenterMatches(pool, { focus: 'move', search: 'arrow', searchDriven: true })).toEqual(['move'])

    // Clicking a related icon outside search results works when fallbackPool is provided
    expect(pickCenterMatches(['arrow-right', 'arrow-left'], {
      focus: 'chevron-right',
      search: 'arrow',
      searchDriven: false,
      fallbackPool: pool,
    })).toEqual(['chevron-right'])

    // Without fallbackPool (search-only mode), focus outside search results falls back to top search matches
    expect(pickCenterMatches(['arrow-right', 'arrow-left'], {
      focus: 'chevron-right',
      search: 'arrow',
      searchDriven: false,
    })).toEqual(['arrow-right', 'arrow-left'])

    // Empty search results always produce an empty root list even with a fallbackPool
    expect(pickCenterMatches([], {
      focus: 'home',
      search: 'zzz',
      fallbackPool: pool,
    })).toEqual([])
  })

  it('picks diverse collection overview hubs across categories or concepts when overview is true', () => {
    const hubs = pickCollectionHubs(
      [
        'home',
        'house',
        'arrow-right',
        'arrow-left',
        'star',
        'mail',
        'user',
        'settings',
        'folder',
      ],
      {
        categories: {
          Navigation: ['arrow-right', 'arrow-left'],
          Home: ['home', 'house'],
          Social: ['user', 'star'],
          Communication: ['mail'],
          System: ['settings', 'folder'],
        },
        maxHubs: 5,
      },
    )
    expect(hubs.length).toBe(5)
    // Should not pick both `home` and `house` or both `arrow-right` and `arrow-left`
    expect(hubs.includes('home') && hubs.includes('house')).toBe(false)
    expect(hubs.includes('arrow-right') && hubs.includes('arrow-left')).toBe(false)

    const overviewCenters = pickCenterMatches(pool, { overview: true, maxCenters: 4 })
    expect(overviewCenters.length).toBe(4)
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

  it('shows search results with higher priority alongside related icons by default, and restricts strictly when searchOnly is true', () => {
    const searchMatches = ['home', 'home-outline']

    const mixedGraph = buildIconRelationGraph({
      rootId: 'home',
      rootIds: ['home'],
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      searchMatches,
      searchOnly: false,
      maxDepth: 3,
    })

    const mixedById = new Map(mixedGraph.nodes.map(n => [n.id, n]))
    expect(mixedById.get('home')?.isSearchMatch).toBe(true)
    expect(mixedById.get('home-outline')?.isSearchMatch).toBe(true)
    expect(mixedById.get('home-outline')?.depth).toBe(1)

    // Related non-matching icons (like `house`) are also shown with lower priority
    const relatedNodes = mixedGraph.nodes.filter(n => !n.isSearchMatch)
    expect(relatedNodes.length).toBeGreaterThan(0)
    expect(mixedById.get('house')?.isSearchMatch).toBe(false)

    // Search match at depth 1 sits closer to center than non-matching related icons at depth 1
    const matchL1 = mixedById.get('home-outline')!
    const relatedL1 = mixedGraph.nodes.filter(n => n.depth === 1 && !n.isSearchMatch)
    expect(relatedL1.length).toBeGreaterThan(0)
    const matchDist = Math.hypot(matchL1.worldX, matchL1.worldY)
    const avgRelatedDist = relatedL1.reduce((sum, n) => sum + Math.hypot(n.worldX, n.worldY), 0) / relatedL1.length
    expect(matchDist).toBeLessThan(avgRelatedDist)

    // In searchOnly mode, only search matches may appear in the initial graph and during expansion
    const searchOnlyGraph = buildIconRelationGraph({
      rootId: 'home',
      rootIds: ['home'],
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      searchMatches,
      searchOnly: true,
      maxDepth: 3,
    })

    expect(searchOnlyGraph.nodes.map(n => n.id).sort()).toEqual(['home', 'home-outline'])
    expect(searchOnlyGraph.nodes.every(n => n.isSearchMatch)).toBe(true)

    const expanded = expandIconGraphFromNodes({
      graph: searchOnlyGraph,
      frontierIds: ['home-outline'],
      expandedIds: new Set(['home']),
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      searchMatches,
      searchOnly: true,
    })
    expect(expanded).toBeNull()
  })

  it('includes visually related icons when searching in visual mode unless searchOnly is enabled', () => {
    const visualMixed = buildIconRelationGraph({
      rootId: 'tent',
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      searchMatches: ['tent'],
      searchOnly: false,
      relationMode: 'visual',
      maxDepth: 2,
    })
    const visualIds = new Set(visualMixed.nodes.map(n => n.id))
    expect(visualIds.has('tent')).toBe(true)
    expect(visualIds.has('triangle')).toBe(true)
    expect(visualMixed.nodes.find(n => n.id === 'triangle')?.isSearchMatch).toBe(false)

    const visualSearchOnly = buildIconRelationGraph({
      rootId: 'tent',
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      searchMatches: ['tent'],
      searchOnly: true,
      relationMode: 'visual',
      maxDepth: 2,
    })
    expect(visualSearchOnly.nodes.map(n => n.id)).toEqual(['tent'])
  })

  it('places multiple confident center icons at depth 0 when rootIds are provided', () => {
    const graph = buildIconRelationGraph({
      rootId: 'arrow-right',
      rootIds: [
        'arrow-right',
        'arrow-left',
        'arrow-up',
        'arrow-down',
      ],
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      maxDepth: 2,
    })

    expect(graph.rootIds).toEqual([
      'arrow-right',
      'arrow-left',
      'arrow-up',
      'arrow-down',
    ])
    const roots = graph.nodes.filter(n => n.depth === 0)
    expect(roots.map(r => r.id)).toEqual(graph.rootIds)
    // Primary root sits at origin while peer center matches form a compact ring around it
    expect(roots[0].worldX).toBe(0)
    expect(roots[0].worldY).toBe(0)
    for (const peer of roots.slice(1)) {
      const dist = Math.hypot(peer.worldX, peer.worldY)
      expect(dist).toBeGreaterThan(40)
      expect(dist).toBeLessThan(120)
    }

    // In overview mode, all depth-0 hubs sit on an open symmetrical ring with no fake root at origin
    const overviewGraph = buildIconRelationGraph({
      rootId: 'home',
      rootIds: [
        'home',
        'arrow-right',
        'star',
        'tent',
      ],
      overview: true,
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      maxDepth: 2,
    })
    expect(overviewGraph.isOverview).toBe(true)
    const overviewRoots = overviewGraph.nodes.filter(n => n.depth === 0)
    expect(overviewRoots.length).toBe(4)
    for (const hub of overviewRoots) {
      const dist = Math.hypot(hub.worldX, hub.worldY)
      expect(dist).toBeGreaterThan(70)
      expect(dist).toBeLessThan(120)
    }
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

    // Visual mode completes cleanly with strict budget/deadline without hanging
    const visualGraph = buildIconRelationGraph({
      rootId: 'tent',
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      relationMode: 'visual',
      maxDepth: 4,
      timeBudgetMs: 50,
    })
    expect(visualGraph.rootId).toBe('tent')
    expect(visualGraph.nodes.some(n => n.id === 'triangle')).toBe(true)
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

  it('auto-offloads distant offscreen nodes and re-opens remaining boundary nodes for reload', () => {
    const graph = buildIconRelationGraph({
      rootId: 'home',
      pool,
      sketchIndex,
      aliasIndex: realAliasIndex,
      maxDepth: 3,
    })
    const expandedIds = new Set(graph.nodes.map(n => n.id))

    // Pan camera far right (+900, 0) so nodes on the left side fall beyond offloadRadius
    const pruned = pruneDistantGraphNodes({
      graph,
      cameraX: 900,
      cameraY: 0,
      offloadRadius: 850,
      softMaxNodes: Math.max(2, graph.nodes.length - 4),
      expandedIds,
    })

    expect(pruned).not.toBeNull()
    expect(pruned!.removedCount).toBeGreaterThan(0)
    expect(pruned!.graph.nodes.length).toBe(graph.nodes.length - pruned!.removedCount)
    // Root stays anchored
    expect(pruned!.graph.nodes.some(n => n.id === 'home')).toBe(true)
    // Pruned nodes and boundary parents are unmarked so dragging back can reload them
    expect(expandedIds.size).toBeLessThan(graph.nodes.length)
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

  it('resolves screen-space overlaps with minimal spacing including wide non-1:1 icons', () => {
    const boxes = [
      {
        id: 'root',
        x: 500,
        y: 350,
        halfW: 24,
        halfH: 24,
        pinned: true,
      },
      {
        id: 'wide',
        x: 520,
        y: 350,
        halfW: 40,
        halfH: 18,
      },
      {
        id: 'near',
        x: 530,
        y: 354,
        halfW: 18,
        halfH: 18,
      },
    ]
    resolveScreenOverlaps(boxes, 12, 8)

    // Pinned root does not move
    expect(boxes[0].x).toBe(500)
    expect(boxes[0].y).toBe(350)

    // Every pair must respect half-extents + minimal gap along at least one axis
    for (let i = 0; i < boxes.length; i++) {
      for (let j = i + 1; j < boxes.length; j++) {
        const a = boxes[i]
        const b = boxes[j]
        const separatedX = Math.abs(b.x - a.x) >= a.halfW + b.halfW + 11.5
        const separatedY = Math.abs(b.y - a.y) >= a.halfH + b.halfH + 11.5
        expect(separatedX || separatedY).toBe(true)
      }
    }
  })

  it('lays out large multi-root top-match clusters (>7 roots) in concentric rings without overlap', () => {
    const manyPool = Array.from({ length: 30 }, (_, i) => `arrow-item-${i}`)
    const rootIds = manyPool.slice(0, 12)
    const graph = buildIconRelationGraph({
      rootId: rootIds[0],
      rootIds,
      pool: manyPool,
      searchMatches: manyPool,
      maxDepth: 2,
    })

    expect(graph.rootIds.length).toBe(12)
    const roots = graph.nodes.filter(n => n.depth === 0)
    expect(roots.length).toBe(12)

    // No two roots overlap
    for (let i = 0; i < roots.length; i++) {
      for (let j = i + 1; j < roots.length; j++) {
        const dist = Math.hypot(roots[i].worldX - roots[j].worldX, roots[i].worldY - roots[j].worldY)
        expect(dist).toBeGreaterThan(80)
      }
    }
  })

  it('fades smoothly near all four viewport edges', () => {
    const vp = { width: 1000, height: 700 }
    expect(computeViewportEdgeFade(500, 350, vp, 100, 90)).toBe(1)
    expect(computeViewportEdgeFade(45, 350, vp, 100, 90)).toBeCloseTo(0.5, 2)
    expect(computeViewportEdgeFade(955, 350, vp, 100, 90)).toBeCloseTo(0.5, 2)
    expect(computeViewportEdgeFade(0, 350, vp, 100, 90)).toBe(0)
    expect(computeViewportEdgeFade(500, 700, vp, 100, 90)).toBe(0)
  })
})
