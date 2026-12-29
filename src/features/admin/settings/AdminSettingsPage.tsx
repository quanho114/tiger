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
import { AdminBadge, AdminPageHeader } from '../components/AdminCard'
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
      <AdminPageHeader title="Cài Đặt & Cấu Hình Quán" description="Giờ phục vụ, phí vận chuyển, khu vực chỗ ngồi và nhật ký vận hành.">
        {settings && <AdminBadge plain>v{settings.version}</AdminBadge>}
        {activeTab !== 'chatbot' && (
          <button
            type="button"
            onClick={async () => {
              if (await loadData() && activeTab === 'operations') setOperationsKey(key => key + 1)
            }}
            disabled={isLoading}
            className="elera-btn-secondary"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isLoading ? 'animate-spin' : ''}`} />
            <span>Làm mới</span>
          </button>
        )}
      </AdminPageHeader>

      {tabReady && loadErrors.length > 0 && <p role="alert" className="admin-inline-warning">Chưa tải được {loadErrors.join(', ')}. Bấm Làm mới để thử lại.</p>}
      {statusMessage && (
        <div
          role={statusMessage.type === 'error' ? 'alert' : 'status'}
          className={`p-3.5 rounded-xl border text-xs flex items-center justify-between transition-all ${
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

      <div role="group" aria-label="Mục cài đặt" className="admin-chip-row admin-settings-switcher">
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
        <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-[12px] bg-(--accent-soft) py-2 pr-2 pl-4 text-sm">
          <p>Đổi giá, ẩn hiện hoặc báo hết món nhanh hơn ở trang Thực đơn.</p>
          <Link to="/admin/menu" className="admin-link px-2">
            Mở Trang Thực Đơn <ExternalLink className="size-4" aria-hidden="true" />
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
