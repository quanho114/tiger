import { normalizeVietnamese } from '@/shared/lib/normalizeVietnamese'
import type { AdminMenuItem } from '../types'

export type AvailabilityFilter = 'all' | 'available' | 'out_of_stock' | 'unpublished'
export type PricingModeFilter = 'all' | 'fixed' | 'range' | 'market'

export interface MenuItemFormValues {
  name: string
  category_id: string
  description: string
  pricing_mode: 'fixed' | 'range' | 'market' | 'unknown'
  price_vnd: number
  price_min: number
  price_max: number
  image_path: string
  serving_size: string
  pairing_note: string
  delivery_eta: string
  spice_level: number
  tags: string
  published: boolean
  available: boolean
  allow_dine_in: boolean
  allow_delivery: boolean
  is_signature: boolean
  is_bestseller: boolean
  is_new: boolean
}

export function formatAdminMenuPrice(item: Pick<AdminMenuItem, 'pricing_mode' | 'price_vnd' | 'price_min' | 'price_max'>): {
  primary: string
  badge: string | null
} {
  const mode = item.pricing_mode || 'fixed'
  if (mode === 'market') {
    return { primary: 'Theo thời giá', badge: 'Thời giá' }
  }
  if (mode === 'unknown') {
    return { primary: 'Chưa niêm yết', badge: 'Cần cập nhật' }
  }
  if (mode === 'range') {
    const min = item.price_min ?? item.price_vnd
    const max = item.price_max ?? item.price_vnd
    return {
      primary: `${Number(min).toLocaleString('vi-VN')}đ – ${Number(max).toLocaleString('vi-VN')}đ`,
      badge: 'Khung giá',
    }
  }
  return {
    primary: `${Number(item.price_vnd).toLocaleString('vi-VN')}đ`,
    badge: null,
  }
}

export function isAdminMenuItemVisible(item: AdminMenuItem): boolean {
  return item.published && item.category_active !== false
}

export function filterAdminMenuItems(
  items: AdminMenuItem[],
  options: {
    categoryId: string
    availability: AvailabilityFilter
    pricingMode: PricingModeFilter
    searchQuery: string
  }
): AdminMenuItem[] {
  const normQ = normalizeVietnamese(options.searchQuery.trim())
  return items.filter((item) => {
    if (options.categoryId !== 'all' && item.category_id !== options.categoryId) {
      return false
    }
    if (options.availability === 'available' && (!item.available || !isAdminMenuItemVisible(item))) {
      return false
    }
    if (options.availability === 'out_of_stock' && item.available) {
      return false
    }
    if (options.availability === 'unpublished' && isAdminMenuItemVisible(item)) {
      return false
    }
    const mode = item.pricing_mode || 'fixed'
    if (options.pricingMode !== 'all') {
      if (options.pricingMode === 'market') {
        if (mode !== 'market' && mode !== 'unknown') return false
      } else if (mode !== options.pricingMode) {
        return false
      }
    }
    if (normQ) {
      const hay = normalizeVietnamese(
        `${item.name} ${item.slug} ${item.category_name || ''} ${item.description || ''} ${(item.tags || []).join(' ')}`
      )
      if (!hay.includes(normQ)) return false
    }
    return true
  })
}

export function validateAdminMenuItemDraft(form: MenuItemFormValues): string | null {
  const trimmedName = form.name.trim()
  if (trimmedName.length < 2 || trimmedName.length > 120) {
    return 'Tên món phải từ 2 đến 120 ký tự.'
  }
  if (!form.category_id) {
    return 'Vui lòng chọn danh mục cho món ăn.'
  }
  if (!form.allow_dine_in && !form.allow_delivery) {
    return 'Món ăn phải bật ít nhất một kênh phục vụ (Tại bàn hoặc Giao hàng/Mang đi).'
  }
  if (form.pricing_mode === 'fixed') {
    if (!Number.isSafeInteger(form.price_vnd) || form.price_vnd < 0 || form.price_vnd > 1_000_000_000) {
      return 'Đơn giá cố định phải là số nguyên từ 0đ đến 1.000.000.000đ.'
    }
  } else if (form.pricing_mode === 'range') {
    if (
      !Number.isSafeInteger(form.price_min) ||
      !Number.isSafeInteger(form.price_max) ||
      form.price_min < 0 ||
      form.price_max < form.price_min ||
      form.price_max > 1_000_000_000
    ) {
      return 'Khung giá cần giá tối thiểu và tối đa hợp lệ (Giá tối đa ≥ Giá tối thiểu).'
    }
  }
  return null
}

export function sniffValidImageMagicBytes(bytes: Uint8Array): boolean {
  if (bytes.length < 12) return false
  // JPEG: FF D8 FF
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return true
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    bytes[0] === 0x89 &&
    bytes[1] === 0x50 &&
    bytes[2] === 0x4e &&
    bytes[3] === 0x47 &&
    bytes[4] === 0x0d &&
    bytes[5] === 0x0a &&
    bytes[6] === 0x1a &&
    bytes[7] === 0x0a
  ) {
    return true
  }
  // WebP: RIFF .... WEBP
  if (
    bytes[0] === 0x52 &&
    bytes[1] === 0x49 &&
    bytes[2] === 0x46 &&
    bytes[3] === 0x46 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return true
  }
  return false
}
