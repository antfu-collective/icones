import { defineBehavior, external, link, port } from '@sekiso/core/behavior'
import { bindDialog, bindPopover } from './dialog'

/** A way to copy or download an icon. */
export interface DetailFormat {
  type: string
  name: string
  /** A tag after the name, like `TS`. */
  tag?: string
}

export type SimilarScope = 'collection' | 'favorites' | 'all'

export type DetailTab = 'copy' | 'download' | 'install'

export type DetailMode = 'modal' | 'dock'

export type DetailDirection = 'bottom' | 'left' | 'right'

export const DETAIL_MODES: readonly DetailMode[] = ['modal', 'dock']

export const DETAIL_DIRECTIONS: readonly DetailDirection[] = ['bottom', 'left', 'right']

/** Whether the empty placeholder panel should occupy the docked side slot when no icon is selected. */
export function isDetailPlaceholder(state: {
  open: boolean
  placeholder: boolean
  mode: DetailMode
  direction: DetailDirection
}): boolean {
  return !state.open && state.placeholder && state.mode === 'dock' && state.direction !== 'bottom'
}

export interface DetailGroup {
  name: string
  formats: readonly DetailFormat[]
}

function categoryHref(icon: string, category: string): string {
  return `/collection/${icon.split(':')[0]}?category=${encodeURIComponent(category)}`
}

const PREVIEW_SHOW_DELAY = 300
const PREVIEW_HIDE_DELAY = 300

/** The sheet of one icon: its preview, its name, and every way to copy or download it. */
export const detail = defineBehavior({
  name: 'detail',
  inputs: {
    open: false,
    /** Whether to render a docked side placeholder panel when no icon is selected. */
    placeholder: false,
    /** Whether the detail panel overlays as a modal or docks into the layout. */
    mode: 'modal' as DetailMode,
    /** Which edge the detail panel attaches to. */
    direction: 'bottom' as DetailDirection,
    /** The icon id, `prefix:name`. */
    icon: '',
    /** The id in the case the user picked. */
    name: '',
    cases: [] as readonly { key: string, label: string }[],
    preferredCase: '',
    license: null as { title: string, url?: string } | null,
    /** The icon's set, shown when the page holds icons of every set. */
    collection: null as { id: string, name: string } | null,
    categories: [] as readonly string[],
    inBag: false,
    selecting: false,
    copyColor: false,
    color: '#888888',
    /** The preview color is close to the page's, so the preview needs a backdrop. */
    lowContrast: false,
    groups: [] as readonly DetailGroup[],
    downloads: [] as readonly DetailFormat[],
    links: [] as readonly { name: string, href: string }[],
    managers: [] as readonly string[],
    manager: '',
    /** The package of the icon set, for the install command. */
    packageName: '',
    /** Something was just copied. */
    copied: false,
    /** Scope of the similar icons section. */
    similarScope: 'collection' as SimilarScope,
    /** Whether the user has any favorited collections. */
    hasFavorites: false,
  },
  ports: {
    close: port(),
    setMode: port<(mode: DetailMode) => void>(),
    setDirection: port<(direction: DetailDirection) => void>(),
    copy: port<(type: string) => void>(),
    download: port<(type: string) => void>(),
    copyInstall: port(),
    toggleBag: port(),
    toggleSelecting: port(),
    toggleCopyColor: port(),
    setColor: port<(color: string) => void>(),
    setCase: port<(key: string) => void>(),
    setManager: port<(manager: string) => void>(),
    setSimilarScope: port<(scope: SimilarScope) => void>(),
    showHelp: port(),
  },
  state: () => ({
    caseOpen: false,
    layoutOpen: false,
    activeTab: 'copy' as DetailTab,
    /** The format whose code shows in the preview, and where its button is. */
    previewing: '',
    previewX: 0,
    previewY: 0,
  }),
  api: (context) => {
    const { store } = context
    const options = () => context.options()
    let showTimer: ReturnType<typeof setTimeout> | undefined
    let hideTimer: ReturnType<typeof setTimeout> | undefined

    function cancelPreviewTimers(): void {
      clearTimeout(showTimer)
      clearTimeout(hideTimer)
    }

    /** Shows the code of a format above its button, or hides it with no format. */
    function preview(type: string, el?: Element): void {
      cancelPreviewTimers()
      const rect = el?.getBoundingClientRect()
      store.set({
        previewing: type,
        previewX: rect
          ? Math.round(rect.left + rect.width / 2)
          : 0,
        previewY: rect
          ? Math.round(rect.top)
          : 0,
      })
    }

    let { open, icon } = options()
    context.onOptions((next) => {
      if (open !== next.open || icon !== next.icon) {
        open = next.open
        icon = next.icon
        preview('')
      }
    })
    context.onDestroy(cancelPreviewTimers)

    return {
      close(): void {
        cancelPreviewTimers()
        store.set({ caseOpen: false, layoutOpen: false, previewing: '' })
        options().close?.()
      },
      toggleMode(): void {
        const next: DetailMode = store.get().mode === 'modal'
          ? 'dock'
          : 'modal'
        store.set({ layoutOpen: false })
        options().setMode?.(next)
      },
      setMode(mode: DetailMode): void {
        store.set({ layoutOpen: false })
        options().setMode?.(mode)
      },
      toggleLayoutMenu(open = !store.get().layoutOpen): void {
        store.set({ layoutOpen: open })
      },
      setDirection(direction: DetailDirection): void {
        store.set({ layoutOpen: false })
        options().setDirection?.(direction)
      },
      toggleCase(open = !store.get().caseOpen): void {
        store.set({ caseOpen: open })
      },
      setTab(tab: DetailTab): void {
        cancelPreviewTimers()
        store.set({ activeTab: tab, previewing: '' })
      },
      preview,
      schedulePreview(type: string, el: Element): void {
        if (store.get().previewing === type) {
          preview(type, el)
          return
        }
        preview('')
        showTimer = setTimeout(() => {
          if (el.isConnected)
            preview(type, el)
        }, PREVIEW_SHOW_DELAY)
      },
      holdPreview: cancelPreviewTimers,
      releasePreview(): void {
        cancelPreviewTimers()
        if (store.get().previewing)
          hideTimer = setTimeout(preview, PREVIEW_HIDE_DELAY, '')
      },
    }
  },
  slots: slot => ({
    'root': slot({}),
    'panel': slot({
      attrs: (state, part) => ({
        'aria-label': state.icon || undefined,
        'id': `${part.id}-panel`,
        'closedby': state.open && state.mode === 'modal'
          ? 'any'
          : undefined,
      }),
      bind: (el, part) => bindDialog(
        el,
        part.store,
        () => part.api.close(),
        state => state.open && state.mode === 'modal',
        state => state.open || isDetailPlaceholder(state),
      ),
    }),
    'controls': slot({}),
    'layout-box': slot({}),
    'layout-toggle': slot<{ label: string }>({
      props: { label: 'string' },
      attrs: (state, part) => ({
        'data-tooltip': part.props.label,
        'aria-haspopup': 'true',
        'aria-expanded': String(state.layoutOpen),
      }),
      press: ({ api }) => api.toggleLayoutMenu(),
    }),
    'layout-menu': slot({
      present: state => state.layoutOpen,
      on: {
        keydown: (event, { api }) => {
          if ((event as KeyboardEvent).key !== 'Escape')
            return
          event.stopPropagation()
          api.toggleLayoutMenu(false)
        },
      },
      bind: (el, part) => {
        const close = (event: PointerEvent) => {
          const target = event.target as HTMLElement
          if (!el.contains(target) && !target.closest('[data-slot="detail-layout-toggle"]'))
            part.api.toggleLayoutMenu(false)
        }
        document.addEventListener('pointerdown', close)
        return () => document.removeEventListener('pointerdown', close)
      },
    }),
    'layout-group': slot({}),
    'layout-label': slot({}),
    'layout-mode': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.mode === part.key),
      }),
      press: ({ api, key }) => api.setMode(key as DetailMode),
    }),
    'layout-direction': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.direction === part.key),
      }),
      press: ({ api, key }) => api.setDirection(key as DetailDirection),
    }),
    'close': slot<{ label: string }>({
      props: { label: 'string' },
      present: state => state.icon !== '',
      attrs: (_state, part) => ({ 'data-tooltip': part.props.label }),
      press: ({ api }) => api.close(),
    }),
    // A label: a click on the preview opens the color input inside it
    'preview': slot({}),
    'color': slot<{ label: string }>({
      props: { label: 'string' },
      attrs: (state, part) => ({
        'type': 'color',
        'value': state.color,
        'data-tooltip': part.props.label,
      }),
      on: {
        input: (event, { api }) => api.setColor((event.target as HTMLInputElement).value),
      },
    }),
    'help': slot({
      press: ({ api }) => api.showHelp(),
    }),
    'copy-name': slot<{ label: string }>({
      props: { label: 'string' },
      attrs: (_state, part) => ({ 'data-tooltip': part.props.label }),
      press: ({ api }) => api.copy('id'),
    }),
    'case-toggle': slot<{ label: string }>({
      props: { label: 'string' },
      attrs: (state, part) => ({
        'data-tooltip': part.props.label,
        'aria-expanded': String(state.caseOpen),
      }),
      press: ({ api }) => api.toggleCase(),
    }),
    'cases': slot({
      present: state => state.caseOpen,
      attrs: () => ({ popover: 'manual' }),
      bind: (el, part) => {
        const unbindPopover = bindPopover(el, part.store, state => state.caseOpen)
        const close = (event: PointerEvent) => {
          const target = event.target as HTMLElement
          if (!el.contains(target) && !target.closest('[data-slot="detail-case-toggle"]'))
            part.api.toggleCase(false)
        }
        document.addEventListener('pointerdown', close)
        return () => {
          unbindPopover()
          document.removeEventListener('pointerdown', close)
        }
      },
    }),
    'case': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.preferredCase === part.key),
      }),
      press: ({ api, key }) => api.setCase(key),
    }),
    'license': slot({
      present: state => Boolean(state.license?.url),
      attrs: state => state.license?.url
        ? external(state.license.url)
        : {},
    }),
    'collection': slot({
      present: state => Boolean(state.collection),
      ...link(state => `/collection/${state.collection?.id ?? ''}`),
    }),
    'category': slot<{ value: string }>({
      props: { value: 'key' },
      ...link((state, part) => categoryHref(state.icon, part.key)),
    }),
    'bag': slot({
      attrs: state => ({
        'aria-pressed': String(state.inBag),
      }),
      press: ({ api }) => api.toggleBag(),
    }),
    'selecting': slot({
      present: state => state.inBag,
      attrs: state => ({
        'aria-pressed': String(state.selecting),
      }),
      press: ({ api }) => api.toggleSelecting(),
    }),
    'copy-color': slot({
      attrs: state => ({
        'aria-pressed': String(state.copyColor),
      }),
      press: ({ api }) => api.toggleCopyColor(),
    }),
    'snippet': slot<{ value: string }>({
      props: { value: 'key' },
      press: ({ api, key }) => api.copy(key),
      on: {
        pointerenter: (event, { api, key }) => {
          if ((event as PointerEvent).pointerType !== 'touch')
            api.schedulePreview(key, event.currentTarget as Element)
        },
        pointerleave: (_event, { api }) => api.releasePreview(),
        focus: (event, { api, key }) => {
          const el = event.currentTarget as Element
          if (el.matches(':focus-visible'))
            api.preview(key, el)
        },
        blur: (_event, { api }) => {
          const stayed = document.querySelector('[data-slot="detail-snippet-preview"]:hover, [data-slot="detail-snippet"]:hover')
          if (stayed)
            return
          api.preview('')
        },
      },
    }),
    'snippet-preview': slot({
      present: state => state.previewing !== '',
      attrs: () => ({ 'aria-hidden': 'true' }),
      on: {
        pointerenter: (_event, { api }) => api.holdPreview(),
        pointerleave: (_event, { api }) => api.releasePreview(),
      },
    }),
    'download': slot<{ value: string }>({
      props: { value: 'key' },
      press: ({ api, key }) => api.download(key),
    }),
    'link': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => external(state.links.find(link => link.name === part.key)?.href ?? ''),
    }),
    'install-docs': slot({
      attrs: () => external('https://iconify.design/docs/icons/json.html'),
    }),
    'manager': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.manager === part.key),
      }),
      press: ({ api, key }) => api.setManager(key),
    }),
    'copy-install': slot<{ label: string }>({
      props: { label: 'string' },
      attrs: (_state, part) => ({ 'data-tooltip': part.props.label }),
      press: ({ api }) => api.copyInstall(),
    }),
    'action-tab': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.activeTab === part.key),
      }),
      press: ({ api, key }) => api.setTab(key as DetailTab),
    }),
    'similar-scope': slot<{ value: string }>({
      props: { value: 'key' },
      attrs: (state, part) => ({
        'aria-pressed': String(state.similarScope === part.key),
        'disabled': part.key === 'favorites' && !state.hasFavorites
          ? ''
          : undefined,
      }),
      press: ({ api, key }) => api.setSimilarScope(key as SimilarScope),
    }),
    'toast': slot({
      attrs: () => ({ 'aria-live': 'polite', 'popover': 'manual' }),
      bind: (el, part) => bindPopover(el, part.store, state => state.copied),
    }),
  }),
  agent: {
    actions: [
      'close',
      'toggleMode',
      'setMode',
      'setDirection',
      'copy',
      'download',
      'toggleBag',
      'toggleSelecting',
      'toggleCopyColor',
      'setColor',
      'setCase',
      'setManager',
      'setTab',
      'setSimilarScope',
    ],
  },
})
