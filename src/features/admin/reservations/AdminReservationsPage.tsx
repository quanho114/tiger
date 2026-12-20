import { useState, useEffect, useLayoutEffect, useRef, type FC, type FormEvent } from 'react'
import { useSearchParams } from 'react-router-dom'
import {
  Calendar,
  Clock,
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
import { AdminLoading } from '../components/AdminLoading'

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

  const getStatusBadge = (status: ReservationStatus) => {
    switch (status) {
      case 'pending':
        return (
          <span className="inline-flex items-center gap-1 bg-amber-50 text-amber-800 border border-amber-200 px-2.5 py-0.5 rounded-full font-medium text-xs">
            <Clock size={12} /> Chờ duyệt
          </span>
        )
      case 'confirmed':
        return (
          <span className="inline-flex items-center gap-1 bg-emerald-50 text-emerald-800 border border-emerald-200 px-2.5 py-0.5 rounded-full font-medium text-xs">
            <CheckCircle2 size={12} /> Đã xác nhận
          </span>
        )
      case 'seated':
        return (
          <span className="inline-flex items-center gap-1 bg-sky-50 text-sky-800 border border-sky-200 px-2.5 py-0.5 rounded-full font-medium text-xs">
            <UserCheck size={12} /> Đã vào bàn
          </span>
        )
      case 'completed':
        return (
          <span className="inline-flex items-center gap-1 bg-teal-50 text-teal-800 border border-teal-200 px-2.5 py-0.5 rounded-full font-medium text-xs">
            Hoàn tất
          </span>
        )
      case 'rejected':
        return (
          <span className="inline-flex items-center gap-1 bg-rose-50 text-rose-700 border border-rose-200 px-2.5 py-0.5 rounded-full font-medium text-xs">
            <XCircle size={12} /> Từ chối
          </span>
        )
      case 'cancelled':
        return (
          <span className="inline-flex items-center gap-1 bg-white text-slate-500 border border-slate-200 px-2.5 py-0.5 rounded-full font-medium text-xs">
            Đã hủy
          </span>
        )
      case 'no_show':
        return (
          <span className="inline-flex items-center gap-1 bg-purple-50 text-purple-800 border border-purple-200 px-2.5 py-0.5 rounded-full font-medium text-xs">
            <AlertCircle size={12} /> Vắng mặt
          </span>
        )
    }
  }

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
      <div>
        <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2.5">
          <Calendar className="text-amber-500" size={24} aria-hidden="true" />
          <span>Quản lý Đặt bàn</span>
        </h1>
        <p className="mt-1 text-sm text-slate-600">Lịch hẹn, khách đến và thông tin xếp bàn.</p>
      </div>

      {/* Filter Toolbar */}
      <div className="bg-white border border-slate-200 rounded-2xl p-4 space-y-4">
        <div className="flex flex-wrap items-center gap-3">
          {/* Date Selector */}
          <div className="flex min-h-11 items-center gap-2 bg-slate-50 border border-slate-200 rounded-xl px-3">
            <Calendar size={15} className="text-amber-500" />
            <label htmlFor="resv-date" className="text-xs text-slate-500 font-medium">
              Ngày:
            </label>
            <input
              id="resv-date"
              type="date"
              value={date}
              onChange={(e) => handleDateChange(e.target.value)}
              className="min-h-11 bg-transparent text-sm text-slate-800"
            />
          </div>

          {/* Quick Date Shortcuts */}
          <div className="flex items-center gap-1.5">
            <button
              onClick={() => handleDateChange(getVietnamNow().isoDate)}
              className="min-h-11 px-3 text-xs font-medium rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
            >
              Hôm nay
            </button>
            <button
              onClick={() => {
                handleDateChange(getVietnamNow(new Date(Date.now() + 86_400_000)).isoDate)
              }}
              className="min-h-11 px-3 text-xs font-medium rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 transition-colors"
            >
              Ngày mai
            </button>
          </div>

          {/* Search Form */}
          <form onSubmit={handleSearchSubmit} className="flex basis-full min-w-0 items-center gap-2 sm:basis-auto sm:flex-1">
            <div className="relative min-w-0 flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-stone-500" />
              <input
                type="text"
                aria-label="Tìm mã đặt bàn, tên khách hoặc số điện thoại"
                placeholder="Mã đặt bàn, tên khách hoặc SĐT"
                value={searchTerm}
                onChange={(e) => setSearchDraft({ source: search, text: e.target.value })}
                className="min-h-11 w-full bg-slate-50 border border-slate-200 rounded-xl pl-9 pr-3 py-2 text-sm text-slate-800 placeholder-stone-500 focus:outline-none focus:border-amber-500/50"
              />
            </div>
            <button
              type="submit"
              className="min-h-11 min-w-11 px-3 text-xs font-semibold bg-slate-100 hover:bg-slate-200 text-slate-700 rounded-xl transition-colors"
            >
              Tìm
            </button>
          </form>
        </div>

        {/* Status Filter Tabs */}
        <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 text-xs" role="group" aria-label="Lọc trạng thái đặt bàn">
          {(
            [
              { id: 'all', label: 'Tất cả' },
              { id: 'pending', label: 'Chờ duyệt' },
              { id: 'confirmed', label: 'Đã xác nhận' },
              { id: 'seated', label: 'Đã vào bàn' },
              { id: 'completed', label: 'Hoàn tất' },
              { id: 'no_show', label: 'Vắng mặt' },
              { id: 'cancelled', label: 'Đã hủy' },
              { id: 'rejected', label: 'Từ chối' },
            ] as const
          ).map((tab) => (
            <button
              key={tab.id}
              aria-pressed={statusFilter === tab.id}
              onClick={() => handleStatusFilterChange(tab.id)}
              className={`min-h-11 px-3 rounded-lg whitespace-nowrap font-medium transition-all ${
                statusFilter === tab.id
                  ? 'bg-amber-500 text-stone-950 font-semibold shadow-xs'
                  : 'bg-slate-50 text-slate-500 hover:text-slate-700 hover:bg-slate-100'
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>
      </div>

      {/* Error Notice */}
      {error && (
        <div role="alert" className="p-4 bg-rose-50 border border-rose-200 rounded-xl text-xs text-rose-700 flex flex-wrap items-center gap-2">
          <AlertCircle size={15} className="shrink-0" />
          <span>{error}</span>
          <button type="button" onClick={triggerRefresh} className="elera-btn-secondary min-h-11">Thử lại</button>
        </div>
      )}

      {isLoading && reservations.length === 0 ? (
        <AdminLoading variant="block" label="Đang tải danh sách đặt bàn..." />
      ) : reservations.length === 0 ? (
        !error && <p className="rounded-2xl border border-slate-200 bg-white p-8 text-center text-sm text-slate-600">Không có đặt bàn nào phù hợp.</p>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2" aria-label="Danh sách đặt bàn" aria-busy={isLoading}>
          {reservations.map(resv => (
            <li key={resv.id} className="min-w-0 rounded-2xl border border-slate-200 bg-white p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0 break-words">
                  <p className="text-sm font-semibold text-slate-900">{resv.customer_name}</p>
                  <p className="mt-0.5 text-xs text-slate-600">{resv.customer_phone}</p>
                </div>
                {getStatusBadge(resv.status)}
              </div>
              <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-sm text-slate-700">
                <span className="inline-flex flex-wrap items-center gap-1.5">
                  <Clock size={15} aria-hidden="true" />
                  {!date && <time dateTime={resv.starts_at}>{new Date(resv.starts_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })} ·</time>}
                  {formatVnDateTime(resv.starts_at)} – {formatVnDateTime(resv.ends_at)}
                </span>
                <span className="inline-flex items-center gap-1.5"><Users size={15} aria-hidden="true" /> {resv.guest_count} khách</span>
                <span className="break-words">{resv.area_name_snapshot || 'Quán xếp bàn'}</span>
              </div>
              {resv.contact_outcome && <p className="mt-2 line-clamp-2 break-words text-xs text-emerald-800">{resv.contact_outcome}</p>}
              <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2">
                <span className="break-all font-mono text-xs text-slate-600">{resv.code}</span>
                <button type="button" aria-label={`Chi tiết ${resv.code}`} className="elera-btn-secondary min-h-11" onClick={() => openDetail(resv.id)}>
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
                  <h3 className="break-all text-lg font-bold text-slate-900 font-mono">
                    {selectedResv?.code || (detailActionError ? 'Chi tiết đặt bàn' : 'Đang tải...')}
                  </h3>
                  {selectedResv && getStatusBadge(selectedResv.status)}
                </div>
                {selectedResv && <p className="mt-1 text-xs text-slate-600">Nhận yêu cầu {new Date(selectedResv.created_at).toLocaleString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}</p>}
              </div>
              <button
                type="button"
                onClick={closeDetail}
                aria-label="Đóng chi tiết đặt bàn"
                disabled={isSubmittingAction}
                className="size-11 shrink-0 rounded-full bg-slate-100 hover:bg-slate-200 text-slate-500 flex items-center justify-center transition-colors"
              >
                <X size={16} />
              </button>
            </div>

            {detailActionError && (
              <div role="alert" className="rounded-xl border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800">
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
                  <div role="status" className="p-3.5 bg-emerald-50 border border-emerald-200 rounded-xl text-sm text-emerald-800 flex items-center gap-2">
                    <CheckCircle2 size={15} className="shrink-0" />
                    <span>{detailActionSuccess}</span>
                  </div>
                )}

                {/* Main Information Card */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 p-4 bg-slate-50 rounded-2xl border border-slate-200 text-xs">
                  <div>
                    <span className="text-stone-500 block mb-0.5">Khách hàng</span>
                    <strong className="text-slate-900 text-sm font-semibold block">
                      {selectedResv.customer_name}
                    </strong>
                    {sanitizePhoneHref(selectedResv.customer_phone) ? (
                      <a
                        href={sanitizePhoneHref(selectedResv.customer_phone)}
                        className="text-amber-500 hover:underline font-mono"
                      >
                        {selectedResv.customer_phone}
                      </a>
                    ) : (
                      <span className="text-amber-500 font-mono">{selectedResv.customer_phone}</span>
                    )}
                  </div>

                  <div>
                    <span className="text-stone-500 block mb-0.5">Thời gian dùng bữa</span>
                    <strong className="text-slate-900 font-semibold block">
                      {formatVnDateTime(selectedResv.starts_at)}
                    </strong>
                    <span className="text-slate-500 text-[11px]">
                      {new Date(selectedResv.starts_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}
                    </span>
                  </div>

                  <div>
                    <span className="text-stone-500 block mb-0.5">Số lượng khách</span>
                    <strong className="text-slate-900 text-sm font-semibold flex items-center gap-1">
                      <Users size={13} className="text-amber-500" />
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
                  <div className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl text-xs space-y-1">
                    <span className="font-semibold text-slate-500">Ghi chú từ khách:</span>
                    <p className="text-slate-700">{selectedResv.note}</p>
                  </div>
                )}

                {/* State Transition Actions */}
                <div className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-3">
                  <h4 className="text-xs font-bold text-slate-600 uppercase tracking-wider">
                    Thao tác chuyển trạng thái
                  </h4>

                  {selectedResv.status === 'pending' && (
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => handleTransition('confirmed')}
                        className="min-h-11 px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 size={14} />
                        <span>Xác nhận đặt bàn</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => setShowRejectInput(!showRejectInput)}
                        className="min-h-11 px-4 py-2 rounded-xl bg-rose-50 hover:bg-rose-100 text-rose-700 font-semibold text-xs border border-rose-200 transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <XCircle size={14} />
                        <span>Từ chối</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => setConfirmTransition({ status: 'cancelled', reason: 'Quán hủy theo yêu cầu' })}
                        className="min-h-11 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-xs transition-colors cursor-pointer"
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
                        className="min-h-11 min-w-0 bg-white border border-rose-200 rounded-xl px-3 py-2 text-xs text-slate-800 placeholder-stone-500 focus:outline-none"
                      />
                      <button
                        type="button"
                        disabled={actionsDisabled || !rejectionReason.trim()}
                        onClick={() => handleTransition('rejected', rejectionReason.trim())}
                        className="min-h-11 px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white font-semibold text-xs transition-colors disabled:opacity-50 cursor-pointer"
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
                        className="min-h-11 px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <UserCheck size={14} />
                        <span>Khách đã đến (Vào bàn)</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => setConfirmTransition({ status: 'no_show', reason: 'Quá giờ ân hạn không đến' })}
                        className="min-h-11 px-4 py-2 rounded-xl bg-purple-900/60 hover:bg-purple-800/80 text-purple-200 font-semibold text-xs border border-purple-800/80 transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <AlertCircle size={14} />
                        <span>Báo vắng mặt</span>
                      </button>

                      <button
                        type="button"
                        disabled={actionsDisabled}
                        onClick={() => setConfirmTransition({ status: 'cancelled', reason: 'Khách báo hủy bàn' })}
                        className="min-h-11 px-3 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium text-xs transition-colors cursor-pointer"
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
                        className="min-h-11 px-4 py-2 rounded-xl bg-teal-600 hover:bg-teal-500 text-white font-semibold text-xs transition-colors flex items-center gap-1.5 cursor-pointer"
                      >
                        <CheckCircle2 size={14} />
                        <span>Hoàn tất bữa ăn</span>
                      </button>
                    </div>
                  )}

                  {confirmTransition && (
                    <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm">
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
                    <p className="text-xs text-stone-500 italic">
                      Đặt bàn này đã ở trạng thái kết thúc ({getStatusLabel(selectedResv.status)}), không thể chuyển tiếp.
                    </p>
                  )}
                </div>

                {/* Contact Outcome Tracker */}
                <form
                  onSubmit={handleSaveContact}
                  className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-1">
                    <label htmlFor="reservation-contact" className="text-xs font-bold text-slate-600 uppercase tracking-wider flex items-center gap-1.5">
                      <PhoneCall size={13} className="text-amber-500" />
                      <span>Ghi nhận liên hệ khách hàng</span>
                    </label>
                    {selectedResv.contacted_at && (
                      <span className="text-[11px] text-stone-500">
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
                      className="min-h-11 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 placeholder-stone-500 focus:outline-none focus:border-amber-500/50"
                    />
                    <button
                      type="submit"
                      disabled={actionsDisabled || !contactOutcomeInput.trim()}
                      className="min-h-11 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
                    >
                      Lưu liên hệ
                    </button>
                  </div>
                </form>

                {/* Internal Note */}
                <form
                  onSubmit={handleSaveNote}
                  className="p-4 bg-slate-50 border border-slate-200 rounded-2xl space-y-2.5"
                >
                  <label htmlFor="reservation-note" className="text-xs font-semibold text-slate-700 flex items-center gap-1.5">
                    <Edit3 size={13} className="text-amber-500" />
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
                      className="min-h-11 min-w-0 bg-white border border-slate-200 rounded-xl px-3 py-2 text-xs text-slate-800 placeholder-stone-500 focus:outline-none focus:border-amber-500/50"
                    />
                    <button
                      type="submit"
                      disabled={actionsDisabled}
                      className="min-h-11 px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 text-slate-700 text-xs font-semibold transition-colors disabled:opacity-50 cursor-pointer"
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
