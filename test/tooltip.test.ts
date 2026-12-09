import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  createTooltipController,
  TOOLTIP_OPEN_DELAY,
  TOOLTIP_RESET_DELAY,
} from '../src/utils/tooltip'

describe('createTooltipController', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('waits for the open delay before showing the first tooltip', () => {
    const onShow = vi.fn()
    const onHide = vi.fn()
    const controller = createTooltipController<string>({ onShow, onHide })

    controller.enter('icon-a')
    expect(onShow).not.toHaveBeenCalled()
    expect(controller.isWarm()).toBe(false)
    expect(controller.current()).toBe('icon-a')

    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY - 1)
    expect(onShow).not.toHaveBeenCalled()

    vi.advanceTimersByTime(1)
    expect(onShow).toHaveBeenCalledTimes(1)
    expect(onShow).toHaveBeenCalledWith('icon-a')
    expect(controller.isWarm()).toBe(true)
  })

  it('cancels a pending tooltip if the pointer leaves before the open delay', () => {
    const onShow = vi.fn()
    const onHide = vi.fn()
    const controller = createTooltipController<string>({ onShow, onHide })

    controller.enter('icon-a')
    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY / 2)
    controller.leave()

    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY * 2)
    expect(onShow).not.toHaveBeenCalled()
    expect(onHide).not.toHaveBeenCalled()
    expect(controller.isWarm()).toBe(false)
  })

  it('restarts the open delay when moving between targets while still cold', () => {
    const onShow = vi.fn()
    const onHide = vi.fn()
    const controller = createTooltipController<string>({ onShow, onHide })

    controller.enter('icon-a')
    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY - 50)
    controller.enter('icon-b')

    vi.advanceTimersByTime(50)
    expect(onShow).not.toHaveBeenCalled()

    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY - 50)
    expect(onShow).toHaveBeenCalledTimes(1)
    expect(onShow).toHaveBeenCalledWith('icon-b')
  })

  it('does not reset the open timer when re-entering the same pending target', () => {
    const onShow = vi.fn()
    const onHide = vi.fn()
    const controller = createTooltipController<string>({ onShow, onHide })

    controller.enter('icon-a')
    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY / 2)
    controller.enter('icon-a')

    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY / 2)
    expect(onShow).toHaveBeenCalledTimes(1)
    expect(onShow).toHaveBeenCalledWith('icon-a')
  })

  it('shows the next tooltip immediately once warmed up, even across a gap between icons', () => {
    const onShow = vi.fn()
    const onHide = vi.fn()
    const controller = createTooltipController<string>({ onShow, onHide })

    // Warm up on icon-a
    controller.enter('icon-a')
    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY)
    expect(onShow).toHaveBeenCalledWith('icon-a')

    // Direct move to icon-b -> immediate
    controller.enter('icon-b')
    expect(onShow).toHaveBeenCalledTimes(2)
    expect(onShow).toHaveBeenLastCalledWith('icon-b')

    // Move into gap between icon-b and icon-c
    controller.leave()
    expect(onHide).toHaveBeenCalledTimes(1)
    expect(controller.isWarm()).toBe(true)

    // Enter icon-c before cooldown expires -> immediate
    vi.advanceTimersByTime(TOOLTIP_RESET_DELAY - 50)
    controller.enter('icon-c')
    expect(onShow).toHaveBeenCalledTimes(3)
    expect(onShow).toHaveBeenLastCalledWith('icon-c')
  })

  it('resets back to the initial delay after no tooltip is displayed for the cooldown', () => {
    const onShow = vi.fn()
    const onHide = vi.fn()
    const controller = createTooltipController<string>({ onShow, onHide })

    controller.enter('icon-a')
    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY)
    expect(controller.isWarm()).toBe(true)

    controller.leave()
    expect(onHide).toHaveBeenCalledTimes(1)

    // Repeated pointerover events over empty elements must not keep extending the cooldown
    vi.advanceTimersByTime(TOOLTIP_RESET_DELAY / 2)
    controller.leave()
    controller.leave()

    vi.advanceTimersByTime(TOOLTIP_RESET_DELAY / 2)
    expect(controller.isWarm()).toBe(false)

    // Next hover requires waiting the full open delay again
    controller.enter('icon-b')
    expect(onShow).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY)
    expect(onShow).toHaveBeenCalledTimes(2)
    expect(onShow).toHaveBeenLastCalledWith('icon-b')
  })

  it('dismisses immediately and resets warm state', () => {
    const onShow = vi.fn()
    const onHide = vi.fn()
    const controller = createTooltipController<string>({ onShow, onHide })

    controller.enter('icon-a')
    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY)
    expect(controller.isWarm()).toBe(true)

    controller.dismiss()
    expect(onHide).toHaveBeenCalledTimes(1)
    expect(controller.isWarm()).toBe(false)

    controller.enter('icon-b')
    expect(onShow).toHaveBeenCalledTimes(1)
  })

  it('supports immediate display for keyboard focus without waiting', () => {
    const onShow = vi.fn()
    const onHide = vi.fn()
    const controller = createTooltipController<string>({ onShow, onHide })

    controller.showImmediate('icon-a')
    expect(onShow).toHaveBeenCalledTimes(1)
    expect(onShow).toHaveBeenCalledWith('icon-a')
  })

  it('does not warm up if onShow rejects the target', () => {
    const onShow = vi.fn(() => false)
    const onHide = vi.fn()
    const controller = createTooltipController<string>({ onShow, onHide })

    controller.enter('disconnected')
    vi.advanceTimersByTime(TOOLTIP_OPEN_DELAY)
    expect(onShow).toHaveBeenCalledTimes(1)
    expect(controller.isWarm()).toBe(false)
    expect(controller.current()).toBeNull()
  })
})
