import type { IconSource } from '@sekiso/core/theme'
import type { Component } from 'vue'
import type { Router } from 'vue-router'
import type { UiIconName } from '../utils/collection-icons'
import { Sekiso } from '@sekiso/vue'
import { getIcon, loadIcons } from 'iconify-icon'
import { h, shallowRef, watchEffect } from 'vue'
import BagIcons from '../components/BagIcons.vue'
import CollectionSamples from '../components/CollectionSamples.vue'
import DetailPreview from '../components/DetailPreview.vue'
import FilterIcon from '../components/FilterIcon.vue'
import HomeCollections from '../components/HomeCollections.vue'
import IconGrid from '../components/IconGrid.vue'
import NavbarSearch from '../components/NavbarSearch.vue'
import SharedIcons from '../components/SharedIcons.vue'
import SimilarIcons from '../components/SimilarIcons.vue'
import SketchPad from '../components/SketchPad.vue'
import SnippetCode from '../components/SnippetCode.vue'
import { ensurePrepacked, isInstalled } from '../data'
import { DEFAULT_THEME, themeColor, themeName, themeScheme, useCollectionIcons, useCurrentCollection } from '../store'
import {
  buildUiIconSvg,
  MIN_COLLECTION_ICON_COVERAGE,
  OVERRIDABLE_UI_ICON_COUNT,
  resolveCollectionUiIcons,
} from '../utils/collection-icons'
import { createIconesApp, resolveTheme, themes } from './app'

/** The framework-native components the views place by name, with `<Outlet>`. */
const outlets = {
  'samples': CollectionSamples,
  'filter-icon': FilterIcon,
  'search': NavbarSearch,
  'home-collections': HomeCollections,
  'icons': IconGrid,
  'sketch-pad': SketchPad,
  'preview': DetailPreview,
  'similar-icons': SimilarIcons,
  'snippet-code': SnippetCode,
  'bag-icons': BagIcons,
  'shared-icons': SharedIcons,
}

/** Takes the theme a link names, as `?theme=<name>`, and keeps it. */
function takeThemeParam(search: string) {
  const asked = new URLSearchParams(search).get('theme')
  if (asked && asked in themes)
    themeName.value = asked
}

function collectLoadedOverrides(
  mapping: Partial<Record<UiIconName, string>>,
): { overrides: Partial<Record<UiIconName, IconSource>>, missing: string[] } {
  const overrides: Partial<Record<UiIconName, IconSource>> = {}
  const missing = new Set<string>()

  for (const [uiIcon, iconId] of Object.entries(mapping) as [UiIconName, string][]) {
    const colon = iconId.indexOf(':')
    if (colon > 0)
      ensurePrepacked(iconId.slice(0, colon))
    const data = getIcon(iconId)
    if (data) {
      const svg = buildUiIconSvg(data)
      if (svg)
        overrides[uiIcon] = { svg }
    }
    else {
      missing.add(iconId)
    }
  }

  return {
    overrides,
    missing: Array.from(missing),
  }
}

function meetsCoverageThreshold(overrides: Partial<Record<UiIconName, IconSource>>): boolean {
  return Object.keys(overrides).length / OVERRIDABLE_UI_ICON_COUNT >= MIN_COLLECTION_ICON_COVERAGE
}

/**
 * Loads matching SVG icons from the currently open collection to override
 * Sekiso UI icons, falling back to the theme's default icons when matched
 * coverage is below 80%, for any missing icon, or when the user opts out in settings.
 */
function useCollectionIconOverrides() {
  const currentCollection = useCurrentCollection()
  const overrides = shallowRef<Partial<Record<UiIconName, IconSource>>>({})

  watchEffect((onCleanup) => {
    if (!useCollectionIcons.value) {
      overrides.value = {}
      return
    }

    const current = currentCollection.value
    // Re-run once a collection is downloaded and installed locally (e.g. via "Cache in Browser")
    if (current)
      isInstalled(current.id)

    const mapping = resolveCollectionUiIcons(current)
    if (!Object.keys(mapping).length) {
      overrides.value = {}
      return
    }

    const initial = collectLoadedOverrides(mapping)
    overrides.value = meetsCoverageThreshold(initial.overrides)
      ? initial.overrides
      : {}

    if (!initial.missing.length)
      return

    let cancelled = false
    const abort = loadIcons(initial.missing, (_loaded, _missing, pending) => {
      if (cancelled)
        return
      const next = collectLoadedOverrides(mapping).overrides
      overrides.value = meetsCoverageThreshold(next)
        ? next
        : {}
      if (!pending.length)
        cancelled = true
    })

    onCleanup(() => {
      cancelled = true
      abort()
    })
  })

  return overrides
}

/**
 * Starts the Sekiso app on the page: the active theme on `<html>`, as
 * `data-theme` and the token variables, and the root that gives the views
 * the theme, the messages and the outlets.
 */
export function useSekiso(router: Router) {
  takeThemeParam(location.search)
  if (!(themeName.value in themes))
    themeName.value = DEFAULT_THEME
  router.afterEach(to => takeThemeParam(new URLSearchParams(to.query as Record<string, string>).toString()))

  const app = createIconesApp(themeName.value, to => router.push(to))
  app.attach(document.documentElement)

  const collectionIcons = useCollectionIconOverrides()

  watchEffect(() => {
    const base = resolveTheme(themeName.value)
    const overrides = collectionIcons.value
    const theme = Object.keys(overrides).length > 0
      ? {
          ...base,
          icons: {
            ...base.icons,
            ...overrides,
          },
        }
      : base
    app.setTheme(theme)
    themeScheme.value = base.tokens.scheme ?? 'light dark'
  })
  // The accent of the original theme is the color picked in the icon set's menu
  watchEffect(() => {
    document.documentElement.style.setProperty('--theme-color', themeColor.value)
  })

  return {
    app,
    /** Wraps the app's root component in the Sekiso root. */
    wrap: (root: Component) => () => h(Sekiso, { app, outlets }, () => h(root)),
  }
}
