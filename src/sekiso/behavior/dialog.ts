import type { Store } from '@ui-sdk/core'

function isInsideRect(rect: DOMRect, x: number, y: number): boolean {
  return x >= rect.left && x <= rect.right && y >= rect.top && y <= rect.bottom
}

/**
 * Binds a native `<dialog>` element to a primitive's `open` state:
 * calls `showModal()` / `close()`, syncs native dismissal (`Escape` / `closedby`)
 * back to `api.close()`, and closes on backdrop clicks without misfiring when
 * a text selection drag starts inside the dialog.
 */
export function bindDialog(
  el: HTMLElement,
  store: Store<{ open: boolean }>,
  close: () => void,
): () => void {
  const dialog = el as HTMLDialogElement
  let frame = 0
  let backdropDown = false

  const sync = () => {
    const open = store.get().open
    if (open) {
      if (!dialog.open) {
        if (!dialog.isConnected) {
          if (typeof requestAnimationFrame === 'function')
            frame = requestAnimationFrame(sync)
          return
        }
        if (typeof dialog.showModal === 'function')
          dialog.showModal()
        else
          dialog.setAttribute('open', '')
      }
    }
    else if (dialog.open) {
      if (typeof dialog.close === 'function')
        dialog.close()
      else
        dialog.removeAttribute('open')
    }
  }

  const onClose = () => {
    if (store.get().open)
      close()
  }

  const onPointerDown = (event: PointerEvent) => {
    backdropDown = event.target === dialog
      && !isInsideRect(dialog.getBoundingClientRect(), event.clientX, event.clientY)
  }

  const onClick = (event: MouseEvent) => {
    const shouldClose = backdropDown
    backdropDown = false
    if (!shouldClose || event.target !== dialog)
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
    if (dialog.open && typeof dialog.close === 'function')
      dialog.close()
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
