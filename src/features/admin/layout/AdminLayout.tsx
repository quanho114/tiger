import { useState, useEffect, useEffectEvent, useCallback, useRef, Suspense } from 'react'
import type { FC } from 'react'
import { isAuthSessionMissingError } from '@supabase/supabase-js'
import { Link, Outlet, useLocation, useNavigate } from 'react-router-dom'
import {
  LayoutDashboard,
  ClipboardList,
  Armchair,
  CalendarCheck,
  ReceiptText,
  Utensils,
  BarChart3,
  Users,
  Settings,
  LogOut,
  ArrowLeft,
  Search,
  Bell,
  RefreshCw,
  Ellipsis,
  X,
  Plus,
  Sparkles,
} from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { ApiError } from '@/shared/lib/api/types'
import { supabase } from '@/shared/lib/supabase'
import type { AdminDashboardData } from '../types'
import { useAuth } from '../../auth'
import { AdminContext } from './AdminContext'
import { ErrorBoundary } from '@/shared/ui/ErrorBoundary'
import { AdminPageSkeleton } from '../components/AdminLoading'
import { useDrawerFocus } from '@/shared/hooks/useDrawerFocus'
import '../elera.css'

export const AdminLayout: FC = () => {
  const { adminProfile, signOut } = useAuth()
  const location = useLocation()
  const navigate = useNavigate()

  const [lastRefreshedAt, setLastRefreshedAt] = useState<Date>(new Date())
  const [refreshKey, setRefreshKey] = useState(0)
  const [healthRefreshKey, setHealthRefreshKey] = useState(0)
  const [health, setHealth] = useState<AdminDashboardData | null>(null)
  const [connectionError, setConnectionError] = useState(false)
  const [rateLimitedUntil, setRateLimitedUntil] = useState<number | null>(null)
  const [isRefreshing, setIsRefreshing] = useState<boolean>(false)
  const [isSidebarOpen, setIsSidebarOpen] = useState<boolean>(false)
  const [isMobileSearchOpen, setIsMobileSearchOpen] = useState(false)
  const [searchKeyword, setSearchKeyword] = useState<string>('')
  const [isUserMenuOpen, setIsUserMenuOpen] = useState<boolean>(false)
  const userMenuRef = useRef<HTMLDivElement>(null)
  const searchInputRef = useRef<HTMLInputElement>(null)
  const lastPollAt = useRef(0)
  const closeSidebar = useCallback(() => setIsSidebarOpen(false), [])
  const sidebarRef = useDrawerFocus(isSidebarOpen, closeSidebar)

  useEffect(() => {
    const params = new URLSearchParams(location.search)
    const q = params.get('q')
    setSearchKeyword(location.pathname === '/admin/orders' ? q ?? '' : '')
    setIsMobileSearchOpen(false)
    setIsUserMenuOpen(false)
    closeSidebar()
  }, [closeSidebar, location.pathname, location.search])

  useEffect(() => {
    const handleShortcut = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        setIsMobileSearchOpen(true)
        requestAnimationFrame(() => {
          searchInputRef.current?.focus()
          searchInputRef.current?.select()
        })
      }
    }
    document.addEventListener('keydown', handleShortcut)
    return () => document.removeEventListener('keydown', handleShortcut)
  }, [])

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (userMenuRef.current && !userMenuRef.current.contains(event.target as Node)) {
        setIsUserMenuOpen(false)
      }
    }
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setIsUserMenuOpen(false)
      }
    }
    if (isUserMenuOpen) {
      document.addEventListener('mousedown', handleClickOutside)
      document.addEventListener('keydown', handleKeyDown)
    }
    return () => {
      document.removeEventListener('mousedown', handleClickOutside)
      document.removeEventListener('keydown', handleKeyDown)
    }
  }, [isUserMenuOpen])

  const triggerRefresh = useCallback(() => {
    if (rateLimitedUntil && Date.now() < rateLimitedUntil) return
    setIsRefreshing(true)
    lastPollAt.current = Date.now()
    setHealthRefreshKey((prev) => prev + 1)
    setRefreshKey((prev) => prev + 1)
  }, [rateLimitedUntil])

  const returnToLogin = useEffectEvent(async () => {
    await signOut('local')
    navigate('/admin/login', {
      replace: true,
      state: { from: location, sessionExpired: true },
    })
  })

  useEffect(() => {
    let active = true
    lastPollAt.current = Date.now()
    async function loadHealth() {
      let recovered = false
      try {
        const res = await adminApi.get<AdminDashboardData>('/dashboard').catch(async (error: unknown) => {
          if (!active || !(error instanceof ApiError) || error.status !== 401) throw error

          setIsRefreshing(true)
          const { data, error: refreshError } = await supabase.auth.refreshSession()
          if (!active) return
          if (refreshError && !isAuthSessionMissingError(refreshError) &&
              ![400, 401, 403].includes(refreshError.status ?? 0)) {
            throw refreshError
          }
          if (!data.session) {
            await returnToLogin()
            return
          }

          recovered = true
          return adminApi.get<AdminDashboardData>('/dashboard')
        })
        if (!active || !res) return

        setHealth(res.data)
        setConnectionError(false)
        setRateLimitedUntil(null)
        setLastRefreshedAt(new Date())
        if (recovered) setRefreshKey(key => key + 1)
      } catch (error: unknown) {
        if (!active) return
        if (error instanceof ApiError && error.status === 401) {
          await returnToLogin()
        } else if (error instanceof ApiError && error.status === 429) {
          setRateLimitedUntil(Date.now() + (error.retryAfterSeconds ?? 60) * 1000)
        } else {
          setConnectionError(true)
        }
      } finally {
        if (active) setIsRefreshing(false)
      }
    }
    void loadHealth()
    return () => { active = false }
  }, [healthRefreshKey])

  const livePage = ['/admin', '/admin/orders', '/admin/tables', '/admin/reservations'].includes(location.pathname)
  useEffect(() => {
    const refreshVisiblePage = () => {
      if (document.visibilityState !== 'visible') return
      const now = Date.now()
      if (now - lastPollAt.current < 15000) return
      setHealthRefreshKey((value) => value + 1)
      if (livePage) setRefreshKey((value) => value + 1)
    }
    if (rateLimitedUntil !== null) {
      const retry = window.setTimeout(() => {
        setRateLimitedUntil(null)
        if (document.visibilityState !== 'visible') return
        setHealthRefreshKey((value) => value + 1)
        if (livePage) setRefreshKey((value) => value + 1)
      }, Math.max(0, rateLimitedUntil - Date.now()))
      return () => window.clearTimeout(retry)
    }
    const interval = window.setInterval(refreshVisiblePage, 30000)
    document.addEventListener('visibilitychange', refreshVisiblePage)
    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', refreshVisiblePage)
    }
  }, [livePage, rateLimitedUntil])

  const handleSignOut = async () => {
    await signOut()
    navigate('/admin/login', { state: { manualLogout: true } })
  }

  const handleSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault()
    const params = new URLSearchParams(location.pathname === '/admin/orders' ? location.search : '')
    const query = searchKeyword.trim()
    if (query) params.set('q', query)
    else params.delete('q')
    params.delete('page')
    params.delete('orderId')
    params.delete('action')
    params.delete('createType')
    setIsMobileSearchOpen(false)
    navigate({ pathname: '/admin/orders', search: params.toString() })
  }

  const navGroups = [
    {
      group: 'VẬN HÀNH',
      items: [
        { label: 'Tổng quan', path: '/admin', exact: true, icon: LayoutDashboard },
        { label: 'Đơn hàng', path: '/admin/orders', exact: false, icon: ClipboardList, badge: health?.pending_orders_count },
        { label: 'Sơ đồ bàn', path: '/admin/tables', exact: false, icon: Armchair, badge: health?.open_visits_count },
        { label: 'Lịch đặt bàn', path: '/admin/reservations', exact: false, icon: CalendarCheck, badge: health?.confirmed_bookings_today_count },
        { label: 'Hóa đơn', path: '/admin/invoices', exact: false, icon: ReceiptText },
      ],
    },
    {
      group: 'QUẢN LÝ',
      items: [
        { label: 'Thực đơn', path: '/admin/menu', exact: false, icon: Utensils },
        { label: 'Menu Intelligence', path: '/admin/menu-intelligence', exact: false, icon: Sparkles },
        { label: 'Báo cáo', path: '/admin/reports', exact: false, icon: BarChart3 },
        { label: 'Tài khoản admin', path: '/admin/accounts', exact: false, icon: Users },
      ],
    },
    {
      group: 'HỆ THỐNG',
      items: [
        { label: 'Cài đặt', path: '/admin/settings', exact: false, icon: Settings },
      ],
    },
  ]

  const isActive = (itemPath: string, exact: boolean) => {
    if (exact) return location.pathname === itemPath
    return location.pathname === itemPath || location.pathname.startsWith(`${itemPath}/`)
  }

  const initials = adminProfile?.displayName
    ? adminProfile.displayName
        .split(' ')
        .filter(Boolean)
        .slice(-2)
        .map((p) => p[0].toUpperCase())
        .join('')
    : 'NV'

  return (
    <AdminContext.Provider
      value={{ lastRefreshedAt, refreshKey, triggerRefresh, isRefreshing: isRefreshing || rateLimitedUntil !== null }}
    >
      <div className="admin-elera-scope min-h-dvh antialiased">
        {isSidebarOpen && (
          <>
            <div className="admin-nav-scrim" aria-hidden="true" onClick={closeSidebar} />
            <div id="admin-navigation" role="dialog" aria-modal="true" aria-label="Menu quản trị" ref={sidebarRef} className="admin-nav-drawer">
              <div className="admin-drawer-header">
                <h2>Menu quản trị</h2>
                <button type="button" className="elera-icon-btn" aria-label="Đóng menu quản trị" onClick={closeSidebar}>
                  <X size={20} />
                </button>
              </div>
              <nav aria-label="Tất cả mục quản trị" className="admin-drawer-links">
                {navGroups.map((group) => (
                  <section key={group.group}>
                    <h3>{group.group}</h3>
                    {group.items.map(({ label, path, exact, icon: Icon, badge }) => (
                      <Link key={path} to={path} onClick={closeSidebar} aria-current={isActive(path, exact) ? 'page' : undefined}>
                        <Icon size={20} aria-hidden="true" />
                        <span>{label}</span>
                        {!!badge && <small>{badge}</small>}
                      </Link>
                    ))}
                  </section>
                ))}
                <Link to="/" onClick={closeSidebar}><ArrowLeft size={20} aria-hidden="true" /> Về trang chủ</Link>
              </nav>
            </div>
          </>
        )}

        <div className="admin-workspace min-w-0" inert={isSidebarOpen}>
          {/* Top Bar (Elera Topbar 64px) */}
          <header className="admin-topbar">
            <div className="admin-mobile-brand">
              <img src="/brand/tiger345/source-exact/tiger-icon-light.svg" alt="" className="size-9 rounded-xl" />
              <Link to="/admin" className="min-w-0">
                <span className="block text-sm font-bold tracking-tight">TIGER 345</span>
                <span className="block text-xs text-[#787979]">Bếp &amp; Quán</span>
              </Link>
            </div>
            <button type="button" className="admin-mobile-search-toggle elera-icon-btn" aria-label={isMobileSearchOpen ? 'Đóng tìm kiếm' : 'Tìm đơn hàng'} aria-expanded={isMobileSearchOpen} aria-controls="admin-search" onClick={() => {
              setIsMobileSearchOpen(!isMobileSearchOpen)
              if (!isMobileSearchOpen) requestAnimationFrame(() => searchInputRef.current?.focus())
            }}>
              {isMobileSearchOpen ? <X className="w-5 h-5" /> : <Search className="w-5 h-5" />}
            </button>
            {/* Search Input with Kbd */}
            <form onSubmit={handleSearchSubmit} id="admin-search" className="admin-search" hidden={!isMobileSearchOpen}>
              <input
                ref={searchInputRef}
                type="search"
                value={searchKeyword}
                onChange={(e) => setSearchKeyword(e.target.value)}
                onKeyDown={(e) => { if (e.key === 'Escape') setIsMobileSearchOpen(false) }}
                aria-label="Từ khóa tìm đơn hàng"
                placeholder="Mã đơn, tên hoặc số điện thoại"
                className="elera-input min-w-0"
              />
              <button type="submit" className="elera-btn-primary">Tìm</button>
            </form>

            {/* Right Top Bar Actions */}
            <div className="admin-topbar-actions">
              {/* System status badge */}
              <div className="admin-connection-status hidden sm:inline-flex items-center space-x-1.5 px-2.5 py-1 rounded-full bg-[#e4f7c6] border border-[#7cd56e]/30 text-[11px] text-[#3e6300] font-medium">
                <span className="w-1.5 h-1.5 rounded-full bg-[#7cd56e] animate-pulse" />
                <span>{rateLimitedUntil !== null ? 'Chờ máy chủ' : connectionError ? 'Mất kết nối' : health ? 'Đã kết nối' : 'Đang kết nối...'}</span>
              </div>

              {/* Manual Refresh Button */}
              <button
                type="button"
                onClick={triggerRefresh}
                disabled={isRefreshing || rateLimitedUntil !== null}
                className="admin-refresh elera-icon-btn disabled:opacity-50"
                aria-label="Làm mới dữ liệu quản trị"
                title={`Cập nhật lúc ${lastRefreshedAt.toLocaleTimeString('vi-VN')}`}
              >
                <RefreshCw className={`w-4 h-4 ${isRefreshing ? 'animate-spin text-[#7cd56e]' : ''}`} />
              </button>

              {/* Notification Bell */}
              <div className="relative">
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      (health?.pending_orders_count ?? 0) > 0
                        ? '/admin/orders?status=pending'
                        : '/admin/orders'
                    )
                  }
                  className="elera-icon-btn relative"
                  title="Thông báo đơn hàng"
                >
                  <Bell className="w-4 h-4" />
                  <span className="absolute -top-1 -right-1 w-4 h-4 bg-[#7cd56e] text-[#0f170e] rounded-full text-[9px] font-bold flex items-center justify-center ring-2 ring-white">
                    {health?.pending_orders_count ?? 0}
                  </span>
                </button>
              </div>

              {/* + Tạo đơn nhanh (Elera new-button style) */}
              <button
                type="button"
                onClick={() => navigate('/admin/orders?action=new')}
                className="admin-create-order elera-btn-primary"
                aria-label="Tạo đơn nhanh"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Tạo đơn</span>
              </button>

              {/* Admin Profile Dropdown */}
              <div className="relative pl-2 border-l border-[#e2e3e3]" ref={userMenuRef}>
                <button
                  type="button"
                  onClick={() => setIsUserMenuOpen((prev) => !prev)}
                  aria-label="Menu tài khoản quản trị"
                  className="flex size-11 items-center justify-center rounded-xl hover:bg-[#f6f5f3] cursor-pointer"
                  aria-expanded={isUserMenuOpen}
                  aria-haspopup="true"
                >
                  <div className="w-7 h-7 rounded-full bg-[#7cd56e]/20 text-[#24541c] font-bold text-xs flex items-center justify-center border border-[#7cd56e]/40 shrink-0">
                    {initials}
                  </div>
                </button>

                {isUserMenuOpen && (
                  <div className="absolute right-0 mt-2 w-56 rounded-xl bg-white border border-[#e2e3e3] shadow-lg py-1.5 z-50 animate-in fade-in zoom-in-95 duration-100">
                    <div className="px-3.5 py-2 border-b border-[#e2e3e3]">
                      <p className="text-xs font-semibold text-[#171a17] truncate">
                        {adminProfile?.displayName || 'Bếp Trưởng'}
                      </p>
                      <p className="text-[11px] text-[#24541c] font-medium mt-0.5 flex items-center gap-1">
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-[#7cd56e]" />
                        <span>Tài khoản Quản trị</span>
                      </p>
                    </div>

                    <div className="py-1">
                      <button type="button" disabled={isRefreshing || rateLimitedUntil !== null} onClick={() => { setIsUserMenuOpen(false); triggerRefresh() }} className="admin-account-action admin-mobile-refresh disabled:opacity-50">
                        <RefreshCw size={16} aria-hidden="true" /> Làm mới dữ liệu quản trị
                      </button>
                      <Link
                        to="/admin/accounts"
                        onClick={() => setIsUserMenuOpen(false)}
                        className="admin-account-action"
                      >
                        <Users className="w-4 h-4 text-[#787979]" />
                        <span>Tài khoản admin</span>
                      </Link>
                      <Link
                        to="/admin/settings"
                        onClick={() => setIsUserMenuOpen(false)}
                        className="admin-account-action"
                      >
                        <Settings className="w-4 h-4 text-[#787979]" />
                        <span>Cài đặt hệ thống</span>
                      </Link>
                    </div>

                    <div className="my-1 border-t border-[#e2e3e3]" />

                    <button
                      type="button"
                      onClick={() => {
                        setIsUserMenuOpen(false)
                        handleSignOut()
                      }}
                      className="admin-account-action text-rose-700"
                    >
                      <LogOut className="w-4 h-4" />
                      <span>Đăng xuất</span>
                    </button>
                  </div>
                )}
              </div>
            </div>
          </header>

          {/* Routed Page Content */}
          <main className="admin-main">
            {rateLimitedUntil !== null && (
              <p role="status" className="admin-inline-warning mb-4">
                Máy chủ đang giới hạn số yêu cầu. Hệ thống sẽ thử kết nối lại sau ít giây.
              </p>
            )}
            <ErrorBoundary variant="inline">
              <Suspense fallback={<AdminPageSkeleton />}>
                <Outlet />
              </Suspense>
            </ErrorBoundary>
          </main>
          <nav className="admin-dock" aria-label="Điều hướng quản trị">
            {navGroups[0].items.slice(0, 4).map(({ label, path, exact, icon: Icon }) => (
              <Link key={path} to={path} aria-current={isActive(path, exact) ? 'page' : undefined}>
                <Icon size={21} aria-hidden="true" />
                <span>{label}</span>
              </Link>
            ))}
            <button type="button" onClick={() => setIsSidebarOpen(true)} aria-label="Mở menu quản trị" aria-expanded={isSidebarOpen} aria-controls={isSidebarOpen ? 'admin-navigation' : undefined}>
              <Ellipsis size={21} aria-hidden="true" />
              <span>Thêm</span>
            </button>
          </nav>
        </div>
      </div>
    </AdminContext.Provider>
  )
}
