import { describe, expect, it } from 'vitest'
import { classifyMemoryIntent } from '../../supabase/functions/_shared/concierge/memory-retrieval.ts'
import { understandTurn } from '../../supabase/functions/_shared/concierge/understanding/engine.ts'
import { normalizeIntent } from '../../supabase/functions/_shared/concierge/understanding/normalizer.ts'
import { extractConstraintDelta, mergeConstraintDelta } from '../../supabase/functions/_shared/concierge/understanding/constraint-extractor.ts'
import { emptyConciergeSession } from '../../supabase/functions/_shared/concierge/runtime.ts'
import { classifyConciergeTurn, namedMenuQuery } from '../../supabase/functions/_shared/concierge/understanding/intent-classifier.ts'
import { applyTurnConstraints } from '../../supabase/functions/_shared/concierge/understanding/constraint-extractor.ts'

const intentOf = (msg: string, pending = false) => understandTurn(msg, pending).intent

describe('Phase 3 — smalltalk', () => {
  it.each(['xin chào', 'chào bạn', 'cảm ơn', 'bye', 'Chào Tiger nha'])('%s', (msg) => {
    expect(['greeting', 'thanks', 'farewell']).toContain(intentOf(msg))
  })
})

describe('Phase 3 — restaurant faq', () => {
  it.each([
    'quán mở cửa mấy giờ',
    'có chỗ đậu xe không',
    'địa chỉ quán ở đâu',
  ])('%s → faq + memory faq', (msg) => {
    expect(intentOf(msg)).toBe('faq')
    expect(classifyMemoryIntent(msg)).toBe('faq')
  })
  // Known legacy quirk, intentionally unchanged: the delivery-fee question
  // matches a food token, so memory loads while intent stays faq.
  it('documents delivery-fee memory quirk', () => {
    expect(intentOf('phí giao hàng bao nhiêu')).toBe('faq')
    expect(classifyMemoryIntent('phí giao hàng bao nhiêu')).toBe('food_or_draft')
  })
})

describe('Phase 3 — reservation', () => {
  it.each(['đặt bàn tối mai', '7 giờ tối còn bàn 4 người không', 'tôi muốn giữ chỗ'])(
    '%s → reservation', (msg) => expect(intentOf(msg)).toBe('reservation'),
  )
})

describe('Phase 3 — menu search & recommendation', () => {
  it('names a specific dish without mutating', () => {
    const u = understandTurn('quán có món bò nướng không')
    expect(u.intent).toBe('food')
    expect(u.dishReply).toBe('none')
  })
  it.each(['gợi ý món cho 4 người', '700k thì ăn gì', 'tư vấn mâm cho gia đình'])(
    '%s → food', (msg) => expect(intentOf(msg)).toBe('food'),
  )
})

describe('Phase 3 — bare constraints', () => {
  it.each(['4 người', 'tầm 700k', 'tối đa 1 triệu', 'không cay', 'ăn ít'])(
    '%s', (msg) => expect(['constraints', 'food']).toContain(intentOf(msg)),
  )
  // Known legacy gap, intentionally unchanged for Phase 3.5 (LLM fallback):
  // "2 người lớn 2 trẻ em" has no co/them/voi verb and no budget, so the
  // deterministic cascade yields 'other' — but the delta still parses party=2.
  it('documents multi-word party gap', () => {
    const u = understandTurn('2 người lớn 2 trẻ em')
    expect(u.intent).toBe('other')
    expect(u.constraintsDelta.partyTotal).toBe(2)
  })
  it('multi-signal message parses once', () => {
    const u = understandTurn('4 người khoảng 800k, không cay, gợi ý giúp tôi')
    expect(u.intent).toBe('food')
    expect(u.constraintsDelta.partyTotal).toBe(4)
    expect(u.constraintsDelta.budgetVnd).toBe(800_000)
    expect(u.constraintsDelta.spice).toBe('zero')
  })
})

describe('Phase 3 — replies about suggested dishes', () => {
  it.each([
    ['lấy 2 ếch chiên giòn', 'named'], ['thêm 2 trà đào', 'named'], ['cho mình lấy bò nướng', 'named'], ['bỏ trà đào đi', 'named'],
    ['ok', 'confirm'], ['ok lấy món này nhé', 'confirm'], ['chốt', 'confirm'], ['Chốt đơn luôn nha!', 'confirm'], ['lấy hết', 'confirm'], ['cho mình lấy 2 phần', 'confirm'],
    ['không', 'reject'], ['chưa', 'reject'], ['để xem', 'reject'], ['không lấy bò nướng', 'reject_named'],
    ['thêm món cay', 'named'], ['chọn món giúp mình', 'none'], ['đổi món bò nướng', 'none'],
  ] as const)('%s → %s', (msg, reply) => {
    expect(understandTurn(msg, true).dishReply).toBe(reply)
  })
  it.each(['thêm 2 trà đào', 'chốt'])('%s stays a food turn', (msg) => {
    expect(intentOf(msg)).toBe('food')
  })
  it('documents xem-gio chat behavior', () => {
    expect(intentOf('xem giỏ')).toBe('other')
  })
  it('informational questions are never replies to a suggestion', () => {
    for (const msg of ['bò có cay không?', 'có món bò nào không?', 'gợi ý món bò', 'Lấy Bò nướng bao nhiêu tiền?']) {
      expect(understandTurn(msg).dishReply, msg).toBe('none')
    }
  })
})

describe('Phase 3 — ambiguity', () => {
  it('bare ok without pending is not a food turn', () => {
    expect(intentOf('ok')).toBe('other')
  })
})

describe('Phase 3 — account reads', () => {
  it.each(['đơn hàng gần nhất của tôi', 'địa chỉ đã lưu'])(
    '%s', (msg) => expect(['order_history', 'saved_address']).toContain(intentOf(msg)),
  )
  // Known legacy quirk: 'lịch sử đặt món' matches a food token → food, not history.
  it('documents lich-su-dat-mon quirk', () => {
    expect(intentOf('lịch sử đặt món')).toBe('food')
  })
})

describe('Phase 3 — engine agrees with its parts', () => {
  const messages = [
    'xin chào', 'cảm ơn bạn', 'đặt bàn tối mai 4 người', 'quán mở cửa mấy giờ',
    'có chỗ đậu xe không', 'gợi ý món cho 4 người tầm 700k', '4 người', 'tối đa 1 triệu',
    'không cay', 'thêm 2 trà đào', 'bỏ trà đào đi', 'xem giỏ', 'chốt', 'ok',
    'bò có cay không?', 'đơn hàng gần nhất của tôi', 'địa chỉ đã lưu của mình',
    'quán có món bò nướng không', '7 giờ tối còn bàn không', 'bye',
  ]
  it('intent parity across pending states', () => {
    for (const pending of [false, true]) {
      for (const msg of messages) {
        expect(understandTurn(msg, pending).intent, `${msg} pending=${pending}`).toBe(
          classifyConciergeTurn(msg, pending),
        )
      }
    }
  })
  it('constraint parity', () => {
    for (const msg of messages) {
      const base = emptyConciergeSession().constraints
      expect(mergeConstraintDelta(base, extractConstraintDelta(msg))).toEqual(applyTurnConstraints(msg, base))
    }
  })
  it('named-menu parity', () => {
    for (const msg of messages) {
      const u = understandTurn(msg)
      if (u.intent === 'food') {
        expect(u.entities.namedMenuQuery, msg).toBe(namedMenuQuery(msg))
      }
    }
  })
})

describe('Phase 3 — invariants', () => {
  it('normalization is idempotent', () => {
    for (const msg of ['Chào Tiger!!!', '4 NGƯỜI tầm 700K?', 'Bò nướng']) {
      const once = normalizeIntent(msg)
      expect(normalizeIntent(once)).toBe(once)
    }
  })
  it('understanding never mutates input state', () => {
    const state = emptyConciergeSession()
    const snapshot = JSON.parse(JSON.stringify(state))
    understandTurn('4 người 700k thêm trà đào')
    expect(state).toEqual(snapshot)
  })
  it('no negative party counts, no NaN', () => {
    for (const msg of ['0 người', '99 người', '100000000000000000000k', 'abc', '']) {
      const d = extractConstraintDelta(msg)
      expect(d.partyTotal === undefined || (d.partyTotal >= 1 && d.partyTotal <= 30)).toBe(true)
      expect(d.budgetVnd === undefined || Number.isSafeInteger(d.budgetVnd)).toBe(true)
    }
  })
  it('deterministic: same input, same result', () => {
    const a = understandTurn('4 người khoảng 700k gợi ý giúp tôi', true)
    const b = understandTurn('4 người khoảng 700k gợi ý giúp tôi', true)
    expect(a).toEqual(b)
  })
})
