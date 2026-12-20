import { useState, useEffect, useCallback, useRef, type FC } from 'react'
import { Link } from 'react-router-dom'
import {
  Clock,
  UtensilsCrossed,
  Building2,
  ScrollText,
  RefreshCw,
  CheckCircle2,
  AlertCircle,
  X,
  ExternalLink,
  Bot,
} from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { useAdmin } from '../layout/AdminContext'
import type {
  AdminRestaurantSettings,
  AdminCategory,
  AdminMenuItem,
  AdminBusinessHour,
  AdminBusinessClosure,
  AdminSeatingArea,
  AdminDeliveryZone,
  AdminConciergeFeedback,
  AdminAuditLog,
} from '../types'
import { OperationsHoursSection } from './OperationsHoursSection'
import { MenuContentSection } from './MenuContentSection'
import { AreasZonesSection } from './AreasZonesSection'
import { FeedbackAuditSection } from './FeedbackAuditSection'
import { ConciergeLlmSection } from './ConciergeLlmSection'
import { AdminLoading } from '../components/AdminLoading'

const settingsTabs = [
  { id: 'operations', label: 'Vận hành & Giờ mở cửa', icon: Clock },
  { id: 'menu', label: 'Thực đơn & Danh mục', icon: UtensilsCrossed },
  { id: 'areas', label: 'Khu vực & Phí vận chuyển', icon: Building2 },
  { id: 'feedback', label: 'Phản hồi & Nhật ký', icon: ScrollText },
  { id: 'chatbot', label: 'Chatbot AI', icon: Bot },
] as const

type TabKey = typeof settingsTabs[number]['id']

function extractItems<T>(raw: { items?: T[]; data?: T[] } | T[] | null | undefined): T[] {
  if (!raw) return []
  if (Array.isArray(raw)) return raw
  if (Array.isArray(raw.items)) return raw.items
  if (Array.isArray(raw.data)) return raw.data
  return []
}

export const AdminSettingsPage: FC = () => {
  const { refreshKey } = useAdmin()

  const [activeTab, setActiveTab] = useState<TabKey>('operations')
  const activeTabRef = useRef<TabKey>('operations')
  const [isLoading, setIsLoading] = useState(true)
  const [operationsKey, setOperationsKey] = useState(0)
  const [loadErrors, setLoadErrors] = useState<string[]>([])
  const requestSequence = useRef(0)
  const [loadedTab, setLoadedTab] = useState<TabKey | null>(null)
  const [statusMessage, setStatusMessage] = useState<{ text: string; type: 'success' | 'error' } | null>(null)

  // Data states
  const [settings, setSettings] = useState<AdminRestaurantSettings | null>(null)
  const [categories, setCategories] = useState<AdminCategory[]>([])
  const [menuItems, setMenuItems] = useState<AdminMenuItem[]>([])
  const [businessHours, setBusinessHours] = useState<AdminBusinessHour[]>([])
  const [businessClosures, setBusinessClosures] = useState<AdminBusinessClosure[]>([])
  const [seatingAreas, setSeatingAreas] = useState<AdminSeatingArea[]>([])
  const [deliveryZones, setDeliveryZones] = useState<AdminDeliveryZone[]>([])
  const [feedbacks, setFeedbacks] = useState<AdminConciergeFeedback[]>([])
  const [auditLogs, setAuditLogs] = useState<AdminAuditLog[]>([])

  const notify = (text: string, type: 'success' | 'error') => {
    setStatusMessage({ text, type })
    if (type === 'success') {
      setTimeout(() => {
        setStatusMessage((current) => (current?.text === text ? null : current))
      }, 5000)
    }
  }

  const loadData = useCallback(async () => {
    const tab = activeTabRef.current
    const sequence = ++requestSequence.current
    setIsLoading(true)
    const failures: string[] = []

    async function load<T>(path: string, label: string, apply: (data: T) => void) {
      try {
        const response = await adminApi.get<T>(path)
        if (sequence === requestSequence.current) apply(response.data)
      } catch {
        failures.push(label)
      }
    }

    switch (tab) {
      case 'operations':
        await Promise.all([
          load<AdminRestaurantSettings>('/settings', 'cấu hình quán', setSettings),
          load<{ items: AdminBusinessHour[] }>('/settings/hours', 'giờ phục vụ', data => setBusinessHours(extractItems(data))),
          load<{ items: AdminBusinessClosure[] }>('/settings/closures', 'ngày nghỉ', data => setBusinessClosures(extractItems(data))),
        ])
        break
      case 'menu':
        await Promise.all([
          load<{ items: AdminCategory[] }>('/categories', 'danh mục', data => setCategories(extractItems(data))),
          load<{ items: AdminMenuItem[] }>('/menu-items', 'món ăn', data => setMenuItems(extractItems(data))),
        ])
        break
      case 'areas':
        await Promise.all([
          load<{ items: AdminSeatingArea[] }>('/seating-areas', 'khu vực bàn', data => setSeatingAreas(extractItems(data))),
          load<{ items: AdminDeliveryZone[] }>('/delivery-zones', 'phí giao hàng', data => setDeliveryZones(extractItems(data))),
        ])
        break
      case 'feedback':
        await Promise.all([
          load<{ items: AdminConciergeFeedback[] }>('/concierge/feedback', 'phản hồi', data => setFeedbacks(extractItems(data))),
          load<{ items: AdminAuditLog[] }>('/audit', 'nhật ký', data => setAuditLogs(extractItems(data))),
        ])
        break
      case 'chatbot':
        break
    }

    if (sequence !== requestSequence.current) return
    setLoadErrors(failures)
    setIsLoading(false)
    setLoadedTab(tab)
    return failures.length === 0
  }, [])

  const reloadData = useCallback(async () => { await loadData() }, [loadData])

  useEffect(() => {
    void loadData()
    return () => { requestSequence.current += 1 }
  }, [activeTab, loadData, refreshKey])

  const newFeedbackCount = feedbacks.filter((f) => f.status === 'NEW').length
  const tabReady = loadedTab === activeTab

  return (
    <div className="admin-settings space-y-5">
      <div className="admin-dashboard-heading">
        <div>
          <div className="flex items-center gap-2.5">
            <h1 className="text-xl font-bold text-slate-900 tracking-tight">
              Cài Đặt & Cấu Hình Quán
            </h1>
            {settings && (
              <span className="font-mono text-xs text-blue-700 bg-blue-50 border border-blue-200/60 px-2 py-0.5 rounded-md font-semibold">
                v{settings.version}
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 mt-0.5">
            Điều chỉnh giờ phục vụ, phí vận chuyển, khu vực chỗ ngồi và nhật ký vận hành
          </p>
        </div>

        {activeTab !== 'chatbot' && (
          <button
            type="button"
            onClick={async () => {
              if (await loadData() && activeTab === 'operations') setOperationsKey(key => key + 1)
            }}
            disabled={isLoading}
            className="elera-btn-secondary"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin text-blue-600' : 'text-slate-400'}`} />
            <span>Làm mới</span>
          </button>
        )}
      </div>

      {tabReady && loadErrors.length > 0 && <p role="alert" className="admin-inline-warning">Chưa tải được {loadErrors.join(', ')}. Bấm Làm mới để thử lại.</p>}
      {statusMessage && (
        <div
          role={statusMessage.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between shadow-xs transition-all ${
            statusMessage.type === 'success'
              ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border-rose-200 text-rose-800'
          }`}
        >
          <div className="flex items-center gap-2">
            {statusMessage.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-600 shrink-0" />
            ) : (
              <AlertCircle className="w-4 h-4 text-rose-600 shrink-0" />
            )}
            <span className="font-medium">{statusMessage.text}</span>
          </div>
          <button
            type="button"
            onClick={() => setStatusMessage(null)}
            aria-label="Đóng thông báo"
            className="elera-icon-btn shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      <div role="group" aria-label="Mục cài đặt" className="admin-settings-switcher">
        {settingsTabs.map(({ id, label, icon: Icon }) => (
          <button key={id} type="button" aria-pressed={activeTab === id} onClick={() => {
            activeTabRef.current = id
            setActiveTab(id)
          }}>
            <Icon size={18} aria-hidden="true" />
            <span>{label}</span>
            {id === 'feedback' && newFeedbackCount > 0 && <small>{newFeedbackCount} mới</small>}
          </button>
        ))}
      </div>

      {/* Dedicated Menu Page Notice Banner */}
      {activeTab === 'menu' && (
        <div className="bg-blue-50/60 border border-blue-200/80 rounded-2xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-2xs">
          <div className="flex items-center gap-3">
            <div className="w-8 h-8 rounded-xl bg-blue-600 text-white flex items-center justify-center shrink-0">
              <UtensilsCrossed className="w-4 h-4" />
            </div>
            <div>
              <div className="text-xs font-bold text-slate-900">
                Quản lý món đang phục vụ
              </div>
              <div className="text-[11px] text-slate-600">
                Tìm món và cập nhật trạng thái bán.
              </div>
            </div>
          </div>
          <Link
            to="/admin/menu"
            className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-blue-600 hover:bg-blue-700 text-white rounded-xl text-xs font-semibold shadow-2xs transition shrink-0"
          >
            <span>Mở Trang Thực Đơn</span>
            <ExternalLink className="w-3 h-3" />
          </Link>
        </div>
      )}

      {/* Tab Panels */}
      {!tabReady ? <AdminLoading variant="block" label="Đang tải cấu hình quán..." /> : <div>
        {activeTab === 'operations' && (
          <OperationsHoursSection
            key={operationsKey}
            settings={settings}
            hoursUnavailable={loadErrors.includes('giờ phục vụ')}
            closuresUnavailable={loadErrors.includes('ngày nghỉ')}
            businessHours={businessHours}
            businessClosures={businessClosures}
            onReload={reloadData}
            onNotify={notify}
          />
        )}

        {activeTab === 'menu' && (
          <MenuContentSection
            categories={categories}
            menuItems={menuItems}
            onReload={reloadData}
            onNotify={notify}
          />
        )}

        {activeTab === 'areas' && (
          <AreasZonesSection
            seatingAreas={seatingAreas}
            deliveryZones={deliveryZones}
            onReload={reloadData}
            onNotify={notify}
          />
        )}

        {activeTab === 'feedback' && (
          <FeedbackAuditSection
            feedbackList={feedbacks}
            auditLogs={auditLogs}
            onReload={reloadData}
            onNotify={notify}
          />
        )}

        {activeTab === 'chatbot' && <ConciergeLlmSection onNotify={notify} />}
      </div>}
    </div>
  )
}
