import { useState, type FC } from 'react'
import { adminApi } from '@/shared/lib/api/client'
import { AdminBadge } from '../components/AdminCard'
import { useAdmin } from '../layout/AdminContext'
import type { AdminOrderSummary } from '../types'
import { getNextStep, ORDER_STATUS, PAYMENT_STATUS } from './orderStatus'

interface OrderCardsProps {
  label: string
  orders: AdminOrderSummary[]
  onOpen: (orderId: string) => void
}

/** Order list shared by the overview and the orders page: one card, one next step. */
export const OrderCards: FC<OrderCardsProps> = ({ label, orders, onOpen }) => {
  const { triggerRefresh, lastRefreshedAt } = useAdmin()
  const [busyId, setBusyId] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const advance = async (order: AdminOrderSummary) => {
    const step = getNextStep(order)
    if (!step || busyId) return
    if (step.target === 'collect') {
      onOpen(order.id)
      return
    }
    setBusyId(order.id)
    setError(null)
    try {
      await adminApi.post(`/orders/${order.id}/transition`, { target_status: step.target, expected_version: order.version })
      triggerRefresh()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Chưa cập nhật được đơn. Vui lòng thử lại.')
    } finally {
      setBusyId(null)
    }
  }

  return (
    <>
      {error && <p role="alert" className="admin-inline-warning mb-3">{error}</p>}
      <ul className="admin-card-grid" aria-label={label}>
        {orders.map((order) => {
          const step = getNextStep(order)
          const isDineIn = order.order_type === 'dine_in'
          const channel = isDineIn ? 'Tại bàn' : order.order_type === 'takeaway' ? 'Mang đi' : 'Giao hàng'
          const waited = Math.max(1, Math.floor((lastRefreshedAt.getTime() - Date.parse(order.created_at)) / 60_000))
          const isWaiting = ['pending', 'confirmed', 'preparing'].includes(order.status) && waited < 24 * 60
          return (
            <li key={order.id} className="admin-card">
              <div className="admin-card-top">
                <span className="admin-card-code">
                  {order.code} · {isWaiting ? `${waited} phút` : new Date(order.created_at).toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })}
                </span>
                <AdminBadge tone={ORDER_STATUS[order.status].tone}>{ORDER_STATUS[order.status].label}</AdminBadge>
              </div>
              <div className="admin-card-main !mt-1.5">
                <div>
                  <p className="admin-card-title">{isDineIn ? order.table_name_snapshot || 'Bàn không tên' : order.customer_name || 'Khách online'}</p>
                  <p className="admin-card-meta">{channel} · {order.item_count} món</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="admin-card-figure">{order.total_vnd.toLocaleString('vi-VN')} đ</p>
                  <p className="admin-card-meta">{PAYMENT_STATUS[order.payment_status].label}</p>
                </div>
              </div>
              <div className="admin-card-actions">
                <button type="button" onClick={() => onOpen(order.id)} className="elera-btn-secondary">Chi tiết</button>
                {step && (
                  <button type="button" disabled={busyId !== null} onClick={() => void advance(order)} className="elera-btn-primary">
                    {busyId === order.id ? 'Đang lưu...' : step.label}
                  </button>
                )}
              </div>
            </li>
          )
        })}
      </ul>
    </>
  )
}
