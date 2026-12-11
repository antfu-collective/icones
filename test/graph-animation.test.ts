import { describe, expect, it } from 'vitest'
import {
  CAMERA_PAN_SPRING,
  computeAlphaScale,
  computeAngleStaggerNorm,
  computeLeaveDriftTarget,
  computeSpawnPosition,
  createTransitionTimingPlan,
  edgePairKey,
  NODE_MOVE_SPRING,
  stepSpring1D,
  stepSpring2D,
} from '../src/utils/graph-animation'

describe('graph spring physics', () => {
  it('accelerates smoothly from rest with ease-in and settles cleanly at the target', () => {
    const state = { value: -260, velocity: 0 }
    // First 16ms step should ease in gently (small displacement, rising velocity)
    const moving1 = stepSpring1D(state, 0, 16, CAMERA_PAN_SPRING)
    expect(moving1).toBe(true)
    const step1Disp = state.value - (-260)
    expect(step1Disp).toBeGreaterThan(0)
    expect(step1Disp).toBeLessThan(8)
    const vel1 = state.velocity

    // Second 16ms step should move faster than the first (true ease-in acceleration)
    stepSpring1D(state, 0, 16, CAMERA_PAN_SPRING)
    const step2Disp = state.value - (-260 + step1Disp)
    expect(step2Disp).toBeGreaterThan(step1Disp)
    expect(state.velocity).toBeGreaterThan(vel1)

    // Advance until settled
    let stillMoving = true
    for (let i = 0; i < 120 && stillMoving; i++)
      stillMoving = stepSpring1D(state, 0, 16, CAMERA_PAN_SPRING)

    expect(stillMoving).toBe(false)
    expect(state.value).toBe(0)
    expect(state.velocity).toBe(0)
  })

  it('is frame-rate independent across 60fps, 120fps, and single-step evaluation', () => {
    const a = { value: -300, velocity: 25 }
    for (let i = 0; i < 10; i++)
      stepSpring1D(a, 0, 16, CAMERA_PAN_SPRING)

    const b = { value: -300, velocity: 25 }
    for (let i = 0; i < 20; i++)
      stepSpring1D(b, 0, 8, CAMERA_PAN_SPRING)

    const c = { value: -300, velocity: 25 }
    stepSpring1D(c, 0, 160, CAMERA_PAN_SPRING)

    expect(a.value).toBeCloseTo(c.value, 5)
    expect(b.value).toBeCloseTo(c.value, 5)
    expect(a.velocity).toBeCloseTo(c.velocity, 4)
    expect(b.velocity).toBeCloseTo(c.velocity, 4)
  })

  it('keeps critically damped node springs monotonic with zero overshoot', () => {
    const state = { x: -200, y: 150, vx: 0, vy: 0 }
    for (let i = 0; i < 100; i++) {
      stepSpring2D(state, 0, 0, 16, NODE_MOVE_SPRING)
      expect(state.x).toBeLessThanOrEqual(0)
      expect(state.y).toBeGreaterThanOrEqual(0)
    }
    expect(state.x).toBe(0)
    expect(state.y).toBe(0)
  })

  it('converges cleanly for overdamped springs as well', () => {
    const state = { value: 180, velocity: 0 }
    const overdamped = { omega: 10, zeta: 1.4 }
    let moving = true
    for (let i = 0; i < 180 && moving; i++)
      moving = stepSpring1D(state, 0, 16, overdamped)
    expect(moving).toBe(false)
    expect(state.value).toBe(0)
  })
})

describe('graph transition choreography', () => {
  it('stages focus transitions: camera leads, outgoing nodes fade, surviving icons glide, new icons bloom outward', () => {
    const now = 1000
    const farPlan = createTransitionTimingPlan('focus', now, 280, false)
    const nearPlan = createTransitionTimingPlan('focus', now, 20, false)

    // Longer pan distance gives the camera more lead time before related nodes rearrange
    expect(farPlan.panFactor).toBe(1)
    expect(nearPlan.panFactor).toBeLessThan(0.15)
    expect(farPlan.domeResetAt).toBeGreaterThan(nearPlan.domeResetAt)
    expect(farPlan.moveDelay(1, 0)).toBeGreaterThan(nearPlan.moveDelay(1, 0))
    expect(farPlan.enterDelay(1, 0)).toBeGreaterThan(nearPlan.enterDelay(1, 0))

    // Ordering: outgoing fade starts before surviving nodes rearrange, which starts before new nodes bloom in
    const leaveStart = farPlan.leaveDelay(0, 1)
    const moveD1 = farPlan.moveDelay(1, 0)
    const enterD1 = farPlan.enterDelay(1, 0)
    const enterD2 = farPlan.enterDelay(2, 0)
    const enterD3 = farPlan.enterDelay(3, 0)

    expect(leaveStart).toBeLessThan(moveD1)
    expect(moveD1).toBeLessThan(enterD1)
    expect(enterD1).toBeLessThan(enterD2)
    expect(enterD2).toBeLessThan(enterD3)
  })

  it('zeroes all delays when reduced motion is preferred', () => {
    const now = 5000
    const plan = createTransitionTimingPlan('focus', now, 300, true)
    expect(plan.domeResetAt).toBe(now)
    expect(plan.leaveDelay(2, 0.5)).toBe(0)
    expect(plan.moveDelay(2, 0.5)).toBe(0)
    expect(plan.enterDelay(3, 0.5)).toBe(0)
    expect(plan.edgeEnterDelay(2)).toBe(0)
    expect(plan.edgeLeaveDelay(2)).toBe(0)
  })

  it('keeps existing nodes immediate during drag frontier expansion while gently staggering new frontier nodes', () => {
    const plan = createTransitionTimingPlan('expand', 1000, 0, false)
    expect(plan.moveDelay(2, 0.5)).toBe(0)
    expect(plan.leaveDelay(0, 0.5)).toBe(0)
    expect(plan.enterDelay(2, 0.5)).toBeGreaterThan(0)
    expect(plan.enterDelay(2, 0.5)).toBeLessThan(100)
  })
})

describe('graph transition geometry helpers', () => {
  it('treats reversed edge directions as the same unordered pair', () => {
    expect(edgePairKey('home', 'house')).toBe(edgePairKey('house', 'home'))
    expect(edgePairKey('home', 'house')).not.toBe(edgePairKey('home', 'star'))
  })

  it('spawns new nodes partway from their parent toward their target', () => {
    const spawn = computeSpawnPosition(200, 100, 100, 0)
    expect(spawn.x).toBe(160)
    expect(spawn.y).toBe(60)

    const rootless = computeSpawnPosition(100, -100, null, null)
    expect(rootless.x).toBeCloseTo(62, 4)
    expect(rootless.y).toBeCloseTo(-62, 4)
  })

  it('drifts leaving nodes gently outward without NaN at the origin', () => {
    const drift = computeLeaveDriftTarget(100, 0, 20)
    expect(drift.x).toBeCloseTo(120, 4)
    expect(drift.y).toBeCloseTo(0, 4)
    expect(computeLeaveDriftTarget(0, 0, 20)).toEqual({ x: 0, y: 0 })
  })

  it('computes normalized angular stagger and smooth alpha scale', () => {
    expect(computeAngleStaggerNorm(0, 0)).toBe(0)
    expect(computeAngleStaggerNorm(10, 0)).toBeCloseTo(0.5, 4)
    expect(computeAlphaScale(0, false)).toBeCloseTo(0.86, 4)
    expect(computeAlphaScale(1, false)).toBeCloseTo(1, 4)
    expect(computeAlphaScale(0, true)).toBeCloseTo(0.86, 4)
    expect(computeAlphaScale(1, true)).toBeCloseTo(1, 4)
  })
})
