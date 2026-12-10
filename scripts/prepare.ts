import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { getCollectionLicenseId, resolveLicenseUrl } from '../src/utils/collection-license'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const out = path.resolve(__dirname, '../public')

async function readJSON(file: string) {
  return JSON.parse(await fsp.readFile(file, 'utf-8'))
}

async function writeJSON(file: string, data: any) {
  await fsp.writeFile(file, JSON.stringify(data))
}

function ObjectPick(source: Record<string, any>, keys: string[]) {
  const obj: Record<string, any> = {}
  for (const key of keys)
    obj[key] = source[key]
  return obj
}

function humanFileSize(size: number) {
  const i = Math.floor(Math.log(size) / Math.log(1024))
  const v = (size / 1024 ** i)
  return `${v.toFixed(2)} ${['B', 'kB', 'MB', 'GB', 'TB'][i]}`
}

const NON_SQUARE_COLLECTIONS = new Set([
  'flag',
  'flagpack',
  'cif',
  'fa',
  'fontisto',
  'et',
  'ps',
])

const RE_LEADING_DIGIT = /^\d/

function isNonSquareSet(id: string, setData: any, candidates: string[]) {
  if (NON_SQUARE_COLLECTIONS.has(id))
    return true
  if (!candidates.length)
    return false
  const defaultWidth = setData.width || 16
  const defaultHeight = setData.height || 16
  let sumRatio = 0
  let maxRatio = 0
  for (const name of candidates) {
    const icon = setData.icons[name]
    const w = icon?.width || defaultWidth
    const h = icon?.height || defaultHeight
    const ratio = w / h
    sumRatio += ratio
    if (ratio > maxRatio)
      maxRatio = ratio
  }
  const avgRatio = sumRatio / candidates.length
  return avgRatio > 1.2 || maxRatio > 1.5
}

function pickSampleIcons(info: any, setData: any, visibleIcons: string[]): string[] {
  if (info.id === 'logos') {
    const curated = [
      'vue',
      'vite',
      'vitest',
      'rollupjs',
      'github-icon',
      'eslint',
      'esbuild',
      'typescript-icon',
      'netlify-icon',
    ].filter(name => setData.icons[name] && !setData.icons[name].hidden)
    if (curated.length)
      return curated
  }

  const picked: string[] = []
  const seen = new Set<string>()
  const add = (name: string) => {
    if (!seen.has(name) && setData.icons[name] && !setData.icons[name].hidden) {
      seen.add(name)
      picked.push(name)
    }
  }

  // Prefer curated samples from @iconify/json so cards show representative icons
  // and `prepacked` always includes the collection's primary sample icon.
  if (Array.isArray(info.samples)) {
    for (const name of info.samples)
      add(name)
  }

  const target = isNonSquareSet(info.id, setData, picked.length
    ? picked
    : visibleIcons.slice(0, 9))
    ? 6
    : 9

  if (picked.length > target)
    return picked.slice(0, target)

  if (picked.length < target && visibleIcons.length > 0) {
    const clean = visibleIcons.filter(name => !RE_LEADING_DIGIT.test(name))
    const pool = clean.length >= target
      ? clean
      : visibleIcons
    const needed = target - picked.length
    const step = Math.max(1, Math.floor(pool.length / (needed + 1)))
    for (let i = 0; i < pool.length && picked.length < target; i += step)
      add(pool[i])
    for (const name of visibleIcons) {
      if (picked.length >= target)
        break
      add(name)
    }
  }

  return picked
}

async function prepareJSON() {
  const dir = path.resolve(__dirname, '../node_modules/@iconify/json')
  const collectionsDir = path.resolve(__dirname, '../public/collections')

  const raw = await readJSON(path.join(dir, 'collections.json'))
  await fsp.mkdir(collectionsDir, { recursive: true })

  const collections = Object
    .entries(raw)
    .map(([id, v]) => ({
      ...(v as any),
      id,
      category: (v as any).hidden ? 'Deprecated / Unavailable' : (v as any).category,
    }))

  const collectionsMeta = []

  for (const info of collections) {
    const setData = await readJSON(path.join(dir, 'json', `${info.id}.json`))

    // Exclude hidden/removed legacy icons from browse and search metadata while keeping
    // the full setData in `{id}.json` so direct links to legacy icons still render.
    const icons = Object.keys(setData.icons).filter(name => !setData.icons[name]?.hidden)
    const categories = setData.categories
    const meta: Record<string, any> = { ...info, icons, categories }
    if (setData.prefixes && Object.keys(setData.prefixes).length)
      meta.prefixes = setData.prefixes
    if (setData.suffixes && Object.keys(setData.suffixes).length)
      meta.suffixes = setData.suffixes
    const rawFilePath = path.join(collectionsDir, `${info.id}.json`)
    const metaFilePath = path.join(collectionsDir, `${info.id}-meta.json`)

    await writeJSON(rawFilePath, setData)
    await writeJSON(metaFilePath, meta)
    collectionsMeta.push(meta)

    info.sampleIcons = pickSampleIcons(info, setData, icons)

    info.prepacked = {
      prefix: setData.prefix,
      width: setData.width,
      height: setData.height,
      icons: ObjectPick(setData.icons, info.sampleIcons),
    }
    info.size = humanFileSize(fs.statSync(rawFilePath).size)
  }

  await writeAgentFiles(collections)

  await writeJSON(path.join(out, 'collections-meta.json'), collectionsMeta)
  const infoOut = path.resolve(__dirname, '../src/data')
  await writeJSON(path.join(infoOut, 'collections-info.json'), collections)
}

const SITE = 'https://icones.js.org'

/**
 * Files for AI agents and other programs: `/llms.txt` and a small `/collections.json` index
 */
async function writeAgentFiles(collections: any[]) {
  const index = collections.map(c => ({
    id: c.id,
    name: c.name,
    total: c.total,
    category: c.category,
    author: c.author?.name,
    license: c.license?.title,
    licenseId: getCollectionLicenseId(c.license),
    licenseUrl: resolveLicenseUrl(c.license),
    palette: c.palette,
    deprecated: c.hidden || undefined,
  }))
  await writeJSON(path.join(out, 'collections.json'), index)

  const active = index.filter(c => !c.deprecated)
  const list = collections
    .filter(c => !c.hidden)
    .map(c => `- [${c.name}](${SITE}/collections/${c.id}-meta.json): \`${c.id}\`, ${c.total} icons, ${c.license?.title || 'unknown license'}`)
    .join('\n')

  const llms = `# Icônes

> Icônes is an icon explorer for ${active.length} open source icon sets (${active.reduce((sum, c) => sum + (c.total || 0), 0).toLocaleString('en-US')} icons), powered by Iconify. Every icon has an id in the form \`prefix:name\`, for example \`mdi:home\`. The prefix is the id of the icon set. Deprecated icon sets are hidden by default and excluded from collection and icon search.

## Use the website

- \`${SITE}/collection/all?s=home\`: search all icon sets for "home".
- \`${SITE}/collection/all?category=UI%2024px&variant=Line\`: filter all icon sets by collection category and variation (\`Line\`, \`Filled\`, \`Duotone\`, \`Color\`, \`Pixel\`, \`Animated\`). Separate multiple categories or variants with commas, for example \`?category=UI%2024px,Material&variant=Line,Filled\`.
- \`${SITE}/settings\`: configure appearance, edit, add, or hide icon name templates, and manage offline caching (auto-cache favorites, prefer caching full collections), download collections for offline use (\`?tab=collections\`), and filter collections by license (\`?tab=licenses\`). These preferences are saved in the current browser. Use the icon detail's "Choose name case" menu to select a visible template for copied names, or use \`get_icon\` with \`format: "id"\` to retrieve a name from the selected template.
- \`${SITE}/collection/favorited?s=home\`: search only the user's favorited icon sets.
- \`${SITE}/collection/mdi?s=arrow\`: search one icon set.
- \`${SITE}/collection/mdi?category=Navigation\`: show the icons of one or more categories of an icon set (separate multiple values with commas, for example \`?category=Navigation,Arrows\`).
- \`${SITE}/collection/mdi?icon=mdi:home\`: show one icon, with copy, download, and related/similar icons matched by shape, name, and meaning (add \`&similar=all\` or \`&similar=favorites\` to search across collections).
- \`${SITE}/collection/lucide\`: browse and draw-to-search icons (the drawing canvas is open by default; pass \`?draw=0\` to hide it, or \`?draw=<encoded>\` to share a drawing).
- \`${SITE}/collection/lucide?view=graph\`: open the experimental interactive fisheye icon relation graph (add \`&focus=lucide:home\` or \`&icon=lucide:home\` or \`&s=arrow\` to center on a specific icon or search result; with \`&s=\`, related icons are also shown with lower priority unless \`&searchOnly=1\` is set).
- \`${SITE}/bag#mdi:home,carbon:add\`: show a shared bag (a list of icons, separated by commas). The user can add the icons to their own bag.

The search (\`s\`) uses the [fzf syntax](https://github.com/junegunn/fzf#search-syntax): \`home outline\` matches both words, \`home | house\` either word, \`'home\` the exact text, \`^home\` the start of the name, \`home$\` the end, and \`!outline\` excludes a word. In \`/collection/all\`, the names start with the set id, so \`^mdi: home\` searches only in \`mdi\`. Encode the query in the URL, for example \`?s=home%20!outline\`.

In a browser with WebMCP (\`document.modelContext\`), the page registers these tools: \`list_collections\`, \`get_collection\`, \`search_icons\`, \`match_icons_by_sketch\`, \`find_similar_icons\`, \`get_icon\` (SVG, Vue, React, Svelte, CSS and more, with the license and categories), \`open_icon\`, \`get_bag\` (with a share link of the bag), \`add_to_bag\` and \`remove_from_bag\`.

Pass \`license\` to \`list_collections\` or \`search_icons\` to match one or more license IDs. Collection summaries and the static index include \`licenseId\`.

## Icon name templates

Templates combine placeholders with literal text. For the icon \`mdi:home-outline\`, the two fields are \`{collection}\` (\`mdi\`) and \`{name}\` (\`home-outline\`). Add a case modifier inside either placeholder to change how that field is written.

| Placeholder | Result |
| --- | --- |
| \`{collection}\` | \`mdi\` |
| \`{name}\` | \`home-outline\` |
| \`{name\\|camel}\` | \`homeOutline\` |
| \`{name\\|pascal}\` | \`HomeOutline\` |
| \`{collection\\|camel}{name\\|pascal}\` | \`mdiHomeOutline\` |
| \`{collection\\|pascal}{name\\|pascal}\` | \`MdiHomeOutline\` |

- Use \`{collection}:{name}\` for an Iconify ID, \`{collection}/{name}\` for a path, or \`{collection}-{name}\` for a kebab-case name.
- Write prefixes, suffixes, and brackets directly into the template. \`i-{collection}-{name}\` produces \`i-mdi-home-outline\` and \`icon-[{collection}--{name}]\` produces \`icon-[mdi--home-outline]\`.
- Use case modifiers for component names. \`<Icon{collection|pascal}{name|pascal} />\` produces \`<IconMdiHomeOutline />\` and \`{name|pascal}Icon\` produces \`HomeOutlineIcon\`.
- Use \`{{\` for a literal opening brace. Unknown fields and modifiers are copied as written.

## Static data

These JSON files do not need JavaScript:

- [${SITE}/collections.json](${SITE}/collections.json): index of all icon sets, with id, name, icon count, category and license.
- \`${SITE}/collections/{prefix}-meta.json\`: names of all icons in one set, with categories.
- \`${SITE}/collections/{prefix}.json\`: the full icon set in the [Iconify JSON format](https://iconify.design/docs/types/iconify-json.html), with the SVG bodies.

## Get the SVG of one icon

Icônes gets SVGs from the Iconify API:

- \`https://api.iconify.design/{prefix}/{name}.svg\`, for example https://api.iconify.design/mdi/home.svg
- Add \`?color=%23ff0000\` to set the color, or \`?height=24\` to set the size.

Check the license of the icon set before you use an icon. Some licenses require attribution.

## Icon sets

${list}
`
  await fsp.writeFile(path.join(out, 'llms.txt'), llms)
}

prepareJSON()
