export interface SpringConfig {
  /** Angular frequency in rad/s. Higher is snappier; lower feels heavier with longer inertia. */
  omega: number
  /** Damping ratio (`1.0` = critically damped, `~0.9` = soft inertial settle). */
  zeta: number
  /** Position settle threshold in world units. */
  posEpsilon?: number
  /** Velocity settle threshold in world units per second. */
  velEpsilon?: number
}

export interface Spring1DState {
  value: number
  velocity: number
}

export interface Spring2DState {
  x: number
  y: number
  vx: number
  vy: number
}

/** Smooth inertial camera pan spring: gentle ease-in, sweeping momentum, cushioned arrival. */
export const CAMERA_PAN_SPRING: Readonly<SpringConfig> = {
  omega: 9.2,
  zeta: 0.91,
  posEpsilon: 0.08,
  velEpsilon: 0.4,
}

/** Critically damped node glide spring: smooth acceleration from rest, zero bounce. */
export const NODE_MOVE_SPRING: Readonly<SpringConfig> = {
  omega: 8.6,
  zeta: 1.0,
  posEpsilon: 0.08,
  velEpsilon: 0.4,
}

/**
 * Advance a 1D damped harmonic oscillator analytically toward `target` over `dtMs` milliseconds.
 * Frame-rate independent and unconditionally stable for any `dtMs > 0`.
 * Returns `true` if the spring is still in motion.
 */
export function stepSpring1D(
  state: Spring1DState,
  target: number,
  dtMs: number,
  config: SpringConfig,
): boolean {
  const posEps = config.posEpsilon ?? 0.08
  const velEps = config.velEpsilon ?? 0.4
  const u0 = state.value - target
  const v0 = state.velocity

  if (Math.abs(u0) <= posEps && Math.abs(v0) <= velEps) {
    state.value = target
    state.velocity = 0
    return false
  }

  if (dtMs <= 0)
    return true

  const dt = dtMs * 0.001
  const { omega, zeta } = config
  let u: number
  let v: number

  if (Math.abs(zeta - 1) < 1e-4) {
    const exp = Math.exp(-omega * dt)
    const c1 = u0
    const c2 = v0 + omega * u0
    u = (c1 + c2 * dt) * exp
    v = (c2 - omega * (c1 + c2 * dt)) * exp
  }
  else if (zeta < 1) {
    const wd = omega * Math.sqrt(1 - zeta * zeta)
    const decay = Math.exp(-zeta * omega * dt)
    const cos = Math.cos(wd * dt)
    const sin = Math.sin(wd * dt)
    const c1 = u0
    const c2 = (v0 + zeta * omega * u0) / wd
    u = decay * (c1 * cos + c2 * sin)
    v = decay * ((c2 * wd - c1 * zeta * omega) * cos - (c1 * wd + c2 * zeta * omega) * sin)
  }
  else {
    const s = omega * Math.sqrt(zeta * zeta - 1)
    const r1 = -zeta * omega + s
    const r2 = -zeta * omega - s
    const c1 = (v0 - r2 * u0) / (r1 - r2)
    const c2 = u0 - c1
    const e1 = Math.exp(r1 * dt)
    const e2 = Math.exp(r2 * dt)
    u = c1 * e1 + c2 * e2
    v = c1 * r1 * e1 + c2 * r2 * e2
  }

  if (Math.abs(u) <= posEps && Math.abs(v) <= velEps) {
    state.value = target
    state.velocity = 0
    return false
  }

  state.value = target + u
  state.velocity = v
  return true
}

const scratchSpring: Spring1DState = { value: 0, velocity: 0 }

/**
 * Advance a 2D spring state analytically toward `(targetX, targetY)` in place.
 * Returns `true` if either axis is still moving.
 */
export function stepSpring2D(
  state: Spring2DState,
  targetX: number,
  targetY: number,
  dtMs: number,
  config: SpringConfig,
): boolean {
  scratchSpring.value = state.x
  scratchSpring.velocity = state.vx
  const movingX = stepSpring1D(scratchSpring, targetX, dtMs, config)
  state.x = scratchSpring.value
  state.vx = scratchSpring.velocity

  scratchSpring.value = state.y
  scratchSpring.velocity = state.vy
  const movingY = stepSpring1D(scratchSpring, targetY, dtMs, config)
  state.y = scratchSpring.value
  state.vy = scratchSpring.velocity

  return movingX || movingY
}

export type GraphTransitionKind = 'focus' | 'unfocus' | 'update' | 'expand'

export interface TransitionTimingPlan {
  kind: GraphTransitionKind
  /** Normalized camera pan distance in `[0, 1]`. */
  panFactor: number
  /** Timestamp when the background dome grid begins re-centering onto the new origin. */
  domeResetAt: number
  /** Delay (ms) before an outgoing node begins fading out and drifting aside. */
  leaveDelay: (index: number, radialNorm: number) => number
  /** Delay (ms) before a surviving non-focal node glides to its new coordinates. */
  moveDelay: (depth: number, angleNorm: number) => number
  /** Delay (ms) before a newly entering node fades in and blooms outward. */
  enterDelay: (depth: number, angleNorm: number) => number
  /** Delay (ms) before a newly added edge fades in. */
  edgeEnterDelay: (depth: number) => number
  /** Delay (ms) before an outgoing edge fades out. */
  edgeLeaveDelay: (depth: number) => number
}

/**
 * Build a distance-adaptive choreography schedule for graph transitions.
 * On `focus` (clicking an icon node), the camera pans first with inertia, outgoing nodes
 * soften out after a brief lead, surviving related icons hold then glide into their new orbit,
 * and newly discovered related icons bloom in outward ring by ring.
 */
export function createTransitionTimingPlan(
  kind: GraphTransitionKind,
  now: number,
  panDist: number,
  reduced = false,
): TransitionTimingPlan {
  const panFactor = Math.max(0, Math.min(1, panDist / 260))

  if (reduced) {
    return {
      kind,
      panFactor,
      domeResetAt: now,
      leaveDelay: () => 0,
      moveDelay: () => 0,
      enterDelay: () => 0,
      edgeEnterDelay: () => 0,
      edgeLeaveDelay: () => 0,
    }
  }

  if (kind === 'focus') {
    return {
      kind,
      panFactor,
      domeResetAt: now + Math.round(130 + panFactor * 95),
      leaveDelay: (index, radialNorm) =>
        Math.round(35 + panFactor * 75 + (1 - Math.max(0, Math.min(1, radialNorm))) * 35 + (index % 5) * 8),
      moveDelay: (depth, angleNorm) =>
        Math.round(125 + panFactor * 120 + Math.min(4, Math.max(0, depth)) * 26 + angleNorm * 28),
      enterDelay: (depth, angleNorm) =>
        Math.round(175 + panFactor * 130 + Math.min(4, Math.max(0, depth)) * 44 + angleNorm * 38),
      edgeLeaveDelay: depth =>
        Math.round(25 + panFactor * 55 + Math.min(3, Math.max(0, depth)) * 12),
      edgeEnterDelay: depth =>
        Math.round(170 + panFactor * 125 + Math.min(4, Math.max(0, depth)) * 42),
    }
  }

  if (kind === 'unfocus') {
    return {
      kind,
      panFactor,
      domeResetAt: now + 40,
      leaveDelay: index => Math.round(15 + (index % 4) * 10),
      moveDelay: (depth, angleNorm) => Math.round(65 + Math.min(4, Math.max(0, depth)) * 20 + angleNorm * 18),
      enterDelay: (depth, angleNorm) => Math.round(105 + Math.min(4, Math.max(0, depth)) * 34 + angleNorm * 24),
      edgeLeaveDelay: () => 15,
      edgeEnterDelay: depth => Math.round(100 + Math.min(4, Math.max(0, depth)) * 30),
    }
  }

  if (kind === 'expand') {
    return {
      kind,
      panFactor: 0,
      domeResetAt: now,
      leaveDelay: () => 0,
      moveDelay: () => 0,
      enterDelay: (depth, angleNorm) => Math.round(Math.min(3, Math.max(0, depth)) * 16 + angleNorm * 24),
      edgeLeaveDelay: () => 0,
      edgeEnterDelay: depth => Math.round(Math.min(3, Math.max(0, depth)) * 14),
    }
  }

  // 'update' (filter, relation mode, depth, search/sketch streaming)
  return {
    kind,
    panFactor,
    domeResetAt: now,
    leaveDelay: index => Math.round((index % 4) * 8),
    moveDelay: depth => Math.round(25 + Math.min(4, Math.max(0, depth)) * 14),
    enterDelay: (depth, angleNorm) => Math.round(45 + Math.min(4, Math.max(0, depth)) * 26 + angleNorm * 16),
    edgeLeaveDelay: () => 0,
    edgeEnterDelay: depth => Math.round(40 + Math.min(4, Math.max(0, depth)) * 24),
  }
}

/**
 * Unordered edge pair key so a link whose tree direction reverses (`A->B` to `B->A`)
 * after switching focus is treated as a continuing edge rather than popping/duplicating.
 */
export function edgePairKey(a: string, b: string): string {
  return a < b
    ? `${a}\0${b}`
    : `${b}\0${a}`
}

/**
 * Normalized `[0, 1]` angular ripple position for subtle around-the-ring stagger.
 */
export function computeAngleStaggerNorm(x: number, y: number): number {
  if (x === 0 && y === 0)
    return 0
  const angle = Math.atan2(y, x)
  return (angle + Math.PI) / (Math.PI * 2)
}

/**
 * Spawn coordinates for a newly entering node: placed partway from its parent (or origin)
 * toward its resting world coordinate so it blooms gently outward without crossing the screen.
 */
export function computeSpawnPosition(
  targetX: number,
  targetY: number,
  parentX: number | null,
  parentY: number | null,
): { x: number, y: number } {
  if (parentX !== null && parentY !== null) {
    return {
      x: parentX + (targetX - parentX) * 0.6,
      y: parentY + (targetY - parentY) * 0.6,
    }
  }
  return {
    x: targetX * 0.62,
    y: targetY * 0.62,
  }
}

/**
 * Subtle outward drift target for a leaving node so it steps aside gently while fading out.
 */
export function computeLeaveDriftTarget(
  x: number,
  y: number,
  driftPx = 22,
): { x: number, y: number } {
  const len = Math.hypot(x, y)
  if (len < 1e-3)
    return { x, y }
  const inv = driftPx / len
  return {
    x: x + x * inv,
    y: y + y * inv,
  }
}

/**
 * Subtle scale multiplier during fade-in (`0.86 -> 1.0`) and fade-out (`1.0 -> 0.86`).
 */
export function computeAlphaScale(alpha: number, leaving: boolean): number {
  const clamped = Math.max(0, Math.min(1, alpha))
  if (leaving)
    return 0.86 + 0.14 * clamped
  const eased = 1 - (1 - clamped) * (1 - clamped)
  return 0.86 + 0.14 * eased
}
