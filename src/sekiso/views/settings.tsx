import type { icons as schemaIcons } from '../schema'
import { defineView } from '@sekiso/core/view'
import { formatIconName, iconNameVariables, NAME_FORMAT_EXAMPLE } from '../../utils/case'
import { UNKNOWN_LICENSE } from '../../utils/collection-license'
import { DETAIL_DIRECTIONS, DETAIL_MODES } from '../behavior/detail'
import {
  COLLECTION_FILTERS,
  hasNameFormatConflict,
  LIST_TYPES,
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
    'control-row': 'div',
    'size-control': 'div',
    'icon-size': 'input.slider',
    'icon-size-value': 'span.caption',
    'name-format-toolbar': 'div',
    'name-format-group': 'section',
    'name-format-group-title': 'h3.subheading',
    'name-format-disclosure': 'details',
    'name-format-summary': 'summary',
    'name-format-list': 'div',
    'name-format-row': 'div',
    'name-format-text': 'code.code',
    'name-format-example': 'code.code',
    'name-format-actions': 'div',
    'name-format-form': 'form',
    'name-format-fields': 'div',
    'name-format-field': 'label',
    'name-format-name': 'input.field',
    'name-format-template': 'input.field',
    'name-format-tokens': 'div',
    'name-format-token': 'code.code',
    'name-format-footer': 'div',
    'name-format-message': 'p.caption',
    'add-name-format': 'button.button',
    'edit-name-format': 'button.icon-button',
    'toggle-name-format': 'button.icon-button',
    'save-name-format': 'button.button',
    'copy-name-format-draft': 'button.button',
    'cancel-name-format': 'button.button',
    'clear-name-format': 'button.icon-button',
    'segmented': 'div',
    'list-type': 'button.button',
    'detail-mode': 'button.button',
    'detail-direction': 'button.button',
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
    'reset-row': 'div',
    'reset-actions': 'div',
    'reset': 'button.button',
    'reset-cancel': 'button.button',
    'reset-confirm': 'button.button',
    'toolbar': 'div',
    'search': 'form.search',
    'search-input': 'input.field',
    'search-clear': 'button.icon-button',
    'filters': 'div',
    'filter': 'button.chip',
    'filter-count': 'span.caption',
    'licenses-summary': 'div',
    'all-licenses': 'button.checkbox',
    'license-groups': 'div',
    'license-group-card': 'fieldset',
    'license-group': 'button.checkbox',
    'license-group-body': 'span',
    'license-group-name': 'span.text',
    'license-group-hint': 'span.caption',
    'license-group-count': 'span.caption',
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
  const { nameFormatDraft } = state
  const conflict = hasNameFormatConflict(nameFormatDraft, state.nameFormats)
  const formatIds = new Set(state.nameFormats.map(format => format.id))
  const drafts = nameFormatDraft
    ? [...state.parkedNameFormatDrafts, nameFormatDraft]
    : state.parkedNameFormatDrafts
  const removedDrafts = drafts.flatMap((draft) => {
    if (draft.id === null || formatIds.has(draft.id))
      return []
    return [
      {
        id: draft.id,
        name: draft.name,
        template: draft.template,
        custom: true,
        edited: false,
        visible: false,
        draftOnly: true,
      },
    ]
  })
  // Keep the active editor mounted in its original group while another tab saves.
  const isCustomized = (format: (typeof state.nameFormats)[number]) => format.id === nameFormatDraft?.id
    ? nameFormatDraft.wasCustomized
    : format.edited
  const customizedFormats = [
    ...state.nameFormats.filter(isCustomized),
    ...removedDrafts,
  ]
  const builtInFormats = state.nameFormats.filter(format => !isCustomized(format))
  const nameFormatEditor = nameFormatDraft && (
    <s.NameFormatForm>
      <s.NameFormatFields>
        <s.NameFormatField>
          <s.OptionName>{t('settings.nameFormats.name')}</s.OptionName>
          <s.NameFormatName
            label={t('settings.nameFormats.name')}
            placeholder={t('settings.nameFormats.namePlaceholder')}
          />
        </s.NameFormatField>
        <s.NameFormatField>
          <s.OptionName>{t('settings.nameFormats.template')}</s.OptionName>
          <s.NameFormatTemplate
            label={t('settings.nameFormats.template')}
            placeholder={t('settings.nameFormats.templatePlaceholder', { template: 'i-{collection}:{name}' })}
          />
        </s.NameFormatField>
      </s.NameFormatFields>
      <s.NameFormatTokens>
        <s.OptionAbout>{t('settings.nameFormats.tokens')}</s.OptionAbout>
        {iconNameVariables.map((variable) => {
          const token = `{${variable}}`
          const example = formatIconName(NAME_FORMAT_EXAMPLE, token)
          return (
            <s.NameFormatToken key={variable} description={t(`settings.nameFormats.token.${variable}`, { example })}>
              {token}
            </s.NameFormatToken>
          )
        })}
        <s.OptionAbout>{t('settings.nameFormats.casingHint', { example: '{name|pascal}' })}</s.OptionAbout>
      </s.NameFormatTokens>
      {(conflict || nameFormatDraft.error === 'failed') && (
        <s.NameFormatMessage>{t(conflict ? 'settings.nameFormats.conflict' : 'settings.nameFormats.saveError')}</s.NameFormatMessage>
      )}
      <s.NameFormatFooter>
        <s.OptionBody>
          <s.OptionAbout>{t('settings.nameFormats.preview', { icon: NAME_FORMAT_EXAMPLE })}</s.OptionAbout>
          {nameFormatDraft.template.trim() && (
            <s.NameFormatExample>{formatIconName(NAME_FORMAT_EXAMPLE, nameFormatDraft.template)}</s.NameFormatExample>
          )}
        </s.OptionBody>
        <s.ResetActions>
          <s.CancelNameFormat>{t('settings.nameFormats.cancel')}</s.CancelNameFormat>
          {conflict
            ? <s.CopyNameFormatDraft>{t('settings.nameFormats.saveCopy')}</s.CopyNameFormatDraft>
            : <s.SaveNameFormat>{t('settings.nameFormats.save')}</s.SaveNameFormat>}
        </s.ResetActions>
      </s.NameFormatFooter>
    </s.NameFormatForm>
  )
  const renderNameFormat = (format: (typeof state.nameFormats)[number] & { draftOnly?: boolean }) => {
    if (nameFormatDraft?.id === format.id) {
      return (
        <s.NameFormatRow key={format.id} data={{ editing: true }}>
          {nameFormatEditor}
        </s.NameFormatRow>
      )
    }
    const name = format.name ?? t(`settings.nameFormats.builtIn.${format.id}`)
    return (
      <s.NameFormatRow key={format.id}>
        <s.OptionBody>
          <s.OptionName>{name}</s.OptionName>
          <s.NameFormatText>{format.template}</s.NameFormatText>
          {state.parkedNameFormatDrafts.some(draft => draft.id === format.id) && (
            <s.OptionAbout>{t('settings.nameFormats.unsavedDraft')}</s.OptionAbout>
          )}
        </s.OptionBody>
        <s.NameFormatExample>{formatIconName(NAME_FORMAT_EXAMPLE, format.template)}</s.NameFormatExample>
        <s.NameFormatActions>
          {!format.draftOnly && (
            <s.ToggleNameFormat
              value={format.id}
              label={t('settings.nameFormats.visibilityLabel', { name })}
              tooltip={t(format.visible ? 'settings.nameFormats.hideLabel' : 'settings.nameFormats.showLabel', { name })}
            >
              <Icon name={format.visible ? 'visible' : 'hidden'} />
            </s.ToggleNameFormat>
          )}
          <s.EditNameFormat value={format.id} name={name} label={t('settings.nameFormats.editLabel', { name })}>
            <Icon name="edit" />
          </s.EditNameFormat>
          {format.edited && (
            <s.ClearNameFormat
              value={format.id}
              label={t(format.custom ? 'settings.nameFormats.removeLabel' : 'settings.nameFormats.resetLabel', { name })}
            >
              <Icon name={format.custom ? 'remove' : 'reset'} />
            </s.ClearNameFormat>
          )}
        </s.NameFormatActions>
      </s.NameFormatRow>
    )
  }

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
                    <s.ControlRow>
                      <s.OptionBody>
                        <s.OptionName>{t('settings.iconSize.title')}</s.OptionName>
                        <s.OptionAbout>{t('settings.iconSize.hint')}</s.OptionAbout>
                      </s.OptionBody>
                      <s.SizeControl>
                        <s.IconSize
                          label={t('settings.iconSize.title')}
                          text={t('collection.sizeValue', { size: state.iconSize })}
                        />
                        <s.IconSizeValue>
                          {t('collection.sizeValue', { size: state.iconSize })}
                        </s.IconSizeValue>
                      </s.SizeControl>
                    </s.ControlRow>

                    <s.ControlRow>
                      <s.OptionBody>
                        <s.OptionName>{t('settings.listType.title')}</s.OptionName>
                        <s.OptionAbout>{t('settings.listType.hint')}</s.OptionAbout>
                      </s.OptionBody>
                      <s.Segmented>
                        {LIST_TYPES.map(type => (
                          <s.ListType key={type} value={type}>
                            <Icon name={type} />
                            {t(`menu.${type}`)}
                          </s.ListType>
                        ))}
                      </s.Segmented>
                    </s.ControlRow>

                    <s.ControlRow>
                      <s.OptionBody>
                        <s.OptionName>{t('settings.detailMode.title')}</s.OptionName>
                        <s.OptionAbout>{t('settings.detailMode.hint')}</s.OptionAbout>
                      </s.OptionBody>
                      <s.Segmented>
                        {DETAIL_MODES.map(mode => (
                          <s.DetailMode key={mode} value={mode}>
                            <Icon name={`panel-${mode}`} />
                            {t(`detail.mode.${mode}`)}
                          </s.DetailMode>
                        ))}
                      </s.Segmented>
                    </s.ControlRow>

                    <s.ControlRow>
                      <s.OptionBody>
                        <s.OptionName>{t('settings.detailDirection.title')}</s.OptionName>
                        <s.OptionAbout>{t('settings.detailDirection.hint')}</s.OptionAbout>
                      </s.OptionBody>
                      <s.Segmented>
                        {DETAIL_DIRECTIONS.map(direction => (
                          <s.DetailDirection key={direction} value={direction}>
                            <Icon name={`panel-${direction}`} />
                            {t(`detail.direction.${direction}`)}
                          </s.DetailDirection>
                        ))}
                      </s.Segmented>
                    </s.ControlRow>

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
                  <s.NameFormatToolbar>
                    <s.SectionHead>
                      <s.Title>{t('settings.nameFormats.title')}</s.Title>
                      <s.Hint>{t('settings.nameFormats.hint')}</s.Hint>
                    </s.SectionHead>
                    <s.AddNameFormat>
                      {t(state.parkedNameFormatDrafts.some(draft => draft.id === null)
                        ? 'settings.nameFormats.resumeDraft'
                        : 'settings.nameFormats.add')}
                    </s.AddNameFormat>
                  </s.NameFormatToolbar>
                  <s.Group>
                    {nameFormatDraft?.id === null && nameFormatEditor}
                    {customizedFormats.length > 0 && (
                      <s.NameFormatGroup>
                        <s.NameFormatGroupTitle>{t('settings.nameFormats.customized')}</s.NameFormatGroupTitle>
                        <s.NameFormatList>
                          {customizedFormats.map(renderNameFormat)}
                        </s.NameFormatList>
                      </s.NameFormatGroup>
                    )}
                    {builtInFormats.length > 0 && (
                      <s.NameFormatDisclosure>
                        <s.NameFormatSummary>
                          <s.OptionName>{t('settings.nameFormats.builtInCount', { count: builtInFormats.length })}</s.OptionName>
                          <Icon name="case" />
                        </s.NameFormatSummary>
                        <s.NameFormatList>
                          {builtInFormats.map(renderNameFormat)}
                        </s.NameFormatList>
                      </s.NameFormatDisclosure>
                    )}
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

                <s.Section>
                  <s.SectionHead>
                    <s.Title>{t('settings.reset.sectionTitle')}</s.Title>
                    <s.Hint>{t('settings.reset.sectionHint')}</s.Hint>
                  </s.SectionHead>

                  <s.Group>
                    <s.ResetRow>
                      <s.OptionBody>
                        <s.OptionName>{t('settings.reset.title')}</s.OptionName>
                        <s.OptionAbout>{t('settings.reset.hint')}</s.OptionAbout>
                      </s.OptionBody>
                      <s.ResetActions>
                        <s.Reset>
                          {t('settings.reset.action')}
                        </s.Reset>
                        <s.ResetCancel>
                          {t('settings.reset.cancel')}
                        </s.ResetCancel>
                        <s.ResetConfirm>
                          {t('settings.reset.confirm')}
                        </s.ResetConfirm>
                      </s.ResetActions>
                    </s.ResetRow>
                  </s.Group>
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

                <s.LicensesSummary>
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
                </s.LicensesSummary>

                <s.LicenseGroups>
                  {state.licenseGroups.map((group) => {
                    const groupSelected = selectedLicenseCount({
                      licenses: group.licenses,
                      selectedLicenses: state.selectedLicenses,
                    })
                    return (
                      <s.LicenseGroupCard key={group.id} data={{ tier: group.id }}>
                        <s.LicenseGroup value={group.id} label={t(`settings.licenses.group.${group.id}`)}>
                          <s.LicenseMark />
                          <s.LicenseGroupBody>
                            <s.LicenseGroupName>{t(`settings.licenses.group.${group.id}`)}</s.LicenseGroupName>
                            <s.LicenseGroupHint>{t(`settings.licenses.group.${group.id}.hint`)}</s.LicenseGroupHint>
                          </s.LicenseGroupBody>
                          <s.LicenseGroupCount>
                            {t('settings.tab.licensesBadge', {
                              selected: groupSelected,
                              total: group.licenses.length,
                            })}
                          </s.LicenseGroupCount>
                        </s.LicenseGroup>

                        <s.LicenseOptions>
                          {group.licenses.map(id => (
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
                      </s.LicenseGroupCard>
                    )
                  })}
                </s.LicenseGroups>
              </s.Panel>
            )}
          </s.Content>
        </s.Layout>
      </s.Shell>
    </s.Root>
  )
})
