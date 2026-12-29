import type { FC, ReactNode } from 'react'

export type AdminTone = 'neutral' | 'success' | 'warning' | 'orange' | 'danger' | 'info' | 'violet'

/** Status pill. The dot plus text carries the meaning, so colour is never the only signal. */
export const AdminBadge: FC<{ tone?: AdminTone; plain?: boolean; children: ReactNode }> = ({ tone = 'neutral', plain, children }) => (
  <span className={`admin-badge ${tone}${plain ? ' plain' : ''}`}>{children}</span>
)

export const AdminPageHeader: FC<{ title: ReactNode; description?: ReactNode; children?: ReactNode }> = ({ title, description, children }) => (
  <header className="admin-page-header">
    <div>
      <h1>{title}</h1>
      {description && <p>{description}</p>}
    </div>
    {children && <div className="admin-page-actions">{children}</div>}
  </header>
)

/** Empty state with a small line-drawn tiger peeking over the counter. */
export const AdminEmpty: FC<{ title: ReactNode; hint?: ReactNode; children?: ReactNode }> = ({ title, hint, children }) => (
  <div className="admin-empty">
    <svg viewBox="0 0 104 60" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M30 52V34c0-13 9-22 22-22s22 9 22 22v18" fill="#fff" />
      <path d="M33 22c-5-3-7-9-4-13 5-2 10 0 12 5M71 22c5-3 7-9 4-13-5-2-10 0-12 5" fill="#fff" />
      <path d="M52 13v7M46 15l1 5M58 15l-1 5M31 34l6 1M31 41l6-1M73 34l-6 1M73 41l-6-1" />
      <path d="M43 32v2M61 32v2" strokeWidth="3" />
      <path d="M49 40h6l-3 3z" fill="currentColor" />
      <path d="M52 43c0 3-5 4-7 2M52 43c0 3 5 4 7 2" />
      <path d="M22 52c0-4 3-6 6-6s6 2 6 6M70 52c0-4 3-6 6-6s6 2 6 6" fill="#fff" />
      <path d="M4 52h96" />
    </svg>
    <p className="admin-empty-title">{title}</p>
    {hint && <p className="admin-empty-hint">{hint}</p>}
    {children && <div className="mt-4">{children}</div>}
  </div>
)

/** Rarely used filters stay folded, and open by themselves while one of them is active. */
export const AdminMoreFilters: FC<{ active: boolean; children: ReactNode }> = ({ active, children }) => (
  <details className="admin-more" open={active}>
    <summary>Lọc thêm</summary>
    <div className="space-y-3 pt-2">{children}</div>
  </details>
)
