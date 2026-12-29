import { createClient } from '@supabase/supabase-js'

if (import.meta.env.PROD && (!import.meta.env.VITE_SUPABASE_URL || !import.meta.env.VITE_SUPABASE_ANON_KEY)) {
  throw new Error('Missing public Supabase configuration')
}

export const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'http://127.0.0.1:54321'
const supabaseAnonKey =
  import.meta.env.VITE_SUPABASE_ANON_KEY ||
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZS1kZW1vIiwicm9sZSI6ImFub24iLCJleHAiOjE5ODM4MTI5OTZ9.CRXP1A7WOeoJeXxjNni43kdQwgnWNReilDMblYTn_I0'

// Each document owns one auth client. Never reuse a customer token for admin requests.
export const isAdminPath = (path: string) => /^\/admin(?:\/|$)/i.test(path)
export const adminSession = typeof window !== 'undefined' && isAdminPath(window.location.pathname)

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    persistSession: true,
    autoRefreshToken: true,
    detectSessionInUrl: !adminSession,
    storageKey: adminSession ? 'tiger345_admin_auth_token' : 'tiger345_customer_auth_token',
  },
})
