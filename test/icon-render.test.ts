import { addCollection } from 'iconify-icon'
import { describe, expect, it, vi } from 'vitest'
import {
  compileIcon,
  flushLoadedSubscribers,
  getCompiledIcon,
  getIconRatio,
  requestIconLoad,
  setPrepackedResolver,
} from '../src/utils/icon-render'

describe('icon-render', () => {
  it('compiles square and non-square icons with exact aspect ratios', () => {
    const square = compileIcon('test-set:square', {
      body: '<path fill="currentColor" d="M0 0h24v24H0z"/>',
      width: 24,
      height: 24,
    })
    expect(square.ratio).toBe(1)
    expect(square.svgHtml).toContain('width="1em" height="1em"')
    expect(square.svgHtml).not.toContain('--icon-ratio')

    const wide = compileIcon('test-set:wide', {
      body: '<rect width="48" height="24" fill="#f00"/>',
      width: 48,
      height: 24,
    })
    expect(wide.ratio).toBe(2)
    expect(wide.svgHtml).toContain('width="2em" height="1em"')
    expect(wide.svgHtml).toContain('--icon-ratio:2')
    expect(getIconRatio('test-set:wide')).toBe(2)
  })

  it('invokes lazy prepacked resolver on first lookup', () => {
    const resolver = vi.fn((prefix: string) => {
      if (prefix === 'lazy-set') {
        addCollection({
          prefix: 'lazy-set',
          width: 32,
          height: 16,
          icons: {
            banner: { body: '<path fill="currentColor" d="M0 0h32v16H0z"/>' },
          },
        })
      }
    })
    setPrepackedResolver(resolver)

    const compiled = getCompiledIcon('lazy-set:banner')
    expect(resolver).toHaveBeenCalledWith('lazy-set')
    expect(compiled?.ratio).toBe(2)
    expect(getIconRatio('lazy-set:banner')).toBe(2)
  })

  it('hydrates pending subscribers when local collection data arrives', () => {
    const cb = vi.fn()
    const cancel = requestIconLoad('deferred-set:star', cb)
    expect(cb).not.toHaveBeenCalled()

    addCollection({
      prefix: 'deferred-set',
      width: 24,
      height: 24,
      icons: {
        star: { body: '<path fill="currentColor" d="M12 2l3 7h7l-5 4 2 7-7-4-7 4 2-7-5-4h7z"/>' },
      },
    })
    flushLoadedSubscribers()

    expect(cb).toHaveBeenCalledTimes(1)
    expect(cb.mock.calls[0][0].ratio).toBe(1)
    cancel()
  })
})
