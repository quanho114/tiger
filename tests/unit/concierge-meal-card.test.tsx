import { render, screen, within } from '@testing-library/react'
import { beforeEach, expect, it, vi } from 'vitest'
import { ConciergeChatView } from '@/features/concierge/components/ConciergeChatView'
import type { UseConciergeReturn } from '@/features/concierge/useConcierge'
import type { ConciergeCard } from '@/features/concierge/types'

const fixture = vi.hoisted(() => ({ session: {} as UseConciergeReturn }))
vi.mock('@/features/concierge/ConciergeProvider', () => ({ useConciergeSession: () => fixture.session }))
vi.mock('@/features/cart', () => ({ useCart: () => ({ context: { mode: 'delivery' } }) }))

type MealCard = Extract<ConciergeCard, { type: 'meal_plan' }>
const line = (name: string, quantity: number, price: Partial<MealCard['lines'][number]['item']>) => ({ suggestion_id: crypto.randomUUID(), quantity,
  item: { id: crypto.randomUUID(), name, price_vnd: 100000, pricing_mode: 'fixed', is_available: true, is_signature: false, safety_state: 'allergen_unknown', provenance: 'catalog:live_menu', tags: [], ...price } as MealCard['lines'][number]['item'] })
const LINES = [line('Rượu ba kích', 1, {}), line('Gỏi bắp bò', 2, { pricing_mode: 'range', price_vnd: 150000, price_min: 150000, price_max: 200000 })]

function show(card: Partial<MealCard>) {
  fixture.session.messages = [{ id: 'ask', sender: 'user', text: 'tư vấn mâm', timestamp: '' }, { id: 'reply', sender: 'concierge', text: 'Mâm đây ạ.', timestamp: '',
    cards: [{ type: 'meal_plan', plan_id: crypto.randomUUID(), lines: LINES, subtotal_vnd: 500000, validation_status: 'PASS', warnings: [], ...card } as MealCard] }]
  render(<ConciergeChatView />)
}
beforeEach(() => {
  fixture.session = { retryText: '', messages: [], isLoading: false, activity: null, streamingText: '', error: null, warnings: [], suggestedActions: [], viewedMenuItemId: null,
    hasPendingAction: false, stopResponse: vi.fn(), retryPendingAction: vi.fn(), sendMessage: vi.fn(), sendAction: vi.fn(), resetConversation: vi.fn(), dismissError: vi.fn() } as unknown as UseConciergeReturn
})

it('shows quantities, fixed and range prices and a total range, even when prices were not asked for', () => {
  show({ show_price: false, subtotal_min_vnd: 400000, subtotal_max_vnd: 500000 })
  const [wine, salad] = screen.getAllByRole('listitem')
  expect(wine).toHaveTextContent('1 × Rượu ba kích100.000 đ/phần')
  expect(salad).toHaveTextContent('2 × Gỏi bắp bò150.000 – 200.000 đ/phần')
  expect(screen.getByText('Tạm tính món: 400.000 – 500.000 đ')).toBeInTheDocument()
})

it.each([[{}], [{ subtotal_min_vnd: 500000, subtotal_max_vnd: 500000 }]])('shows one total when there is no range: %o', (card) => {
  show(card)
  expect(screen.getByText('Tạm tính món: 500.000 đ')).toBeInTheDocument()
})

it('lists all 30 lines and never invents a price', () => {
  show({ lines: [...Array.from({ length: 29 }, (_, index) => line(`Món ${index}`, 1, {})), line('Cua', 1, { pricing_mode: 'market' })] })
  const items = within(screen.getByRole('list')).getAllByRole('listitem')
  expect(items).toHaveLength(30)
  expect(items[29]).toHaveTextContent('1 × CuaGiá thị trường · hỏi nhân viên')
})
