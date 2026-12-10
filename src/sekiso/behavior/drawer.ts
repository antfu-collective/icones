import { defineBehavior, link, option, port } from '@sekiso/core/behavior'
import { createDraft } from './draft'

/** A row of the sidebar: an icon set, or `all`, `favorited` and `recent`. */
export interface DrawerItem {
  id: string
  name: string
  special: boolean
  hidden?: boolean
  /** Disables carrying `?view=graph` when navigating to this collection. */
  graphDisabled?: boolean
  /** The icons it has, or for `all` and `favorited` the sets. */
  count: number
}

export function drawerHref(id: string, query: string, draw: boolean | string = true, view = ''): string {
  const params = new URLSearchParams()
  if (query)
    params.set('s', query)
  if (draw === false)
    params.set('draw', '0')
  else if (typeof draw === 'string' && draw)
    params.set('draw', draw)
  if (view === 'graph' && id !== 'all')
    params.set('view', 'graph')
  const qs = params.toString()
  return qs
    ? `/collection/${id}?${qs}`
    : `/collection/${id}`
}

/** The sidebar of an icon set's page: every set, to go from one to another. */
export const drawer = defineBehavior({
  name: 'drawer',
  inputs: {
    items: [] as readonly DrawerItem[],
    /** The id of the open set. */
    current: '',
    /** The page is the home route `/`, so there is nowhere to go back to. */
    isHome: false,
    favorites: [] as readonly string[],
    /** The search of icons, kept when another set opens. */
    query: '',
    /** Draw-to-search state kept when another set opens: open, closed (`false`), or an encoded drawing. */
    draw: true as boolean | string,
    /** View mode kept when another set opens (e.g. `'graph'`). */
    view: '',
  },
  options: {
    /** The search of icon sets. The field follows it, ahead of it while the typing goes on. */
    search: option.string(),
  },
  ports: {
    /** Opens the home page in place of this one. */
    home: port(),
    setSearch: port<(search: string) => void>(),
    toggleFavorite: port<(id: string) => void>(),
  },
  state: options => ({ draft: options.search ?? '' }),
  api: createDraft,
  slots: slot => ({
    root: slot({}),
    back: slot<{ label: string }>({
      props: { label: 'string' },
      present: state => !state.isHome,
      attrs: (_state, part) => ({ 'data-tooltip': part.props.label }),
      press: ({ api }) => api.home(),
    }),
    search: slot({
      attrs: () => ({ action: '/', method: 'get' }),
      on: {
        submit: event => event.preventDefault(),
      },
    }),
    input: slot<{ label: string }>({
      props: { label: 'string' },
      attrs: (state, part) => ({
        type: 'text',
        value: state.draft,
        placeholder: part.props.label,
        autocomplete: 'off',
      }),
      on: {
        input: (event, { api }) => api.type((event.target as HTMLInputElement).value),
      },
    }),
    clear: slot<{ label: string }>({
      props: { label: 'string' },
      present: state => state.draft !== '',
      attrs: (_state, part) => ({ 'data-tooltip': part.props.label }),
      press: ({ api }) => api.clear(),
    }),
    link: slot<{ value: string }>({
      props: { value: 'key' },
      ...link((state, part) => {
        const item = state.items.find(i => i.id === part.key)
        const view = item?.graphDisabled
          ? ''
          : state.view
        return drawerHref(part.key, state.query, state.draw, view)
      }, (state, part) => ({
        'aria-current': state.current === part.key
          ? 'page'
          : undefined,
      })),
    }),
    favorite: slot<{ value: string, label: string }>({
      props: { value: 'key', label: 'string' },
      attrs: (state, part) => ({
        'data-tooltip': part.props.label,
        'aria-pressed': String(state.favorites.includes(part.key)),
      }),
      press: ({ api, key }, event) => {
        event?.preventDefault()
        api.toggleFavorite(key)
      },
    }),
  }),
  agent: {
    actions: ['type', 'clear', 'toggleFavorite'],
  },
})
