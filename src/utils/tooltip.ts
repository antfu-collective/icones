export const TOOLTIP_OPEN_DELAY = 400
export const TOOLTIP_RESET_DELAY = 500

export interface TooltipControllerOptions<T> {
  openDelay?: number
  resetDelay?: number
  onShow: (target: T) => boolean | void
  onHide: () => void
}

export interface TooltipController<T> {
  enter: (target: T) => void
  leave: () => void
  showImmediate: (target: T) => void
  dismiss: () => void
  current: () => T | null
  isWarm: () => boolean
}

/**
 * Coordinates delayed initial tooltip reveal with instant switching between
 * targets once warm, resetting to the initial delay after an idle cooldown.
 */
export function createTooltipController<T>(options: TooltipControllerOptions<T>): TooltipController<T> {
  const openDelay = options.openDelay ?? TOOLTIP_OPEN_DELAY
  const resetDelay = options.resetDelay ?? TOOLTIP_RESET_DELAY

  let active: T | null = null
  let pending: T | null = null
  let warm = false
  let openTimer: ReturnType<typeof setTimeout> | undefined
  let resetTimer: ReturnType<typeof setTimeout> | undefined

  function clearOpenTimer() {
    if (openTimer !== undefined) {
      clearTimeout(openTimer)
      openTimer = undefined
    }
    pending = null
  }

  function clearResetTimer() {
    if (resetTimer !== undefined) {
      clearTimeout(resetTimer)
      resetTimer = undefined
    }
  }

  function scheduleReset() {
    clearResetTimer()
    resetTimer = setTimeout(() => {
      resetTimer = undefined
      warm = false
    }, resetDelay)
  }

  function show(target: T, markWarm: boolean) {
    clearOpenTimer()
    clearResetTimer()
    const shown = options.onShow(target)
    if (shown === false) {
      if (active !== null) {
        active = null
        options.onHide()
        if (warm)
          scheduleReset()
      }
      return
    }
    active = target
    if (markWarm)
      warm = true
  }

  function enter(target: T) {
    if (target === active)
      return
    if (warm || active !== null) {
      show(target, true)
      return
    }
    if (target === pending)
      return
    clearOpenTimer()
    pending = target
    openTimer = setTimeout(() => {
      openTimer = undefined
      const next = pending
      pending = null
      if (next !== null)
        show(next, true)
    }, openDelay)
  }

  function leave() {
    clearOpenTimer()
    if (active !== null) {
      active = null
      options.onHide()
      if (warm)
        scheduleReset()
    }
  }

  function showImmediate(target: T) {
    if (target === active)
      return
    show(target, false)
  }

  function dismiss() {
    clearOpenTimer()
    clearResetTimer()
    warm = false
    if (active !== null) {
      active = null
      options.onHide()
    }
  }

  return {
    enter,
    leave,
    showImmediate,
    dismiss,
    current: () => active ?? pending,
    isWarm: () => warm,
  }
}
