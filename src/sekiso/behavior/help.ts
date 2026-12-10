import { defineBehavior, external, port } from '@sekiso/core/behavior'
import { bindDialog, bindPopover } from './dialog'

/** Where the help links go, by key. */
const LINKS: Record<string, string> = {
  'iconify': 'https://iconify.design/',
  'unocss': 'https://unocss.dev/',
  'preset-icons': 'https://unocss.dev/presets/icons',
  'css-post': 'https://antfu.me/posts/icons-in-pure-css',
  'unplugin-icons': 'https://github.com/unplugin/unplugin-icons',
  'components-post': 'https://antfu.me/posts/journey-with-icons-continues',
}

/** A dialog on how to use an icon. */
export const help = defineBehavior({
  name: 'help',
  inputs: { open: false },
  ports: {
    close: port(),
  },
  slots: slot => ({
    root: slot({}),
    panel: slot({
      attrs: () => ({ closedby: 'any' }),
      bind: (el, part) => bindDialog(el, part.store, () => part.api.close()),
    }),
    link: slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (_state, part) => external(LINKS[part.key] ?? ''),
    }),
  }),
  agent: {
    actions: ['close'],
  },
})

/** What the app is busy with, like packing a download. */
export const progress = defineBehavior({
  name: 'progress',
  inputs: { active: false, message: '' },
  slots: slot => ({
    root: slot({
      attrs: state => ({
        'aria-live': 'polite',
        'aria-hidden': state.active ? undefined : 'true',
        'popover': 'manual',
      }),
      bind: (el, part) => bindPopover(el, part.store, state => state.active),
    }),
  }),
  agent: { actions: [] },
})
