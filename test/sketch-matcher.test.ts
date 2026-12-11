import type { Stroke } from 'sketch-svg-match'
import type {
  SketchMatchWorkerLike,
  SketchMatchWorkerRequest,
  SketchMatchWorkerResponse,
  SketchMatchWorkerScopeLike,
} from '../src/utils/sketch-matcher'
import { createIndex } from 'sketch-svg-match'
import { afterEach, describe, expect, it, vi } from 'vitest'
import {
  areStringArraysEqual,
  computeLiveRefreshPolicy,
  createAdaptiveSketchScheduler,
  createWorkerSketchMatcher,
  registerSketchMatchWorker,
} from '../src/utils/sketch-matcher'

function poly(pts: [number, number][]): Stroke {
  return {
    points: pts.map(([x, y]) => ({ x, y })),
  }
}

function createMockWorkerPair() {
  const workerMessageListeners: ((event: { data: SketchMatchWorkerRequest }) => void)[] = []
  const hostMessageListeners: ((event: { data: SketchMatchWorkerResponse }) => void)[] = []
  const hostErrorListeners: ((event: { message?: string }) => void)[] = []
  const postedRequests: SketchMatchWorkerRequest[] = []
  let terminated = false

  const workerScope: SketchMatchWorkerScopeLike = {
    addEventListener(_type, listener) {
      workerMessageListeners.push(listener)
    },
    postMessage(message) {
      queueMicrotask(() => {
        if (terminated)
          return
        for (const listener of hostMessageListeners)
          listener({ data: message })
      })
    },
  }

  registerSketchMatchWorker(workerScope)

  const workerClient: SketchMatchWorkerLike = {
    addEventListener(type: 'message' | 'error', listener: any) {
      if (type === 'message')
        hostMessageListeners.push(listener)
      else
        hostErrorListeners.push(listener)
    },
    postMessage(message) {
      postedRequests.push(message)
      queueMicrotask(() => {
        if (terminated)
          return
        for (const listener of workerMessageListeners)
          listener({ data: message })
      })
    },
    terminate() {
      terminated = true
    },
  }

  return {
    workerClient,
    postedRequests,
    emitError(message: string) {
      for (const listener of hostErrorListeners)
        listener({ message })
    },
    isTerminated: () => terminated,
  }
}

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
]

const plusStrokes: Stroke[] = [
  poly([
    [50, 10],
    [50, 90],
  ]),
  poly([
    [10, 50],
    [90, 50],
  ]),
]

const circleStrokes: Stroke[] = [
  {
    points: Array.from({ length: 21 }, (_, i) => {
      const a = (i / 20) * Math.PI * 2
      return { x: 50 + Math.cos(a) * 35, y: 50 + Math.sin(a) * 35 }
    }),
  },
]

describe('worker sketch matcher', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('syncs indexes incrementally and matches off-thread through worker protocol', async () => {
    vi.stubGlobal('Worker', class MockWorker {})
    const pair = createMockWorkerPair()
    const matcher = createWorkerSketchMatcher(() => pair.workerClient)

    const idxA = createIndex(sampleIcons.slice(0, 2), { algorithm: 'hybrid' })
    const idxB = createIndex(sampleIcons.slice(2), { algorithm: 'hybrid' })

    // First query syncs idxA
    const first = await matcher.match(idxA, plusStrokes, 10)
    expect(first.ids[0]).toBe('plus')
    expect(first.elapsedMs).toBeGreaterThanOrEqual(0)

    const syncs1 = pair.postedRequests.filter(m => m.type === 'sync')
    expect(syncs1).toHaveLength(1)
    expect(syncs1[0].added).toHaveLength(1)

    // Repeat query against same index sends NO additional sync message
    const second = await matcher.match(idxA, circleStrokes, 10)
    expect(second.ids[0]).toBe('circle')
    expect(pair.postedRequests.filter(m => m.type === 'sync')).toHaveLength(1)

    // Progressive chunk arrival [idxA, idxB] only transfers idxB
    const third = await matcher.match([idxA, idxB], plusStrokes, 10)
    expect(third.ids).toContain('plus')
    expect(third.ids).toContain('square-filled')
    const syncs3 = pair.postedRequests.filter(m => m.type === 'sync')
    expect(syncs3).toHaveLength(2)
    expect(syncs3[1].added).toHaveLength(1)
    expect(syncs3[1].keepIds).toHaveLength(2)

    // Switching scope to [idxB] evicts idxA without re-sending idxB
    const fourth = await matcher.match([idxB], plusStrokes, 10)
    expect(fourth.ids).not.toContain('plus')
    const syncs4 = pair.postedRequests.filter(m => m.type === 'sync')
    expect(syncs4).toHaveLength(3)
    expect(syncs4[2].added).toHaveLength(0)
    expect(syncs4[2].keepIds).toHaveLength(1)

    // clear() sends clear message and forces resync on next query
    matcher.clear()
    expect(pair.postedRequests.some(m => m.type === 'clear')).toBe(true)

    const fifth = await matcher.match(idxA, plusStrokes, 10)
    expect(fifth.ids[0]).toBe('plus')
    expect(pair.postedRequests.filter(m => m.type === 'sync')).toHaveLength(4)

    matcher.dispose()
    expect(pair.isTerminated()).toBe(true)
  })

  it('recovers cleanly after a worker crash', async () => {
    vi.stubGlobal('Worker', class MockWorker {})
    let pairsCreated = 0
    let activePair = createMockWorkerPair()
    const matcher = createWorkerSketchMatcher(() => {
      pairsCreated++
      if (pairsCreated > 1)
        activePair = createMockWorkerPair()
      return activePair.workerClient
    })

    const idx = createIndex(sampleIcons, { algorithm: 'hybrid' })
    const inflight = matcher.match(idx, plusStrokes, 10)
    activePair.emitError('simulated worker crash')
    await expect(inflight).rejects.toThrow('simulated worker crash')

    // Next match recreates worker and succeeds
    const recovered = await matcher.match(idx, circleStrokes, 10)
    expect(pairsCreated).toBe(2)
    expect(recovered.ids[0]).toBe('circle')
    matcher.dispose()
  })

  it('matches grouped results off-thread with scores, groupTotals, and filterIds', async () => {
    vi.stubGlobal('Worker', class MockWorker {})
    const pair = createMockWorkerPair()
    const matcher = createWorkerSketchMatcher(() => pair.workerClient)
    const idx = createIndex(sampleIcons, { algorithm: 'hybrid' })

    const grouped = await matcher.matchGrouped(idx, plusStrokes)
    expect(grouped.matches[0].id).toBe('plus')
    expect(grouped.matches[0].score).toBeGreaterThan(0.95)
    expect(grouped.groupTotals?.['95']).toBeGreaterThanOrEqual(1)

    const filtered = await matcher.matchGrouped(idx, plusStrokes, {
      filterIds: new Set(['circle', 'square-filled']),
      includeBelowMinScore: true,
    })
    expect(filtered.matches.map(m => m.id).sort()).toEqual(['circle', 'square-filled'])
    matcher.dispose()
  })

  it('falls back to synchronous matching when Worker is unavailable', async () => {
    vi.stubGlobal('Worker', undefined)
    const createWorker = vi.fn()
    const matcher = createWorkerSketchMatcher(createWorker)

    const idx = createIndex(sampleIcons, { algorithm: 'hybrid' })
    const result = await matcher.match(idx, circleStrokes, 10)
    expect(createWorker).not.toHaveBeenCalled()
    expect(result.ids[0]).toBe('circle')
  })
})

describe('adaptive sketch refresh scheduler', () => {
  it('stays in fast throttle mode on quick devices', () => {
    const scheduler = createAdaptiveSketchScheduler()
    expect(scheduler.getPolicy()).toEqual({
      mode: 'throttle',
      delayMs: 60,
      deferMidStrokeCommit: false,
    })

    scheduler.recordMetrics({ matchMs: 2, commitMs: 6 })
    const policy = scheduler.getPolicy()
    expect(policy.mode).toBe('throttle')
    expect(policy.delayMs).toBe(60)
    expect(policy.deferMidStrokeCommit).toBe(false)
  })

  it('widens throttle interval on moderate devices', () => {
    const policy = computeLiveRefreshPolicy(22, 8)
    expect(policy.mode).toBe('throttle')
    expect(policy.delayMs).toBeGreaterThanOrEqual(140)
    expect(policy.deferMidStrokeCommit).toBe(false)
  })

  it('switches to pause-debounced updates when DOM commits are slow', () => {
    const scheduler = createAdaptiveSketchScheduler()
    scheduler.recordMetrics({ commitMs: 40 })

    const policy = scheduler.getPolicy()
    expect(policy.mode).toBe('debounce')
    expect(policy.delayMs).toBe(180)
    expect(policy.deferMidStrokeCommit).toBe(true)
  })

  it('switches to pause-debounced updates immediately when off-thread matching is slow', () => {
    const scheduler = createAdaptiveSketchScheduler()
    scheduler.recordMetrics({ matchMs: 38 })

    const policy = scheduler.getPolicy()
    expect(policy.mode).toBe('debounce')
    expect(policy.deferMidStrokeCommit).toBe(true)
  })

  it('recovers back to throttle mode after subsequent fast frames', () => {
    const scheduler = createAdaptiveSketchScheduler()
    scheduler.recordMetrics({ commitMs: 40, matchMs: 35 })
    expect(scheduler.getPolicy().mode).toBe('debounce')

    for (let i = 0; i < 6; i++)
      scheduler.recordMetrics({ commitMs: 5, matchMs: 2 })

    const policy = scheduler.getPolicy()
    expect(policy.mode).toBe('throttle')
    expect(policy.deferMidStrokeCommit).toBe(false)
  })
})

describe('areStringArraysEqual', () => {
  it('compares string arrays accurately', () => {
    const arr = ['a', 'b']
    expect(areStringArraysEqual(arr, arr)).toBe(true)
    expect(areStringArraysEqual(['a', 'b'], ['a', 'b'])).toBe(true)
    expect(areStringArraysEqual(['a', 'b'], ['b', 'a'])).toBe(false)
    expect(areStringArraysEqual(['a'], ['a', 'b'])).toBe(false)
    expect(areStringArraysEqual(null, null)).toBe(true)
    expect(areStringArraysEqual(null, [])).toBe(false)
  })
})
