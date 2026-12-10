import { describe, expect, it } from 'vitest'
import {
  ClearSvg,
  normalizeZipFleName,
  SvgToAstro,
  SvgToDataURL,
  SvgToJSX,
  SvgToQwik,
  SvgToReactNative,
  SvgToSolid,
  SvgToSvelte,
  SvgToTSX,
  SvgToVue,
  toComponentName,
} from '../src/utils/svg/transformers'

const fixtures = {
  simple: '<svg xmlns="http://www.w3.org/2000/svg" width="1em" height="1em" viewBox="0 0 24 24"><path fill="currentColor" d="M12 2L2 22h20z"/></svg>',
  attrs: '<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" aria-hidden="true" role="img" class="iconify" width="1em" height="1em" viewBox="0 0 24 24"><g fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="10" fill-opacity=".3"/><path clip-path="url(#a)" d="M12 6v6l4 2"/></g><!-- comment --></svg>',
}

describe('utils', () => {
  it('toComponentName', () => {
    expect(toComponentName('mdi:account-box_outline')).toMatchInlineSnapshot(`"MdiAccountBoxOutline"`)
  })
  it('normalizeZipFleName', () => {
    expect(normalizeZipFleName('mdi:account')).toMatchInlineSnapshot(`"mdi-account"`)
  })
})

describe('svgToReactNative', () => {
  // Tabler icons carry `class="icon-tabler"` on their group. Clearing the
  // attribute name alone left the quoted value behind, so the export contained
  // `<G "icon-tabler">` and did not parse.
  const classOnChild = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><g class="icon-tabler" fill="none"><rect x="4" y="4" width="6" height="16"/></g></svg>'

  it('removes a class attribute from a child element', async () => {
    const code = await SvgToReactNative(classOnChild, 'TestIcon', true)
    expect(code).not.toContain('icon-tabler')
    expect(code).toContain('<G fill="none">')
  })
})

for (const [key, svg] of Object.entries(fixtures)) {
  describe(`transformers: ${key}`, () => {
    const name = 'TestIcon'
    it('clearSvg', () => {
      expect(ClearSvg(svg)).toMatchSnapshot('default')
      expect(ClearSvg(svg, true)).toMatchSnapshot('reactJSX')
      expect(ClearSvg(svg, false, true)).toMatchSnapshot('skipJSXTransform')
    })
    it('svgToDataURL', () => {
      expect(SvgToDataURL(svg)).toMatchSnapshot()
    })
    it('svgToSvelte', () => {
      expect(SvgToSvelte(svg)).toMatchSnapshot()
    })
    it('svgToAstro', () => {
      expect(SvgToAstro(svg)).toMatchSnapshot()
    })
    for (const snippet of [true, false]) {
      it(`components (snippet: ${snippet})`, async () => {
        expect(await SvgToJSX(svg, name, snippet)).toMatchSnapshot('jsx')
        expect(await SvgToTSX(svg, name, snippet)).toMatchSnapshot('tsx')
        expect(await SvgToTSX(svg, name, snippet, false)).toMatchSnapshot('tsx-no-react-jsx')
        expect(await SvgToQwik(svg, name, snippet)).toMatchSnapshot('qwik')
        expect(await SvgToSolid(svg, name, snippet)).toMatchSnapshot('solid')
        expect(await SvgToReactNative(svg, name, snippet)).toMatchSnapshot('react-native')
      })
    }
    it('svgToVue', async () => {
      expect(await SvgToVue(svg, name)).toMatchSnapshot('js')
      expect(await SvgToVue(svg, name, true)).toMatchSnapshot('ts')
    })
  })
}
