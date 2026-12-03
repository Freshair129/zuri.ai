// @req FR-066, FR-122 — the profile form's first/last-name suggestion. Presentation
//   only: nothing here is stored until the person submits the form, and what
//   they submit is whatever is in the fields, edited or not.
// @spec ADR-027
// @tested tests/unit/profile-name-suggestion.test.js

/**
 * Suggest first/last name from the display name the person already typed at
 * signup (it arrives with the existing /api/onboarding/state answer — no new
 * request). Thai display names are usually "ชื่อ นามสกุล", so the first word is
 * offered as the name and the rest as the family name; the person can edit
 * both. An address-like or empty value yields nothing.
 */
export function suggestNamesFromDisplayName(displayName) {
  const text = typeof displayName === 'string' ? displayName.trim() : ''
  if (!text || text.includes('@')) return { firstName: '', lastName: '' }
  const [first, ...rest] = text.split(/\s+/)
  return { firstName: first, lastName: rest.join(' ') }
}
