import { useState, useEffect, useMemo, type FC } from 'react'
import { Download, Search } from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { useAdmin } from '../layout/AdminContext'
import { ReceiptModal } from '../components/ReceiptModal'
import { AdminEmpty, AdminMoreFilters, AdminPageHeader } from '../components/AdminCard'
import { AdminLoading } from '../components/AdminLoading'
import type { AdminInvoiceItem } from '../types'
import { downloadCsv } from '../utils/downloadCsv'

const dateRanges = [
  ['today', 'Hôm nay'], ['yesterday', 'Hôm qua'], ['week', '7 ngày qua'],
] as const
type DateRange = typeof dateRanges[number][0]
const orderLabels = { dine_in: 'Tại quán', delivery: 'Giao hàng', takeaway: 'Mang đi' }
const paymentLabels: Record<string, string> = { cash: 'Tiền mặt', bank_transfer: 'Chuyển khoản' }
const money = (value: number) => `${value.toLocaleString('vi-VN')}đ`
const paidAtFormatter = new Intl.DateTimeFormat('vi-VN', {
  dateStyle: 'short', timeStyle: 'short', timeZone: 'Asia/Ho_Chi_Minh',
})

export const AdminInvoicesPage: FC = () => {
  const { refreshKey, triggerRefresh } = useAdmin()
  const [error, setError] = useState<string | null>(null)
  const [invoices, setInvoices] = useState<AdminInvoiceItem[]>([])
  const [isLoading, setIsLoading] = useState(true)
  const [searchTerm, setSearchTerm] = useState('')
  const [orderTypeFilter, setOrderTypeFilter] = useState('all')
  const [paymentFilter, setPaymentFilter] = useState('all')
  const [dateRange, setDateRange] = useState<DateRange>('today')
  const [loadedRange, setLoadedRange] = useState<DateRange | null>(null)
  const [selectedInvoice, setSelectedInvoice] = useState<AdminInvoiceItem | null>(null)

  useEffect(() => {
    let mounted = true
    async function loadInvoices() {
      try {
        setIsLoading(true)
        setError(null)
        const items: AdminInvoiceItem[] = []
        let more = true
        while (more && mounted) {
          const res = await adminApi.get<{ items: AdminInvoiceItem[]; has_more: boolean }>(`/invoices?range=${dateRange}&limit=100&offset=${items.length}`)
          items.push(...res.data.items)
          more = res.data.has_more && res.data.items.length > 0
        }
        if (mounted) {
          setInvoices(items)
          setLoadedRange(dateRange)
        }
      } catch (err) {
        if (mounted) {
          setInvoices([])
          setError(err instanceof Error ? err.message : 'Không thể tải hóa đơn')
        }
      } finally {
        if (mounted) setIsLoading(false)
      }
    }
    void loadInvoices()
    return () => { mounted = false }
  }, [refreshKey, dateRange])

  const filteredInvoices = useMemo(() => {
    const term = searchTerm.toLocaleLowerCase('vi').trim()
    return invoices.filter(invoice => (
      (orderTypeFilter === 'all' || invoice.order_type === orderTypeFilter) &&
      (paymentFilter === 'all' || invoice.payment_method === paymentFilter) &&
      (!term || [invoice.code, invoice.table_name, invoice.customer_name, invoice.customer_phone]
        .some(value => value?.toLocaleLowerCase('vi').includes(term)))
    ))
  }, [invoices, orderTypeFilter, paymentFilter, searchTerm])

  const total = filteredInvoices.reduce((sum, invoice) => sum + invoice.total_vnd, 0)
  const totals = [
    ['Số hóa đơn', filteredInvoices.length], ['Tổng tiền hóa đơn', money(total)],
    ...Object.entries(paymentLabels).map(([method, label]) => [label, money(filteredInvoices.reduce((sum, invoice) => sum + (invoice.payment_method === method ? invoice.total_vnd : 0), 0))]),
  ]

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <AdminPageHeader title="Hóa đơn" description="Tra cứu và in lại phiếu thanh toán.">
        <button type="button" className="elera-btn-secondary min-h-11" disabled={loadedRange !== dateRange || Boolean(error) || filteredInvoices.length === 0}
          onClick={() => downloadCsv('hoa-don.csv', [['Mã đơn', 'Thanh toán lúc', 'Phương thức', 'Tổng tiền'], ...filteredInvoices.map(invoice => [invoice.code, invoice.paid_at, paymentLabels[invoice.payment_method] || invoice.payment_method, invoice.total_vnd])])}>
          <Download size={17} aria-hidden="true" /> Xuất CSV
        </button>
      </AdminPageHeader>

      <div className="space-y-3">
        <div role="group" aria-label="Khoảng thời gian hóa đơn" className="elera-scope-tabs sm:max-w-sm">
          {dateRanges.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={dateRange === value}
              onClick={() => setDateRange(value)} className={`elera-pill-scope ${dateRange === value ? 'selected' : ''}`}>
              {label}
            </button>
          ))}
        </div>
        <label className="relative block">
          <span className="sr-only">Tìm hóa đơn</span>
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input type="search" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Mã đơn, bàn, tên khách hoặc SĐT" className="elera-input min-h-11 w-full !pl-9" />
        </label>
        <AdminMoreFilters active={orderTypeFilter !== 'all' || paymentFilter !== 'all'}>
        <div className="grid grid-cols-2 gap-3">
          <div className="min-w-0 text-sm font-medium text-slate-700">
            <label htmlFor="invoice-order-type">Hình thức</label>
            <select id="invoice-order-type" value={orderTypeFilter} onChange={e => setOrderTypeFilter(e.target.value)} className="elera-select mt-1 block min-h-11 w-full">
              <option value="all">Tất cả</option>
              {Object.entries(orderLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
          <div className="min-w-0 text-sm font-medium text-slate-700">
            <label htmlFor="invoice-payment">Thanh toán</label>
            <select id="invoice-payment" value={paymentFilter} onChange={e => setPaymentFilter(e.target.value)} className="elera-select mt-1 block min-h-11 w-full">
              <option value="all">Tất cả</option>
              {Object.entries(paymentLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
          </div>
        </div>
        </AdminMoreFilters>
      </div>

      {error ? <div role="alert" className="space-y-2 rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
        <p>{error}</p><button type="button" className="elera-btn-secondary min-h-11" onClick={triggerRefresh}>Thử lại</button>
      </div> : loadedRange !== dateRange ? <AdminLoading variant="block" label="Đang tải hóa đơn..." /> : <>
        <dl className="admin-metrics [--metric-columns:2] lg:[--metric-columns:4]" aria-label="Tổng hóa đơn theo bộ lọc">
          {totals.map(([label, value]) => <div key={label}>
            <dt className="admin-metric-label">{label}</dt>
            <dd className="admin-metric-value">{value}</dd>
          </div>)}
        </dl>
        {filteredInvoices.length === 0 ? <div className="admin-panel"><AdminEmpty title="Không có hóa đơn phù hợp." hint="Thử đổi khoảng thời gian hoặc bộ lọc." /></div> : <ul className="admin-panel admin-rows" aria-label="Danh sách hóa đơn" aria-busy={isLoading}>
          {filteredInvoices.map(invoice => (
            <li key={invoice.id} className="admin-row">
              <div className="admin-row-main">
                <p className="admin-row-title">{invoice.customer_name || invoice.table_name || 'Khách lẻ'} · {money(invoice.total_vnd)}</p>
                <p className="admin-row-meta">{invoice.code} · {paidAtFormatter.format(new Date(invoice.paid_at))} · {paymentLabels[invoice.payment_method] || 'Chưa ghi nhận'}</p>
              </div>
              <button type="button" aria-label={`Xem hóa đơn ${invoice.code}`} className="elera-btn-secondary" onClick={() => setSelectedInvoice(invoice)}>Xem</button>
            </li>
          ))}
        </ul>}
      </>}
      <ReceiptModal isOpen={Boolean(selectedInvoice)} invoice={selectedInvoice} onClose={() => setSelectedInvoice(null)} />
    </div>
  )
}
