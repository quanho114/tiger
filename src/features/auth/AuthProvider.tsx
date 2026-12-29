import { loadAdminProfile } from './admin-profile'
import { useState, useEffect, useCallback, useRef, type ReactNode } from 'react'
import type { Session, User } from '@supabase/supabase-js'
import { supabase } from '@/shared/lib/supabase'
import { clearSensitiveClientStorage, sanitizeSafeImageUrl } from '@/shared/lib/security'
import {
  AuthContext,
  type AuthRole,
  type CustomerProfile,
  type AdminProfile,
} from './AuthContext'

interface AuthProviderProps {
  area?: 'admin' | 'customer'
  children: ReactNode
}

export function AuthProvider({ children, area = 'customer' }: AuthProviderProps) {
  const [session, setSession] = useState<Session | null>(null)
  const [user, setUser] = useState<User | null>(null)
  const [role, setRole] = useState<AuthRole>('guest')
  const [customerProfile, setCustomerProfile] = useState<CustomerProfile | null>(null)
  const [adminProfile, setAdminProfile] = useState<AdminProfile | null>(null)
  const [isLoading, setIsLoading] = useState(true)
  const [error, setError] = useState<string | null>(null)

  const profileSequence = useRef(0)
  const profileUserId = useRef<string | null>(null)

  const resolveUserProfile = useCallback(async (currentSession: Session | null) => {
    const sequence = ++profileSequence.current
    const nextUserId = currentSession?.user.id || null
    if (nextUserId && profileUserId.current !== nextUserId) setIsLoading(true)
    profileUserId.current = nextUserId
    setError(null)
    if (!currentSession?.user) {
      setSession(null)
      setUser(null)
      setRole('guest')
      setCustomerProfile(null)
      setAdminProfile(null)
      setIsLoading(false)
      return
    }

    const currentUser = currentSession.user
    setSession(currentSession)
    setUser(currentUser)

    try {
      const { data: adminData, error: adminErr } = await loadAdminProfile(currentSession)
      if (sequence !== profileSequence.current) return
      if (adminErr) {
        clearSensitiveClientStorage(area)
        setSession(null)
        setUser(null)
        setRole('guest')
        setCustomerProfile(null)
        setAdminProfile(null)
        setError('Không thể xác minh quyền tài khoản')
        setIsLoading(false)
        return
      }

      if (adminData && adminData.active) {
        setRole('admin')
        setAdminProfile({
          userId: adminData.user_id,
          displayName: adminData.display_name,
          active: adminData.active,
        })
        setCustomerProfile(null)
        setIsLoading(false)
        return
      }

      // 2. Check customer_profiles
      const { data: customerData } = await supabase
        .from('customer_profiles')
        .select('user_id, display_name, phone, avatar_url, marketing_opt_in, deletion_requested_at')
        .eq('user_id', currentUser.id)
        .maybeSingle()

      if (sequence !== profileSequence.current) return
      if (customerData) {
        if (customerData.deletion_requested_at) {
          clearSensitiveClientStorage(area)
          setError('Tài khoản đã được yêu cầu xóa và bị vô hiệu hóa.')
          setRole('guest')
          setCustomerProfile(null)
          setAdminProfile(null)
          setIsLoading(false)
          return
        }

        setRole('customer')
        setCustomerProfile({
          userId: customerData.user_id,
          displayName: customerData.display_name,
          phone: customerData.phone,
          avatarUrl: sanitizeSafeImageUrl(customerData.avatar_url),
          marketingOptIn: customerData.marketing_opt_in,
        })
        setAdminProfile(null)
        setIsLoading(false)
        return
      }

      // A signed-in account without a customer profile is not a valid customer.
      clearSensitiveClientStorage(area)
      setSession(null)
      setUser(null)
      setRole('guest')
      setCustomerProfile(null)
      setAdminProfile(null)
      setError('Không thể xác minh hồ sơ tài khoản')
    } catch (err: unknown) {
      if (sequence !== profileSequence.current) return
      setError(err instanceof Error ? err.message : 'Không thể tải thông tin tài khoản')
    } finally {
      if (sequence === profileSequence.current) setIsLoading(false)
    }
  }, [area])

  useEffect(() => {
    let mounted = true

    async function initAuth() {
      const sequence = profileSequence.current
      try {
        const { data } = await supabase.auth.getSession()
        if (mounted && sequence === profileSequence.current) {
          await resolveUserProfile(data.session)
        }
      } catch (err: unknown) {
        if (mounted && sequence === profileSequence.current) {
          setError(err instanceof Error ? err.message : 'Lỗi xác thực')
          setIsLoading(false)
        }
      }
    }

    void initAuth()

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((_event, newSession) => {
      if (mounted) {
        setTimeout(() => {
          if (mounted) {
            void resolveUserProfile(newSession)
          }
        }, 0)
      }
    })

    return () => {
      mounted = false
      profileSequence.current++
      subscription.unsubscribe()
    }
  }, [resolveUserProfile])

  const signOut = useCallback(async (scope?: 'local') => {
    try {
      await supabase.auth.signOut({ scope: scope ?? 'local' })
    } catch {
      // Ignore network errors on signout
    } finally {
      clearSensitiveClientStorage(area)
      profileSequence.current++
      profileUserId.current = null
      setSession(null)
      setUser(null)
      setRole('guest')
      setCustomerProfile(null)
      setAdminProfile(null)
    }
  }, [area])

  const refreshSession = useCallback(async () => {
    setIsLoading(true)
    const { data } = await supabase.auth.getSession()
    await resolveUserProfile(data.session)
  }, [resolveUserProfile])

  return (
    <AuthContext.Provider
      value={{
        user,
        session,
        role,
        customerProfile,
        adminProfile,
        isLoading,
        error,
        signOut,
        refreshSession,
      }}
    >
      {children}
    </AuthContext.Provider>
  )
}
