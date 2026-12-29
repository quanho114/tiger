import type { FC } from 'react'
import { useSearchParams } from 'react-router-dom'
import { Plus, RefreshCw, X } from 'lucide-react'
import { useAdminOrders } from './useAdminOrders'
import { useAdmin } from '../layout/AdminContext'
import { AdminCreateOrder } from './AdminCreateOrder'
import { AdminOrderDetailModal } from './AdminOrderDetailModal'
import { AdminEmpty, AdminMoreFilters, AdminPageHeader } from '../components/AdminCard'
import { OrderCards } from './OrderCards'
import { ORDER_STATUS } from './orderStatus'
import { AdminLoading } from '../components/AdminLoading'
import type { OrderStatus, OrderType } from '../types'

type StatusFilter = OrderStatus | 'all' | 'actionable'

const MAIN_STATUSES: { key: StatusFilter; label: string }[] = [
  { key: 'actionable', label: 'Cần làm' },
  { key: 'served', label: 'Đã phục vụ' },
  { key: 'delivering', label: 'Đang giao' },
  { key: 'completed', label: 'Hoàn tất' },
  { key: 'all', label: 'Tất cả' },
]
const OTHER_STATUSES: OrderStatus[] = ['pending', 'confirmed', 'preparing', 'rejected', 'cancelled']
const CHANNELS: { key: OrderType | 'all'; label: string }[] = [
  { key: 'all', label: 'Tất cả' },
  { key: 'dine_in', label: 'Tại bàn' },
  { key: 'delivery', label: 'Giao hàng' },
  { key: 'takeaway', label: 'Mang đi' },
]

export const AdminOrdersPage: FC = () => {
  const { refreshKey, triggerRefresh } = useAdmin()
  const [searchParams, setSearchParams] = useSearchParams()

  const parsedPage = Number(searchParams.get('page'))
  const page = Number.isSafeInteger(parsedPage) && parsedPage >= 0 ? parsedPage : 0

  // Selected order for modal
  const search = searchParams.get('q') || ''
  const selectedOrderId = searchParams.get('orderId')
  const typeFilter = (searchParams.get('type') as OrderType | 'all') || 'all'
  // A search looks through every order; otherwise start from the work that is left.
  const defaultStatus: StatusFilter = search ? 'all' : 'actionable'
  const statusFilter = (searchParams.get('status') as StatusFilter) || defaultStatus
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

  const setStatus = (status: StatusFilter) => {
    const newParams = new URLSearchParams(searchParams)
    newParams.delete('page')
    if (status === defaultStatus) {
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

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <AdminPageHeader title="Hàng đợi đơn hàng" description={`${total} đơn`}>
        <button
          type="button"
          onClick={() => {
            const next = new URLSearchParams(searchParams)
            next.set('action', 'new')
            setSearchParams(next)
          }}
          className="elera-btn-primary admin-page-create md:!hidden"
        >
          <Plus className="size-4" aria-hidden="true" /> Tạo đơn mới
        </button>
        <button type="button" onClick={triggerRefresh} disabled={isLoading} className="elera-icon-btn md:!hidden" title="Làm mới danh sách" aria-label="Làm mới danh sách">
          <RefreshCw className={`size-[18px] ${isLoading ? 'animate-spin' : ''}`} />
        </button>
      </AdminPageHeader>

      <div className="space-y-3">
        {search && (
          <div className="flex items-center justify-between gap-2 rounded-[10px] bg-(--accent-soft) py-1 pr-1 pl-3.5 text-sm text-(--accent)">
            <span className="min-w-0 truncate">Đang lọc theo từ khóa: <strong className="font-semibold">"{search}"</strong></span>
            <button
              type="button"
              onClick={() => {
                const next = new URLSearchParams(searchParams)
                next.delete('q')
                next.delete('page')
                setSearchParams(next)
              }}
              className="elera-btn-quiet shrink-0"
            >
              <X className="size-4" aria-hidden="true" /> Xóa lọc
            </button>
          </div>
        )}
        <div className="admin-chip-row" role="group" aria-label="Trạng thái đơn">
          {MAIN_STATUSES.map((item) => (
            <button key={item.key} type="button" aria-pressed={statusFilter === item.key} onClick={() => setStatus(item.key)}
              className={`elera-filter-chip ${statusFilter === item.key ? 'selected' : ''}`}>
              {item.label}
            </button>
          ))}
        </div>
        <AdminMoreFilters active={typeFilter !== 'all' || OTHER_STATUSES.includes(statusFilter as OrderStatus)}>
          <div className="admin-chip-row" role="group" aria-label="Kênh bán">
            {CHANNELS.map((item) => (
              <button key={item.key} type="button" aria-pressed={typeFilter === item.key} onClick={() => setType(item.key)}
                className={`elera-filter-chip ${typeFilter === item.key ? 'selected' : ''}`}>
                {item.label}
              </button>
            ))}
          </div>
          <div className="admin-chip-row" role="group" aria-label="Trạng thái khác">
            {OTHER_STATUSES.map((key) => (
              <button key={key} type="button" aria-pressed={statusFilter === key} onClick={() => setStatus(key)}
                className={`elera-filter-chip ${statusFilter === key ? 'selected' : ''}`}>
                {ORDER_STATUS[key].label}
              </button>
            ))}
          </div>
        </AdminMoreFilters>
      </div>

      <section aria-label="Danh sách đơn hàng" aria-busy={isLoading}>
        {!hasLoaded ? (
          <AdminLoading variant="block" label="Đang tải hàng đợi đơn hàng..." />
        ) : error ? (
          <div className="admin-panel p-8 text-center">
            <p role="alert" className="mb-4 text-sm text-rose-700">{error}</p>
            <button type="button" onClick={loadOrders} className="elera-btn-secondary">Tải lại</button>
          </div>
        ) : orders.length === 0 ? (
          <div className="admin-panel">{statusFilter === 'actionable' && typeFilter === 'all'
            ? <AdminEmpty title="Đã xử lý hết đơn" hint="Đơn mới sẽ tự động xuất hiện tại đây." />
            : <AdminEmpty title="Không có đơn phù hợp" hint="Thử chọn trạng thái khác." />}</div>
        ) : (
          <OrderCards label="Đơn hàng" orders={orders} onOpen={openOrderDetail} />
        )}
      </section>

      {(page > 0 || total > 50) && <div className="flex flex-wrap items-center justify-between gap-2 text-sm">
        <span>{total} đơn · Trang {page + 1}</span>
        <div className="flex gap-2">{[-1, 1].map(delta => <button key={delta} className="elera-btn-secondary" disabled={isLoading || (delta < 0 ? page === 0 : (page + 1) * 50 >= total)} onClick={() => {
          const next = new URLSearchParams(searchParams); next.set('page', String(page + delta)); setSearchParams(next)
        }}>{delta < 0 ? 'Trang trước' : 'Trang sau'}</button>)}</div>
      </div>}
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
