import { defineView } from '@sekiso/core/view'
import { UNKNOWN_LICENSE } from '../../utils/collection-license'
import { selectedLicenseCount, settings } from '../behavior/settings'
import { Icon } from '../schema'

export const settingsView = defineView(settings, {
  parts: {
    'root': 'main.page',
    'theme': 'button.card',
    'matcher': 'button.card',
    'collection-icons': 'button.card',
    'license': 'button.checkbox',
    'all-licenses': 'button.checkbox',
    'category-toggle': 'button.toggle',
    'collection': 'a.link',
    'favorite': 'button.toggle',
    'visible': 'button.toggle',
    'intro': 'div',
    'title': 'h1.heading',
    'hint': 'p.caption',
    'themes': 'div',
    'swatches': 'span',
    'swatch': 'span.swatch',
    'theme-name': 'span.text',
    'theme-about': 'span.caption',
    'matchers': 'div',
    'matcher-name': 'span.text',
    'matcher-about': 'span.caption',
    'option-body': 'span',
    'option-name': 'span.text',
    'option-about': 'span.caption',
    'licenses': 'fieldset',
    'license-title': 'legend.subheading',
    'license-hint': 'p.caption',
    'license-options': 'div',
    'license-mark': 'span',
    'license-count': 'span.caption',
    'empty-collections': 'p.caption',
    'categories': 'div',
    'category': 'section',
    'category-header': 'div',
    'category-name': 'h2.subheading',
    'collections': 'ul',
    'row': 'li',
    'cached': 'span.icon-button',
  },
}, ({ state, t }, s) => (
  <s.Root>
    <s.Intro>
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
    </s.Intro>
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
    <s.CollectionIcons>
      <Icon name={state.collectionIcons ? 'checked' : 'unchecked'} />
      <s.OptionBody>
        <s.OptionName>{t('settings.collectionIcons.title')}</s.OptionName>
        <s.OptionAbout>{t('settings.collectionIcons.hint')}</s.OptionAbout>
      </s.OptionBody>
    </s.CollectionIcons>
    <s.Intro>
      <s.Title>{t('settings.collections.title')}</s.Title>
      <s.Hint>{t('settings.collections.hint')}</s.Hint>
    </s.Intro>
    <s.Licenses>
      <s.LicenseTitle>{t('settings.licenses.title')}</s.LicenseTitle>
      <s.LicenseHint>{t('settings.licenses.hint')}</s.LicenseHint>
      <s.AllLicenses label={t('settings.licenses.all')}>
        <s.LicenseMark />
        {t('settings.licenses.all')}
        <s.LicenseCount>
          {t('settings.licenses.count', {
            selected: selectedLicenseCount(state),
            total: state.licenses.length,
          })}
        </s.LicenseCount>
      </s.AllLicenses>
      <s.LicenseOptions>
        {state.licenses.map(id => (
          <s.License key={id} value={id}>
            <s.LicenseMark />
            {id === UNKNOWN_LICENSE
              ? t('settings.licenses.unknown')
              : id}
          </s.License>
        ))}
      </s.LicenseOptions>
    </s.Licenses>
    {!state.categories.length && <s.EmptyCollections>{t('settings.licenses.empty')}</s.EmptyCollections>}
    <s.Categories>
      {state.categories.map(category => (
        <s.Category key={category.name} data={{ hidden: category.hidden }}>
          <s.CategoryHeader>
            <s.CategoryName>{category.name}</s.CategoryName>
            <s.CategoryToggle value={category.name} label={t('settings.showCategory', { name: category.name })}>
              <Icon name={category.hidden ? 'hidden' : 'visible'} />
            </s.CategoryToggle>
          </s.CategoryHeader>
          <s.Collections>
            {category.collections.map(collection => (
              <s.Row key={collection.id} data={{ excluded: collection.excluded }}>
                <s.Collection value={collection.id}>
                  {collection.name}
                </s.Collection>
                {collection.cached && (
                  <s.Cached
                    label={t('settings.cached')}
                    data={{
                      tooltip: t('settings.cached'),
                    }}
                  >
                    <Icon name="cached" />
                  </s.Cached>
                )}
                {!collection.excluded && (
                  <s.Favorite value={collection.id} pressed={collection.favorite} label={t('settings.favorite', { name: collection.name })}>
                    <Icon name={collection.favorite ? 'starred' : 'star'} />
                  </s.Favorite>
                )}
                {!category.hidden && (
                  <s.Visible value={collection.id} pressed={!collection.excluded} label={t('settings.show', { name: collection.name })}>
                    <Icon name={collection.excluded ? 'hidden' : 'visible'} />
                  </s.Visible>
                )}
              </s.Row>
            ))}
          </s.Collections>
        </s.Category>
      ))}
    </s.Categories>
    <s.Intro>
      <s.Title>{t('settings.advanced.title')}</s.Title>
      <s.Hint>{t('settings.advanced.hint')}</s.Hint>
    </s.Intro>
    <s.Matchers>
      {state.sketchAlgorithms.map(algorithm => (
        <s.Matcher key={algorithm} value={algorithm}>
          <s.MatcherName>{t(`settings.matcher.${algorithm}`)}</s.MatcherName>
          <s.MatcherAbout>{t(`settings.matcher.${algorithm}.about`)}</s.MatcherAbout>
        </s.Matcher>
      ))}
    </s.Matchers>
  </s.Root>
))
