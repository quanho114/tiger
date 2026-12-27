import type { ConciergeV2SessionMutableState } from '../contracts/concierge-v2.ts'

// UTF-8 bytes upper-bound byte-based tokenizers, including Vietnamese text.
export const tokenUpperBound = (text: string) => new TextEncoder().encode(text).length

export function summarizeSession(state: ConciergeV2SessionMutableState): ConciergeV2SessionMutableState {
  if (state.transcript.filter(m => m.role === 'user').length < 10 &&
      tokenUpperBound(JSON.stringify(state.transcript)) < 2500) return state
  // Canonical constraints remain separate and never depend on lossy prose.
  const summary = JSON.stringify({
    source: 'session_state',
    pending: state.pending_suggestion_ids.slice(0, 3),
    unresolved: state.pending_suggestion_ids.length ? 'SUGGESTIONS' : 'DISCOVERY',
  })
  return { ...state, summary, transcript: state.transcript.slice(-4) }
}
