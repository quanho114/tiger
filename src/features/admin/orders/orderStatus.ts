import type { AdminTone } from '../components/AdminCard'
import type { AdminOrderSummary, OrderStatus, PaymentStatus } from '../types'

export const ORDER_STATUS: Record<OrderStatus, { label: string; tone: AdminTone }> = {
  pending: { label: 'Chờ nhận', tone: 'warning' },
  confirmed: { label: 'Đã nhận', tone: 'info' },
  preparing: { label: 'Đang nấu', tone: 'orange' },
  served: { label: 'Đã phục vụ', tone: 'success' },
  delivering: { label: 'Đang giao', tone: 'violet' },
  completed: { label: 'Hoàn tất', tone: 'neutral' },
  rejected: { label: 'Từ chối', tone: 'danger' },
  cancelled: { label: 'Đã hủy', tone: 'neutral' },
}

export const PAYMENT_STATUS: Record<PaymentStatus, { label: string; tone: AdminTone }> = {
  unpaid: { label: 'Chưa trả', tone: 'warning' },
  paid: { label: 'Đã trả', tone: 'success' },
  refunded: { label: 'Đã hoàn tiền', tone: 'danger' },
}

type NextStepOrder = Pick<AdminOrderSummary, 'status' | 'order_type' | 'payment_status'>

/** The single step that moves an order forward, mirroring the server's transition rules. */
export function getNextStep({ status, order_type, payment_status }: NextStepOrder): { label: string; target: OrderStatus | 'collect' } | null {
  if (status === 'pending') return { label: 'Nhận đơn', target: 'confirmed' }
  if (status === 'confirmed') return { label: 'Chuyển bếp', target: 'preparing' }
  if (status === 'preparing' && order_type === 'dine_in') return { label: 'Đã phục vụ', target: 'served' }
  if (status === 'preparing' && order_type === 'delivery') return { label: 'Bắt đầu giao', target: 'delivering' }
  if (status === 'preparing' || status === 'served' || status === 'delivering') {
    // The server refuses to complete an order that has not been paid.
    return payment_status === 'paid' ? { label: 'Hoàn thành', target: 'completed' } : { label: 'Thu tiền', target: 'collect' }
  }
  return null
}
