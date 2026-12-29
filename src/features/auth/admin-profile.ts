import type { Session } from '@supabase/supabase-js'
import { supabase } from '@/shared/lib/supabase'

async function readProfile(session: Session) {
  const query = () => supabase.from('admin_profiles')
    .select('user_id, display_name, active')
    .eq('user_id', session.user.id)
    .maybeSingle()

  const result = await query()
  if (result.status !== 401 && result.error?.code !== '42501' && !result.error?.message?.includes('JWT')) {
    return result
  }

  // A newly issued session can briefly be rejected by PostgREST.
  if (result.status === 401) await new Promise(resolve => setTimeout(resolve, 1100))
  const { data } = await supabase.auth.getSession()
  if (data.session?.user.id !== session.user.id) return result
  return query()
}

const pending = new Map<string, ReturnType<typeof readProfile>>()

export function loadAdminProfile(session: Session) {
  const key = session.access_token
  const existing = pending.get(key)
  if (existing) return existing
  const request = readProfile(session).finally(() => pending.delete(key))
  pending.set(key, request)
  return request
}
