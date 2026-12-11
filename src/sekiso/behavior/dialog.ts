import type { Store } from '@ui-sdk/core'

function isInsideRect(rect: DOMRect, x: number, y: number): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

/**
 * Binds a native `<dialog>` element to a primitive's `open` state:
 * calls `showModal()` / `show()` / `close()`, syncs native dismissal (`Escape` / `closedby`)
 * back to `api.close()`, and in modal mode closes on backdrop clicks without misfiring when
 * a text selection drag starts inside the dialog.
 */
export function bindDialog<State extends { open: boolean }>(
  el: HTMLElement,
  store: Store<State>,
  close: () => void,
  isModal: (state: State) => boolean = () => true,
  isOpen: (state: State) => boolean = state => state.open,
): () => void {
  const dialog = el as HTMLDialogElement
  let frame = 0
  let backdropDown = false
  let currentModal = false
  let syncing = false

  const closeDialog = () => {
    syncing = true
    try {
      if (typeof dialog.close === 'function')
        dialog.close()
      else
        dialog.removeAttribute('open')
    }
    finally {
      syncing = false
    }
  }

  const openDialog = (wantModal: boolean) => {
    const prevFocus = !wantModal && typeof document !== 'undefined'
      ? document.activeElement
      : null
    syncing = true
    try {
      if (wantModal && typeof dialog.showModal === 'function')
        dialog.showModal()
      else if (!wantModal && typeof dialog.show === 'function')
        dialog.show()
      else
        dialog.setAttribute('open', '')
      currentModal = wantModal
    }
    finally {
      syncing = false
    }
    // Non-modal `dialog.show()` runs dialog focusing steps and steals focus from the page (e.g. search input)
    if (
      !wantModal
      && typeof document !== 'undefined'
      && typeof dialog.contains === 'function'
      && dialog.contains(document.activeElement)
    ) {
      if (
        prevFocus
        && prevFocus !== document.body
        && prevFocus.isConnected
        && !dialog.contains(prevFocus)
        && 'focus' in prevFocus
        && typeof prevFocus.focus === 'function'
      ) {
        prevFocus.focus({ preventScroll: true })
      }
      else if (
        document.activeElement
        && 'blur' in document.activeElement
        && typeof document.activeElement.blur === 'function'
      ) {
        document.activeElement.blur()
      }
    }
  }

  const sync = () => {
    const state = store.get()
    if (isOpen(state)) {
      const wantModal = isModal(state)
      if (!dialog.isConnected) {
        if (typeof requestAnimationFrame === 'function')
          frame = requestAnimationFrame(sync)
        return
      }
      if (dialog.open && currentModal !== wantModal)
        closeDialog()
      if (!dialog.open)
        openDialog(wantModal)
    }
    else if (dialog.open) {
      closeDialog()
      currentModal = false
    }
  }

  const onClose = () => {
    if (!syncing && !dialog.open && store.get().open)
      close()
  }

  const onPointerDown = (event: PointerEvent) => {
    backdropDown = currentModal
      && event.target === dialog
      && !isInsideRect(dialog.getBoundingClientRect(), event.clientX, event.clientY)
  }

  const onClick = (event: MouseEvent) => {
    const shouldClose = backdropDown
    backdropDown = false
    if (!currentModal || !shouldClose || event.target !== dialog)
      return
    if (event.clientX === 0 && event.clientY === 0)
      return
    if (!isInsideRect(dialog.getBoundingClientRect(), event.clientX, event.clientY))
      close()
  }

  dialog.addEventListener('close', onClose)
  dialog.addEventListener('pointerdown', onPointerDown)
  dialog.addEventListener('click', onClick)

  sync()
  const unsubscribe = store.subscribe(() => sync())

  return () => {
    if (frame && typeof cancelAnimationFrame === 'function')
      cancelAnimationFrame(frame)
    unsubscribe()
    dialog.removeEventListener('close', onClose)
    dialog.removeEventListener('pointerdown', onPointerDown)
    dialog.removeEventListener('click', onClick)
    if (dialog.open)
      closeDialog()
  }
}

/**
 * Syncs a `popover="manual"` element (such as a toast) with a boolean state so
 * it promotes to the top layer above any open modal `<dialog>`.
 */
export function bindPopover<State extends object>(
  el: HTMLElement,
  store: Store<State>,
  isOpen: (state: State) => boolean,
): () => void {
  let frame = 0

  const sync = () => {
    if (typeof el.showPopover !== 'function' || typeof el.hidePopover !== 'function')
      return
    const open = isOpen(store.get())
    if (open) {
      if (!el.isConnected) {
        if (typeof requestAnimationFrame === 'function')
          frame = requestAnimationFrame(sync)
        return
      }
      try {
        if (el.matches(':popover-open'))
          el.hidePopover()
        el.showPopover()
      }
      catch {
        // Ignore if popover state cannot be toggled (e.g. detached or unsupported)
      }
    }
    else {
      try {
        if (el.matches(':popover-open'))
          el.hidePopover()
      }
      catch {
        // Ignore
      }
    }
  }

  sync()
  const unsubscribe = store.subscribe(() => sync())

  return () => {
    if (frame && typeof cancelAnimationFrame === 'function')
      cancelAnimationFrame(frame)
    unsubscribe()
    try {
      if (typeof el.hidePopover === 'function' && el.matches(':popover-open'))
        el.hidePopover()
    }
    catch {
      // Ignore
    }
  }
}
