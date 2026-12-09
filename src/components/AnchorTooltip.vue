<script setup lang="ts">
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

function hide() {
  attrObserver?.disconnect()
  attrObserver = null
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

function show(el: HTMLElement) {
  const label = el.dataset.tooltip
  if (!label) {
    hide()
    return
  }

  const tip = tooltipRef.value
  if (!tip)
    return

  const nextDialog = el.closest<HTMLDialogElement>('dialog[open]')
  const sameEl = activeEl === el

  if (!sameEl) {
    attrObserver?.disconnect()
    activeEl?.removeAttribute('data-tooltip-anchor')
    activeEl = el
    el.setAttribute('data-tooltip-anchor', '')

    attrObserver = new MutationObserver(() => {
      if (!activeEl || !activeEl.isConnected) {
        hide()
        return
      }
      const next = activeEl.dataset.tooltip
      if (!next)
        hide()
      else
        text.value = next
    })
    attrObserver.observe(el, {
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
}

useEventListener(document, 'pointerover', (event: PointerEvent) => {
  if (event.pointerType === 'touch')
    return
  const el = findAnchor(event.target)
  if (el)
    show(el)
  else if (activeEl)
    hide()
}, { capture: true, passive: true })

useEventListener(document, 'pointerout', (event: PointerEvent) => {
  if (!activeEl)
    return
  const next = findAnchor(event.relatedTarget)
  if (next === activeEl)
    return
  if (next)
    show(next)
  else
    hide()
}, { capture: true, passive: true })

useEventListener(document, 'focusin', (event: FocusEvent) => {
  const el = findAnchor(event.target)
  if (el && el.matches(':focus-visible'))
    show(el)
  else if (activeEl)
    hide()
}, { capture: true })

useEventListener(document, 'focusout', () => {
  if (activeEl)
    hide()
}, { capture: true })

useEventListener(document, 'pointerdown', () => {
  if (activeEl && !activeEl.matches('input[type="range"]'))
    hide()
}, { capture: true, passive: true })

useEventListener(document, 'scroll', hide, { capture: true, passive: true })

useEventListener(window, 'blur', hide)

useEventListener(document, 'keydown', (event: KeyboardEvent) => {
  if (event.key === 'Escape' && activeEl)
    hide()
}, { capture: true })

onUnmounted(hide)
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
