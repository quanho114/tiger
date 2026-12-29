import { useState, useEffect, useLayoutEffect, useRef, type FC, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Users,
  Search,
  CheckCircle2,
  XCircle,
  AlertCircle,
  PhoneCall,
  Edit3,
  UserCheck,
  RefreshCw,
  X,
} from 'lucide-react'
import { sanitizePhoneHref } from '@/shared/lib/security'
import { ApiError } from '@/shared/lib/api/types'
import { Dialog } from '@/shared/ui/Dialog'
import { useAdmin } from '../layout/AdminContext'
import {
  getAdminReservations,
  getAdminReservation,
  transitionReservation,
  updateReservationContact,
  updateReservationNote,
  type AdminReservationItem,
  type ReservationStatus,
} from '@/features/reservations'
import { getVietnamNow } from '@/shared/lib/validation'
import { AdminBadge, AdminEmpty, AdminMoreFilters, AdminPageHeader, type AdminTone } from '../components/AdminCard'
import { AdminLoading } from '../components/AdminLoading'

const RESERVATION_STATUS: Record<ReservationStatus, { label: string; tone: AdminTone }> = {
  pending: { label: 'Chờ duyệt', tone: 'warning' },
  confirmed: { label: 'Đã xác nhận', tone: 'info' },
  seated: { label: 'Đã vào bàn', tone: 'success' },
  completed: { label: 'Hoàn tất', tone: 'neutral' },
  rejected: { label: 'Từ chối', tone: 'danger' },
  cancelled: { label: 'Đã hủy', tone: 'neutral' },
  no_show: { label: 'Vắng mặt', tone: 'violet' },
}

const MAIN_STATUSES: (ReservationStatus | 'all')[] = ['all', 'pending', 'confirmed', 'seated']
const OTHER_STATUSES: (ReservationStatus | 'all')[] = ['completed', 'no_show', 'cancelled', 'rejected']

export const AdminReservationsPage: FC = () => {
  const { refreshKey, triggerRefresh } = useAdmin()
  const [searchParams, setSearchParams] = useSearchParams()

  const date = searchParams.get('date') ?? getVietnamNow().isoDate
  const statusFilter = searchParams.get('status') || 'all'
  const search = searchParams.get('search') || ''
  const [searchDraft, setSearchDraft] = useState({ source: search, text: search })
  const searchTerm = searchDraft.source === search ? searchDraft.text : search

  const [reservations, setReservations] = useState<AdminReservationItem[]>([])
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [error, setError] = useState<string | null>(null)
  const [nextCursor, setNextCursor] = useState<string | null>(null)
  const [isLoadingMore, setIsLoadingMore] = useState(false)
  const loadedPages = useRef(1)
  const filterKey = JSON.stringify([date, statusFilter, search])
  const previousFilter = useRef(filterKey)
  const listRequest = useRef(0)

  // Selected reservation for modal
  const selectedId = searchParams.get('id')
  const [selectedResv, setSelectedResv] = useState<AdminReservationItem | null>(null)
  const [isDetailLoading, setIsDetailLoading] = useState<boolean>(false)
  const [detailActionError, setDetailActionError] = useState<string | null>(null)
  const [detailActionSuccess, setDetailActionSuccess] = useState<string | null>(null)

  // Mutation states in modal
  const [contactOutcomeInput, setContactOutcomeInput] = useState<string>('')
  const [internalNoteInput, setInternalNoteInput] = useState<string>('')
  const [rejectionReason, setRejectionReason] = useState<string>('')
  const [showRejectInput, setShowRejectInput] = useState<boolean>(false)
  const [isSubmittingAction, setIsSubmittingAction] = useState<boolean>(false)
  const [needsDetailReload, setNeedsDetailReload] = useState(false)
  const [detailRevision, setDetailRevision] = useState(0)
  const [confirmTransition, setConfirmTransition] = useState<{ status: ReservationStatus; reason: string } | null>(null)
  const activeDetail = useRef(selectedId)
  useLayoutEffect(() => {
    activeDetail.current = selectedId
    return () => { activeDetail.current = null }
  }, [selectedId])

  const loadMore = async () => {
    if (!nextCursor || isLoading || isLoadingMore) return
    const request = listRequest.current
    setIsLoadingMore(true)
    try {
      setError(null)
      const data = await getAdminReservations({
        date: date || undefined,
        status: statusFilter !== 'all' ? statusFilter : undefined,
        search: search || undefined,
        limit: 100,
        cursor: nextCursor,
      })
      if (request !== listRequest.current) return
      setReservations(current => [...current, ...data.items.filter(item => !current.some(existing => existing.id === item.id))])
      setNextCursor(data.next_cursor)
      loadedPages.current += 1
    } catch (err: unknown) {
      if (request === listRequest.current) setError(err instanceof Error ? err.message : 'Không thể tải thêm đặt bàn')
    } finally {
      if (request === listRequest.current) setIsLoadingMore(false)
    }
  }

  useEffect(() => {
    listRequest.current += 1
    const request = listRequest.current
    setIsLoading(true)
    setIsLoadingMore(false)
    setError(null)
    if (filterKey !== previousFilter.current) {
      previousFilter.current = filterKey
      loadedPages.current = 1
      setReservations([])
      setNextCursor(null)
    }
    const load = async () => {
      const items: AdminReservationItem[] = []
      let cursor: string | null = null
      for (let index = 0; index < loadedPages.current; index += 1) {
        const data = await getAdminReservations({
          date: date || undefined,
          status: statusFilter !== 'all' ? statusFilter : undefined,
          search: search || undefined,
          limit: 100,
          cursor: cursor || undefined,
        })
        if (request !== listRequest.current) return
        items.push(...data.items)
        cursor = data.next_cursor
        if (!cursor) break
      }
      if (request !== listRequest.current) return
      setReservations(items)
      setNextCursor(cursor)
    }
    void load().catch((err: unknown) => {
      if (request !== listRequest.current) return
      setReservations([])
      setNextCursor(null)
      setError(err instanceof Error ? err.message : 'Không thể tải danh sách đặt bàn')
    }).finally(() => {
      if (request === listRequest.current) setIsLoading(false)
    })
    return () => { listRequest.current += 1 }
  }, [date, statusFilter, search, refreshKey, filterKey])

  useEffect(() => {
    setSelectedResv(null)
    setDetailActionError(null)
    setDetailActionSuccess(null)
    setNeedsDetailReload(false)
    setShowRejectInput(false)
    setRejectionReason('')
    setConfirmTransition(null)
    if (!selectedId) return
    let active = true
    setIsDetailLoading(true)
    void getAdminReservation(selectedId).then(item => {
      if (!active) return
      setSelectedResv(item)
      setContactOutcomeInput(item.contact_outcome || '')
      setInternalNoteInput(item.internal_note || '')
    }).catch((err: unknown) => {
      if (active) setDetailActionError(err instanceof Error ? err.message : 'Không thể tải chi tiết đặt bàn')
    }).finally(() => {
      if (active) setIsDetailLoading(false)
    })
    return () => { active = false }
  }, [selectedId, detailRevision])

  const handleDetailFailure = (err: unknown, fallback: string) => {
    setDetailActionError(err instanceof Error ? err.message : fallback)
    if (!(err instanceof ApiError) || err.code === 'VERSION_CONFLICT') {
      setNeedsDetailReload(true)
    }
  }

  const openDetail = (id: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('id', id)
    setSearchParams(next)
  }

  const closeDetail = () => {
    if (isSubmittingAction) return
    const next = new URLSearchParams(searchParams)
    next.delete('id')
    setSearchParams(next)
    setSelectedResv(null)
  }

  const handleDateChange = (newDate: string) => {
    const next = new URLSearchParams(searchParams)
    next.set('date', newDate)
    setSearchParams(next)
  }

  const handleStatusFilterChange = (newStatus: ReservationStatus | 'all') => {
    const next = new URLSearchParams(searchParams)
    if (newStatus !== 'all') next.set('status', newStatus)
    else next.delete('status')
    setSearchParams(next)
  }

  const handleSearchSubmit = (e: FormEvent) => {
    e.preventDefault()
    const submitted = searchTerm.trim()
    const next = new URLSearchParams(searchParams)
    if (submitted) next.set('search', submitted)
    else next.delete('search')
    setSearchDraft({ source: submitted, text: submitted })
    setSearchParams(next)
  }

  // State transitions
  const actionsDisabled = isSubmittingAction || needsDetailReload
  const handleTransition = async (targetStatus: ReservationStatus, reason?: string) => {
    if (!selectedResv || actionsDisabled) return
    setIsSubmittingAction(true)
    setDetailActionError(null)
    setDetailActionSuccess(null)

    try {
      const updated = await transitionReservation(selectedResv.id, {
        expected_version: selectedResv.version,
        target_status: targetStatus,
        reason,
      })
      if (activeDetail.current === updated.id) {
        setSelectedResv(updated)
        setDetailActionSuccess(`Đã chuyển trạng thái sang "${getStatusLabel(targetStatus)}"`)
        setShowRejectInput(false)
        setRejectionReason('')
        setConfirmTransition(null)
      }
      triggerRefresh()
    } catch (err: unknown) {
      if (activeDetail.current === selectedResv.id) handleDetailFailure(err, 'Không thể chuyển trạng thái đặt bàn')
    } finally {
      setIsSubmittingAction(false)
    }
  }

  // Contact outcome update
  const handleSaveContact = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedResv || actionsDisabled || !contactOutcomeInput.trim()) return
    setIsSubmittingAction(true)
    setDetailActionError(null)
    setDetailActionSuccess(null)

    try {
      const updated = await updateReservationContact(selectedResv.id, {
        expected_version: selectedResv.version,
        outcome: contactOutcomeInput.trim(),
      })
      if (activeDetail.current === updated.id) {
        setSelectedResv(updated)
        setDetailActionSuccess('Đã cập nhật kết quả liên hệ')
      }
      triggerRefresh()
    } catch (err: unknown) {
      if (activeDetail.current === selectedResv.id) handleDetailFailure(err, 'Lỗi cập nhật liên hệ')
    } finally {
      setIsSubmittingAction(false)
    }
  }

  // Internal note update
  const handleSaveNote = async (e: FormEvent) => {
    e.preventDefault()
    if (!selectedResv || actionsDisabled) return
    setIsSubmittingAction(true)
    setDetailActionError(null)
    setDetailActionSuccess(null)

    try {
      const updated = await updateReservationNote(selectedResv.id, {
        expected_version: selectedResv.version,
        internal_note: internalNoteInput.trim(),
      })
      if (activeDetail.current === updated.id) {
        setSelectedResv(updated)
        setDetailActionSuccess('Đã cập nhật ghi chú nội bộ')
      }
      triggerRefresh()
    } catch (err: unknown) {
      if (activeDetail.current === selectedResv.id) handleDetailFailure(err, 'Lỗi cập nhật ghi chú')
    } finally {
      setIsSubmittingAction(false)
    }
  }

  const getStatusLabel = (status: ReservationStatus): string => {
    switch (status) {
      case 'pending':
        return 'Chờ duyệt'
      case 'confirmed':
        return 'Đã xác nhận'
      case 'seated':
        return 'Đã vào bàn'
      case 'completed':
        return 'Hoàn tất'
      case 'rejected':
        return 'Từ chối'
      case 'cancelled':
        return 'Đã hủy'
      case 'no_show':
        return 'Vắng mặt'
    }
  }

  const getStatusBadge = (status: ReservationStatus) => (
    <AdminBadge tone={RESERVATION_STATUS[status].tone}>{RESERVATION_STATUS[status].label}</AdminBadge>
  )

  const formatVnDateTime = (isoString: string): string => {
    try {
      const d = new Date(isoString)
      return d.toLocaleTimeString('vi-VN', {
        timeZone: 'Asia/Ho_Chi_Minh',
        hour: '2-digit',
        minute: '2-digit',
      })
    } catch {
      return isoString
    }
  }

  return (
    <div className="space-y-6">
      <AdminPageHeader title="Quản lý Đặt bàn" description="Lịch hẹn, khách đến và thông tin xếp bàn." />

      <div className="space-y-3">
        <div className="grid gap-3 md:grid-cols-2">
          <div className="flex min-w-0 gap-2">
            <label htmlFor="resv-date" className="sr-only">Ngày:</label>
            <input
              id="resv-date"
              type="date"
              value={date}
              onChange={(e) => handleDateChange(e.target.value)}
              className="elera-input min-w-0 flex-1"
            />
            <button type="button" onClick={() => handleDateChange(getVietnamNow().isoDate)} className="elera-btn-secondary shrink-0 !px-3">
              Hôm nay
            </button>
            <button type="button" onClick={() => handleDateChange(getVietnamNow(new Date(Date.now() + 86_400_000)).isoDate)} className="elera-btn-secondary shrink-0 !px-3">
              Ngày mai
            </button>
          </div>

          <form onSubmit={handleSearchSubmit} className="flex min-w-0 gap-2">
            <div className="relative min-w-0 flex-1">
              <Search size={16} aria-hidden="true" className="pointer-events-none absolute top-1/2 left-3 -translate-y-1/2 text-(--muted)" />
              <input
                type="text"
                aria-label="Tìm mã đặt bàn, tên khách hoặc số điện thoại"
                placeholder="Mã đặt bàn, tên hoặc SĐT"
                value={searchTerm}
                onChange={(e) => setSearchDraft({ source: search, text: e.target.value })}
                className="elera-input w-full !pl-9"
              />
            </div>
            <button type="submit" className="elera-btn-secondary shrink-0">Tìm</button>
          </form>
        </div>

        <div className="admin-chip-row" role="group" aria-label="Lọc trạng thái đặt bàn">
          {MAIN_STATUSES.map((key) => (
            <button key={key} type="button" aria-pressed={statusFilter === key} onClick={() => handleStatusFilterChange(key)}
              className={`elera-filter-chip ${statusFilter === key ? 'selected' : ''}`}>
              {key === 'all' ? 'Tất cả' : RESERVATION_STATUS[key].label}
            </button>
          ))}
        </div>
        <AdminMoreFilters active={OTHER_STATUSES.some((key) => key === statusFilter)}>
          <div className="admin-chip-row" role="group" aria-label="Trạng thái khác">
            {OTHER_STATUSES.map((key) => (
              <button key={key} type="button" aria-pressed={statusFilter === key} onClick={() => handleStatusFilterChange(key)}
                className={`elera-filter-chip ${statusFilter === key ? 'selected' : ''}`}>
                {key === 'all' ? 'Tất cả' : RESERVATION_STATUS[key].label}
              </button>
            ))}
          </div>
        </AdminMoreFilters>
      </div>

      {/* Error Notice */}
      {error && (
        <div role="alert" className="p-4 bg-rose-50 rounded-xl text-[13px] text-rose-700 flex flex-wrap items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          <span>{error}</span>
          <button type="button" onClick={triggerRefresh} className="elera-btn-secondary min-h-11">Thử lại</button>
        </div>
      )}

      {isLoading && reservations.length === 0 ? (
        <AdminLoading variant="block" label="Đang tải danh sách đặt bàn..." />
      ) : reservations.length === 0 ? (
        !error && <div className="admin-panel"><AdminEmpty title="Không có đặt bàn nào phù hợp." hint="Thử chọn ngày hoặc trạng thái khác." /></div>
      ) : (
        <ul className="admin-card-grid" aria-label="Danh sách đặt bàn" aria-busy={isLoading}>
          {reservations.map(resv => (
            <li key={resv.id} className="admin-card">
              <div className="admin-card-top">
                <span className="admin-card-code">{resv.code}</span>
                {getStatusBadge(resv.status)}
              </div>
              <div className="admin-card-main !mt-1.5">
                <div>
                  <p className="admin-card-title">{resv.customer_name}</p>
                  <p className="admin-card-meta">{resv.guest_count} khách · {resv.area_name_snapshot || 'Quán xếp bàn'}</p>
                  <p className="admin-card-meta !mt-0">{resv.customer_phone}</p>
                </div>
                <div className="shrink-0 text-right">
                  <p className="admin-card-figure">{formatVnDateTime(resv.starts_at)}</p>
                  {!date && <time className="admin-card-meta block" dateTime={resv.starts_at}>{new Date(resv.starts_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</time>}
                </div>
              </div>
              {resv.contact_outcome && <p className="admin-card-meta mt-2 line-clamp-2 !text-(--ink-secondary)">{resv.contact_outcome}</p>}
              <div className="admin-card-actions">
                <button type="button" aria-label={`Chi tiết ${resv.code}`} className="elera-btn-secondary" onClick={() => openDetail(resv.id)}>
                  Chi tiết
                </button>
              </div>
            </li>
          ))}
        </ul>
      )}
      {nextCursor && <button type="button" className="elera-btn-secondary min-h-11" onClick={() => void loadMore()} disabled={isLoading || isLoadingMore}>
        {isLoadingMore ? 'Đang tải…' : 'Tải thêm đặt bàn'}
      </button>}

      <Dialog isOpen={Boolean(selectedId)} onClose={closeDetail} title="Chi tiết đặt bàn" closeOnOverlayClick={false} className="!max-w-2xl max-h-[calc(100dvh-2rem)] !overflow-y-auto p-4 sm:p-6">
        <div className="space-y-5">
            {/* Modal Header */}
            <div className="flex items-start justify-between gap-2 pb-4 border-b border-slate-200">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h3 className="break-all text-lg font-semibold text-slate-900 tabular-nums">
                    {selectedResv?.code || (detailActionError ? 'Chi tiết đặt bàn' : 'Đang tải...')}
                  </h3>
                  {selectedResv && getStatusBadge(selectedResv.status)}
                </div>
                {selectedResv && <p className="mt-1 text-[13px] text-slate-600">Nhận yêu cầu {new Date(selectedResv.created_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>}
              </div>
              <button
                type="button"
                onClick={closeDetail}
                aria-label="Đóng chi tiết đặt bàn"
                disabled={isSubmittingAction}
                className="elera-icon-btn shrink-0"
              >
                <X size={16} />
              </button>
            </div>

            {detailActionError && (
              <div role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">
                <p>{detailActionError}</p>
                {(!selectedResv || needsDetailReload) && <button type="button" className="elera-btn-secondary mt-2 min-h-11" onClick={() => setDetailRevision(value => value + 1)}>
                  Tải lại chi tiết
                </button>}
              </div>
            )}
            {isDetailLoading ? (
              <div className="py-12 text-center text-stone-500 text-sm">
                <RefreshCw className="animate-spin inline-block mr-2" size={16} />
                Đang tải thông tin chi tiết...
              </div>
            ) : selectedResv ? (
              <div className="space-y-6">
                {detailActionSuccess && (
                  <div role="status" className="p-3.5 bg-emerald-50 rounded-xl text-sm text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 size={15} className="shrink-0" />
                    <span>{detailActionSuccess}</span>
                  </div>
                )}

                {/* Main Information Card */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-(--sunken) rounded-[10px] text-[13px]">
                  <div>
                    <span className="text-stone-500 block mb-0.5">Khách hàng</span>
                    <strong className="text-slate-900 text-sm font-semibold block">
                      {selectedResv.customer_name}
                    </strong>
                    {sanitizePhoneHref(selectedResv.customer_phone) ? (
                      <a
                        href={sanitizePhoneHref(selectedResv.customer_phone)}
                        className="text-(--muted) inline-flex min-h-11 items-center hover:underline"
                      >
                        {selectedResv.customer_phone}
                      </a>
                    ) : (
                      <span className="text-(--muted) tabular-nums">{selectedResv.customer_phone}</span>
                    )}
                  </div>

                  <div>
                    <span className="text-stone-500 block mb-0.5">Thời gian dùng bữa</span>
                    <strong className="text-slate-900 font-semibold block">
                      {formatVnDateTime(selectedResv.starts_at)}
                    </strong>
                    <span className="text-slate-500 text-[13px]">
                      {new Date(selectedResv.starts_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                    </span>
                  </div>

                  <div>
                    <span className="text-stone-500 block mb-0.5">Số lượng khách</span>
                    <strong className="text-slate-900 text-sm font-semibold flex items-center gap-1">
                      <Users size={13} className="text-(--muted)" />
                      {selectedResv.guest_count} người
                    </strong>
                  </div>

                  <div>
                    <span className="text-stone-500 block mb-0.5">Khu vực ưu tiên</span>
                    <strong className="text-slate-900 font-semibold">
                      {selectedResv.area_name_snapshot || 'Mặc định'}
                    </strong>
                  </div>
                </div>

                {/* Customer Request Note */}
                {selectedResv.note && (
                  <div className="p-3.5 bg-(--sunken) rounded-[10px] text-[13px] space-y-1">
                    <span className="font-semibold text-slate-500">Ghi chú từ khách:</span>
                    <p className="text-slate-700">{selectedResv.note}</p>
                  </div>
                )}

                {/* State Transition Actions */}
                <div className="p-4 bg-(--sunken) rounded-[10px] space-y-3">
                  <h4 className="text-[15px] font-semibold text-(--ink)">
                    Thao tác chuyển trạng thái
                  </h4>

                  {selectedResv.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => handleTransition('confirmed')}
                        className="elera-btn-primary"
                      >
                        <CheckCircle2 size={14} />
                        <span>Xác nhận đặt bàn</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => setShowRejectInput(!showRejectInput)}
                        className="elera-btn-danger-soft"
                      >
                        <XCircle size={14} />
                        <span>Từ chối</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => setConfirmTransition({ status: 'cancelled', reason: 'Quán hủy theo yêu cầu' })}
                        className="elera-btn-secondary"
                      >
                        Hủy bàn
                      </button>
                    </div>
                  )}

                  {showRejectInput && selectedResv.status === 'pending' && (
                    <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                      <input
                        type="text"
                        aria-label="Lý do từ chối"
                        maxLength={500}
                        placeholder="Nhập lý do từ chối (hết bàn, sự cố...)"
                        value={rejectionReason}
                        onChange={(e) => setRejectionReason(e.target.value)}
                        className="elera-input"
                      />
                      <button
                        type="button"
                        disabled={actionsDisabled || !rejectionReason.trim()}
                        onClick={() => handleTransition('rejected', rejectionReason.trim())}
                        className="elera-btn-danger"
                      >
                        Xác nhận từ chối
                      </button>
                    </div>
                  )}

                  {selectedResv.status === 'confirmed' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => handleTransition('seated')}
                        className="min-h-11 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold text-[13px] transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserCheck size={14} />
                        <span>Khách đã đến (Vào bàn)</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => setConfirmTransition({ status: 'no_show', reason: 'Quá giờ ân hạn không đến' })}
                        className="min-h-11 px-4 py-2 rounded-xl bg-purple-900/60 hover:bg-purple-800/80 text-purple-200 font-semibold text-[13px] border border-purple-800/80 transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <AlertCircle size={14} />
                        <span>Báo vắng mặt</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => setConfirmTransition({ status: 'cancelled', reason: 'Khách báo hủy bàn' })}
                        className="elera-btn-secondary"
                      >
                        Hủy bàn
                      </button>
                    </div>
                  )}

                  {selectedResv.status === 'seated' && (
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => handleTransition('completed')}
                        className="min-h-11 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold text-[13px] transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 size={14} />
                        <span>Hoàn tất bữa ăn</span>
                      </button>
                    </div>
                  )}

                  {confirmTransition && (
                    <div className="space-y-2 rounded-xl bg-amber-50 p-3 text-sm">
                      <p>{confirmTransition.status === 'cancelled' ? 'Xác nhận hủy lượt đặt bàn này?' : 'Xác nhận khách không đến?'}</p>
                      <div className="flex flex-wrap gap-2">
                        <button type="button" className="elera-btn-primary min-h-11" disabled={actionsDisabled} onClick={() => void handleTransition(confirmTransition.status, confirmTransition.reason)}>
                          {confirmTransition.status === 'cancelled' ? 'Xác nhận hủy bàn' : 'Xác nhận vắng mặt'}
                        </button>
                        <button type="button" className="elera-btn-secondary min-h-11" disabled={isSubmittingAction} onClick={() => setConfirmTransition(null)}>Quay lại</button>
                      </div>
                    </div>
                  )}

                  {['completed', 'rejected', 'cancelled', 'no_show'].includes(selectedResv.status) && (
                    <p className="text-[13px] text-stone-500 italic">
                      Đặt bàn này đã ở trạng thái kết thúc ({getStatusLabel(selectedResv.status)}), không thể chuyển tiếp.
                    </p>
                  )}
                </div>

                {/* Contact Outcome Tracker */}
                <form
                  onSubmit={handleSaveContact}
                  className="p-4 bg-(--sunken) rounded-[10px] space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <label htmlFor="reservation-contact" className="text-[13px] font-semibold text-slate-600 flex items-center gap-1.5">
                      <PhoneCall size={13} className="text-(--muted)" />
                      <span>Ghi nhận liên hệ khách hàng</span>
                    </label>
                    {selectedResv.contacted_at && (
                      <span className="text-[13px] text-stone-500">
                        Lần gọi gần nhất: {new Date(selectedResv.contacted_at).toLocaleTimeString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                      </span>
                    )}
                  </div>

                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <input
                      type="text"
                      id="reservation-contact"
                      maxLength={500}
                      placeholder="Ví dụ: Đã gọi xác nhận 6 người lớn, chuẩn bị hoa..."
                      value={contactOutcomeInput}
                      onChange={(e) => setContactOutcomeInput(e.target.value)}
                      className="elera-input"
                    />
                    <button
                      type="submit"
                      disabled={actionsDisabled || !contactOutcomeInput.trim()}
                      className="elera-btn-secondary"
                    >
                      Lưu liên hệ
                    </button>
                  </div>
                </form>

                {/* Internal Note */}
                <form
                  onSubmit={handleSaveNote}
                  className="p-4 bg-(--sunken) rounded-[10px] space-y-2.5"
                >
                  <label htmlFor="reservation-note" className="text-[13px] font-semibold text-slate-700 flex items-center gap-1.5">
                    <Edit3 size={13} className="text-(--muted)" />
                    <span>Ghi chú nội bộ</span>
                  </label>

                  <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_auto]">
                    <input
                      type="text"
                      id="reservation-note"
                      maxLength={2000}
                      placeholder="Ví dụ: Xếp bàn số 4 khu sảnh trệt gần hồ cá..."
                      value={internalNoteInput}
                      onChange={(e) => setInternalNoteInput(e.target.value)}
                      className="elera-input"
                    />
                    <button
                      type="submit"
                      disabled={actionsDisabled}
                      className="elera-btn-secondary"
                    >
                      Lưu ghi chú
                    </button>
                  </div>
                </form>
              </div>
            ) : null}
        </div>
      </Dialog>
    </div>
  )
}
