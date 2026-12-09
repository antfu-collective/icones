import type { SketchAlgorithm } from '../src/sketch-match'
import fs from 'node:fs'
import fsp from 'node:fs/promises'
import path from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'
import { buildIndexFromIconifyJSON, mergeIndexes, serializeIndex } from '../src/sketch-match'

const __dirname = path.dirname(fileURLToPath(import.meta.url))

const DEFAULT_COLLECTIONS = [
  'radix-icons',
  'octicon',
  'heroicons',
  'lucide',
  'fa6-regular',
  'uil',
  'bx',
  'ion',
  'fa6-solid',
  'carbon',
  'mingcute',
  'bi',
  'ri',
  'tabler',
  'mdi',
  'ph',
  'solar',
  'ic',
  'material-symbols',
]

async function main() {
  const args = process.argv.slice(2)
  const algoArg = args.find(a => a.startsWith('--algorithm='))?.split('=')[1] as SketchAlgorithm | undefined
  const algorithm: SketchAlgorithm = algoArg ?? 'hybrid'
  const outArg = args.find(a => a.startsWith('--out='))?.split('=')[1]
  const outPath = path.resolve(process.cwd(), outArg ?? 'public/sketch-index.bin')
  const collectionsArg = args.find(a => a.startsWith('--collections='))?.split('=')[1]
  const includeAll = args.includes('--all')
  const iconifyDir = path.resolve(__dirname, '../node_modules/@iconify/json')
  const jsonDir = path.join(iconifyDir, 'json')
  const collectionsMeta = JSON.parse(await fsp.readFile(path.join(iconifyDir, 'collections.json'), 'utf-8')) as Record<string, { hidden?: boolean }>

  const targetCollections = collectionsArg
    ? collectionsArg.split(',').map(s => s.trim()).filter(Boolean)
    : includeAll
      ? Object.keys(collectionsMeta).filter(id => !collectionsMeta[id]?.hidden)
      : DEFAULT_COLLECTIONS

  const t0 = performance.now()
  const indexes = []
  let totalIcons = 0

  for (const id of targetCollections) {
    if (collectionsMeta[id]?.hidden)
      continue
    const file = path.join(jsonDir, `${id}.json`)
    if (!fs.existsSync(file))
      continue
    const data = JSON.parse(await fsp.readFile(file, 'utf-8'))
    const idx = buildIndexFromIconifyJSON(data, {
      algorithm,
      includePrefix: true,
    })
    indexes.push(idx)
    totalIcons += idx.ids.length
  }

  const merged = mergeIndexes(indexes)
  const buffer = serializeIndex(merged)
  await fsp.mkdir(path.dirname(outPath), { recursive: true })
  await fsp.writeFile(outPath, new Uint8Array(buffer))

  const elapsed = ((performance.now() - t0) / 1000).toFixed(2)
  const sizeMB = (buffer.byteLength / (1024 * 1024)).toFixed(2)
  console.log(`Built ${path.relative(process.cwd(), outPath)}: ${totalIcons} icons across ${indexes.length} sets (${algorithm}, ${sizeMB} MB) in ${elapsed}s`)
}

main()
