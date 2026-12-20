import { createHash, timingSafeEqual } from 'node:crypto'
import { AppError } from './errors.ts'

const CRON_ROUTES = new Set([
  'POST /retention/run',
  'POST /retention/retry-deletions',
  'POST /account-deletions/retry',
])

export function authorizeCron(req: Request, path: string, secret: string | undefined): boolean {
  const configured = secret?.trim()
  const supplied = req.headers.get('x-cron-secret')?.trim()
  if (!configured || !supplied) return false
  const expectedDigest = createHash('sha256').update(configured, 'utf8').digest()
  const actualDigest = createHash('sha256').update(supplied, 'utf8').digest()
  if (!timingSafeEqual(expectedDigest, actualDigest)) return false
  if (!CRON_ROUTES.has(`${req.method} ${path}`)) {
    throw AppError.forbidden('Cron credentials cannot access this endpoint')
  }
  return true
}
