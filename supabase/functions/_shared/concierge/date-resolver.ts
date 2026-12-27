/** Resolves relative reservation dates in Asia/Ho_Chi_Minh from the server clock; ambiguous times are asked again. */

export interface ResolvedReservationDateTime {
  success: boolean
  startsAt?: Date
  startsAtIso?: string
  startsAtFormatted?: string
  reason?: string
  missingField?: 'date' | 'time'
  isOutOfHours?: boolean
  isPast?: boolean
  isNoticeTooShort?: boolean
  isTooFarAhead?: boolean
  ambiguous?: boolean
}

function normalizeText(text: string): string {
  return text.toLowerCase().trim()
}

/**
 * Helper to get year, month, date, weekday, hour, minute in UTC+7 (Asia/Ho_Chi_Minh).
 */
export function getVnDateTimeComponents(ref: Date): {
  year: number
  month: number // 1..12
  date: number // 1..31
  day: number // 0..6 (0 is Sunday)
  hour: number // 0..23
  minute: number // 0..59
} {
  const vnTime = new Date(ref.getTime() + 7 * 3600 * 1000)
  return {
    year: vnTime.getUTCFullYear(),
    month: vnTime.getUTCMonth() + 1,
    date: vnTime.getUTCDate(),
    day: vnTime.getUTCDay(),
    hour: vnTime.getUTCHours(),
    minute: vnTime.getUTCMinutes(),
  }
}

/**
 * Creates an ISO 8601 string in Asia/Ho_Chi_Minh (+07:00).
 */
export function createVnIsoString(
  year: number,
  month: number,
  date: number,
  hour: number,
  minute: number
): { iso: string; date: Date } {
  const pad = (n: number) => String(n).padStart(2, '0')
  const iso = `${year}-${pad(month)}-${pad(date)}T${pad(hour)}:${pad(minute)}:00+07:00`
  const epochMs = Date.UTC(year, month - 1, date, hour - 7, minute, 0)
  return { iso, date: new Date(epochMs) }
}

/**
 * Resolves natural Vietnamese date and time expressions relative to referenceDate in Asia/Ho_Chi_Minh.
 */
export function resolveReservationDateTime(
  text: string,
  referenceDate: Date = new Date(),
  parseOnly = false
): ResolvedReservationDateTime {
  const norm = normalizeText(text)
  const vnRef = getVnDateTimeComponents(referenceDate)

  // 1. Detect near midnight / out of hours requests immediately
  if (!parseOnly &&
    norm.includes('nửa đêm') ||
    norm.includes('nua dem') ||
    norm.includes('gần nửa đêm') ||
    norm.includes('gan nua dem') ||
    norm.includes('12h đêm') ||
    norm.includes('12h dem') ||
    norm.includes('24h') ||
    norm.includes('0h') ||
    norm.includes('23h') ||
    norm.includes('23:00')
  ) {
    return {
      success: false,
      isOutOfHours: true,
      reason:
        'Nhà hàng Tiger 345 mở cửa từ 10:30 sáng và đóng cửa lúc 22:30 tối (ngừng nhận đặt bàn sau 20:30 để đảm bảo thời gian phục vụ 120 phút). Bạn vui lòng chọn khung giờ trong khoảng 10:30 đến 20:30 nhé.',
    }
  }

  // 2. Resolve Date
  let targetYear = vnRef.year
  let targetMonth = vnRef.month
  let targetDate: number | null = null
  let dateFound = false

  // Relative indicators
  if (
    norm.includes('ngày mốt') ||
    norm.includes('ngay mot') ||
    norm.includes('ngày kia') ||
    norm.includes('ngay kia')
  ) {
    const d = new Date(referenceDate.getTime() + 7 * 3600 * 1000 + 2 * 24 * 3600 * 1000)
    targetYear = d.getUTCFullYear()
    targetMonth = d.getUTCMonth() + 1
    targetDate = d.getUTCDate()
    dateFound = true
  } else if (
    norm.includes('ngày mai') ||
    norm.includes('ngay mai') ||
    norm.includes('mai') ||
    norm.includes('tối mai') ||
    norm.includes('toi mai') ||
    norm.includes('trưa mai') ||
    norm.includes('trua mai') ||
    norm.includes('chiều mai') ||
    norm.includes('chieu mai') ||
    norm.includes('sáng mai') ||
    norm.includes('sang mai')
  ) {
    const d = new Date(referenceDate.getTime() + 7 * 3600 * 1000 + 1 * 24 * 3600 * 1000)
    targetYear = d.getUTCFullYear()
    targetMonth = d.getUTCMonth() + 1
    targetDate = d.getUTCDate()
    dateFound = true
  } else if (
    norm.includes('hôm nay') ||
    norm.includes('hom nay') ||
    norm.includes('bữa nay') ||
    norm.includes('bua nay') ||
    norm.includes('tối nay') ||
    norm.includes('toi nay') ||
    norm.includes('trưa nay') ||
    norm.includes('trua nay') ||
    norm.includes('chiều nay') ||
    norm.includes('chieu nay')
  ) {
    targetDate = vnRef.date
    dateFound = true
  }

  // Explicit date: DD/MM/YYYY or DD-MM-YYYY
  if (!dateFound) {
    const dmyMatch = norm.match(/\b(\d{1,2})[/-](\d{1,2})[/-](\d{4})\b/)
    if (dmyMatch) {
      targetDate = parseInt(dmyMatch[1], 10)
      targetMonth = parseInt(dmyMatch[2], 10)
      targetYear = parseInt(dmyMatch[3], 10)
      dateFound = true
    }
  }

  // Explicit date: DD/MM or DD-MM
  if (!dateFound) {
    const dmMatch = norm.match(/\b(\d{1,2})[/-](\d{1,2})\b/)
    if (dmMatch) {
      targetDate = parseInt(dmMatch[1], 10)
      targetMonth = parseInt(dmMatch[2], 10)
      if (
        targetMonth < vnRef.month ||
        (targetMonth === vnRef.month && targetDate < vnRef.date)
      ) {
        targetYear = vnRef.year + 1
      } else {
        targetYear = vnRef.year
      }
      dateFound = true
    }
  }

  // Explicit date: YYYY-MM-DD
  if (!dateFound) {
    const ymdMatch = norm.match(/\b(\d{4})-(\d{1,2})-(\d{1,2})\b/)
    if (ymdMatch) {
      targetYear = parseInt(ymdMatch[1], 10)
      targetMonth = parseInt(ymdMatch[2], 10)
      targetDate = parseInt(ymdMatch[3], 10)
      dateFound = true
    }
  }

  // Day of week matching
  if (!dateFound) {
    const dowMap: Record<string, number> = {
      'chủ nhật': 0,
      'chu nhat': 0,
      'cn': 0,
      'thứ 2': 1,
      'thu 2': 1,
      'thứ hai': 1,
      'thu hai': 1,
      'thứ 3': 2,
      'thu 3': 2,
      'thứ ba': 2,
      'thu ba': 2,
      'thứ 4': 3,
      'thu 4': 3,
      'thứ tư': 3,
      'thu tu': 3,
      'thứ 5': 4,
      'thu 5': 4,
      'thứ năm': 4,
      'thu nam': 4,
      'thứ 6': 5,
      'thu 6': 5,
      'thứ sáu': 5,
      'thu sau': 5,
      'thứ 7': 6,
      'thu 7': 6,
      'thứ bảy': 6,
      'thu bay': 6,
    }

    for (const [key, dow] of Object.entries(dowMap)) {
      if (norm.includes(key)) {
        const isNextWeek = norm.includes('tuần sau') || norm.includes('tuan sau') || norm.includes('tuần tới') || norm.includes('tuan toi')
        let diff = dow - vnRef.day
        if (isNextWeek) {
          diff += 7
        } else if (diff < 0) {
          diff += 7
        }
        const d = new Date(referenceDate.getTime() + 7 * 3600 * 1000 + diff * 24 * 3600 * 1000)
        targetYear = d.getUTCFullYear()
        targetMonth = d.getUTCMonth() + 1
        targetDate = d.getUTCDate()
        dateFound = true
        break
      }
    }
  }

  // 3. Resolve Time
  let targetHour: number | null = null
  let targetMinute = 0
  let timeFound = false
  let timeAmbiguous = false

  // Detect time of day modifiers
  const hasToi = norm.includes('tối') || norm.includes('toi') || norm.includes('đêm') || norm.includes('dem')
  const hasChieu = norm.includes('chiều') || norm.includes('chieu')
  const hasTrua = norm.includes('trưa') || norm.includes('trua')
  const hasSang = norm.includes('sáng') || norm.includes('sang')

  // Patterns for HH:mm or HHh or HHhMM
  const timeRegexes = [
    // 19:30, 19:00
    /\b(\d{1,2}):(\d{2})\b/,
    // 19h30, 19g30, 19 giờ 30, 19h, 19g, 19 giờ
    /\b(\d{1,2})\s*(?:h|g|giờ)\s*(\d{1,2})?\b/,
  ]

  for (const regex of timeRegexes) {
    const match = norm.match(regex)
    if (match) {
      let h = parseInt(match[1], 10)
      const m = match[2] ? parseInt(match[2], 10) : 0

      // Handle 12-hour AM/PM shifts based on Vietnamese context
      if (h < 12) {
        if (hasToi && h < 12) {
          h += 12
        } else if (hasChieu) {
          h += 12
        } else if (hasTrua && h === 11) {
          // 11h trưa is 11:00
        } else if (hasTrua && h === 12) {
          // 12h trưa is 12:00
        } else if (h >= 1 && h <= 9 && !hasSang && (h === 7 || h === 8 || h === 6 || h === 5)) {
          if (parseOnly) timeAmbiguous = true
          // If customer mentions 6h, 7h, 8h in a dinner context without saying "sáng",
          // restaurant does not open before 10:30, so 6h, 7h, 8h without modifier refers to evening
          if (!parseOnly && (norm.includes('tối') || norm.includes('bữa tối') || norm.includes('ăn tối') || h === 7 || h === 8 || h === 6 || h === 5)) {
            h += 12
          }
        }
      }

      targetHour = h
      targetMinute = m
      timeFound = true
      break
    }
  }

  // Handle standalone words like "12h" or "12:00"
  if (!timeFound) {
    if (norm.includes('12h trưa') || norm.includes('12:00 trưa') || norm.includes('buổi trưa') || norm.includes('bữa trưa')) {
      targetHour = 12
      targetMinute = 0
      timeFound = true
    }
  }

  // Check if either date or time is missing
  if (!dateFound && !timeFound) {
    return {
      success: false,
      missingField: 'date',
      reason:
        'Vui lòng cung cấp Ngày và Giờ bạn dự định đến dùng bữa (ví dụ: ngày mai 19h, thứ 7 lúc 18:30).',
    }
  }

  if (!dateFound) {
    return {
      success: false,
      missingField: 'date',
      reason:
        'Bạn muốn đặt bàn vào ngày nào ạ? (Ví dụ: hôm nay, ngày mai, hoặc thứ 7 tuần này).',
    }
  }

  if (!timeFound || targetHour === null) {
    return {
      success: false,
      missingField: 'time',
      reason:
        'Bạn dự định đến dùng bữa vào mấy giờ?',
    }
  }
  if (timeAmbiguous) return { success: false, ambiguous: true, reason: 'Bạn muốn đến buổi sáng hay buổi tối?' }

  // 4. Validate Operating Hours
  // Intake hours: 10:30 - 20:30
  if (!parseOnly && (targetHour < 10 || (targetHour === 10 && targetMinute < 30))) {
    return {
      success: false,
      isOutOfHours: true,
      reason:
        'Nhà hàng Tiger 345 bắt đầu đón khách từ 10:30 sáng. Bạn vui lòng chọn khung giờ từ 10:30 trở đi nhé.',
    }
  }

  if (!parseOnly && (targetHour > 20 || (targetHour === 20 && targetMinute > 30))) {
    return {
      success: false,
      isOutOfHours: true,
      reason:
        'Nhà hàng đóng cửa lúc 22:30 tối và ngừng nhận đặt bàn sau 20:30 (để đảm bảo thời gian phục vụ 120 phút). Bạn vui lòng chọn giờ hẹn trong khoảng 10:30 - 20:30 nhé.',
    }
  }

  // Construct absolute date and time
  const { iso, date: startsAtDate } = createVnIsoString(
    targetYear,
    targetMonth,
    targetDate!,
    targetHour,
    targetMinute
  )
  const local = getVnDateTimeComponents(startsAtDate)
  if (local.year !== targetYear || local.month !== targetMonth || local.date !== targetDate ||
      local.hour !== targetHour || local.minute !== targetMinute) {
    return { success: false, reason: 'Ngày hoặc giờ không hợp lệ.', ambiguous: true }
  }

  // 5. Policy Timing Checks relative to referenceDate
  const refMs = referenceDate.getTime()
  const startMs = startsAtDate.getTime()

  // Past check
  if (startMs <= refMs) {
    return {
      success: false,
      isPast: true,
      reason: 'Thời gian đặt bàn phải ở tương lai. Vui lòng chọn thời điểm sau thời điểm hiện tại.',
    }
  }

  // Notice window check: >= 30 min
  const diffMinutes = (startMs - refMs) / (60 * 1000)
  if (!parseOnly && diffMinutes < 30) {
    return {
      success: false,
      isNoticeTooShort: true,
      reason:
        'Vui lòng đặt bàn trước giờ dùng bữa ít nhất 30 phút theo quy định của nhà hàng.',
    }
  }

  // Horizon check: <= 30 days
  const diffDays = (startMs - refMs) / (24 * 3600 * 1000)
  if (!parseOnly && diffDays > 30) {
    return {
      success: false,
      isTooFarAhead: true,
      reason: 'Nhà hàng Tiger 345 chỉ nhận đặt bàn trước tối đa 30 ngày.',
    }
  }

  const pad = (n: number) => String(n).padStart(2, '0')
  const startsAtFormatted = `${pad(targetHour)}:${pad(targetMinute)} ngày ${pad(targetDate!)}/${pad(targetMonth)}/${targetYear}`

  return {
    success: true,
    startsAt: startsAtDate,
    startsAtIso: iso,
    startsAtFormatted,
  }
}
