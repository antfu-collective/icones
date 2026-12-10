import { nextTick } from 'vue'

export interface GraphViewTransitionOptions {
  /** Bare icon name (or full id if no collection namespace) to morph across views. */
  iconId?: string
  direction: 'to-graph' | 'to-grid'
  update: () => void | Promise<void>
}

const TRANSITION_CLASS = 'graph-transition'
const FOCUS_TRANSITION_NAME = 'graph-focus-icon'

let activeTransition = false

function supportsViewTransitions(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined')
    return false
  if (typeof document.startViewTransition !== 'function')
    return false
  if (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches)
    return false
  return true
}

function escapeAttr(value: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function')
    return CSS.escape(value)
  return value.replace(/["\\]/g, '\\$&')
}

function findGridIconElement(iconId: string): HTMLElement | null {
  if (!iconId)
    return null
  const escaped = escapeAttr(iconId)
  return document.querySelector<HTMLElement>(`[data-slot="collection-grid"] [data-icon="${escaped}"]`)
    ?? document.querySelector<HTMLElement>(`[data-icon="${escaped}"]`)
}

function findGraphNodeElement(iconId?: string): HTMLElement | null {
  if (iconId) {
    const escaped = escapeAttr(iconId)
    const exact = document.querySelector<HTMLElement>(`.fisheye-stage [data-graph-node-id="${escaped}"]`)
    if (exact)
      return exact
  }
  return document.querySelector<HTMLElement>('.fisheye-stage [data-graph-node].is-primary-root')
}

/**
 * Smoothly transitions between the collection grid and the fisheye relation graph
 * using the View Transitions API, morphing the focused icon across both views.
 */
export async function runGraphViewTransition(options: GraphViewTransitionOptions): Promise<void> {
  const { iconId, direction, update } = options

  if (!supportsViewTransitions() || activeTransition) {
    await update()
    return
  }

  activeTransition = true
  const root = document.documentElement
  const sourceEl = direction === 'to-graph'
    ? (iconId
        ? findGridIconElement(iconId)
        : null)
    : findGraphNodeElement(iconId)

  let targetEl: HTMLElement | null = null

  if (sourceEl)
    sourceEl.style.viewTransitionName = FOCUS_TRANSITION_NAME
  root.classList.add(TRANSITION_CLASS)

  const cleanup = () => {
    if (sourceEl)
      sourceEl.style.viewTransitionName = ''
    if (targetEl)
      targetEl.style.viewTransitionName = ''
    root.classList.remove(TRANSITION_CLASS)
    activeTransition = false
  }

  try {
    const transition = document.startViewTransition(async () => {
      if (sourceEl)
        sourceEl.style.viewTransitionName = ''
      await update()
      await nextTick()
      await nextTick()

      targetEl = direction === 'to-graph'
        ? findGraphNodeElement(iconId)
        : (iconId
            ? findGridIconElement(iconId)
            : null)

      if (targetEl)
        targetEl.style.viewTransitionName = FOCUS_TRANSITION_NAME
    })

    await transition.finished.catch(() => {})
  }
  catch {
    await update()
  }
  finally {
    cleanup()
  }
}
