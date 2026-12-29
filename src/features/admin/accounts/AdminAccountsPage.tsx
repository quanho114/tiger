import { useEffect, useState, type FC, type FormEvent } from 'react'
import { Plus } from 'lucide-react'
import { adminApi } from '@/shared/lib/api/client'
import { Dialog } from '@/shared/ui/Dialog'
import { useAuth } from '../../auth'
import { useAdmin } from '../layout/AdminContext'
import { AdminBadge, AdminEmpty, AdminPageHeader } from '../components/AdminCard'
import { AdminLoading } from '../components/AdminLoading'

type AccountRole = 'owner' | 'manager' | 'staff'
interface Account {
  id: string
  name: string
  email: string
  role: AccountRole
  active: boolean
  last_sign_in_at: string | null
}

const roleLabels: Record<AccountRole, string> = {
  owner: 'Chủ quán',
  manager: 'Quản lý',
  staff: 'Nhân viên',
}
const emptyForm = { name: '', email: '', password: '', role: 'staff' as AccountRole }

type AccountChange = { account: Account; active: boolean; role: AccountRole }

export const AdminAccountsPage: FC = () => {
  const { user } = useAuth()
  const { refreshKey, triggerRefresh } = useAdmin()
  const [accounts, setAccounts] = useState<Account[]>([])
  const [loading, setLoading] = useState(true)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [actionError, setActionError] = useState<string | null>(null)
  const [notice, setNotice] = useState<string | null>(null)
  const [showForm, setShowForm] = useState(false)
  const [form, setForm] = useState(emptyForm)
  const [change, setChange] = useState<AccountChange | null>(null)

  useEffect(() => {
    let active = true
    void adminApi.get<{ items: Account[] }>('/accounts').then(res => {
      if (active) {
        setAccounts(res.data.items)
        setError(null)
      }
    }).catch(err => {
      if (active) setError(err instanceof Error ? err.message : 'Không thể tải tài khoản')
    }).finally(() => {
      if (active) setLoading(false)
    })
    return () => { active = false }
  }, [refreshKey])

  const close = () => {
    if (busy) return
    setShowForm(false)
    setChange(null)
    setActionError(null)
    setForm(emptyForm)
  }

  const save = async (event: FormEvent) => {
    event.preventDefault()
    if (busy) return
    setBusy(true)
    setActionError(null)
    try {
      if (change) {
        const payload: Partial<Pick<Account, 'active' | 'role'>> = {}
        if (change.active !== change.account.active) payload.active = change.active
        if (change.role !== change.account.role) payload.role = change.role
        if (Object.keys(payload).length === 0) return
        const response = await adminApi.patch<Pick<Account, 'id' | 'active' | 'role'>>(`/accounts/${change.account.id}`, payload)
        setAccounts(current => current.map(account => account.id === change.account.id ? { ...account, ...response.data } : account))
        setNotice('Đã cập nhật tài khoản')
      } else {
        await adminApi.post('/accounts', { ...form, name: form.name.trim(), email: form.email.trim() })
        setNotice('Đã tạo tài khoản')
      }
      close()
      triggerRefresh()
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Không thể lưu tài khoản')
    } finally {
      setBusy(false)
    }
  }

  const dialogTitle = change ? `Cập nhật ${change.account.name}` : 'Thêm tài khoản admin'
  return (
    <div className="space-y-5 max-w-5xl mx-auto">
      <AdminPageHeader title="Tài khoản & nhân sự" description="Quản lý quyền truy cập khu vực quản trị.">
        <button type="button" className="elera-btn-primary min-h-11" disabled={loading || Boolean(error)} onClick={() => setShowForm(true)}>
          <Plus size={17} aria-hidden="true" /> Thêm tài khoản admin
        </button>
      </AdminPageHeader>
      {notice && <p role="status" className="rounded-xl bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</p>}
      {error ? (
        <div role="alert" className="space-y-2 rounded-xl bg-rose-50 p-4 text-sm text-rose-800">
          <p>{error}</p>
          <button type="button" className="elera-btn-secondary min-h-11" onClick={triggerRefresh}>Thử lại</button>
        </div>
      ) : loading ? <AdminLoading variant="block" label="Đang tải tài khoản..." /> : accounts.length === 0 ? (
        <div className="admin-panel"><AdminEmpty title="Chưa có tài khoản quản trị." /></div>
      ) : (
        <ul className="admin-card-grid" aria-label="Danh sách tài khoản">
          {accounts.map(account => (
            <li key={account.id} className="admin-card">
              <div className="flex items-start gap-3">
                <span className="admin-avatar lg" aria-hidden="true">{account.name.trim().split(/\s+/).slice(-2).map(part => part[0]?.toUpperCase()).join('')}</span>
                <div className="min-w-0 flex-1">
                  <h2 className="admin-card-title">{account.name}</h2>
                  <p className="admin-card-meta !mt-0">{account.email}</p>
                </div>
              </div>
              <div className="mt-3 mb-1 flex flex-wrap gap-2">
                <AdminBadge tone={account.active ? 'success' : 'danger'}>{account.active ? 'Đang hoạt động' : 'Đã khóa'}</AdminBadge>
                <AdminBadge plain>{roleLabels[account.role]}</AdminBadge>
              </div>
              <div className="admin-card-foot">
                <p className="flex min-h-11 items-center">
                  {account.id === user?.id ? 'Tài khoản đang sử dụng' : account.last_sign_in_at
                    ? `Đăng nhập ${new Date(account.last_sign_in_at).toLocaleDateString('vi-VN', { timeZone: 'Asia/Ho_Chi_Minh' })}` : 'Chưa đăng nhập'}
                </p>
                {account.id !== user?.id && <button type="button" className="elera-btn-secondary min-h-11" onClick={() => {
                  setActionError(null)
                  setChange({ account, active: account.active, role: account.role })
                }}>Chỉnh sửa<span className="sr-only"> {account.name}</span></button>}
              </div>
            </li>
          ))}
        </ul>
      )}
      <Dialog isOpen={showForm || Boolean(change)} onClose={close} title={dialogTitle} closeOnOverlayClick={false} className="!overflow-y-auto max-h-[calc(100dvh-2rem)]">
        <form onSubmit={save} className="space-y-4 p-4 sm:p-6">
          <h2 className="text-lg font-semibold text-slate-900">{dialogTitle}</h2>
          {actionError && <p role="alert" className="rounded-xl bg-rose-50 p-3 text-sm text-rose-800">{actionError}</p>}
          <fieldset disabled={busy} className="space-y-3">
            {!change && <>
              <label className="block text-sm font-medium">Họ tên<input className="elera-input mt-1 block min-h-11 w-full" required minLength={2} maxLength={100} value={form.name} onChange={e => setForm({ ...form, name: e.target.value })} /></label>
              <label className="block text-sm font-medium">Email<input className="elera-input mt-1 block min-h-11 w-full" type="email" required maxLength={254} autoComplete="off" value={form.email} onChange={e => setForm({ ...form, email: e.target.value })} /></label>
              <label className="block text-sm font-medium">Mật khẩu (ít nhất 12 ký tự)<input className="elera-input mt-1 block min-h-11 w-full" type="password" required minLength={12} maxLength={128} autoComplete="new-password" value={form.password} onChange={e => setForm({ ...form, password: e.target.value })} /></label>
            </>}
            <label className="block text-sm font-medium">Vai trò
              <select className="elera-select mt-1 block min-h-11 w-full" value={change?.role ?? form.role} onChange={e => {
                const role = e.target.value as AccountRole
                if (change) setChange({ ...change, role })
                else setForm({ ...form, role })
              }}>
                {Object.entries(roleLabels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </label>
            {change && <label className="block text-sm font-medium">Trạng thái truy cập
              <select className="elera-select mt-1 block min-h-11 w-full" value={change.active ? 'active' : 'locked'} onChange={e => setChange({ ...change, active: e.target.value === 'active' })}>
                <option value="active">Đang hoạt động</option><option value="locked">Đã khóa</option>
              </select>
            </label>}
          </fieldset>
          {change?.account.active && !change.active && <p className="rounded-lg bg-amber-50 p-3 text-sm text-amber-900">Tài khoản sẽ mất quyền truy cập quản trị ngay sau khi lưu.</p>}
          <div className="flex flex-wrap justify-end gap-2 border-t border-slate-100 pt-3">
            <button type="button" className="elera-btn-secondary min-h-11" disabled={busy} onClick={close}>Hủy</button>
            <button type="submit" className="elera-btn-primary min-h-11" disabled={busy || Boolean(change && change.active === change.account.active && change.role === change.account.role)}>
              {busy ? 'Đang lưu…' : change ? 'Lưu thay đổi' : 'Tạo tài khoản'}
            </button>
          </div>
        </form>
      </Dialog>
    </div>
  )
}
