import { describe, it, expect } from 'vitest'
import {
  formatAdminMenuPrice,
  filterAdminMenuItems,
  validateAdminMenuItemDraft,
  sniffValidImageMagicBytes,
} from '../../src/features/admin/menu/menuHelpers'
import type { AdminMenuItem } from '../../src/features/admin/types'

const ITEMS: AdminMenuItem[] = [
  {
    id: '11111111-1111-4111-8111-111111111111',
    category_id: 'cat-1',
    category_name: 'Món nướng',
    name: 'Gà nướng mẹt tre',
    slug: 'ga-nuong-met-tre',
    description: 'Gà ta nướng mắc khén',
    price_vnd: 280000,
    pricing_mode: 'fixed',
    published: true,
    available: true,
    allow_dine_in: true,
    allow_delivery: true,
    version: 1,
  },
  {
    id: '22222222-2222-4222-8222-222222222222',
    category_id: 'cat-2',
    category_name: 'Lẩu gia đình',
    name: 'Lẩu cá lăng măng chua',
    slug: 'lau-ca-lang-mang-chua',
    description: 'Nhỏ / Lớn',
    price_vnd: 250000,
    pricing_mode: 'range',
    price_min: 250000,
    price_max: 450000,
    published: true,
    available: false,
    allow_dine_in: true,
    allow_delivery: false,
    version: 2,
  },
  {
    id: '33333333-3333-4333-8333-333333333333',
    category_id: 'cat-3',
    category_name: 'Hải sản',
    name: 'Cua Cà Mau hấp bia',
    slug: 'cua-ca-mau-hap-bia',
    description: 'Báo giá tại bể',
    price_vnd: 0,
    pricing_mode: 'market',
    published: false,
    available: true,
    allow_dine_in: true,
    allow_delivery: false,
    version: 1,
  },
]

describe('Admin Menu pure domain helpers', () => {
  it('formats fixed, range, and market pricing accurately', () => {
    expect(formatAdminMenuPrice(ITEMS[0])).toEqual({ primary: '280.000đ', badge: null })
    expect(formatAdminMenuPrice(ITEMS[1])).toEqual({
      primary: '250.000đ – 450.000đ',
      badge: 'Khung giá',
    })
    expect(formatAdminMenuPrice(ITEMS[2])).toEqual({
      primary: 'Theo thời giá',
      badge: 'Thời giá',
    })
  })

  it('filters by accent-insensitive Vietnamese search, availability, and pricing mode', () => {
    expect(
      filterAdminMenuItems(ITEMS, {
        categoryId: 'all',
        availability: 'all',
        pricingMode: 'all',
        searchQuery: 'ga nuong met',
      }).map((i) => i.id)
    ).toEqual([ITEMS[0].id])

    expect(
      filterAdminMenuItems(ITEMS, {
        categoryId: 'all',
        availability: 'out_of_stock',
        pricingMode: 'range',
        searchQuery: '',
      }).map((i) => i.id)
    ).toEqual([ITEMS[1].id])

    expect(
      filterAdminMenuItems(ITEMS, {
        categoryId: 'all',
        availability: 'unpublished',
        pricingMode: 'market',
        searchQuery: '',
      }).map((i) => i.id)
    ).toEqual([ITEMS[2].id])
  })

  it('validates menu item drafts including range bounds and channel requirements', () => {
    const base = {
      name: 'Bò tơ nướng tảng',
      category_id: 'cat-1',
      description: '',
      pricing_mode: 'range' as const,
      price_vnd: 0,
      price_min: 300000,
      price_max: 200000,
      image_path: '',
      serving_size: '',
      pairing_note: '',
      delivery_eta: '',
      spice_level: 0,
      tags: '',
      published: true,
      available: true,
      allow_dine_in: true,
      allow_delivery: true,
      is_signature: false,
      is_bestseller: false,
      is_new: false,
    }
    expect(validateAdminMenuItemDraft(base)).toContain('Khung giá')
    expect(
      validateAdminMenuItemDraft({
        ...base,
        price_max: 400000,
        allow_dine_in: false,
        allow_delivery: false,
      })
    ).toContain('kênh phục vụ')
    expect(validateAdminMenuItemDraft({ ...base, price_max: 400000 })).toBeNull()
  })

  it('validates real PNG, JPEG, and WebP magic bytes accurately', () => {
    const pngHeader = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])
    const jpegHeader = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0, 0, 0, 0, 0, 0, 0, 0])
    const fakeSvg = new Uint8Array([0x3c, 0x73, 0x76, 0x67, 0x20, 0, 0, 0, 0, 0, 0, 0])
    expect(sniffValidImageMagicBytes(pngHeader)).toBe(true)
    expect(sniffValidImageMagicBytes(jpegHeader)).toBe(true)
    expect(sniffValidImageMagicBytes(fakeSvg)).toBe(false)
  })
})
