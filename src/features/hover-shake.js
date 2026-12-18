// Hover shake: a gentle wobble when the pointer enters an element.
//
// Uses the Web Animations API rather than a CSS :hover animation, so
// the shake isn't tied to the hover state: it finishes naturally even
// if the pointer leaves halfway through.
//
// Knows nothing about other features. Returns controls so other code
// can pause it (see main.js).

import { prefersReducedMotion } from '../lib/motion.js'

// Dies down like a struck spring: a quick first swing, then slower
// swings that each shrink by ~40%. `offset` is like % in @keyframes.
const DEFAULT_KEYFRAMES = [
  { rotate: '0deg', offset: 0 },
  { rotate: '-2.5deg', offset: 0.15 },
  { rotate: '1.5deg', offset: 0.38 },
  { rotate: '-0.8deg', offset: 0.61 },
  { rotate: '0.3deg', offset: 0.84 },
  { rotate: '0deg', offset: 1 },
]

const DEFAULTS = {
  keyframes: DEFAULT_KEYFRAMES,
  duration: 600, // ms
  easing: 'ease-in-out', // applied to each swing, not the whole shake
  finishRate: 4, // how much faster finish() plays the rest of a shake
}

export function addHoverShake(element, options = {}) {
  const settings = { ...DEFAULTS, ...options }
  const keyframes = settings.keyframes.map((frame) => ({
    ...frame,
    easing: settings.easing,
  }))

  const controller = new AbortController()
  let animation = null
  let enabled = true

  const isRunning = () => animation?.playState === 'running'

  element.addEventListener(
    'pointerenter',
    (event) => {
      // Touch has no real hover; respect the reduced-motion setting.
      if (!enabled || event.pointerType === 'touch' || prefersReducedMotion()) return

      // Don't restart a shake that's still playing: it would jump to 0deg.
      if (isRunning()) return

      animation = element.animate(keyframes, { duration: settings.duration })
    },
    { signal: controller.signal },
  )

  return {
    enable() {
      enabled = true
    },
    disable() {
      enabled = false
    },
    // Fast-forward a running shake to its end instead of cutting it
    // off, which would snap the rotation back.
    finish() {
      if (isRunning()) animation.updatePlaybackRate(settings.finishRate)
    },
    // Remove everything this added (useful if the element goes away).
    destroy() {
      controller.abort()
      animation?.cancel()
    },
  }
}
