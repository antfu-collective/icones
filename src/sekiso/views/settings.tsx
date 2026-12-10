import type { icons as schemaIcons } from '../schema'
import { defineView } from '@sekiso/core/view'
import { UNKNOWN_LICENSE } from '../../utils/collection-license'
import {
  COLLECTION_FILTERS,
  selectedLicenseCount,
  settings,
  SETTINGS_TABS,
} from '../behavior/settings'
import { Icon } from '../schema'

type NavIconName = Extract<(typeof schemaIcons)[number], 'settings' | 'all' | 'license'>

const TAB_ICONS: Record<(typeof SETTINGS_TABS)[number], NavIconName> = {
  general: 'settings',
  collections: 'all',
  licenses: 'license',
}

export const settingsView = defineView(settings, {
  parts: {
    'root': 'main.page',
    'shell': 'div',
    'header': 'header',
    'page-title': 'h1.heading',
    'page-subtitle': 'p.caption',
    'layout': 'div',
    'nav': 'nav',
    'nav-tab': 'button.tab',
    'nav-label': 'span',
    'nav-badge': 'span.caption',
    'content': 'div',
    'panel': 'div',
    'section': 'section',
    'section-head': 'div',
    'title': 'h2.heading',
    'hint': 'p.caption',
    'group': 'div',
    'themes': 'div',
    'theme': 'button.card',
    'swatches': 'span',
    'swatch': 'span.swatch',
    'theme-name': 'span.text',
    'theme-about': 'span.caption',
    'collection-icons': 'button',
    'auto-cache-favorites': 'button',
    'prefer-full-cache': 'button',
    'option-body': 'span',
    'option-name': 'span.text',
    'option-about': 'span.caption',
    'switch': 'span',
    'switch-thumb': 'span',
    'cache-footer': 'div',
    'cache-status': 'span.caption',
    'cache-actions': 'div',
    'manage-collections': 'button.button',
    'clear-cache': 'button.button',
    'matchers': 'div',
    'matcher': 'button.card',
    'matcher-head': 'span',
    'matcher-radio': 'span',
    'matcher-name': 'span.text',
    'matcher-about': 'span.caption',
    'toolbar': 'div',
    'search': 'form.search',
    'search-input': 'input.field',
    'search-clear': 'button.icon-button',
    'filters': 'div',
    'filter': 'button.chip',
    'filter-count': 'span.caption',
    'licenses': 'fieldset',
    'all-licenses': 'button.checkbox',
    'license-options': 'div',
    'license': 'button.checkbox',
    'license-mark': 'span',
    'license-name': 'span',
    'license-count': 'span.caption',
    'empty-collections': 'div.empty',
    'empty-text': 'p.caption',
    'categories': 'div',
    'category': 'section',
    'category-header': 'div',
    'category-name': 'h3.subheading',
    'category-count': 'span.caption',
    'category-toggle': 'button.toggle',
    'collections': 'ul',
    'row': 'li',
    'collection-info': 'div',
    'collection': 'a.link',
    'collection-meta': 'span.caption',
    'row-actions': 'div',
    'download': 'button.toggle',
    'favorite': 'button.toggle',
    'visible': 'button.toggle',
  },
}, ({ state, t }, s) => {
  const selectedLicenses = selectedLicenseCount(state)
  const totalLicenses = state.licenses.length
  const hasActiveFilter = state.draft.trim() !== '' || state.collectionFilter !== 'all'

  return (
    <s.Root>
      <s.Shell>
        <s.Header>
          <s.PageTitle>{t('settings.title')}</s.PageTitle>
          <s.PageSubtitle>{t('settings.subtitle')}</s.PageSubtitle>
        </s.Header>

        <s.Layout>
          <s.Nav label={t('settings.nav')}>
            {SETTINGS_TABS.map(tab => (
              <s.NavTab key={tab} value={tab}>
                <Icon name={TAB_ICONS[tab]} />
                <s.NavLabel>{t(`settings.tab.${tab}`)}</s.NavLabel>
                {tab === 'collections' && (
                  <s.NavBadge>{String(state.collectionCounts.all)}</s.NavBadge>
                )}
                {tab === 'licenses' && totalLicenses > 0 && (
                  <s.NavBadge data={{ filtered: selectedLicenses < totalLicenses }}>
                    {t('settings.tab.licensesBadge', {
                      selected: selectedLicenses,
                      total: totalLicenses,
                    })}
                  </s.NavBadge>
                )}
              </s.NavTab>
            ))}
          </s.Nav>

          <s.Content>
            {state.tab === 'general' && (
              <s.Panel data={{ tab: 'general' }}>
                <s.Section>
                  <s.SectionHead>
                    <s.Title>
                      {t(state.themes.length > 1
                        ? 'settings.theme.title'
                        : 'settings.appearance.title')}
                    </s.Title>
                    <s.Hint>
                      {t(state.themes.length > 1
                        ? 'settings.theme.hint'
                        : 'settings.appearance.hint')}
                    </s.Hint>
                  </s.SectionHead>

                  {state.themes.length > 1 && (
                    <s.Themes>
                      {state.themes.map(theme => (
                        <s.Theme key={theme.name} value={theme.name} data={{ theme: theme.name }}>
                          <s.Swatches>
                            {theme.swatches.map(color => (
                              <s.Swatch key={color} vars={{ swatch: color }} />
                            ))}
                          </s.Swatches>
                          <s.ThemeName>{t(`theme.${theme.name}`)}</s.ThemeName>
                          <s.ThemeAbout>{t(`theme.${theme.name}.about`)}</s.ThemeAbout>
                        </s.Theme>
                      ))}
                    </s.Themes>
                  )}

                  <s.Group>
                    <s.CollectionIcons>
                      <s.OptionBody>
                        <s.OptionName>{t('settings.collectionIcons.title')}</s.OptionName>
                        <s.OptionAbout>{t('settings.collectionIcons.hint')}</s.OptionAbout>
                      </s.OptionBody>
                      <s.Switch>
                        <s.SwitchThumb />
                      </s.Switch>
                    </s.CollectionIcons>
                  </s.Group>
                </s.Section>

                <s.Section>
                  <s.SectionHead>
                    <s.Title>{t('settings.cache.title')}</s.Title>
                    <s.Hint>{t('settings.cache.hint')}</s.Hint>
                  </s.SectionHead>

                  <s.Group>
                    <s.AutoCacheFavorites>
                      <s.OptionBody>
                        <s.OptionName>{t('settings.autoCacheFavorites.title')}</s.OptionName>
                        <s.OptionAbout>{t('settings.autoCacheFavorites.hint')}</s.OptionAbout>
                      </s.OptionBody>
                      <s.Switch>
                        <s.SwitchThumb />
                      </s.Switch>
                    </s.AutoCacheFavorites>

                    <s.PreferFullCache>
                      <s.OptionBody>
                        <s.OptionName>{t('settings.preferFullCache.title')}</s.OptionName>
                        <s.OptionAbout>{t('settings.preferFullCache.hint')}</s.OptionAbout>
                      </s.OptionBody>
                      <s.Switch>
                        <s.SwitchThumb />
                      </s.Switch>
                    </s.PreferFullCache>

                    <s.CacheFooter>
                      <s.CacheStatus>
                        <Icon name="cached" />
                        {state.cachedCount > 0
                          ? t('settings.cache.status', { count: state.cachedCount })
                          : t('settings.cache.empty')}
                      </s.CacheStatus>
                      <s.CacheActions>
                        <s.ManageCollections>
                          {t('settings.cache.manage')}
                        </s.ManageCollections>
                        <s.ClearCache>
                          {t('settings.cache.clear')}
                        </s.ClearCache>
                      </s.CacheActions>
                    </s.CacheFooter>
                  </s.Group>
                </s.Section>

                <s.Section>
                  <s.SectionHead>
                    <s.Title>{t('settings.advanced.title')}</s.Title>
                    <s.Hint>{t('settings.advanced.hint')}</s.Hint>
                  </s.SectionHead>

                  <s.Matchers>
                    {state.sketchAlgorithms.map(algorithm => (
                      <s.Matcher key={algorithm} value={algorithm}>
                        <s.MatcherHead>
                          <s.MatcherRadio />
                          <s.MatcherName>{t(`settings.matcher.${algorithm}`)}</s.MatcherName>
                        </s.MatcherHead>
                        <s.MatcherAbout>{t(`settings.matcher.${algorithm}.about`)}</s.MatcherAbout>
                      </s.Matcher>
                    ))}
                  </s.Matchers>
                </s.Section>
              </s.Panel>
            )}

            {state.tab === 'collections' && (
              <s.Panel data={{ tab: 'collections' }}>
                <s.SectionHead>
                  <s.Title>{t('settings.collections.title')}</s.Title>
                  <s.Hint>{t('settings.collections.hint')}</s.Hint>
                </s.SectionHead>

                <s.Toolbar>
                  <s.Search>
                    <Icon name="search" />
                    <s.SearchInput label={t('settings.collections.search')} />
                    <s.SearchClear label={t('search.clear')}>
                      <Icon name="clear" />
                    </s.SearchClear>
                  </s.Search>

                  <s.Filters>
                    {COLLECTION_FILTERS.map(filter => (
                      <s.Filter key={filter} value={filter}>
                        {t(`settings.filter.${filter}`)}
                        <s.FilterCount>{String(state.collectionCounts[filter])}</s.FilterCount>
                      </s.Filter>
                    ))}
                  </s.Filters>
                </s.Toolbar>

                {!state.categories.length && (
                  <s.EmptyCollections>
                    <Icon name="empty" />
                    <s.EmptyText>
                      {t(hasActiveFilter
                        ? 'settings.collections.empty'
                        : 'settings.licenses.empty')}
                    </s.EmptyText>
                  </s.EmptyCollections>
                )}

                <s.Categories>
                  {state.categories.map(category => (
                    <s.Category key={category.name} data={{ hidden: category.hidden }}>
                      <s.CategoryHeader>
                        <s.CategoryName>{category.name}</s.CategoryName>
                        <s.CategoryCount>{String(category.collections.length)}</s.CategoryCount>
                        <s.CategoryToggle value={category.name} label={t('settings.showCategory', { name: category.name })}>
                          <Icon name={category.hidden ? 'hidden' : 'visible'} />
                        </s.CategoryToggle>
                      </s.CategoryHeader>

                      <s.Collections>
                        {category.collections.map((collection) => {
                          const downloadLabel = collection.downloading
                            ? t('settings.downloading', { name: collection.name })
                            : collection.cached
                              ? state.canManageCache
                                ? collection.size
                                  ? t('settings.cachedRemoveSize', { name: collection.name, size: collection.size })
                                  : t('settings.cachedRemove', { name: collection.name })
                                : t('settings.cached')
                              : collection.size
                                ? t('settings.downloadSize', { name: collection.name, size: collection.size })
                                : t('settings.download', { name: collection.name })

                          return (
                            <s.Row key={collection.id} data={{ excluded: collection.excluded, cached: collection.cached }}>
                              <s.CollectionInfo>
                                <s.Collection value={collection.id}>
                                  {collection.name}
                                </s.Collection>
                                {(collection.total !== undefined || collection.size) && (
                                  <s.CollectionMeta>
                                    {collection.total !== undefined && collection.size
                                      ? t('settings.collectionMeta', {
                                          count: collection.total.toLocaleString('en-US'),
                                          size: collection.size,
                                        })
                                      : collection.total !== undefined
                                        ? t('settings.collectionMetaCount', {
                                            count: collection.total.toLocaleString('en-US'),
                                          })
                                        : collection.size}
                                  </s.CollectionMeta>
                                )}
                              </s.CollectionInfo>

                              <s.RowActions>
                                <s.Download
                                  value={collection.id}
                                  cached={collection.cached}
                                  downloading={collection.downloading}
                                  label={downloadLabel}
                                >
                                  <Icon
                                    name={collection.downloading
                                      ? 'busy'
                                      : collection.cached
                                        ? 'cached'
                                        : 'download'}
                                  />
                                </s.Download>

                                {!collection.excluded && (
                                  <s.Favorite
                                    value={collection.id}
                                    pressed={collection.favorite}
                                    label={t('settings.favorite', { name: collection.name })}
                                  >
                                    <Icon name={collection.favorite ? 'starred' : 'star'} />
                                  </s.Favorite>
                                )}

                                {!category.hidden && (
                                  <s.Visible
                                    value={collection.id}
                                    pressed={!collection.excluded}
                                    label={t('settings.show', { name: collection.name })}
                                  >
                                    <Icon name={collection.excluded ? 'hidden' : 'visible'} />
                                  </s.Visible>
                                )}
                              </s.RowActions>
                            </s.Row>
                          )
                        })}
                      </s.Collections>
                    </s.Category>
                  ))}
                </s.Categories>
              </s.Panel>
            )}

            {state.tab === 'licenses' && (
              <s.Panel data={{ tab: 'licenses' }}>
                <s.SectionHead>
                  <s.Title>{t('settings.licenses.title')}</s.Title>
                  <s.Hint>{t('settings.licenses.hint')}</s.Hint>
                </s.SectionHead>

                <s.Licenses>
                  <s.AllLicenses label={t('settings.licenses.all')}>
                    <s.LicenseMark />
                    <s.LicenseName>{t('settings.licenses.all')}</s.LicenseName>
                    <s.LicenseCount>
                      {t('settings.licenses.count', {
                        selected: selectedLicenses,
                        total: totalLicenses,
                      })}
                    </s.LicenseCount>
                  </s.AllLicenses>

                  <s.LicenseOptions>
                    {state.licenses.map(id => (
                      <s.License key={id} value={id}>
                        <s.LicenseMark />
                        <s.LicenseName>
                          {id === UNKNOWN_LICENSE
                            ? t('settings.licenses.unknown')
                            : id}
                        </s.LicenseName>
                        {state.licenseCounts[id] !== undefined && (
                          <s.LicenseCount>{String(state.licenseCounts[id])}</s.LicenseCount>
                        )}
                      </s.License>
                    ))}
                  </s.LicenseOptions>
                </s.Licenses>
              </s.Panel>
            )}
          </s.Content>
        </s.Layout>
      </s.Shell>
    </s.Root>
  )
})
