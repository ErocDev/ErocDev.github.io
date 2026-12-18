// Shared motion helpers.

const reducedMotionQuery = window.matchMedia('(prefers-reduced-motion: reduce)')

// Checked at call time, so it follows the setting if the user changes
// it while the page is open.
export function prefersReducedMotion() {
  return reducedMotionQuery.matches
}
