import type { AliasTable } from 'gpu-icons-search/fallback'
import type { IconifyJSONLike } from 'sketch-svg-match'
import { createRequire } from 'node:module'
import { createIndex, prepareQuery } from 'sketch-svg-match'
import { describe, expect, it } from 'vitest'
import {
  createAliasIndex,
  findRelatedIconsInIndex,
  findRelatedIconsWithQuery,
  matchRelatedByName,
  parseIconName,
  stemToken,
} from '../src/utils/related-icons'

const require = createRequire(import.meta.url)
const fallbackEntry = require.resolve('gpu-icons-search/fallback')
const aliasesJson = require(fallbackEntry.replace(/fallback\.mjs$/, 'aliases.json')) as AliasTable
const realAliasIndex = createAliasIndex(aliasesJson)

describe('stemToken & parseIconName', () => {
  it('normalizes common inflections and prefixes without over-stemming', () => {
    expect(stemToken('settings')).toBe('setting')
    expect(stemToken('users')).toBe('user')
    expect(stemToken('eyes')).toBe('eye')
    expect(stemToken('cogs')).toBe('cog')
    expect(stemToken('gears')).toBe('gear')
    expect(stemToken('email')).toBe('mail')
    expect(stemToken('unlock')).toBe('lock')
    expect(stemToken('boxes')).toBe('box')
    expect(stemToken('categories')).toBe('category')
    // Keep non-plural trailing-s and non-prefix un- words intact
    expect(stemToken('plus')).toBe('plus')
    expect(stemToken('status')).toBe('status')
    expect(stemToken('virus')).toBe('virus')
    expect(stemToken('union')).toBe('union')
  })

  it('extracts core subject stems and separates style, container, and state modifiers', () => {
    expect(parseIconName('eye-off')).toEqual({
      core: ['eye'],
      coreStems: ['eye'],
      modStems: ['off'],
    })
    expect(parseIconName('mdi:account-circle-outline')).toEqual({
      core: ['account'],
      coreStems: ['account'],
      modStems: ['circle'],
    })
    expect(parseIconName('settings-2')).toEqual({
      core: ['settings'],
      coreStems: ['setting'],
      modStems: [],
    })
    expect(parseIconName('circle-plus')).toEqual({
      core: ['plus'],
      coreStems: ['plus'],
      modStems: ['circle'],
    })
    expect(parseIconName('circle-dashed')).toEqual({
      core: ['circle'],
      coreStems: ['circle'],
      modStems: ['dashed'],
    })
  })
})

describe('matchRelatedByName', () => {
  it('relates eye, eye-off, eye-on, and eye-closed without matching unrelated *-off icons', () => {
    const pool = [
      'eye',
      'eye-off',
      'eye-on',
      'eye-closed',
      'eye-outline',
      'wifi-off',
      'bell-off',
      'mic-off',
      'volume-off',
      'camera',
    ]

    const forEye = matchRelatedByName(pool, 'eye', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forEye).toEqual(expect.arrayContaining([
      'eye-off',
      'eye-on',
      'eye-closed',
      'eye-outline',
    ]))
    expect(forEye).not.toContain('eye')
    expect(forEye).not.toContain('wifi-off')
    expect(forEye).not.toContain('bell-off')

    const forEyeOff = matchRelatedByName(pool, 'eye-off', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forEyeOff).toEqual(expect.arrayContaining([
      'eye',
      'eye-on',
      'eye-closed',
      'eye-outline',
    ]))
    expect(forEyeOff).not.toContain('wifi-off')
    expect(forEyeOff).not.toContain('bell-off')
    expect(forEyeOff).not.toContain('mic-off')
  })

  it('relates semantic synonyms like settings/cog/gear and account/user/person', () => {
    const pool = [
      'settings',
      'setting',
      'settings-2',
      'cog',
      'gear',
      'sliders-horizontal',
      'account',
      'user',
      'users',
      'person',
      'profile',
      'home',
      'house',
      'trash',
      'delete',
      'calendar',
    ]

    const forSettings = matchRelatedByName(pool, 'settings', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forSettings.slice(0, 5)).toEqual(expect.arrayContaining(['setting', 'settings-2', 'cog', 'gear']))
    expect(forSettings).toContain('sliders-horizontal')
    expect(forSettings).not.toContain('calendar')

    const forSetting = matchRelatedByName(pool, 'setting', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forSetting).toEqual(expect.arrayContaining(['settings', 'cog', 'gear']))

    const forCog = matchRelatedByName(pool, 'cog', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forCog).toEqual(expect.arrayContaining(['settings', 'settings-2', 'gear']))

    const forAccount = matchRelatedByName(pool, 'account', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forAccount).toEqual(expect.arrayContaining(['user', 'users', 'person', 'profile']))
    expect(forAccount).not.toContain('calendar')

    const forUser = matchRelatedByName(pool, 'user', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forUser).toEqual(expect.arrayContaining([
      'users',
      'account',
      'person',
      'profile',
    ]))
  })

  it('does not match unrelated icons that only share a container or badge modifier', () => {
    const pool = [
      'user-plus',
      'user-minus',
      'user',
      'folder-plus',
      'file-plus',
      'bell-plus',
      'circle-user',
      'circle-alert',
      'circle-check',
    ]

    const forUserPlus = matchRelatedByName(pool, 'user-plus', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forUserPlus).toEqual(expect.arrayContaining(['user', 'user-minus', 'circle-user']))
    expect(forUserPlus).not.toContain('folder-plus')
    expect(forUserPlus).not.toContain('file-plus')
    expect(forUserPlus).not.toContain('bell-plus')

    const forCircleUser = matchRelatedByName(pool, 'circle-user', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forCircleUser).toEqual(expect.arrayContaining(['user', 'user-plus', 'user-minus']))
    expect(forCircleUser).not.toContain('circle-alert')
    expect(forCircleUser).not.toContain('circle-check')
  })

  it('avoids noisy plural alias hallucinations (eye !-> face, bell !-> handshake)', () => {
    const pool = [
      'eye',
      'eye-off',
      'view',
      'face-grinning',
      'face-angry',
      'bell',
      'bell-off',
      'alarm-clock',
      'handshake',
    ]
    const forEye = matchRelatedByName(pool, 'eye', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forEye).not.toContain('face-grinning')
    expect(forEye).not.toContain('face-angry')

    const forBell = matchRelatedByName(pool, 'bell', { aliasIndex: realAliasIndex }).map(m => m.id)
    expect(forBell).not.toContain('handshake')
  })
})

describe('combined visual + name + semantic matching on real icon sets', () => {
  it('ranks eye, settings/cog, and visual fallbacks accurately in lucide', { timeout: 15_000 }, async () => {
    const { default: lucide } = await import('@iconify/json/json/lucide.json') as unknown as { default: IconifyJSONLike }
    const idx = createIndex(lucide, { algorithm: 'hybrid' })

    const eyeMatches = findRelatedIconsInIndex(idx, 'eye', {
      limit: 20,
      aliasIndex: realAliasIndex,
    }).map(m => m.id)
    expect(eyeMatches).not.toContain('eye')
    expect(eyeMatches.length).toBe(20)
    // Direct name & synonym matches rank at the top instead of unrelated shapes like torus/virus
    expect(eyeMatches.slice(0, 5)).toEqual(expect.arrayContaining([
      'eye-dashed',
      'eye-off',
      'eye-closed',
      'view',
    ]))

    const settingsMatches = findRelatedIconsInIndex(idx, 'settings', {
      limit: 20,
      aliasIndex: realAliasIndex,
    }).map(m => m.id)
    expect(settingsMatches.slice(0, 3)).toEqual(expect.arrayContaining(['settings-2', 'cog']))

    const cogMatches = findRelatedIconsInIndex(idx, 'cog', {
      limit: 20,
      aliasIndex: realAliasIndex,
    }).map(m => m.id)
    expect(cogMatches.slice(0, 3)).toEqual(expect.arrayContaining(['settings', 'settings-2']))
  })

  it('relates account and user across carbon and cross-collection queries', { timeout: 15_000 }, async () => {
    const { default: carbon } = await import('@iconify/json/json/carbon.json') as unknown as { default: IconifyJSONLike }
    const { default: lucide } = await import('@iconify/json/json/lucide.json') as unknown as { default: IconifyJSONLike }

    const carbonIdx = createIndex(carbon, { algorithm: 'hybrid' })
    const carbonAccount = findRelatedIconsInIndex(carbonIdx, 'account', {
      limit: 12,
      aliasIndex: realAliasIndex,
    }).map(m => m.id)
    expect(carbonAccount.slice(0, 5)).toEqual(expect.arrayContaining(['user', 'user-filled', 'person']))

    // Cross-collection: carbon:account against lucide should surface lucide:user / lucide:person
    const lucidePrefixed = createIndex(lucide, { algorithm: 'hybrid', includePrefix: true })
    const accountIcon = carbon.icons.account
    const query = prepareQuery({
      body: accountIcon.body,
      width: accountIcon.width ?? carbon.width ?? 32,
      height: accountIcon.height ?? carbon.height ?? 32,
    }, { algorithm: 'hybrid' })!
    const crossMatches = findRelatedIconsWithQuery(lucidePrefixed, 'carbon:account', query, {
      limit: 12,
      aliasIndex: realAliasIndex,
    }).map(m => m.id)
    expect(crossMatches.some(id => id === 'lucide:user' || id === 'lucide:users' || id === 'lucide:person')).toBe(true)
  })

  it('respects filterIds and excludeIds', async () => {
    const { default: lucide } = await import('@iconify/json/json/lucide.json') as unknown as { default: IconifyJSONLike }
    const idx = createIndex(lucide, { algorithm: 'hybrid' })

    const allowed = new Set([
      'eye',
      'eye-off',
      'eye-closed',
      'view',
      'camera',
    ])
    const filtered = findRelatedIconsInIndex(idx, 'eye', {
      limit: 10,
      filterIds: allowed,
      excludeIds: new Set(['view']),
      aliasIndex: realAliasIndex,
    }).map(m => m.id)

    expect(filtered).toContain('eye-off')
    expect(filtered).toContain('eye-closed')
    expect(filtered).not.toContain('eye')
    expect(filtered).not.toContain('view')
    for (const id of filtered)
      expect(allowed.has(id)).toBe(true)
  })
})
