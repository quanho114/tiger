import { describe, expect, it } from 'vitest'
import { getNextStep } from '@/features/admin/orders/orderStatus'

const step = (status: Parameters<typeof getNextStep>[0]['status'], order_type: 'dine_in' | 'delivery' | 'takeaway', payment_status: 'paid' | 'unpaid' = 'unpaid') =>
  getNextStep({ status, order_type, payment_status })?.target ?? null

describe('next step for an admin order', () => {
  it('follows the server transition for each channel', () => {
    expect(step('pending', 'dine_in')).toBe('confirmed')
    expect(step('confirmed', 'delivery')).toBe('preparing')
    expect(step('preparing', 'dine_in')).toBe('served')
    expect(step('preparing', 'delivery')).toBe('delivering')
  })

  it('asks for payment before completing', () => {
    expect(step('preparing', 'takeaway')).toBe('collect')
    expect(step('served', 'dine_in')).toBe('collect')
    expect(step('delivering', 'delivery', 'paid')).toBe('completed')
    expect(step('preparing', 'takeaway', 'paid')).toBe('completed')
  })

  it('offers nothing once the order is finished', () => {
    for (const status of ['completed', 'cancelled', 'rejected'] as const) expect(step(status, 'dine_in', 'paid')).toBeNull()
  })
})
