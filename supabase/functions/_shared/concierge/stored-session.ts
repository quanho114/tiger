import { ConciergeV2SessionRecordSchema, type ConciergeV2SessionRecord } from '../contracts/concierge-v2.ts'

const RETIRED_PHASES = ['BUILDING_DRAFT', 'REVIEWING', 'HANDOFF_TO_CART']

const isObject = (value: unknown): value is Record<string, unknown> =>
  Boolean(value) && typeof value === 'object' && !Array.isArray(value)

/** Sessions stored before the draft cart was removed still carry its fields; the strict schemas reject them. */
function dropRetiredDraft(stored: unknown): unknown {
  if (!isObject(stored)) return stored
  const { draft: _draft, handoff: _handoff, ...session } = stored
  if (typeof session.summary === 'string' && session.summary.includes('"draft_id"')) session.summary = ''
  if (Array.isArray(session.idempotency)) {
    session.idempotency = session.idempotency.map((entry: unknown) => {
      if (!isObject(entry) || !isObject(entry.result)) return entry
      const { draft: _resultDraft, handoff: _resultHandoff, ...result } = entry.result
      if (RETIRED_PHASES.includes(String(result.phase))) result.phase = 'DISCOVERY'
      return { ...entry, result }
    })
  }
  return session
}

/** The only way to read a session record from storage. Returns null when it is not valid. */
export function parseStoredSession(raw: string): ConciergeV2SessionRecord | null {
  try {
    const parsed = ConciergeV2SessionRecordSchema.safeParse(dropRetiredDraft(JSON.parse(raw)))
    return parsed.success ? parsed.data : null
  } catch {
    return null
  }
}
