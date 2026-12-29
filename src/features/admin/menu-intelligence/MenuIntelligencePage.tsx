// Tiger Admin — Menu Intelligence curation page (web-only).
import { useState, type FC } from 'react'
import { AlertCircle, CheckCircle2, ChevronRight, Search, X } from 'lucide-react'
import { Dialog } from '@/shared/ui/Dialog'
import { useMenuIntelligence, type DishFilter } from './useMenuIntelligence'
import type { AcceptDraftResult, ProfileStatus } from './types'
import { ProfileEditor } from './components/ProfileEditor'
import { DraftReview } from './components/DraftReview'
import { AdminBadge, AdminEmpty, AdminPageHeader, type AdminTone } from '../components/AdminCard'
import { AdminLoading } from '../components/AdminLoading'

const STATUS_LABEL: Record<ProfileStatus | 'UNKNOWN', string> = {
  EMPTY: 'Chưa có hồ sơ',
  PARTIAL: 'Một phần',
  READY_FOR_RECOMMENDATION: 'Sẵn sàng',
  KITCHEN_VERIFIED: 'Bếp đã duyệt',
  UNKNOWN: '—',
}

const STATUS_TONE: Record<ProfileStatus | 'UNKNOWN', AdminTone> = {
  EMPTY: 'neutral',
  PARTIAL: 'warning',
  READY_FOR_RECOMMENDATION: 'info',
  KITCHEN_VERIFIED: 'success',
  UNKNOWN: 'neutral',
}

const FILTERS: { value: DishFilter; label: string }[] = [
  { value: 'needs', label: 'Cần hồ sơ' },
  { value: 'ready', label: 'Sẵn sàng' },
  { value: 'verified', label: 'Bếp đã duyệt' },
  { value: 'all', label: 'Tất cả' },
]

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div>
      <p className="admin-metric-label">{label}</p>
      <p className="admin-metric-value">{value}</p>
      {sub && <p className="admin-metric-note">{sub}</p>}
    </div>
  )
}

export const AdminMenuIntelligencePage: FC = () => {
  const {
    coverage,
    rows,
    dishes,
    isLoading,
    reload,
    filter,
    setFilter,
    search,
    setSearch,
    selectedId,
    selectDish,
    closeDetail,
    detail,
    isDetailLoading,
    detailError,
    notice,
    notify,
    refreshDetail,
  } = useMenuIntelligence()

  const selected = dishes.find((dish) => dish.id === selectedId)
  const [appliedDraft, setAppliedDraft] = useState<AcceptDraftResult | null>(null)

  return (
    <div className="space-y-5">
      <AdminPageHeader title="Menu Intelligence" description="Cập nhật khẩu phần, vị, món ghép và thông tin dị ứng." />

      {!selectedId && <Notice notice={notice} />}

      {isLoading ? (
        <AdminLoading />
      ) : !coverage ? (
        <button type="button" onClick={() => void reload()} className="elera-btn-secondary min-h-11 px-4 text-sm">Thử tải lại</button>
      ) : (
        <>
          <div className="admin-metrics">
            <Stat label="Món đã đăng" value={coverage.published} />
            <Stat label="Sẵn sàng gợi ý" value={coverage.ready} sub={`${coverage.mealRolePct}% có vai trò món`} />
            <Stat label="Bếp đã duyệt" value={coverage.kitchenVerified} />
            <Stat label="Cần hồ sơ" value={coverage.empty + coverage.partial} sub={`${coverage.empty} trống hoàn toàn`} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <div className="admin-chip-row max-sm:w-[calc(100%+32px)]" role="group" aria-label="Lọc hồ sơ món">
            {FILTERS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={`elera-filter-chip ${filter === value ? 'selected' : ''}`}
              >
                {label}
              </button>
            ))}
            </div>
            <div className="relative ml-auto w-full md:w-64">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-(--muted)" />
              <input
                aria-label="Tìm món"
                className="elera-input w-full !pl-9 !pr-3"
                placeholder="Tìm món…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

            <section className="admin-panel">
              <div className="admin-panel-head"><h2>Món ăn ({rows.length})</h2></div>
              <ul className="admin-rows">
                {rows.map(({ item, status }) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => void selectDish(item.id)}
                      aria-haspopup="dialog"
                      className="admin-row w-full text-left"
                    >
                      <span className="admin-row-main">
                        <span className="admin-row-title block">{item.name}</span>
                        <span className="admin-row-meta block">{item.category_name ?? ''}</span>
                      </span>
                      <AdminBadge tone={STATUS_TONE[status]}>{STATUS_LABEL[status]}</AdminBadge>
                      <ChevronRight size={16} className="shrink-0 text-(--ink-secondary)" aria-hidden="true" />
                    </button>
                  </li>
                ))}
                {rows.length === 0 && (
                  <li><AdminEmpty title="Không có món nào khớp bộ lọc." /></li>
                )}
              </ul>
            </section>

          <Dialog
            isOpen={selectedId !== null}
            title={selected?.name || 'Hồ sơ món'}
            onClose={closeDetail}
            closeOnOverlayClick={false}
            className="flex max-h-[calc(100dvh-2rem)] !max-w-2xl flex-col"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-(--stroke) px-4 py-2.5">
              <h2 className="min-w-0 break-words text-base font-semibold text-(--ink)">{selected?.name || 'Hồ sơ món'}</h2>
              <button type="button" onClick={closeDetail} aria-label="Đóng hồ sơ món" className="elera-icon-btn !h-11 !w-11 shrink-0">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain bg-(--sunken) p-3 sm:p-4">
              <Notice notice={notice} />
              {isDetailLoading ? (
                <AdminLoading />
              ) : detailError && selectedId ? (
                <div className="rounded-xl bg-rose-50 p-4 text-sm text-rose-900">
                  <p role="alert">{detailError}</p>
                  <button type="button" onClick={() => void selectDish(selectedId)} className="elera-btn-secondary mt-2 min-h-11 px-4">Thử lại hồ sơ</button>
                </div>
              ) : !detail || detail.item.id !== selectedId ? null : (
                <>
                  <div className="admin-card">
                    <div className="flex flex-wrap items-center gap-2">
                      <AdminBadge tone={STATUS_TONE[detail.status]}>{STATUS_LABEL[detail.status]}</AdminBadge>
                    </div>
                    {detail.warnings.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {detail.warnings.map((warning) => (
                          <li
                            key={warning}
                            className="rounded bg-amber-50 px-2 py-0.5 text-xs font-semibold text-amber-800"
                          >
                            {warning}
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-2 text-xs text-(--muted)">
                      Nguồn: khẩu phần ({detail.item.sources.serving}) · vị ({detail.item.sources.taste}) ·
                      dị ứng ({detail.item.sources.allergen})
                    </p>
                  </div>

                  <ProfileEditor
                    key={detail.item.id}
                    dishes={dishes}
                    detail={detail}
                    appliedDraft={appliedDraft}
                    onSaved={async () => { await refreshDetail() }}
                    notify={notify}
                  />
                  <DraftReview
                    itemId={detail.item.id}
                    itemName={detail.item.name}
                    current={{
                      mealRole: detail.item.serving.mealRole ?? '',
                      serving:
                        detail.item.serving.peopleMin != null
                          ? `${detail.item.serving.peopleMin}–${detail.item.serving.peopleMax ?? '?'} người`
                          : '',
                      spice: detail.item.taste.spiceLevel != null ? String(detail.item.taste.spiceLevel) : '',
                      taste: detail.item.taste.tags.join(', '),
                      pairing: detail.item.pairingItemIds
                        .map((id) => dishes.find((dish) => dish.id === id)?.name)
                        .filter(Boolean)
                        .join(', '),
                    }}
                    onApplied={async (result) => {
                      if (await refreshDetail()) setAppliedDraft(result)
                    }}
                    notify={notify}
                  />
                </>
              )}
            </div>
          </Dialog>
        </>
      )}
    </div>
  )
}

function Notice({ notice }: { notice: { text: string; type: 'success' | 'error' } | null }) {
  if (!notice) return null
  const isSuccess = notice.type === 'success'
  const Icon = isSuccess ? CheckCircle2 : AlertCircle
  return (
    <div role="alert" className={`flex items-center gap-2 rounded-xl border px-4 py-3 text-sm font-semibold ${
      isSuccess ? 'border-green-300 bg-green-50 text-green-900' : 'border-red-300 bg-red-50 text-red-900'
    }`}>
      <Icon className="h-4 w-4 shrink-0" aria-hidden="true" /> {notice.text}
    </div>
  )
}
