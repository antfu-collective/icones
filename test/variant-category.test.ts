import { describe, expect, it } from 'vitest'
import { getVariantCategories } from '../src/data/variant-category'

describe('getVariantCategories', () => {
  it('splits heroicons by size and style', () => {
    expect(getVariantCategories({
      id: 'heroicons',
      icons: [
        'home',
        'home-solid',
        'home-20-solid',
        'home-16-solid',
      ],
    })).toEqual({
      'Regular': ['home'],
      'Solid': ['home-solid'],
      '20 Solid': ['home-20-solid'],
      '16 Solid': ['home-16-solid'],
    })
  })

  it('keeps outline sharp apart from sharp in material symbols', () => {
    expect(getVariantCategories({
      id: 'material-symbols',
      icons: ['home-sharp', 'home-outline-sharp'],
    })).toEqual({
      'Sharp': ['home-sharp'],
      'Outline Sharp': ['home-outline-sharp'],
    })
  })

  it('returns nothing for sets without rules', () => {
    expect(getVariantCategories({
      id: 'lucide',
      icons: ['home'],
    })).toBeUndefined()
  })

  it('derives variants automatically from Iconify prefixes and suffixes with longest-match precedence', () => {
    expect(getVariantCategories({
      id: 'coolicons',
      suffixes: {
        '': 'Line Regular',
        'round': 'Line Round',
        'bulk': 'Bulk Regular',
        'bulk-round': 'Bulk Round',
      },
      icons: [
        'home',
        'home-round',
        'home-bulk',
        'home-bulk-round',
      ],
    })).toEqual({
      'Line Regular': ['home'],
      'Line Round': ['home-round'],
      'Bulk Regular': ['home-bulk'],
      'Bulk Round': ['home-bulk-round'],
    })

    expect(getVariantCategories({
      id: 'custom-prefixed',
      prefixes: {
        '': 'Default',
        'outline': 'Outline',
        'outline-sharp': 'Outline Sharp',
      },
      icons: ['home', 'outline-home', 'outline-sharp-home'],
    })).toEqual({
      'Default': ['home'],
      'Outline': ['outline-home'],
      'Outline Sharp': ['outline-sharp-home'],
    })
  })

  it('omits variants when fewer than two buckets are non-empty', () => {
    expect(getVariantCategories({
      id: 'streamline-freehand',
      suffixes: { '': 'Line' },
      icons: ['home', 'star'],
    })).toBeUndefined()

    expect(getVariantCategories({
      id: 'maki',
      icons: ['airport', 'harbor'],
    })).toBeUndefined()
  })

  it('distinguishes solar line-duotone and bold-duotone and fluent light weights', () => {
    expect(getVariantCategories({
      id: 'solar',
      icons: [
        'heart-linear',
        'heart-bold',
        'heart-line-duotone',
        'heart-bold-duotone',
      ],
    })).toEqual({
      'Linear': ['heart-linear'],
      'Bold': ['heart-bold'],
      'Line Duotone': ['heart-line-duotone'],
      'Bold Duotone': ['heart-bold-duotone'],
    })

    expect(getVariantCategories({
      id: 'fluent',
      icons: ['home-24-regular', 'home-24-filled', 'home-24-light'],
    })).toEqual({
      'Regular 24': ['home-24-regular'],
      'Filled 24': ['home-24-filled'],
      'Light 24': ['home-24-light'],
    })
  })
})
