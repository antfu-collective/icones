import { defineView } from '@sekiso/core/view'
import { drawer } from '../behavior/drawer'
import { Icon } from '../schema'

function specialCollectionIcon(id: string) {
  if (id === 'all')
    return 'all' as const
  if (id === 'favorited')
    return 'star' as const
  if (id === 'recent')
    return 'recent' as const
  return undefined
}

export const drawerView = defineView(drawer, {
  parts: {
    root: 'aside',
    back: 'button.icon-button',
    search: 'form.search',
    input: 'input',
    clear: 'button.icon-button',
    link: 'a.list-item',
    favorite: 'button.toggle',
    top: 'div',
    bar: 'div',
    list: 'nav',
    text: 'span',
    name: 'span.text',
    count: 'span.caption',
  },
}, ({ state, t }, s) => (
  <s.Root>
    <s.Top>
      {!state.isHome && (
        <s.Bar>
          <s.Back label={t('nav.back')}>
            <Icon name="back" />
          </s.Back>
        </s.Bar>
      )}
      <s.Search>
        <Icon name="search" />
        <s.Input label={t('home.search')} />
        <s.Clear label={t('search.clear')}>
          <Icon name="clear" />
        </s.Clear>
      </s.Search>
    </s.Top>
    <s.List label={t('drawer.label')}>
      {state.items.map((item) => {
        const favorite = state.favorites.includes(item.id)
        const icon = item.special
          ? specialCollectionIcon(item.id)
          : undefined
        return (
          <s.Link
            key={item.id}
            value={item.id}
            data={{
              current: state.current === item.id,
              special: item.special,
              hidden: item.hidden,
              tooltip: item.hidden
                ? t('collection.deprecated')
                : (item.special
                    ? t(`drawer.${item.id}`)
                    : item.name),
            }}
          >
            <s.Text>
              <s.Name>
                {icon && <Icon name={icon} />}
                {item.special
                  ? t(`drawer.${item.id}`)
                  : item.name}
                {item.hidden && <Icon name="deprecated" />}
              </s.Name>
              <s.Count>
                {t(item.id === 'all' || item.id === 'favorited'
                  ? 'drawer.sets'
                  : 'home.total', { count: item.count })}
              </s.Count>
            </s.Text>
            {!item.special && (
              <s.Favorite value={item.id} label={t(favorite ? 'home.unfavorite' : 'home.favorite')}>
                <Icon name={favorite ? 'starred' : 'star'} />
              </s.Favorite>
            )}
          </s.Link>
        )
      })}
    </s.List>
  </s.Root>
))
