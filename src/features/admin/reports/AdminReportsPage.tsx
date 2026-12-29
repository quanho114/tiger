import { useEffect, useState, type FC } from 'react'
import { Download } from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { useAdmin } from '../layout/AdminContext'
import { AdminEmpty, AdminPageHeader } from '../components/AdminCard'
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
  const peak = Math.max(1, ...(data?.daily.map(d => d.revenue) ?? []))
  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <AdminPageHeader title="Báo cáo & doanh thu" description="Theo ngày thanh toán, giờ Việt Nam. Thực thu đã trừ hoàn tiền và điều chỉnh.">
        <button type="button" className="elera-btn-secondary min-h-11" disabled={!data || !data.daily.length} onClick={() => data && downloadCsv('bao-cao.csv', [['Ngày', 'Thực thu'], ...data.daily.map(d => [d.day, d.revenue])])}>
          <Download size={16} /> Xuất CSV
        </button>
      </AdminPageHeader>
      <div role="group" aria-label="Khoảng thời gian báo cáo" className="elera-scope-tabs sm:max-w-sm">
        {ranges.map(([value, label]) => (
          <button key={value} type="button" aria-pressed={range === value} onClick={() => setRange(value)}
            className={`elera-pill-scope ${range === value ? 'selected' : ''}`}>{label}</button>
        ))}
      </div>
      {error ? <div role="alert" className="space-y-2 rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
        <p>{error}</p><button type="button" className="elera-btn-secondary min-h-11" onClick={triggerRefresh}>Thử lại</button>
      </div> : !data ? <AdminLoading variant="block" label="Đang tải báo cáo..." /> : <>
        <dl aria-label="Tóm tắt thanh toán" className="admin-metrics [--metric-columns:3]">
          {[
            ['Thực thu', money(data.net_revenue)], ['Tiền nhận', money(data.received)],
            ['Hoàn tiền / Điều chỉnh', money(data.reversed)], ['Lượt thanh toán', data.payment_count],
            ['Tiền mặt (ròng)', money(data.cash)], ['Chuyển khoản (ròng)', money(data.bank_transfer)],
          ].map(([label, value], index) => <div key={label} className={index === 0 ? 'admin-metric-lead' : index === 5 ? 'max-md:col-span-2' : ''}>
            <dt className="admin-metric-label">{label}</dt><dd className="admin-metric-value">{value}</dd>
          </div>)}
        </dl>
        <section className="admin-panel">
          <div className="admin-panel-head"><h2>Thực thu theo ngày</h2></div>
          {data.daily.length === 0 ? <AdminEmpty title="Chưa có giao dịch" hint="Chưa có giao dịch thanh toán trong khoảng thời gian này." /> :
            <div className="admin-panel-body">
              <table className="w-full text-sm">
                <thead><tr><th scope="col" className="pb-2 text-left">Ngày</th><th scope="col" className="hidden w-1/2 sm:table-cell" aria-hidden="true" /><th scope="col" className="pb-2 text-right">Thực thu</th></tr></thead>
                <tbody>{data.daily.map(d => <tr key={d.day} className="border-t border-(--stroke)">
                  <td className="py-3 text-(--ink-secondary)">{d.day}</td>
                  <td className="hidden px-4 sm:table-cell" aria-hidden="true">
                    <span className="block h-2 rounded-r-full bg-(--accent)" style={{ width: `${Math.max(0, d.revenue / peak) * 100}%` }} />
                  </td>
                  <td className="py-3 text-right font-semibold">{money(d.revenue)}</td>
                </tr>)}</tbody>
              </table>
            </div>}
        </section>
        <div className="grid items-start gap-5 md:grid-cols-2">
          {Boolean(data.by_order_type?.length) && <section className="admin-panel">
            <div className="admin-panel-head"><h2>Đơn đã thanh toán theo kênh</h2></div>
            <ul className="admin-rows">
              {data.by_order_type?.map(row => <li key={row.order_type} className="admin-row">
                <div className="admin-row-main">
                  <p className="admin-row-title">{orderTypeLabel[row.order_type] || row.order_type}</p>
                  <p className="admin-row-meta">{row.order_count} đơn</p>
                </div>
                <span className="text-[15px] font-semibold">{money(row.revenue_vnd)}</span>
              </li>)}
            </ul>
          </section>}
          {Boolean(data.top_items?.length) && <section className="admin-panel">
            <div className="admin-panel-head"><h2>Món bán nhiều</h2></div>
            <ol className="admin-rows">
              {data.top_items?.map((row, index) => <li key={row.item_name} className="admin-row">
                <span className="w-4 shrink-0 text-sm text-(--muted)" aria-hidden="true">{index + 1}</span>
                <div className="admin-row-main">
                  <p className="admin-row-title">{row.item_name}</p>
                  <p className="admin-row-meta">{row.quantity_sold} phần</p>
                </div>
                <span className="text-[15px] font-semibold">{money(row.revenue_vnd)}</span>
              </li>)}
            </ol>
          </section>}
        </div>
      </>}
    </div>
  )
}
