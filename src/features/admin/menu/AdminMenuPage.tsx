import { useState, useEffect, useCallback, useMemo, useRef, type FC, type ChangeEvent, type FormEvent } from 'react'
import { useSearchParams, Link } from 'react-router-dom'
import {
  Search,
  Plus,
  CheckCircle2,
  XCircle,
  Edit2,
  Utensils,
  AlertCircle,
  X,
  Star,
  Flame,
  FolderKanban,
  Upload,
  EyeOff,
  Eye,
  RefreshCw,
  Sparkles,
  Trash2,
} from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { ApiError } from '@/shared/lib/api/types'
import { sanitizeSafeImageUrl } from '@/shared/lib/security'
import { Dialog } from '@/shared/ui/Dialog'
import { useAdmin } from '../layout/AdminContext'
import { AdminLoading } from '../components/AdminLoading'
import type { AdminMenuItem, AdminCategory } from '../types'
import {
  formatAdminMenuPrice,
  isAdminMenuItemVisible,
  filterAdminMenuItems,
  validateAdminMenuItemDraft,
  sniffValidImageMagicBytes,
  type AvailabilityFilter,
  type PricingModeFilter,
  type MenuItemFormValues,
} from './menuHelpers'

const EMPTY_FORM: MenuItemFormValues = {
  name: '',
  category_id: '',
  description: '',
  pricing_mode: 'fixed',
  price_vnd: 85000,
  price_min: 120000,
  price_max: 240000,
  image_path: '',
  serving_size: '',
  pairing_note: '',
  delivery_eta: '20-30 phút',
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

async function fetchAllAdminMenuItems(): Promise<AdminMenuItem[]> {
  const collected: AdminMenuItem[] = []
  let total = Infinity
  while (collected.length < total) {
    const res = await adminApi.get<{ items: AdminMenuItem[]; total: number }>(
      `/menu-items?limit=200&offset=${collected.length}`
    )
    collected.push(...res.data.items)
    total = res.data.total
    if (res.data.items.length === 0) break
  }
  return collected
}

export const AdminMenuPage: FC = () => {
  const { refreshKey, triggerRefresh } = useAdmin()
  const [searchParams, setSearchParams] = useSearchParams()

  const [categories, setCategories] = useState<AdminCategory[]>([])
  const [menuItems, setMenuItems] = useState<AdminMenuItem[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [loadError, setLoadError] = useState<string | null>(null)

  const [selectedCategory, setSelectedCategory] = useState<string>(
    () => searchParams.get('category') || 'all'
  )
  const [searchQuery, setSearchQuery] = useState<string>(() => searchParams.get('q') || '')
  const [availabilityFilter, setAvailabilityFilter] = useState<AvailabilityFilter>('all')
  const [pricingFilter, setPricingFilter] = useState<PricingModeFilter>('all')

  const [toast, setToast] = useState<{ text: string; tone: 'success' | 'error' } | null>(null)
  const showToast = useCallback((text: string, tone: 'success' | 'error' = 'success') => {
    setToast({ text, tone })
    setTimeout(() => {
      setToast((prev) => (prev?.text === text ? null : prev))
    }, 3800)
  }, [])

  const [togglingId, setTogglingId] = useState<string | null>(null)

  const [isDishModalOpen, setIsDishModalOpen] = useState<boolean>(
    () => searchParams.get('action') === 'create'
  )
  const [editingItem, setEditingItem] = useState<AdminMenuItem | null>(null)
  const [form, setForm] = useState<MenuItemFormValues>(EMPTY_FORM)
  const [modalError, setModalError] = useState<string | null>(null)
  const [isSavingDish, setIsSavingDish] = useState<boolean>(false)
  const [isUploadingImage, setIsUploadingImage] = useState<boolean>(false)
  const imageInput = useRef<HTMLInputElement>(null)

  const [isCatModalOpen, setIsCatModalOpen] = useState<boolean>(false)
  const [catForm, setCatForm] = useState({ name: '', sort_order: 0, active: true })
  const [editingCat, setEditingCat] = useState<AdminCategory | null>(null)
  const [isSavingCat, setIsSavingCat] = useState<boolean>(false)
  const [catError, setCatError] = useState<string | null>(null)
  const [confirmArchiveDish, setConfirmArchiveDish] = useState(false)
  const [confirmCategory, setConfirmCategory] = useState<AdminCategory | null>(null)

  const loadData = useCallback(async () => {
    try {
      setIsLoading(true)
      setLoadError(null)
      const [catsRes, allItems] = await Promise.all([
        adminApi.get<{ items: AdminCategory[] }>('/categories'),
        fetchAllAdminMenuItems(),
      ])
      const loadedCats = catsRes.data.items || []
      setCategories(loadedCats)
      setMenuItems(allItems)
      setForm((prev) =>
        prev.category_id || loadedCats.length === 0
          ? prev
          : { ...prev, category_id: loadedCats.find((c) => c.active)?.id || loadedCats[0].id }
      )
    } catch (err: unknown) {
      setLoadError(err instanceof Error ? err.message : 'Không thể tải dữ liệu thực đơn từ máy chủ')
    } finally {
      setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadData()
  }, [loadData, refreshKey])

  const clearActionParam = useCallback(() => {
    if (searchParams.has('action')) {
      const next = new URLSearchParams(searchParams)
      next.delete('action')
      setSearchParams(next, { replace: true })
    }
  }, [searchParams, setSearchParams])

  const handleOpenCreate = () => {
    const defaultCat = categories.find((c) => c.active)?.id || categories[0]?.id || ''
    setEditingItem(null)
    setModalError(null)
    setConfirmArchiveDish(false)
    setForm({ ...EMPTY_FORM, category_id: defaultCat })
    setIsDishModalOpen(true)
  }

  const handleCloseDishModal = () => {
    if (isSavingDish || isUploadingImage) return
    setIsDishModalOpen(false)
    setEditingItem(null)
    setModalError(null)
    setConfirmArchiveDish(false)
    clearActionParam()
  }

  const handleOpenEdit = (item: AdminMenuItem) => {
    setEditingItem(item)
    setModalError(null)
    setConfirmArchiveDish(false)
    setForm({
      name: item.name,
      category_id: item.category_id,
      description: item.description || '',
      pricing_mode: item.pricing_mode || 'fixed',
      price_vnd: Number(item.price_vnd) || 0,
      price_min: item.price_min != null ? Number(item.price_min) : Number(item.price_vnd) || 100000,
      price_max: item.price_max != null ? Number(item.price_max) : Math.max(Number(item.price_vnd) || 150000, 150000),
      image_path: item.image_path || '',
      serving_size: item.serving_size || '',
      pairing_note: item.pairing_note || '',
      delivery_eta: item.delivery_eta || '',
      spice_level: Number(item.spice_level) || 0,
      tags: (item.tags || []).join(', '),
      published: item.published,
      available: item.available,
      allow_dine_in: item.allow_dine_in,
      allow_delivery: item.allow_delivery,
      is_signature: Boolean(item.is_signature),
      is_bestseller: Boolean(item.is_bestseller),
      is_new: Boolean(item.is_new),
    })
    setIsDishModalOpen(true)
  }

  const handleQuickToggleField = async (
    item: AdminMenuItem,
    field: 'available' | 'published'
  ) => {
    if (togglingId) return
    setTogglingId(item.id)
    const nextVal = !item[field]
    try {
      const res = await adminApi.patch<AdminMenuItem>(`/menu-items/${item.id}`, {
        [field]: nextVal,
        expected_version: item.version,
      })
      setMenuItems((prev) =>
        prev.map((row) =>
          row.id === item.id
            ? {
                ...row,
                ...res.data,
                category_name: row.category_name,
                category_active: row.category_active,
              }
            : row
        )
      )
      if (field === 'available') {
        showToast(
          `Đã chuyển "${item.name}" sang trạng thái: ${nextVal ? 'Còn món' : 'Hết món'}`
        )
      } else {
        showToast(
          `Đã ${nextVal ? 'hiển thị lại' : 'ẩn'} món "${item.name}" trên thực đơn khách`
        )
      }
      triggerRefresh()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        showToast('Dữ liệu món vừa thay đổi ở phiên khác, đang tải lại...', 'error')
        await loadData()
      } else {
        showToast(err instanceof Error ? err.message : 'Không thể cập nhật trạng thái món', 'error')
      }
    } finally {
      setTogglingId(null)
    }
  }

  const handleImageUpload = async (e: ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file || isUploadingImage || isSavingDish) return
    setModalError(null)

    if (file.size > 5 * 1024 * 1024) {
      setModalError('Kích thước ảnh vượt quá 5MB. Vui lòng chọn ảnh nhẹ hơn.')
      return
    }
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
      setModalError('Chỉ hỗ trợ ảnh JPEG, PNG hoặc WebP.')
      return
    }
    setIsUploadingImage(true)
    try {
      const headerBytes = new Uint8Array(await file.slice(0, 16).arrayBuffer())
      if (!sniffValidImageMagicBytes(headerBytes)) {
        setModalError('Tệp tải lên không đúng định dạng ảnh chuẩn (magic bytes không khớp).')
        setIsUploadingImage(false)
        return
      }
    } catch {
      setModalError('Không thể đọc tệp ảnh.')
      setIsUploadingImage(false)
      return
    }

    try {
      const fd = new FormData()
      fd.append('file', file)
      const res = await adminApi.post<{ url: string; path: string }>('/media/upload', fd)
      setForm((prev) => ({ ...prev, image_path: res.data.url }))
      showToast('Đã tải ảnh món lên kho lưu trữ thành công!')
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Tải ảnh thất bại')
    } finally {
      setIsUploadingImage(false)
    }
  }

  const handleSaveDish = async (e: FormEvent) => {
    e.preventDefault()
    if (isSavingDish || isUploadingImage || confirmArchiveDish) return
    setModalError(null)

    const validationMessage = validateAdminMenuItemDraft(form)
    if (validationMessage) {
      setModalError(validationMessage)
      return
    }

    const tagsArray = form.tags
      .split(',')
      .map((t) => t.trim())
      .filter(Boolean)

    const payload = {
      category_id: form.category_id,
      name: form.name.trim(),
      description: form.description.trim(),
      ...(form.pricing_mode === 'unknown' ? {} : { pricing_mode: form.pricing_mode }),
      price_vnd:
        form.pricing_mode === 'range'
          ? Number(form.price_min)
          : form.pricing_mode === 'market'
            ? 0
            : Number(form.price_vnd),
      price_min: form.pricing_mode === 'range' ? Number(form.price_min) : null,
      price_max: form.pricing_mode === 'range' ? Number(form.price_max) : null,
      image_path: form.image_path.trim() || null,
      serving_size: form.serving_size.trim() || null,
      pairing_note: form.pairing_note.trim() || null,
      delivery_eta: form.delivery_eta.trim() || null,
      spice_level: Number(form.spice_level) || 0,
      tags: tagsArray,
      published: form.published,
      available: form.available,
      allow_dine_in: form.allow_dine_in,
      allow_delivery: form.allow_delivery,
      is_signature: form.is_signature,
      is_bestseller: form.is_bestseller,
      is_new: form.is_new,
    }

    setIsSavingDish(true)
    try {
      if (editingItem) {
        await adminApi.patch(`/menu-items/${editingItem.id}`, {
          ...payload,
          expected_version: editingItem.version,
        })
        showToast(`Đã cập nhật món "${payload.name}"`)
      } else {
        await adminApi.post('/menu-items', payload)
        showToast(`Đã thêm món mới "${payload.name}" vào thực đơn`)
      }
      setIsDishModalOpen(false)
      setEditingItem(null)
      clearActionParam()
      await loadData()
      triggerRefresh()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setModalError('Món ăn vừa được cập nhật ở cửa sổ khác. Hãy sao chép nội dung đang sửa, đóng và mở lại món để xem bản mới nhất.')
        await loadData()
      } else {
        setModalError(err instanceof Error ? err.message : 'Lỗi lưu thông tin món ăn')
      }
    } finally {
      setIsSavingDish(false)
    }
  }

  const handleArchiveDish = async (item: AdminMenuItem) => {
    if (isSavingDish || isUploadingImage) return
    setIsSavingDish(true)
    setModalError(null)
    try {
      await adminApi.delete(`/menu-items/${item.id}`)
      showToast(`Đã lưu trữ & ẩn món "${item.name}" khỏi thực đơn khách`)
      setIsDishModalOpen(false)
      setEditingItem(null)
      clearActionParam()
      await loadData()
      triggerRefresh()
    } catch (err: unknown) {
      setModalError(err instanceof Error ? err.message : 'Không thể lưu trữ món ăn')
    } finally {
      setIsSavingDish(false)
    }
  }

  const handleSaveCategory = async (e: FormEvent) => {
    e.preventDefault()
    if (isSavingCat || !catForm.name.trim()) return
    setIsSavingCat(true)
    setCatError(null)
    try {
      if (editingCat) {
        await adminApi.patch(`/categories/${editingCat.id}`, {
          name: catForm.name.trim(),
          sort_order: Number(catForm.sort_order) || 0,
          active: catForm.active,
          expected_version: editingCat.version,
        })
        showToast(`Đã cập nhật danh mục "${catForm.name.trim()}"`)
      } else {
        await adminApi.post('/categories', {
          name: catForm.name.trim(),
          sort_order: Number(catForm.sort_order) || 0,
          active: catForm.active,
        })
        showToast(`Đã tạo danh mục "${catForm.name.trim()}"`)
      }
      setEditingCat(null)
      setCatForm({ name: '', sort_order: categories.length + 1, active: true })
      await loadData()
      triggerRefresh()
    } catch (err: unknown) {
      setCatError(err instanceof Error ? err.message : 'Không thể lưu danh mục')
    } finally {
      setIsSavingCat(false)
    }
  }

  const handleDeleteOrArchiveCategory = async (cat: AdminCategory) => {
    if (isSavingCat) return
    setIsSavingCat(true)
    setCatError(null)
    try {
      const res = await adminApi.delete<{ message?: string }>(`/categories/${cat.id}`)
      setConfirmCategory(null)
      showToast(res.data.message || `Đã xử lý danh mục "${cat.name}"`)
      if (selectedCategory === cat.id) setSelectedCategory('all')
      if (editingCat?.id === cat.id) {
        setEditingCat(null)
        setCatForm({ name: '', sort_order: 0, active: true })
      }
      await loadData()
      triggerRefresh()
    } catch (err: unknown) {
      setCatError(err instanceof Error ? err.message : 'Không thể xóa/lưu trữ danh mục')
    } finally {
      setIsSavingCat(false)
    }
  }

  const filteredItems = useMemo(
    () =>
      filterAdminMenuItems(menuItems, {
        categoryId: selectedCategory,
        availability: availabilityFilter,
        pricingMode: pricingFilter,
        searchQuery,
      }),
    [menuItems, selectedCategory, availabilityFilter, pricingFilter, searchQuery]
  )

  const stats = useMemo(() => {
    const total = menuItems.length
    const published = menuItems.filter(isAdminMenuItemVisible).length
    const serving = menuItems.filter((i) => isAdminMenuItemVisible(i) && i.available).length
    const outOfStock = menuItems.filter((i) => !i.available).length
    const hidden = total - published
    return { total, published, serving, outOfStock, hidden }
  }, [menuItems])

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>()
    for (const item of menuItems) {
      map.set(item.category_id, (map.get(item.category_id) || 0) + 1)
    }
    return map
  }, [menuItems])

  if (isLoading && menuItems.length === 0) {
    return <AdminLoading variant="block" label="Đang tải thực đơn nhà hàng..." />
  }

  return (
    <div className="space-y-4 max-w-7xl mx-auto pb-12 font-sans tracking-[-0.01em]">
      {toast && (
        <div
          role="status"
          className={`fixed bottom-6 right-6 z-50 text-xs px-4 py-3 rounded-2xl shadow-xl flex items-center gap-2.5 border ${
            toast.tone === 'error'
              ? 'bg-rose-950 text-rose-50 border-rose-700'
              : 'bg-[#2b2e2c] text-white border-[#3e423f]'
          }`}
        >
          {toast.tone === 'error' ? (
            <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />
          ) : (
            <CheckCircle2 className="w-4 h-4 text-[#7cd56e] shrink-0" />
          )}
          <span className="font-medium">{toast.text}</span>
        </div>
      )}

      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div>
          <div className="flex flex-wrap items-center gap-2.5">
            <h1 className="text-2xl font-bold tracking-tight text-[#171a17]">
              Thực đơn &amp; Bếp
            </h1>
          </div>
          <p className="text-xs text-[#787979] mt-1">
            Chỉnh món, giá bán và tình trạng phục vụ.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={handleOpenCreate}
            className="elera-btn-primary min-h-11 gap-1.5 px-3 text-xs"
          >
            <Plus className="w-4 h-4" />
            <span>Thêm món mới</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEditingCat(null)
              setCatError(null)
              setConfirmCategory(null)
              setCatForm({ name: '', sort_order: categories.length + 1, active: true })
              setIsCatModalOpen(true)
            }}
            className="elera-btn-secondary min-h-11 gap-1.5 px-3.5 text-xs"
          >
            <FolderKanban className="w-3.5 h-3.5" />
            <span>Danh mục ({categories.length})</span>
          </button>
          <Link
            to="/admin/menu-intelligence"
            className="elera-btn-secondary min-h-11 gap-1.5 px-3 text-xs"
          >
            <Sparkles className="w-3.5 h-3.5 text-[#3e6300]" />
            <span>Hồ sơ món</span>
          </Link>
        </div>
      </div>

      {loadError && (
        <div
          role="alert"
          className="bg-rose-50 border border-rose-200 rounded-2xl p-4 flex items-center justify-between gap-3 text-xs text-rose-800"
        >
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            <span>{loadError}</span>
          </div>
          <button
            type="button"
            onClick={() => void loadData()}
            className="elera-btn-secondary h-8 px-3 text-xs gap-1"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Thử lại</span>
          </button>
        </div>
      )}

      <dl className="grid grid-cols-3 divide-x divide-[#e2e3e3] rounded-2xl border border-[#e2e3e3] bg-white py-3">
        {[
          { label: 'Tổng số món', value: stats.total },
          { label: 'Hiển thị', value: stats.published },
          { label: 'Đang bán', value: stats.serving },
        ].map(({ label, value }) => (
          <div key={label} className="min-w-0 px-3">
            <dt className="text-xs font-medium text-[#5c5e63]">{label}</dt>
            <dd className="mt-0.5 text-xl font-bold tabular-nums text-[#171a17]">{value}</dd>
          </div>
        ))}
      </dl>

      <div className="bg-white border border-[#e2e3e3] rounded-2xl p-4 shadow-2xs space-y-3.5">
        <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#787979] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              aria-label="Tìm món"
              placeholder="Tìm món hoặc danh mục…"
              className="elera-input min-h-11 w-full !pl-9 !pr-12"
            />
            {searchQuery && (
              <button
                type="button"
                aria-label="Xóa tìm kiếm món"
                onClick={() => setSearchQuery('')}
                className="absolute inset-y-0 right-0 grid w-11 place-items-center text-[#5c5e63]"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="flex min-w-0 flex-wrap gap-1.5">
              {(
                [
                  ['all', 'Tất cả'],
                  ['available', 'Đang bán'],
                  ['out_of_stock', `Hết món (${stats.outOfStock})`],
                  ['unpublished', `Đang ẩn (${stats.hidden})`],
                ] as const
              ).map(([val, label]) => (
                <button
                  key={val}
                  type="button"
                  onClick={() => setAvailabilityFilter(val)}
                  aria-pressed={availabilityFilter === val}
                  className={`elera-pill-scope min-h-11 ${availabilityFilter === val ? 'selected' : ''}`}
                >
                  {label}
                </button>
              ))}
            </div>

            <select
              aria-label="Lọc theo kiểu giá"
              value={pricingFilter}
              onChange={(e) => setPricingFilter(e.target.value as PricingModeFilter)}
              className="elera-select min-h-11 max-w-full text-xs"
            >
              <option value="all">Mọi kiểu giá</option>
              <option value="fixed">Giá cố định</option>
              <option value="range">Theo khung giá</option>
              <option value="market">Thời giá / Chưa niêm yết</option>
            </select>
          </div>
        </div>

        <div className="flex items-center gap-1.5 overflow-x-auto pb-1" role="group" aria-label="Lọc danh mục">
          <button
            type="button"
            onClick={() => setSelectedCategory('all')}
            aria-pressed={selectedCategory === 'all'}
            className={`min-h-11 shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition ${
              selectedCategory === 'all'
                ? 'bg-[#2b2e2c] text-white'
                : 'bg-[#f6f5f3] text-[#5c5e63] hover:bg-[#edece9]'
            }`}
          >
            Tất cả danh mục ({menuItems.length})
          </button>
          {categories.map((cat) => {
            const count = categoryCounts.get(cat.id) || 0
            const active = selectedCategory === cat.id
            return (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id)}
                aria-pressed={active}
                className={`min-h-11 shrink-0 px-3 py-1.5 rounded-full text-xs font-semibold whitespace-nowrap transition inline-flex items-center gap-1.5 ${
                  active
                    ? 'bg-[#2b2e2c] text-white'
                    : 'bg-[#f6f5f3] text-[#5c5e63] hover:bg-[#edece9]'
                }`}
              >
                <span>{cat.name}</span>
                {!cat.active && <span className="text-[10px] opacity-75">(Ẩn)</span>}
                <span className={`text-[10px] font-mono ${active ? 'text-white/80' : 'text-[#8a8f89]'}`}>
                  {count}
                </span>
              </button>
            )
          })}
        </div>
      </div>

      <div className="bg-white border border-[#e2e3e3] rounded-2xl shadow-sm overflow-hidden">
        <div className="px-4 py-2.5 bg-[#faf9f7] border-b border-[#e2e3e3] flex items-center justify-between text-xs text-[#5c5e63]">
          <span>
            Hiển thị <strong className="text-[#171a17] font-mono">{filteredItems.length}</strong> /{' '}
            <span className="font-mono">{menuItems.length}</span> món ăn
          </span>
          {(selectedCategory !== 'all' ||
            availabilityFilter !== 'all' ||
            pricingFilter !== 'all' ||
            searchQuery.trim() !== '') && (
            <button
              type="button"
              onClick={() => {
                setSelectedCategory('all')
                setAvailabilityFilter('all')
                setPricingFilter('all')
                setSearchQuery('')
              }}
              className="text-xs font-semibold text-[#171a17] hover:underline"
            >
              Xóa bộ lọc
            </button>
          )}
        </div>

        {filteredItems.length === 0 ? (
          <div className="py-16 text-center px-4">
            <div className="w-11 h-11 rounded-2xl bg-[#f6f5f3] border border-[#e2e3e3] flex items-center justify-center mx-auto mb-3 text-[#787979]">
              <Utensils className="w-5 h-5" />
            </div>
            <p className="text-sm font-semibold text-[#171a17]">
              Không tìm thấy món ăn nào phù hợp
            </p>
            <p className="text-xs text-[#787979] mt-1">
              Thử đổi từ khóa tìm kiếm, danh mục hoặc thêm món mới vào thực đơn.
            </p>
          </div>
        ) : (
          <ul aria-label="Danh sách món ăn" className="grid grid-cols-1 gap-3 p-3 sm:grid-cols-2">
            {filteredItems.map((item) => {
              const price = formatAdminMenuPrice(item)
              const imageUrl = sanitizeSafeImageUrl(item.image_path)
              const category = item.category_name || categories.find((entry) => entry.id === item.category_id)?.name || 'Danh mục'
              const StockIcon = item.available ? CheckCircle2 : XCircle
              const VisibilityIcon = item.published ? EyeOff : Eye
              const isBusy = togglingId !== null
              return (
                <li key={item.id} className="flex min-w-0 flex-col rounded-xl border border-[#e2e3e3] bg-white p-3">
                  <div className="flex items-start gap-3">
                    {imageUrl ? (
                      <img src={imageUrl} alt="" loading="lazy" className="h-12 w-12 shrink-0 rounded-lg object-cover ring-1 ring-black/10" />
                    ) : (
                      <div className="grid h-12 w-12 shrink-0 place-items-center rounded-lg bg-[#f6f5f3] text-[#656a65]">
                        <Utensils size={17} aria-hidden="true" />
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <p className="text-xs text-[#5c5e63] break-words">{category}</p>
                      <h2 className="text-sm font-bold text-[#171a17] break-words">{item.name}</h2>
                      <p className="mt-0.5 text-sm font-semibold tabular-nums text-[#171a17]">{price.primary}</p>
                    </div>
                  </div>
                  {(item.description || item.serving_size) && (
                    <p className="mt-2 line-clamp-2 break-words text-xs text-[#5c5e63]">
                      {[item.serving_size, item.description].filter(Boolean).join(' · ')}
                    </p>
                  )}
                  <div className="mt-2 mb-3 flex flex-wrap gap-1.5 text-[11px] font-semibold">
                    {item.allow_dine_in && <span className="rounded-md bg-[#f0f5ea] px-2 py-1 text-[#355729]">Tại bàn</span>}
                    {item.allow_delivery && <span className="rounded-md bg-blue-50 px-2 py-1 text-blue-800">Giao / Mang đi</span>}
                    {item.is_signature && <span className="inline-flex items-center gap-1 rounded-md bg-amber-50 px-2 py-1 text-amber-800"><Star size={12} aria-hidden="true" /> Đặc sản</span>}
                    {item.is_bestseller && <span className="inline-flex items-center gap-1 rounded-md bg-orange-50 px-2 py-1 text-orange-800"><Flame size={12} aria-hidden="true" /> Bán chạy</span>}
                    {!isAdminMenuItemVisible(item) && (
                      <span className="rounded-md bg-stone-200 px-2 py-1 text-stone-800">
                        {item.published ? 'Danh mục đang ẩn' : 'Đang ẩn'}
                      </span>
                    )}
                  </div>
                  <div className="mt-auto flex flex-wrap items-center gap-2 border-t border-[#e2e3e3] pt-2.5">
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickToggleField(item, 'available')}
                      aria-label={`${item.available ? 'Còn món' : 'Hết món'}: ${item.name}`}
                      aria-pressed={item.available}
                      className={`inline-flex min-h-11 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${
                        item.available ? 'border-[#c4e899] bg-[#e4f7c6] text-[#2c4700]' : 'border-rose-200 bg-rose-50 text-rose-800'
                      }`}
                    >
                      <StockIcon size={15} aria-hidden="true" />
                      {item.available ? 'Còn món' : 'Hết món'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleQuickToggleField(item, 'published')}
                      aria-label={`${item.published ? 'Ẩn' : 'Hiện'} món: ${item.name}`}
                      className="elera-btn-secondary min-h-11 gap-1.5 px-2.5 text-xs"
                    >
                      <VisibilityIcon size={15} aria-hidden="true" />
                      {item.published ? 'Ẩn món' : 'Hiện món'}
                    </button>
                    <button
                      type="button"
                      disabled={isBusy}
                      onClick={() => handleOpenEdit(item)}
                      aria-label={`Sửa món: ${item.name}`}
                      className="elera-btn-secondary ml-auto min-h-11 gap-1.5 px-2.5 text-xs"
                    >
                      <Edit2 size={14} aria-hidden="true" /> Sửa
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </div>

        <Dialog
          isOpen={isDishModalOpen}
          onClose={handleCloseDishModal}
          title={editingItem ? `Chỉnh sửa món: ${editingItem.name}` : 'Thêm món ăn mới'}
          closeOnOverlayClick={false}
          className="!max-w-2xl"
        >
          <form
            onSubmit={handleSaveDish}
            className="flex max-h-[calc(100dvh-2rem)] flex-col"
          >
            <div className="px-5 py-4 border-b border-[#e2e3e3] bg-[#faf9f7] flex items-center justify-between shrink-0">
              <div className="min-w-0">
                <h2 className="break-words text-base font-bold text-[#171a17]">
                  {editingItem ? `Chỉnh sửa món: ${editingItem.name}` : 'Thêm món ăn mới'}
                </h2>
                <p className="text-[11px] text-[#787979]">
                  {editingItem
                    ? `Phiên bản hiện tại v${editingItem.version} · Cập nhật đồng bộ thời gian thực`
                    : 'Món mới sẽ xuất hiện ngay trên POS và thực đơn sau khi lưu'}
                </p>
              </div>
              <button
                type="button"
                onClick={handleCloseDishModal}
                aria-label="Đóng hộp thoại món ăn"
                disabled={isSavingDish || isUploadingImage}
                className="elera-icon-btn !h-11 !w-11 shrink-0 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 space-y-4">
              {modalError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                  <span>{modalError}</span>
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <label className="block sm:col-span-2">
                  <span className="elera-label">Tên món ăn *</span>
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={120}
                    value={form.name}
                    onChange={(e) => setForm({ ...form, name: e.target.value })}
                    placeholder="VD: Gà nướng mẹt tre Tây Bắc"
                    className="elera-input w-full"
                  />
                </label>

                <label className="block">
                  <span className="elera-label">Danh mục *</span>
                  <select
                    required
                    value={form.category_id}
                    onChange={(e) => setForm({ ...form, category_id: e.target.value })}
                    className="elera-select w-full"
                  >
                    <option value="">-- Chọn danh mục --</option>
                    {categories.map((cat) => (
                      <option key={cat.id} value={cat.id}>
                        {cat.name} {!cat.active ? '(Đang ẩn)' : ''}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block">
                  <span className="elera-label">Phương thức tính giá *</span>
                  <select
                    value={form.pricing_mode}
                    onChange={(e) =>
                      setForm({
                        ...form,
                        pricing_mode: e.target.value as MenuItemFormValues['pricing_mode'],
                      })
                    }
                    className="elera-select w-full"
                  >
                    {editingItem?.pricing_mode === 'unknown' && <option value="unknown">Chưa niêm yết</option>}
                    <option value="fixed">Giá cố định (VNĐ)</option>
                    <option value="range">Theo khung giá (Nhỏ / Vừa / Lớn)</option>
                    <option value="market">Theo thời giá (Báo giá tại bàn)</option>
                  </select>
                </label>
              </div>

              {form.pricing_mode === 'fixed' && (
                <label className="block">
                  <span className="elera-label">Đơn giá (VNĐ) *</span>
                  <input
                    type="number"
                    required
                    min={0}
                    max={1000000000}
                    step={1}
                    value={form.price_vnd}
                    onChange={(e) => setForm({ ...form, price_vnd: Number(e.target.value) })}
                    className="elera-input w-full font-mono"
                  />
                </label>
              )}

              {form.pricing_mode === 'range' && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5 p-3.5 rounded-xl bg-[#faf9f7] border border-[#e2e3e3]">
                  <label className="block">
                    <span className="elera-label">Giá tối thiểu (VNĐ) *</span>
                    <input
                      type="number"
                      required
                      min={0}
                      step={1}
                      value={form.price_min}
                      onChange={(e) => setForm({ ...form, price_min: Number(e.target.value) })}
                      className="elera-input w-full font-mono bg-white"
                    />
                  </label>
                  <label className="block">
                    <span className="elera-label">Giá tối đa (VNĐ) *</span>
                    <input
                      type="number"
                      required
                      min={0}
                      step={1}
                      value={form.price_max}
                      onChange={(e) => setForm({ ...form, price_max: Number(e.target.value) })}
                      className="elera-input w-full font-mono bg-white"
                    />
                  </label>
                  <p className="sm:col-span-2 text-[11px] text-[#787979]">
                    Khách và thu ngân có thể chọn khẩu phần theo nấc 5.000đ / 10.000đ trong khoảng này.
                  </p>
                </div>
              )}

              {form.pricing_mode === 'market' && (
                <div className="p-3 rounded-xl bg-amber-50/70 border border-amber-200 text-xs text-amber-900">
                  Món theo thời giá sẽ hiển thị nhãn <strong>“Theo thời giá”</strong> trên thực đơn và yêu cầu nhân viên xác nhận giá trực tiếp cùng khách.
                </div>
              )}

              <label className="block">
                <span className="elera-label">Mô tả món ăn &amp; thành phần</span>
                <textarea
                  rows={2}
                  value={form.description}
                  onChange={(e) => setForm({ ...form, description: e.target.value })}
                  placeholder="Nguyên liệu chính, hương vị đặc trưng, món ăn kèm..."
                  className="elera-input w-full py-2"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <label className="block">
                  <span className="elera-label">Khẩu phần</span>
                  <input
                    type="text"
                    value={form.serving_size}
                    onChange={(e) => setForm({ ...form, serving_size: e.target.value })}
                    placeholder="VD: 2–3 người"
                    className="elera-input w-full"
                  />
                </label>
                <label className="block">
                  <span className="elera-label">Thời gian chuẩn bị</span>
                  <input
                    type="text"
                    value={form.delivery_eta}
                    onChange={(e) => setForm({ ...form, delivery_eta: e.target.value })}
                    placeholder="VD: 15–20 phút"
                    className="elera-input w-full"
                  />
                </label>
                <label className="block">
                  <span className="elera-label">Độ cay (0–3)</span>
                  <select
                    value={form.spice_level}
                    onChange={(e) => setForm({ ...form, spice_level: Number(e.target.value) })}
                    className="elera-select w-full"
                  >
                    <option value={0}>0 — Không cay</option>
                    <option value={1}>1 — Cay nhẹ</option>
                    <option value={2}>2 — Cay vừa</option>
                    <option value={3}>3 — Cay nồng</option>
                  </select>
                </label>
              </div>

              <div className="p-3.5 rounded-xl bg-[#faf9f7] border border-[#e2e3e3] space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold text-[#171a17]">Hình ảnh món ăn</span>
                  <button
                    type="button"
                    disabled={isUploadingImage || isSavingDish}
                    onClick={() => imageInput.current?.click()}
                    className="elera-btn-secondary min-h-11 gap-1.5 px-2.5 text-xs"
                  >
                    <Upload className="w-3.5 h-3.5" aria-hidden="true" />
                    {isUploadingImage ? 'Đang tải ảnh...' : 'Tải ảnh'}
                  </button>
                  <input
                    ref={imageInput}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={isUploadingImage || isSavingDish}
                    onChange={(e) => void handleImageUpload(e)}
                    className="hidden"
                  />
                </div>
                <div className="flex items-center gap-2.5">
                  {sanitizeSafeImageUrl(form.image_path) && (
                    <img
                      src={sanitizeSafeImageUrl(form.image_path)!}
                      alt="Xem trước"
                      className="w-12 h-12 rounded-xl object-cover border border-[#e2e3e3] bg-white shrink-0"
                    />
                  )}
                  <input
                    type="text"
                    value={form.image_path}
                    disabled={isUploadingImage || isSavingDish}
                    onChange={(e) => setForm({ ...form, image_path: e.target.value })}
                    placeholder="/images/menu/dishes/... hoặc liên kết HTTPS"
                    aria-label="Đường dẫn ảnh món"
                    className="elera-input min-w-0 flex-1 bg-white text-xs"
                  />
                  {form.image_path && (
                    <button
                      type="button"
                      disabled={isUploadingImage || isSavingDish}
                      onClick={() => setForm({ ...form, image_path: '' })}
                      className="elera-btn-secondary min-h-11 shrink-0 px-2.5 text-xs"
                    >
                      Xóa ảnh
                    </button>
                  )}
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-xs">
                {(
                  [
                    ['published', 'Hiển thị trên thực đơn khách'],
                    ['available', 'Còn món trong ca (Nhận gọi món)'],
                    ['allow_dine_in', 'Phục vụ ăn tại bàn'],
                    ['allow_delivery', 'Giao tận nơi & Mang đi'],
                    ['is_signature', 'Món đặc sản (Signature)'],
                    ['is_bestseller', 'Món bán chạy (Bestseller)'],
                  ] as const
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex items-center justify-between p-2.5 rounded-xl border border-[#e2e3e3] hover:bg-[#faf9f7] cursor-pointer"
                  >
                    <span className="font-medium text-[#171a17]">{label}</span>
                    <input
                      type="checkbox"
                      checked={form[key]}
                      onChange={(e) => setForm({ ...form, [key]: e.target.checked })}
                      className="w-4 h-4 rounded accent-[#2b2e2c]"
                    />
                  </label>
                ))}
              </div>
            </div>

            {confirmArchiveDish && editingItem && (
              <div className="border-t border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-900" role="status">
                <p>Ẩn “{editingItem.name}” khỏi thực đơn khách?</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  <button type="button" disabled={isSavingDish} onClick={() => setConfirmArchiveDish(false)} className="elera-btn-secondary min-h-11 px-3 text-xs">Giữ món</button>
                  <button type="button" disabled={isSavingDish} onClick={() => void handleArchiveDish(editingItem)} className="min-h-11 rounded-lg bg-rose-700 px-3 text-xs font-semibold text-white">Xác nhận lưu trữ</button>
                </div>
              </div>
            )}
            <div className="px-4 py-3 border-t border-[#e2e3e3] bg-[#faf9f7] flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div>
                {editingItem && editingItem.published && (
                  <button
                    type="button"
                    disabled={isSavingDish || isUploadingImage || confirmArchiveDish}
                    onClick={() => {
                      setModalError(null)
                      setConfirmArchiveDish(true)
                    }}
                    className="elera-btn-secondary min-h-11 px-3 text-xs text-rose-700 border-rose-200 hover:bg-rose-50 gap-1.5"
                  >
                    <EyeOff className="w-3.5 h-3.5" />
                    <span>Ẩn &amp; lưu trữ món</span>
                  </button>
                )}
              </div>
              <div className="flex items-center gap-2 ml-auto">
                <button
                  type="button"
                  disabled={isSavingDish || isUploadingImage}
                  onClick={handleCloseDishModal}
                  className="elera-btn-secondary min-h-11 px-4 text-xs"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSavingDish || isUploadingImage || confirmArchiveDish}
                  className="elera-btn-primary min-h-11 px-4 text-xs shadow-xs"
                >
                  {isSavingDish ? 'Đang lưu...' : editingItem ? 'Lưu thay đổi' : 'Tạo món ăn'}
                </button>
              </div>
            </div>
          </form>
        </Dialog>

        <Dialog
          isOpen={isCatModalOpen}
          onClose={() => { if (!isSavingCat) setIsCatModalOpen(false) }}
          title="Quản lý Danh mục Thực đơn"
          closeOnOverlayClick={false}
          className="!max-w-xl"
        >
          <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
            <div className="px-5 py-4 border-b border-[#e2e3e3] bg-[#faf9f7] flex items-center justify-between shrink-0">
              <div>
                <h2 id="cat-modal-title" className="text-base font-bold text-[#171a17]">
                  Quản lý Danh mục Thực đơn
                </h2>
                <p className="text-[11px] text-[#787979]">
                  Sắp xếp thứ tự hiển thị và bật/tắt nhóm món trên thực đơn
                </p>
              </div>
              <button
                type="button"
                disabled={isSavingCat}
                onClick={() => setIsCatModalOpen(false)}
                aria-label="Đóng quản lý danh mục"
                className="elera-icon-btn !h-11 !w-11 shrink-0 rounded-lg"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-4">
              {catError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-2"
                >
                  <AlertCircle className="w-4 h-4 shrink-0" />
                  <span>{catError}</span>
                </div>
              )}

              <form
                onSubmit={handleSaveCategory}
                className="p-3.5 rounded-xl bg-[#faf9f7] border border-[#e2e3e3] space-y-3"
              >
                <div className="text-xs font-bold text-[#171a17]">
                  {editingCat ? `Sửa danh mục: ${editingCat.name}` : 'Thêm danh mục mới'}
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    required
                    minLength={2}
                    maxLength={100}
                    value={catForm.name}
                    onChange={(e) => setCatForm({ ...catForm, name: e.target.value })}
                    placeholder="Tên danh mục..."
                    aria-label="Tên danh mục"
                    className="elera-input sm:col-span-2 bg-white"
                  />
                  <input
                    type="number"
                    value={catForm.sort_order}
                    onChange={(e) => setCatForm({ ...catForm, sort_order: Number(e.target.value) })}
                    placeholder="Thứ tự"
                    aria-label="Thứ tự hiển thị"
                    className="elera-input bg-white font-mono"
                  />
                </div>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <label className="inline-flex items-center gap-2 text-xs font-medium text-[#171a17] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={catForm.active}
                      onChange={(e) => setCatForm({ ...catForm, active: e.target.checked })}
                      className="w-4 h-4 rounded accent-[#2b2e2c]"
                    />
                    <span>Đang hoạt động (Hiển thị trên menu)</span>
                  </label>
                  <div className="flex items-center gap-2">
                    {editingCat && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditingCat(null)
                          setCatForm({ name: '', sort_order: categories.length + 1, active: true })
                        }}
                        className="elera-btn-secondary min-h-11 px-3 text-xs"
                      >
                        Hủy sửa
                      </button>
                    )}
                    <button
                      type="submit"
                      disabled={isSavingCat}
                      className="elera-btn-primary min-h-11 px-3.5 text-xs"
                    >
                      {isSavingCat ? 'Đang lưu...' : editingCat ? 'Cập nhật' : '+ Thêm nhóm'}
                    </button>
                  </div>
                </div>
              </form>

              <div className="divide-y divide-[#e2e3e3] border border-[#e2e3e3] rounded-xl overflow-hidden">
                {categories.map((cat) => {
                  const count = categoryCounts.get(cat.id) || 0
                  return (
                    <div
                      key={cat.id}
                      className="px-3.5 py-2.5 bg-white text-xs"
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div className="font-semibold text-[#171a17] flex items-center gap-2">
                          <span className="font-mono text-[10px] text-[#8a8f89]">#{cat.sort_order}</span>
                          <span className="min-w-0 break-words">{cat.name}</span>
                          {!cat.active && (
                            <span className="px-1.5 py-0.5 rounded bg-stone-200 text-stone-700 text-[10px]">
                              Đã ẩn
                            </span>
                          )}
                        </div>
                        <span className="text-[11px] text-[#787979]">{count} món liên kết</span>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          disabled={isSavingCat}
                          onClick={() => {
                            setConfirmCategory(null)
                            setCatError(null)
                            setEditingCat(cat)
                            setCatForm({
                              name: cat.name,
                              sort_order: cat.sort_order,
                              active: cat.active,
                            })
                          }}
                          aria-label={`Sửa danh mục: ${cat.name}`}
                          className="elera-btn-secondary min-h-11 px-2.5 text-xs"
                        >
                          Sửa
                        </button>
                        {(cat.active || count === 0) && <button
                          type="button"
                          disabled={isSavingCat}
                          onClick={() => setConfirmCategory(cat)}
                          aria-label={`${count > 0 ? 'Ẩn' : 'Xóa'} danh mục: ${cat.name}`}
                          className="elera-icon-btn !h-11 !w-11 rounded-lg text-rose-600 hover:bg-rose-50"
                        >
                          {count > 0 ? <EyeOff className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                        </button>}
                      </div>
                      </div>
                      {confirmCategory?.id === cat.id && (
                        <div className="mt-2 rounded-lg bg-rose-50 p-3 text-rose-900">
                          <p>{count > 0 ? `Ẩn danh mục và các món thuộc “${cat.name}” khỏi thực đơn khách?` : `Xóa danh mục trống “${cat.name}”?`}</p>
                          <div className="mt-2 flex flex-wrap gap-2">
                            <button type="button" disabled={isSavingCat} onClick={() => setConfirmCategory(null)} className="elera-btn-secondary min-h-11 px-3 text-xs">Giữ danh mục</button>
                            <button type="button" disabled={isSavingCat} onClick={() => void handleDeleteOrArchiveCategory(cat)} className="min-h-11 rounded-lg bg-rose-700 px-3 text-xs font-semibold text-white">Xác nhận {count > 0 ? 'ẩn' : 'xóa'}</button>
                          </div>
                        </div>
                      )}
                    </div>
                  )
                })}
              </div>
            </div>
          </div>
        </Dialog>
    </div>
  )
}
