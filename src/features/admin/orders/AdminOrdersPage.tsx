import type { FC } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Clock,
  CheckCircle2,
  ChefHat,
  Armchair,
  Truck,
  XCircle,
  Eye,
  RefreshCw,
  Plus,
  Search,
  X,
} from 'lucide-react'
import { useAdminOrders } from './useAdminOrders'
import { useAdmin } from '../layout/AdminContext'
import { AdminCreateOrder } from './AdminCreateOrder'
import { AdminOrderDetailModal } from './AdminOrderDetailModal'
import { AdminLoading } from '../components/AdminLoading'
import type { OrderStatus, OrderType } from '../types'

export const AdminOrdersPage: FC = () => {
  const { refreshKey, triggerRefresh } = useAdmin()
  const [searchParams, setSearchParams] = useSearchParams()

  const parsedPage = Number(searchParams.get('page'))
  const page = Number.isSafeInteger(parsedPage) && parsedPage >= 0 ? parsedPage : 0

  // Selected order for modal
  const search = searchParams.get('q') || ''
  const selectedOrderId = searchParams.get('orderId')
  const typeFilter = (searchParams.get('type') as OrderType | 'all') || 'all'
  const statusFilter = (searchParams.get('status') as OrderStatus | 'all') || 'all'
  const createTypeParam = searchParams.get('createType') || searchParams.get('type')
  const initialCreateType: OrderType =
    createTypeParam === 'delivery' || createTypeParam === 'takeaway' ? createTypeParam : 'dine_in'

  const { orders, total, isLoading, hasLoaded, error, loadOrders } = useAdminOrders(
    { type: typeFilter, status: statusFilter, search, page },
    refreshKey,
  )

  const setType = (type: OrderType | 'all') => {
    const newParams = new URLSearchParams(searchParams)
    newParams.delete('page')
    if (type === 'all') {
      newParams.delete('type')
    } else {
      newParams.set('type', type)
    }
    setSearchParams(newParams)
  }

  const setStatus = (status: OrderStatus | 'all') => {
    const newParams = new URLSearchParams(searchParams)
    newParams.delete('page')
    if (status === 'all') {
      newParams.delete('status')
    } else {
      newParams.set('status', status)
    }
    setSearchParams(newParams)
  }

  const openOrderDetail = (orderId: string) => {
    const newParams = new URLSearchParams(searchParams)
    newParams.set('orderId', orderId)
    setSearchParams(newParams)
  }

  const closeOrderDetail = () => {
    const newParams = new URLSearchParams(searchParams)
    newParams.delete('orderId')
    setSearchParams(newParams)
  }

  const statusBadge = (status: OrderStatus) => {
    switch (status) {
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 bg-[#faf1dc] text-[#a06b00] border border-[#f2deae] px-2 py-0.5 rounded-full font-medium text-[11px]">
            <Clock className="w-3 h-3 text-[#b57a0b]" />
            <span>Chờ nhận</span>
          </span>
        )
      case 'confirmed':
        return (
          <span className="inline-flex items-center gap-1 bg-[#e8f2fe] text-[#1e60d5] border border-[#c8e0fc] px-2 py-0.5 rounded-full font-medium text-[11px]">
            <CheckCircle2 className="w-3 h-3 text-[#1e60d5]" />
            <span>Đã nhận</span>
          </span>
        )
      case 'preparing':
        return (
          <span className="inline-flex items-center gap-1 bg-[#fff7ed] text-[#c2410c] border border-[#fed7aa] px-2 py-0.5 rounded-full font-medium text-[11px]">
            <ChefHat className="w-3 h-3 text-[#ea580c]" />
            <span>Đang nấu</span>
          </span>
        )
      case 'served':
        return (
          <span className="inline-flex items-center gap-1 bg-[#e4f7c6] text-[#3e6300] border border-[#c4e899] px-2 py-0.5 rounded-full font-medium text-[11px]">
            <Armchair className="w-3 h-3 text-[#3e6300]" />
            <span>Đã ra bàn</span>
          </span>
        )
      case 'delivering':
        return (
          <span className="inline-flex items-center gap-1 bg-[#f3e8ff] text-[#7e22ce] border border-[#e1c5fc] px-2 py-0.5 rounded-full font-medium text-[11px]">
            <Truck className="w-3 h-3 text-[#7e22ce]" />
            <span>Đang ship</span>
          </span>
        )
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1 bg-[#e4f7c6] text-[#24541c] border border-[#7cd56e]/50 px-2 py-0.5 rounded-full font-bold text-[11px]">
            Hoàn tất
          </span>
        )
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 bg-[#fceae6] text-[#d93826] border border-[#f5c6c0] px-2 py-0.5 rounded-full font-medium text-[11px]">
            <XCircle className="w-3 h-3" />
            <span>Từ chối</span>
          </span>
        )
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1 bg-[#edece9] text-[#787979] border border-[#e2e3e3] px-2 py-0.5 rounded-full font-medium text-[11px]">
            Đã hủy
          </span>
        )
    }
  }

  return (
    <div className="space-y-4 max-w-5xl mx-auto">
      {/* Page Title & Counter */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight text-[#171a17]">
            Hàng đợi đơn hàng
          </h1>
          <p className="text-sm text-[#5c5e63] mt-1">{total} đơn theo bộ lọc</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => {
              const next = new URLSearchParams(searchParams)
              next.set('action', 'new')
              setSearchParams(next)
            }}
            className="elera-btn-primary gap-1.5 shadow-xs flex-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Tạo đơn mới</span>
          </button>
          <button
            type="button"
            onClick={triggerRefresh}
            disabled={isLoading}
            className="elera-icon-btn shadow-2xs"
            title="Làm mới danh sách"
            aria-label="Làm mới danh sách"
          >
            <RefreshCw className={`w-4 h-4 ${isLoading ? 'animate-spin text-[#7cd56e]' : ''}`} />
          </button>
        </div>
      </div>

      {/* Filter Toolbar (Elera Style) */}
      <div className="bg-white border border-[#e2e3e3] rounded-2xl p-4 shadow-sm space-y-3">
        {search && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[#e4f7c6]/45 border border-[#7cd56e]/50 text-xs text-[#171a17]">
            <div className="flex items-center gap-2 min-w-0">
              <Search className="w-3.5 h-3.5 text-[#2e5b15] shrink-0" />
              <span className="truncate">
                Đang lọc theo từ khóa: <strong className="font-semibold">"{search}"</strong>
              </span>
            </div>
            <button
              type="button"
              onClick={() => {
                const next = new URLSearchParams(searchParams)
                next.delete('q')
                next.delete('page')
                setSearchParams(next)
              }}
              className="inline-flex items-center gap-1 text-[11px] font-semibold text-[#2e5b15] hover:underline shrink-0"
            >
              <X className="w-3.5 h-3.5" />
              <span>Xóa lọc</span>
            </button>
          </div>
        )}
        {/* Type Filter (Scope Tabs) */}
        <div className="space-y-2" role="group" aria-label="Kênh bán">
          <p className="text-xs font-semibold text-[#5c5e63]">Kênh bán</p>
          <div className="elera-scope-tabs flex-wrap">
            {[
              { key: 'all', label: 'Tất cả' },
              { key: 'dine_in', label: 'Tại bàn' },
              { key: 'delivery', label: 'Giao hàng' },
              { key: 'takeaway', label: 'Mang đi' },
            ].map((item) => (
              <button
                key={item.key}
                type="button"
                aria-pressed={typeFilter === item.key}
                onClick={() => setType(item.key as OrderType | 'all')}
                className={`elera-pill-scope min-h-11 ${typeFilter === item.key ? 'selected' : ''}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        {/* Status Filter (Filter Chips) */}
        <div className="flex flex-wrap items-center gap-1.5 pt-3 border-t border-[#e2e3e3]" role="group" aria-label="Trạng thái đơn">
          <p className="basis-full text-xs font-semibold text-[#5c5e63] mb-1">Trạng thái</p>
          {[
            { key: 'all', label: 'Tất cả' },
            { key: 'pending', label: 'Chờ xử lý' },
            { key: 'confirmed', label: 'Đã nhận' },
            { key: 'preparing', label: 'Đang nấu' },
            { key: 'served', label: 'Đã phục vụ' },
            { key: 'delivering', label: 'Đang ship' },
            { key: 'completed', label: 'Hoàn thành' },
            { key: 'rejected', label: 'Từ chối' },
            { key: 'cancelled', label: 'Đã hủy' },
          ].map((item) => (
            <button
              key={item.key}
              type="button"
              aria-pressed={statusFilter === item.key}
              onClick={() => setStatus(item.key as OrderStatus | 'all')}
              className={`elera-filter-chip min-h-11 ${statusFilter === item.key ? 'selected' : ''}`}
            >
              <span>{item.label}</span>
            </button>
          ))}
        </div>
      </div>

      <section aria-label="Danh sách đơn hàng" aria-busy={isLoading}>
        {!hasLoaded ? (
          <AdminLoading variant="block" label="Đang tải hàng đợi đơn hàng..." />
        ) : error ? (
          <div className="py-12 px-4 text-center">
            <p className="text-xs text-rose-600 mb-3">{error}</p>
            <button
              type="button"
              onClick={loadOrders}
              className="elera-btn-secondary text-xs"
            >
              Tải lại
            </button>
          </div>
        ) : orders.length === 0 ? (
          <div className="py-16 text-center text-[#787979]">
            <p className="text-xs font-medium">Không tìm thấy đơn hàng nào phù hợp với bộ lọc</p>
          </div>
        ) : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {orders.map((order) => {
              const isDineIn = order.order_type === 'dine_in'
              const customer = isDineIn ? order.table_name_snapshot || 'Bàn không tên' : order.customer_name || 'Khách online'
              const channel = isDineIn ? 'Tại bàn' : order.order_type === 'takeaway' ? 'Mang đi' : 'Giao hàng'
              return (
                <li key={order.id} className="grid min-w-0 gap-3 rounded-2xl border border-[#e2e3e3] bg-white p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-sm font-bold text-[#171a17] break-all">{order.code}</span>
                    {statusBadge(order.status)}
                  </div>
                  <div className="flex flex-wrap justify-between gap-3 text-sm">
                    <div className="min-w-0 text-[#171a17]">
                      <p className="font-medium wrap-anywhere">{customer}</p>
                      {!isDineIn && order.customer_phone && <p className="text-xs text-[#5c5e63]">{order.customer_phone}</p>}
                    </div>
                    <div>
                      <p className="font-semibold tabular-nums text-[#171a17]">{order.total_vnd.toLocaleString('vi-VN')} đ</p>
                      <p className="text-xs text-[#5c5e63]">
                        {order.payment_status === 'paid' ? 'Đã trả' : order.payment_status === 'refunded' ? 'Đã hoàn tiền' : 'Chưa trả'}
                      </p>
                    </div>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 border-t border-[#e2e3e3] pt-3">
                    <p className="text-xs text-[#5c5e63]">
                      {channel} · {order.item_count} món · {new Date(order.created_at).toLocaleTimeString('vi-VN', {
                        hour: '2-digit', minute: '2-digit',
                      })}
                    </p>
                    <button type="button" onClick={() => openOrderDetail(order.id)} className="elera-btn-secondary min-h-11">
                      <Eye className="w-4 h-4" aria-hidden="true" /> Chi tiết
                    </button>
                  </div>
                </li>
              )
            })}
          </ul>
        )}
      </section>

      <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>{total} đơn · Trang {page + 1}</span>
        <div className="flex gap-2">{[-1, 1].map(delta => <button key={delta} className="elera-btn-secondary" disabled={isLoading || (delta < 0 ? page === 0 : (page + 1) * 50 >= total)} onClick={() => {
          const next = new URLSearchParams(searchParams); next.set('page', String(page + delta)); setSearchParams(next)
        }}>{delta < 0 ? 'Trang trước' : 'Trang sau'}</button>)}</div>
      </div>
      {searchParams.get('action') === 'new' && <AdminCreateOrder initialType={initialCreateType} onClose={() => {
        const next = new URLSearchParams(searchParams); next.delete('action'); next.delete('createType'); setSearchParams(next)
      }} onCreated={id => {
        const next = new URLSearchParams(searchParams); next.delete('action'); next.delete('createType'); next.set('orderId', id); setSearchParams(next); triggerRefresh()
      }} />}
      {/* Order Detail Modal */}
      {selectedOrderId && (
        <AdminOrderDetailModal
          key={selectedOrderId}
          orderId={selectedOrderId}
          onClose={closeOrderDetail}
          onOrderUpdated={triggerRefresh}
        />
      )}
    </div>
  )
}
