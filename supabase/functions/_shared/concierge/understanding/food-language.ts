import { normalizeIntent } from './normalizer.ts'

/** The assistant has no allergy support; this only spots the topic so guests are sent to staff. "không dị ứng gì" does not count. */
export const mentionsAllergy = (message: string) => /\b(?:di ung|allerg(?:y|ies|ic))\b/.test(
  normalizeIntent(message).replace(/\b(?:khong|ko|k|chua|het|not)(?: (?:ai|he|co|bi|con))* (?:di ung|allergic)\b/g, ' '))
