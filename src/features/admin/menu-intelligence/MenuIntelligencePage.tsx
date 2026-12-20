// Tiger Admin — Menu Intelligence curation page (web-only).
import { useState, type FC } from 'react'
import { AlertCircle, CheckCircle2, ChevronRight, Search, X } from 'lucide-react'
import { Dialog } from '@/shared/ui/Dialog'
import { useMenuIntelligence, type DishFilter } from './useMenuIntelligence'
import type { AcceptDraftResult, ProfileStatus } from './types'
import { ProfileEditor } from './components/ProfileEditor'
import { DraftReview } from './components/DraftReview'
import { AdminLoading } from '../components/AdminLoading'

const STATUS_LABEL: Record<ProfileStatus | 'UNKNOWN', string> = {
  EMPTY: 'Chưa có hồ sơ',
  PARTIAL: 'Một phần',
  READY_FOR_RECOMMENDATION: 'Sẵn sàng',
  KITCHEN_VERIFIED: 'Bếp đã duyệt',
  UNKNOWN: '—',
}

const STATUS_BADGE: Record<ProfileStatus | 'UNKNOWN', string> = {
  EMPTY: 'bg-gray-100 text-gray-700',
  PARTIAL: 'bg-amber-100 text-amber-800',
  READY_FOR_RECOMMENDATION: 'bg-blue-100 text-blue-800',
  KITCHEN_VERIFIED: 'bg-green-100 text-green-800',
  UNKNOWN: 'bg-gray-50 text-gray-400',
}

const FILTERS: { value: DishFilter; label: string }[] = [
  { value: 'needs', label: 'Cần hồ sơ' },
  { value: 'ready', label: 'Sẵn sàng' },
  { value: 'verified', label: 'Bếp đã duyệt' },
  { value: 'all', label: 'Tất cả' },
]

function Stat({ label, value, sub }: { label: string; value: string | number; sub?: string }) {
  return (
    <div className="rounded-xl border border-[#e2e3e3] bg-white px-4 py-3">
      <p className="text-xs font-semibold text-[#5c5e5c]">{label}</p>
      <p className="mt-1 text-2xl font-black text-[#171a17]">{value}</p>
      {sub && <p className="mt-0.5 text-xs text-[#787979]">{sub}</p>}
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
    <div className="space-y-4">
      <div>
        <h1 className="text-xl font-black text-[#171a17]">Menu Intelligence</h1>
        <p className="text-sm text-[#5c5e5c]">
          Cập nhật khẩu phần, vị, món ghép và thông tin dị ứng.
        </p>
      </div>

      {!selectedId && <Notice notice={notice} />}

      {isLoading ? (
        <AdminLoading />
      ) : !coverage ? (
        <button type="button" onClick={() => void reload()} className="elera-btn-secondary min-h-11 px-4 text-sm">Thử tải lại</button>
      ) : (
        <>
          <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
            <Stat label="Món đã đăng" value={coverage.published} />
            <Stat label="Sẵn sàng gợi ý" value={coverage.ready} sub={`${coverage.mealRolePct}% có vai trò món`} />
            <Stat label="Bếp đã duyệt" value={coverage.kitchenVerified} />
            <Stat label="Cần hồ sơ" value={coverage.empty + coverage.partial} sub={`${coverage.empty} trống hoàn toàn`} />
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {FILTERS.map(({ value, label }) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => setFilter(value)}
                className={`min-h-11 rounded-full px-4 py-1.5 text-sm font-semibold border ${
                  filter === value
                    ? 'bg-[#2b2e2c] text-white border-[#2b2e2c]'
                    : 'bg-white text-[#5c5e5c] border-[#e2e3e3]'
                }`}
              >
                {label}
              </button>
            ))}
            <div className="relative ml-auto w-full md:w-64">
              <Search className="absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#787979]" />
              <input
                aria-label="Tìm món"
                className="min-h-11 w-full rounded-lg border border-[#e2e3e3] bg-white py-2 pl-9 pr-3 text-base outline-none focus:border-[#2b2e2c] sm:text-sm"
                placeholder="Tìm món…"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
          </div>

            <div className="overflow-hidden rounded-xl border border-[#e2e3e3] bg-white">
              <p className="border-b border-[#e2e3e3] px-4 py-3 text-sm font-bold">
                Món ăn ({rows.length})
              </p>
              <ul className="grid gap-px bg-[#e2e3e3] md:grid-cols-2">
                {rows.map(({ item, status }) => (
                  <li key={item.id}>
                    <button
                      type="button"
                      onClick={() => void selectDish(item.id)}
                      aria-haspopup="dialog"
                      className="flex h-full min-h-14 w-full items-center justify-between gap-2 bg-white px-4 py-2.5 text-left text-sm hover:bg-[#f7f8f7]"
                    >
                      <span className="min-w-0">
                        <span className="block break-words font-semibold text-[#171a17]">{item.name}</span>
                        <span className="block text-xs text-[#787979]">{item.category_name ?? ''}</span>
                      </span>
                      <span className={`shrink-0 rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_BADGE[status]}`}>
                        {STATUS_LABEL[status]}
                      </span>
                      <ChevronRight size={16} className="shrink-0 text-[#5c5e5c]" aria-hidden="true" />
                    </button>
                  </li>
                ))}
                {rows.length === 0 && (
                  <li className="bg-white px-4 py-6 text-sm text-[#5c5e5c] md:col-span-2">Không có món nào khớp bộ lọc.</li>
                )}
              </ul>
            </div>

          <Dialog
            isOpen={selectedId !== null}
            title={selected?.name || 'Hồ sơ món'}
            onClose={closeDetail}
            closeOnOverlayClick={false}
            className="flex max-h-[calc(100dvh-2rem)] !max-w-2xl flex-col"
          >
            <div className="flex shrink-0 items-center justify-between gap-3 border-b border-[#e2e3e3] px-4 py-2.5">
              <h2 className="min-w-0 break-words text-base font-bold text-[#171a17]">{selected?.name || 'Hồ sơ món'}</h2>
              <button type="button" onClick={closeDetail} aria-label="Đóng hồ sơ món" className="elera-icon-btn !h-11 !w-11 shrink-0">
                <X size={20} aria-hidden="true" />
              </button>
            </div>
            <div className="min-h-0 space-y-4 overflow-y-auto overscroll-contain bg-[#f6f5f3] p-3 sm:p-4">
              <Notice notice={notice} />
              {isDetailLoading ? (
                <AdminLoading />
              ) : detailError && selectedId ? (
                <div className="rounded-xl border border-rose-200 bg-rose-50 p-4 text-sm text-rose-900">
                  <p role="alert">{detailError}</p>
                  <button type="button" onClick={() => void selectDish(selectedId)} className="elera-btn-secondary mt-2 min-h-11 px-4">Thử lại hồ sơ</button>
                </div>
              ) : !detail || detail.item.id !== selectedId ? null : (
                <>
                  <div className="rounded-xl border border-[#e2e3e3] bg-white p-4">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-bold ${STATUS_BADGE[detail.status]}`}>
                        {STATUS_LABEL[detail.status]}
                      </span>
                    </div>
                    {detail.warnings.length > 0 && (
                      <ul className="mt-2 flex flex-wrap gap-1.5">
                        {detail.warnings.map((warning) => (
                          <li
                            key={warning}
                            className="rounded bg-amber-50 px-2 py-0.5 text-[11px] font-semibold text-amber-800"
                          >
                            {warning}
                          </li>
                        ))}
                      </ul>
                    )}
                    <p className="mt-2 text-xs text-[#787979]">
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
