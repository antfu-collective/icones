import type { icons as schemaIcons } from '../schema'
import { defineView, Outlet } from '@sekiso/core/view'
import { detail, DETAIL_DIRECTIONS, DETAIL_MODES, isDetailPlaceholder } from '../behavior/detail'
import { Icon } from '../schema'

type FormatIconName = Extract<(typeof schemaIcons)[number], `format-${string}`>

const FORMAT_ICONS: Record<string, FormatIconName> = {
  'svg': 'format-svg',
  'svg-symbol': 'format-svg-symbol',
  'png': 'format-png',
  'html': 'format-iconify',
  'pure-jsx': 'format-jsx',
  'vue': 'format-vue',
  'vue-ts': 'format-vue',
  'jsx': 'format-react',
  'tsx': 'format-react-ts',
  'svelte': 'format-svelte',
  'qwik': 'format-qwik',
  'solid': 'format-solid',
  'astro': 'format-astro',
  'react-native': 'format-react',
  'unplugin': 'format-unplugin',
  'unocss': 'format-unocss',
  'unocss-attributify': 'format-unocss',
  'url': 'format-url',
  'data_url': 'format-data-url',
}

export const detailView = defineView(detail, {
  parts: {
    'root': 'div',
    'panel': 'dialog.sheet',
    'controls': 'div.toolbar',
    'layout-box': 'div',
    'layout-toggle': 'button.icon-button',
    'layout-menu': 'div.popover',
    'layout-group': 'div',
    'layout-label': 'span.caption',
    'layout-mode': 'button.option',
    'layout-direction': 'button.option',
    'close': 'button.icon-button',
    'preview': 'label',
    'color': 'input',
    'help': 'button.link',
    'copy-name': 'button.icon-button',
    'case-toggle': 'button.icon-button',
    'cases': 'div.popover',
    'cases-empty': 'p.caption',
    'case': 'button.option',
    'license': 'a.link',
    'license-label': 'span',
    'collection': 'a.link',
    'category': 'a.link',
    'bag': 'button.chip',
    'selecting': 'button.chip',
    'copy-color': 'button.chip',
    'action-tabs': 'div',
    'action-tab': 'button.tab',
    'snippet': 'button.button',
    'snippet-preview': 'div.popover',
    'download': 'button.button',
    'link': 'a.link',
    'install-docs': 'a.link',
    'manager': 'button.tab',
    'copy-install': 'button.icon-button',
    'toast': 'div.toast',
    'handle': 'span',
    'aside': 'div',
    'artwork': 'span',
    'preview-text': 'span.caption',
    'body': 'div',
    'id-row': 'div',
    'id': 'div',
    'id-text': 'span.code',
    'meta-row': 'div.caption',
    'meta': 'span',
    'categories': 'span',
    'links': 'span',
    'chips': 'div',
    'swatch': 'span.swatch',
    'color-text': 'code',
    'groups': 'div',
    'group': 'div',
    'group-name': 'h3.caption',
    'group-items': 'div',
    'tag': 'sup',
    'preview-title': 'div',
    'preview-hint': 'span.caption',
    'install': 'div',
    'managers': 'div',
    'manager-name': 'span',
    'command': 'div',
    'code': 'code.code',
    'code-manager': 'span',
    'code-verb': 'span',
    'code-package': 'span',
    'similar': 'div',
    'similar-header': 'div',
    'similar-title': 'h3.caption',
    'similar-scopes': 'div',
    'similar-scope': 'button.chip',
    'similar-list': 'div',
    'placeholder': 'div.empty',
    'placeholder-title': 'p',
    'placeholder-hint': 'p.caption',
  },
}, ({ state, t }, s) => {
  const showPlaceholder = isDetailPlaceholder(state)
  return (
    <s.Root data={{
      open: state.open,
      placeholder: showPlaceholder,
      mode: state.mode,
      direction: state.direction,
    }}
    >
      <s.Panel data={{
        placeholder: showPlaceholder,
        mode: state.mode,
        direction: state.direction,
      }}
      >
        {(state.icon !== '' || showPlaceholder) && (
          <>
            <s.Handle />
            <s.Controls>
              <s.LayoutBox>
                <s.LayoutToggle label={t('detail.layout')}>
                  <Icon name={`panel-${state.direction}`} />
                </s.LayoutToggle>
                <s.LayoutMenu>
                  <s.LayoutGroup>
                    <s.LayoutLabel>{t('detail.layout.mode')}</s.LayoutLabel>
                    {DETAIL_MODES.map(mode => (
                      <s.LayoutMode key={mode} value={mode}>
                        <Icon name={`panel-${mode}`} />
                        {t(`detail.mode.${mode}`)}
                      </s.LayoutMode>
                    ))}
                  </s.LayoutGroup>
                  <s.LayoutGroup>
                    <s.LayoutLabel>{t('detail.layout.position')}</s.LayoutLabel>
                    {DETAIL_DIRECTIONS.map(direction => (
                      <s.LayoutDirection key={direction} value={direction}>
                        <Icon name={`panel-${direction}`} />
                        {t(`detail.direction.${direction}`)}
                      </s.LayoutDirection>
                    ))}
                  </s.LayoutGroup>
                </s.LayoutMenu>
              </s.LayoutBox>
              <s.Close label={t('detail.close')}>
                <Icon name="clear" />
              </s.Close>
            </s.Controls>
          </>
        )}
        {state.icon !== '' && (
          <>
            <s.Aside>
              <s.Preview
                data={{
                  contrast: state.lowContrast,
                  tooltip: t('detail.changeColorLabel'),
                }}
                vars={{ color: state.color }}
              >
                <s.Artwork>
                  <Outlet name="preview" icon={state.icon} />
                </s.Artwork>
                <s.PreviewText>
                  <Icon name="color" />
                  {t('detail.changeColor')}
                </s.PreviewText>
                <s.Color label={t('detail.changeColorLabel')} />
              </s.Preview>
            </s.Aside>
            <s.Body>
              <s.IdRow>
                <s.Id>
                  <s.IdText>{state.name}</s.IdText>
                  <s.CaseToggle label={t('detail.case')}>
                    <Icon name="case" />
                  </s.CaseToggle>
                  <s.Cases>
                    {state.cases.length === 0 && (
                      <s.CasesEmpty>{t('detail.case.empty')}</s.CasesEmpty>
                    )}
                    {state.cases.map(item => (
                      <s.Case key={item.key} value={item.key}>
                        <Icon name="check" />
                        {item.label}
                      </s.Case>
                    ))}
                  </s.Cases>
                  <s.CopyName label={t('detail.copyName')}>
                    <Icon name="copy" />
                  </s.CopyName>
                </s.Id>
                <s.Chips>
                  <s.Bag data={{
                    tooltip: t(state.inBag ? 'detail.removeFromBagTip' : 'detail.addToBagTip'),
                  }}
                  >
                    <Icon name={state.inBag ? 'bag' : 'add'} />
                    {t(state.inBag ? 'detail.inBag' : 'detail.addToBag')}
                  </s.Bag>
                  <s.Selecting data={{
                    tooltip: t('detail.selectingTip'),
                  }}
                  >
                    <Icon name="select" />
                    {t('detail.selecting')}
                  </s.Selecting>
                  <s.CopyColor data={{
                    tooltip: t('detail.copyColorTip'),
                  }}
                  >
                    <Icon name={state.copyColor ? 'checked' : 'unchecked'} />
                    {t('detail.copyColor')}
                    <s.Swatch vars={{ swatch: state.color }} />
                    <s.ColorText>{state.color}</s.ColorText>
                  </s.CopyColor>
                </s.Chips>
              </s.IdRow>
              <s.MetaRow>
                <s.License data={{
                  tooltip: t('collection.license'),
                }}
                >
                  {state.license?.title}
                </s.License>
                {state.license && !state.license.url && <s.LicenseLabel>{state.license.title}</s.LicenseLabel>}
                {state.collection && (
                  <s.Meta>
                    {t('detail.collection')}
                    {' '}
                    <s.Collection data={{
                      tooltip: t('detail.openCollection', { name: state.collection.name }),
                    }}
                    >
                      {state.collection.name}
                    </s.Collection>
                  </s.Meta>
                )}
                {state.categories.length > 0 && (
                  <s.Categories>
                    {state.categories.map(category => (
                      <s.Category
                        key={category}
                        value={category}
                        data={{
                          tooltip: t('collection.filterCategory', { name: category }),
                        }}
                      >
                        {category}
                      </s.Category>
                    ))}
                  </s.Categories>
                )}
                {state.links.length > 0 && (
                  <s.Links>
                    {state.links.map(link => (
                      <s.Link
                        key={link.name}
                        value={link.name}
                        data={{
                          tooltip: t('detail.viewOn', { name: link.name }),
                        }}
                      >
                        {link.name}
                      </s.Link>
                    ))}
                  </s.Links>
                )}
                <s.Help data={{
                  tooltip: t('detail.help'),
                }}
                >
                  {t('detail.help')}
                </s.Help>
              </s.MetaRow>
              <s.ActionTabs>
                <s.ActionTab
                  value="copy"
                  data={{
                    tooltip: t('detail.tab.copyTip'),
                  }}
                >
                  <Icon name="copy" />
                  {t('detail.tab.copy')}
                </s.ActionTab>
                <s.ActionTab
                  value="download"
                  data={{
                    tooltip: t('detail.tab.downloadTip'),
                  }}
                >
                  <Icon name="download" />
                  {t('detail.tab.download')}
                </s.ActionTab>
                {state.packageName !== '' && (
                  <s.ActionTab
                    value="install"
                    data={{
                      tooltip: t('detail.tab.installTip'),
                    }}
                  >
                    <Icon name="npm" />
                    {t('detail.tab.install')}
                  </s.ActionTab>
                )}
              </s.ActionTabs>
              {state.activeTab === 'copy' && (
                <s.Groups>
                  {state.groups.map(group => (
                    <s.Group key={group.name}>
                      <s.GroupName>{t(`detail.group.${group.name}`)}</s.GroupName>
                      <s.GroupItems>
                        {group.formats.map(format => (
                          <s.Snippet key={format.type} value={format.type}>
                            {FORMAT_ICONS[format.type] && <Icon name={FORMAT_ICONS[format.type]} />}
                            {format.name}
                            {format.tag && <s.Tag>{format.tag}</s.Tag>}
                          </s.Snippet>
                        ))}
                      </s.GroupItems>
                    </s.Group>
                  ))}
                </s.Groups>
              )}
              {state.activeTab === 'download' && (
                <s.Groups>
                  <s.Group>
                    <s.GroupName>{t('detail.group.Download')}</s.GroupName>
                    <s.GroupItems>
                      {state.downloads.map(format => (
                        <s.Download
                          key={format.type}
                          value={format.type}
                          data={{
                            tooltip: t('detail.downloadTip', { name: format.name }),
                          }}
                        >
                          {FORMAT_ICONS[format.type] && <Icon name={FORMAT_ICONS[format.type]} />}
                          {format.name}
                          {format.tag && <s.Tag>{format.tag}</s.Tag>}
                        </s.Download>
                      ))}
                    </s.GroupItems>
                  </s.Group>
                </s.Groups>
              )}
              {state.activeTab === 'install' && state.packageName !== '' && (
                <s.Install>
                  <s.Managers>
                    {state.managers.map(manager => (
                      <s.Manager
                        key={manager}
                        value={manager}
                        data={{
                          tooltip: t('detail.managerTip', { name: manager }),
                        }}
                      >
                        <Icon name={`manager-${manager}` as 'manager-pnpm'} />
                        <s.ManagerName>{manager}</s.ManagerName>
                      </s.Manager>
                    ))}
                    <s.InstallDocs data={{
                      tooltip: t('detail.installDocsTip'),
                    }}
                    >
                      {t('detail.install')}
                    </s.InstallDocs>
                  </s.Managers>
                  <s.Command>
                    <s.Code>
                      <s.CodeManager>{state.manager}</s.CodeManager>
                      <s.CodeVerb>
                        {state.manager === 'npm'
                          ? ' i -D '
                          : ' add -D '}
                      </s.CodeVerb>
                      <s.CodePackage>{state.packageName}</s.CodePackage>
                    </s.Code>
                    <s.CopyInstall label={t('detail.copyInstall')}>
                      <Icon name="copy" />
                    </s.CopyInstall>
                  </s.Command>
                </s.Install>
              )}
              <s.SnippetPreview vars={{ x: `${state.previewX}px`, y: `${state.previewY}px` }}>
                <s.PreviewTitle>
                  {t('detail.preview')}
                  {' '}
                  <s.PreviewHint>{t('detail.previewHint')}</s.PreviewHint>
                </s.PreviewTitle>
                <Outlet name="snippet-code" icon={state.icon} type={state.previewing} color={state.copyColor ? state.color : 'currentColor'} />
              </s.SnippetPreview>
              <s.Similar>
                <s.SimilarHeader>
                  <s.SimilarTitle>{t('detail.similar.title')}</s.SimilarTitle>
                  <s.SimilarScopes>
                    <s.SimilarScope
                      value="collection"
                      data={{
                        tooltip: t('detail.similar.collectionTip'),
                      }}
                    >
                      {t('detail.similar.collection')}
                    </s.SimilarScope>
                    <s.SimilarScope
                      value="favorites"
                      data={{
                        tooltip: t('detail.similar.favoritesTip'),
                      }}
                    >
                      {t('detail.similar.favorites')}
                    </s.SimilarScope>
                    <s.SimilarScope
                      value="all"
                      data={{
                        tooltip: t('detail.similar.allTip'),
                      }}
                    >
                      {t('detail.similar.all')}
                    </s.SimilarScope>
                  </s.SimilarScopes>
                </s.SimilarHeader>
                <s.SimilarList>
                  <Outlet name="similar-icons" icon={state.icon} scope={state.similarScope} />
                </s.SimilarList>
              </s.Similar>
            </s.Body>
          </>
        )}
        {showPlaceholder && (
          <s.Placeholder>
            <Icon name="all" />
            <s.PlaceholderTitle>{t('detail.placeholder.title')}</s.PlaceholderTitle>
            <s.PlaceholderHint>{t('detail.placeholder.hint')}</s.PlaceholderHint>
          </s.Placeholder>
        )}
      </s.Panel>
      <s.Toast data={{ shown: state.copied }}>
        <Icon name="check" />
        {t('collection.copied')}
      </s.Toast>
    </s.Root>
  )
})
