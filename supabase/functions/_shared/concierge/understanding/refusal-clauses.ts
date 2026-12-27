/**
 * Refusals that do not put the food right behind the refusing word:
 * "heo thì nhà mình không đụng tới", "đừng bỏ tôm vào mâm".
 * A food that shares a clause with a refusing word is refused, unless the
 * wording is a known harmless one: a question, a wish about how the dish is
 * made, or a negation of something else. Pure; knows no food names itself.
 */

export interface ClauseWord { raw: string; plain: string; marked: boolean }
export interface RefusedSpan { from: number; end: number; foods: number[] }

const set = (items: string) => new Set(items.split(/\s+/))
const NEGATORS = set('khong ko k hong hok hem khg kg chang')
// Words between a negation and what it is really about: "không [ai ăn được]", "không nên [có món]".
const SUBJECTS = set('ai nguoi nao mot he the co bao gio da tung con duoc dc muon nen bi dam noi phep')
const EATING = set('an dung dung-toi dung-dua thich ua khoai hop hao me ghien chiu tieu them lay goi dua len cho dinh chon nem choi nhan can-toi')
/** A negated one of these is about taste, preparation, money or manners, not about the food. */
const HARMLESS = set(`cay beo mo ngot man chua dang nhat tanh hoi tuoi song chin tai dai cung mem ngon do kho nguoi nong lanh xuong da dau chan muoi duong bot ot
  hanh toi sa gung tieu rau ngo nuoc sot chien nuong luoc hap xao kho lon nho nhieu it day du no doi met mac dat re qua duoi hon gioi toi den di ve dat ban ghe
  biet ranh ro nho hieu thay tim xem nghi tin chac sao phai lo ngai so hai quen tiec gap kip chi rieng uong ruou bia lau can bat nhat thanh van gian khi
  cho-ngoi giao ship thieu gioi-han chan ngan che ghet kieng cu ky ne di-ung uop sach ve-sinh hoac hay la phan`)
const AVERSIONS = set('ghet ngan chan on kieng ngua cam di ky ne cu')
const QUESTION_TAILS = set('shop vay a nhi oi quan ban em anh chi ad nha nhe the ta ha')
const REQUESTS = set('lay goi them thich muon cho len doi thanh giu')
const FILLERS = set('mon do thit cac may nhung cai con loai het ca tat an uong ra xa voi toi')

const isPunctuation = (word: ClauseWord | undefined) => !word || !/[\p{L}\p{N}]/u.test(word.raw)

/**
 * `foodAt` gives the number of words of the food named at an index, or 0.
 * Words in `removed` were already understood and are left alone.
 */
export function refusedInClauses(words: ClauseWord[], foodAt: (index: number) => number, removed: ReadonlySet<number>): RefusedSpan[] {
  const found: RefusedSpan[] = []
  const raw = (index: number) => words[index]?.raw.toLowerCase() ?? ''
  const is = (index: number, ...plain: string[]) => plain.includes(words[index]?.plain ?? '')
  /** Typed with accents they must agree; without accents either reading is possible. */
  const typed = (index: number, ...accented: string[]) => accented.includes(raw(index))

  // ── Clauses ──
  const clauses: { start: number; end: number }[] = []
  let start = 0
  for (let index = 0; index <= words.length; index++) {
    const splits = isPunctuation(words[index]) || is(index, 'nhung', 'chu') && index > start || typed(index, 'vì', 'tại', 'nên') && !NEGATORS.has(words[index - 1]?.plain ?? '')
    if (!splits) continue
    if (index > start) clauses.push({ start, end: index })
    start = isPunctuation(words[index]) ? index + 1 : index
  }
  const foodsIn = (from: number, end: number) => {
    const foods: number[] = []
    for (let index = from; index < end; index++) {
      const size = removed.has(index) ? 0 : foodAt(index)
      if (size && index + size <= end) { foods.push(index); index += size - 1 }
    }
    return foods
  }
  /** Nothing but foods: "cá, mực, ốc mình đều kiêng", "hải sản hả, thôi khỏi". */
  const isFoodList = ({ start: from, end }: { start: number; end: number }) => {
    let foods = 0
    for (let index = from; index < end; index++) {
      const size = removed.has(index) ? 0 : foodAt(index)
      if (size) { foods++; index += size - 1 } else if (!FILLERS.has(words[index].plain) && !is(index, 'ha', 'a', 'thi', 'va', 'hay', 'nha', 'nua')) return false
    }
    return foods > 0
  }

  clauses.forEach((clause, position) => {
    const { end } = clause
    const inClause = (index: number) => index >= clause.start && index < end
    const directFood = (index: number) => {
      let object = index
      while (inClause(object) && !foodAt(object) && FILLERS.has(words[object].plain)) object++
      return inClause(object) && !removed.has(object) && foodAt(object) > 0
    }
    const onlyTail = (index: number) => {
      while (inClause(index) && QUESTION_TAILS.has(words[index].plain)) index++
      return !inClause(index)
    }
    const asksAtEnd = NEGATORS.has(words[end - 1].plain) && !is(end - 2, 'duoc') || typed(end - 1, 'à', 'hả')
    /** What a refusing word at `cue` is about: 'refuse', or null when harmless. `next` is the first word it governs. */
    const readCue = (cue: number): { next: number } | null => {
      const before = words[cue - 1]
      const previous = inClause(cue - 1) ? before : undefined
      const negated = [1, 2, 3].some((back) => inClause(cue - back) && (NEGATORS.has(words[cue - back].plain) || typed(cue - back, 'đừng', 'dung')) &&
        words.slice(cue - back + 1, cue).every((word) => SUBJECTS.has(word.plain)))
      const word = words[cue]
      const direct = directFood(cue + 1)

      const chua = typed(cue, 'chưa') || !word.marked && word.plain === 'chua'
      const dung = typed(cue, 'đừng') || !word.marked && word.plain === 'dung' && !negated && (is(cue + 1, 'cho', 'len', 'lay', 'goi', 'co', 'dinh') || is(cue + 1, 'bo') && directFood(cue + 2))
      if (NEGATORS.has(word.plain) && (!word.marked || typed(cue, 'không', 'hông', 'hổng', 'hỏng', 'chẳng')) || chua || dung) {
        // "có gà không", "còn mực không em": closes a question. "gà thì không" refuses.
        if (onlyTail(cue + 1)) return previous?.plain === 'thi' && !chua ? { next: cue + 1 } : null
        let next = cue + 1
        // "không có gà à", "quán không còn cua": what there is, not what the guest eats.
        const stock = !dung && is(next, 'co', 'con', 'ban')
        while (inClause(next) && SUBJECTS.has(words[next].plain) && !foodAt(next) && !(typed(next, 'nổi') && next === cue + 1)) next++
        if (!inClause(next)) return typed(next - 1, 'nổi', 'được') || is(next - 1, 'noi') ? { next } : null
        const governed = words[next].plain
        if (chua) return words.slice(cue, next).some((item) => item.plain === 'duoc') && governed === 'an' || governed === 'an' && is(next + 1, 'duoc', 'quen') ? { next } : null
        // "miễn không phải ếch"; "món này không phải gà à" asks.
        if (is(next, 'phai')) return directFood(next + 1) && !asksAtEnd ? { next: next + 1 } : null
        if (governed === 'biet' && is(next + 1, 'an')) return /\b(?:hay|gi|nao|sao)\b/.test(words.slice(next, end).map((item) => item.plain).join(' ')) ? null : { next: next + 1 }
        // "đừng bỏ món bò ra" keeps it; "đừng bỏ tôm vào" leaves it out.
        if (dung && typed(next, 'bỏ', 'bo')) return words.slice(next, end).some((item) => /^(?:vao|vo|trong)$/.test(item.plain)) ? { next: next + 1 } : null
        // "đừng làm gà cay quá", "đừng để cá nguội": a wish about the dish.
        if (dung && /^(?:lam|de|nau|che)$/.test(governed) && !words.slice(next, end).some((item) => /^(?:trong|mam|ban)$/.test(item.plain))) return null
        if (EATING.has(governed) || typed(next, 'đụng')) {
          let object = next + 1
          while (inClause(object) && (SUBJECTS.has(words[object].plain) || FILLERS.has(words[object].plain)) && !foodAt(object)) object++
          // "không ăn được cay", "không ăn thì phí"; accents tell "cay" from a food.
          if (inClause(object) && !foodAt(object) && (HARMLESS.has(words[object].plain) || is(object, 'trua', 'sang', 'thi', 'com', 'phan'))) return null
          return { next }
        }
        if (foodAt(next)) {
          // "gà không bò không": each food is asked for in turn.
          const asks = !dung && NEGATORS.has(words[end - 1].plain) && !is(end - 2, 'duoc') && !is(cue - 1, 'nao')
          // "mâm trong đó không có con mực nào" sets a condition; "mâm này không có gà à" asks.
          const condition = /\b(?:mam|mon|set|trong)\b/.test(words.slice(clause.start, cue).map((item) => item.plain).join(' ')) && !typed(end - 1, 'à', 'hả') && !is(cue - 1, 'nay', 'kia')
          return asks || stock && !condition ? null : { next }
        }
        if (HARMLESS.has(governed) || AVERSIONS.has(governed) || typed(next, 'bỏ')) return null
        if (stock && !is(next, 'nhu')) return null
        // "gà không sốt": an unknown word right behind the dish describes the dish.
        const describes = [1, 2, 3].some((size) => inClause(cue - size) && foodAt(cue - size) >= size)
        return describes ? null : { next }
      }

      if (negated) return null
      // Allergies go to staff (mentionsAllergy); they are never stored as a dislike.
      if (is(cue, 'di') && is(cue + 1, 'ung')) return null
      // "đạo Hồi nên heo là cấm kỵ", "ngán gà", "bà nội cữ bò"; accent-free forms need the food right behind.
      if (typed(cue, 'ghét', 'ngán', 'chán', 'ớn', 'kiêng', 'cấm', 'dị', 'kỵ', 'kị', 'né', 'cữ', 'cử', 'chê', 'ngấy') ||
        !word.marked && (is(cue, 'ghet', 'ngan', 'kieng', 'ky', 'ne') || is(cue, 'di') && is(cue + 1, 'voi') && !is(cue - 1, 'nao', 'gi', 'mon', 'thi')) && (direct || word.plain === 'kieng' || word.plain === 'ghet'))
        return is(cue + 1, 'com') && is(cue + 2, 'nha', 'bui', 'hop') ? null : { next: cue + 1 }
      // "sợ hết cua", "sợ gà không đủ": worried about missing out.
      if (typed(cue, 'sợ') && (is(cue + 1, 'het', 'thieu') || words.slice(cue, end).some((item) => NEGATORS.has(item.plain)))) return null
      if (typed(cue, 'sợ', 'tránh') || !word.marked && word.plain === 'tranh') return direct || typed(cue, 'sợ') && onlyTail(cue + 1) || is(cue + 1, 'lam') && !inClause(cue + 2) ? { next: cue + 1 } : null
      if (typed(cue, 'trừ', 'loại', 'bớt', 'dẹp', 'gạch', 'miễn') || !word.marked && is(cue, 'tru', 'bot', 'dep', 'loai')) {
        if (typed(cue, 'miễn') && is(cue - 1, 'xin')) return { next: cue + 1 }
        // "loại cá nào ngon", "có mấy loại ốc": a sort of food.
        const strong = word.plain !== 'loai' || is(cue + 1, 'tru', 'bo', 'het') || words.slice(cue, end).some((item) => /^(?:ra|khoi)$/.test(item.plain))
        return strong && directFood(is(cue + 1, 'tru', 'bo', 'het') && !foodAt(cue + 1) ? cue + 2 : cue + 1) ? { next: cue + 1 } : null
      }
      if (is(cue, 'han') && is(cue + 1, 'che') && directFood(cue + 2)) return { next: cue + 2 }
      if (is(cue, 'xin') && is(cue + 1, 'kieu')) return { next: cue + 2 }
      if (is(cue, 'tu') && is(cue + 1, 'choi')) return { next: cue + 2 }
      // Closing words after the food: "cua với ốc bỏ qua giúp em", "cá thì thôi nha", "ốc hả, thôi bỏ đi".
      const closes = !directFood(cue + 1) && !foodsIn(cue + 1, end).length
      if (typed(cue, 'bỏ') && closes && (is(cue + 1, 'qua', 'di', 'ra') || onlyTail(cue + 1))) return { next: cue + 1 }
      // "bỏ hải sản ra", "bỏ gà nha"; a full dish name ("bỏ ếch chiên mắm") is an edit of the mâm. Typed "bo" is beef unless "ra" follows.
      if (typed(cue, 'bỏ', 'bo') && directFood(cue + 1)) {
        const after = foodsIn(cue + 1, end).map((food) => food + foodAt(food)).at(-1)!
        return is(after, 'ra', 'di', 'khoi') || typed(cue, 'bỏ') && onlyTail(after) ? { next: cue + 1 } : null
      }
      if (typed(cue, 'khỏi', 'khoi') && directFood(is(cue + 1, 'lay', 'goi', 'cho', 'an') ? cue + 2 : cue + 1)) return { next: cue + 1 }
      if (typed(cue, 'khỏi', 'khoi') && closes && (onlyTail(cue + 1) || is(cue + 1, 'di')) && previous) return { next: cue + 1 }
      if (typed(cue, 'thôi') && previous?.plain === 'thi' && onlyTail(cue + 1)) return { next: cue + 1 }
      if (is(cue, 'la') && is(cue + 1, 'chay') && raw(cue + 1) === 'chạy') return { next: cue + 2 }
      return null
    }

    for (let cue = clause.start; cue < end; cue++) {
      if (removed.has(cue) || foodAt(cue) && !typed(cue, 'dị', 'bo')) continue
      const read = readCue(cue)
      if (!read) continue
      // Foods behind the refusing word, up to a new wish: "không ăn thì lấy gà".
      let stop = read.next
      while (stop < end && !(stop > read.next + 1 && REQUESTS.has(words[stop].plain) && !foodAt(stop))) stop++
      let foods = foodsIn(read.next, stop)
      if (!foods.length) {
        let from = cue
        while (from > clause.start && !(REQUESTS.has(words[from - 1].plain) && !foodAt(from - 1) && !NEGATORS.has(words[from - 2]?.plain ?? '') && !/^(?:thì|cho)$/.test(raw(from - 1)))) from--
        foods = foodsIn(from, cue)
        // The list may have started in earlier clauses.
        const continuesList = from === clause.start && (!foods.length || foods[0] === clause.start)
        if (continuesList) for (let earlier = position - 1; earlier >= 0 && isFoodList(clauses[earlier]); earlier--)
          foods = [...foodsIn(clauses[earlier].start, clauses[earlier].end), ...foods]
      }
      if (!foods.length) continue
      const last = foods.at(-1)!
      found.push({ from: Math.min(cue, foods[0]), end: Math.max(read.next, last + foodAt(last)), foods })
      cue = Math.max(cue, stop - 1)
    }
  })
  return found
}
