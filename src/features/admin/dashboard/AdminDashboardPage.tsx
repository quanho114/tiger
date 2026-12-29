import { useState, useEffect, useMemo, type FC } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { adminApi } from '@/shared/lib/api/client'
import { useAdmin } from '../layout/AdminContext'
import { AdminLoading } from '../components/AdminLoading'
import { AdminBadge, AdminEmpty, AdminPageHeader } from '../components/AdminCard'
import { OrderCards } from '../orders/OrderCards'
import type { AdminDashboardData, AdminOrderSummary } from '../types'

/** One job: show what needs doing now. Everything else lives one tap away in the navigation. */
export const AdminDashboardPage: FC = () => {
  const { refreshKey, triggerRefresh, lastRefreshedAt, isRefreshing } = useAdmin()
  const navigate = useNavigate()
  const [data, setData] = useState<AdminDashboardData | null>(null)
  const [orders, setOrders] = useState<AdminOrderSummary[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  useEffect(() => {
    let mounted = true

    async function loadDashboardData() {
      try {
        const [dashRes, ordersRes] = await Promise.all([
          adminApi.get<AdminDashboardData>('/dashboard'),
          adminApi.get<{ items: AdminOrderSummary[] }>('/orders?limit=100&actionable=true'),
        ])
        if (!mounted) return
        setError(null)
        setData(dashRes.data)
        setOrders(ordersRes.data.items)
      } catch (err: unknown) {
        if (mounted) setError(err instanceof Error ? err.message : 'Không thể tải dữ liệu Dashboard')
      } finally {
        if (mounted) setIsLoading(false)
      }
    }

    queueMicrotask(() => { if (mounted) void loadDashboardData() })

    return () => {
      mounted = false
    }
  }, [refreshKey])

  // Unconfirmed orders first, then the longest wait.
  const actionable = useMemo(() => orders
    .filter((o) => ['pending', 'confirmed', 'preparing'].includes(o.status))
    .sort((a, b) =>
      Number(b.status === 'pending') - Number(a.status === 'pending')
      || Date.parse(a.created_at) - Date.parse(b.created_at)), [orders])

  if (isLoading && !data) {
    return <AdminLoading variant="block" label="Đang tải dữ liệu tổng quan..." />
  }

  if (error && !data) {
    return (
      <div className="admin-panel mx-auto my-12 max-w-md p-8 text-center">
        <h2 className="text-[17px] font-semibold">Không thể kết nối máy chủ</h2>
        <p className="mt-1 text-sm text-(--muted)">{error}</p>
        <button type="button" onClick={triggerRefresh} disabled={isRefreshing} className="elera-btn-primary mt-5">Thử lại</button>
      </div>
    )
  }

  const metrics = [
    { label: 'Đơn chờ', value: data?.pending_orders_count ?? 0, to: '/admin/orders?status=pending' },
    { label: 'Đang chế biến', value: data?.preparing_orders_count ?? 0, to: '/admin/orders?status=preparing' },
    { label: 'Bàn đang phục vụ', value: data?.open_visits_count ?? 0, to: '/admin/tables' },
    { label: 'Đặt bàn hôm nay', value: data?.confirmed_bookings_today_count ?? 0, to: '/admin/reservations' },
  ]
  const today = lastRefreshedAt.toLocaleDateString('vi-VN', { weekday: 'long', day: '2-digit', month: '2-digit', timeZone: 'Asia/Ho_Chi_Minh' })

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <AdminPageHeader title="Tổng quan vận hành" description={today}>
        {data?.settings.accepting_orders === false && <AdminBadge tone="danger">Đang tạm ngưng nhận đơn</AdminBadge>}
        <Link to="/admin/reports?range=today" className="admin-link">Doanh thu hôm nay</Link>
      </AdminPageHeader>

      {error && <p role="status" className="admin-inline-warning">Chưa tải được dữ liệu mới. Trang đang hiển thị lần cập nhật trước.</p>}

      <div className="admin-metrics">
        {metrics.map(({ label, value, to }) => (
          <Link key={label} to={to} className="admin-metric">
            <p className="admin-metric-label">{label}</p>
            <p className="admin-metric-value">{value}</p>
          </Link>
        ))}
      </div>

      <section>
        <h2 className="mb-3 text-[17px] leading-6 font-semibold">Đơn cần xử lý</h2>
        {actionable.length === 0
          ? <div className="admin-panel"><AdminEmpty title="Chưa có đơn cần xử lý" hint="Đơn mới sẽ tự động xuất hiện tại đây." /></div>
          : <OrderCards label="Đơn cần xử lý" orders={actionable} onOpen={(id) => navigate(`/admin/orders?orderId=${id}`)} />}
      </section>
    </div>
  )
}
