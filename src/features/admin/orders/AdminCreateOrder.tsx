import { useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import {
  Armchair,
  Minus,
  Package,
  Plus,
  Search,
  ShoppingBag,
  Trash2,
  Truck,
  X,
  AlertCircle,
} from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { ApiError } from '@/shared/lib/api/types'
import { normalizeVietnamese } from '@/shared/lib/normalizeVietnamese'
import { useAuth } from '../../auth'
import type {
  AdminMenuItem,
  AdminTableItem,
  AdminDeliveryZone,
  AdminRestaurantSettings,
  OrderType,
} from '../types'

type OrderBody = {
  order_type: OrderType
  table_id?: string
  delivery_zone_id?: string
  customer_name?: string
  customer_phone?: string
  address?: string
  pickup_time?: string
  note: string
  items: { menu_item_id: string; quantity: number; unit_price_vnd: number }[]
}

type Pending = { key: string; body: OrderBody }

function buildPortionSteps(min: number, max: number): number[] {
  if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min < 0 || max < min) return []
  const step = min % 10000 === 0 && max % 10000 === 0 ? 10000 : 5000
  const steps: number[] = []
  for (let p = min; p <= max; p += step) steps.push(p)
  if (steps.at(-1) !== max) steps.push(max)
  return steps
}

function isOrderableItem(item: AdminMenuItem): boolean {
  const mode = item.pricing_mode || 'fixed'
  if (mode === 'fixed') return item.price_vnd >= 0
  if (mode === 'range') {
    const min = item.price_min ?? item.price_vnd
    const max = item.price_max ?? item.price_vnd
    return Number.isSafeInteger(min) && Number.isSafeInteger(max) && min >= 0 && max >= min
  }
  return false
}

function defaultUnitPrice(item: AdminMenuItem): number {
  if (item.pricing_mode === 'range' && item.price_min != null) {
    return Number(item.price_min)
  }
  return Number(item.price_vnd)
}

export function AdminCreateOrder({
  initialType,
  onClose,
  onCreated,
}: {
  initialType: OrderType
  onClose: () => void
  onCreated: (id: string) => void
}) {
  const { user } = useAuth()
  const storageKey = `tiger-admin-pending-order:${user?.id}`
  const [type, setType] = useState<OrderType>(initialType)
  const [menu, setMenu] = useState<AdminMenuItem[]>([])
  const [tables, setTables] = useState<AdminTableItem[]>([])
  const [zones, setZones] = useState<AdminDeliveryZone[]>([])
  const [minDeliveryVnd, setMinDeliveryVnd] = useState<number>(0)

  const [quantities, setQuantities] = useState<Record<string, number>>({})
  const [unitPrices, setUnitPrices] = useState<Record<string, number>>({})
  const [searchQuery, setSearchQuery] = useState('')
  const [selectedCategory, setSelectedCategory] = useState<string>('all')
  const [openingTableId, setOpeningTableId] = useState<string | null>(null)

  const [form, setForm] = useState({
    table: '',
    zone: '',
    name: '',
    phone: '',
    address: '',
    pickupTime: '',
    note: '',
  })
  const [busy, setBusy] = useState(false)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)
  const [pending, setPending] = useState<Pending | null>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(storageKey) || 'null') as Pending | null
    } catch {
      return null
    }
  })
  const submitting = useRef(false)

  const reloadTables = async () => {
    const res = await adminApi.get<{ items: AdminTableItem[] }>('/tables')
    setTables(res.data.items)
    return res.data.items
  }

  useEffect(() => {
    let active = true
    void Promise.all([
      (async () => {
        const items: AdminMenuItem[] = []
        let total = Infinity
        while (active && items.length < total) {
          const res = await adminApi.get<{ items: AdminMenuItem[]; total: number }>(
            `/menu-items?published=true&available=true&limit=200&offset=${items.length}`
          )
          items.push(...res.data.items)
          total = res.data.total
          if (!res.data.items.length) break
        }
        return { data: { items } }
      })(),
      adminApi.get<{ items: AdminTableItem[] }>('/tables'),
      adminApi.get<{ items: AdminDeliveryZone[] }>('/delivery-zones'),
      adminApi.get<AdminRestaurantSettings>('/settings').catch(() => null),
    ])
      .then(([m, t, z, s]) => {
        if (active) {
          setMenu(m.data.items)
          setTables(t.data.items)
          setZones(z.data.items)
          if (s?.data?.min_delivery_order_vnd != null) {
            setMinDeliveryVnd(Number(s.data.min_delivery_order_vnd))
          }
          const openTables = t.data.items.filter((tbl) => tbl.active && tbl.current_visit_id)
          if (openTables.length === 1) {
            setForm((prev) => (prev.table ? prev : { ...prev, table: openTables[0].id }))
          }
        }
      })
      .catch((err) => {
        if (active) setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu tạo đơn')
      })
      .finally(() => {
        if (active) setLoading(false)
      })
    return () => {
      active = false
    }
  }, [])

  const handleQuickOpenTable = async (table: AdminTableItem) => {
    if (openingTableId || busy) return
    setOpeningTableId(table.id)
    setError(null)
    try {
      await adminApi.post(`/tables/${table.id}/visits`, { expected_table_version: table.version })
      await reloadTables()
      setForm((prev) => ({ ...prev, table: table.id }))
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Không thể mở phiên bàn')
    } finally {
      setOpeningTableId(null)
    }
  }

  const channelMenu = useMemo(
    () => menu.filter((i) => (type === 'dine_in' ? i.allow_dine_in : i.allow_delivery)),
    [menu, type]
  )

  const categories = useMemo(() => {
    const seen = new Map<string, string>()
    for (const item of channelMenu) {
      if (item.category_id && !seen.has(item.category_id)) {
        seen.set(item.category_id, item.category_name || 'Danh mục khác')
      }
    }
    return Array.from(seen.entries()).map(([id, name]) => ({ id, name }))
  }, [channelMenu])

  const visibleMenu = useMemo(() => {
    const normQ = normalizeVietnamese(searchQuery.trim())
    return channelMenu.filter((item) => {
      if (selectedCategory !== 'all' && item.category_id !== selectedCategory) return false
      if (normQ) {
        const hay = normalizeVietnamese(`${item.name} ${item.category_name || ''}`)
        if (!hay.includes(normQ)) return false
      }
      return true
    })
  }, [channelMenu, selectedCategory, searchQuery])

  const selectedLines = useMemo(() => {
    return channelMenu
      .filter((i) => (quantities[i.id] || 0) > 0 && isOrderableItem(i))
      .map((i) => {
        const qty = quantities[i.id]
        const unitPrice = unitPrices[i.id] ?? defaultUnitPrice(i)
        return {
          item: i,
          quantity: qty,
          unitPrice,
          lineTotal: qty * unitPrice,
        }
      })
  }, [channelMenu, quantities, unitPrices])

  const subtotalVnd = useMemo(
    () => selectedLines.reduce((sum, l) => sum + l.lineTotal, 0),
    [selectedLines]
  )

  const activeZone = useMemo(
    () => zones.find((z) => z.id === form.zone && z.active) || null,
    [zones, form.zone]
  )

  const shippingFeeVnd = useMemo(() => {
    if (type !== 'delivery' || !activeZone) return 0
    if (
      activeZone.free_threshold_vnd != null &&
      subtotalVnd >= Number(activeZone.free_threshold_vnd)
    ) {
      return 0
    }
    return Number(activeZone.fee_vnd)
  }, [type, activeZone, subtotalVnd])

  const totalVnd = subtotalVnd + shippingFeeVnd

  const setQty = (item: AdminMenuItem, nextQty: number) => {
    const clamped = Math.max(0, Math.min(99, Number.isFinite(nextQty) ? Math.trunc(nextQty) : 0))
    setQuantities((prev) => ({ ...prev, [item.id]: clamped }))
    if (clamped > 0 && unitPrices[item.id] === undefined) {
      setUnitPrices((prev) => prev[item.id] === undefined ? { ...prev, [item.id]: defaultUnitPrice(item) } : prev)
    }
  }

  const changeChannel = (channel: OrderType) => {
    if (channel === type) return
    setType(channel)
    setSelectedCategory('all')
    setQuantities({})
  }

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    if (submitting.current) return
    submitting.current = true
    setBusy(true)
    setError(null)
    let attempt = pending
    try {
      if (!attempt) {
        const items = selectedLines.map((l) => ({
          menu_item_id: l.item.id,
          quantity: l.quantity,
          unit_price_vnd: l.unitPrice,
        }))
        if (!items.length) throw new Error('Chọn ít nhất một món.')
        if (type === 'delivery' && minDeliveryVnd > 0 && subtotalVnd < minDeliveryVnd) {
          throw new Error(
            `Đơn giao hàng tối thiểu ${minDeliveryVnd.toLocaleString('vi-VN')}đ (hiện tại ${subtotalVnd.toLocaleString('vi-VN')}đ).`
          )
        }
        const cleanPhone = form.phone.replace(/\s+/g, '')
        const body: OrderBody = {
          order_type: type,
          note: form.note.trim(),
          items,
          ...(type === 'dine_in'
            ? { table_id: form.table }
            : type === 'delivery'
              ? {
                  delivery_zone_id: form.zone,
                  customer_name: form.name.trim(),
                  customer_phone: cleanPhone,
                  address: form.address.trim(),
                }
              : {
                  customer_name: form.name.trim(),
                  customer_phone: cleanPhone,
                  ...(form.pickupTime ? { pickup_time: form.pickupTime } : {}),
                }),
        }
        attempt = { key: crypto.randomUUID(), body }
        sessionStorage.setItem(storageKey, JSON.stringify(attempt))
        setPending(attempt)
      }
      const res = await adminApi.post<{ receipt: { id: string } }>('/orders', attempt.body, {
        idempotencyKey: attempt.key,
      })
      sessionStorage.removeItem(storageKey)
      setPending(null)
      onCreated(res.data.receipt.id)
    } catch (err) {
      if (
        err instanceof ApiError &&
        err.status >= 400 &&
        err.status < 500 &&
        ![408, 429].includes(err.status) &&
        err.code !== 'IDEMPOTENCY_CONFLICT'
      ) {
        sessionStorage.removeItem(storageKey)
        setPending(null)
      }
      setError(err instanceof Error ? err.message : 'Không thể tạo đơn. Thử lại để kiểm tra kết quả.')
    } finally {
      submitting.current = false
      setBusy(false)
    }
  }

  const openTables = tables.filter((t) => t.active && t.current_visit_id)
  const idleTables = tables.filter((t) => t.active && !t.current_visit_id)

  return (
    <div
      className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-5"
      role="dialog"
      aria-modal="true"
      aria-labelledby="create-order-title"
    >
      <form
        onSubmit={submit}
        className="bg-white border border-(--stroke) rounded-t-2xl sm:rounded-2xl w-full max-w-5xl max-h-[96dvh] sm:max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden elera-animate-modal"
      >
        <div className="px-5 py-4 border-b border-(--stroke) flex items-center justify-between bg-(--sunken) shrink-0">
          <div className="flex items-center gap-2.5">
            
            <div>
              <h2 id="create-order-title" className="text-base font-semibold text-(--ink)">
                Tạo đơn hàng
              </h2>
            </div>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Đóng"
            className="elera-btn-secondary"
          >
            <X className="w-3.5 h-3.5" />
            <span>Đóng</span>
          </button>
        </div>

        {/* Alert Banners */}
        {(error || pending) && (
          <div className="px-5 pt-3 space-y-2 shrink-0">
            {error && (
              <div
                role="alert"
                className="p-3 rounded-xl bg-rose-50 text-[13px] text-rose-700 flex items-center gap-2"
              >
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{error}</span>
              </div>
            )}
            {pending && (
              <div className="p-3 rounded-xl bg-amber-50 text-[13px] text-amber-800 flex flex-wrap items-center justify-between gap-2">
                <span>
                  Chưa xác nhận được kết quả tạo đơn. Kiểm tra lại để tránh gửi trùng.
                </span>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => {
                    sessionStorage.removeItem(storageKey)
                    setPending(null)
                  }}
                  className="min-h-11 text-[13px] font-semibold underline disabled:opacity-50"
                >
                  Bỏ lưu yêu cầu
                </button>
              </div>
            )}
          </div>
        )}

        {!pending && (
        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain md:overflow-hidden">
        <fieldset
          disabled={busy || loading}
          className="min-w-0 grid grid-cols-1 md:grid-cols-2 divide-y md:divide-y-0 md:divide-x divide-(--stroke)"
        >
          <div className="flex flex-col min-w-0 md:min-h-0 md:h-[68dvh]">
            <div className="p-4 border-b border-(--stroke) space-y-3 bg-white shrink-0">
              <div className="relative">
                <Search className="w-4 h-4 text-(--muted) absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  aria-label="Tìm món"
                  value={searchQuery}
                  onChange={(e) => setSearchQuery(e.target.value)}
                  placeholder="Tìm nhanh tên món (gõ không dấu cũng khớp)..."
                  className="elera-input w-full !pl-10 !pr-11"
                />
                {searchQuery && (
                  <button
                    type="button"
                    aria-label="Xóa tìm món"
                    onClick={() => setSearchQuery('')}
                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-(--muted) hover:text-(--ink)"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>

              <div className="flex items-center gap-1.5 overflow-x-auto pb-1">
                <button
                  type="button"
                  onClick={() => setSelectedCategory('all')}
                  className={`elera-filter-chip shrink-0 ${selectedCategory === 'all' ? 'selected' : ''}`}
                >
                  Tất cả ({channelMenu.length})
                </button>
                {categories.map((cat) => (
                  <button
                    key={cat.id}
                    type="button"
                    onClick={() => setSelectedCategory(cat.id)}
                    aria-pressed={selectedCategory === cat.id}
                    className={`elera-filter-chip shrink-0 ${selectedCategory === cat.id ? 'selected' : ''}`}
                  >
                    {cat.name}
                  </button>
                ))}
              </div>
            </div>

            <div className="flex-1 md:overflow-y-auto p-4 space-y-2 bg-(--sunken)/60">
              {loading ? (
                <p className="py-12 text-center text-[13px] text-(--muted)">Đang tải thực đơn...</p>
              ) : visibleMenu.length === 0 ? (
                <p className="py-12 text-center text-[13px] text-(--muted)">
                  Không tìm thấy món phù hợp với bộ lọc hiện tại.
                </p>
              ) : (
                visibleMenu.map((item) => {
                  const orderable = isOrderableItem(item)
                  const qty = quantities[item.id] || 0
                  const isRange =
                    item.pricing_mode === 'range' &&
                    item.price_min != null &&
                    item.price_max != null
                  const rangeSteps = isRange
                    ? buildPortionSteps(Number(item.price_min), Number(item.price_max))
                    : []
                  const chosenPrice = unitPrices[item.id] ?? defaultUnitPrice(item)

                  return (
                    <div
                      key={item.id}
                      className={`p-3 rounded-xl border transition bg-white ${
                        qty > 0
                          ? 'border-(--accent) bg-(--success-soft)/15'
                          : orderable
                            ? 'border-(--stroke) hover:border-(--stroke-strong)'
                            : 'border-(--stroke) opacity-60 bg-(--sunken)'
                      }`}
                    >
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span className="text-sm font-semibold text-(--ink) wrap-anywhere">
                              {item.name}
                            </span>
                            {item.category_name && (
                              <span className="text-[13px] px-1.5 py-0.5 rounded bg-(--sunken) text-(--muted)">
                                {item.category_name}
                              </span>
                            )}
                          </div>
                          <div className="mt-0.5 text-[13px] tabular-nums font-semibold text-(--ink)">
                            {!orderable ? (
                              <span className="text-amber-700 font-sans font-medium text-[13px]">
                                Thời giá (cập nhật giá cố định trong Thực đơn để gọi)
                              </span>
                            ) : isRange ? (
                              <span>
                                {Number(item.price_min).toLocaleString('vi-VN')}đ –{' '}
                                {Number(item.price_max).toLocaleString('vi-VN')}đ
                              </span>
                            ) : (
                              <span>{item.price_vnd.toLocaleString('vi-VN')}đ</span>
                            )}
                          </div>
                        </div>

                        {orderable && (
                          <div className="flex items-center gap-1.5 shrink-0">
                            <button
                              type="button"
                              onClick={() => setQty(item, qty - 1)}
                              disabled={qty === 0}
                              className="elera-icon-btn w-7 h-7 rounded-lg disabled:opacity-30"
                              title="Giảm"
                            >
                              <Minus className="w-3.5 h-3.5" />
                            </button>
                            <input
                              aria-label={`Số lượng ${item.name}`}
                              className="elera-input w-14 text-center tabular-nums font-semibold py-1 px-1.5"
                              type="number"
                              min={0}
                              max={99}
                              value={qty}
                              onChange={(e) => setQty(item, Number(e.target.value))}
                            />
                            <button
                              type="button"
                              onClick={() => setQty(item, qty + 1)}
                              disabled={qty >= 99}
                              className="elera-icon-btn admin-stepper-add"
                              title="Thêm"
                            >
                              <Plus className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>

                      {orderable && isRange && rangeSteps.length > 1 && (
                        <div className="mt-2.5 pt-2 border-t border-(--stroke)/70 flex items-center flex-wrap gap-1.5">
                          <span className="text-[13px] font-medium text-(--muted) mr-1">
                            Mức giá phần:
                          </span>
                          {rangeSteps.map((stepPrice) => (
                            <button
                              key={stepPrice}
                              type="button"
                              aria-pressed={chosenPrice === stepPrice}
                              onClick={() => {
                                setUnitPrices((prev) => ({ ...prev, [item.id]: stepPrice }))
                                if (qty === 0) setQty(item, 1)
                              }}
                              className={`min-h-11 px-2 py-0.5 rounded-lg text-[13px] tabular-nums font-semibold border transition ${
                                chosenPrice === stepPrice
                                  ? 'bg-(--accent) text-white border-(--accent)'
                                  : 'bg-(--sunken) text-(--ink-secondary) border-(--stroke) hover:border-(--accent)'
                              }`}
                            >
                              {stepPrice.toLocaleString('vi-VN')}đ
                            </button>
                          ))}
                        </div>
                      )}
                    </div>
                  )
                })
              )}
            </div>
          </div>

          <div className="flex min-w-0 flex-col justify-between p-4 sm:p-5 bg-white md:h-[68dvh] md:overflow-y-auto space-y-4">
            <div className="space-y-3.5">
              {/* Channel Switcher */}
              <div>
                <p className="elera-label" id="create-order-type">Loại đơn</p>
                <div role="group" aria-labelledby="create-order-type" className="grid grid-cols-3 gap-1.5 mb-2">
                  {(
                    [
                      ['dine_in', 'Tại bàn', Armchair],
                      ['delivery', 'Giao hàng', Truck],
                      ['takeaway', 'Mang đi', Package],
                    ] as const
                  ).map(([val, label, Icon]) => (
                    <button
                      key={val}
                      type="button"
                      onClick={() => changeChannel(val)}
                      aria-pressed={type === val}
                      className={`min-h-11 py-2 px-1.5 rounded-xl border text-[13px] font-semibold flex items-center justify-center gap-1.5 transition ${
                        type === val
                          ? 'bg-(--accent) text-white border-(--accent)'
                          : 'bg-(--sunken) text-(--ink-secondary) border-(--stroke) hover:bg-white'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  ))}
                </div>
              </div>

              {/* Context Fields */}
              {type === 'dine_in' ? (
                <div className="space-y-2.5">
                  <label className="block">
                    <span className="elera-label">Bàn đang phục vụ</span>
                    <select
                      aria-label="Bàn đang phục vụ"
                      required
                      className="elera-select block w-full"
                      value={form.table}
                      onChange={(e) => setForm({ ...form, table: e.target.value })}
                    >
                      <option value="">
                        {openTables.length > 0
                          ? '-- Chọn bàn đang mở phiên --'
                          : '-- Chưa có bàn mở phiên (bấm mở bàn bên dưới) --'}
                      </option>
                      {openTables.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.name}
                        </option>
                      ))}
                    </select>
                  </label>

                  {idleTables.length > 0 && (
                    <div className="p-2.5 bg-(--sunken) rounded-[10px] space-y-1.5">
                      <p className="text-[13px] font-medium text-(--ink-secondary)">
                        Bàn đang trống — bấm để mở phiên &amp; chọn ngay:
                      </p>
                      <div className="flex flex-wrap gap-1.5">
                        {idleTables.map((t) => (
                          <button
                            key={t.id}
                            type="button"
                            disabled={openingTableId !== null}
                            onClick={() => void handleQuickOpenTable(t)}
                            className="elera-btn-secondary min-h-11"
                          >
                            {openingTableId === t.id ? 'Đang mở...' : `+ Mở ${t.code} (${t.name})`}
                          </button>
                        ))}
                      </div>
                    </div>
                  )}
                </div>
              ) : (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <label className="block">
                      <span className="elera-label">Tên khách</span>
                      <input
                        required
                        placeholder="VD: Anh Minh"
                        className="elera-input block w-full"
                        value={form.name}
                        onChange={(e) => setForm({ ...form, name: e.target.value })}
                      />
                    </label>
                    <label className="block">
                      <span className="elera-label">Số điện thoại</span>
                      <input
                        required
                        type="tel"
                        placeholder="0901234567"
                        className="elera-input block w-full"
                        value={form.phone}
                        onChange={(e) => setForm({ ...form, phone: e.target.value })}
                      />
                    </label>
                  </div>

                  {type === 'delivery' ? (
                    <>
                      <label className="block">
                        <span className="elera-label">Khu vực giao</span>
                        <select
                          aria-label="Khu vực giao"
                          required
                          className="elera-select block w-full"
                          value={form.zone}
                          onChange={(e) => setForm({ ...form, zone: e.target.value })}
                        >
                          <option value="">Chọn khu vực</option>
                          {zones
                            .filter((z) => z.active)
                            .map((z) => (
                              <option key={z.id} value={z.id}>
                                {z.name} — phí {z.fee_vnd.toLocaleString('vi-VN')}đ
                                {z.free_threshold_vnd != null
                                  ? ` (miễn phí từ ${Number(z.free_threshold_vnd).toLocaleString('vi-VN')}đ)`
                                  : ''}
                              </option>
                            ))}
                        </select>
                      </label>
                      <label className="block">
                        <span className="elera-label">Địa chỉ</span>
                        <input
                          required
                          placeholder="Số nhà, đường, ấp/khu phố..."
                          className="elera-input block w-full"
                          value={form.address}
                          onChange={(e) => setForm({ ...form, address: e.target.value })}
                        />
                      </label>
                    </>
                  ) : (
                    <label className="block">
                      <span className="elera-label">Giờ hẹn lấy món (tùy chọn)</span>
                      <input
                        type="time"
                        className="elera-input block w-full"
                        value={form.pickupTime}
                        onChange={(e) => setForm({ ...form, pickupTime: e.target.value })}
                      />
                    </label>
                  )}
                </div>
              )}

              <label className="block">
                <span className="elera-label">Ghi chú bếp / đơn hàng</span>
                <input
                  className="elera-input block w-full"
                  maxLength={1000}
                  placeholder="VD: Ít cay, không hành, ra món cùng lúc..."
                  value={form.note}
                  onChange={(e) => setForm({ ...form, note: e.target.value })}
                />
              </label>

              {/* Selected Cart Items Preview */}
              <div className="rounded-[10px] bg-(--sunken) p-3.5 space-y-2">
                <div className="flex items-center justify-between text-[13px] font-semibold text-(--ink)">
                  <span className="inline-flex items-center gap-1.5">
                    <ShoppingBag className="w-3.5 h-3.5 text-(--ink)" />
                    <span>Món đã chọn ({selectedLines.reduce((s, l) => s + l.quantity, 0)})</span>
                  </span>
                  {selectedLines.length > 0 && (
                    <button
                      type="button"
                      onClick={() => setQuantities({})}
                      className="min-h-11 text-[13px] text-rose-700 hover:underline font-medium"
                    >
                      Xóa hết
                    </button>
                  )}
                </div>

                {selectedLines.length === 0 ? (
                  <p className="text-[13px] text-(--muted) py-2">
                    Chưa chọn món nào.
                  </p>
                ) : (
                  <div className="max-h-36 overflow-y-auto divide-y divide-(--stroke)/70 text-[13px]">
                    {selectedLines.map(({ item, quantity, unitPrice, lineTotal }) => (
                      <div key={item.id} className="py-1.5 flex items-center justify-between gap-2">
                        <div className="min-w-0">
                          <span className="font-medium text-(--ink) truncate block">
                            {quantity}× {item.name}
                          </span>
                          <span className="text-[13px] tabular-nums text-(--muted)">
                            {unitPrice.toLocaleString('vi-VN')}đ/phần
                          </span>
                        </div>
                        <div className="flex items-center gap-2 shrink-0">
                          <span className="tabular-nums font-semibold text-(--ink)">
                            {lineTotal.toLocaleString('vi-VN')}đ
                          </span>
                          <button
                            type="button"
                            onClick={() => setQty(item, 0)}
                            className="elera-icon-btn text-(--muted) hover:text-rose-600"
                            aria-label={`Bỏ ${item.name}`}
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>

            {/* Price breakdown */}
            <div className="pt-3 border-t border-(--stroke) space-y-3">
              <div className="space-y-1 text-[13px]">
                <div className="flex justify-between text-(--ink-secondary)">
                  <span>Tạm tính món</span>
                  <span className="tabular-nums font-medium">{subtotalVnd.toLocaleString('vi-VN')}đ</span>
                </div>
                {type === 'delivery' && (
                  <div className="flex justify-between text-(--ink-secondary)">
                    <span>Phí giao hàng</span>
                    <span className="tabular-nums font-medium">
                      {activeZone ? `${shippingFeeVnd.toLocaleString('vi-VN')}đ` : 'Chọn khu vực'}
                    </span>
                  </div>
                )}
                {type === 'delivery' && minDeliveryVnd > 0 && subtotalVnd > 0 && subtotalVnd < minDeliveryVnd && (
                  <p className="text-[13px] text-amber-700 font-medium">
                    Cần thêm {(minDeliveryVnd - subtotalVnd).toLocaleString('vi-VN')}đ để đủ mức giao tối thiểu ({minDeliveryVnd.toLocaleString('vi-VN')}đ).
                  </p>
                )}
              </div>

            </div>
          </div>
        </fieldset>
        </div>
        )}
        <div className="relative shrink-0 flex items-center justify-between gap-3 border-t border-(--stroke) bg-white p-3 sm:px-5">
          {!pending && (
            <div>
              <p className="text-[13px] text-(--ink-secondary)">Tổng cộng</p>
              <p className="text-sm font-semibold text-(--ink) tabular-nums" aria-live="polite">
                {totalVnd.toLocaleString('vi-VN')} đ
              </p>
            </div>
          )}
          <button
            type="submit"
            className="elera-btn-primary min-h-11 flex-1 text-sm font-semibold sm:flex-initial"
            disabled={busy || (loading && !pending)}
          >
            {busy ? 'Đang xử lý...' : pending ? 'Kiểm tra / Thử lại yêu cầu' : 'Gửi đơn hàng'}
          </button>
        </div>
      </form>
    </div>
  )
}
