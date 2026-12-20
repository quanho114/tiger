import { useEffect, useState, type FC } from 'react'
import { Download } from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { useAdmin } from '../layout/AdminContext'
import { AdminLoading } from '../components/AdminLoading'
import { downloadCsv } from '../utils/downloadCsv'

interface Report {
  net_revenue: number
  received: number
  reversed: number
  payment_count: number
  cash: number
  bank_transfer: number
  daily: { day: string; revenue: number }[]
  by_order_type?: { order_type: string; order_count: number; revenue_vnd: number }[]
  top_items?: { item_name: string; quantity_sold: number; revenue_vnd: number }[]
}

const orderTypeLabel: Record<string, string> = { dine_in: 'Tại quán', delivery: 'Giao hàng', takeaway: 'Mang đi' }
const ranges = [['today', 'Hôm nay'], ['7days', '7 ngày qua'], ['month', 'Tháng này']] as const
const money = (value: number) => `${value.toLocaleString('vi-VN')}đ`

export const AdminReportsPage: FC = () => {
  const { refreshKey, triggerRefresh } = useAdmin()
  const [range, setRange] = useState<typeof ranges[number][0]>('today')
  const [data, setData] = useState<Report | null>(null)
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    let active = true
    setData(null)
    setError(null)
    void adminApi.get<Report>(`/reports?range=${range}`).then(res => {
      if (active) setData(res.data)
    }).catch(err => {
      if (active) setError(err instanceof Error ? err.message : 'Không thể tải báo cáo')
    })
    return () => { active = false }
  }, [range, refreshKey])
  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-slate-900">Báo cáo & doanh thu</h1>
          <p className="mt-1 max-w-xl text-sm text-slate-600">Theo ngày thanh toán, giờ Việt Nam. Thực thu đã trừ hoàn tiền và điều chỉnh.</p>
        </div>
        <button type="button" className="elera-btn-secondary min-h-11" disabled={!data || !data.daily.length} onClick={() => data && downloadCsv('bao-cao.csv', [['Ngày', 'Thực thu'], ...data.daily.map(d => [d.day, d.revenue])])}>
          <Download size={16} /> Xuất CSV
        </button>
      </div>
      <div role="group" aria-label="Khoảng thời gian báo cáo" className="grid max-w-sm grid-cols-3 gap-2">
        {ranges.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}
            className={`${range === value ? 'elera-btn-primary' : 'elera-btn-secondary'} min-h-11`}>{label}</button>
        ))}
      </div>
      {error ? <div role="alert" className="space-y-2 rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-800">
        <p>{error}</p><button type="button" className="elera-btn-secondary min-h-11" onClick={triggerRefresh}>Thử lại</button>
      </div> : !data ? <AdminLoading variant="block" label="Đang tải báo cáo..." /> : <>
        <dl aria-label="Tóm tắt thanh toán" className="grid grid-cols-2 gap-2 sm:grid-cols-3">
          {[
            ['Thực thu', money(data.net_revenue)], ['Tiền nhận', money(data.received)],
            ['Hoàn tiền / Điều chỉnh', money(data.reversed)], ['Lượt thanh toán', data.payment_count],
            ['Tiền mặt (ròng)', money(data.cash)], ['Chuyển khoản (ròng)', money(data.bank_transfer)],
          ].map(([label, value]) => <div key={label} className="min-w-0 rounded-xl border border-slate-200 bg-white p-3 sm:p-4">
            <dt className="text-xs text-slate-600">{label}</dt><dd className="mt-1 break-words text-lg font-bold tabular-nums sm:text-xl">{value}</dd>
          </div>)}
        </dl>
        <section className="bg-white border border-slate-200 rounded-xl p-4 sm:p-5">
          <h2 className="font-semibold mb-4">Thực thu theo ngày</h2>
          {data.daily.length === 0 ? <p className="text-slate-500 text-sm">Chưa có giao dịch thanh toán trong khoảng thời gian này.</p> :
            <table className="w-full text-sm"><thead><tr><th scope="col" className="text-left p-2">Ngày</th><th scope="col" className="text-right p-2">Thực thu</th></tr></thead>
              <tbody>{data.daily.map(d => <tr key={d.day} className="border-t border-slate-100"><td className="p-2">{d.day}</td><td className="text-right p-2 tabular-nums">{money(d.revenue)}</td></tr>)}</tbody>
            </table>}
        </section>
        <div className="grid gap-3 sm:grid-cols-2">
          {Boolean(data.by_order_type?.length) && <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="mb-3 font-semibold">Đơn đã thanh toán theo kênh</h2>
            <ul className="divide-y divide-slate-100">
              {data.by_order_type?.map(row => <li key={row.order_type} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <span>{orderTypeLabel[row.order_type] || row.order_type} <span className="text-xs text-slate-600">· {row.order_count} đơn</span></span>
                <span className="font-semibold tabular-nums">{money(row.revenue_vnd)}</span>
              </li>)}
            </ul>
          </section>}
          {Boolean(data.top_items?.length) && <section className="min-w-0 rounded-xl border border-slate-200 bg-white p-4">
            <h2 className="mb-3 font-semibold">Món bán nhiều</h2>
            <ul className="divide-y divide-slate-100">
              {data.top_items?.map(row => <li key={row.item_name} className="flex flex-wrap justify-between gap-2 py-2 text-sm">
                <span className="min-w-0 break-words">{row.item_name} <span className="text-xs text-slate-600">· {row.quantity_sold} phần</span></span>
                <span className="font-semibold tabular-nums">{money(row.revenue_vnd)}</span>
              </li>)}
            </ul>
          </section>}
        </div>
      </>}
    </div>
  )
}
