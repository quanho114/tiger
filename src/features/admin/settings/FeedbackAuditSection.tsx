import { AdminBadge, AdminEmpty } from '../components/AdminCard'
import { useState, type FC, type FormEvent } from 'react'
import { X, Check, } from 'lucide-react'
import { Dialog } from '@/shared/ui/Dialog'
import { adminApi } from '@/shared/lib/api/client'
import type { AdminConciergeFeedback, AdminAuditLog } from '../types'

interface FeedbackAuditSectionProps {
  feedbackList: AdminConciergeFeedback[]
  auditLogs: AdminAuditLog[]
  onReload: () => Promise<void>
  onNotify: (text: string, type: 'success' | 'error') => void
}

const RATING_LABELS: Record<string, { label: string; badgeClass: string }> = {
  perfect: { label: 'Rất vừa vặn & Hài lòng', badgeClass: 'text-emerald-700 bg-emerald-50 border-emerald-200/80' },
  too_much: { label: 'Hơi nhiều món / No quá', badgeClass: 'text-blue-700 bg-blue-50 border-blue-200/80' },
  too_little: { label: 'Hơi ít món / Chưa đủ no', badgeClass: 'text-amber-700 bg-amber-50 border-amber-200/80' },
  too_expensive: { label: 'Giá hơi cao so với ngân sách', badgeClass: 'text-purple-700 bg-purple-50 border-purple-200/80' },
  dislike: { label: 'Không hợp khẩu vị', badgeClass: 'text-rose-700 bg-rose-50 border-rose-200/80' },
}

const FEEDBACK_STATUS: Record<string, string> = { NEW: 'Mới gửi', REVIEWED: 'Đã xem xét', DISMISSED: 'Bỏ qua' }

export const FeedbackAuditSection: FC<FeedbackAuditSectionProps> = ({
  feedbackList,
  auditLogs,
  onReload,
  onNotify,
}) => {
  const [selectedStatusFilter, setSelectedStatusFilter] = useState<string>('ALL')
  const [updatingFeedbackId, setUpdatingFeedbackId] = useState<string | null>(null)
  const [editingFeedback, setEditingFeedback] = useState<AdminConciergeFeedback | null>(null)
  const [adminNoteInput, setAdminNoteInput] = useState<string>('')
  const [newStatusInput, setNewStatusInput] = useState<'REVIEWED' | 'DISMISSED'>('REVIEWED')
  const [reviewError, setReviewError] = useState<string | null>(null)

  // Audit Logs Filter
  const [logFilter, setLogFilter] = useState<string>('ALL')

  const filteredFeedback = feedbackList.filter((f) => {
    if (selectedStatusFilter !== 'ALL' && f.status !== selectedStatusFilter) return false
    return true
  })

  const filteredLogs = auditLogs.filter((log) => {
    if (logFilter !== 'ALL' && log.entity_type !== logFilter) return false
    return true
  })

  const handleOpenReviewModal = (item: AdminConciergeFeedback) => {
    setReviewError(null)
    setEditingFeedback(item)
    setAdminNoteInput(item.admin_notes || '')
    setNewStatusInput(item.status === 'NEW' ? 'REVIEWED' : item.status)
  }

  const handleSaveFeedbackReview = async (e: FormEvent) => {
    e.preventDefault()
    if (!editingFeedback || updatingFeedbackId) return

    setReviewError(null)
    setUpdatingFeedbackId(editingFeedback.id)
    try {
      await adminApi.patch(`/feedback/concierge/${editingFeedback.id}`, {
        status: newStatusInput,
        admin_notes: adminNoteInput.trim() || null,
      })
      setEditingFeedback(null)
      onNotify('Đã cập nhật trạng thái phản hồi trợ lý!', 'success')
      await onReload()
    } catch (err: unknown) {
      setReviewError(err instanceof Error ? err.message : 'Lỗi cập nhật phản hồi')
    } finally {
      setUpdatingFeedbackId(null)
    }
  }

  const closeFeedback = () => {
    if (updatingFeedbackId !== null) return
    setEditingFeedback(null)
  }

  return (
    <div className="space-y-6">
      {/* Concierge Feedback Review Section */}
      <div className="admin-panel admin-settings-panel">
        <div className="admin-panel-head">
          <div>
            <h2>
                Phản Hồi Từ Khách Cho Trợ Lý Concierge
              </h2>
            <p>
              Đánh giá gợi ý mâm tiệc, điều chỉnh khẩu vị và ghi chú huấn luyện
            </p>
          </div>

          <div className="flex items-center gap-2">
            
            <select
              aria-label="Lọc trạng thái phản hồi"
              value={selectedStatusFilter}
              onChange={(e) => setSelectedStatusFilter(e.target.value)}
              className="elera-input max-w-full"
            >
              <option value="ALL">Tất cả trạng thái ({feedbackList.length})</option>
              <option value="NEW">Mới gửi (NEW)</option>
              <option value="REVIEWED">Đã xem xét (REVIEWED)</option>
              <option value="DISMISSED">Bỏ qua (DISMISSED)</option>
            </select>
          </div>
        </div>

        <div className="admin-rows">
          {filteredFeedback.length === 0 ? (
            <AdminEmpty title="Chưa có phản hồi nào phù hợp với bộ lọc" />
          ) : (
            filteredFeedback.map((fb) => {
              const ratingInfo = RATING_LABELS[fb.rating] || {
                label: fb.rating,
                badgeClass: 'text-slate-700 bg-slate-100 border-slate-200',
              }

              return (
                <div
                  key={fb.id}
                  className="space-y-2 p-4 md:px-5"
                >
                  <div className="admin-card-top">
                    <span className="admin-card-code">{new Date(fb.created_at).toLocaleString('vi-VN')}</span>
                    <AdminBadge tone={fb.status === 'NEW' ? 'warning' : fb.status === 'REVIEWED' ? 'success' : 'neutral'}>
                      {FEEDBACK_STATUS[fb.status] ?? fb.status}
                    </AdminBadge>
                  </div>
                  <p className="admin-card-title">{ratingInfo.label}</p>

                  {fb.feedback_text ? (
                    <p className="text-[15px] leading-6 text-(--ink-secondary)">“{fb.feedback_text}”</p>
                  ) : (
                    <p className="text-sm text-(--muted)">Không có góp ý bằng chữ</p>
                  )}

                  {fb.admin_notes && (
                    <p className="admin-inset text-sm"><span className="font-semibold">Ghi chú bếp / quản lý:</span> {fb.admin_notes}</p>
                  )}
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[13px] text-(--muted)">Đề xuất #{fb.proposal_id.slice(0, 8)} (v{fb.proposal_version})</span>
                    <button type="button" onClick={() => handleOpenReviewModal(fb)} className="elera-btn-secondary">Xem xét</button>
                  </div>
                </div>
              )
            })
          )}
        </div>
      </div>

      {/* Audit Log Timeline Section */}
      <div className="admin-panel admin-settings-panel">
        <div className="admin-panel-head">
          <div>
            <h2>
                Nhật Ký Hoạt Động Hệ Thống (Audit Logs)
              </h2>
            <p>
              Ghi nhận thao tác thay đổi cấu hình, xoay QR, đơn hàng và bảo mật
            </p>
          </div>

          <div className="flex items-center gap-2">
            
            <select
              aria-label="Lọc đối tượng nhật ký"
              value={logFilter}
              onChange={(e) => setLogFilter(e.target.value)}
              className="elera-input"
            >
              <option value="ALL">-- Tất cả đối tượng ({auditLogs.length}) --</option>
              <option value="menu_item">Món ăn (menu_item)</option>
              <option value="category">Danh mục (category)</option>
              <option value="table">Bàn ăn (table)</option>
              <option value="restaurant_settings">Cấu hình quán</option>
              <option value="order">Đơn hàng (order)</option>
              <option value="reservation">Đặt bàn (reservation)</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto border border-slate-200 rounded-xl">
          <table className="w-full text-left text-xs">
            <thead className="text-slate-500 bg-slate-50 border-b border-slate-200 font-semibold">
              <tr>
                <th className="py-2.5 px-3">Thời gian</th>
                <th className="py-2.5 px-3">Người thực hiện</th>
                <th className="py-2.5 px-3">Hành động</th>
                <th className="py-2.5 px-3">Đối tượng</th>
                <th className="py-2.5 px-3">Chi tiết thay đổi</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100 text-slate-700">
              {filteredLogs.length === 0 ? (
                <tr>
                  <td colSpan={5} className="py-8 text-center text-slate-400">
                    Chưa có nhật ký hoạt động nào
                  </td>
                </tr>
              ) : (
                filteredLogs.map((log) => (
                  <tr key={log.id} className="hover:bg-slate-50/70 tabular-nums text-xs transition">
                    <td className="py-2.5 px-3 text-slate-500 whitespace-nowrap">
                      {new Date(log.created_at).toLocaleString('vi-VN')}
                    </td>
                    <td className="py-2.5 px-3 font-sans text-slate-900 font-medium">
                      {log.admin_name || log.actor_kind}
                    </td>
                    <td className="py-2.5 px-3">
                      <span className="px-2 py-0.5 rounded bg-blue-50 text-blue-700 border border-blue-200/60 font-semibold">
                        {log.action}
                      </span>
                    </td>
                    <td className="py-2.5 px-3 text-slate-800 font-sans">
                      <span className="font-semibold text-slate-900">{log.entity_type}</span>
                      {log.entity_id && (
                        <span className="text-slate-400 ml-1 text-xs">({log.entity_id.slice(0, 8)})</span>
                      )}
                    </td>
                    <td className="py-2.5 px-3 text-slate-500 max-w-xs truncate tabular-nums text-xs">
                      {JSON.stringify(log.metadata)}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Review Feedback Modal */}
      {editingFeedback && (
        <Dialog isOpen onClose={closeFeedback} title={'Xử Lý Phản Hồi Trợ Lý'}
          className="admin-settings-dialog max-w-md" closeOnOverlayClick={false}>
          <div className="flex items-center justify-between border-b border-slate-100 pb-3">
            <h3 className="text-sm font-semibold text-slate-900">Xử Lý Phản Hồi Trợ Lý</h3>
            <button
              type="button"
              aria-label="Đóng hộp thoại"
              onClick={closeFeedback}
              disabled={updatingFeedbackId !== null}
              className="elera-icon-btn shrink-0"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <form onSubmit={handleSaveFeedbackReview} className="space-y-4 text-xs">
            <div className="bg-(--sunken) p-3 rounded-[10px] space-y-1.5">
              <div className="font-semibold text-blue-700">
                {RATING_LABELS[editingFeedback.rating]?.label || editingFeedback.rating}
              </div>
              {editingFeedback.feedback_text && (
                <p className="text-slate-700 italic font-medium">"{editingFeedback.feedback_text}"</p>
              )}
            </div>

            <div>
              <label htmlFor="feedback-review-status" className="elera-label">Cập nhật trạng thái</label>
              <select id="feedback-review-status"
                value={newStatusInput}
                onChange={(e) =>
                  setNewStatusInput(e.target.value as 'REVIEWED' | 'DISMISSED')
                }
                className="elera-input w-full"
              >
                <option value="REVIEWED">REVIEWED (Đã tiếp thu & điều chỉnh)</option>
                <option value="DISMISSED">DISMISSED (Bỏ qua / Không cần can thiệp)</option>
              </select>
            </div>

            <div>
              <label htmlFor="feedback-review-note" className="elera-label">Ghi chú của quản trị viên</label>
              <textarea id="feedback-review-note"
                rows={3}
                placeholder="Ghi chú nguyên nhân hoặc điều chỉnh món ăn/công thức..."
                value={adminNoteInput}
                onChange={(e) => setAdminNoteInput(e.target.value)}
                className="elera-input w-full"
              />
            </div>

            {reviewError && <p role="alert" className="admin-inline-warning">{reviewError}</p>}
            <div className="flex justify-end gap-2 pt-2 border-t border-slate-100">
              <button
                type="button"
                onClick={closeFeedback}
                disabled={updatingFeedbackId !== null}
                className="elera-btn-secondary"
              >
                Hủy
              </button>
              <button
                type="submit"
                disabled={updatingFeedbackId !== null}
                className="elera-btn-primary"
              >
                {updatingFeedbackId !== null ? (
                  <span className="w-3.5 h-3.5 border-2 border-white border-t-transparent rounded-full animate-spin" />
                ) : (
                  <Check className="w-3.5 h-3.5" />
                )}
                <span>Lưu Xem Xét</span>
              </button>
            </div>
          </form>
        </Dialog>
      )}
    </div>
  )
}
