import { useState, type FC, type FormEvent } from 'react'
import {
  Sliders,
  Clock,
  CalendarOff,
  Plus,
  Trash2,
  Check,
  Truck,
  Calendar,
  UtensilsCrossed,
} from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { ApiError } from '@/shared/lib/api/types'
import type {
  AdminRestaurantSettings,
  AdminBusinessHour,
  AdminBusinessClosure,
} from '../types'

interface OperationsHoursSectionProps {
  settings: AdminRestaurantSettings | null
  businessHours: AdminBusinessHour[]
  businessClosures: AdminBusinessClosure[]
  hoursUnavailable: boolean
  closuresUnavailable: boolean
  onReload: () => Promise<void>
  onNotify: (text: string, type: 'success' | 'error') => void
}

const WEEKDAYS = [
  { id: 1, label: 'Thứ 2' },
  { id: 2, label: 'Thứ 3' },
  { id: 3, label: 'Thứ 4' },
  { id: 4, label: 'Thứ 5' },
  { id: 5, label: 'Thứ 6' },
  { id: 6, label: 'Thứ 7' },
  { id: 0, label: 'Chủ Nhật' },
]

export const OperationsHoursSection: FC<OperationsHoursSectionProps> = ({
  settings,
  businessHours,
  businessClosures,
  hoursUnavailable,
  closuresUnavailable,
  onReload,
  onNotify,
}) => {
  const [draftVersion, setDraftVersion] = useState(settings?.version)
  const [versionConflict, setVersionConflict] = useState(false)

  // Settings Form State
  const [acceptingOrders, setAcceptingOrders] = useState<boolean>(settings?.accepting_orders ?? true)
  const [acceptingDineIn, setAcceptingDineIn] = useState<boolean>(settings?.accepting_dine_in_orders ?? true)
  const [acceptingDelivery, setAcceptingDelivery] = useState<boolean>(settings?.accepting_delivery_orders ?? true)
  const [bookingEnabled, setBookingEnabled] = useState<boolean>(settings?.booking_enabled ?? true)
  const [minDeliveryVnd, setMinDeliveryVnd] = useState<number>(settings?.min_delivery_order_vnd ?? 100000)

  const [resMinNotice, setResMinNotice] = useState<number>(settings?.reservation_min_notice_minutes ?? 120)
  const [resMaxDays, setResMaxDays] = useState<number>(settings?.reservation_max_days_ahead ?? 30)
  const [resDuration, setResDuration] = useState<number>(settings?.reservation_duration_minutes ?? 120)
  const [resCancelNotice, setResCancelNotice] = useState<number>(settings?.reservation_cancel_notice_minutes ?? 60)
  const [resGraceMins, setResGraceMins] = useState<number>(settings?.reservation_no_show_grace_minutes ?? 15)

  const [restaurantPhone, setRestaurantPhone] = useState<string>(settings?.phone ?? '')
  const [restaurantZalo, setRestaurantZalo] = useState<string>(settings?.zalo ?? '')
  const [restaurantFacebook, setRestaurantFacebook] = useState<string>(settings?.facebook ?? '')
  const [restaurantAddress, setRestaurantAddress] = useState<string>(settings?.address ?? '')
  const [restaurantMapsUrl, setRestaurantMapsUrl] = useState<string>(settings?.maps_url ?? '')

  const [isSavingSettings, setIsSavingSettings] = useState<boolean>(false)

  // Business Hours Local State
  const [localHours, setLocalHours] = useState<AdminBusinessHour[]>(businessHours)
  const [isSavingHours, setIsSavingHours] = useState<boolean>(false)

  // New Hour Row State
  const [newHourWeekday, setNewHourWeekday] = useState<number>(1)
  const [newHourService, setNewHourService] = useState<'restaurant' | 'delivery' | 'reservation'>('restaurant')
  const [newHourOpen, setNewHourOpen] = useState<string>('10:00')
  const [newHourClose, setNewHourClose] = useState<string>('22:00')

  // Business Closures Local State
  const [localClosures, setLocalClosures] = useState<AdminBusinessClosure[]>(businessClosures)
  const [isSavingClosures, setIsSavingClosures] = useState<boolean>(false)

  // New Closure State
  const [newClosureDate, setNewClosureDate] = useState<string>('')
  const [newClosureService, setNewClosureService] = useState<'restaurant' | 'delivery' | 'reservation' | 'all'>('all')
  const [newClosureReason, setNewClosureReason] = useState<string>('Bảo trì cơ sở vật chất')

  const saving = isSavingSettings || isSavingHours || isSavingClosures
  const canSave = draftVersion !== undefined && !versionConflict && !saving

  // Save General Settings (with OCC locking)
  const handleSaveSettings = async (e: FormEvent) => {
    e.preventDefault()
    if (!canSave) return

    setIsSavingSettings(true)
    try {
      const { data } = await adminApi.patch<AdminRestaurantSettings>('/settings', {
        accepting_orders: acceptingOrders,
        accepting_dine_in_orders: acceptingDineIn,
        accepting_delivery_orders: acceptingDelivery,
        booking_enabled: bookingEnabled,
        min_delivery_order_vnd: Number(minDeliveryVnd),
        reservation_min_notice_minutes: Number(resMinNotice),
        reservation_max_days_ahead: Number(resMaxDays),
        reservation_duration_minutes: Number(resDuration),
        reservation_cancel_notice_minutes: Number(resCancelNotice),
        reservation_no_show_grace_minutes: Number(resGraceMins),
        phone: restaurantPhone.trim(),
        zalo: restaurantZalo.trim(),
        facebook: restaurantFacebook.trim(),
        address: restaurantAddress.trim(),
        maps_url: restaurantMapsUrl.trim(),
        expected_version: draftVersion,
      })
      setDraftVersion(data.version)
      onNotify('Đã lưu cấu hình hoạt động.', 'success')
      await onReload()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setVersionConflict(true)
        onNotify('Cài đặt đã thay đổi. Bấm Làm mới để lấy phiên bản mới trước khi lưu.', 'error')
      } else {
        onNotify(err instanceof Error ? err.message : 'Lỗi khi lưu cài đặt', 'error')
      }
    } finally {
      setIsSavingSettings(false)
    }
  }

  // Business Hours Management
  const handleAddHourRow = () => {
    if (newHourOpen >= newHourClose) {
      onNotify('Giờ mở cửa phải trước giờ đóng cửa.', 'error')
      return
    }

    const exists = localHours.some(
      (h) =>
        h.weekday === newHourWeekday &&
        h.service_type === newHourService &&
        h.open_time.slice(0, 5) === newHourOpen &&
        h.close_time.slice(0, 5) === newHourClose
    )
    if (exists) {
      onNotify('Khung giờ này đã có trong danh sách.', 'error')
      return
    }

    setLocalHours([
      ...localHours,
      {
        weekday: newHourWeekday,
        service_type: newHourService,
        open_time: newHourOpen,
        close_time: newHourClose,
        active: true,
      },
    ])
  }

  const handleRemoveHourRow = (index: number) => {
    setLocalHours(localHours.filter((_, i) => i !== index))
  }

  const handleSaveHours = async () => {
    if (!canSave || hoursUnavailable) return
    setIsSavingHours(true)
    try {
      const { data } = await adminApi.put<{ new_settings_version: number }>('/settings/hours', {
        hours: localHours.map((h) => ({
          weekday: h.weekday,
          service_type: h.service_type,
          open_time: h.open_time,
          close_time: h.close_time,
          active: h.active,
        })),
        expected_settings_version: draftVersion,
      })
      setDraftVersion(data.new_settings_version)
      onNotify('Đã lưu giờ phục vụ.', 'success')
      await onReload()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setVersionConflict(true)
        onNotify('Giờ phục vụ đã thay đổi. Bấm Làm mới để lấy lịch mới trước khi lưu.', 'error')
      } else {
        onNotify(err instanceof Error ? err.message : 'Lỗi cập nhật lịch hoạt động', 'error')
      }
    } finally {
      setIsSavingHours(false)
    }
  }

  // Business Closures Management
  const handleAddClosureRow = () => {
    if (!newClosureDate) {
      onNotify('Vui lòng chọn ngày đóng cửa.', 'error')
      return
    }

    const exists = localClosures.some(
      (c) => c.date === newClosureDate && c.service_type === newClosureService
    )
    if (exists) {
      onNotify('Lịch đóng cửa cho ngày và dịch vụ này đã tồn tại.', 'error')
      return
    }

    setLocalClosures([
      ...localClosures,
      {
        date: newClosureDate,
        service_type: newClosureService,
        reason: newClosureReason.trim(),
      },
    ])
    setNewClosureDate('')
  }

  const handleRemoveClosureRow = (index: number) => {
    setLocalClosures(localClosures.filter((_, i) => i !== index))
  }

  const handleSaveClosures = async () => {
    if (!canSave || closuresUnavailable) return
    setIsSavingClosures(true)
    try {
      const { data } = await adminApi.put<{ new_settings_version: number }>('/settings/closures', {
        closures: localClosures.map((c) => ({
          date: c.date,
          service_type: c.service_type,
          reason: c.reason,
        })),
        expected_settings_version: draftVersion,
      })
      setDraftVersion(data.new_settings_version)
      onNotify('Đã lưu ngày nghỉ.', 'success')
      await onReload()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setVersionConflict(true)
        onNotify('Ngày nghỉ đã thay đổi. Bấm Làm mới để lấy lịch mới trước khi lưu.', 'error')
      } else {
        onNotify(err instanceof Error ? err.message : 'Lỗi cập nhật ngày nghỉ', 'error')
      }
    } finally {
      setIsSavingClosures(false)
    }
  }

  return (
    <div className="space-y-6">
      {/* General Operations Configuration */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-xs space-y-5">
        <div className="border-b border-slate-100 pb-3 flex items-center space-x-2">
          <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200/60 flex items-center justify-center text-blue-600">
            <Sliders className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-slate-900">
              Chế Độ Vận Hành & Tiếp Nhận Đơn Hàng
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Bật/tắt các kênh nhận đơn trực tuyến và quy định điều kiện đặt bàn
            </p>
          </div>
        </div>

        <form onSubmit={handleSaveSettings} className="space-y-5">
          {/* Main Switches */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 bg-slate-50/80 p-4 rounded-xl border border-slate-200/80">
            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptingOrders}
                onChange={(e) => setAcceptingOrders(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <div>
                <div className="text-xs font-bold text-slate-900">Nhận đơn hàng chung</div>
                <div className="text-[11px] text-slate-500">Cho phép hệ thống order hoạt động</div>
              </div>
            </label>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptingDineIn}
                onChange={(e) => setAcceptingDineIn(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <div>
                <div className="text-xs font-bold text-slate-900">Order tại bàn (Dine-in)</div>
                <div className="text-[11px] text-slate-500">Khách quét QR gọi món tại quán</div>
              </div>
            </label>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={acceptingDelivery}
                onChange={(e) => setAcceptingDelivery(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <div>
                <div className="text-xs font-bold text-slate-900">Giao hàng tận nơi</div>
                <div className="text-[11px] text-slate-500">Nhận đơn ship giao tận nhà</div>
              </div>
            </label>

            <label className="flex items-center gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={bookingEnabled}
                onChange={(e) => setBookingEnabled(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
              />
              <div>
                <div className="text-xs font-bold text-slate-900">Đặt bàn trước</div>
                <div className="text-[11px] text-slate-500">Khách có thể đặt giữ chỗ online</div>
              </div>
            </label>
          </div>

          {/* Delivery & Reservation Parameters */}
          <div className="grid grid-cols-1 sm:grid-cols-2 md:grid-cols-3 gap-4 text-xs">
            <div>
              <label htmlFor="min-delivery" className="block font-semibold text-slate-700 mb-1">
                Đơn hàng ship tối thiểu (VNĐ)
              </label>
              <input id="min-delivery"
                type="number"
                min={0}
                step={10000}
                value={minDeliveryVnd}
                onChange={(e) => setMinDeliveryVnd(Number(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Báo trước tối thiểu đặt bàn (phút)
              </label>
              <input
                type="number"
                min={15}
                value={resMinNotice}
                onChange={(e) => setResMinNotice(Number(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Đặt trước tối đa (ngày)
              </label>
              <input
                type="number"
                min={1}
                max={90}
                value={resMaxDays}
                onChange={(e) => setResMaxDays(Number(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Thời lượng giữ bàn dự kiến (phút)
              </label>
              <input
                type="number"
                min={30}
                value={resDuration}
                onChange={(e) => setResDuration(Number(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Hạn hủy bàn tối thiểu (phút)
              </label>
              <input
                type="number"
                min={0}
                value={resCancelNotice}
                onChange={(e) => setResCancelNotice(Number(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label className="block font-semibold text-slate-700 mb-1">
                Gia hạn chờ khách đến trễ (phút)
              </label>
              <input
                type="number"
                min={5}
                value={resGraceMins}
                onChange={(e) => setResGraceMins(Number(e.target.value))}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>
          </div>

          {/* Restaurant Contact Details */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-3 border-t border-slate-100 text-xs">
            <div>
              <label htmlFor="restaurant-phone" className="block font-semibold text-slate-700 mb-1">Số điện thoại hotline</label>
              <input id="restaurant-phone"
                type="tel"
                value={restaurantPhone}
                onChange={(e) => setRestaurantPhone(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label htmlFor="restaurant-zalo" className="block font-semibold text-slate-700 mb-1">Link Zalo hỗ trợ</label>
              <input id="restaurant-zalo"
                type="text"
                value={restaurantZalo}
                onChange={(e) => setRestaurantZalo(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label htmlFor="restaurant-facebook" className="block font-semibold text-slate-700 mb-1">Link Fanpage Facebook</label>
              <input id="restaurant-facebook"
                type="text"
                value={restaurantFacebook}
                onChange={(e) => setRestaurantFacebook(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div className="sm:col-span-2">
              <label htmlFor="restaurant-address" className="block font-semibold text-slate-700 mb-1">Địa chỉ hiển thị</label>
              <input id="restaurant-address"
                type="text"
                value={restaurantAddress}
                onChange={(e) => setRestaurantAddress(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>

            <div>
              <label htmlFor="restaurant-maps" className="block font-semibold text-slate-700 mb-1">Google Maps URL</label>
              <input id="restaurant-maps"
                type="text"
                value={restaurantMapsUrl}
                onChange={(e) => setRestaurantMapsUrl(e.target.value)}
                className="w-full bg-slate-50 border border-slate-200 rounded-xl px-3 py-2 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20 focus:border-blue-500"
              />
            </div>
          </div>

          <div className="flex justify-end pt-2">
            <button
              type="submit"
              disabled={!canSave}
              className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl transition flex items-center gap-1.5 shadow-2xs cursor-pointer"
            >
              {isSavingSettings ? (
                <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
              ) : (
                <Check className="w-3.5 h-3.5" />
              )}
              <span>Lưu Cài Đặt Vận Hành</span>
            </button>
          </div>
        </form>
      </div>

      {/* Business Hours Configuration */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center space-x-2">
              <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200/60 flex items-center justify-center text-blue-600">
                <Clock className="w-4 h-4" />
              </div>
              <h2 className="text-sm font-bold text-slate-900">
                Lịch Hoạt Động Định Kỳ Hàng Tuần
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Khung giờ mở cửa phục vụ tại chỗ, giao hàng và tiếp nhận đặt bàn
            </p>
          </div>
          <button
            type="button"
            onClick={handleSaveHours}
            disabled={!canSave || hoursUnavailable}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-2xs transition self-start sm:self-auto flex items-center gap-1.5 cursor-pointer"
          >
            {isSavingHours ? (
              <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            <span>Lưu Lịch Hoạt Động</span>
          </button>
        </div>

        {/* Add Row Controls */}
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
          <div>
            <label htmlFor="hour-day" className="block text-[11px] font-medium text-slate-600 mb-1">Thứ trong tuần</label>
            <select id="hour-day"
              value={newHourWeekday}
              onChange={(e) => setNewHourWeekday(Number(e.target.value))}
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              {WEEKDAYS.map((w) => (
                <option key={w.id} value={w.id}>
                  {w.label}
                </option>
              ))}
            </select>
          </div>

          <div>
            <label htmlFor="hour-service" className="block text-[11px] font-medium text-slate-600 mb-1">Dịch vụ</label>
            <select id="hour-service"
              value={newHourService}
              onChange={(e) =>
                setNewHourService(e.target.value as 'restaurant' | 'delivery' | 'reservation')
              }
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="restaurant">Nhà hàng (Tại chỗ)</option>
              <option value="delivery">Giao hàng</option>
              <option value="reservation">Đặt bàn</option>
            </select>
          </div>

          <div>
            <label htmlFor="hour-open" className="block text-[11px] font-medium text-slate-600 mb-1">Giờ mở cửa</label>
            <input id="hour-open"
              type="time"
              value={newHourOpen}
              onChange={(e) => setNewHourOpen(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label htmlFor="hour-close" className="block text-[11px] font-medium text-slate-600 mb-1">Giờ đóng cửa</label>
            <input id="hour-close"
              type="time"
              value={newHourClose}
              onChange={(e) => setNewHourClose(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="col-span-2 sm:col-span-4 flex items-end">
            <button
              type="button"
              onClick={handleAddHourRow}
              className="w-full py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg transition flex items-center justify-center gap-1 shadow-2xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm Khung Giờ</span>
            </button>
          </div>
        </div>

        {/* Existing Hours List */}
        <div className="overflow-x-auto border border-slate-200 rounded-xl" tabIndex={0} role="region" aria-label="Danh sách lịch phục vụ">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500 bg-slate-50 border-b border-slate-200 font-semibold">
              <tr>
                <th className="py-2.5 px-3">Ngày</th>
                <th className="py-2.5 px-3">Dịch vụ áp dụng</th>
                <th className="py-2.5 px-3">Khung giờ hoạt động</th>
                <th className="py-2.5 px-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {localHours.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400">
                    Chưa có khung giờ nào được thiết lập
                  </td>
                </tr>
              ) : (
                localHours.map((h, idx) => {
                  const dayObj = WEEKDAYS.find((w) => w.id === h.weekday)
                  return (
                    <tr key={idx} className="hover:bg-slate-50/70 transition">
                      <td className="py-2.5 px-3 font-semibold text-slate-900">
                        {dayObj?.label || `Thứ ${h.weekday}`}
                      </td>
                      <td className="py-2.5 px-3">
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[11px] font-medium bg-slate-100 text-slate-700 border border-slate-200">
                          {h.service_type === 'restaurant' ? (
                            <>
                              <UtensilsCrossed className="w-3 h-3 text-slate-500" />
                              <span>Tại chỗ</span>
                            </>
                          ) : h.service_type === 'delivery' ? (
                            <>
                              <Truck className="w-3 h-3 text-slate-500" />
                              <span>Giao hàng</span>
                            </>
                          ) : (
                            <>
                              <Calendar className="w-3 h-3 text-slate-500" />
                              <span>Đặt bàn</span>
                            </>
                          )}
                        </span>
                      </td>
                      <td className="py-2.5 px-3 font-mono font-bold text-blue-600">
                        {h.open_time} - {h.close_time}
                      </td>
                      <td className="py-2.5 px-3 text-right">
                        <button
                          type="button"
                          onClick={() => handleRemoveHourRow(idx)}
                          className="p-1 text-slate-400 hover:text-rose-600 rounded transition inline-flex items-center gap-1 cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                          <span>Xóa</span>
                        </button>
                      </td>
                    </tr>
                  )
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Business Closures Configuration */}
      <div className="bg-white border border-slate-200/80 rounded-2xl p-4 sm:p-5 shadow-xs space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 border-b border-slate-100 pb-3">
          <div>
            <div className="flex items-center space-x-2">
              <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-200/60 flex items-center justify-center text-blue-600">
                <CalendarOff className="w-4 h-4" />
              </div>
              <h2 className="text-sm font-bold text-slate-900">
                Đóng Cửa Tạm Thời / Nghỉ Lễ Tết
              </h2>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Thiết lập các ngày tạm dừng tiếp nhận đơn và khóa đặt bàn trực tuyến
            </p>
          </div>
          <button
            type="button"
            onClick={handleSaveClosures}
            disabled={!canSave || closuresUnavailable}
            className="px-4 py-2 bg-blue-600 hover:bg-blue-700 text-white font-semibold text-xs rounded-xl shadow-2xs transition self-start sm:self-auto flex items-center gap-1.5 cursor-pointer"
          >
            {isSavingClosures ? (
              <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
            ) : (
              <Check className="w-3.5 h-3.5" />
            )}
            <span>Lưu Danh Sách Nghỉ</span>
          </button>
        </div>

        {/* Add Closure Controls */}
        <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5 bg-slate-50 p-3 rounded-xl border border-slate-200 text-xs">
          <div>
            <label htmlFor="closure-date" className="block text-[11px] font-medium text-slate-600 mb-1">Ngày đóng cửa</label>
            <input id="closure-date"
              type="date"
              value={newClosureDate}
              onChange={(e) => setNewClosureDate(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900 font-mono focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div>
            <label htmlFor="closure-service" className="block text-[11px] font-medium text-slate-600 mb-1">Dịch vụ tạm ngưng</label>
            <select id="closure-service"
              value={newClosureService}
              onChange={(e) =>
                setNewClosureService(e.target.value as 'restaurant' | 'delivery' | 'reservation' | 'all')
              }
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            >
              <option value="all">Toàn bộ nhà hàng</option>
              <option value="restaurant">Chỉ tại chỗ</option>
              <option value="delivery">Chỉ giao hàng</option>
              <option value="reservation">Chỉ đặt bàn</option>
            </select>
          </div>

          <div>
            <label htmlFor="closure-reason" className="block text-[11px] font-medium text-slate-600 mb-1">Lý do nghỉ</label>
            <input id="closure-reason"
              type="text"
              placeholder="VD: Nghỉ Tết Nguyên Đán"
              value={newClosureReason}
              onChange={(e) => setNewClosureReason(e.target.value)}
              className="w-full bg-white border border-slate-200 rounded-lg px-2.5 py-1.5 text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-500/20"
            />
          </div>

          <div className="flex items-end">
            <button
              type="button"
              onClick={handleAddClosureRow}
              className="w-full py-1.5 bg-slate-900 hover:bg-slate-800 text-white font-semibold rounded-lg transition flex items-center justify-center gap-1 shadow-2xs cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>Thêm Ngày Nghỉ</span>
            </button>
          </div>
        </div>

        {/* Existing Closures List */}
        <div className="overflow-x-auto border border-slate-200 rounded-xl" tabIndex={0} role="region" aria-label="Danh sách ngày nghỉ">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500 bg-slate-50 border-b border-slate-200 font-semibold">
              <tr>
                <th className="py-2.5 px-3">Ngày nghỉ</th>
                <th className="py-2.5 px-3">Phạm vi tạm dừng</th>
                <th className="py-2.5 px-3">Lý do</th>
                <th className="py-2.5 px-3 text-right">Thao tác</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {localClosures.length === 0 ? (
                <tr>
                  <td colSpan={4} className="py-8 text-center text-slate-400">
                    Không có ngày đóng cửa nào được lên lịch
                  </td>
                </tr>
              ) : (
                localClosures.map((c, idx) => (
                  <tr key={idx} className="hover:bg-slate-50/70 transition">
                    <td className="py-2.5 px-3 font-mono font-bold text-slate-900">{c.date}</td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded-full text-[11px] font-medium bg-rose-50 text-rose-700 border border-rose-200">
                        {c.service_type === 'all'
                          ? 'Toàn bộ'
                          : c.service_type === 'restaurant'
                          ? 'Tại chỗ'
                          : c.service_type === 'delivery'
                          ? 'Giao hàng'
                          : 'Đặt bàn'}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-600">{c.reason}</td>
                    <td className="py-2.5 px-3 text-right">
                      <button
                        type="button"
                        onClick={() => handleRemoveClosureRow(idx)}
                        className="p-1 text-slate-400 hover:text-rose-600 rounded transition inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Xóa</span>
                      </button>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  )
}
