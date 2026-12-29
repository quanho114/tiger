import { useState, useEffect, useCallback, type FC } from 'react'
import {
  X,
  CheckCircle2,
  ChefHat,
  Armchair,
  Truck,
  Ban,
  XCircle,
  Banknote,
  AlertCircle,
  RotateCcw,
} from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { ApiError } from '@/shared/lib/api/types'
import { AdminBadge } from '../components/AdminCard'
import { ORDER_STATUS, PAYMENT_STATUS } from './orderStatus'
import type { AdminOrderDetail, OrderStatus, PaymentMethod } from '../types'

interface AdminOrderDetailModalProps {
  orderId: string
  onClose: () => void
  onOrderUpdated: () => void
}

export const AdminOrderDetailModal: FC<AdminOrderDetailModalProps> = ({
  orderId,
  onClose,
  onOrderUpdated,
}) => {
  const [detail, setDetail] = useState<AdminOrderDetail | null>(null)
  const [isLoading, setIsLoading] = useState<boolean>(true)
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  // Internal Note state
  const [internalNote, setInternalNote] = useState<string>('')
  const [isSavingNote, setIsSavingNote] = useState<boolean>(false)
  const [noteConflict, setNoteConflict] = useState(false)

  // Transition reason dialog
  const [reasonModal, setReasonModal] = useState<{
    targetStatus: OrderStatus
    title: string
  } | null>(null)
  const [transitionReason, setTransitionReason] = useState<string>('')

  // Payment action state
  const [paymentModal, setPaymentModal] = useState<{
    event: 'paid' | 'refunded' | 'corrected'
    title: string
  } | null>(null)
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('cash')
  const [paymentReason, setPaymentReason] = useState<string>('')
  const [isProcessingPayment, setIsProcessingPayment] = useState<boolean>(false)

  const loadOrderDetail = useCallback(async (conflictMessage?: string, preserveNote = false) => {
    try {
      setIsLoading(true)
      setErrorMessage(null)
      const res = await adminApi.get<AdminOrderDetail>(`/orders/${orderId}`)
      setDetail(res.data)
      if (!preserveNote) {
        setInternalNote(res.data.order.internal_note || '')
        setNoteConflict(false)
      }
      if (conflictMessage) setErrorMessage(conflictMessage)
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Không thể tải chi tiết đơn hàng')
    } finally {
      setIsLoading(false)
    }
  }, [orderId])

  useEffect(() => {
    void loadOrderDetail()
  }, [loadOrderDetail])

  const handleSaveInternalNote = async () => {
    if (!detail || isLoading || isSubmitting || isProcessingPayment || isSavingNote) return
    setIsSavingNote(true)
    setErrorMessage(null)
    setSuccessMessage(null)

    try {
      await adminApi.patch(
        `/orders/${detail.order.id}/note`,
        {
          internal_note: internalNote,
          expected_version: detail.order.version,
        }
      )

      await loadOrderDetail()
      setSuccessMessage('Đã lưu ghi chú nội bộ thành công.')
      onOrderUpdated()
    } catch (err: unknown) {
      if (err instanceof ApiError && err.code === 'VERSION_CONFLICT') {
        setNoteConflict(true)
        await loadOrderDetail('Đơn đã được cập nhật ở phiên khác. Đối chiếu ghi chú bên dưới trước khi lưu lại.', true)
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Lỗi lưu ghi chú nội bộ')
      }
    } finally {
      setIsSavingNote(false)
    }
  }

  const handleExecutePayment = async () => {
    if (!detail || !paymentModal || isLoading || isSubmitting || isProcessingPayment || isSavingNote) return
    if (
      (paymentModal.event === 'refunded' || paymentModal.event === 'corrected') &&
      !paymentReason.trim()
    ) {
      setErrorMessage('Lý do là bắt buộc khi hoàn tiền hoặc điều chỉnh thanh toán.')
      return
    }

    setIsProcessingPayment(true)
    setErrorMessage(null)
    setSuccessMessage(null)

    try {
      const idempotencyKey = crypto.randomUUID()
      await adminApi.post(
        `/orders/${detail.order.id}/payment`,
        {
          expected_version: detail.order.version,
          event: paymentModal.event,
          method: paymentModal.event === 'paid' ? paymentMethod : undefined,
          reason: paymentReason.trim() || undefined,
        },
        {
          headers: {
            'Idempotency-Key': idempotencyKey,
          },
        }
      )

      setSuccessMessage(
        paymentModal.event === 'paid'
          ? 'Ghi nhận thanh toán thành công.'
          : paymentModal.event === 'refunded'
          ? 'Ghi nhận hoàn tiền thành công.'
          : 'Đã điều chỉnh trạng thái về chưa thanh toán.'
      )
      setPaymentModal(null)
      setPaymentReason('')
      await loadOrderDetail()
      onOrderUpdated()
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.code === 'VERSION_CONFLICT') {
          await loadOrderDetail('Đơn đã được cập nhật ở phiên khác. Kiểm tra thông tin mới trước khi ghi nhận thanh toán.')
        } else {
          setErrorMessage(err.message)
        }
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Lỗi xử lý thanh toán')
      }
    } finally {
      setIsProcessingPayment(false)
    }
  }

  const handleExecuteTransition = async (targetStatus: OrderStatus, reason?: string) => {
    if (!detail || isLoading || isSubmitting || isProcessingPayment || isSavingNote) return

    const cleanReason = reason?.trim()
    if ((targetStatus === 'cancelled' || targetStatus === 'rejected') && !cleanReason) {
      setErrorMessage('Nhập lý do hủy hoặc từ chối đơn.')
      return
    }

    if (
      (targetStatus === 'cancelled' || targetStatus === 'rejected') &&
      detail.order.payment_status === 'paid'
    ) {
      setErrorMessage(
        'Không thể hủy/từ chối đơn đã thanh toán: Cần thực hiện "Hoàn tiền (Refund)" trước khi hủy đơn.'
      )
      return
    }

    setIsSubmitting(true)
    setErrorMessage(null)
    setSuccessMessage(null)

    try {
      await adminApi.post(`/orders/${detail.order.id}/transition`, {
        target_status: targetStatus,
        expected_version: detail.order.version,
        reason: cleanReason || undefined,
      })

      setSuccessMessage(`Đã chuyển trạng thái đơn sang "${targetStatus}" thành công.`)
      setReasonModal(null)
      setTransitionReason('')
      await loadOrderDetail()
      onOrderUpdated()
    } catch (err: unknown) {
      if (err instanceof ApiError) {
        if (err.code === 'VERSION_CONFLICT') {
          await loadOrderDetail('Đơn vừa được cập nhật ở phiên khác. Kiểm tra trạng thái mới trước khi thử lại.')
        } else if (err.code === 'PAYMENT_REQUIRED') {
          setErrorMessage('Không thể hoàn thành đơn: Đơn hàng chưa thanh toán.')
        } else if (err.code === 'PAID_ORDER_NOT_REFUNDED') {
          setErrorMessage('Đơn đã thanh toán: Cần ghi nhận Hoàn tiền trước khi hủy hoặc từ chối.')
        } else if (err.code === 'INVALID_STATE_TRANSITION') {
          setErrorMessage(`Chuyển trạng thái không hợp lệ: Không thể chuyển từ "${detail.order.status}" sang "${targetStatus}".`)
        } else {
          setErrorMessage(err.message)
        }
      } else {
        setErrorMessage(err instanceof Error ? err.message : 'Lỗi cập nhật trạng thái')
      }
    } finally {
      setIsSubmitting(false)
    }
  }

  const renderTransitionButtons = () => {
    if (!detail) return null
    const { status, order_type, payment_status } = detail.order

    if (status === 'completed' || status === 'cancelled' || status === 'rejected') {
      return (
        <div className="p-3 bg-(--sunken) rounded-xl border border-(--stroke) text-(--muted) text-[13px] text-center font-medium">
          Đơn hàng đã ở trạng thái kết thúc ({status}). Không thể thay đổi thêm.
        </div>
      )
    }

    const awaitingMutation = isSubmitting || isLoading || isSavingNote || isProcessingPayment
    const isPaid = payment_status === 'paid'

    return (
      <div className="flex flex-wrap items-center gap-2">
        {status === 'pending' && (
          <>
            <button
              type="button"
              onClick={() => handleExecuteTransition('confirmed')}
              disabled={awaitingMutation}
              className="elera-btn-accent disabled:opacity-50"
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Tiếp nhận đơn</span>
            </button>
            <button
              type="button"
              onClick={() =>
                setReasonModal({
                  targetStatus: 'rejected',
                  title: 'Từ chối đơn hàng',
                })
              }
              disabled={awaitingMutation || isPaid}
              title={isPaid ? 'Hoàn tiền trước khi từ chối đơn' : undefined}
              className="elera-btn-secondary text-rose-700 hover:text-rose-800 hover:bg-rose-50 border-rose-200"
            >
              <XCircle className="w-4 h-4" />
              <span>Từ chối đơn</span>
            </button>
          </>
        )}

        {status === 'confirmed' && (
          <button
            type="button"
            onClick={() => handleExecuteTransition('preparing')}
            disabled={awaitingMutation}
            className="elera-btn-primary disabled:opacity-50"
          >
            <ChefHat className="w-4 h-4" />
            <span>Chuyển bếp chế biến</span>
          </button>
        )}

        {status === 'preparing' && (
          <>
            {order_type === 'dine_in' ? (
              <button
                type="button"
                onClick={() => handleExecuteTransition('served')}
                disabled={awaitingMutation}
                className="elera-btn-accent disabled:opacity-50"
              >
                <Armchair className="w-4 h-4" />
                <span>Đã phục vụ ra bàn</span>
              </button>
            ) : order_type === 'takeaway' ? (
              <div className="flex flex-col sm:flex-row sm:items-center gap-3">
                {payment_status !== 'paid' ? (
                  <div className="flex items-center space-x-1.5 text-[13px] text-(--warning) bg-(--warning-soft) border border-(--warning-line) px-3 py-1.5 rounded-lg font-medium">
                    <AlertCircle className="w-4 h-4 text-(--warning) shrink-0" />
                    <span>Chưa thanh toán: Cần ghi nhận thanh toán trước khi hoàn thành đơn.</span>
                  </div>
                ) : null}
                <button
                  type="button"
                  onClick={() => handleExecuteTransition('completed')}
                  disabled={awaitingMutation || !isPaid}
                  className="elera-btn-accent disabled:opacity-40 disabled:cursor-not-allowed"
                  title={payment_status !== 'paid' ? 'Chưa thanh toán' : 'Bàn giao cho khách, hoàn thành đơn mang đi'}
                >
                  <CheckCircle2 className="w-4 h-4" />
                  <span>Bàn giao cho khách (Hoàn thành)</span>
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => handleExecuteTransition('delivering')}
                disabled={awaitingMutation}
                className="elera-btn-primary disabled:opacity-50"
              >
                <Truck className="w-4 h-4" />
                <span>Bắt đầu giao hàng (Shipper)</span>
              </button>
            )}
          </>
        )}

        {(status === 'confirmed' || status === 'preparing') && (
          <>
            <button
              type="button"
              onClick={() => setReasonModal({ targetStatus: 'cancelled', title: 'Hủy đơn hàng' })}
              disabled={awaitingMutation || isPaid}
              className="elera-btn-secondary text-rose-700 hover:bg-rose-50 border-rose-200 disabled:opacity-50"
              title={isPaid ? 'Đơn đã thanh toán, phải hoàn tiền trước khi hủy' : undefined}
            >
              <Ban className="size-4" aria-hidden="true" />
              Hủy đơn
            </button>
            {isPaid && <p className="text-[13px] text-rose-700">Đơn đã thanh toán, phải hoàn tiền trước khi hủy.</p>}
          </>
        )}

        {(status === 'served' || status === 'delivering') && (
          <div className="flex flex-col sm:flex-row sm:items-center gap-3">
            {payment_status !== 'paid' ? (
              <div className="flex items-center space-x-1.5 text-[13px] text-(--warning) bg-(--warning-soft) border border-(--warning-line) px-3 py-1.5 rounded-lg font-medium">
                <AlertCircle className="w-4 h-4 text-(--warning) shrink-0" />
                <span>Chưa thanh toán: Cần ghi nhận thanh toán trước khi hoàn thành đơn.</span>
              </div>
            ) : null}

            <button
              type="button"
              onClick={() => handleExecuteTransition('completed')}
              disabled={awaitingMutation || !isPaid}
              className="elera-btn-accent disabled:opacity-40 disabled:cursor-not-allowed"
              title={payment_status !== 'paid' ? 'Chưa thanh toán' : 'Hoàn thành đơn hàng'}
            >
              <CheckCircle2 className="w-4 h-4" />
              <span>Hoàn thành đơn hàng</span>
            </button>
          </div>
        )}
      </div>
    )
  }

  const renderPaymentButtons = () => {
    if (!detail) return null
    const { status, payment_status } = detail.order

    return (
      <div className="flex flex-wrap items-center gap-2">
        {payment_status === 'unpaid' && !['cancelled', 'rejected'].includes(status) && (
          <button
            type="button"
            onClick={() =>
              setPaymentModal({
                event: 'paid',
                title: `Ghi nhận thanh toán đơn ${detail.order.code}`,
              })
            }
            disabled={isSubmitting || isProcessingPayment}
            className="elera-btn-accent disabled:opacity-50"
          >
            <Banknote className="w-4 h-4" />
            <span>Ghi nhận thanh toán</span>
          </button>
        )}

        {payment_status === 'paid' && (
          <>
            <button
              type="button"
              onClick={() =>
                setPaymentModal({
                  event: 'refunded',
                  title: `Ghi nhận hoàn tiền đơn ${detail.order.code}`,
                })
              }
              disabled={isSubmitting || isProcessingPayment}
              className="elera-btn-secondary text-rose-700 hover:text-rose-800 hover:bg-rose-50 border-rose-200 disabled:opacity-50"
            >
              <RotateCcw className="w-4 h-4" />
              <span>Hoàn tiền (Refund)</span>
            </button>

            {!['completed', 'cancelled', 'rejected'].includes(status) && (
              <button
                type="button"
                onClick={() =>
                  setPaymentModal({
                    event: 'corrected',
                    title: `Điều chỉnh về chưa thanh toán đơn ${detail.order.code}`,
                  })
                }
                disabled={isSubmitting || isProcessingPayment}
                className="elera-btn-secondary disabled:opacity-50"
                title="Sửa nhầm lẫn khi lỡ bấm thanh toán"
              >
                <span>Điều chỉnh về Chưa thanh toán</span>
              </button>
            )}
          </>
        )}
      </div>
    )
  }

  return (
    <div className="fixed inset-0 z-50 bg-black/40 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-6 font-sans">
      <div role="dialog" aria-modal="true" aria-labelledby="admin-order-title" inert={Boolean(paymentModal || reasonModal)} className="bg-white border border-(--stroke) rounded-t-2xl sm:rounded-2xl w-full max-w-4xl max-h-[96dvh] sm:max-h-[92dvh] flex flex-col shadow-2xl overflow-hidden elera-animate-modal">
        {/* Modal Header */}
        <div className="px-4 sm:px-6 py-3 bg-(--sunken) border-b border-(--stroke) flex items-center justify-between gap-3">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <h2 id="admin-order-title" className="text-base sm:text-lg font-semibold text-(--ink) wrap-anywhere">
              {`Chi tiết đơn hàng ${detail ? detail.order.code : 'Đang tải...'}`}
            </h2>
            {detail && (
              <span className="text-[13px] px-2.5 py-0.5 rounded-full tabular-nums bg-(--sunken) text-(--ink-secondary) font-semibold">
                v{detail.order.version}
              </span>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Đóng chi tiết đơn hàng"
            className="elera-icon-btn min-h-11 min-w-11 shrink-0 rounded-lg"
          >
            <X className="w-4 h-4 text-(--muted)" />
          </button>
        </div>

        {/* Modal Content */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 sm:p-6 space-y-5">
          {isLoading && !detail && (
            <div className="py-20 flex flex-col items-center justify-center text-(--muted)">
              <div className="w-8 h-8 border-2 border-(--accent) border-t-transparent rounded-full animate-spin mb-3" />
              <p className="text-[13px]">Đang tải chi tiết đơn hàng...</p>
            </div>
          )}

          {errorMessage && !paymentModal && !reasonModal && (
            <div role="alert" className="p-3.5 bg-rose-50 rounded-xl text-[13px] text-rose-700">
              {errorMessage}
            </div>
          )}
          {errorMessage && !detail && !isLoading && (
            <button type="button" className="elera-btn-secondary" onClick={() => void loadOrderDetail()}>Thử lại</button>
          )}

          {successMessage && (
            <div role="status" className="p-3.5 bg-(--success-soft) border border-(--success-line) rounded-xl text-[13px] text-(--success) font-medium">
              {successMessage}
            </div>
          )}

          {detail && (
            <>
              {/* Order State & Summary Banner */}
              <div className="bg-(--sunken) p-4 rounded-[10px] grid grid-cols-2 sm:grid-cols-4 gap-4 text-[13px]">
                <div>
                  <span className="text-(--muted) block font-medium">Trạng thái đơn</span>
                  <span className="mt-1 block"><AdminBadge tone={ORDER_STATUS[detail.order.status].tone}>{ORDER_STATUS[detail.order.status].label}</AdminBadge></span>
                </div>
                <div>
                  <span className="text-(--muted) block font-medium">Thanh toán</span>
                  <span className="mt-1 block"><AdminBadge tone={PAYMENT_STATUS[detail.order.payment_status].tone}>{PAYMENT_STATUS[detail.order.payment_status].label}</AdminBadge></span>
                </div>
                <div>
                  <span className="text-(--muted) block font-medium">Loại đơn</span>
                  <span className="text-sm font-semibold text-(--ink) mt-0.5 block">
                    {detail.order.order_type === 'dine_in'
                      ? 'Tại bàn'
                      : detail.order.order_type === 'takeaway'
                      ? 'Mang đi'
                      : 'Giao hàng'}
                  </span>
                </div>
                <div>
                  <span className="text-(--muted) block font-medium">Tổng thanh toán</span>
                  <span className="text-base font-semibold tabular-nums text-(--ink) mt-0.5 block">
                    {detail.order.total_vnd.toLocaleString('vi-VN')}đ
                  </span>
                </div>
              </div>

              {/* Action Bar */}
              <div className="p-4 bg-(--sunken) rounded-[10px] space-y-4">
                <div>
                  <h3 className="text-[15px] leading-6 font-semibold text-(--ink) mb-2">
                    Thao tác trạng thái
                  </h3>
                  {renderTransitionButtons()}
                </div>

                <div className="pt-3 border-t border-(--stroke)">
                  <h3 className="text-[15px] leading-6 font-semibold text-(--ink) mb-2">
                    Thao tác thanh toán
                  </h3>
                  {renderPaymentButtons()}
                </div>
              </div>

              {/* Customer / Dine-in Info & Internal Staff Note */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-[13px]">
                <div className="bg-white p-4 rounded-[12px] border border-(--stroke) space-y-2">
                  <h3 className="text-[15px] leading-6 font-semibold text-(--ink) mb-2">
                    Thông tin phục vụ
                  </h3>
                  {detail.order.order_type === 'dine_in' ? (
                    <div className="space-y-1">
                      <p className="text-(--ink-secondary)">
                        Bàn phục vụ:{' '}
                        <strong className="text-(--ink)">
                          {detail.order.table_name_snapshot || 'Bàn không tên'}
                        </strong>
                      </p>
                      <p className="text-(--muted) tabular-nums text-[13px]">
                        Mã phiên (visit): {detail.order.table_visit_id || 'N/A'}
                      </p>
                    </div>
                  ) : detail.order.order_type === 'takeaway' ? (
                    <div className="space-y-1">
                      <p className="text-(--ink-secondary)">
                        Người nhận:{' '}
                        <strong className="text-(--ink)">
                          {detail.order.customer_name || 'Khách vãng lai'}
                        </strong>
                      </p>
                      <p className="text-(--ink-secondary)">
                        SĐT liên hệ:{' '}
                        <strong className="text-(--ink) tabular-nums">
                          {detail.order.customer_phone || 'Chưa cung cấp'}
                        </strong>
                      </p>
                      <p className="text-(--ink-secondary)">
                        Giờ nhận:{' '}
                        <span className="text-(--ink)">
                          {detail.order.pickup_time || 'Càng sớm càng tốt'}
                        </span>
                      </p>
                      <p className="text-(--ink-secondary)">
                        Nhận tại:{' '}
                        <span className="text-(--ink)">Tiger 345 – Vĩnh An, Vĩnh Cửu</span>
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <p className="text-(--ink-secondary)">
                        Người nhận:{' '}
                        <strong className="text-(--ink)">
                          {detail.order.customer_name || 'Khách vãng lai'}
                        </strong>
                      </p>
                      <p className="text-(--ink-secondary)">
                        SĐT liên hệ:{' '}
                        <strong className="text-(--ink) tabular-nums">
                          {detail.order.customer_phone || 'Chưa cung cấp'}
                        </strong>
                      </p>
                      <p className="text-(--ink-secondary)">
                        Địa chỉ nhận món:{' '}
                        <span className="text-(--ink)">
                          {detail.order.address_snapshot || 'Không có địa chỉ'}
                        </span>
                      </p>
                    </div>
                  )}

                  {detail.order.note && (
                    <div className="mt-3 pt-3 border-t border-(--stroke)">
                      <span className="text-(--warning) font-semibold block">Ghi chú từ khách:</span>
                      <p className="text-(--ink-secondary) italic mt-0.5">{detail.order.note}</p>
                    </div>
                  )}
                </div>

                {/* Internal Staff Note */}
                <div className="bg-white p-4 rounded-[12px] border border-(--stroke) space-y-2 flex flex-col justify-between">
                  <div>
                    <label htmlFor="admin-order-internal-note" className="block text-[15px] leading-6 font-semibold">
                      Ghi chú nội bộ (Bếp &amp; Quản lý)
                    </label>
                    <p className="text-[13px] text-(--muted) mt-0.5">
                      Chỉ bếp và quản lý thấy ghi chú này.
                    </p>
                    {noteConflict && (
                      <p className="mt-2 wrap-anywhere rounded-lg bg-amber-50 p-2 text-sm whitespace-pre-wrap text-amber-900">
                        <strong>Ghi chú trên hệ thống</strong>{'\n'}{detail.order.internal_note || 'Chưa có ghi chú.'}
                      </p>
                    )}
                    <textarea
                      id="admin-order-internal-note"
                      rows={3}
                      value={internalNote}
                      disabled={isSavingNote}
                      onChange={(e) => setInternalNote(e.target.value)}
                      placeholder="VD: Khách dặn làm ít cay, đã xin lỗi vì bàn chờ lâu..."
                      className="elera-input mt-2 w-full"
                    />
                  </div>
                  <div className="flex justify-end pt-2">
                    <button
                      type="button"
                      onClick={handleSaveInternalNote}
                      disabled={isSavingNote}
                      className="elera-btn-secondary text-[13px]"
                    >
                      {isSavingNote ? 'Đang lưu...' : 'Lưu ghi chú'}
                    </button>
                  </div>
                </div>
              </div>

              {/* Items List */}
              <div className="bg-white rounded-xl border border-(--stroke) overflow-hidden">
                <div className="px-4 py-3 border-b border-(--stroke) bg-(--sunken) flex justify-between items-center">
                  <h3 className="text-[15px] leading-6 font-semibold text-(--ink) mb-2">
                    Danh sách món gọi ({detail.items?.length || 0})
                  </h3>
                  <span className="text-[13px] font-medium text-(--muted)">
                    Tạm tính: <strong className="text-(--ink)">{detail.order.subtotal_vnd.toLocaleString('vi-VN')}đ</strong>
                  </span>
                </div>
                <div className="divide-y divide-(--stroke)">
                  {(detail.items || []).map((item) => {
                    const itemName = (item as unknown as { item_name?: string; item_name_snapshot?: string }).item_name || (item as unknown as { item_name?: string; item_name_snapshot?: string }).item_name_snapshot || item.name_snapshot
                    const unitPrice = (item as unknown as { unit_price_vnd?: number }).unit_price_vnd ?? item.price_vnd ?? 0
                    const lineTotal = (item as unknown as { line_total_vnd?: number }).line_total_vnd ?? item.subtotal_vnd ?? (unitPrice * item.quantity)
                    const itemNote = (item as unknown as { customer_note?: string }).customer_note || item.note

                    return (
                      <div key={item.id} className="p-3.5 flex items-center justify-between text-[13px] hover:bg-(--sunken) transition">
                        <div className="space-y-0.5">
                          <span className="font-semibold text-(--ink) text-sm">
                            {itemName}
                          </span>
                          {itemNote && (
                            <p className="text-[13px] text-(--warning) italic">
                              Yêu cầu: {itemNote}
                            </p>
                          )}
                          <p className="text-(--muted) text-[13px] tabular-nums">
                            {unitPrice.toLocaleString('vi-VN')}đ x {item.quantity}
                          </p>
                        </div>
                        <div className="text-right tabular-nums font-semibold text-(--ink)">
                          {lineTotal.toLocaleString('vi-VN')}đ
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>

              {/* Status History Timeline */}
              <div className="bg-white p-4 rounded-[12px] border border-(--stroke) space-y-3">
                <h3 className="text-[15px] leading-6 font-semibold text-(--ink) mb-2">
                  Lịch sử thay đổi trạng thái (Audit Timeline)
                </h3>
                <div className="space-y-2">
                  {(detail.status_history || (detail as unknown as { timeline?: typeof detail.status_history }).timeline || []).map((hist) => (
                    <div
                      key={hist.id}
                      className="text-[13px] flex flex-col sm:flex-row sm:items-center justify-between p-2.5 bg-(--sunken) rounded-[10px] gap-1"
                    >
                      <div className="flex items-center space-x-2">
                        <span className="w-2 h-2 rounded-full bg-(--accent)" />
                        <span className="tabular-nums text-(--ink-secondary)">
                          {hist.from_status ? `${ORDER_STATUS[hist.from_status].label} → ` : 'Khởi tạo → '}
                          <strong className="text-(--ink)">{ORDER_STATUS[hist.to_status].label}</strong>
                        </span>
                        {hist.reason && (
                          <span className="text-rose-600 italic">({hist.reason})</span>
                        )}
                      </div>
                      <div className="text-(--muted) tabular-nums text-[13px] flex items-center space-x-2">
                        <span>bởi {hist.actor_name || 'Hệ thống'}</span>
                        <span>•</span>
                        <span>{new Date(hist.created_at).toLocaleString('vi-VN')}</span>
                      </div>
                    </div>
                  ))}
                </div>
              </div>

              {/* Payment Events Audit Timeline */}
              {detail.payment_events && detail.payment_events.length > 0 && (
                <div className="bg-white p-4 rounded-[12px] border border-(--stroke) space-y-3">
                  <h3 className="text-[15px] leading-6 font-semibold text-(--ink) mb-2">
                    Lịch sử thanh toán &amp; sự kiện tiền tệ
                  </h3>
                  <div className="space-y-2">
                    {detail.payment_events.map((evt) => (
                      <div
                        key={evt.id}
                        className="text-[13px] flex flex-col sm:flex-row sm:items-center justify-between p-2.5 bg-(--sunken) rounded-[10px] gap-1.5"
                      >
                        <div className="flex items-center space-x-2">
                          <span
                            className={`w-2 h-2 rounded-full ${
                              evt.event === 'paid'
                                ? 'bg-(--accent)'
                                : evt.event === 'refunded'
                                ? 'bg-rose-500'
                                : 'bg-(--warning)'
                            }`}
                          />
                          <span className="tabular-nums font-semibold text-(--ink)">
                            {evt.event === 'paid'
                              ? evt.method === 'cash'
                                ? `Thu tiền mặt: +${evt.amount_vnd.toLocaleString('vi-VN')} đ`
                                : `Chuyển khoản: +${evt.amount_vnd.toLocaleString('vi-VN')} đ`
                              : evt.event === 'refunded'
                              ? `Hoàn tiền: -${evt.amount_vnd.toLocaleString('vi-VN')} đ`
                              : `Điều chỉnh: ${evt.amount_vnd.toLocaleString('vi-VN')} đ`}
                          </span>
                          {evt.reason && (
                            <span className="text-(--warning) italic">({evt.reason})</span>
                          )}
                        </div>
                        <div className="text-(--muted) tabular-nums text-[13px] flex items-center space-x-2">
                          <span>bởi {evt.actor_admin_name || 'Admin'}</span>
                          <span>•</span>
                          <span>{new Date(evt.created_at).toLocaleString('vi-VN')}</span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-3.5 bg-(--sunken) border-t border-(--stroke) flex justify-end">
          <button
            type="button"
            onClick={onClose}
            className="elera-btn-secondary font-semibold text-[13px]"
          >
            Đóng
          </button>
        </div>
      </div>

      {/* Payment Dialog Modal */}
      {paymentModal && (
        <div className="fixed inset-0 z-60 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="admin-payment-title" className="bg-white border border-(--stroke) rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[92dvh] overflow-y-auto shadow-2xl space-y-4 elera-animate-modal">
            <h3 id="admin-payment-title" className="text-sm font-semibold text-(--ink)">{paymentModal.title}</h3>
            {errorMessage && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{errorMessage}</p>}

            {paymentModal.event === 'paid' && (
              <div>
                <label className="text-[13px] text-(--ink-secondary) block font-medium mb-1.5">
                  Phương thức thanh toán:
                </label>
                <div className="grid grid-cols-2 gap-2">
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('cash')}
                    aria-pressed={paymentMethod === 'cash'}
                    className={`py-2 px-3 text-[13px] font-semibold rounded-xl border text-center transition ${
                      paymentMethod === 'cash'
                        ? 'bg-(--accent) text-white border-(--accent)'
                        : 'bg-white text-(--ink-secondary) border-(--stroke) hover:bg-(--sunken)'
                    }`}
                  >
                    💵 Tiền mặt (Cash)
                  </button>
                  <button
                    type="button"
                    onClick={() => setPaymentMethod('bank_transfer')}
                    aria-pressed={paymentMethod === 'bank_transfer'}
                    className={`py-2 px-3 text-[13px] font-semibold rounded-xl border text-center transition ${
                      paymentMethod === 'bank_transfer'
                        ? 'bg-(--accent) text-white border-(--accent)'
                        : 'bg-white text-(--ink-secondary) border-(--stroke) hover:bg-(--sunken)'
                    }`}
                  >
                    🏦 Chuyển khoản (Bank)
                  </button>
                </div>
              </div>
            )}

            <div>
              <label htmlFor="admin-payment-reason" className="text-sm text-(--ink-secondary) block font-medium mb-1">
                {paymentModal.event === 'paid'
                  ? 'Ghi chú thanh toán (tùy chọn):'
                  : 'Lý do bắt buộc:'}
              </label>
              <input
                id="admin-payment-reason"
                type="text"
                autoFocus
                value={paymentReason}
                onChange={(e) => setPaymentReason(e.target.value)}
                placeholder={
                  paymentModal.event === 'paid'
                    ? 'Ghi chú thanh toán...'
                    : paymentModal.event === 'refunded'
                    ? 'Lý do hoàn tiền...'
                    : 'Lý do điều chỉnh...'
                }
                className="elera-input w-full"
              />
            </div>

            <div className="flex justify-end space-x-2 pt-2 border-t border-(--stroke)">
              <button
                type="button"
                onClick={() => {
                  setPaymentModal(null)
                  setPaymentReason('')
                  setErrorMessage(null)
                }}
                disabled={isProcessingPayment}
                className="elera-btn-secondary text-[13px]"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={handleExecutePayment}
                disabled={isProcessingPayment}
                className="elera-btn-accent text-[13px] font-semibold"
              >
                {isProcessingPayment
                  ? 'Đang xử lý...'
                  : paymentModal.event === 'refunded'
                  ? 'Xác nhận hoàn tiền'
                  : paymentModal.event === 'paid'
                  ? 'Xác nhận thanh toán'
                  : 'Xác nhận điều chỉnh'}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Reason Dialog Modal */}
      {reasonModal && (
        <div className="fixed inset-0 z-60 bg-black/40 backdrop-blur-xs flex items-center justify-center p-4">
          <div role="dialog" aria-modal="true" aria-labelledby="admin-transition-title" className="bg-white border border-(--stroke) rounded-2xl p-4 sm:p-6 w-full max-w-md max-h-[92dvh] overflow-y-auto shadow-2xl space-y-3 elera-animate-modal">
            <h3 id="admin-transition-title" className="text-sm font-semibold text-(--ink)">{reasonModal.title}</h3>
            {errorMessage && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{errorMessage}</p>}
            <label htmlFor="admin-transition-reason" className="text-sm text-(--ink-secondary)">Lý do</label>
            <input
              id="admin-transition-reason"
              type="text"
              autoFocus
              value={transitionReason}
              onChange={(e) => setTransitionReason(e.target.value)}
              placeholder="VD: Hết món, Khách đổi ý, Quá tải bếp..."
              className="elera-input w-full"
            />
            <div className="mt-4 flex justify-end space-x-2 pt-2 border-t border-(--stroke)">
              <button
                type="button"
                onClick={() => {
                  setReasonModal(null)
                  setTransitionReason('')
                  setErrorMessage(null)
                }}
                disabled={isSubmitting}
                className="elera-btn-secondary text-[13px]"
              >
                Hủy bỏ
              </button>
              <button
                type="button"
                onClick={() => handleExecuteTransition(reasonModal.targetStatus, transitionReason)}
                disabled={isSubmitting}
                className="elera-btn-secondary text-rose-700 hover:bg-rose-50 border-rose-200 text-[13px] font-semibold disabled:opacity-50"
              >
                Xác nhận
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  )
}
