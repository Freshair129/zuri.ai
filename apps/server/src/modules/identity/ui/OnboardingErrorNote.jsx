// @req FR-066, FR-067 — a Thai failure sentence with the machine code kept one
//   click away, so support can still ask for it without a person reading
//   "INVALID_OR_EXPIRED_INVITE" as the headline.
// @spec BR-016
// @tested tests/unit/onboarding-error-copy.test.js

/**
 * @param {{ prefix?: string, message: string, technical?: string, className?: string }} props
 */
export default function OnboardingErrorNote({ prefix = '', message, technical = '', className = '' }) {
  return (
    <div className={className} role="alert">
      <p className="text-sm text-[var(--danger,#b91c1c)]">
        {prefix ? `${prefix}: ` : ''}{message}
      </p>
      {technical ? (
        <details className="mt-1 text-xs text-muted">
          <summary className="cursor-pointer">รายละเอียดทางเทคนิค</summary>
          <p className="mt-1 font-mono">{technical}</p>
        </details>
      ) : null}
    </div>
  )
}
