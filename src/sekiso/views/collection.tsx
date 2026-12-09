import type { SearchScope } from '../behavior/collection'
import { defineView, Embed, input, Outlet } from '@sekiso/core/view'
import { collection, SEARCH_SCOPES } from '../behavior/collection'
import { SEARCH_SYNTAX } from '../behavior/draft'
import { Icon } from '../schema'
import { drawerView } from './drawer'
import { footerView } from './footer'

function searchPlaceholderKey(isHome: boolean, scope: SearchScope) {
  if (!isHome)
    return 'collection.search'
  if (scope === 'collections')
    return 'collection.searchCollections'
  if (scope === 'icons')
    return 'collection.searchIcons'
  return 'collection.searchHome'
}

/** Both views of the page share one instance, so the parts are the same. */
const COLLECTION_PARTS = {
  parts: {
    'root': 'div.page',
    'drawer-toggle': 'button.icon-button',
    'resizer': 'div.resizer',
    'website': 'a.link',
    'repo': 'a.link',
    'npm': 'a.link',
    'license': 'a.link',
    'size-toggle': 'button.icon-button',
    'size-menu': 'div.popover',
    'size': 'input.slider',
    'dark': 'button.icon-button',
    'settings': 'a.icon-button',
    'github': 'a.icon-button',
    'favorite': 'button.toggle',
    'menu': 'select.menu',
    'menu-group': 'optgroup',
    'menu-option': 'option',
    'category': 'button.chip',
    'variant': 'button.chip',
    'search-row': 'div',
    'search-scopes': 'div',
    'search-scope': 'button.chip',
    'search': 'form.search',
    'input': 'input',
    'clear': 'button.icon-button',
    'draw-toggle': 'button.toggle',
    'sketch-panel': 'div',
    'help-toggle': 'button.icon-button',
    'help': 'div.popover',
    'load-more': 'button.button',
    'load-all': 'button.button',
    'bag': 'button.fab',
    'mode': 'button.banner',
    'toast': 'div.toast',
    'loading': 'p.empty',
    'main': 'main',
    'top-bar': 'div',
    'top-main': 'div',
    'header': 'div',
    'intro': 'div',
    'title': 'div',
    'name': 'h1.heading',
    'deprecated': 'span.badge',
    'credits': 'div.caption',
    'author': 'span',
    'actions': 'div.toolbar',
    'cached': 'span.badge',
    'size-box': 'div',
    'size-value': 'span',
    'menu-box': 'span.icon-button',
    'categories': 'div',
    'category-icon': 'span',
    'variants': 'div',
    'variants-label': 'span.caption',
    'variant-icon': 'span',
    'help-box': 'span',
    'syntax': 'span',
    'syntax-row': 'span',
    'syntax-example': 'code.code',
    'syntax-meaning': 'span.caption',
    'syntax-note': 'span.caption',
    'scroller': 'div',
    'collections-panel': 'div',
    'icons-header': 'div',
    'icons-heading': 'h2.subheading',
    'icons-count': 'span.caption',
    'grid': 'div',
    'more': 'div',
    'count': 'p.caption',
    'bag-count': 'span.counter',
  },
} as const

/** The search of the icons: in the page on large screens, in the navigation bar on small ones. */
export const collectionSearchView = defineView(collection, {
  ...COLLECTION_PARTS,
  input: input<{ place: 'page' | 'bar' }>(),
}, ({ state, input: { place }, t }, s) => (
  <s.Search value={place} data={{ place, draw: state.drawOpen }}>
    <Icon name="search" />
    <s.Input value={place} label={t(searchPlaceholderKey(state.isHome, state.searchScope))} />
    <s.Clear value={place} label={t('search.clear')}>
      <Icon name="clear" />
    </s.Clear>
    <s.HelpBox>
      <s.HelpToggle value={place} label={t('search.syntax.title')}>
        <Icon name="help" />
      </s.HelpToggle>
      <s.Help value={place}>
        <s.Syntax>
          {SEARCH_SYNTAX.map(([example, meaning]) => (
            <s.SyntaxRow key={example}>
              <s.SyntaxExample>{example}</s.SyntaxExample>
              <s.SyntaxMeaning>{t(meaning)}</s.SyntaxMeaning>
            </s.SyntaxRow>
          ))}
        </s.Syntax>
        <s.SyntaxNote>{t('search.syntax.note')}</s.SyntaxNote>
      </s.Help>
    </s.HelpBox>
  </s.Search>
))

/** The page of an icon set: the sidebar, the details and filters, and the icons. */
export const collectionView = defineView(collection, COLLECTION_PARTS, ({ state, t }, s) => {
  const set = state.collection
  const hasIcons = state.showIcons && !state.iconsLoading && state.total > 0
  return (
    <s.Root
      data={{
        'collapsed': state.drawerCollapsed,
        'mode': state.mode,
        'resizing': state.resizing,
        'home': state.isHome,
        'draw': state.drawOpen,
        'drawer-side': state.drawerSide,
        'detail-docked': state.detailDocked,
      }}
      vars={{ 'drawer-width': `${state.drawerWidth}px` }}
    >
      <Embed view={drawerView} />
      <s.Resizer label={t('collection.resizeDrawer')} />
      {state.loading && <s.Loading>{t('collection.loading')}</s.Loading>}
      {!state.loading && set && (
        <s.Main>
          <s.TopBar data={{ draw: state.drawOpen, home: state.isHome }}>
            <s.TopMain>
              <s.Header>
                <s.DrawerToggle label={t('collection.toggleDrawer')}>
                  <Icon name="drawer" />
                </s.DrawerToggle>
                <s.Intro>
                  <s.Title>
                    <s.Name>{set.name}</s.Name>
                    {set.hidden && (
                      <s.Deprecated
                        label={t('collection.deprecated')}
                        data={{
                          tooltip: t('collection.deprecated'),
                        }}
                      >
                        <Icon name="deprecated" />
                      </s.Deprecated>
                    )}
                    <s.Favorite label={t(state.favorite ? 'home.unfavorite' : 'home.favorite')}>
                      <Icon name={state.favorite ? 'starred' : 'star'} />
                    </s.Favorite>
                    {state.cached && (
                      <s.Cached
                        label={t('settings.cached')}
                        data={{
                          tooltip: t('settings.cached'),
                        }}
                      >
                        <Icon name="cached" />
                      </s.Cached>
                    )}
                  </s.Title>
                  <s.Credits>
                    {set.author && <s.Author>{set.author}</s.Author>}
                    <s.License data={{
                      tooltip: t('collection.license'),
                    }}
                    >
                      {set.license?.title}
                    </s.License>
                    <s.Website data={{
                      tooltip: t('collection.websiteTip'),
                    }}
                    >
                      {t('collection.website')}
                    </s.Website>
                    <s.Repo data={{
                      tooltip: t('collection.githubTip'),
                    }}
                    >
                      {t('collection.github')}
                    </s.Repo>
                    <s.Npm data={{
                      tooltip: t('collection.npmTip'),
                    }}
                    >
                      {t('collection.npm')}
                    </s.Npm>
                  </s.Credits>
                </s.Intro>
                <s.Actions>
                  <s.DrawToggle label={t('collection.draw')}>
                    <Icon name="draw" />
                  </s.DrawToggle>
                  {hasIcons && (
                    <s.SizeBox>
                      <s.SizeToggle label={t('collection.size')}>
                        <Icon name="size" />
                      </s.SizeToggle>
                      <s.SizeMenu>
                        <s.Size label={t('collection.size')} text={t('collection.sizeValue', { size: state.size })} />
                        <s.SizeValue>{t('collection.sizeValue', { size: state.size })}</s.SizeValue>
                      </s.SizeMenu>
                    </s.SizeBox>
                  )}
                  <s.Dark label={t('nav.dark')}>
                    <Icon name={state.dark ? 'dark' : 'light'} />
                  </s.Dark>
                  <s.Settings label={t('nav.settings')}>
                    <Icon name="settings" />
                  </s.Settings>
                  <s.Github label={t('nav.github')}>
                    <Icon name="github" />
                  </s.Github>
                  {hasIcons && (
                    <s.MenuBox>
                      <Icon name="menu" />
                      <s.Menu label={t('menu.title')}>
                        <s.MenuGroup value="view" label={t('menu.view')}>
                          <s.MenuOption value="grid">{t('menu.grid')}</s.MenuOption>
                          <s.MenuOption value="list">{t('menu.list')}</s.MenuOption>
                        </s.MenuGroup>
                        <s.MenuGroup value="modes" label={t('menu.modes')}>
                          <s.MenuOption value="select">{t('collection.mode.select')}</s.MenuOption>
                          <s.MenuOption value="copy">{t('collection.mode.copy')}</s.MenuOption>
                        </s.MenuGroup>
                        <s.MenuGroup value="downloads" label={t('menu.downloads')}>
                          <s.MenuOption value="cache">{t('menu.cache')}</s.MenuOption>
                          <s.MenuOption value="download_iconfont">{t('menu.iconfont')}</s.MenuOption>
                          <s.MenuOption value="download_svgs">{t('menu.svgs')}</s.MenuOption>
                          <s.MenuOption value="download_json">{t('menu.json')}</s.MenuOption>
                        </s.MenuGroup>
                      </s.Menu>
                    </s.MenuBox>
                  )}
                </s.Actions>
              </s.Header>
              {set.categories.length > 0 && (
                <s.Categories label={t('collection.categories')}>
                  {set.categories.map((category) => {
                    const active = state.categories.includes(category.name)
                    const tooltip = active
                      ? (state.categories.length === 1
                          ? t('collection.clearFilter')
                          : t('collection.filterPillSelected', { name: category.name }))
                      : (state.categories.length > 0
                          ? t('collection.filterPillAdd', { name: category.name })
                          : t('collection.filterPill', { name: category.name }))
                    return (
                      <s.Category
                        key={category.name}
                        value={category.name}
                        data={{ tooltip }}
                      >
                        {category.icon && (
                          <s.CategoryIcon>
                            <Outlet name="filter-icon" icon={category.icon} />
                          </s.CategoryIcon>
                        )}
                        {category.name}
                      </s.Category>
                    )
                  })}
                </s.Categories>
              )}
              <s.SearchRow>
                <Embed view={collectionSearchView} input={{ place: 'page' }} />
                {state.isHome && (
                  <s.SearchScopes label={t('collection.searchScope')}>
                    {SEARCH_SCOPES.map(scope => (
                      <s.SearchScope
                        key={scope}
                        value={scope}
                        data={{
                          tooltip: t(`collection.scope.${scope}Tip`),
                        }}
                      >
                        {t(`collection.scope.${scope}`)}
                      </s.SearchScope>
                    ))}
                  </s.SearchScopes>
                )}
              </s.SearchRow>
              {set.variants.length > 0 && (
                <s.Variants label={t('collection.variants')}>
                  <s.VariantsLabel>{t('collection.variants')}</s.VariantsLabel>
                  {set.variants.map((variant) => {
                    const active = state.variants.includes(variant.name)
                    const tooltip = active
                      ? (state.variants.length === 1
                          ? t('collection.clearFilter')
                          : t('collection.filterPillSelected', { name: variant.name }))
                      : (state.variants.length > 0
                          ? t('collection.filterPillAdd', { name: variant.name })
                          : t('collection.filterPill', { name: variant.name }))
                    return (
                      <s.Variant
                        key={variant.name}
                        value={variant.name}
                        data={{ tooltip }}
                      >
                        {variant.icon && (
                          <s.VariantIcon>
                            <Outlet name="filter-icon" icon={variant.icon} />
                          </s.VariantIcon>
                        )}
                        {variant.name}
                      </s.Variant>
                    )
                  })}
                </s.Variants>
              )}
            </s.TopMain>
            <s.SketchPanel>
              <Outlet name="sketch-pad" />
            </s.SketchPanel>
          </s.TopBar>
          <s.Scroller>
            {state.showCollections && (
              <s.CollectionsPanel>
                <Outlet name="home-collections" />
              </s.CollectionsPanel>
            )}
            {state.showIcons && (
              <>
                {state.isHome && state.showCollections && (
                  <s.IconsHeader>
                    <s.IconsHeading>{t('home.section.icons')}</s.IconsHeading>
                    {!state.iconsLoading && <s.IconsCount>{state.total}</s.IconsCount>}
                  </s.IconsHeader>
                )}
                {state.iconsLoading
                  ? <s.Loading>{t('collection.loading')}</s.Loading>
                  : (
                      <>
                        <s.Grid>
                          <Outlet name="icons" />
                        </s.Grid>
                        <s.More>
                          <s.LoadMore data={{
                            tooltip: t('collection.loadMoreTip'),
                          }}
                          >
                            {t('collection.loadMore')}
                          </s.LoadMore>
                          <s.LoadAll data={{
                            tooltip: t('collection.loadAllTip'),
                          }}
                          >
                            {t('collection.loadAll', { count: state.total - state.shown })}
                          </s.LoadAll>
                        </s.More>
                        <s.Count>{t('home.total', { count: state.total })}</s.Count>
                      </>
                    )}
              </>
            )}
            <Embed view={footerView} />
          </s.Scroller>
        </s.Main>
      )}
      <s.Bag label={t('collection.openBag', { count: state.bag })}>
        <Icon name="bag" />
        <s.BagCount>{state.bag}</s.BagCount>
      </s.Bag>
      <s.Mode data={{
        tooltip: t('collection.exitMode'),
      }}
      >
        {t(state.mode === 'copy'
          ? 'collection.mode.copy'
          : 'collection.mode.select')}
        <Icon name="clear" />
      </s.Mode>
      <s.Toast data={{ shown: state.copied }}>
        <Icon name="check" />
        {t('collection.copied')}
      </s.Toast>
    </s.Root>
  )
})
