<script setup lang="ts">
import { createTooltipController } from '../utils/tooltip'

const tooltipRef = ref<HTMLElement>()
const text = ref('')
const fallbackStyle = ref<Record<string, string>>({})

const supportsAnchor = typeof CSS !== 'undefined'
  && typeof CSS.supports === 'function'
  && CSS.supports('top', 'anchor(bottom)')

let activeEl: HTMLElement | null = null
let activeDialog: HTMLDialogElement | null = null
let attrObserver: MutationObserver | null = null

function findAnchor(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element))
    return null
  const el = target.closest<HTMLElement>('[data-tooltip]')
  if (!el || !el.dataset.tooltip)
    return null
  return el
}

function updateFallbackPosition(el: HTMLElement) {
  if (supportsAnchor)
    return
  const rect = el.getBoundingClientRect()
  fallbackStyle.value = {
    '--tooltip-x': `${Math.round(rect.left + rect.width / 2)}px`,
    '--tooltip-y': `${Math.round(rect.bottom + 6)}px`,
  }
}

function hidePopover() {
  attrObserver?.disconnect()
  if (activeEl) {
    activeEl.removeAttribute('data-tooltip-anchor')
    activeEl = null
  }
  activeDialog = null
  text.value = ''
  const tip = tooltipRef.value
  if (tip && typeof tip.hidePopover === 'function') {
    try {
      if (tip.matches(':popover-open'))
        tip.hidePopover()
    }
    catch {
      // Ignore
    }
  }
}

const controller = createTooltipController<HTMLElement>({
  onShow: showPopover,
  onHide: hidePopover,
})

if (typeof MutationObserver !== 'undefined') {
  attrObserver = new MutationObserver(() => {
    if (!activeEl || !activeEl.isConnected) {
      controller.leave()
      return
    }
    const next = activeEl.dataset.tooltip
    if (!next)
      controller.leave()
    else
      text.value = next
  })
}

function showPopover(el: HTMLElement): boolean {
  if (!el.isConnected)
    return false
  const label = el.dataset.tooltip
  if (!label)
    return false

  const tip = tooltipRef.value
  if (!tip)
    return false

  const nextDialog = el.closest<HTMLDialogElement>('dialog[open]')
  const sameEl = activeEl === el

  if (!sameEl) {
    attrObserver?.disconnect()
    activeEl?.removeAttribute('data-tooltip-anchor')
    activeEl = el
    el.setAttribute('data-tooltip-anchor', '')

    attrObserver?.observe(el, {
      attributes: true,
      attributeFilter: ['data-tooltip'],
    })
  }

  text.value = label
  updateFallbackPosition(el)

  if (typeof tip.showPopover === 'function') {
    try {
      // Re-promote to the top of the top-layer stack whenever crossing into a modal <dialog>
      if (tip.matches(':popover-open')) {
        if (nextDialog !== activeDialog) {
          tip.hidePopover()
          tip.showPopover()
        }
      }
      else {
        tip.showPopover()
      }
    }
    catch {
      // Ignore
    }
  }
  activeDialog = nextDialog
  return true
}

useEventListener(document, 'pointerover', (event: PointerEvent) => {
  if (event.pointerType === 'touch')
    return
  const el = findAnchor(event.target)
  if (el)
    controller.enter(el)
  else
    controller.leave()
}, { capture: true, passive: true })

useEventListener(document, 'pointerout', (event: PointerEvent) => {
  if (event.pointerType === 'touch')
    return
  const current = controller.current()
  if (!current)
    return
  const next = findAnchor(event.relatedTarget)
  if (next === current)
    return
  if (next)
    controller.enter(next)
  else
    controller.leave()
}, { capture: true, passive: true })

useEventListener(document, 'focusin', (event: FocusEvent) => {
  const el = findAnchor(event.target)
  if (el && el.matches(':focus-visible'))
    controller.showImmediate(el)
  else if (activeEl)
    controller.dismiss()
}, { capture: true })

useEventListener(document, 'focusout', () => {
  if (activeEl)
    controller.dismiss()
}, { capture: true })

useEventListener(document, 'pointerdown', () => {
  const current = controller.current()
  if (!current || !current.matches('input[type="range"]'))
    controller.dismiss()
}, { capture: true, passive: true })

useEventListener(document, 'scroll', () => controller.dismiss(), { capture: true, passive: true })

useEventListener(window, 'blur', () => controller.dismiss())

useEventListener(document, 'keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape' && controller.current())
    controller.dismiss()
}, { capture: true })

onUnmounted(() => controller.dismiss())
</script>

<template>
  <div
    id="icones-anchor-tooltip"
    ref="tooltipRef"
    popover="manual"
    role="tooltip"
    class="anchor-tooltip"
    :style="fallbackStyle"
  >
    {{ text }}
  </div>
</template>
