/**
 * Tiger Agent V3 — Phase 3: Canonical normalization.
 *
 * The single normalizer every classifier must use.
 */

/** Diacritic-insensitive match form (legacy behavior, preserved exactly). */
export function normalizeIntent(text: string): string {
  return text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/đ/gi, 'd')
    .toLowerCase().trim().replace(/[.!?]+$/g, '')
}
