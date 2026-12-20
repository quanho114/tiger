import { useState, useEffect, useMemo, type FC } from 'react'
import { CreditCard, Download, FileText, Search } from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { useAdmin } from '../layout/AdminContext'
import { ReceiptModal } from '../components/ReceiptModal'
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
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Hóa đơn</h1>
          <p className="mt-1 text-sm text-slate-600">Tra cứu và in lại phiếu thanh toán.</p>
        </div>
        <button type="button" className="elera-btn-secondary min-h-11" disabled={loadedRange !== dateRange || Boolean(error) || filteredInvoices.length === 0}
          onClick={() => downloadCsv('hoa-don.csv', [['Mã đơn', 'Thanh toán lúc', 'Phương thức', 'Tổng tiền'], ...filteredInvoices.map(invoice => [invoice.code, invoice.paid_at, paymentLabels[invoice.payment_method] || invoice.payment_method, invoice.total_vnd])])}>
          <Download size={17} aria-hidden="true" /> Xuất CSV
        </button>
      </div>

      <div className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
        <div role="group" aria-label="Khoảng thời gian hóa đơn" className="grid grid-cols-3 gap-2 sm:max-w-sm">
          {dateRanges.map(([value, label]) => (
            <button key={value} type="button" aria-pressed={dateRange === value}
              onClick={() => setDateRange(value)} className={`${dateRange === value ? 'elera-btn-primary' : 'elera-btn-secondary'} min-h-11`}>
              {label}
            </button>
          ))}
        </div>
        <label className="relative block">
          <span className="sr-only">Tìm hóa đơn</span>
          <Search size={16} aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-slate-500" />
          <input type="search" value={searchTerm} onChange={e => setSearchTerm(e.target.value)} placeholder="Mã đơn, bàn, tên khách hoặc SĐT" className="elera-input min-h-11 w-full !pl-9" />
        </label>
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
      </div>

      {error ? <div role="alert" className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        <p>{error}</p><button type="button" className="elera-btn-secondary min-h-11" onClick={triggerRefresh}>Thử lại</button>
      </div> : loadedRange !== dateRange ? <AdminLoading variant="block" label="Đang tải hóa đơn..." /> : <>
        <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4" aria-label="Tổng hóa đơn theo bộ lọc">
          {totals.map(([label, value]) => <div key={label} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3">
            <dt className="text-xs text-slate-600">{label}</dt>
            <dd className="mt-1 break-words text-lg font-bold tabular-nums text-slate-900">{value}</dd>
          </div>)}
        </dl>
        {filteredInvoices.length === 0 ? <div className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-slate-600">
          <FileText size={24} aria-hidden="true" className="mx-auto mb-2" />
          <p className="text-sm">Không có hóa đơn phù hợp.</p>
        </div> : <ul className="grid gap-3 sm:grid-cols-2" aria-label="Danh sách hóa đơn" aria-busy={isLoading}>
          {filteredInvoices.map(invoice => (
            <li key={invoice.id} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="break-all text-sm font-semibold text-slate-900">{invoice.code}</p>
                  <p className="mt-1 text-xs text-slate-600">{paidAtFormatter.format(new Date(invoice.paid_at))}</p>
                </div>
                <p className="text-base font-bold tabular-nums text-slate-900">{money(invoice.total_vnd)}</p>
              </div>
              <p className="mt-3 break-words text-sm text-slate-800">{invoice.customer_name || invoice.table_name || 'Khách lẻ'}</p>
              {invoice.customer_phone && <p className="mt-0.5 text-xs text-slate-600">{invoice.customer_phone}</p>}
              <p className="mt-1 break-words text-xs text-slate-600">{orderLabels[invoice.order_type]}{invoice.customer_name && invoice.table_name ? ` · ${invoice.table_name}` : ''} · {invoice.items.reduce((sum, item) => sum + item.quantity, 0)} món</p>
              {invoice.cashier_name && <p className="mt-1 break-words text-xs text-slate-600">Thu ngân {invoice.cashier_name}</p>}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                <span className="inline-flex items-center gap-1.5 text-xs text-slate-700"><CreditCard size={15} aria-hidden="true" /> {paymentLabels[invoice.payment_method] || 'Chưa ghi nhận'}</span>
                <button type="button" aria-label={`Xem hóa đơn ${invoice.code}`} className="elera-btn-secondary min-h-11" onClick={() => setSelectedInvoice(invoice)}>Xem hóa đơn</button>
              </div>
            </li>
          ))}
        </ul>}
      </>}
      <ReceiptModal isOpen={Boolean(selectedInvoice)} invoice={selectedInvoice} onClose={() => setSelectedInvoice(null)} />
    </div>
  )
}
