import type { icons as schemaIcons } from '../schema'
import { defineView, Outlet } from '@sekiso/core/view'
import { detail } from '../behavior/detail'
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
    'backdrop': 'div',
    'panel': 'div.sheet',
    'close': 'button.icon-button',
    'preview': 'label',
    'color': 'input',
    'help': 'button.link',
    'copy-name': 'button.icon-button',
    'case-toggle': 'button.icon-button',
    'cases': 'div.popover',
    'case': 'button.option',
    'license': 'a.link',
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
  },
}, ({ state, t }, s) => (
  <s.Root data={{ open: state.open }}>
    <s.Backdrop />
    <s.Panel>
      {state.icon !== '' && (
        <>
          <s.Handle />
          <s.Close label={t('detail.close')}>
            <Icon name="clear" />
          </s.Close>
          <s.Aside>
            <s.Preview data={{ contrast: state.lowContrast }} vars={{ color: state.color }}>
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
                <s.CopyName label={t('detail.copyName')}>
                  <Icon name="copy" />
                </s.CopyName>
                <s.CaseToggle label={t('detail.case')}>
                  <Icon name="case" />
                </s.CaseToggle>
                <s.Cases>
                  {state.cases.map(item => (
                    <s.Case key={item.key} value={item.key}>
                      <Icon name="check" />
                      {item.label}
                    </s.Case>
                  ))}
                </s.Cases>
              </s.Id>
              <s.Chips>
                <s.Bag>
                  <Icon name={state.inBag ? 'bag' : 'add'} />
                  {t(state.inBag ? 'detail.inBag' : 'detail.addToBag')}
                </s.Bag>
                <s.Selecting>
                  <Icon name="select" />
                  {t('detail.selecting')}
                </s.Selecting>
                <s.CopyColor>
                  <Icon name={state.copyColor ? 'checked' : 'unchecked'} />
                  {t('detail.copyColor')}
                  <s.Swatch vars={{ swatch: state.color }} />
                  <s.ColorText>{state.color}</s.ColorText>
                </s.CopyColor>
              </s.Chips>
            </s.IdRow>
            <s.MetaRow>
              <s.License>{state.license?.title}</s.License>
              {state.collection && (
                <s.Meta>
                  {t('detail.collection')}
                  {' '}
                  <s.Collection>{state.collection.name}</s.Collection>
                </s.Meta>
              )}
              {state.categories.length > 0 && (
                <s.Categories>
                  {state.categories.map(category => (
                    <s.Category key={category} value={category}>{category}</s.Category>
                  ))}
                </s.Categories>
              )}
              {state.links.length > 0 && (
                <s.Links>
                  {state.links.map(link => (
                    <s.Link key={link.name} value={link.name}>{link.name}</s.Link>
                  ))}
                </s.Links>
              )}
              <s.Help>{t('detail.help')}</s.Help>
            </s.MetaRow>
            <s.ActionTabs>
              <s.ActionTab value="copy">
                <Icon name="copy" />
                {t('detail.tab.copy')}
              </s.ActionTab>
              <s.ActionTab value="download">
                <Icon name="download" />
                {t('detail.tab.download')}
              </s.ActionTab>
              {state.packageName !== '' && (
                <s.ActionTab value="install">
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
                      <s.Download key={format.type} value={format.type}>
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
                    <s.Manager key={manager} value={manager}>
                      <Icon name={`manager-${manager}` as 'manager-pnpm'} />
                      <s.ManagerName>{manager}</s.ManagerName>
                    </s.Manager>
                  ))}
                  <s.InstallDocs>{t('detail.install')}</s.InstallDocs>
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
                  <s.SimilarScope value="collection">{t('detail.similar.collection')}</s.SimilarScope>
                  <s.SimilarScope value="favorites">{t('detail.similar.favorites')}</s.SimilarScope>
                  <s.SimilarScope value="all">{t('detail.similar.all')}</s.SimilarScope>
                </s.SimilarScopes>
              </s.SimilarHeader>
              <s.SimilarList>
                <Outlet name="similar-icons" icon={state.icon} scope={state.similarScope} />
              </s.SimilarList>
            </s.Similar>
          </s.Body>
        </>
      )}
    </s.Panel>
    <s.Toast data={{ shown: state.copied }}>
      <Icon name="check" />
      {t('collection.copied')}
    </s.Toast>
  </s.Root>
))
