import { useState, useCallback, type FC, type FormEvent } from 'react'
import { Navigate, useNavigate, useLocation, Link } from 'react-router-dom'
import { AlertCircle, ChevronLeft, Eye, EyeOff, LoaderCircle, LockKeyhole, Mail } from 'lucide-react'
import { supabase } from '@/shared/lib/supabase'
import { safeAdminReturnTo, useAuth } from '../../auth'
import './AdminLoginPage.css'

export const AdminLoginPage: FC = () => {
  const { user, role, isLoading } = useAuth()
  const navigate = useNavigate()
  const location = useLocation()
  const loginState = location.state as {
    from?: { pathname?: string; search?: string; hash?: string }
    sessionExpired?: boolean
  } | null
  const previousRoute = loginState?.from
  const returnTo = safeAdminReturnTo(previousRoute?.pathname
    ? `${previousRoute.pathname}${previousRoute.search ?? ''}${previousRoute.hash ?? ''}`
    : undefined)

  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [isSubmitting, setIsSubmitting] = useState(false)
  const [errorMessage, setErrorMessage] = useState<string | null>(null)

  const performLogin = useCallback(async (loginEmail: string, loginPassword: string) => {
    setErrorMessage(null)

    if (!loginEmail.trim() || !loginPassword.trim()) {
      setErrorMessage('Vui lòng nhập email và mật khẩu.')
      return
    }

    setIsSubmitting(true)
    try {
      const normalizedLogin = loginEmail.trim().toLowerCase()
      const authEmail = normalizedLogin === 'admin' ? 'admin@tiger345.local' : normalizedLogin
      const { data, error } = await supabase.auth.signInWithPassword({
        email: authEmail,
        password: loginPassword,
      })

      if (error) {
        throw new Error(
          error.message === 'Invalid login credentials'
            ? 'Email hoặc mật khẩu không chính xác.'
            : error.message
        )
      }

      if (!data.user) {
        throw new Error('Đăng nhập không thành công.')
      }

      // Check active admin profile in admin_profiles table
      const { data: adminProfile, error: profileError } = await supabase
        .from('admin_profiles')
        .select('user_id, active, display_name')
        .eq('user_id', data.user.id)
        .maybeSingle()

      if (profileError) {
        await supabase.auth.signOut()
        throw new Error('Không thể kiểm tra thông tin quản trị viên.')
      }

      if (!adminProfile || !adminProfile.active) {
        await supabase.auth.signOut()
        throw new Error('Tài khoản không có quyền Quản trị hoặc đã bị vô hiệu hóa.')
      }

      // Success -> navigate to dashboard
      navigate(returnTo, { replace: true })
    } catch (err: unknown) {
      setErrorMessage(err instanceof Error ? err.message : 'Đã có lỗi xảy ra khi đăng nhập.')
    } finally {
      setIsSubmitting(false)
    }
  }, [navigate, returnTo])

  // If already authenticated as admin, redirect to dashboard or previous route
  if (!isSubmitting && !isLoading && user && role === 'admin') {
    return <Navigate to={returnTo} replace />
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    await performLogin(email, password)
  }

  return (
    <main className="admin-login">
      <div className="admin-login-content">
        <header>
          <img
            className="admin-login-logo"
            src="/brand/tiger345/source-exact/tiger-mark.svg"
            alt=""
            width="96"
            height="96"
          />
          <h1>Quản trị Tiger 345</h1>
          <p>Đăng nhập để quản lý nhà hàng</p>
        </header>

        <form onSubmit={handleSubmit}>
          {loginState?.sessionExpired && !errorMessage && (
            <p role="status" className="admin-login-notice">
              Phiên quản trị đã hết hạn. Bạn đăng nhập lại để tiếp tục.
            </p>
          )}

          <div className="admin-login-fields">
            <div className="admin-login-field">
              <Mail size={21} aria-hidden="true" />
              <input
                id="admin-email"
                name="email"
                type="text"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                required
                placeholder=" "
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
              <label htmlFor="admin-email">Tài khoản quản trị viên</label>
            </div>

            <div className="admin-login-field">
              <LockKeyhole size={21} aria-hidden="true" />
              <input
                id="admin-password"
                name="password"
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                required
                placeholder=" "
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <label htmlFor="admin-password">Mật khẩu</label>
              <button
                type="button"
                className="admin-login-toggle"
                onClick={() => setShowPassword(!showPassword)}
                aria-label={showPassword ? 'Ẩn mật khẩu' : 'Hiện mật khẩu'}
              >
                {showPassword ? <EyeOff size={21} /> : <Eye size={21} />}
              </button>
            </div>
          </div>

          {errorMessage && (
            <div role="alert" className="admin-login-notice">
              <AlertCircle size={18} aria-hidden="true" />
              <span>{errorMessage}</span>
            </div>
          )}

          <button type="submit" disabled={isSubmitting} className="admin-login-submit">
            {isSubmitting ? (
              <><LoaderCircle className="motion-safe:animate-spin" size={20} /> Đang đăng nhập…</>
            ) : (
              <span>Đăng nhập<span className="sr-only"> Hệ thống</span></span>
            )}
          </button>
          <p className="admin-login-security">Kết nối bảo mật · Chỉ dành cho đội ngũ Tiger 345</p>
        </form>

        <Link to="/" className="admin-login-back">
          <ChevronLeft size={18} aria-hidden="true" />
          Về trang chủ
        </Link>
      </div>
    </main>
  )
}
