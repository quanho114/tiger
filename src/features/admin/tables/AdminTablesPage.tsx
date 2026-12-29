import { useState, useEffect, useCallback, useRef, type FC } from 'react'
import { Link } from 'react-router-dom'
import QRCode from 'qrcode'
import { adminApi } from '@/shared/lib/api/client'
import { ApiError } from '@/shared/lib/api/types'
import { useAdmin } from '../layout/AdminContext'
import type { AdminTableItem, AdminSeatingArea, TableVisitDetail, PaymentMethod } from '../types'
import { Ellipsis, Plus, X } from 'lucide-react'
import { ORDER_STATUS, PAYMENT_STATUS } from '../orders/orderStatus'
import { AdminBadge, AdminEmpty, AdminPageHeader } from '../components/AdminCard'
import { AdminLoading } from '../components/AdminLoading'

interface QrTentCardModalState {
  tableName: string
  tableCode: string
  qrUrl: string
  qrDataUrl: string
  isOneTimeToken: boolean
}

export const AdminTablesPage: FC = () => {
  const { refreshKey, triggerRefresh } = useAdmin()
  const [tables, setTables] = useState<AdminTableItem[]>([])
  const [tableView, setTableView] = useState<'all' | 'open' | 'empty' | 'inactive'>('all')
  const [seatingAreas, setSeatingAreas] = useState<AdminSeatingArea[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [dialogError, setDialogError] = useState<string | null>(null)
  const [staleTable, setStaleTable] = useState(false)
  const [optionsTableId, setOptionsTableId] = useState<string | null>(null)
  const [actionLoadingId, setActionLoadingId] = useState<string | null>(null)
  const tableRequest = useRef(0)
  const visitRequest = useRef(0)
  const printCard = useRef<HTMLDivElement>(null)

  // Settle Visit Modal
  const [selectedVisitTable, setSelectedVisitTable] = useState<AdminTableItem | null>(null)
  const [visitDetail, setVisitDetail] = useState<TableVisitDetail | null>(null)
  const [isLoadingVisit, setIsLoadingVisit] = useState<boolean>(false)
  const [visitError, setVisitError] = useState<string | null>(null)
  const [visitSuccess, setVisitSuccess] = useState<string | null>(null)
  const [settleMethod, setSettleMethod] = useState<PaymentMethod>('cash')
  const [isSettling, setIsSettling] = useState<boolean>(false)
  const [isClosingVisit, setIsClosingVisit] = useState<boolean>(false)

  // QR Tent Card Modal
  const [tentCardModal, setTentCardModal] = useState<QrTentCardModalState | null>(null)

  // Rotate QR confirmation modal
  const [rotateConfirmTable, setRotateConfirmTable] = useState<AdminTableItem | null>(null)
  const [isRotating, setIsRotating] = useState<boolean>(false)

  // Create Table Modal
  const [isCreateModalOpen, setIsCreateModalOpen] = useState<boolean>(false)
  const [newTableCode, setNewTableCode] = useState<string>('')
  const [newTableName, setNewTableName] = useState<string>('')
  const [newTableAreaId, setNewTableAreaId] = useState<string>('')
  const [newTableCapacity, setNewTableCapacity] = useState<string>('')
  const [isSubmittingNewTable, setIsSubmittingNewTable] = useState<boolean>(false)

  // Edit Table Modal
  const [editingTable, setEditingTable] = useState<AdminTableItem | null>(null)
  const [editTableCode, setEditTableCode] = useState<string>('')
  const [editTableName, setEditTableName] = useState<string>('')
  const [editTableAreaId, setEditTableAreaId] = useState<string>('')
  const [editTableCapacity, setEditTableCapacity] = useState<string>('')
  const [editTableActive, setEditTableActive] = useState<boolean>(true)
  const [isSubmittingEditTable, setIsSubmittingEditTable] = useState<boolean>(false)

  const loadTables = useCallback(async () => {
    const request = ++tableRequest.current
    try {
      setError(null)
      const [tablesRes, areasRes] = await Promise.all([
        adminApi.get<{ items?: AdminTableItem[]; tables?: AdminTableItem[] } | AdminTableItem[]>('/tables'),
        adminApi.get<{ items: AdminSeatingArea[] } | AdminSeatingArea[]>('/seating-areas'),
      ])
      if (request !== tableRequest.current) return

      const items = Array.isArray(tablesRes.data)
        ? tablesRes.data
        : tablesRes.data.items ?? tablesRes.data.tables ?? []
      setTables(items)
      const areas = Array.isArray(areasRes.data)
        ? areasRes.data
        : areasRes.data.items
      setSeatingAreas(areas)
    } catch (err: unknown) {
      if (request === tableRequest.current) setError(err instanceof Error ? err.message : 'Không thể tải danh sách bàn')
    } finally {
      if (request === tableRequest.current) setIsLoading(false)
    }
  }, [])

  useEffect(() => {
    void loadTables()
    return () => { tableRequest.current += 1 }
  }, [loadTables, refreshKey])

  const loadVisitDetail = useCallback(async (visitId: string, conflictMessage?: string) => {
    const request = ++visitRequest.current
    try {
      setIsLoadingVisit(true)
      setVisitError(null)
      const res = await adminApi.get<TableVisitDetail>(`/visits/${visitId}`)
      if (request === visitRequest.current) {
        setVisitDetail(res.data)
        if (conflictMessage) setVisitError(conflictMessage)
      }
    } catch (err: unknown) {
      if (request === visitRequest.current) setVisitError(err instanceof Error ? err.message : 'Không thể tải chi tiết phiên bàn')
    } finally {
      if (request === visitRequest.current) setIsLoadingVisit(false)
    }
  }, [])

  const handleOpenSettleVisit = async (table: AdminTableItem) => {
    if (!table.current_visit_id) return
    setSelectedVisitTable(table)
    setVisitDetail(null)
    setVisitError(null)
    setVisitSuccess(null)
    setSettleMethod('cash')
    await loadVisitDetail(table.current_visit_id)
  }

  const dismissVisit = () => {
    if (isSettling || isClosingVisit) return
    visitRequest.current += 1
    setSelectedVisitTable(null)
    setVisitDetail(null)
  }

  const handleSettleVisit = async () => {
    if (!visitDetail || !selectedVisitTable || isLoadingVisit || isSettling || isClosingVisit) return
    const unpaidOrders = visitDetail.orders.filter(
      (o) => o.payment_status === 'unpaid' && !['cancelled', 'rejected'].includes(o.status)
    )

    if (unpaidOrders.length === 0) {
      setVisitError('Không có đơn hàng nào cần thanh toán.')
      return
    }

    setIsSettling(true)
    setVisitError(null)
    setVisitSuccess(null)

    try {
      const idempotencyKey = crypto.randomUUID()
      await adminApi.post(
        `/visits/${visitDetail.visit.id}/settle`,
        {
          expected_version: visitDetail.visit.version,
          expected_orders: unpaidOrders.map((o) => ({ id: o.id, version: o.version })),
          method: settleMethod,
          payment_method: settleMethod,
        },
        {
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
        }
      )

      setVisitSuccess(`Đã thanh toán toàn bộ ${unpaidOrders.length} đơn hàng thành công!`)
      await loadVisitDetail(visitDetail.visit.id)
      await loadTables()
      triggerRefresh()
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.code === 'ORDER_LIST_MISMATCH') {
          await loadVisitDetail(
            visitDetail.visit.id,
            'Danh sách đơn đã thay đổi. Kiểm tra lại món và số tiền trước khi thanh toán.',
          )
        } else if (err.code === 'VERSION_CONFLICT') {
          await loadVisitDetail(visitDetail.visit.id, 'Phiên bàn đã được cập nhật ở phiên khác. Kiểm tra thông tin mới trước khi thanh toán.')
        } else {
          setVisitError(err.message)
        }
      } else {
        setVisitError(err instanceof Error ? err.message : 'Lỗi khi thanh toán phiên')
      }
    } finally {
      setIsSettling(false)
    }
  }

  const handleCloseVisitFromModal = async () => {
    if (!visitDetail || !selectedVisitTable || closeBlockedReason || isLoadingVisit || isSettling || isClosingVisit) return
    setIsClosingVisit(true)
    setVisitError(null)
    setVisitSuccess(null)

    try {
      await adminApi.post(`/visits/${visitDetail.visit.id}/close`, {
        expected_version: visitDetail.visit.version,
      })

      setSelectedVisitTable(null)
      setVisitDetail(null)
      await loadTables()
      triggerRefresh()
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.code === 'VISIT_HAS_ACTIVE_ORDERS') {
          setVisitError('❌ Không thể đóng bàn: Còn đơn hàng chưa hoàn thành hoặc chưa hủy.')
        } else if (err.code === 'VISIT_NOT_SETTLED' || err.code === 'VISIT_HAS_UNPAID_ORDERS') {
          setVisitError('❌ Không thể đóng bàn: Còn đơn hàng chưa thanh toán.')
        } else if (err.code === 'PAID_ORDER_NOT_REFUNDED' || err.code === 'VISIT_HAS_PENDING_REFUNDS') {
          setVisitError(
            '❌ Không thể đóng bàn: Còn đơn đã thanh toán bị hủy nhưng chưa ghi nhận hoàn tiền (refund).'
          )
        } else if (err.code === 'VERSION_CONFLICT') {
          await loadVisitDetail(visitDetail.visit.id, 'Trạng thái bàn đã thay đổi. Kiểm tra thông tin mới trước khi đóng bàn.')
        } else {
          setVisitError(err.message)
        }
      } else {
        setVisitError(err instanceof Error ? err.message : 'Lỗi khi đóng phiên bàn')
      }
    } finally {
      setIsClosingVisit(false)
    }
  }

  const generateQrCard = async (
    table: AdminTableItem,
    qrUrl: string,
    isOneTimeToken: boolean
  ) => {
    try {
      const qrDataUrl = await QRCode.toDataURL(qrUrl, {
        width: 320,
        margin: 2,
        color: {
          dark: '#1c1917',
          light: '#ffffff',
        },
      })

      setTentCardModal({
        tableName: table.name,
        tableCode: table.code,
        qrUrl,
        qrDataUrl,
        isOneTimeToken,
      })
    } catch (err) {
      console.error('Failed to generate QR Data URL:', err)
      alert('Không thể tạo hình ảnh mã QR')
    }
  }

  const handleOpenVisit = async (table: AdminTableItem) => {
    if (!table.active || actionLoadingId) return
    setActionLoadingId(table.id)
    try {
      const res = await adminApi.post<{
        visit_id?: string
        active_qr_token?: string
        qr_url?: string
        id?: string
      }>(`/tables/${table.id}/visits`, {
        expected_table_version: table.version,
      })

      const rawToken = res.data.active_qr_token || ''
      const baseUrl = window.location.origin
      const fullQrUrl = res.data.qr_url || (rawToken ? `${baseUrl}/table/${rawToken}` : `${baseUrl}/table`)

      if (rawToken) {
        await generateQrCard(table, fullQrUrl, true)
      }

      await loadTables()
      triggerRefresh()
    } catch (err: unknown) {
      alert(err instanceof Error ? err.message : 'Lỗi khi mở bàn')
    } finally {
      setActionLoadingId(null)
    }
  }

  const handleConfirmRotateQr = async () => {
    if (!rotateConfirmTable || staleTable || isRotating) return
    setIsRotating(true)
    setDialogError(null)
    try {
      const res = await adminApi.post<{
        table_id: string
        qr_token: string
        qr_url: string
        epoch_bumped: boolean
      }>(`/tables/${rotateConfirmTable.id}/qr`, {
        expected_version: rotateConfirmTable.version,
      })

      const targetTable = rotateConfirmTable
      setRotateConfirmTable(null)

      await generateQrCard(targetTable, res.data.qr_url, true)
      await loadTables()
      triggerRefresh()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setStaleTable(true)
        setDialogError('Thông tin bàn vừa thay đổi. Đóng hộp thoại rồi mở lại để kiểm tra trước khi đổi mã.')
        await loadTables()
      } else {
        setDialogError(err instanceof Error ? err.message : 'Lỗi khi đổi mã QR bàn')
      }
    } finally {
      setIsRotating(false)
    }
  }

  const handleCreateTable = async (e: React.FormEvent) => {
    e.preventDefault()
    if (isSubmittingNewTable) return
    if (!newTableCode.trim() || !newTableName.trim()) {
      setDialogError('Vui lòng nhập đầy đủ mã bàn và tên bàn.')
      return
    }

    setIsSubmittingNewTable(true)
    setDialogError(null)
    try {
      const res = await adminApi.post<{
        table: AdminTableItem
        qr_token: string
        qr_url: string
      }>('/tables', {
        code: newTableCode.trim().toUpperCase(),
        name: newTableName.trim(),
        seating_area_id: newTableAreaId || null,
        capacity: newTableCapacity ? Number(newTableCapacity) : null,
        active: true,
      })

      setIsCreateModalOpen(false)
      setNewTableCode('')
      setNewTableName('')
      setNewTableAreaId('')
      setNewTableCapacity('')

      if (res.data.qr_token && res.data.qr_url) {
        await generateQrCard(res.data.table, res.data.qr_url, true)
      }

      await loadTables()
      triggerRefresh()
    } catch (err: unknown) {
      setDialogError(err instanceof Error ? err.message : 'Lỗi khi tạo bàn mới')
    } finally {
      setIsSubmittingNewTable(false)
    }
  }

  const handleStartEditTable = (table: AdminTableItem) => {
    setDialogError(null)
    setStaleTable(false)
    setEditingTable(table)
    setEditTableCode(table.code)
    setEditTableName(table.name)
    setEditTableAreaId(table.seating_area_id || '')
    setEditTableCapacity(table.capacity?.toString() ?? '')
    setEditTableActive(table.active)
  }

  const handleUpdateTable = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!editingTable || staleTable || isSubmittingEditTable) return
    if (!editTableCode.trim() || !editTableName.trim()) {
      setDialogError('Vui lòng nhập đầy đủ mã bàn và tên bàn.')
      return
    }

    setIsSubmittingEditTable(true)
    setDialogError(null)
    try {
      await adminApi.patch(`/tables/${editingTable.id}`, {
        code: editTableCode.trim().toUpperCase(),
        name: editTableName.trim(),
        seating_area_id: editTableAreaId || null,
        capacity: editTableCapacity ? Number(editTableCapacity) : null,
        active: editTableActive,
        expected_version: editingTable.version,
      })

      setEditingTable(null)
      await loadTables()
      triggerRefresh()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setStaleTable(true)
        setDialogError('Thông tin bàn vừa thay đổi. Tải thông tin mới trước khi chỉnh sửa tiếp.')
        await loadTables()
      } else {
        setDialogError(err instanceof Error ? err.message : 'Lỗi khi cập nhật bàn')
      }
    } finally {
      setIsSubmittingEditTable(false)
    }
  }

  const handlePrintTentCard = async () => {
    if (!printCard.current) return
    const frame = document.createElement('iframe')
    frame.title = 'In thẻ bàn'
    frame.style.cssText = 'position:fixed;width:0;height:0;border:0'
    document.body.appendChild(frame)
    const printDocument = frame.contentDocument
    const printWindow = frame.contentWindow
    if (!printDocument || !printWindow) {
      frame.remove()
      return
    }
    printDocument.title = `Tiger 345 · ${tentCardModal?.tableName || 'Thẻ bàn'}`
    const stylesheet = printDocument.createElement('style')
    stylesheet.textContent = 'body{font:16px sans-serif;text-align:center;padding:12mm}img{width:62mm;height:62mm}h2{font-size:16px}'
    printDocument.head.appendChild(stylesheet)
    printDocument.body.appendChild(printCard.current.cloneNode(true))
    await printDocument.querySelector('img')?.decode().catch(() => {})
    printWindow.addEventListener('afterprint', () => frame.remove(), { once: true })
    printWindow.focus()
    printWindow.print()
    window.setTimeout(() => frame.remove(), 60000)
  }

  const handleDownloadQrPng = () => {
    if (!tentCardModal?.qrDataUrl) return
    const link = document.createElement('a')
    link.download = `QR-Ban-${tentCardModal.tableCode}.png`
    link.href = tentCardModal.qrDataUrl
    link.click()
  }

  const occupiedCount = tables.filter(table => table.current_visit_id).length
  const latestEditingTable = tables.find(table => table.id === editingTable?.id)
  const closeBlockedReason = visitDetail?.unpaid_summary.unpaid_orders_count
    ? 'Hãy thanh toán các đơn còn nợ trước khi đóng bàn.'
    : visitDetail?.unpaid_summary.active_orders_count
      ? 'Còn đơn chưa hoàn tất. Mở từng đơn để xử lý trước khi đóng bàn.'
      : visitDetail?.orders.some(order => order.payment_status === 'paid' && ['cancelled', 'rejected'].includes(order.status))
        ? 'Còn đơn cần hoàn tiền. Mở đơn để ghi nhận hoàn tiền trước khi đóng bàn.'
        : null
  const visibleTables = tables.filter(table => {
    if (tableView === 'open') return Boolean(table.current_visit_id)
    if (tableView === 'empty') return table.active && !table.current_visit_id
    if (tableView === 'inactive') return !table.active
    return true
  })

  if (isLoading && tables.length === 0) {
    return <AdminLoading variant="block" label="Đang tải sơ đồ bàn ăn..." />
  }

  return (
    <div className="mx-auto max-w-5xl space-y-5">
      <AdminPageHeader title="Quản lý Bàn & Mã QR" description={`${occupiedCount} bàn đang phục vụ · ${tables.length} bàn`}>
        <button
          type="button"
          onClick={() => {
            setDialogError(null)
            setIsCreateModalOpen(true)
          }}
          className="elera-btn-secondary"
        >
          <Plus className="size-4" aria-hidden="true" /> Thêm bàn mới
        </button>
      </AdminPageHeader>
      <div role="group" aria-label="Lọc theo trạng thái bàn" className="admin-chip-row">
        {([
          ['all', 'Tất cả'],
          ['open', 'Có khách'],
          ['empty', 'Bàn trống'],
          ['inactive', 'Tạm ngưng'],
        ] as const).map(([view, label]) => (
          <button key={view} type="button" aria-pressed={tableView === view} onClick={() => setTableView(view)}
            className={`elera-filter-chip ${tableView === view ? 'selected' : ''}`}>
            {label}
          </button>
        ))}
      </div>

      {error && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-rose-50 p-3">
          <p className="text-sm text-rose-800">{error}</p>
          <button
            type="button"
            onClick={loadTables}
            className="elera-btn-secondary"
          >
            Tải lại
          </button>
        </div>
      )}
      {visibleTables.length === 0 && !error && (
        <div className="admin-panel"><AdminEmpty title={tables.length === 0 ? 'Chưa có bàn.' : 'Không có bàn ở trạng thái này.'} /></div>
      )}
      {visibleTables.length > 0 && (
        <div className="admin-panel admin-rows admin-table-list">
          {visibleTables.map((table) => {
            const isOccupied = Boolean(table.current_visit_id)
            const isActing = actionLoadingId === table.id

            return (
              <article
                key={table.id}
                aria-label={table.name}
              >
                <div className="admin-row">
                  <div className="admin-row-main">
                    <h2 className="admin-row-title">{table.name}</h2>
                    <p className="admin-row-meta">
                      <span className={isOccupied ? 'font-semibold text-(--accent)' : ''}>{isOccupied ? 'Có khách' : table.active ? 'Bàn trống' : 'Tạm ngưng'}</span>
                      {isOccupied
                        ? table.unpaid_orders_count > 0 ? ` · Chưa trả ${table.unpaid_total_vnd.toLocaleString('vi-VN')} đ` : ' · Đã trả đủ'
                        : table.capacity != null ? ` · ${table.capacity} khách` : ''}
                    </p>
                  </div>
                  {isOccupied ? (
                    <button
                      type="button"
                      onClick={() => handleOpenSettleVisit(table)}
                      aria-label={`Chi tiết và thanh toán bàn ${table.name}`}
                      className="elera-btn-primary"
                    >
                      {table.unpaid_orders_count > 0 ? 'Thu tiền' : 'Xem bàn'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => handleOpenVisit(table)}
                      disabled={!table.active || actionLoadingId !== null}
                      className="elera-btn-secondary"
                    >
                      {isActing ? 'Đang mở...' : 'Mở bàn'}
                    </button>
                  )}
                  <button type="button" className="elera-icon-btn -mr-2 -ml-1" aria-label={`Tùy chọn ${table.name}`} aria-expanded={optionsTableId === table.id}
                    onClick={() => setOptionsTableId(optionsTableId === table.id ? null : table.id)}>
                    <Ellipsis size={20} aria-hidden="true" />
                  </button>
                </div>
                {optionsTableId === table.id && (
                  <div className="admin-row-options">
                    <button type="button" onClick={() => handleStartEditTable(table)} className="elera-btn-quiet">Sửa bàn</button>
                    {table.active_qr_token && (
                      <button type="button" className="elera-btn-quiet"
                        onClick={() => void generateQrCard(table, `${window.location.origin}/table/${table.active_qr_token}`, false)}>
                        Xem mã QR
                      </button>
                    )}
                    <button type="button" className="elera-btn-quiet"
                      onClick={() => {
                        setDialogError(null)
                        setStaleTable(false)
                        setRotateConfirmTable(table)
                      }}>
                      Đổi mã QR
                    </button>
                  </div>
                )}
              </article>
            )
          })}
        </div>
      )}

      {/* Rotate QR Confirmation Modal */}
      {rotateConfirmTable && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="rotate-qr-title" className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 id="rotate-qr-title" className="text-base font-semibold text-slate-900">
                Đổi mã QR · {rotateConfirmTable.name}
              </h3>
              <button
                type="button"
                onClick={() => setRotateConfirmTable(null)}
                aria-label="Đóng"
                disabled={isRotating}
                className="elera-icon-btn shrink-0 min-h-11 min-w-11"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <div className="text-[13px] text-slate-600 space-y-2 leading-relaxed">
              <p>
                Thao tác này sẽ sinh ra một <strong className="text-amber-600">mã QR bảo mật mới</strong> cho bàn{' '}
                <strong>{rotateConfirmTable.name} ({rotateConfirmTable.code})</strong>.
              </p>
              <div className="p-3 bg-amber-50 rounded-xl text-amber-700 text-[13px]">
                <ul className="list-disc list-inside space-y-0.5">
                  <li>Mã trên thẻ bàn cũ sẽ hết hiệu lực ngay.</li>
                  <li>Khách đang ngồi tại bàn cần quét lại mã mới.</li>
                  <li>Lưu hoặc in mã mới ngay sau khi tạo.</li>
                </ul>
              </div>
            </div>

            {dialogError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{dialogError}</p>}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
              <button
                type="button"
                onClick={() => setRotateConfirmTable(null)}
                disabled={isRotating}
                className="elera-btn-secondary min-h-11"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleConfirmRotateQr}
                disabled={isRotating || staleTable}
                className="elera-btn-primary min-h-11"
              >
                {isRotating && (
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                )}
                <span>Xác nhận đổi mã</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Printable QR Tent Card Modal */}
      {tentCardModal && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div role="dialog" aria-modal="true" aria-labelledby="table-qr-title" className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 w-full max-w-lg max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <div>
                <h3 id="table-qr-title" className="text-base font-semibold text-slate-900">
                  Mã QR / Liên kết gọi món ({tentCardModal.tableName})
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setTentCardModal(null)}
                aria-label="Đóng"
                className="elera-icon-btn shrink-0 min-h-11 min-w-11"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            {/* Printable Tent Card View */}
            <div
              id="printable-tent-card"
              ref={printCard}
              className="bg-white text-stone-900 rounded-xl p-4 flex flex-col items-center text-center space-y-3 border border-stone-200"
            >
              <div className="space-y-0.5">
                <span className="text-[13px] uppercase tracking-widest font-semibold text-amber-600">
                  TIGER 345
                </span>
                <h2 className="text-lg font-semibold tracking-tight text-stone-900">
                  ẨM THỰC TÂY BẮC
                </h2>
                <div className="inline-block bg-amber-50 text-amber-700 border border-amber-200 tabular-nums font-semibold text-sm px-3 py-1 rounded-full mt-1">
                  BÀN: {tentCardModal.tableName.toUpperCase()} ({tentCardModal.tableCode})
                </div>
              </div>

              {/* QR Image */}
              <div className="p-3 bg-white rounded-xl border border-stone-200 shadow-inner">
                <img
                  src={tentCardModal.qrDataUrl}
                  alt={`QR bàn ${tentCardModal.tableName}`}
                  className="w-44 sm:w-56 aspect-square max-w-full object-contain"
                />
              </div>

              <div className="space-y-1">
                <p className="text-[13px] font-semibold text-stone-900">
                  Quét mã để xem thực đơn & gọi món trực tiếp
                </p>
                <p className="text-[13px] text-stone-500 max-w-xs">
                  Không cần tải ứng dụng • Chọn món và gửi thẳng đến quầy bếp
                </p>
              </div>

            </div>

            {tentCardModal.isOneTimeToken && (
              <div className="p-3 bg-amber-50 rounded-xl text-amber-700 text-[13px] leading-relaxed">
                Mã chỉ hiện trong lần này. Hãy tải ảnh hoặc in thẻ trước khi đóng.
              </div>
            )}

            <div className="bg-(--sunken) p-2.5 rounded-[10px] text-[13px] tabular-nums text-slate-600 break-all select-all">
              {tentCardModal.qrUrl}
            </div>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200">
              <a
                href={tentCardModal.qrUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="text-[15px] font-semibold text-(--ink) hover:text-amber-700 underline"
              >
                Mở thử trang gọi món ↗
              </a>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={handleDownloadQrPng}
                  className="elera-btn-secondary min-h-11"
                >
                  Tải ảnh QR (PNG)
                </button>
                <button
                  type="button"
                  onClick={handlePrintTentCard}
                  className="elera-btn-primary min-h-11"
                >
                  In thẻ bàn
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Create Table Modal */}
      {isCreateModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="new-table-title" className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 id="new-table-title" className="text-base font-semibold text-slate-900">Thêm bàn mới</h3>
              <button
                type="button"
                onClick={() => setIsCreateModalOpen(false)}
                aria-label="Đóng"
                disabled={isSubmittingNewTable}
                className="elera-icon-btn min-h-11 min-w-11 shrink-0"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleCreateTable} className="space-y-4">
              {dialogError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{dialogError}</p>}
              <div>
                <label htmlFor="newTableCode" className="block text-[13px] font-medium text-slate-600 mb-1">
                  Mã bàn (Code) <span className="text-amber-600">*</span>
                </label>
                <input
                  id="newTableCode"
                  type="text"
                  required
                  placeholder="VD: T01, VIP1, SAN_VUON_2"
                  value={newTableCode}
                  onChange={(e) => setNewTableCode(e.target.value)}
                  className="elera-input w-full"
                />
              </div>

              <div>
                <label htmlFor="newTableName" className="block text-[13px] font-medium text-slate-600 mb-1">
                  Tên hiển thị <span className="text-amber-600">*</span>
                </label>
                <input
                  id="newTableName"
                  type="text"
                  required
                  placeholder="VD: Bàn 01, Bàn VIP Sông Đà"
                  value={newTableName}
                  onChange={(e) => setNewTableName(e.target.value)}
                  className="elera-input w-full"
                />
              </div>

              <div>
                <label htmlFor="newTableAreaId" className="block text-[13px] font-medium text-slate-600 mb-1">
                  Khu vực chỗ ngồi
                </label>
                <select
                  id="newTableAreaId"
                  value={newTableAreaId}
                  onChange={(e) => setNewTableAreaId(e.target.value)}
                  className="elera-input w-full"
                >
                  <option value="">-- Chọn khu vực (tùy chọn) --</option>
                  {seatingAreas.map((area) => (
                    <option key={area.id} value={area.id}>
                      {area.name} ({area.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="newTableCapacity" className="block text-[13px] font-medium text-slate-600 mb-1">Sức chứa (khách)</label>
                <input id="newTableCapacity" type="number" min="1" max="30" step="1" value={newTableCapacity}
                  onChange={(event) => setNewTableCapacity(event.target.value)} placeholder="Chưa xác minh"
                  className="elera-input w-full" />
              </div>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setIsCreateModalOpen(false)}
                  disabled={isSubmittingNewTable}
                  className="elera-btn-secondary min-h-11"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingNewTable}
                  className="elera-btn-primary min-h-11"
                >
                  {isSubmittingNewTable && (
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  )}
                  <span>Tạo bàn & Sinh mã QR</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Edit Table Modal */}
      {editingTable && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="edit-table-title" className="bg-white border border-slate-200 rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4">
            <div className="flex items-center justify-between border-b border-slate-200 pb-3">
              <h3 id="edit-table-title" className="text-base font-semibold text-slate-900">
                Chỉnh sửa {editingTable.name}
              </h3>
              <button
                type="button"
                onClick={() => setEditingTable(null)}
                aria-label="Đóng"
                disabled={isSubmittingEditTable}
                className="elera-icon-btn min-h-11 min-w-11 shrink-0"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            <form onSubmit={handleUpdateTable} className="space-y-4">
              {dialogError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{dialogError}</p>}
              {staleTable && latestEditingTable && latestEditingTable.version !== editingTable.version && (
                <button type="button" className="elera-btn-secondary" onClick={() => handleStartEditTable(latestEditingTable)}>
                  Tải thông tin mới
                </button>
              )}
              <div>
                <label htmlFor="editTableCode" className="block text-[13px] font-medium text-slate-600 mb-1">
                  Mã bàn (Code) <span className="text-amber-600">*</span>
                </label>
                <input
                  id="editTableCode"
                  type="text"
                  required
                  value={editTableCode}
                  onChange={(e) => setEditTableCode(e.target.value)}
                  className="elera-input w-full"
                />
              </div>

              <div>
                <label htmlFor="editTableName" className="block text-[13px] font-medium text-slate-600 mb-1">
                  Tên hiển thị <span className="text-amber-600">*</span>
                </label>
                <input
                  id="editTableName"
                  type="text"
                  required
                  value={editTableName}
                  onChange={(e) => setEditTableName(e.target.value)}
                  className="elera-input w-full"
                />
              </div>

              <div>
                <label htmlFor="editTableAreaId" className="block text-[13px] font-medium text-slate-600 mb-1">
                  Khu vực chỗ ngồi
                </label>
                <select
                  id="editTableAreaId"
                  value={editTableAreaId}
                  onChange={(e) => setEditTableAreaId(e.target.value)}
                  className="elera-input w-full"
                >
                  <option value="">-- Không phân khu --</option>
                  {seatingAreas.map((area) => (
                    <option key={area.id} value={area.id}>
                      {area.name} ({area.code})
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="editTableCapacity" className="block text-[13px] font-medium text-slate-600 mb-1">Sức chứa (khách)</label>
                <input id="editTableCapacity" type="number" min="1" max="30" step="1" value={editTableCapacity}
                  onChange={(event) => setEditTableCapacity(event.target.value)} placeholder="Chưa xác minh"
                  className="elera-input w-full" />
              </div>

              <label htmlFor="editTableActive" className="flex min-h-11 items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  id="editTableActive"
                  checked={editTableActive}
                  onChange={(e) => setEditTableActive(e.target.checked)}
                  className="rounded border-slate-300 bg-white text-(--muted) focus:ring-amber-500"
                />
                Bàn đang hoạt động
              </label>

              <div className="flex justify-end gap-2 pt-2 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setEditingTable(null)}
                  disabled={isSubmittingEditTable}
                  className="elera-btn-secondary min-h-11"
                >
                  Hủy
                </button>
                <button
                  type="submit"
                  disabled={isSubmittingEditTable || staleTable}
                  className="elera-btn-primary min-h-11"
                >
                  {isSubmittingEditTable && (
                    <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                  )}
                  <span>Lưu thay đổi</span>
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Settle Visit & Detail Modal */}
      {selectedVisitTable && (
        <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-sm flex items-end sm:items-center justify-center sm:p-6 font-sans">
          <div role="dialog" aria-modal="true" aria-labelledby="table-visit-title" className="bg-white border border-slate-200 rounded-t-2xl sm:rounded-2xl w-full max-w-3xl max-h-[96dvh] sm:max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden">
            {/* Modal Header */}
            <div className="px-4 sm:px-6 py-3 bg-white border-b border-slate-200 flex items-center justify-between gap-3">
              <div className="flex min-w-0 flex-wrap items-center gap-2">
                <h2 id="table-visit-title" className="text-base sm:text-lg font-semibold text-(--ink) wrap-anywhere">
                  {`Phiên phục vụ: ${selectedVisitTable.name} (${selectedVisitTable.code})`}
                </h2>
                {visitDetail && (
                  <span className="text-[13px] px-2.5 py-0.5 rounded-full tabular-nums bg-slate-100 text-slate-600 border border-slate-200">
                    v{visitDetail.visit.version}
                  </span>
                )}
              </div>
              <button
                type="button"
                onClick={dismissVisit}
                disabled={isSettling || isClosingVisit}
                aria-label="Đóng chi tiết phiên bàn"
                className="elera-icon-btn min-h-11 min-w-11 shrink-0"
              >
                <X className="size-4" aria-hidden="true" />
              </button>
            </div>

            {/* Modal Body */}
            <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
              {isLoadingVisit && !visitDetail && (
                <div className="py-20 flex flex-col items-center justify-center">
                  <div className="w-8 h-8 border-3 border-(--accent) border-t-transparent rounded-full animate-spin mb-3" />
                  <p className="text-[13px] text-slate-500">Đang tải thông tin phiên bàn...</p>
                </div>
              )}

              {visitError && (
                <div role="alert" className="p-3.5 bg-rose-50 rounded-xl text-sm text-rose-800">
                  {visitError}
                </div>
              )}
              {visitError && !isLoadingVisit && selectedVisitTable.current_visit_id && (
                <button type="button" className="elera-btn-secondary" onClick={() => void loadVisitDetail(selectedVisitTable.current_visit_id!)}>
                  Tải lại phiên bàn
                </button>
              )}

              {visitSuccess && (
                <div role="status" className="p-3.5 bg-emerald-50 rounded-xl text-sm text-emerald-800">
                  {visitSuccess}
                </div>
              )}

              {visitDetail && (
                <>
                  {/* Summary Banner */}
                  <div className="bg-(--sunken) p-4 rounded-[10px] grid grid-cols-3 gap-4 text-[13px]">
                    <div>
                      <span className="text-slate-500 block font-medium">Trạng thái phiên</span>
                      <span className="text-sm font-semibold text-slate-900 mt-0.5 block">
                        {visitDetail.visit.status === 'open' ? 'Đang phục vụ' : 'Đã kết thúc'}
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block font-medium">Đơn chưa trả</span>
                      <span
                        className={`text-sm font-semibold tabular-nums mt-0.5 block ${
                          visitDetail.unpaid_summary.unpaid_orders_count > 0
                            ? 'text-rose-600'
                            : 'text-emerald-600'
                        }`}
                      >
                        {visitDetail.unpaid_summary.unpaid_orders_count} đơn
                      </span>
                    </div>
                    <div>
                      <span className="text-slate-500 block font-medium">Tổng nợ cần thu</span>
                      <span className="text-base font-semibold text-(--ink) mt-0.5 block">
                        {visitDetail.unpaid_summary.unpaid_total_vnd.toLocaleString('vi-VN')}đ
                      </span>
                    </div>
                  </div>

                  {/* Orders Breakdown */}
                  <div className="space-y-3">
                    <div className="flex items-center justify-between">
                      <h4 className="text-[15px] font-semibold text-(--ink)">
                        Các đợt gọi món ({visitDetail.orders.length})
                      </h4>
                      <span className="text-[13px] text-slate-500">
                        {`Đang hoạt động: ${visitDetail.unpaid_summary.active_orders_count} đơn`}
                      </span>
                    </div>

                    <div className="admin-rows border-b border-(--stroke)">
                      {visitDetail.orders.length === 0 ? (
                        <p className="py-6 text-center text-sm text-(--muted)">Chưa có đơn gọi món nào trong phiên này.</p>
                      ) : (
                        visitDetail.orders.map((order) => (
                          <div
                            key={order.id}
                            className="py-3"
                          >
                            <div className="flex flex-wrap items-center justify-between gap-2 text-[13px]">
                              <div className="flex flex-wrap items-center gap-2">
                                <Link to={`/admin/orders?orderId=${encodeURIComponent(order.id)}`}
                                  className="inline-flex min-h-11 items-center tabular-nums font-semibold text-(--accent)">
                                  {order.code}
                                </Link>
                                <AdminBadge tone={ORDER_STATUS[order.status].tone}>{ORDER_STATUS[order.status].label}</AdminBadge>
                                <AdminBadge plain tone={PAYMENT_STATUS[order.payment_status].tone}>{PAYMENT_STATUS[order.payment_status].label}</AdminBadge>
                              </div>
                              <span className="tabular-nums font-semibold text-slate-900 text-sm">
                                {order.total_vnd.toLocaleString('vi-VN')}đ
                              </span>
                            </div>

                            {/* Items summary */}
                            <div className="text-[13px] text-slate-500 pt-1">
                              {(order.items_summary || []).map((it, idx) => (
                                <div key={idx} className="flex justify-between py-0.5">
                                  <span>
                                    {it.name} x {it.quantity}
                                  </span>
                                  <span className="tabular-nums">
                                    {it.line_total_vnd.toLocaleString('vi-VN')}đ
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>
                        ))
                      )}
                    </div>
                  </div>

                  {/* Settlement / Close Controls */}
                  <div className="pt-3 border-t border-slate-200 space-y-4">
                    {visitDetail.unpaid_summary.unpaid_orders_count > 0 ? (
                      <div className="space-y-3">
                        <h4 className="text-[15px] font-semibold text-(--ink)">
                          Thanh toán toàn bộ phiên
                        </h4>
                        <p className="text-[13px] text-slate-500 leading-relaxed">
                          Xác nhận một lần cho tất cả đơn chưa thanh toán của bàn.
                        </p>

                        <div>
                          <span className="text-[13px] text-slate-600 block font-medium mb-1.5">
                            Hình thức thanh toán:
                          </span>
                          <div className="grid grid-cols-2 gap-2">
                            <label
                              className={`flex items-center justify-center gap-2 min-h-11 py-2 px-2 text-[13px] font-semibold rounded-lg border cursor-pointer transition ${
                                settleMethod === 'cash'
                                  ? 'bg-(--accent-soft) text-(--accent) border-(--accent)'
                                  : 'bg-white text-slate-600 border-slate-200 hover:border-(--accent)'
                              }`}
                            >
                              <input
                                type="radio"
                                name="settleMethod"
                                value="cash"
                                checked={settleMethod === 'cash'}
                                onChange={() => setSettleMethod('cash')}
                                className="text-amber-600 focus:ring-amber-500"
                              />
                              <span>Tiền mặt</span>
                            </label>
                            <label
                              className={`flex items-center justify-center gap-2 min-h-11 py-2 px-2 text-[13px] font-semibold rounded-lg border cursor-pointer transition ${
                                settleMethod === 'bank_transfer'
                                  ? 'bg-(--accent-soft) text-(--accent) border-(--accent)'
                                  : 'bg-white text-slate-600 border-slate-200 hover:border-(--accent)'
                              }`}
                            >
                              <input
                                type="radio"
                                name="settleMethod"
                                value="bank_transfer"
                                checked={settleMethod === 'bank_transfer'}
                                onChange={() => setSettleMethod('bank_transfer')}
                                className="text-amber-600 focus:ring-amber-500"
                              />
                              <span>Chuyển khoản</span>
                            </label>
                          </div>
                        </div>

                        <button
                          type="button"
                          onClick={handleSettleVisit}
                          disabled={isSettling || isLoadingVisit}
                          className="elera-btn-primary w-full"
                        >
                          {isSettling ? (
                            <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          ) : (
                            <span>
                              Xác nhận thanh toán toàn bộ ({visitDetail.unpaid_summary.unpaid_total_vnd.toLocaleString('vi-VN')}đ)
                            </span>
                          )}
                        </button>
                      </div>
                    ) : (
                      <div className="p-4 bg-(--sunken) rounded-[10px] space-y-3">
                        <p className={closeBlockedReason ? 'text-sm text-amber-900' : 'text-sm text-emerald-800'}>
                          {closeBlockedReason || 'Bàn đã sẵn sàng kết thúc phục vụ.'}
                        </p>
                        <button
                          type="button"
                          onClick={handleCloseVisitFromModal}
                          disabled={Boolean(closeBlockedReason) || isClosingVisit || isLoadingVisit}
                          className="elera-btn-danger w-full"
                        >
                          {isClosingVisit ? (
                            <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                          ) : (
                            <span>Đóng phiên bàn (Kết thúc phục vụ)</span>
                          )}
                        </button>
                      </div>
                    )}
                  </div>
                </>
              )}
            </div>

            {/* Modal Footer */}
            <div className="px-6 py-3 bg-white border-t border-slate-200 flex justify-end">
              <button
                type="button"
                onClick={dismissVisit}
                disabled={isSettling || isClosingVisit}
                className="elera-btn-secondary"
              >
                Đóng
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
