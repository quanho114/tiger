import type { FC } from 'react'
import '../elera.css'

interface AdminLoadingProps {
  /** Text shown under the spinner */
  label?: string
  /** Full-screen (route guard / F5) or inline block (in-page initial load) */
  variant?: 'screen' | 'block'
}

const Bar: FC<{ className: string }> = ({ className }) => <div className={`rounded-md bg-(--stroke) ${className}`} />

/** In-page skeleton: header, metric card and record cards, matching the real geometry to avoid layout shift. */
export const AdminPageSkeleton: FC<{ label?: string }> = ({ label }) => (
  <div className="space-y-5" role="status">
    <span className="sr-only">{label ?? 'Đang tải dữ liệu...'}</span>
    <div className="animate-pulse space-y-5" aria-hidden="true">
      <div className="space-y-2.5">
        <Bar className="h-7 w-52" />
        <Bar className="h-4 w-64 max-w-full opacity-60" />
      </div>
      <div className="admin-metrics">
        {[1, 2, 3, 4].map((i) => (
          <div key={i}>
            <Bar className="h-3.5 w-20 opacity-60" />
            <Bar className="mt-3 h-6 w-14" />
          </div>
        ))}
      </div>
      <div className="admin-card-grid">
        {[1, 2, 3, 4].map((i) => (
          <div key={i} className="admin-card gap-3">
            <Bar className="h-3.5 w-28 opacity-60" />
            <Bar className="h-5 w-40" />
            <Bar className="h-3.5 w-32 opacity-60" />
            <Bar className="mt-3 h-9 w-24 self-end opacity-60" />
          </div>
        ))}
      </div>
    </div>
  </div>
)

/** App shell skeleton used by the route guard, so a refresh keeps the top bar and dock in place. */
export const AdminShellSkeleton: FC<{ label?: string }> = ({ label = 'Đang tải trang quản trị...' }) => (
  <div className="admin-elera-scope min-h-dvh antialiased">
    <div className="admin-workspace">
    <div className="admin-topbar" aria-hidden="true">
      <div className="admin-mobile-brand">
        <div className="size-9 rounded-lg bg-(--sunken)" />
        <Bar className="h-4 w-20" />
      </div>
      <div className="size-8 rounded-full bg-(--accent-soft)" />
    </div>
    <main className="admin-main">
      <AdminPageSkeleton label={label} />
    </main>
    <div className="admin-dock min-h-[62px]" aria-hidden="true" />
    </div>
  </div>
)

/**
 * Shared loading component.
 * - variant="screen": Renders AdminShellSkeleton so F5 retains full layout geometry.
 * - variant="block": Renders AdminPageSkeleton within the page's existing layout.
 */
export const AdminLoading: FC<AdminLoadingProps> = ({
  label = 'Đang tải dữ liệu...',
  variant = 'block',
}) => {
  if (variant === 'screen') {
    return <AdminShellSkeleton label={label} />
  }

  return <AdminPageSkeleton label={label} />
}
